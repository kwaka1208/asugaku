// データの書き出し・取り込み（group/import の間の書き換え）と、別のサイトから来た人を新しい uid に移す（relinks）ルール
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
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { parseDataFile, type DataFile } from '../../web/src/lib/dataFile';
import { exportData, importData, isImporting } from '../../web/src/lib/dataTransfer';
import type { Role } from '../../web/src/lib/membership';
import { findImportedMember, getRelink, moveMember, moveRecords, relinkIfNeeded } from '../../web/src/lib/relink';

const PROJECT_ID = 'demo-fireside';
const DAY = 24 * 60 * 60 * 1000;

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

beforeEach(async () => {
  await env.clearFirestore();
});

/** uid とメールアドレス。サイトが変わると uid は変わるが、メールアドレスは同じ */
const emailOf = (name: string) => `${name}@example.com`;

function userDb(uid: string, name: string): Firestore {
  return env.authenticatedContext(uid, { email: emailOf(name), email_verified: true }).firestore() as unknown as Firestore;
}

async function seed(fn: (db: Firestore) => Promise<unknown>) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await fn(ctx.firestore() as unknown as Firestore);
  });
}

async function read(path: string): Promise<Record<string, unknown> | undefined> {
  let data: Record<string, unknown> | undefined;
  await seed(async (db) => {
    data = (await getDoc(doc(db, path))).data();
  });
  return data;
}

async function paths(col: string): Promise<string[]> {
  let ids: string[] = [];
  await seed(async (db) => {
    ids = (await getDocs(collection(db, col))).docs.map((d) => d.id).sort();
  });
  return ids;
}

const JOINED = Timestamp.fromMillis(Date.UTC(2026, 0, 2, 3, 4, 5) + 678);

function memberData(uid: string, name: string, role: Role) {
  return { uid, role, realName: `${name} 本名`, nickname: `${name}さん`, email: emailOf(name), joinedAt: JOINED };
}

/** 元のサイト（uid は old-*）のデータ。特権管理者 owner、管理者 admin、参加者 alice と bob */
async function seedOldSite() {
  const now = Date.now();
  await seed(async (db) => {
    await setDoc(doc(db, 'group', 'profile'), {
      name: '元のグループ',
      description: '説明',
      ownerName: 'オーナー',
      ownerUid: 'old-owner',
      createdAt: JOINED,
      accentColor: '#0f6e8c',
    });
    for (const [name, role] of [['owner', 'owner'], ['admin', 'admin'], ['alice', 'member'], ['bob', 'member']] as const) {
      await setDoc(doc(db, 'members', `old-${name}`), { ...memberData(`old-${name}`, name, role), welcomedAt: JOINED });
      await setDoc(doc(db, 'directory', `old-${name}`), { uid: `old-${name}`, nickname: `${name}さん`, bio: '', url: '' });
    }
    await updateDoc(doc(db, 'members', 'old-alice'), { tags: ['運営'] });
    await setDoc(doc(db, 'directory', 'old-alice'), {
      uid: 'old-alice',
      nickname: 'aliceさん',
      bio: 'こんにちは',
      url: 'https://example.com',
      photo: 'data:image/jpeg;base64,AAAA',
    });
    await setDoc(doc(db, 'applications', 'old-carol'), {
      uid: 'old-carol',
      realName: 'carol 本名',
      nickname: 'carolさん',
      reason: '参加したい',
      email: emailOf('carol'),
      createdAt: JOINED,
    });
    for (const [id, start] of [['future', 7 * DAY], ['past', -7 * DAY]] as const) {
      await setDoc(doc(db, 'events', id), {
        title: id,
        body: '',
        startAt: Timestamp.fromMillis(now + start),
        endAt: Timestamp.fromMillis(now + start + DAY / 12),
        deadlineAt: Timestamp.fromMillis(now + start - DAY),
        venue: 'オンライン',
        address: '',
        online: true,
        capacity: 10,
        published: true,
        registrationCount: 2,
        createdAt: JOINED,
        updatedAt: JOINED,
      });
      await setDoc(doc(db, 'events', id, 'private', 'online'), { access: 'https://meet.example.com/x' });
      for (const name of ['owner', 'alice']) {
        await setDoc(doc(db, 'events', id, 'registrations', `old-${name}`), {
          uid: `old-${name}`,
          realName: `${name} 本名`,
          nickname: `${name}さん`,
          email: emailOf(name),
          createdAt: JOINED,
          confirmedAt: JOINED,
        });
      }
    }
    await setDoc(doc(db, 'topics', 't1'), {
      uid: 'old-alice',
      nickname: 'aliceさん',
      title: '話題',
      body: '本文',
      createdAt: JOINED,
      lastPostedAt: JOINED,
      lastReplyId: 'r2',
    });
    await setDoc(doc(db, 'topics', 't1', 'replies', 'r1'), { uid: 'old-owner', nickname: 'ownerさん', body: '返信', createdAt: JOINED });
    await setDoc(doc(db, 'topics', 't1', 'replies', 'r2'), { uid: 'old-alice', nickname: 'aliceさん', body: '返信', createdAt: JOINED });
    await setDoc(doc(db, 'mails', 'm1'), {
      subject: '件名',
      body: '本文',
      recipients: [{ uid: 'old-alice', name: 'alice 本名', email: emailOf('alice') }],
      createdByUid: 'old-owner',
      createdByName: 'owner 本名',
      createdAt: JOINED,
      status: 'sent',
      deliveredUids: ['old-alice'],
    });
    await setDoc(doc(db, 'inquiries', 'q1'), {
      uid: 'old-alice',
      realName: 'alice 本名',
      nickname: 'aliceさん',
      email: emailOf('alice'),
      subject: '質問',
      body: '本文',
      createdAt: JOINED,
      notifiedAt: JOINED,
    });
  });
}

