// 新着の知らせ（notices/{uid}）のルールと、画面の読み書き（web/src/lib/notices.ts）。
// 本人だけが読み書きでき、端末をまたいで同じところまで見たことになる
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { Timestamp, doc, getDoc, serverTimestamp, setDoc, updateDoc, type Firestore } from 'firebase/firestore';
import {
  getNoticeState,
  markSeen,
  markTopicRead,
  subscribeNoticeState,
  type NoticeState,
} from '../../web/src/lib/notices';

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

function userDb(uid: string): Firestore {
  return env
    .authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true })
    .firestore() as unknown as Firestore;
}

async function readNotices(uid: string) {
  let data: Record<string, unknown> | undefined;
  await seed(async (db) => {
    data = (await getDoc(doc(db, 'notices', uid))).data();
  });
  return data;
}

/** 購読して、条件に合う中身になるまで待つ */
async function waitState(db: Firestore, uid: string, ok: (s: NoticeState) => boolean): Promise<() => void> {
  let stop = () => {};
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('待ちきれませんでした')), 5000);
    const check = () => {
      const s = getNoticeState(uid);
      if (s && ok(s)) {
        clearTimeout(timer);
        resolve();
      }
    };
    stop = subscribeNoticeState(db, uid, check);
    check();
  });
  return stop;
}

beforeEach(async () => {
  await env.clearFirestore();
  await seed(async (db) => {
    for (const uid of ['alice', 'bob']) {
      await setDoc(doc(db, 'members', uid), {
        uid,
        role: 'member',
        realName: uid,
        nickname: uid,
        email: `${uid}@example.com`,
        joinedAt: Timestamp.now(),
      });
    }
  });
});

describe('ルール', () => {
  it('本人は読み書きでき、ほかの人は読めも書けもしない', async () => {
    const data = { boardSeenAt: serverTimestamp(), registrationsSeenAt: serverTimestamp(), readTopics: {} };
    await assertSucceeds(setDoc(doc(userDb('alice'), 'notices', 'alice'), data));
    await assertSucceeds(getDoc(doc(userDb('alice'), 'notices', 'alice')));
    await assertFails(getDoc(doc(userDb('bob'), 'notices', 'alice')));
    await assertFails(setDoc(doc(userDb('bob'), 'notices', 'alice'), data));
  });

  it('メンバーでない人は作れない', async () => {
    await assertFails(setDoc(doc(userDb('carol'), 'notices', 'carol'), { boardSeenAt: serverTimestamp() }));
  });

  it('決まった項目と型だけ。未来の日時と、多すぎる話題は書けない', async () => {
    const ref = doc(userDb('alice'), 'notices', 'alice');
    await assertFails(setDoc(ref, { boardSeenAt: serverTimestamp(), other: 1 }));
    await assertFails(setDoc(ref, { boardSeenAt: 'yesterday' }));
    await assertFails(setDoc(ref, { boardSeenAt: Timestamp.fromMillis(Date.now() + 60 * 60 * 1000) }));
    const many = Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`t${i}`, Timestamp.now()]));
    await assertFails(setDoc(ref, { readTopics: many }));
    await assertSucceeds(setDoc(ref, { readTopics: { t1: Timestamp.now() } }));
    await assertFails(updateDoc(ref, { readTopics: 'x' }));
  });
});

describe('画面の読み書き', () => {
  it('まだなければ、今から数え始めるドキュメントを作る', async () => {
    const before = Date.now() - 60_000;
    const stop = await waitState(userDb('alice'), 'alice', () => true);
    // 画面には書き込みが届く前の値が先に出るので、サーバーに書き終わるまで待つ
    let data = await readNotices('alice');
    for (let i = 0; !data && i < 50; i++) {
      await new Promise((r) => setTimeout(r, 100));
      data = await readNotices('alice');
    }
    stop();
    expect((data?.boardSeenAt as Timestamp).toMillis()).toBeGreaterThan(before);
    expect((data?.registrationsSeenAt as Timestamp).toMillis()).toBeGreaterThan(before);
  });

  it('見た日時は進むだけで、別の端末からも同じ値が見える', async () => {
    await seed((db) =>
      setDoc(doc(db, 'notices', 'alice'), {
        boardSeenAt: Timestamp.fromMillis(1000),
        registrationsSeenAt: Timestamp.fromMillis(1000),
        readTopics: {},
      }),
    );
    const db = userDb('alice');
    const stop = await waitState(db, 'alice', (s) => s.board === 1000);
    await markSeen(db, 'alice', 'board', 5000);
    await markSeen(db, 'alice', 'board', 3000);
    // 書けたら、読み直さなくても手元の値が進む
    expect(getNoticeState('alice')?.board).toBe(5000);
    stop();
    expect(((await readNotices('alice'))?.boardSeenAt as Timestamp).toMillis()).toBe(5000);
  });

  it('開いた話題を覚え、一覧を見た日時より前のものは捨てる', async () => {
    await seed((db) =>
      setDoc(doc(db, 'notices', 'alice'), {
        boardSeenAt: Timestamp.fromMillis(2000),
        registrationsSeenAt: Timestamp.fromMillis(1000),
        readTopics: { old: Timestamp.fromMillis(1500), keep: Timestamp.fromMillis(2500) },
      }),
    );
    const db = userDb('alice');
    const stop = await waitState(db, 'alice', (s) => s.board === 2000);
    await markTopicRead(db, 'alice', 'new', 3000);
    // 一覧を見た日時より前の書き込みは、覚えなくてよい
    await markTopicRead(db, 'alice', 'older', 1800);
    expect(getNoticeState('alice')?.readTopics).toEqual({ keep: 2500, new: 3000 });
    stop();
    const read = (await readNotices('alice'))?.readTopics as Record<string, Timestamp>;
    expect(Object.fromEntries(Object.entries(read).map(([k, v]) => [k, v.toMillis()]))).toEqual({ keep: 2500, new: 3000 });
  });
});
