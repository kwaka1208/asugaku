// ヘルプページ（/help、/admin/help）に載せるスクリーンショットを撮り直す。開発者が手元で使う。
// エミュレーターに見本のデータを入れ、スマホの幅の画面を撮って web/src/assets/help/ に保存する。
//
//   npm run emulators                                   # 別のターミナルで
//   npx vite --config web/vite.config.ts --port 5179    # 別のターミナルで
//   npm run help:screenshots
//
// エミュレーターのデータは消える。ブラウザは Chrome を使う。別の Chromium を使うときは、環境変数 CHROMIUM_PATH にパスを入れる。
// 画面を変えたときは、撮り直して、ヘルプの文と合っているかを確かめる
import { mkdirSync } from 'node:fs';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { Timestamp, getFirestore } from 'firebase-admin/firestore';
import { chromium, type Browser, type Page } from 'playwright-core';
import { EMULATOR_PROJECT_ID } from '../web/src/consts';

const BASE = process.env.HELP_BASE_URL ?? 'http://localhost:5179';
const FIRESTORE = '127.0.0.1:8180';
const AUTH = '127.0.0.1:9199';
const OUT = new URL('../web/src/assets/help/', import.meta.url);
/** 撮る範囲（CSS ピクセル）。画面の上から、この高さまで */
const WIDTH = 390;
const MAX_HEIGHT = 760;
const DAY = 24 * 60 * 60 * 1000;

process.env.FIRESTORE_EMULATOR_HOST = FIRESTORE;
const app = initializeApp({ projectId: EMULATOR_PROJECT_ID }, 'help-screenshots');
const db = getFirestore(app);

async function clearEmulators() {
  await fetch(`http://${FIRESTORE}/emulator/v1/projects/${EMULATOR_PROJECT_ID}/databases/(default)/documents`, { method: 'DELETE' });
  await fetch(`http://${AUTH}/emulator/v1/projects/${EMULATOR_PROJECT_ID}/accounts`, { method: 'DELETE' });
}

interface Person {
  key: string;
  email: string;
  realName: string;
  nickname: string;
}

const people = {
  owner: { key: 'owner', email: 'owner@example.com', realName: '佐藤 一郎', nickname: 'さとう' },
  alice: { key: 'alice', email: 'hanako@example.com', realName: '山田 花子', nickname: 'はなこ' },
  bob: { key: 'bob', email: 'taro@example.com', realName: '鈴木 太郎', nickname: 'たろう' },
  carol: { key: 'carol', email: 'midori@example.com', realName: '田中 みどり', nickname: 'みどり' },
} satisfies Record<string, Person>;

/** 画面の中で、エミュレーターのテスト用アカウントでログインし、uid を返す */
async function signIn(page: Page, person: Person): Promise<string> {
  await page.goto(`${BASE}/`);
  await page.waitForLoadState('load');
  // 画面の開発サーバー（Vite）が配る、Firebase の初期化のモジュールと Auth の SDK を読み込む
  return page.evaluate(async ({ sub, email, name }) => {
    const firebaseModule = '/src/lib/firebase.ts';
    const src = await fetch(firebaseModule).then((r) => r.text());
    const authUrl = src.match(/from "([^"]*firebase_auth[^"]*)"/)![1];
    const fb = await import(/* @vite-ignore */ firebaseModule);
    const a = await import(/* @vite-ignore */ authUrl);
    const cred = await a.signInWithCredential(
      fb.auth,
      a.GoogleAuthProvider.credential(JSON.stringify({ sub, email, email_verified: true, name })),
    );
    return cred.user.uid as string;
  }, { sub: person.key, email: person.email, name: person.realName });
}

async function newPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: WIDTH, height: MAX_HEIGHT },
    deviceScaleFactor: 2,
    timezoneId: 'Asia/Tokyo',
    locale: 'ja-JP',
    colorScheme: 'light',
  });
  return context.newPage();
}

interface ShotOptions {
  /** 撮る前に、入力欄を埋めるなどする */
  prepare?: (page: Page) => Promise<void>;
  /** 画面の一部だけを撮るときの、その部分のセレクター */
  element?: string;
}

