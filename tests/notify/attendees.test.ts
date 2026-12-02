// 参加者の一覧を申込にそろえる（scripts/lib/attendees.ts）のテスト。Admin SDK でエミュレーターに接続する（npm run test:rules）
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { Timestamp, getFirestore } from 'firebase-admin/firestore';
import { syncAttendees } from '../../scripts/lib/attendees';
import { EMULATOR_PROJECT_ID } from '../../web/src/consts';

const app = initializeApp({ projectId: EMULATOR_PROJECT_ID }, 'attendees-test');
const db = getFirestore(app);
const now = new Date('2026-12-02T12:00:00+09:00');
const DAY = 24 * 60 * 60 * 1000;

async function clear() {
  await fetch(
    `http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${EMULATOR_PROJECT_ID}/databases/(default)/documents`,
    { method: 'DELETE' },
  );
}

async function addEvent(id: string, days: number) {
  await db.doc(`events/${id}`).set({ title: id, startAt: Timestamp.fromMillis(now.getTime() + days * DAY), published: true });
}

async function addRegistration(eventId: string, uid: string, extra: Record<string, unknown> = {}) {
  await db.doc(`events/${eventId}/registrations/${uid}`).set({
    uid,
    realName: `${uid} 本名`,
    nickname: `${uid} さん`,
    email: `${uid}@example.org`,
    createdAt: Timestamp.fromMillis(now.getTime() - DAY),
    ...extra,
  });
}

async function attendees(eventId: string) {
  const snap = await db.collection(`events/${eventId}/attendees`).get();
  return Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
}

beforeEach(async () => {
  await clear();
  await db.doc('group/profile').set({ name: 'テストの会' });
});
afterAll(async () => {
  await clear();
  await deleteApp(app);
});

describe('参加者の一覧をそろえる', () => {
  it('初めての回は、過去のイベントも含めてすべての申込から、ニックネームとコメントを写して作る', async () => {
    await addEvent('past', -30);
    await addEvent('next', 5);
    await addRegistration('past', 'alice', { comment: 'よろしくお願いします' });
    await addRegistration('next', 'bob');
    const result = await syncAttendees(db, { dryRun: false, now });
    expect(result).toMatchObject({ created: 2, full: true });
    const past = await attendees('past');
    expect(past.alice).toMatchObject({ uid: 'alice', nickname: 'alice さん', comment: 'よろしくお願いします' });
    expect(past.alice.realName).toBeUndefined();
    expect(past.alice.email).toBeUndefined();
    expect(Object.keys(await attendees('next'))).toEqual(['bob']);
  });

  it('そろえ方を変えたあとは、もう一度すべてのイベントをそろえる（前の印があっても）', async () => {
    await addEvent('past', -30);
    await addRegistration('past', 'alice', { comment: 'コメント' });
    await db.doc('events/past/attendees/alice').set({ uid: 'alice', nickname: 'alice さん', createdAt: Timestamp.now() });
    await db.doc('group/notify').set({ attendeesSyncedAt: Timestamp.now() });
    const result = await syncAttendees(db, { dryRun: false, now });
    expect(result).toMatchObject({ full: true, updated: 1 });
    expect((await attendees('past')).alice).toMatchObject({ comment: 'コメント' });
  });

  it('2 回目からは、開始前のイベントだけを見る', async () => {
    await addEvent('past', -30);
    await addEvent('next', 5);
    await syncAttendees(db, { dryRun: false, now });
    await addRegistration('past', 'alice');
    await addRegistration('next', 'bob');
    const result = await syncAttendees(db, { dryRun: false, now });
    expect(result).toMatchObject({ created: 1, full: false });
    expect(await attendees('past')).toEqual({});
  });

  it('申込のない参加者を消し、ニックネームとコメントを申込にそろえる。合っているものは変えない', async () => {
    await addEvent('next', 5);
    await addRegistration('next', 'alice', { nickname: '新しい名前', comment: 'よろしく' });
    await addRegistration('next', 'bob', { comment: 'はい' });
    await addRegistration('next', 'carol', { comment: '写していなかったコメント' });
    await db.doc('events/next/attendees/carol').set({ uid: 'carol', nickname: 'carol さん', createdAt: Timestamp.now() });
    await db.doc('events/next/attendees/alice').set({ uid: 'alice', nickname: '古い名前', comment: 'よろしく', createdAt: Timestamp.now() });
    await db.doc('events/next/attendees/bob').set({ uid: 'bob', nickname: 'bob さん', comment: 'はい', createdAt: Timestamp.now() });
    await db.doc('events/next/attendees/gone').set({ uid: 'gone', nickname: 'gone', createdAt: Timestamp.now() });
    const result = await syncAttendees(db, { dryRun: false, now });
    expect(result).toMatchObject({ created: 0, updated: 2, deleted: 1 });
    const list = await attendees('next');
    expect(Object.keys(list).sort()).toEqual(['alice', 'bob', 'carol']);
    expect(list.carol).toMatchObject({ comment: '写していなかったコメント' });
    expect(list.alice).toMatchObject({ nickname: '新しい名前', comment: 'よろしく' });
    expect(list.bob).toMatchObject({ nickname: 'bob さん', comment: 'はい' });
  });

  it('新しい uid に引き継いだ人は、元の uid の参加者をコメントごと移す', async () => {
    await addEvent('next', 5);
    await db.doc('relinks/new-alice').set({ uid: 'new-alice', oldUid: 'alice' });
    await addRegistration('next', 'new-alice', { nickname: 'alice さん', comment: '楽しみです' });
    await db.doc('events/next/attendees/alice').set({ uid: 'alice', nickname: 'alice さん', comment: '楽しみです', createdAt: Timestamp.now() });
    const result = await syncAttendees(db, { dryRun: false, now });
    expect(result).toMatchObject({ moved: 1, created: 0, deleted: 0 });
    const list = await attendees('next');
    expect(Object.keys(list)).toEqual(['new-alice']);
    expect(list['new-alice']).toMatchObject({ uid: 'new-alice', comment: '楽しみです' });
  });

  it('dryRun では書かない。取り込み中は何もしない', async () => {
    await addEvent('next', 5);
    await addRegistration('next', 'alice');
    expect(await syncAttendees(db, { dryRun: true, now })).toMatchObject({ created: 1 });
    expect(await attendees('next')).toEqual({});
    await db.doc('group/import').set({ uid: 'owner' });
    expect(await syncAttendees(db, { dryRun: false, now })).toMatchObject({ created: 0 });
    expect(await attendees('next')).toEqual({});
  });
});