/** 新しいサイト：特権管理者（new-owner、メールアドレスは元と同じ）がグループを作っただけ */
async function seedNewSite(extra = false) {
  await seed(async (db) => {
    await setDoc(doc(db, 'group', 'profile'), {
      name: '新しいグループ',
      description: '',
      ownerName: 'オーナー',
      ownerUid: 'new-owner',
      createdAt: Timestamp.now(),
    });
    await setDoc(doc(db, 'members', 'new-owner'), memberData('new-owner', 'owner', 'owner'));
    await setDoc(doc(db, 'directory', 'new-owner'), { uid: 'new-owner', nickname: 'ownerさん', bio: '', url: '' });
    if (extra) {
      await setDoc(doc(db, 'members', 'new-dave'), memberData('new-dave', 'dave', 'member'));
      await setDoc(doc(db, 'directory', 'new-dave'), { uid: 'new-dave', nickname: 'daveさん', bio: '', url: '' });
      await setDoc(doc(db, 'topics', 'only-new'), { uid: 'new-dave', title: 'x' });
      await setDoc(doc(db, 'topics', 'only-new', 'replies', 'x'), { uid: 'new-dave' });
      await setDoc(doc(db, 'relinks', 'new-dave'), { uid: 'new-dave', oldUid: 'x', email: emailOf('dave'), createdAt: Timestamp.now() });
    }
  });
}

const owner = { uid: 'old-owner', email: emailOf('owner') };
const newOwner = { uid: 'new-owner', email: emailOf('owner') };

/** 元のサイトで書き出し、JSON の文字列を通して読み直したファイル */
async function exportOldSite(): Promise<DataFile> {
  await seedOldSite();
  const file = await exportData(userDb('old-owner', 'owner'), owner);
  await env.clearFirestore();
  return parseDataFile(JSON.stringify(file));
}