/** 画面を開き、表示を待って、上から MAX_HEIGHT まで（element があればその部分）を撮る */
async function shot(page: Page, path: string, name: string, waitFor: string, options: ShotOptions = {}) {
  await page.goto(`${BASE}${path}`);
  await page.waitForSelector(waitFor);
  await options.prepare?.(page);
  // 入力欄を選んだ枠が写らないようにする
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.waitForTimeout(500);
  const file = { path: new URL(`${name}.jpg`, OUT).pathname, type: 'jpeg' as const, quality: 80 };
  if (options.element) await page.locator(options.element).screenshot(file);
  else await page.screenshot(file);
  console.log(`撮りました：${name}.jpg（${path}）`);
}

function member(uid: string, p: Person, role: string, joinedDaysAgo: number, tags?: string[]) {
  return {
    uid,
    role,
    realName: p.realName,
    nickname: p.nickname,
    email: p.email,
    joinedAt: Timestamp.fromMillis(Date.now() - joinedDaysAgo * DAY),
    welcomedAt: Timestamp.now(),
    ...(tags ? { tags } : {}),
  };
}

/** 日本時間の、今日から days 日後の hour 時 */
function jst(days: number, hour: number): Timestamp {
  const d = new Date(Date.now() + 9 * 60 * 60 * 1000 + days * DAY);
  return Timestamp.fromMillis(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hour - 9));
}

