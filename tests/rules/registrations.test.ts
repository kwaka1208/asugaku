// イベントへの申込（events/{eventId}/registrations/{uid}）とキャンセルのルール
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  Timestamp,
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { listAllRegistrations, setAttendance, setPaid } from '../../web/src/lib/attendance';
import { getEvent } from '../../web/src/lib/events';
import { LIMITS } from '../../web/src/lib/limits';
import { updateProfile } from '../../web/src/lib/membership';
import { listNewRegistrations } from '../../web/src/lib/notices';
import type { Member, Role } from '../../web/src/lib/membership';
import {
  cancelRegistration,
  getMyRegistration,
  addMissingAttendees,
  listAttendees,
  listMyRegistrations,
  listRegistrations,
  register,
} from '../../web/src/lib/registrations';

const PROJECT_ID = 'demo-fireside';

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync('firebase/firestore.rules', 'utf8') },
  });
});

afterAll(async () => {
  await env?.cleanup();
});

// ---------------------------------------------------------------------------
// ヘルパー
// ---------------------------------------------------------------------------

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

async function seed(fn: (db: Firestore) => Promise<unknown>) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await fn(ctx.firestore() as unknown as Firestore);
  });
}

function userDb(uid: string): Firestore {
  return env
    .authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true })
    .firestore() as unknown as Firestore;
}

function guestDb(): Firestore {
  return env.unauthenticatedContext().firestore() as unknown as Firestore;
}

function memberOf(uid: string, role: Role = 'member'): Member {
  return {
    uid,
    role,
    realName: `${uid} 本名`,
    nickname: uid,
    email: `${uid}@example.com`,
    joinedAt: Timestamp.now(),
  };
}

async function seedMember(uid: string, role: Role) {
  await seed((db) => setDoc(doc(db, 'members', uid), memberOf(uid, role)));
}

/** これから開催するイベントを直接作る。start と deadline は今からの時間（ミリ秒） */
async function seedEvent(id: string, overrides: Record<string, unknown> = {}, start = 7 * DAY, deadline = 6 * DAY) {
  const now = Date.now();
  await seed((db) =>
    setDoc(doc(db, 'events', id), {
      title: 'はじめてのプログラミング',
      body: '',
      startAt: Timestamp.fromMillis(now + start),
      endAt: Timestamp.fromMillis(now + start + 2 * HOUR),
      deadlineAt: Timestamp.fromMillis(now + deadline),
      venue: '中部公民館',
      address: '',
      capacity: 10,
      published: true,
      registrationCount: 0,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
      ...overrides,
    }),
  );
}

/** 申込を直接作る（申込数も合わせて +1 する） */
async function seedRegistration(eventId: string, uid: string) {
  await seed(async (db) => {
    const m = memberOf(uid);
    await setDoc(doc(db, 'events', eventId, 'registrations', uid), {
      uid,
      realName: m.realName,
      nickname: m.nickname,
      email: m.email,
      createdAt: Timestamp.now(),
    });
    await updateDoc(doc(db, 'events', eventId), { registrationCount: increment(1) });
  });
}

async function countOf(eventId: string): Promise<number> {
  let count = -1;
  await seed(async (db) => {
    count = (await getDoc(doc(db, 'events', eventId))).data()?.registrationCount;
  });
  return count;
}

beforeEach(async () => {
  await env.clearFirestore();
  await seedMember('owner', 'owner');
  await seedMember('admin', 'admin');
  await seedMember('alice', 'member');
  await seedMember('bob', 'member');
});

// ---------------------------------------------------------------------------
// 申込
// ---------------------------------------------------------------------------

