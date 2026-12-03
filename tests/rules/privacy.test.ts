// 個人情報の扱い（group/profile の privacyPolicy）と、もうメンバーでない人の記録を消す（web/src/lib/erase.ts）ルール
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { Timestamp, deleteDoc, deleteField, doc, getDoc, getDocs, collection, setDoc, updateDoc, type Firestore } from 'firebase/firestore';
import { ERASED_NAME, erasePerson } from '../../web/src/lib/erase';
import { updatePrivacyPolicy } from '../../web/src/lib/group';
import type { Role } from '../../web/src/lib/membership';

const DAY = 24 * 60 * 60 * 1000;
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

function userDb(uid: string): Firestore {
  return env
    .authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true })
    .firestore() as unknown as Firestore;
}

/** イベントと、その申込・参加者の一覧を直接作る */
async function seedRegistration(eventId: string, uid: string, attendee = true) {
  const now = Date.now();
  await seed(async (db) => {
    await setDoc(doc(db, 'events', eventId), {
      title: 'イベント',
      body: '',
      startAt: Timestamp.fromMillis(now - 7 * DAY),
      endAt: Timestamp.fromMillis(now - 7 * DAY + 1),
      deadlineAt: Timestamp.fromMillis(now - 8 * DAY),
      venue: '会場',
      address: '',
      online: false,
      capacity: null,
      published: true,
      cancelled: false,
      registrationCount: 1,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });
    await setDoc(doc(db, 'events', eventId, 'registrations', uid), {
      uid,
      realName: `${uid} 本名`,
      nickname: uid,
      email: `${uid}@example.com`,
      comment: 'よろしく',
      createdAt: Timestamp.now(),
    });
    if (attendee) {
      await setDoc(doc(db, 'events', eventId, 'attendees', uid), {
        uid,
        nickname: uid,
        comment: 'よろしく',
        createdAt: Timestamp.now(),
      });
    }
  });
}

async function seedInquiry(id: string, uid: string) {
  await seed((db) =>
    setDoc(doc(db, 'inquiries', id), {
      uid,
      realName: `${uid} 本名`,
      nickname: uid,
      email: `${uid}@example.com`,
      subject: '質問',
      body: '本文',
      createdAt: Timestamp.now(),
    }),
  );
}

beforeEach(async () => {
  await env.clearFirestore();
  await seed((db) =>
    setDoc(doc(db, 'group', 'profile'), {
      name: 'グループ',
      description: '',
      ownerName: 'たろう',
      ownerUid: 'owner',
      createdAt: Timestamp.now(),
    }),
  );
  await seedMember('owner', 'owner');
  await seedMember('admin', 'admin');
  await seedMember('alice', 'member');
});

describe('個人情報の扱い', () => {
  it('特権管理者は書けて、空にもできる', async () => {
    await assertSucceeds(updatePrivacyPolicy(userDb('owner'), '# 個人情報の扱い'));
    expect((await read('group/profile'))?.privacyPolicy).toBe('# 個人情報の扱い');
    await assertSucceeds(updatePrivacyPolicy(userDb('owner'), ''));
  });

  it('管理者・参加者は書けない', async () => {
    await assertFails(updatePrivacyPolicy(userDb('admin'), '書き換え'));
    await assertFails(updatePrivacyPolicy(userDb('alice'), '書き換え'));
  });

  it('10000 文字まで', async () => {
    await assertSucceeds(updatePrivacyPolicy(userDb('owner'), 'あ'.repeat(10000)));
    await assertFails(updatePrivacyPolicy(userDb('owner'), 'あ'.repeat(10001)));
  });
});

