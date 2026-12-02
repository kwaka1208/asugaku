// イベント（events）の読み取り、作成、編集、削除のルール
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
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import {
  checkLabelOf,
  createEvent,
  deleteEvent,
  getEvent,
  getOnlineAccess,
  listAllEvents,
  listPublishedEvents,
  updateEvent,
  type EventInput,
} from '../../web/src/lib/events';
import type { Role } from '../../web/src/lib/membership';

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

const DAY = 24 * 60 * 60 * 1000;
const base = Date.now() + 30 * DAY;

const INPUT: EventInput = {
  title: 'はじめてのプログラミング',
  body: '## 持ち物\n\n- ノートパソコン',
  startAt: new Date(base),
  endAt: new Date(base + 2 * 60 * 60 * 1000),
  deadlineAt: new Date(base - DAY),
  venue: '奈良市中部公民館',
  address: '奈良県奈良市三条本町',
  online: false,
  onlineAccess: '',
  capacity: 10,
  published: true,
  cancelled: false,
};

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

async function seedMember(uid: string, role: Role) {
  await seed((db) =>
    setDoc(doc(db, 'members', uid), {
      uid,
      role,
      realName: `${uid} 本名`,
      nickname: uid,
      email: `${uid}@example.com`,
      joinedAt: Timestamp.now(),
    }),
  );
}

/** イベントを直接作る（ルールを迂回）。申込数などを自由に決められる */
async function seedEvent(id: string, overrides: Record<string, unknown> = {}) {
  await seed((db) =>
    setDoc(doc(db, 'events', id), {
      title: INPUT.title,
      body: INPUT.body,
      startAt: Timestamp.fromDate(INPUT.startAt),
      endAt: Timestamp.fromDate(INPUT.endAt),
      deadlineAt: Timestamp.fromDate(INPUT.deadlineAt!),
      venue: INPUT.venue,
      address: INPUT.address,
      capacity: INPUT.capacity,
      published: true,
      registrationCount: 0,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
      ...overrides,
    }),
  );
}

/** ルールが拒否するはずの生の書き込み（作成） */
function rawCreate(db: Firestore, data: Record<string, unknown>) {
  return setDoc(doc(collection(db, 'events')), {
    title: INPUT.title,
    body: INPUT.body,
    startAt: Timestamp.fromDate(INPUT.startAt),
    endAt: Timestamp.fromDate(INPUT.endAt),
    deadlineAt: Timestamp.fromDate(INPUT.deadlineAt!),
    venue: INPUT.venue,
    address: INPUT.address,
    online: false,
    capacity: INPUT.capacity,
    published: true,
    registrationCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...data,
  });
}

beforeEach(async () => {
  await env.clearFirestore();
  await seedMember('owner', 'owner');
  await seedMember('admin', 'admin');
  await seedMember('alice', 'member');
});

// ---------------------------------------------------------------------------
// 読み取り
// ---------------------------------------------------------------------------

describe('読み取り', () => {
  beforeEach(async () => {
    await seedEvent('open');
    await seedEvent('draft', { published: false });
  });

  it('参加者は公開中のイベントを読める', async () => {
    await assertSucceeds(getEvent(userDb('alice'), 'open'));
  });

  it('参加者は下書きを読めない', async () => {
    await assertFails(getEvent(userDb('alice'), 'draft'));
  });

  it('管理者と特権管理者は下書きを読める', async () => {
    await assertSucceeds(getEvent(userDb('admin'), 'draft'));
    await assertSucceeds(getEvent(userDb('owner'), 'draft'));
  });

  it('メンバーでない人とログインしていない人は読めない', async () => {
    await assertFails(getEvent(userDb('stranger'), 'open'));
    await assertFails(getEvent(guestDb(), 'open'));
  });

  it('参加者は、公開中に絞り込んだ一覧を読める', async () => {
    const events = await assertSucceeds(listPublishedEvents(userDb('alice')));
    expect(events.map((e) => e.id)).toEqual(['open']);
  });

  it('参加者は、絞り込まない一覧を読めない', async () => {
    await assertFails(listAllEvents(userDb('alice')));
    await assertFails(getDocs(collection(userDb('alice'), 'events')));
  });

  it('管理者は、下書きを含む一覧を読める', async () => {
    const events = await assertSucceeds(listAllEvents(userDb('admin')));
    expect(events.map((e) => e.id).sort()).toEqual(['draft', 'open']);
  });
});