async function seed(uids: Record<'owner' | 'alice' | 'bob' | 'carol', string>) {
  const now = Timestamp.now();
  await db.doc('group/profile').set({
    name: 'まちのプログラミング教室',
    description: '月に 1 回、公民館でプログラミングを楽しむ会です。',
    ownerName: '佐藤 一郎',
    ownerUid: uids.owner,
    createdAt: now,
  });
  await db.doc(`members/${uids.owner}`).set(member(uids.owner, people.owner, 'owner', 200));
  await db.doc(`members/${uids.alice}`).set(member(uids.alice, people.alice, 'member', 90, ['2026年度']));
  await db.doc(`members/${uids.bob}`).set(member(uids.bob, people.bob, 'admin', 150, ['運営']));
  await db.doc(`directory/${uids.owner}`).set({ uid: uids.owner, nickname: 'さとう', bio: '教室の世話役です。', url: '' });
  await db.doc(`directory/${uids.alice}`).set({ uid: uids.alice, nickname: 'はなこ', bio: '親子で参加しています。', url: '' });
  await db
    .doc(`directory/${uids.bob}`)
    .set({ uid: uids.bob, nickname: 'たろう', bio: 'ゲームづくりが好きです。', url: 'https://example.com' });
  await db.doc(`applications/${uids.carol}`).set({
    uid: uids.carol,
    realName: people.carol.realName,
    nickname: people.carol.nickname,
    reason: '子どもと一緒にプログラミングを始めたいです。',
    email: people.carol.email,
    createdAt: now,
    notifiedAt: now,
  });

  const events = [
    { id: 'scratch', title: 'Scratch でゲームをつくろう', days: 10, venue: '中部公民館 第 1 会議室', address: '○○市中町 1-2-3', count: 8, capacity: 12 },
    { id: 'online', title: 'オンラインもくもく会', days: 17, venue: 'オンライン', address: '', count: 3, capacity: null, online: true },
    { id: 'past', title: 'はじめてのプログラミング', days: -20, venue: '中部公民館 第 1 会議室', address: '○○市中町 1-2-3', count: 10, capacity: 12 },
  ];
  for (const e of events) {
    await db.doc(`events/${e.id}`).set({
      title: e.title,
      body: '## 内容\n\n- 簡単なゲームをつくります\n- パソコンは貸し出します\n\n## 持ち物\n\n- 筆記用具',
      startAt: jst(e.days, 10),
      endAt: jst(e.days, 12),
      deadlineAt: jst(e.days - 2, 23),
      venue: e.venue,
      address: e.address,
      online: e.online === true,
      capacity: e.capacity,
      published: true,
      registrationCount: e.count,
      createdAt: now,
      updatedAt: now,
    });
  }
  for (const id of ['scratch', 'past']) {
    await db.doc(`events/${id}/registrations/${uids.alice}`).set({
      uid: uids.alice,
      realName: people.alice.realName,
      nickname: people.alice.nickname,
      email: people.alice.email,
      createdAt: now,
      confirmedAt: now,
    });
  }

  const topics = [
    { id: 't1', uid: uids.bob, nickname: 'たろう', title: '次回のお菓子係', body: '次回のお菓子係を募集します。', hoursAgo: 3 },
    { id: 't2', uid: uids.alice, nickname: 'はなこ', title: 'おすすめの本はありますか', body: '子ども向けの入門書を探しています。', hoursAgo: 26 },
  ];
  for (const t of topics) {
    const at = Timestamp.fromMillis(Date.now() - t.hoursAgo * 60 * 60 * 1000);
    await db.doc(`topics/${t.id}`).set({
      uid: t.uid,
      nickname: t.nickname,
      title: t.title,
      body: t.body,
      createdAt: at,
      lastPostedAt: at,
      lastReplyId: null,
    });
  }
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  await clearEmulators();
  const browser = await chromium.launch(
    // 日付の入力欄などを日本の書き方で出すため、ブラウザの言語を日本語にする
    { args: ['--lang=ja-JP'], env: { ...process.env, LANG: 'ja_JP.UTF-8', LANGUAGE: 'ja' }, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'chrome' }) },
  );
  try {
    const pages = {
      guest: await newPage(browser),
      carol: await newPage(browser),
      alice: await newPage(browser),
      owner: await newPage(browser),
    };
    const uids = {
      owner: await signIn(pages.owner, people.owner),
      alice: await signIn(pages.alice, people.alice),
      carol: await signIn(pages.carol, people.carol),
      bob: 'bob-sample',
    };
    await seed(uids);

    // 参加者向け
    await shot(pages.guest, '/', 'top', 'text=Googleでログイン');
    await db.doc(`applications/${uids.carol}`).delete();
    await shot(pages.carol, '/join', 'join', 'button:has-text("申し込む")', {
      prepare: async (page) => {
        await page.getByLabel('ニックネーム').fill(people.carol.nickname);
        await page.getByLabel('参加申し込みの理由').fill('子どもと一緒にプログラミングを始めたいです。');
      },
    });
    await shot(pages.alice, '/events', 'events', 'text=Scratch でゲームをつくろう');
    await shot(pages.alice, '/events/online', 'event-detail', 'button:has-text("申し込む")');
    await shot(pages.alice, '/me', 'mypage', 'text=これから参加するイベント');
    await shot(pages.alice, '/members', 'members', 'text=親子で参加しています。');
    await shot(pages.alice, '/board', 'board', 'text=次回のお菓子係');
    await shot(pages.alice, '/contact', 'contact', 'h1');

    // 管理者向け（申し込みの承認を撮るために、申し込みを戻す）
    await db.doc(`applications/${uids.carol}`).set({
      uid: uids.carol,
      realName: people.carol.realName,
      nickname: people.carol.nickname,
      reason: '子どもと一緒にプログラミングを始めたいです。',
      email: people.carol.email,
      createdAt: Timestamp.now(),
      notifiedAt: Timestamp.now(),
    });
    await shot(pages.owner, '/admin/applications', 'admin-applications', 'text=参加者として承認する');
    await shot(pages.owner, '/admin/events/scratch', 'admin-event-edit', 'input[value="Scratch でゲームをつくろう"]');
    await shot(pages.owner, '/admin/members', 'admin-members', 'text=山田 花子');
    await shot(pages.owner, '/admin/mails/new', 'admin-mail', 'text=宛先');
    await shot(pages.owner, '/admin/settings', 'admin-settings', 'text=配色');
    await shot(pages.owner, '/admin/settings', 'admin-board', '#settings-board', { element: 'section[aria-labelledby="settings-board"]' });
  } finally {
    await browser.close();
    await deleteApp(app);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
