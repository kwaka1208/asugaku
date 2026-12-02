// キャンセル待ち（events/{eventId}/waitlist/{uid}）と繰り上げのルール
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { Timestamp, doc, getDoc, getDocs, collection, setDoc, type Firestore } from 'firebase/firestore';
import type { Member, Role } from '../../web/src/lib/membership';
import { cancelRegistration, register } from '../../web/src/lib/registrations';
import {
  getMyWaitlistEntry,
  joinWaitlist,
  leaveWaitlist,
  listWaitlist,
  promoteFromWaitlist,
  removeFromWaitlist,
} from '../../web/src/lib/waitlist';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-fireside',
    firestore: { rules: readFileSync('firebase/firestore.rules', 'utf8') },
  });
});

afterAll(async () => {
  await env?.cleanup();
});

async function seed(fn: (db: Firestore) => Promise<unknown>) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await fn(ctx.firestore() as unknown as Firestore);
  });
}

async function read(path: string) {
  let data: Record<string, unknown> | undefined;
  await seed(async (db) => {
    data = (await getDoc(doc(db, path))).data();
  });
  return data;
}

function memberOf(uid: string, role: Role = 'member'): Member {
  return { uid, role, realName: `${uid} 本名`, nickname: uid, email: `${uid}@example.com`, joinedAt: Timestamp.now() };
}

function userDb(uid: string): Firestore {
  return env
    .authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true })
    .firestore() as unknown as Firestore;
}

/** 定員 1 人のイベント。registered の人が申し込んでいる */
async function seedEvent(overrides: Record<string, unknown> = {}, registered: string[] = ['alice']) {
  const now = Date.now();
  await seed(async (db) => {
    await setDoc(doc(db, 'events', 'ev'), {
      title: 'イベント',
      body: '',
      startAt: Timestamp.fromMillis(now + 7 * DAY),
      endAt: Timestamp.fromMillis(now + 7 * DAY + 2 * HOUR),
      deadlineAt: Timestamp.fromMillis(now + 6 * DAY),
      venue: '会場',
      address: '',
      online: false,
      capacity: 1,
      published: true,
      registrationCount: registered.length,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
      ...overrides,
    });
    for (const uid of registered) {
      const m = memberOf(uid);
      await setDoc(doc(db, 'events', 'ev', 'registrations', uid), {
        uid,
        realName: m.realName,
        nickname: m.nickname,
        email: m.email,
        createdAt: Timestamp.now(),
      });
    }
  });
}

beforeEach(async () => {
  await env.clearFirestore();
  for (const [uid, role] of [['owner', 'owner'], ['admin', 'admin'], ['alice', 'member'], ['bob', 'member'], ['carol', 'member']] as const) {
    await seed((db) => setDoc(doc(db, 'members', uid), memberOf(uid, role)));
  }
});

describe('登録と取り消し', () => {
  it('満員のイベントに、本人が登録・取り消しでき、人数がそろう', async () => {
    await seedEvent();
    await assertSucceeds(joinWaitlist(userDb('bob'), 'ev', memberOf('bob'), 'よろしく'));
    expect((await read('events/ev'))?.waitlistCount).toBe(1);
    expect(await getMyWaitlistEntry(userDb('bob'), 'ev', 'bob')).toMatchObject({ uid: 'bob', comment: 'よろしく' });
    await assertSucceeds(leaveWaitlist(userDb('bob'), 'ev', 'bob'));
    expect((await read('events/ev'))?.waitlistCount).toBe(0);
  });

  it('空きがあるイベント、定員なし、締切後、中止、下書きには登録できない', async () => {
    await seedEvent({ capacity: 2 });
    await assertFails(joinWaitlist(userDb('bob'), 'ev', memberOf('bob')));
    await seedEvent({ capacity: null });
    await assertFails(joinWaitlist(userDb('bob'), 'ev', memberOf('bob')));
    await seedEvent({ deadlineAt: Timestamp.fromMillis(Date.now() - HOUR) });
    await assertFails(joinWaitlist(userDb('bob'), 'ev', memberOf('bob')));
    await seedEvent({ cancelled: true });
    await assertFails(joinWaitlist(userDb('bob'), 'ev', memberOf('bob')));
    await seedEvent({ published: false });
    await assertFails(joinWaitlist(userDb('bob'), 'ev', memberOf('bob')));
  });

  it('申し込んでいる人、ほかの人の分、名前を変えた登録はできない', async () => {
    await seedEvent();
    await assertFails(joinWaitlist(userDb('alice'), 'ev', memberOf('alice')));
    await assertFails(joinWaitlist(userDb('carol'), 'ev', memberOf('bob')));
    await assertFails(joinWaitlist(userDb('bob'), 'ev', { ...memberOf('bob'), realName: '別人' }));
  });

  it('人数を増やさずに登録したり、ほかの人のキャンセル待ちを消したりできない', async () => {
    await seedEvent();
    await assertFails(
      setDoc(doc(userDb('bob'), 'events', 'ev', 'waitlist', 'bob'), {
        uid: 'bob',
        realName: 'bob 本名',
        nickname: 'bob',
        email: 'bob@example.com',
        createdAt: Timestamp.now(),
      }),
    );
    await assertSucceeds(joinWaitlist(userDb('bob'), 'ev', memberOf('bob')));
    await assertFails(leaveWaitlist(userDb('carol'), 'ev', 'bob'));
  });

  it('読めるのは本人と管理者だけ', async () => {
    await seedEvent();
    await joinWaitlist(userDb('bob'), 'ev', memberOf('bob'));
    await assertFails(getDoc(doc(userDb('carol'), 'events', 'ev', 'waitlist', 'bob')));
    await assertFails(getDocs(collection(userDb('carol'), 'events', 'ev', 'waitlist')));
    expect((await listWaitlist(userDb('admin'), 'ev')).map((w) => w.uid)).toEqual(['bob']);
  });

  it('キャンセル待ちの人がいるあいだは、空きが出ても、ほかの人は申し込めない', async () => {
    await seedEvent();
    await joinWaitlist(userDb('bob'), 'ev', memberOf('bob'));
    await cancelRegistration(userDb('alice'), 'ev', 'alice');
    await assertFails(register(userDb('carol'), 'ev', memberOf('carol')));
    await assertFails(register(userDb('bob'), 'ev', memberOf('bob')));
    // ほかの人もキャンセル待ちには並べる
    await assertSucceeds(joinWaitlist(userDb('carol'), 'ev', memberOf('carol')));
  });
});