// ---------------------------------------------------------------------------
// 作成
// ---------------------------------------------------------------------------

describe('作成', () => {
  it('管理者と特権管理者は作成でき、申込数は 0 になる', async () => {
    const id = await assertSucceeds(createEvent(userDb('admin'), INPUT));
    await assertSucceeds(createEvent(userDb('owner'), INPUT));
    const event = await getEvent(userDb('admin'), id);
    expect(event?.registrationCount).toBe(0);
    expect(event?.title).toBe(INPUT.title);
  });

  it('参加者、メンバーでない人、ログインしていない人は作成できない', async () => {
    await assertFails(createEvent(userDb('alice'), INPUT));
    await assertFails(createEvent(userDb('stranger'), INPUT));
    await assertFails(createEvent(guestDb(), INPUT));
  });

  it('締切を入れないと、開始日時が締切になる', async () => {
    const id = await createEvent(userDb('admin'), { ...INPUT, deadlineAt: null });
    const event = await getEvent(userDb('admin'), id);
    expect(event?.deadlineAt.toMillis()).toBe(INPUT.startAt.getTime());
  });

  it('定員なし（null）で作成できる', async () => {
    await assertSucceeds(createEvent(userDb('admin'), { ...INPUT, capacity: null }));
  });

  it('中止の項目（cancelled）がなくても、あっても作成できる', async () => {
    await assertSucceeds(createEvent(userDb('admin'), INPUT));
    const raw = { ...INPUT };
    await assertSucceeds(
      setDoc(doc(collection(userDb('admin'), 'events')), {
        title: raw.title,
        body: raw.body,
        startAt: Timestamp.fromDate(raw.startAt),
        endAt: Timestamp.fromDate(raw.endAt),
        deadlineAt: Timestamp.fromDate(raw.deadlineAt!),
        venue: raw.venue,
        address: raw.address,
        online: false,
        capacity: raw.capacity,
        published: true,
        registrationCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it('中止の古いイベント（cancelled がない）は、中止でないものとして読める', async () => {
    await seedEvent('old');
    expect((await getEvent(userDb('admin'), 'old'))?.cancelled).toBe(false);
  });

  it('下書きで作成できる', async () => {
    await assertSucceeds(createEvent(userDb('admin'), { ...INPUT, published: false }));
  });

  it('終了が開始より前、または同じなら作成できない', async () => {
    await assertFails(createEvent(userDb('admin'), { ...INPUT, endAt: INPUT.startAt }));
    await assertFails(createEvent(userDb('admin'), { ...INPUT, endAt: new Date(base - 1000) }));
  });

  it('締切が開始より後なら作成できない', async () => {
    await assertFails(createEvent(userDb('admin'), { ...INPUT, deadlineAt: new Date(base + 1000) }));
  });

  it('定員が 0、上限より多い、整数でない場合は作成できない', async () => {
    await assertFails(createEvent(userDb('admin'), { ...INPUT, capacity: 0 }));
    await assertFails(createEvent(userDb('admin'), { ...INPUT, capacity: 10001 }));
    await assertFails(createEvent(userDb('admin'), { ...INPUT, capacity: 1.5 }));
  });

  it('タイトルや会場が空、または長すぎる場合は作成できない', async () => {
    await assertFails(createEvent(userDb('admin'), { ...INPUT, title: '' }));
    await assertFails(createEvent(userDb('admin'), { ...INPUT, title: 'あ'.repeat(101) }));
    await assertFails(createEvent(userDb('admin'), { ...INPUT, venue: '' }));
    await assertFails(createEvent(userDb('admin'), { ...INPUT, body: 'あ'.repeat(10001) }));
    await assertFails(createEvent(userDb('admin'), { ...INPUT, address: 'あ'.repeat(201) }));
  });

  it('本文と住所は空でも作成できる', async () => {
    await assertSucceeds(createEvent(userDb('admin'), { ...INPUT, body: '', address: '' }));
  });

  it('申込数を 0 以外にして作成できない', async () => {
    await assertFails(rawCreate(userDb('admin'), { registrationCount: 3 }));
  });

  it('作成日時をサーバーの時刻以外にして作成できない', async () => {
    await assertFails(rawCreate(userDb('admin'), { createdAt: Timestamp.fromMillis(0) }));
  });

  it('決まっていない項目を足して作成できない', async () => {
    await assertFails(rawCreate(userDb('admin'), { extra: 'x' }));
  });
});

// ---------------------------------------------------------------------------
// 編集
// ---------------------------------------------------------------------------

describe('編集', () => {
  beforeEach(async () => {
    await seedEvent('ev', { registrationCount: 5 });
  });

  it('管理者は編集でき、下書きに戻すこともできる', async () => {
    await assertSucceeds(updateEvent(userDb('admin'), 'ev', { ...INPUT, title: '新しいタイトル' }));
    await assertSucceeds(updateEvent(userDb('owner'), 'ev', { ...INPUT, title: '新しいタイトル', published: false }));
    const event = await getEvent(userDb('admin'), 'ev');
    expect(event?.title).toBe('新しいタイトル');
    expect(event?.published).toBe(false);
    expect(event?.registrationCount).toBe(5);
  });

  it('印を付ける欄の名前は、ない古いイベントにも付けられ、20 文字まで。空なら「集金」として読む', async () => {
    expect(checkLabelOf((await getEvent(userDb('admin'), 'ev'))!)).toBe('集金');
    await assertSucceeds(updateEvent(userDb('admin'), 'ev', { ...INPUT, checkLabel: '同意書' }));
    expect(checkLabelOf((await getEvent(userDb('admin'), 'ev'))!)).toBe('同意書');
    await assertFails(updateEvent(userDb('admin'), 'ev', { ...INPUT, checkLabel: 'あ'.repeat(21) }));
    await assertSucceeds(updateEvent(userDb('admin'), 'ev', { ...INPUT, checkLabel: '' }));
    expect(checkLabelOf((await getEvent(userDb('admin'), 'ev'))!)).toBe('集金');
  });

  it('管理者は中止にでき、元にも戻せる。申込数は変わらない', async () => {
    await assertSucceeds(updateEvent(userDb('admin'), 'ev', { ...INPUT, cancelled: true }));
    expect((await getEvent(userDb('admin'), 'ev'))?.cancelled).toBe(true);
    expect((await getEvent(userDb('admin'), 'ev'))?.registrationCount).toBe(5);
    await assertSucceeds(updateEvent(userDb('admin'), 'ev', { ...INPUT, cancelled: false }));
    expect((await getEvent(userDb('admin'), 'ev'))?.cancelled).toBe(false);
  });

  it('中止は真偽値でなければならない', async () => {
    const db = userDb('admin');
    await assertFails(updateDoc(doc(db, 'events', 'ev'), { cancelled: 'yes', updatedAt: serverTimestamp() }));
  });

  it('参加者は中止にできない', async () => {
    await assertFails(updateEvent(userDb('alice'), 'ev', { ...INPUT, cancelled: true }));
  });

  it('参加者は編集できない', async () => {
    await assertFails(updateEvent(userDb('alice'), 'ev', { ...INPUT, title: '書き換え' }));
  });

  it('定員を申込数と同じまで減らせるが、それより少なくはできない', async () => {
    await assertSucceeds(updateEvent(userDb('admin'), 'ev', { ...INPUT, capacity: 5 }));
    await assertFails(updateEvent(userDb('admin'), 'ev', { ...INPUT, capacity: 4 }));
  });

  it('申込があっても、定員なしにはできる', async () => {
    await assertSucceeds(updateEvent(userDb('admin'), 'ev', { ...INPUT, capacity: null }));
  });

  it('申込数と作成日時は変えられない', async () => {
    const db = userDb('admin');
    await assertFails(updateDoc(doc(db, 'events', 'ev'), { registrationCount: 0, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, 'events', 'ev'), { createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  });

  it('更新日時を変えずには編集できない', async () => {
    await assertFails(updateDoc(doc(userDb('admin'), 'events', 'ev'), { title: '更新日時なし' }));
  });

  it('入力の確かめは作成と同じ（終了が開始より前なら編集できない）', async () => {
    await assertFails(updateEvent(userDb('admin'), 'ev', { ...INPUT, endAt: new Date(base - 1000) }));
  });

  it('Actions がメールの送信日時などを書き足したあとも編集できる', async () => {
    await seed((db) => updateDoc(doc(db, 'events', 'ev'), { remindedAt: Timestamp.now() }));
    await assertSucceeds(updateEvent(userDb('admin'), 'ev', { ...INPUT, title: '書き足し後の編集' }));
  });

  it('Actions が書き足した項目を、管理者は変えられない', async () => {
    await seed((db) => updateDoc(doc(db, 'events', 'ev'), { remindedAt: Timestamp.now() }));
    await assertFails(updateDoc(doc(userDb('admin'), 'events', 'ev'), { remindedAt: null, updatedAt: serverTimestamp() }));
  });
});

// ---------------------------------------------------------------------------
// 削除
// ---------------------------------------------------------------------------

describe('削除', () => {
  it('申込がないイベントは、管理者が削除できる', async () => {
    await seedEvent('empty');
    await assertSucceeds(deleteEvent(userDb('admin'), 'empty'));
    let found = true;
    await seed(async (db) => {
      found = (await getDoc(doc(db, 'events', 'empty'))).exists();
    });
    expect(found).toBe(false);
  });

  it('申込があるイベントは削除できない', async () => {
    await seedEvent('busy', { registrationCount: 1 });
    await assertFails(deleteEvent(userDb('admin'), 'busy'));
    await assertFails(deleteEvent(userDb('owner'), 'busy'));
  });

  it('参加者は削除できない', async () => {
    await seedEvent('empty');
    await assertFails(deleteEvent(userDb('alice'), 'empty'));
  });
});

// ---------------------------------------------------------------------------
// オンラインと接続先（events/{id}/private/online）
// ---------------------------------------------------------------------------

describe('オンラインと接続先', () => {
  const ONLINE: EventInput = { ...INPUT, online: true, venue: '', address: '', onlineAccess: 'https://meet.example.com/abc' };

  async function seedRegistration(eventId: string, uid: string) {
    await seed((db) =>
      setDoc(doc(db, 'events', eventId, 'registrations', uid), {
        uid,
        realName: `${uid} 本名`,
        nickname: uid,
        email: `${uid}@example.com`,
        createdAt: Timestamp.now(),
      }),
    );
  }

  async function storedAccess(eventId: string): Promise<string | null> {
    let access: string | null = null;
    await seed(async (db) => {
      const snap = await getDoc(doc(db, 'events', eventId, 'private', 'online'));
      access = snap.exists() ? (snap.get('access') as string) : null;
    });
    return access;
  }

  it('オンラインで作ると、会場は「オンライン」、住所は空になり、接続先は別に保存する', async () => {
    const id = await assertSucceeds(createEvent(userDb('admin'), ONLINE));
    const event = await getEvent(userDb('admin'), id);
    expect(event?.online).toBe(true);
    expect(event?.venue).toBe('オンライン');
    expect(event?.address).toBe('');
    expect(event).not.toHaveProperty('onlineAccess');
    expect(await storedAccess(id)).toBe(ONLINE.onlineAccess);
  });

  it('接続先が空なら、オンラインでも接続先は保存しない', async () => {
    const id = await assertSucceeds(createEvent(userDb('admin'), { ...ONLINE, onlineAccess: '' }));
    expect(await storedAccess(id)).toBeNull();
  });

  it('オンラインなのに会場を「オンライン」以外にしたり、住所を入れたりはできない', async () => {
    await assertFails(rawCreate(userDb('admin'), { online: true }));
    await assertFails(rawCreate(userDb('admin'), { online: true, venue: 'オンライン', address: '奈良' }));
    await assertSucceeds(rawCreate(userDb('admin'), { online: true, venue: 'オンライン', address: '' }));
  });

  it('online を入れずには作成できない', async () => {
    await assertFails(
      setDoc(doc(collection(userDb('admin'), 'events')), {
        title: INPUT.title,
        body: INPUT.body,
        startAt: Timestamp.fromDate(INPUT.startAt),
        endAt: Timestamp.fromDate(INPUT.endAt),
        deadlineAt: Timestamp.fromDate(INPUT.deadlineAt!),
        venue: INPUT.venue,
        address: INPUT.address,
        capacity: INPUT.capacity,
        published: true,
        registrationCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it('online がない古いイベントも、編集してオンラインにできる。会場に戻すと接続先は消える', async () => {
    await seedEvent('old');
    await assertSucceeds(updateEvent(userDb('admin'), 'old', ONLINE));
    expect(await storedAccess('old')).toBe(ONLINE.onlineAccess);
    await assertSucceeds(updateEvent(userDb('admin'), 'old', INPUT));
    const event = await getEvent(userDb('admin'), 'old');
    expect(event?.online).toBe(false);
    expect(event?.venue).toBe(INPUT.venue);
    expect(await storedAccess('old')).toBeNull();
  });

  it('online がない古いイベントは、会場で開くものとして読める', async () => {
    await seedEvent('old');
    expect((await getEvent(userDb('alice'), 'old'))?.online).toBe(false);
  });

  describe('接続先の読み取り', () => {
    beforeEach(async () => {
      await createEventWithId('on');
      await seedRegistration('on', 'alice');
      await seedMember('bob', 'member');
    });

    async function createEventWithId(id: string) {
      await seedEvent(id, { online: true, venue: 'オンライン', address: '' });
      await seed((db) => setDoc(doc(db, 'events', id, 'private', 'online'), { access: 'https://meet.example.com/abc' }));
    }

    it('申し込んだ人は読める', async () => {
      expect(await assertSucceeds(getOnlineAccess(userDb('alice'), 'on'))).toBe('https://meet.example.com/abc');
    });

    it('申し込んでいないメンバー、メンバーでない人、ログインしていない人は読めない', async () => {
      await assertFails(getOnlineAccess(userDb('bob'), 'on'));
      await assertFails(getOnlineAccess(userDb('stranger'), 'on'));
      await assertFails(getOnlineAccess(guestDb(), 'on'));
    });

    it('管理者は申し込んでいなくても読める', async () => {
      await assertSucceeds(getOnlineAccess(userDb('admin'), 'on'));
      await assertSucceeds(getOnlineAccess(userDb('owner'), 'on'));
    });

    it('まだ接続先がなければ、空文字になる', async () => {
      await seedEvent('tbd', { online: true, venue: 'オンライン', address: '' });
      await seedRegistration('tbd', 'alice');
      expect(await assertSucceeds(getOnlineAccess(userDb('alice'), 'tbd'))).toBe('');
    });
  });

  it('接続先を書けるのは管理者だけ。項目と文字数も確かめる', async () => {
    await seedEvent('on', { online: true, venue: 'オンライン', address: '' });
    await seedRegistration('on', 'alice');
    const ref = (db: Firestore) => doc(db, 'events', 'on', 'private', 'online');
    await assertFails(setDoc(ref(userDb('alice')), { access: 'https://evil.example.com' }));
    await assertSucceeds(setDoc(ref(userDb('admin')), { access: 'あ'.repeat(1000) }));
    await assertFails(setDoc(ref(userDb('admin')), { access: 'あ'.repeat(1001) }));
    await assertFails(setDoc(ref(userDb('admin')), { access: '' }));
    await assertFails(setDoc(ref(userDb('admin')), { access: 'x', extra: 1 }));
  });

  it('イベントを削除すると、接続先も消える', async () => {
    const id = await createEvent(userDb('admin'), ONLINE);
    await assertSucceeds(deleteEvent(userDb('admin'), id));
    expect(await storedAccess(id)).toBeNull();
  });
});