describe('もうメンバーでない人の記録を消す', () => {
  it('申込を匿名にし、参加者の一覧もそろえ、問い合わせを消す', async () => {
    await seedRegistration('ev1', 'bob');
    await seedRegistration('ev2', 'bob', false);
    await seedInquiry('q1', 'bob');
    await seedInquiry('q2', 'alice');

    await assertSucceeds(erasePerson(userDb('admin'), 'bob', false));

    const reg = await read('events/ev1/registrations/bob');
    expect(reg).toMatchObject({ uid: 'bob', realName: ERASED_NAME, nickname: ERASED_NAME, email: '' });
    expect(reg?.comment).toBeUndefined();
    expect(await read('events/ev2/registrations/bob')).toMatchObject({ realName: ERASED_NAME, email: '' });
    const att = await read('events/ev1/attendees/bob');
    expect(att).toMatchObject({ nickname: ERASED_NAME });
    expect(att?.comment).toBeUndefined();
    // 申込数は変えない
    expect((await read('events/ev1'))?.registrationCount).toBe(1);
    expect(await read('inquiries/q1')).toBeUndefined();
    expect(await read('inquiries/q2')).toBeDefined();

    // もう一度実行しても失敗しない
    await assertSucceeds(erasePerson(userDb('admin'), 'bob', false));
  });

  it('掲示板の書き込みは、選んだときだけ消す', async () => {
    await seed(async (db) => {
      const base = { nickname: 'bob', body: '本文', createdAt: Timestamp.now() };
      await setDoc(doc(db, 'topics', 't1'), { ...base, uid: 'bob', title: 'bob の話題', lastPostedAt: Timestamp.now(), lastReplyId: null });
      await setDoc(doc(db, 'topics', 't2'), { ...base, uid: 'alice', nickname: 'alice', title: 'alice の話題', lastPostedAt: Timestamp.now(), lastReplyId: null });
      await setDoc(doc(db, 'topics', 't2', 'replies', 'r1'), { ...base, uid: 'bob' });
      await setDoc(doc(db, 'topics', 't2', 'replies', 'r2'), { ...base, uid: 'alice', nickname: 'alice' });
    });
    await assertSucceeds(erasePerson(userDb('admin'), 'bob', false));
    expect(await read('topics/t1')).toBeDefined();

    await assertSucceeds(erasePerson(userDb('admin'), 'bob', true));
    expect(await read('topics/t1')).toBeUndefined();
    expect(await read('topics/t2/replies/r1')).toBeUndefined();
    expect(await read('topics/t2')).toBeDefined();
    expect(await read('topics/t2/replies/r2')).toBeDefined();
  });

  it('今のメンバーの申込は匿名にできない', async () => {
    await seedRegistration('ev1', 'alice');
    await assertFails(
      updateDoc(doc(userDb('admin'), 'events', 'ev1', 'registrations', 'alice'), {
        realName: ERASED_NAME,
        nickname: ERASED_NAME,
        email: '',
        comment: deleteField(),
      }),
    );
  });

  it('参加者は、ほかの人の記録を消せない', async () => {
    await seedRegistration('ev1', 'bob');
    await assertFails(erasePerson(userDb('alice'), 'bob', false));
  });

  it('決まった値でしか書き換えられない（名前を別の名前にしたり、出欠を変えたりできない）', async () => {
    await seedRegistration('ev1', 'bob');
    const ref = doc(userDb('admin'), 'events', 'ev1', 'registrations', 'bob');
    await assertFails(updateDoc(ref, { realName: '別人', nickname: ERASED_NAME, email: '', comment: deleteField() }));
    await assertFails(updateDoc(ref, { realName: ERASED_NAME, nickname: ERASED_NAME, email: 'x@example.com', comment: deleteField() }));
    await assertFails(updateDoc(ref, { realName: ERASED_NAME, nickname: ERASED_NAME, email: '', comment: 'のこす' }));
    await assertFails(updateDoc(ref, { realName: ERASED_NAME, nickname: ERASED_NAME, email: '', comment: deleteField(), uid: 'carol' }));
    const att = doc(userDb('admin'), 'events', 'ev1', 'attendees', 'bob');
    await assertFails(updateDoc(att, { nickname: '別人', comment: deleteField() }));
    await assertFails(updateDoc(att, { nickname: ERASED_NAME, comment: 'のこす' }));
  });

  it('管理者は、もうメンバーでない人の申込を一覧で読める', async () => {
    await seedRegistration('ev1', 'bob');
    await assertSucceeds(getDocs(collection(userDb('admin'), 'events', 'ev1', 'registrations')));
  });
});

describe('Notify が最後に動いた日時（group/heartbeat）', () => {
  it('管理者は読めるが、書けない。参加者は読めない', async () => {
    await seed((db) => setDoc(doc(db, 'group', 'heartbeat'), { ranAt: Timestamp.now() }));
    await assertSucceeds(getDoc(doc(userDb('admin'), 'group', 'heartbeat')));
    await assertFails(getDoc(doc(userDb('alice'), 'group', 'heartbeat')));
    await assertFails(setDoc(doc(userDb('owner'), 'group', 'heartbeat'), { ranAt: Timestamp.now() }));
  });
});

describe('受け取れない宛先（mailErrors）', () => {
  beforeEach(async () => {
    await seedMember('owner', 'owner');
    await seedMember('admin', 'admin');
    await seedMember('alice', 'member');
    await seed((db) => setDoc(doc(db, 'mailErrors', 'alice@example.com'), { uid: 'alice', email: 'alice@example.com', error: 'x', at: Timestamp.now() }));
  });

  it('管理者は読めて消せる。メンバーは読めない', async () => {
    await assertFails(getDoc(doc(userDb('alice'), 'mailErrors', 'alice@example.com')));
    await assertSucceeds(getDocs(collection(userDb('admin'), 'mailErrors')));
    await assertSucceeds(deleteDoc(doc(userDb('admin'), 'mailErrors', 'alice@example.com')));
  });

  it('だれも書けない（書くのは Notify だけ）', async () => {
    const data = { uid: 'alice', email: 'alice@example.com', error: 'x', at: Timestamp.now() };
    await assertFails(setDoc(doc(userDb('owner'), 'mailErrors', 'bob@example.com'), data));
    await assertFails(updateDoc(doc(userDb('owner'), 'mailErrors', 'alice@example.com'), { error: 'y' }));
    await assertFails(deleteDoc(doc(userDb('alice'), 'mailErrors', 'alice@example.com')));
  });
});
