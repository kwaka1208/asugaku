// メールの受け取り方（members の noAnnouncements・boardDigest）と、イベントについての話題（topics の eventId）のルール
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { Timestamp, doc, getDoc, setDoc, updateDoc, type Firestore } from 'firebase/firestore';
import { createTopic, listEventTopics } from '../../web/src/lib/board';
import { updateMailPrefs, type Member, type Role } from '../../web/src/lib/membership';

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

function memberOf(uid: string, role: Role = 'member'): Member {
  return { uid, role, realName: `${uid} 本名`, nickname: uid, email: `${uid}@example.com`, joinedAt: Timestamp.now() };
}

function userDb(uid: string): Firestore {
  return env
    .authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true })
    .firestore() as unknown as Firestore;
}

async function seedEvent(id: string, published: boolean) {
  const now = Date.now();
  await seed((db) =>
    setDoc(doc(db, 'events', id), {
      title: `${id} のイベント`,
      body: '',
      startAt: Timestamp.fromMillis(now + 7 * DAY),
      endAt: Timestamp.fromMillis(now + 7 * DAY + 1),
      deadlineAt: Timestamp.fromMillis(now + 6 * DAY),
      venue: '会場',
      address: '',
      online: false,
      capacity: null,
      published,
      registrationCount: 0,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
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
  for (const [uid, role] of [['owner', 'owner'], ['admin', 'admin'], ['alice', 'member'], ['bob', 'member']] as const) {
    await seed((db) => setDoc(doc(db, 'members', uid), memberOf(uid, role)));
  }
});

describe('メールの受け取り方', () => {
  it('本人は変えられる', async () => {
    await assertSucceeds(updateMailPrefs(userDb('alice'), 'alice', { noAnnouncements: true, boardDigest: true }));
    expect(await read('members/alice')).toMatchObject({ noAnnouncements: true, boardDigest: true });
    await assertSucceeds(updateMailPrefs(userDb('alice'), 'alice', { noAnnouncements: false, boardDigest: false }));
  });

  it('ほかの人（管理者も）は変えられない', async () => {
    await assertFails(updateMailPrefs(userDb('bob'), 'alice', { noAnnouncements: true, boardDigest: false }));
    await assertFails(updateMailPrefs(userDb('admin'), 'alice', { noAnnouncements: true, boardDigest: false }));
  });

  it('真偽値だけ。ほかの項目は一緒に変えられない', async () => {
    await assertFails(updateDoc(doc(userDb('alice'), 'members', 'alice'), { noAnnouncements: 'yes' }));
    await assertFails(updateDoc(doc(userDb('alice'), 'members', 'alice'), { boardDigest: true, role: 'admin' }));
  });
});

describe('イベントについての話題', () => {
  it('公開中のイベントの ID を付けて立てられ、イベントごとに読める', async () => {
    await seedEvent('ev', true);
    const id = await createTopic(userDb('alice'), memberOf('alice'), { title: '持ち物', body: '何が要りますか', eventId: 'ev' });
    expect((await read(`topics/${id}`))?.eventId).toBe('ev');
    const topics = await listEventTopics(userDb('bob'), 'ev');
    expect(topics.map((t) => t.id)).toEqual([id]);
  });

  it('ないイベントや下書きのイベントの ID は付けられない', async () => {
    await seedEvent('draft', false);
    await assertFails(createTopic(userDb('alice'), memberOf('alice'), { title: 't', body: 'b', eventId: 'draft' }));
    await assertFails(createTopic(userDb('alice'), memberOf('alice'), { title: 't', body: 'b', eventId: 'none' }));
  });

  it('イベントの ID がなくても、これまでどおり立てられる', async () => {
    await assertSucceeds(createTopic(userDb('alice'), memberOf('alice'), { title: 't', body: 'b' }));
  });
});