describe('繰り上げ', () => {
  it('空きがあれば、管理者が繰り上げられる。申込はキャンセル待ちの内容を写し、人数がそろう', async () => {
    await seedEvent();
    await joinWaitlist(userDb('bob'), 'ev', memberOf('bob'), 'よろしく');
    await cancelRegistration(userDb('alice'), 'ev', 'alice');
    const [entry] = await listWaitlist(userDb('admin'), 'ev');
    await assertSucceeds(promoteFromWaitlist(userDb('admin'), 'ev', entry));
    expect(await read('events/ev/registrations/bob')).toMatchObject({
      uid: 'bob',
      realName: 'bob 本名',
      email: 'bob@example.com',
      comment: 'よろしく',
      fromWaitlist: true,
    });
    expect(await read('events/ev/waitlist/bob')).toBeUndefined();
    expect(await read('events/ev/attendees/bob')).toMatchObject({ nickname: 'bob', comment: 'よろしく' });
    expect(await read('events/ev')).toMatchObject({ registrationCount: 1, waitlistCount: 0 });
  });

  it('定員に空きがなければ繰り上げられない', async () => {
    await seedEvent();
    await joinWaitlist(userDb('bob'), 'ev', memberOf('bob'));
    const [entry] = await listWaitlist(userDb('admin'), 'ev');
    await assertFails(promoteFromWaitlist(userDb('admin'), 'ev', entry));
  });

  it('参加者は繰り上げられず、名前を書き換えて繰り上げることもできない', async () => {
    await seedEvent();
    await joinWaitlist(userDb('bob'), 'ev', memberOf('bob'));
    await cancelRegistration(userDb('alice'), 'ev', 'alice');
    const [entry] = await listWaitlist(userDb('admin'), 'ev');
    await assertFails(promoteFromWaitlist(userDb('carol'), 'ev', entry));
    await assertFails(promoteFromWaitlist(userDb('admin'), 'ev', { ...entry, realName: '別人' }));
  });

  it('もうメンバーでない人は繰り上げられない', async () => {
    await seedEvent();
    await joinWaitlist(userDb('bob'), 'ev', memberOf('bob'));
    await cancelRegistration(userDb('alice'), 'ev', 'alice');
    await seed((db) => import('firebase/firestore').then(({ deleteDoc }) => deleteDoc(doc(db, 'members', 'bob'))));
    const [entry] = await listWaitlist(userDb('admin'), 'ev');
    await assertFails(promoteFromWaitlist(userDb('admin'), 'ev', entry));
  });

  it('管理者は、キャンセル待ちから外せる', async () => {
    await seedEvent();
    await joinWaitlist(userDb('bob'), 'ev', memberOf('bob'));
    await assertFails(removeFromWaitlist(userDb('carol'), 'ev', 'bob'));
    await assertSucceeds(removeFromWaitlist(userDb('admin'), 'ev', 'bob'));
    expect(await read('events/ev')).toMatchObject({ waitlistCount: 0 });
    expect(await read('events/ev/waitlist/bob')).toBeUndefined();
  });

  it('キャンセル待ちがいなくなれば、また誰でも申し込める', async () => {
    await seedEvent();
    await joinWaitlist(userDb('bob'), 'ev', memberOf('bob'));
    await cancelRegistration(userDb('alice'), 'ev', 'alice');
    await leaveWaitlist(userDb('bob'), 'ev', 'bob');
    await assertSucceeds(register(userDb('carol'), 'ev', memberOf('carol')));
  });
});
