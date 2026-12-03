// 画面のビルドと同じく、Firestore の軽量版（lite）で画面の読み書きが動くかを確かめる（vitest.lite.config.ts で
// 'firebase/firestore' を lite に置き換える）。ルールのテストは通常版で動くので、lite だけの違いをここで拾う
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { initializeApp, deleteApp, type FirebaseApp } from 'firebase/app';
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore';
import * as liteSdk from 'firebase/firestore/lite';
import { createGroup, getGroup } from '../../web/src/lib/group';
import { getMember } from '../../web/src/lib/membership';
import { countApplications, getNoticeState, markSeen, subscribeNoticeState } from '../../web/src/lib/notices';
import { EMULATOR_PROJECT_ID } from '../../web/src/consts';

const apps: FirebaseApp[] = [];

function userDb(uid: string): Firestore {
  const app = initializeApp({ projectId: EMULATOR_PROJECT_ID }, `lite-${uid}-${apps.length}`);
  apps.push(app);
  const db = getFirestore(app);
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8180').split(':');
  connectFirestoreEmulator(db, host, Number(port), {
    mockUserToken: { sub: uid, user_id: uid, email: `${uid}@example.com`, email_verified: true },
  });
  return db;
}

async function clear() {
  await fetch(
    `http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${EMULATOR_PROJECT_ID}/databases/(default)/documents`,
    { method: 'DELETE' },
  );
}

beforeAll(clear);
afterAll(async () => {
  await clear();
  for (const app of apps) await deleteApp(app);
});

describe('Firestore の軽量版（lite）', () => {
  it('置き換えが効いている', () => {
    expect(getFirestore).toBe(liteSdk.getFirestore);
  });

  it('グループを作り、読み、件数を数え、新着の状態を読み書きできる', async () => {
    const db = userDb('owner');
    await createGroup(db, { uid: 'owner', email: 'owner@example.com' }, { name: 'テストの会', description: '', ownerName: '代表' }, {
      realName: '代表の本名',
      nickname: '代表',
    });
    expect((await getGroup(db))?.name).toBe('テストの会');
    expect((await getMember(db, 'owner'))?.role).toBe('owner');
    expect(await countApplications(db)).toBe(0);

    // 新着の状態：まだないので、作って今から数え始める
    let stop = () => {};
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('新着の状態を読めませんでした')), 5000);
      stop = subscribeNoticeState(db, 'owner', () => {
        if (getNoticeState('owner')) {
          clearTimeout(timer);
          resolve();
        }
      });
    });
    const before = getNoticeState('owner')!.board;
    await new Promise((r) => setTimeout(r, 1100));
    const at = Date.now();
    await markSeen(db, 'owner', 'board', at);
    expect(getNoticeState('owner')!.board).toBe(at);
    expect(at).toBeGreaterThan(before);
    stop();
  });
});