describe('申込', () => {
  it('メンバーは申し込め、申込数が 1 増える', async () => {
    await seedEvent('ev');
    await assertSucceeds(register(userDb('alice'), 'ev', memberOf('alice')));
    expect(await countOf('ev')).toBe(1);
    const reg = await getMyRegistration(userDb('alice'), 'ev', 'alice');
    expect(reg?.realName).toBe('alice 本名');
    expect(reg?.email).toBe('alice@example.com');
  });

  it('コメントを付けて申し込める。前後の空白は取り、空なら書かない', async () => {
    await seedEvent('ev');
    await assertSucceeds(register(userDb('alice'), 'ev', memberOf('alice'), '  車いすで参加します\n'));
    expect((await getMyRegistration(userDb('alice'), 'ev', 'alice'))?.comment).toBe('車いすで参加します');
    await assertSucceeds(register(userDb('bob'), 'ev', memberOf('bob'), '   '));
    const bob = await getMyRegistration(userDb('bob'), 'ev', 'bob');
    expect(bob).not.toBeNull();
    expect(bob && 'comment' in bob).toBe(false);
  });

  it('長すぎるコメント、文字でないコメント、ほかの項目は書けない', async () => {
    await seedEvent('ev');
    await assertFails(register(userDb('alice'), 'ev', memberOf('alice'), 'あ'.repeat(LIMITS.registrationComment + 1)));
    const base = { uid: 'alice', realName: 'alice 本名', nickname: 'alice', email: 'alice@example.com', createdAt: serverTimestamp() };
    const write = (extra: Record<string, unknown>) => {
      const db = userDb('alice');
      const batch = writeBatch(db);
      batch.set(doc(db, 'events', 'ev', 'registrations', 'alice'), { ...base, ...extra });
      batch.update(doc(db, 'events', 'ev'), { registrationCount: increment(1) });
      return batch.commit();
    };
    await assertFails(write({ comment: 123 }));
    await assertFails(write({ comment: '' }));
    await assertFails(write({ note: 'x' }));
    await assertSucceeds(register(userDb('alice'), 'ev', memberOf('alice'), 'あ'.repeat(LIMITS.registrationComment)));
  });

  it('管理者も、メンバーとして申し込める', async () => {
    await seedEvent('ev');
    await assertSucceeds(register(userDb('admin'), 'ev', memberOf('admin', 'admin')));
  });

  it('同じイベントに 2 回は申し込めない', async () => {
    await seedEvent('ev');
    await register(userDb('alice'), 'ev', memberOf('alice'));
    await assertFails(register(userDb('alice'), 'ev', memberOf('alice')));
    expect(await countOf('ev')).toBe(1);
  });

  it('メンバーでない人とログインしていない人は申し込めない', async () => {
    await seedEvent('ev');
    await assertFails(register(userDb('stranger'), 'ev', memberOf('stranger')));
    await assertFails(register(guestDb(), 'ev', memberOf('alice')));
  });

  it('ほかの人の分は申し込めない', async () => {
    await seedEvent('ev');
    await assertFails(register(userDb('alice'), 'ev', memberOf('bob')));
  });

  it('名前やメールアドレスを members と違う内容にして申し込めない', async () => {
    await seedEvent('ev');
    await assertFails(register(userDb('alice'), 'ev', { ...memberOf('alice'), realName: '別の名前' }));
    await assertFails(register(userDb('alice'), 'ev', { ...memberOf('alice'), email: 'other@example.com' }));
  });

  it('下書きのイベントには申し込めない', async () => {
    await seedEvent('ev', { published: false });
    await assertFails(register(userDb('alice'), 'ev', memberOf('alice')));
  });

  it('中止にしたイベントには申し込めない。中止にしていなければ申し込める', async () => {
    await seedEvent('ev', { cancelled: true });
    await assertFails(register(userDb('alice'), 'ev', memberOf('alice')));
    await seedEvent('ev2', { cancelled: false });
    await assertSucceeds(register(userDb('alice'), 'ev2', memberOf('alice')));
  });

  it('中止にしたイベントの申込も、本人が開始前ならキャンセルできる', async () => {
    await seedEvent('ev', { cancelled: true, registrationCount: 1 });
    await seedRegistration('ev', 'alice');
    await assertSucceeds(cancelRegistration(userDb('alice'), 'ev', 'alice'));
  });

  it('締切を過ぎると申し込めない（開始前でも）', async () => {
    await seedEvent('ev', {}, 2 * DAY, -1 * HOUR);
    await assertFails(register(userDb('alice'), 'ev', memberOf('alice')));
  });

  it('定員に達していると申し込めない', async () => {
    await seedEvent('ev', { capacity: 1 });
    await seedRegistration('ev', 'bob');
    await assertFails(register(userDb('alice'), 'ev', memberOf('alice')));
    expect(await countOf('ev')).toBe(1);
  });

  it('定員なしなら、何人でも申し込める', async () => {
    await seedEvent('ev', { capacity: null, registrationCount: 500 });
    await assertSucceeds(register(userDb('alice'), 'ev', memberOf('alice')));
  });

  it('残り 1 人のとき、同時に申し込むと 1 人だけが申し込める', async () => {
    await seedEvent('ev', { capacity: 1 });
    const results = await Promise.allSettled([
      register(userDb('alice'), 'ev', memberOf('alice')),
      register(userDb('bob'), 'ev', memberOf('bob')),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await countOf('ev')).toBe(1);
  });

  it('申込数を増やさずに、申込だけを作れない', async () => {
    await seedEvent('ev');
    const m = memberOf('alice');
    await assertFails(
      setDoc(doc(userDb('alice'), 'events', 'ev', 'registrations', 'alice'), {
        uid: 'alice',
        realName: m.realName,
        nickname: m.nickname,
        email: m.email,
        createdAt: serverTimestamp(),
      }),
    );
  });

  it('申込を作らずに、申込数だけを増やせない', async () => {
    await seedEvent('ev');
    await assertFails(updateDoc(doc(userDb('alice'), 'events', 'ev'), { registrationCount: increment(1) }));
  });

  it('申込数を 2 以上増やせない', async () => {
    await seedEvent('ev');
    const db = userDb('alice');
    const m = memberOf('alice');
    const batch = writeBatch(db);
    batch.set(doc(db, 'events', 'ev', 'registrations', 'alice'), {
      uid: 'alice',
      realName: m.realName,
      nickname: m.nickname,
      email: m.email,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'events', 'ev'), { registrationCount: increment(2) });
    await assertFails(batch.commit());
  });

  it('申込の内容は変えられない', async () => {
    await seedEvent('ev');
    await seedRegistration('ev', 'alice');
    await assertFails(updateDoc(doc(userDb('alice'), 'events', 'ev', 'registrations', 'alice'), { nickname: '変更' }));
  });
});

// ---------------------------------------------------------------------------
// キャンセル
// ---------------------------------------------------------------------------

describe('キャンセル', () => {
  it('本人は開始前ならキャンセルでき、申込数が 1 減る', async () => {
    await seedEvent('ev');
    await seedRegistration('ev', 'alice');
    await assertSucceeds(cancelRegistration(userDb('alice'), 'ev', 'alice'));
    expect(await countOf('ev')).toBe(0);
    expect(await getMyRegistration(userDb('alice'), 'ev', 'alice')).toBeNull();
  });

  it('キャンセルしたあと、もう一度申し込める', async () => {
    await seedEvent('ev');
    await register(userDb('alice'), 'ev', memberOf('alice'));
    await cancelRegistration(userDb('alice'), 'ev', 'alice');
    await assertSucceeds(register(userDb('alice'), 'ev', memberOf('alice')));
    expect(await countOf('ev')).toBe(1);
  });

  it('締切後でも、開始前ならキャンセルできる', async () => {
    await seedEvent('ev', {}, 2 * DAY, -1 * HOUR);
    await seedRegistration('ev', 'alice');
    await assertSucceeds(cancelRegistration(userDb('alice'), 'ev', 'alice'));
  });

  it('開始日時を過ぎるとキャンセルできない', async () => {
    await seedEvent('ev', {}, -1 * HOUR, -2 * HOUR);
    await seedRegistration('ev', 'alice');
    await assertFails(cancelRegistration(userDb('alice'), 'ev', 'alice'));
  });

  it('ほかの人の申込はキャンセルできない（管理者も）', async () => {
    await seedEvent('ev');
    await seedRegistration('ev', 'alice');
    await assertFails(cancelRegistration(userDb('bob'), 'ev', 'alice'));
    await assertFails(cancelRegistration(userDb('admin'), 'ev', 'alice'));
  });

  it('申込数を減らさずに、申込だけを消せない', async () => {
    await seedEvent('ev');
    await seedRegistration('ev', 'alice');
    await assertFails(deleteDoc(doc(userDb('alice'), 'events', 'ev', 'registrations', 'alice')));
  });

  it('申込を消さずに、申込数だけを減らせない', async () => {
    await seedEvent('ev');
    await seedRegistration('ev', 'alice');
    await assertFails(updateDoc(doc(userDb('alice'), 'events', 'ev'), { registrationCount: increment(-1) }));
  });
});

// ---------------------------------------------------------------------------
// 読み取り
// ---------------------------------------------------------------------------

describe('読み取り', () => {
  beforeEach(async () => {
    await seedEvent('ev1');
    await seedEvent('ev2');
    await seedRegistration('ev1', 'alice');
    await seedRegistration('ev2', 'alice');
    await seedRegistration('ev1', 'bob');
  });

  it('本人は自分の申込を読めるが、ほかの人の申込は読めない', async () => {
    await assertSucceeds(getMyRegistration(userDb('alice'), 'ev1', 'alice'));
    await assertFails(getMyRegistration(userDb('alice'), 'ev1', 'bob'));
  });

  it('管理者は申込者の一覧を読める', async () => {
    const regs = await assertSucceeds(listRegistrations(userDb('admin'), 'ev1'));
    expect(regs.map((r) => r.uid).sort()).toEqual(['alice', 'bob']);
  });

  it('参加者は申込者の一覧を読めない', async () => {
    await assertFails(listRegistrations(userDb('alice'), 'ev1'));
    await assertFails(getDocs(collection(userDb('alice'), 'events', 'ev1', 'registrations')));
  });

  it('collectionGroup で、自分の申込をすべて読める（マイページ用）', async () => {
    const regs = await assertSucceeds(listMyRegistrations(userDb('alice'), 'alice'));
    expect(regs.map((r) => r.eventId).sort()).toEqual(['ev1', 'ev2']);
  });

  it('管理者は collectionGroup で、新しい申込を読める（メニューのバッジ用）', async () => {
    const regs = await assertSucceeds(listNewRegistrations(userDb('admin'), 0));
    expect(regs.map((r) => `${r.eventId}/${r.uid}`).sort()).toEqual(['ev1/alice', 'ev1/bob', 'ev2/alice']);
    await assertFails(listNewRegistrations(userDb('alice'), 0));
  });

  it('collectionGroup で、ほかの人の申込や、絞り込まない検索は読めない', async () => {
    await assertFails(listMyRegistrations(userDb('alice'), 'bob'));
    await assertFails(getDocs(collectionGroup(userDb('alice'), 'registrations')));
  });

  it('申込があるイベントも、管理者は編集できる（申込数は変わらない）', async () => {
    await assertSucceeds(
      updateDoc(doc(userDb('admin'), 'events', 'ev1'), { title: '新しいタイトル', updatedAt: serverTimestamp() }),
    );
    const event = await getEvent(userDb('admin'), 'ev1');
    expect(event?.registrationCount).toBe(2);
  });
});

describe('出欠', () => {
  beforeEach(async () => {
    await seedEvent('ev');
    await seedRegistration('ev', 'alice');
  });

  async function attendedOf(uid: string) {
    return (await getMyRegistration(userDb(uid), 'ev', uid))?.attended;
  }

  it('管理者は出席・欠席を付け、未確認に戻せる', async () => {
    await assertSucceeds(setAttendance(userDb('admin'), 'ev', 'alice', true));
    expect(await attendedOf('alice')).toBe(true);
    await assertSucceeds(setAttendance(userDb('admin'), 'ev', 'alice', false));
    expect(await attendedOf('alice')).toBe(false);
    await assertSucceeds(setAttendance(userDb('admin'), 'ev', 'alice', null));
    expect(await attendedOf('alice')).toBeUndefined();
  });

  it('本人やほかの参加者は付けられない', async () => {
    await assertFails(setAttendance(userDb('alice'), 'ev', 'alice', true));
    await assertFails(setAttendance(userDb('bob'), 'ev', 'alice', true));
  });

  it('真偽値でない値や、ほかの項目といっしょには変えられない', async () => {
    const ref = doc(userDb('admin'), 'events', 'ev', 'registrations', 'alice');
    await assertFails(updateDoc(ref, { attended: 'yes' }));
    await assertFails(updateDoc(ref, { attended: true, realName: '別の名前' }));
  });

  it('管理者は参加費の集金済みを付け、外せる。本人やほかの参加者は付けられない', async () => {
    await assertSucceeds(setPaid(userDb('admin'), 'ev', 'alice', true));
    expect((await getMyRegistration(userDb('alice'), 'ev', 'alice'))?.paid).toBe(true);
    await assertSucceeds(setPaid(userDb('admin'), 'ev', 'alice', false));
    expect((await getMyRegistration(userDb('alice'), 'ev', 'alice'))?.paid).toBeUndefined();
    await assertFails(setPaid(userDb('alice'), 'ev', 'alice', true));
    await assertFails(setPaid(userDb('bob'), 'ev', 'alice', true));
    const ref = doc(userDb('admin'), 'events', 'ev', 'registrations', 'alice');
    await assertFails(updateDoc(ref, { paid: false }));
    await assertFails(updateDoc(ref, { paid: true, email: 'x@example.com' }));
    await assertSucceeds(updateDoc(ref, { paid: true, attended: true }));
  });

  it('管理者は、集計のためにすべての申込を読める。参加者は読めない', async () => {
    await seedRegistration('ev', 'bob');
    const all = await assertSucceeds(listAllRegistrations(userDb('admin')));
    expect(all.map((r) => r.uid).sort()).toEqual(['alice', 'bob']);
    await assertFails(listAllRegistrations(userDb('alice')));
  });
});

describe('参加者の一覧（attendees）', () => {
  async function attendee(uid: string) {
    let data: Record<string, unknown> | undefined;
    await seed(async (db) => {
      data = (await getDoc(doc(db, 'events', 'ev', 'attendees', uid))).data();
    });
    return data;
  }

  it('申し込むと、ニックネームとコメントだけが参加者の一覧に入り、メンバー全員が読める', async () => {
    await seedEvent('ev');
    await register(userDb('alice'), 'ev', memberOf('alice'), 'よろしくお願いします');
    const list = await assertSucceeds(listAttendees(userDb('bob'), 'ev'));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ uid: 'alice', nickname: 'alice', comment: 'よろしくお願いします' });
    expect(Object.keys(list[0]).sort()).toEqual(['comment', 'createdAt', 'nickname', 'uid']);
  });

  it('下書きのイベントの参加者は、メンバーには読めない（管理者は読める）', async () => {
    await seedEvent('ev', { published: false });
    await assertFails(listAttendees(userDb('bob'), 'ev'));
    await assertSucceeds(listAttendees(userDb('admin'), 'ev'));
  });

  it('メンバーでない人は読めない', async () => {
    await seedEvent('ev');
    await assertFails(listAttendees(userDb('stranger'), 'ev'));
  });

  it('申込なしに作ったり、申込と違うニックネーム・コメントで作ったりはできない', async () => {
    await seedEvent('ev');
    const ref = doc(userDb('alice'), 'events', 'ev', 'attendees', 'alice');
    await assertFails(setDoc(ref, { uid: 'alice', nickname: 'alice', createdAt: serverTimestamp() }));

    const db = userDb('alice');
    const tryRegister = (att: Record<string, unknown>) => {
      const batch = writeBatch(db);
      batch.set(doc(db, 'events', 'ev', 'registrations', 'alice'), {
        uid: 'alice',
        realName: 'alice 本名',
        nickname: 'alice',
        email: 'alice@example.com',
        createdAt: serverTimestamp(),
        comment: '本当のコメント',
      });
      batch.set(doc(db, 'events', 'ev', 'attendees', 'alice'), { uid: 'alice', createdAt: serverTimestamp(), ...att });
      batch.update(doc(db, 'events', 'ev'), { registrationCount: increment(1) });
      return batch.commit();
    };
    await assertFails(tryRegister({ nickname: '別の名前', comment: '本当のコメント' }));
    await assertFails(tryRegister({ nickname: 'alice', comment: '別のコメント' }));
    await assertFails(tryRegister({ nickname: 'alice' }));
    await assertFails(tryRegister({ nickname: 'alice', comment: '本当のコメント', email: 'alice@example.com' }));
    await assertSucceeds(tryRegister({ nickname: 'alice', comment: '本当のコメント' }));
  });

  it('ほかの人の分は作れない', async () => {
    await seedEvent('ev');
    await seedRegistration('ev', 'bob');
    await assertFails(
      setDoc(doc(userDb('alice'), 'events', 'ev', 'attendees', 'bob'), { uid: 'bob', nickname: 'bob', createdAt: serverTimestamp() }),
    );
  });

  it('キャンセルすると、同じ書き込みで消える。申込を残したまま消すことはできない', async () => {
    await seedEvent('ev');
    await register(userDb('alice'), 'ev', memberOf('alice'));
    await assertFails(deleteDoc(doc(userDb('alice'), 'events', 'ev', 'attendees', 'alice')));
    await assertSucceeds(cancelRegistration(userDb('alice'), 'ev', 'alice'));
    expect(await attendee('alice')).toBeUndefined();
  });

  it('この機能より前の申込（参加者の一覧がない）も、キャンセルできる', async () => {
    await seedEvent('ev');
    await seedRegistration('ev', 'alice');
    await assertSucceeds(cancelRegistration(userDb('alice'), 'ev', 'alice'));
  });

  it('一覧にない前からの申込は、本人が自分の分を、管理者が全員の分を、コメントごと足せる', async () => {
    await seedEvent('ev');
    await seedRegistration('ev', 'alice');
    await seedRegistration('ev', 'owner');
    await seed((db) => updateDoc(doc(db, 'events', 'ev', 'registrations', 'alice'), { comment: '前のコメント' }));
    const regs = await listRegistrations(userDb('admin'), 'ev');
    const mine = regs.filter((r) => r.uid === 'alice');
    // ほかの人の分は足せない
    await assertFails(addMissingAttendees(userDb('bob'), 'ev', mine, new Map()));
    await assertSucceeds(addMissingAttendees(userDb('alice'), 'ev', mine, new Map()));
    // 管理者は、特権管理者の分も含めて足せる
    const have = new Map((await listAttendees(userDb('admin'), 'ev')).map((a) => [a.uid, a]));
    expect(await assertSucceeds(addMissingAttendees(userDb('admin'), 'ev', regs, have))).toBe(1);
    const list = await listAttendees(userDb('bob'), 'ev');
    expect(list.map((a) => a.uid).sort()).toEqual(['alice', 'owner']);
    expect(list.find((a) => a.uid === 'alice')?.comment).toBe('前のコメント');
  });

  it('コメントを写さずに足した分は、本人か管理者がコメントを申込にそろえられる', async () => {
    await seedEvent('ev');
    await seedRegistration('ev', 'alice');
    await seed(async (db) => {
      await updateDoc(doc(db, 'events', 'ev', 'registrations', 'alice'), { comment: 'よろしく' });
      await setDoc(doc(db, 'events', 'ev', 'attendees', 'alice'), { uid: 'alice', nickname: 'alice', createdAt: Timestamp.now() });
    });
    const regs = await listRegistrations(userDb('admin'), 'ev');
    const have = () => listAttendees(userDb('admin'), 'ev').then((l) => new Map(l.map((a) => [a.uid, a])));
    // ほかの人や、申込と違うコメントではそろえられない
    await assertFails(addMissingAttendees(userDb('bob'), 'ev', regs, await have()));
    await assertFails(updateDoc(doc(userDb('alice'), 'events', 'ev', 'attendees', 'alice'), { comment: '別のコメント' }));
    await assertSucceeds(addMissingAttendees(userDb('admin'), 'ev', regs, await have()));
    expect((await have()).get('alice')?.comment).toBe('よろしく');
  });

  it('足すときに、申込と違うニックネームやコメントは書けない。申込がなければ足せない', async () => {
    await seedEvent('ev');
    await seedRegistration('ev', 'alice');
    const reg = (await listRegistrations(userDb('admin'), 'ev'))[0];
    const ref = doc(userDb('alice'), 'events', 'ev', 'attendees', 'alice');
    await assertFails(setDoc(ref, { uid: 'alice', nickname: '別の名前', createdAt: reg.createdAt }));
    await assertFails(setDoc(ref, { uid: 'alice', nickname: reg.nickname, createdAt: reg.createdAt, comment: '申込にないコメント' }));
    await assertFails(
      setDoc(doc(userDb('bob'), 'events', 'ev', 'attendees', 'bob'), { uid: 'bob', nickname: 'bob', createdAt: reg.createdAt }),
    );
  });

  it('名前を変えると、開始前のイベントの参加者の一覧のニックネームもそろう', async () => {
    await seedEvent('ev');
    await seedEvent('old');
    await seedMember('alice', 'member');
    await register(userDb('alice'), 'ev', memberOf('alice'));
    // 参加者の一覧がまだない申込も、ふつうに名前をそろえられる
    await seedRegistration('old', 'alice');
    await assertSucceeds(updateProfile(userDb('alice'), 'alice', { realName: '新しい本名', nickname: 'ありす' }, ['ev', 'old']));
    expect((await attendee('alice'))?.nickname).toBe('ありす');
    await assertFails(
      updateDoc(doc(userDb('bob'), 'events', 'ev', 'attendees', 'alice'), { nickname: 'ありす' }),
    );
  });
});