describe('書き出し', () => {
  it('特権管理者は、サブコレクションを含むすべてのデータを書き出せる', async () => {
    await seedOldSite();
    const file = await exportData(userDb('old-owner', 'owner'), owner);
    expect(file.ownerUid).toBe('old-owner');
    expect(file.documents.map((d) => d.path)).toEqual(
      expect.arrayContaining([
        'group/profile',
        'members/old-alice',
        'directory/old-alice',
        'applications/old-carol',
        'events/future',
        'events/future/private/online',
        'events/past/registrations/old-alice',
        'topics/t1/replies/r2',
        'mails/m1',
        'inquiries/q1',
      ]),
    );
    expect(file.documents).toHaveLength(1 + 4 + 4 + 1 + 2 * 4 + 3 + 1 + 1);
    const member = file.documents.find((d) => d.path === 'members/old-alice');
    expect(member?.data.joinedAt).toEqual({ $timestamp: '2026-01-02T03:04:05.678000000Z' });
  });

  it('管理者は取り込み中の印を作れない。印のないときは、特権管理者もふだんの確かめを通らない書き込みはできない', async () => {
    await seedOldSite();
    await assertFails(setDoc(doc(userDb('old-admin', 'admin'), 'group', 'import'), { uid: 'old-admin', startedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(userDb('old-owner', 'owner'), 'events', 'x'), { title: 'x' }));
    await assertFails(deleteDoc(doc(userDb('old-owner', 'owner'), 'events', 'past')));
  });
});

describe('取り込み', () => {
  it('別のサイトのデータを取り込むと、特権管理者の uid が取り込んだ人の uid に置き換わる', async () => {
    const file = await exportOldSite();
    await seedNewSite();
    await importData(userDb('new-owner', 'owner'), newOwner, file);

    expect(await read('group/profile')).toMatchObject({ name: '元のグループ', ownerUid: 'new-owner', accentColor: '#0f6e8c' });
    expect(await paths('members')).toEqual(['new-owner', 'old-admin', 'old-alice', 'old-bob']);
    expect(await read('members/new-owner')).toMatchObject({ uid: 'new-owner', role: 'owner', joinedAt: JOINED });
    expect(await read('members/old-alice')).toMatchObject({ tags: ['運営'], welcomedAt: JOINED });
    expect(await read('events/future/registrations/new-owner')).toMatchObject({ uid: 'new-owner' });
    expect(await read('events/future/private/online')).toEqual({ access: 'https://meet.example.com/x' });
    expect(await read('topics/t1/replies/r1')).toMatchObject({ uid: 'new-owner' });
    expect(await read('mails/m1')).toMatchObject({ createdByUid: 'new-owner', status: 'sent' });
    expect(await read('applications/old-carol')).toMatchObject({ reason: '参加したい' });
    expect(await isImporting(userDb('new-owner', 'owner'))).toBe(false);
  });

  it('いまのデータは消え、ファイルの内容に置き換わる', async () => {
    const file = await exportOldSite();
    await seedNewSite(true);
    await importData(userDb('new-owner', 'owner'), newOwner, file);
    expect(await paths('members')).not.toContain('new-dave');
    expect(await paths('directory')).not.toContain('new-dave');
    expect(await paths('topics')).toEqual(['t1']);
    expect(await read('topics/only-new/replies/x')).toBeUndefined();
    expect(await paths('relinks')).toEqual([]);
  });

  it('同じサイトに戻すと、uid はそのまま', async () => {
    await seedOldSite();
    const db = userDb('old-owner', 'owner');
    const file = parseDataFile(JSON.stringify(await exportData(db, owner)));
    await seed((d) => deleteDoc(doc(d, 'topics', 't1')));
    await importData(db, owner, file);
    expect(await read('topics/t1')).toMatchObject({ uid: 'old-alice' });
    expect(await read('group/profile')).toMatchObject({ ownerUid: 'old-owner' });
  });

  it('ファイルの特権管理者と違うメールアドレスの人は取り込めない', async () => {
    const file = await exportOldSite();
    await seedNewSite();
    await seed((db) => updateDoc(doc(db, 'members', 'new-owner'), { email: emailOf('other') }));
    await expect(importData(userDb('new-owner', 'other'), { uid: 'new-owner', email: emailOf('other') }, file)).rejects.toThrow(
      /同じ Google アカウント/,
    );
  });

  it('取り込み中でも、ほかの人を特権管理者にする、自分を消す、ownerUid を変えることはできない', async () => {
    await seedNewSite();
    const db = userDb('new-owner', 'owner');
    await assertSucceeds(setDoc(doc(db, 'group', 'import'), { uid: 'new-owner', startedAt: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(db, 'members', 'x'), memberData('x', 'x', 'admin')));
    await assertFails(setDoc(doc(db, 'members', 'y'), memberData('y', 'y', 'owner')));
    await assertFails(setDoc(doc(db, 'members', 'new-owner'), memberData('new-owner', 'owner', 'admin')));
    await assertFails(deleteDoc(doc(db, 'members', 'new-owner')));
    await assertFails(updateDoc(doc(db, 'group', 'profile'), { ownerUid: 'x' }));
    await assertFails(deleteDoc(doc(db, 'group', 'profile')));
    // 管理者は、印があっても書き換えられない
    await assertFails(setDoc(doc(userDb('x', 'x'), 'events', 'e'), { title: 'x' }));
  });

  it('多くのデータも取り込める（ルールの get の回数の上限に収まる）', async () => {
    await seedNewSite();
    const file = parseDataFile(
      JSON.stringify({
        format: 'fireside-data',
        version: 1,
        exportedAt: new Date().toISOString(),
        ownerUid: 'old-owner',
        ownerEmail: emailOf('owner'),
        documents: [
          { path: 'group/profile', data: { name: 'g', description: '', ownerName: 'o', ownerUid: 'old-owner' } },
          { path: 'members/old-owner', data: memberData('old-owner', 'owner', 'owner') },
          ...Array.from({ length: 150 }, (_, i) => [
            { path: `members/m${i}`, data: { ...memberData(`m${i}`, `m${i}`, 'member'), joinedAt: null } },
            { path: `events/e${i}`, data: { title: `e${i}`, registrationCount: 1 } },
            { path: `events/e${i}/registrations/m${i}`, data: { uid: `m${i}` } },
          ]).flat(),
        ],
      }),
    );
    await importData(userDb('new-owner', 'owner'), newOwner, file);
    expect(await paths('members')).toHaveLength(151);
    expect(await paths('events')).toHaveLength(150);
  });
});

describe('別のサイトから来た人を、新しい uid に移す', () => {
  async function imported() {
    const file = await exportOldSite();
    await seedNewSite();
    await importData(userDb('new-owner', 'owner'), newOwner, file);
  }

  it('初めてログインしたときに、members・自己紹介・申込・掲示板の書き込みが新しい uid に移る', async () => {
    await imported();
    const db = userDb('new-alice', 'alice');
    const user = { uid: 'new-alice', email: emailOf('alice') };
    expect(await relinkIfNeeded(db, user, false)).toBe(true);

    expect(await read('members/old-alice')).toBeUndefined();
    expect(await read('members/new-alice')).toEqual({
      ...memberData('new-alice', 'alice', 'member'),
      tags: ['運営'],
      welcomedAt: JOINED,
    });
    expect(await read('directory/old-alice')).toBeUndefined();
    expect(await read('directory/new-alice')).toMatchObject({ uid: 'new-alice', bio: 'こんにちは', photo: 'data:image/jpeg;base64,AAAA' });
    for (const id of ['future', 'past']) {
      expect(await read(`events/${id}/registrations/old-alice`)).toBeUndefined();
      expect(await read(`events/${id}/registrations/new-alice`)).toMatchObject({ uid: 'new-alice', confirmedAt: JOINED });
      expect(await read(`events/${id}`)).toMatchObject({ registrationCount: 2 });
    }
    expect(await read('topics/t1')).toMatchObject({ uid: 'new-alice' });
    expect(await read('topics/t1/replies/r2')).toMatchObject({ uid: 'new-alice' });
    expect(await read('topics/t1/replies/r1')).toMatchObject({ uid: 'new-owner' });
    expect((await getRelink(db, 'new-alice'))?.completedAt).toBeInstanceOf(Timestamp);
    // 2 回目からは何もしない
    expect(await relinkIfNeeded(db, user, true)).toBe(false);
  });

  it('掲示板を使わない設定のときも、自分の書き込みを移せる', async () => {
    await imported();
    await seed((db) => updateDoc(doc(db, 'group', 'profile'), { boardEnabled: false }));
    const db = userDb('new-alice', 'alice');
    expect(await relinkIfNeeded(db, { uid: 'new-alice', email: emailOf('alice') }, false)).toBe(true);
    expect(await read('topics/t1')).toMatchObject({ uid: 'new-alice' });
    expect(await read('topics/t1/replies/r2')).toMatchObject({ uid: 'new-alice' });
  });

  it('途中で止まっても、次にログインしたときに続きから移す', async () => {
    await imported();
    const db = userDb('new-alice', 'alice');
    const user = { uid: 'new-alice', email: emailOf('alice') };
    await moveMember(db, user, 'old-alice');
    expect(await read('events/past/registrations/old-alice')).toBeDefined();
    await relinkIfNeeded(db, user, true);
    expect(await read('events/past/registrations/new-alice')).toMatchObject({ uid: 'new-alice' });
    expect(await read('events/past/registrations/old-alice')).toBeUndefined();
  });

  it('取り込んだデータに自分の members がなければ、何もしない', async () => {
    await imported();
    const db = userDb('new-carol', 'carol');
    expect(await findImportedMember(db, { uid: 'new-carol', email: emailOf('carol') })).toBeNull();
    expect(await relinkIfNeeded(db, { uid: 'new-carol', email: emailOf('carol') }, false)).toBe(false);
  });

  it('メールアドレスの違う人は、ほかの人の members を読めず、移せない', async () => {
    await imported();
    const db = userDb('new-mallory', 'mallory');
    await assertFails(getDoc(doc(db, 'members', 'old-alice')));
    await assertFails(getDoc(doc(db, 'directory', 'old-alice')));
    const batch = writeBatch(db);
    batch.set(doc(db, 'relinks', 'new-mallory'), {
      uid: 'new-mallory',
      oldUid: 'old-alice',
      email: emailOf('mallory'),
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'members', 'new-mallory'), { ...memberData('new-mallory', 'alice', 'member'), tags: ['運営'], welcomedAt: JOINED });
    batch.delete(doc(db, 'members', 'old-alice'));
    await assertFails(batch.commit());
  });

  it('移すときに、役割などを変えることはできない', async () => {
    await imported();
    const db = userDb('new-alice', 'alice');
    const batch = writeBatch(db);
    batch.set(doc(db, 'relinks', 'new-alice'), { uid: 'new-alice', oldUid: 'old-alice', email: emailOf('alice'), createdAt: serverTimestamp() });
    batch.set(doc(db, 'members', 'new-alice'), { ...memberData('new-alice', 'alice', 'admin'), tags: ['運営'], welcomedAt: JOINED });
    batch.delete(doc(db, 'members', 'old-alice'));
    await assertFails(batch.commit());
  });

  it('移したあとも、ほかの人の申込や書き込みは移せない', async () => {
    await imported();
    const alice = userDb('new-alice', 'alice');
    await moveMember(alice, { uid: 'new-alice', email: emailOf('alice') }, 'old-alice');
    // alice の元の uid は old-alice なので、特権管理者（new-owner）の書き込みは移せない
    await assertFails(updateDoc(doc(alice, 'topics', 't1', 'replies', 'r1'), { uid: 'new-alice' }));
    await assertFails(setDoc(doc(alice, 'events', 'past', 'registrations', 'new-alice'), { uid: 'new-alice' }));
    await moveRecords(alice, 'new-alice', 'old-alice');
    // 記録は 1 回だけ作れる
    await assertFails(updateDoc(doc(alice, 'relinks', 'new-alice'), { completedAt: serverTimestamp() }));
    // bob の元の申込（ないもの）を作ることもできない
    const bob = userDb('new-bob', 'bob');
    await moveMember(bob, { uid: 'new-bob', email: emailOf('bob') }, 'old-bob');
    await assertFails(setDoc(doc(bob, 'events', 'past', 'registrations', 'new-bob'), { uid: 'new-bob' }));
  });
});
