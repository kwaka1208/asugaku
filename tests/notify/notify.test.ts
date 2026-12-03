// 通知メール（scripts/lib/notify.ts）のテスト。Admin SDK でエミュレーターに接続し、
// 送信は偽の関数で受け取る（npm run test:rules）
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { Timestamp, getFirestore } from 'firebase-admin/firestore';
import { POST_EXCERPT_LENGTH, type Mail } from '../../scripts/lib/messages';
import {
  MAX_CONSECUTIVE_FAILURES,
  MAX_MAIL_ATTEMPTS,
  RecipientError,
  SETTLE_MS,
  mailErrorId,
  runNotify,
  type NotifyOptions,
  type Recipient,
} from '../../scripts/lib/notify';
import { EMULATOR_PROJECT_ID } from '../../web/src/consts';

const app = initializeApp({ projectId: EMULATOR_PROJECT_ID }, 'notify-test');
const db = getFirestore(app);
const siteUrl = 'https://example.github.io/fireside';
const DAY_MS = 24 * 60 * 60 * 1000;

async function clear() {
  await fetch(
    `http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${EMULATOR_PROJECT_ID}/databases/(default)/documents`,
    { method: 'DELETE' },
  );
}

let clock = 0;
/** 書き込んだ順に日時が進むようにする */
function nextTime() {
  return Timestamp.fromMillis(Date.UTC(2026, 9, 1) + ++clock * 60_000);
}

async function addMember(uid: string, role: 'owner' | 'admin' | 'member', extra: Record<string, unknown> = {}) {
  await db.doc(`members/${uid}`).set({
    uid,
    role,
    realName: `${uid} 本名`,
    nickname: `${uid} さん`,
    email: `${uid}@example.org`,
    joinedAt: nextTime(),
    ...extra,
  });
}

async function addApplication(uid: string, extra: Record<string, unknown> = {}) {
  await db.doc(`applications/${uid}`).set({
    uid,
    realName: `${uid} 本名`,
    nickname: `${uid} さん`,
    reason: `${uid} の理由`,
    email: `${uid}@example.org`,
    createdAt: nextTime(),
    ...extra,
  });
}

function sender(failFor: string[] = [], rejected: string[] = []) {
  const sent: { to: Recipient; mail: Mail }[] = [];
  const send = async (to: Recipient, mail: Mail) => {
    if (failFor.includes(to.email)) throw new Error(`550 rejected: ${to.email}`);
    if (rejected.includes(to.email)) throw new RecipientError(`Recipient command failed: 550 no such user`);
    sent.push({ to, mail });
  };
  return { sent, send };
}

function run(overrides: Partial<NotifyOptions> = {}) {
  return runNotify({ db, siteUrl, send: async () => {}, dryRun: false, ...overrides });
}

async function data(path: string) {
  return (await db.doc(path).get()).data();
}

beforeEach(async () => {
  await clear();
  await db.doc('group/profile').set({
    name: 'テストの会',
    description: '',
    ownerName: '代表',
    ownerUid: 'owner',
    createdAt: nextTime(),
  });
  // 特権管理者と管理者は承認の通知を送り終えた状態にしておく
  await addMember('owner', 'owner');
  await addMember('admin', 'admin', { welcomedAt: nextTime() });
});
afterAll(async () => {
  await clear();
  await deleteApp(app);
});

describe('グループがないとき', () => {
  it('何も送らず、注意を返す', async () => {
    await clear();
    const { sent, send } = sender();
    const result = await run({ send });
    expect(sent).toEqual([]);
    expect(result.warnings).toHaveLength(1);
  });
});

describe('データの取り込み中', () => {
  it('何も送らず、注意を返す。取り込みが終われば送る', async () => {
    await addMember('alice', 'member');
    await db.doc('group/import').set({ uid: 'owner', startedAt: nextTime() });
    const { sent, send } = sender();
    const result = await run({ send });
    expect(sent).toEqual([]);
    expect(result.warnings).toEqual(['データの取り込み中のため、何も送りませんでした']);
    expect((await data('members/alice'))?.welcomedAt).toBeUndefined();

    await db.doc('group/import').delete();
    await run({ send });
    expect(sent.map((s) => s.to.email)).toEqual(['alice@example.org']);
  });
});

describe('申し込みの通知', () => {
  it('新しい申し込みをまとめて、管理者全員に 1 通ずつ送り、次の回では送らない', async () => {
    await addMember('alice', 'member', { welcomedAt: nextTime() });
    await addApplication('bob');
    await addApplication('carol');
    await addApplication('dave', { notifiedAt: nextTime() });
    const { sent, send } = sender();

    const result = await run({ send });
    expect(sent.map((s) => s.to.email)).toEqual(['owner@example.org', 'admin@example.org']);
    expect(sent[0].mail.subject).toBe('【テストの会】新しい参加申し込みが 2 件あります');
    expect(sent[0].mail.text).toContain('bob 本名（bob さん）');
    expect(sent[0].mail.text).toContain('carol 本名（carol さん）');
    expect(sent[0].mail.text).not.toContain('dave');
    expect(result.notifiedApplications).toBe(2);
    expect((await data('applications/bob'))?.notifiedAt).toBeInstanceOf(Timestamp);
    expect((await data('applications/carol'))?.notifiedAt).toBeInstanceOf(Timestamp);

    await run({ send });
    expect(sent).toHaveLength(2);
  });

  it('新しい申し込みがなければ送らない', async () => {
    const { sent, send } = sender();
    await run({ send });
    expect(sent).toEqual([]);
  });

  it('管理者の 1 人にでも届けば通知済みにし、届かなかった分は失敗として返す', async () => {
    await addApplication('bob');
    const { sent, send } = sender(['admin@example.org']);

    const result = await run({ send });
    expect(sent.map((s) => s.to.email)).toEqual(['owner@example.org']);
    expect(result.failed).toEqual([{ kind: 'applications', uid: 'admin', error: '550 rejected: admin@example.org' }]);
    expect((await data('applications/bob'))?.notifiedAt).toBeInstanceOf(Timestamp);
  });

  it('誰にも届かなければ記録せず、次の回に送り直す', async () => {
    await addApplication('bob');
    const failing = sender(['owner@example.org', 'admin@example.org']);
    const result = await run({ send: failing.send });
    expect(result.failed).toHaveLength(2);
    expect(result.notifiedApplications).toBe(0);
    expect((await data('applications/bob'))?.notifiedAt).toBeUndefined();

    const { sent, send } = sender();
    await run({ send });
    expect(sent).toHaveLength(2);
  });
});

describe('承認の通知', () => {
  it('まだ送っていないメンバーに送って記録し、次の回では送らない', async () => {
    await addMember('alice', 'member');
    await addMember('erin', 'admin');
    const { sent, send } = sender();

    const result = await run({ send });
    expect(sent.map((s) => s.to)).toEqual([
      { name: 'alice 本名', email: 'alice@example.org' },
      { name: 'erin 本名', email: 'erin@example.org' },
    ]);
    expect(sent[0].mail.subject).toBe('【テストの会】参加が承認されました');
    expect(sent[0].mail.text.startsWith('alice さん さん\n')).toBe(true);
    expect(result.sent).toEqual([
      { kind: 'welcome', uid: 'alice' },
      { kind: 'welcome', uid: 'erin' },
    ]);
    expect((await data('members/alice'))?.welcomedAt).toBeInstanceOf(Timestamp);

    await run({ send });
    expect(sent).toHaveLength(2);
  });

  it('特権管理者には送らない', async () => {
    const { sent, send } = sender();
    await run({ send });
    expect(sent).toEqual([]);
    expect((await data('members/owner'))?.welcomedAt).toBeUndefined();
  });

  it('送れなかった人は記録せず、次の回に送り直す', async () => {
    await addMember('alice', 'member');
    await addMember('frank', 'member');
    const failing = sender(['alice@example.org']);
    const result = await run({ send: failing.send });
    expect(failing.sent.map((s) => s.to.email)).toEqual(['frank@example.org']);
    expect(result.failed.map((f) => f.uid)).toEqual(['alice']);
    expect((await data('members/alice'))?.welcomedAt).toBeUndefined();

    const { sent, send } = sender();
    await run({ send });
    expect(sent.map((s) => s.to.email)).toEqual(['alice@example.org']);
  });
});

describe('受付メールとリマインド', () => {
  // 開催は 2026-12-05 10:00（JST）
  const startAt = new Date('2026-12-05T10:00:00+09:00');
  const before = new Date('2026-12-01T12:00:00+09:00');
  const remindTime = new Date('2026-12-04T18:30:00+09:00');

  async function addEvent(id: string, extra: Record<string, unknown> = {}) {
    await db.doc(`events/${id}`).set({
      title: `${id} のイベント`,
      body: '',
      startAt: Timestamp.fromDate(startAt),
      endAt: Timestamp.fromMillis(startAt.getTime() + 2 * 60 * 60 * 1000),
      deadlineAt: Timestamp.fromDate(startAt),
      venue: '公民館',
      address: '',
      capacity: null,
      published: true,
      registrationCount: 0,
      createdAt: nextTime(),
      updatedAt: nextTime(),
      ...extra,
    });
  }

  async function addRegistration(eventId: string, uid: string, extra: Record<string, unknown> = {}) {
    await db.doc(`events/${eventId}/registrations/${uid}`).set({
      uid,
      realName: `${uid} 本名`,
      nickname: `${uid} さん`,
      email: `${uid}@example.org`,
      createdAt: nextTime(),
      ...extra,
    });
  }

  it('申込者に受付メールを送って記録し、次の回では送らない', async () => {
    await addEvent('ev1');
    await addRegistration('ev1', 'a');
    await addRegistration('ev1', 'b');
    const { sent, send } = sender();

    const result = await run({ send, now: before });
    expect(sent.map((s) => s.to.email)).toEqual(['a@example.org', 'b@example.org']);
    expect(sent[0].mail.subject).toBe('【テストの会】お申し込みを受け付けました：ev1 のイベント');
    expect(sent[0].mail.text).toContain(`${siteUrl}/events/ev1`);
    expect(result.sent.map((d) => d.kind)).toEqual(['confirmation', 'confirmation']);
    expect((await data('events/ev1/registrations/a'))?.confirmedAt).toBeDefined();

    const again = sender();
    await run({ send: again.send, now: before });
    expect(again.sent).toEqual([]);
  });

  it('オンラインのイベントは、受付メールとリマインドに接続先を載せる', async () => {
    await addEvent('on', { online: true, venue: 'オンライン' });
    await db.doc('events/on/private/online').set({ access: 'https://meet.example.com/abc\nパスコード：1234' });
    await addRegistration('on', 'a');
    const { sent, send } = sender();
    await run({ send, now: remindTime, reminderHour: 18 });
    expect(sent.map((s) => s.mail.subject)).toEqual([
      '【テストの会】お申し込みを受け付けました：on のイベント',
      '【テストの会】明日開催：on のイベント',
    ]);
    for (const s of sent) expect(s.mail.text).toContain('接続先：\nhttps://meet.example.com/abc\nパスコード：1234');
  });

  it('オンラインで接続先がまだなければ、決まりしだいページに出すと伝える', async () => {
    await addEvent('tbd', { online: true, venue: 'オンライン' });
    await addRegistration('tbd', 'a');
    const { sent, send } = sender();
    await run({ send, now: before });
    expect(sent[0].mail.text).toContain('接続先：決まりしだい、イベントのページに表示します。');
  });

  it('前日の指定の時刻を過ぎたら、リマインドを送って記録する', async () => {
    await addEvent('ev1');
    await addRegistration('ev1', 'a', { confirmedAt: nextTime() });
    const { sent, send } = sender();

    await run({ send, now: remindTime, reminderHour: 18 });
    expect(sent.map((s) => s.mail.subject)).toEqual(['【テストの会】明日開催：ev1 のイベント']);
    expect((await data('events/ev1/registrations/a'))?.remindedAt).toBeDefined();

    const again = sender();
    await run({ send: again.send, now: remindTime, reminderHour: 18 });
    expect(again.sent).toEqual([]);
  });

  it('指定の時刻より前なら、リマインドを送らない', async () => {
    await addEvent('ev1');
    await addRegistration('ev1', 'a', { confirmedAt: nextTime() });
    const { sent, send } = sender();
    await run({ send, now: remindTime, reminderHour: 20 });
    expect(sent).toEqual([]);
  });

  it('リマインドの時間帯に申し込んだ人には、受付メールとリマインドを続けて送る', async () => {
    await addEvent('ev1');
    await addRegistration('ev1', 'a');
    const { sent, send } = sender();
    const result = await run({ send, now: remindTime, reminderHour: 18 });
    expect(result.sent.map((d) => d.kind)).toEqual(['confirmation', 'reminder']);
    expect(sent).toHaveLength(2);
  });

  it('開始したイベント、下書きのイベントには送らない', async () => {
    await addEvent('started');
    await addEvent('draft', { published: false });
    await addRegistration('started', 'a');
    await addRegistration('draft', 'b');
    const { sent, send } = sender();
    await run({ send, now: new Date('2026-12-05T10:30:00+09:00') });
    await run({ send, now: before });
    // 開始前の回では、下書きでない started にだけ受付メールを送る
    expect(sent.map((s) => s.to.email)).toEqual(['a@example.org']);
  });

  it('中止にしたイベントには、受付メールもリマインドも送らない', async () => {
    await addEvent('cancelled', { cancelled: true });
    await addRegistration('cancelled', 'a');
    const { sent, send } = sender();
    await run({ send, now: remindTime, reminderHour: 18 });
    expect(sent).toEqual([]);
  });

  it('リマインドを送ったあとに開催日を後ろにずらしたら、新しい日の前日に送り直す', async () => {
    await addEvent('ev1');
    await addRegistration('ev1', 'a', { confirmedAt: nextTime() });
    const first = sender();
    await run({ send: first.send, now: remindTime, reminderHour: 18 });
    expect(first.sent).toHaveLength(1);
    expect((await data('events/ev1/registrations/a'))?.remindedFor.toMillis()).toBe(startAt.getTime());

    // 1 週間後にずらす
    const later = new Date(startAt.getTime() + 7 * DAY_MS);
    await db.doc('events/ev1').update({
      startAt: Timestamp.fromDate(later),
      endAt: Timestamp.fromMillis(later.getTime() + 2 * 60 * 60 * 1000),
      deadlineAt: Timestamp.fromDate(later),
    });
    const same = sender();
    await run({ send: same.send, now: remindTime, reminderHour: 18 });
    expect(same.sent).toEqual([]);
    const again = sender();
    await run({ send: again.send, now: new Date(remindTime.getTime() + 7 * DAY_MS), reminderHour: 18 });
    expect(again.sent.map((s) => s.mail.subject)).toEqual(['【テストの会】明日開催：ev1 のイベント']);
  });

  it('開催日時を書いていない古いリマインドの記録は、送ったものとみなす', async () => {
    await addEvent('ev1');
    await addRegistration('ev1', 'a', { confirmedAt: nextTime(), remindedAt: nextTime() });
    const { sent, send } = sender();
    await run({ send, now: remindTime, reminderHour: 18 });
    expect(sent).toEqual([]);
  });

  it('送れなかった人は記録せず、次の回に送り直す', async () => {
    await addEvent('ev1');
    await addRegistration('ev1', 'a');
    await run({ send: sender(['a@example.org']).send, now: before });
    expect((await data('events/ev1/registrations/a'))?.confirmedAt).toBeUndefined();
    const retry = sender();
    await run({ send: retry.send, now: before });
    expect(retry.sent).toHaveLength(1);
  });

  it('送信中にキャンセルされた申込は、記録できなくても止まらない', async () => {
    await addEvent('ev1');
    await addRegistration('ev1', 'a');
    await addRegistration('ev1', 'b');
    const send = async (to: Recipient) => {
      if (to.email === 'a@example.org') await db.doc('events/ev1/registrations/a').delete();
    };
    const result = await run({ send, now: before });
    expect(result.sent).toHaveLength(2);
    expect((await data('events/ev1/registrations/b'))?.confirmedAt).toBeDefined();
  });

  it('dryRun では、送らず記録もしない', async () => {
    await addEvent('ev1');
    await addRegistration('ev1', 'a');
    const { sent, send } = sender();
    const result = await run({ send, now: remindTime, dryRun: true });
    expect(sent).toEqual([]);
    expect(result.sent).toEqual([
      { kind: 'confirmation', uid: 'a', eventId: 'ev1' },
      { kind: 'reminder', uid: 'a', eventId: 'ev1' },
    ]);
    expect((await data('events/ev1/registrations/a'))?.confirmedAt).toBeUndefined();
  });

  it('キャンセル待ちから繰り上げた申込には、繰り上がったことがわかる受付メールを送る', async () => {
    await addEvent('ev1', { capacity: 1, registrationCount: 1 });
    await addRegistration('ev1', 'a', { fromWaitlist: true });
    const { sent, send } = sender();
    await run({ send, now: before });
    expect(sent).toHaveLength(1);
    expect(sent[0].mail.subject).toBe('【テストの会】キャンセル待ちから参加が決まりました：ev1 のイベント');
    expect(sent[0].mail.text).toContain('空きが出たので、参加が決まりました');
  });

  it('キャンセル待ちの人がいるイベントに空きが出たら、管理者に 1 度だけ知らせ、満員に戻ったらまた知らせられるようにする', async () => {
    await addEvent('ev1', { capacity: 2, registrationCount: 1, waitlistCount: 2 });
    await addEvent('ev2', { capacity: 2, registrationCount: 2, waitlistCount: 1 });
    await addEvent('ev3', { capacity: 2, registrationCount: 1 });
    const first = sender();
    const result = await run({ send: first.send, now: before });
    const notices = first.sent.filter((s) => s.mail.subject.includes('キャンセル待ち'));
    expect(notices.map((s) => s.to.email)).toEqual(['owner@example.org', 'admin@example.org']);
    expect(notices[0].mail.text).toContain('■ ev1 のイベント');
    expect(notices[0].mail.text).toContain('空き 1 人・キャンセル待ち 2 人');
    expect(notices[0].mail.text).not.toContain('ev2');
    expect(notices[0].mail.text).not.toContain('ev3');
    expect(result.sent.filter((d) => d.kind === 'waitlist')).toHaveLength(2);
    expect(await data('events/ev1')).toMatchObject({ waitlistNoticed: true });

    // 次の回は送らない
    const second = sender();
    await run({ send: second.send, now: before });
    expect(second.sent.filter((s) => s.mail.subject.includes('キャンセル待ち'))).toHaveLength(0);

    // 繰り上げて満員に戻ったら印を外し、また空いたら知らせる
    await db.doc('events/ev1').update({ registrationCount: 2, waitlistCount: 1 });
    await run({ send: sender().send, now: before });
    expect((await data('events/ev1'))?.waitlistNoticed).toBeUndefined();
    await db.doc('events/ev1').update({ registrationCount: 1 });
    const third = sender();
    await run({ send: third.send, now: before });
    expect(third.sent.filter((s) => s.mail.subject.includes('キャンセル待ち'))).toHaveLength(2);
  });
});

describe('管理者のメール', () => {
  const to = (uid: string) => ({ uid, name: `${uid} 本名`, email: `${uid}@example.org` });

  async function addMail(id: string, recipients: string[], extra: Record<string, unknown> = {}) {
    await db.doc(`mails/${id}`).set({
      subject: '次回のお知らせ',
      body: '来週の日曜日に集まります。',
      recipients: recipients.map(to),
      createdByUid: 'admin',
      createdByName: 'admin 本名',
      createdAt: nextTime(),
      status: 'pending',
      ...extra,
    });
  }

  it('宛先に 1 人ずつ送り、全員に届いたら送信済みにして、次の回では送らない', async () => {
    await addMail('m1', ['a', 'b']);
    const { sent, send } = sender();

    const result = await run({ send });
    expect(sent.map((s) => s.to.email)).toEqual(['a@example.org', 'b@example.org']);
    expect(sent[0].mail.subject).toBe('【テストの会】次回のお知らせ');
    expect(sent[0].mail.text).toContain('来週の日曜日に集まります。');
    expect(result.completedMails).toBe(1);
    const saved = await data('mails/m1');
    expect(saved?.status).toBe('sent');
    expect(saved?.deliveredUids).toEqual(['a', 'b']);
    expect(saved?.sentAt).toBeDefined();

    const again = sender();
    await run({ send: again.send });
    expect(again.sent).toEqual([]);
  });

  it('書いた順に送る', async () => {
    await addMail('first', ['a']);
    await addMail('second', ['b']);
    const { sent, send } = sender();
    await run({ send });
    expect(sent.map((s) => s.to.email)).toEqual(['a@example.org', 'b@example.org']);
  });

  it('届かなかった宛先は、次の回にその人だけへ送り直す', async () => {
    await addMail('m1', ['a', 'bad', 'c']);
    const first = sender(['bad@example.org']);
    await run({ send: first.send });
    let saved = await data('mails/m1');
    expect(saved?.status).toBe('pending');
    expect(saved?.deliveredUids).toEqual(['a', 'c']);
    expect(saved?.failedUids).toEqual(['bad']);
    expect(saved?.attempts).toBe(1);

    const second = sender();
    const result = await run({ send: second.send });
    expect(second.sent.map((s) => s.to.email)).toEqual(['bad@example.org']);
    expect(result.completedMails).toBe(1);
    saved = await data('mails/m1');
    expect(saved?.status).toBe('sent');
    expect(saved?.failedUids).toEqual([]);
  });

  it(`届かない宛先が ${MAX_MAIL_ATTEMPTS} 回続いたら、一部失敗として送り直しをやめる`, async () => {
    await addMail('m1', ['a', 'bad']);
    let result;
    for (let i = 0; i < MAX_MAIL_ATTEMPTS; i++) result = await run({ send: sender(['bad@example.org']).send });
    expect(result?.failedMails).toBe(1);
    const saved = await data('mails/m1');
    expect(saved?.status).toBe('failed');
    expect(saved?.attempts).toBe(MAX_MAIL_ATTEMPTS);
    expect(saved?.deliveredUids).toEqual(['a']);

    const after = sender();
    await run({ send: after.send });
    expect(after.sent).toEqual([]);
  });

  it('失敗が続いて送信をやめたときは、送り直しの回数に数えない', async () => {
    await addMail('m1', ['a', 'b', 'c', 'd']);
    const send = async () => {
      throw new Error('421 too many');
    };
    const result = await run({ send });
    expect(result.stopped).toBe(true);
    const saved = await data('mails/m1');
    expect(saved?.status).toBe('pending');
    expect(saved?.attempts).toBeUndefined();
  });

  it('送信済み・一部失敗のメールは送らない', async () => {
    await addMail('done', ['a'], { status: 'sent' });
    await addMail('gave-up', ['b'], { status: 'failed' });
    const { sent, send } = sender();
    await run({ send });
    expect(sent).toEqual([]);
  });

  it('dryRun では、送らず記録もしない', async () => {
    await addMail('m1', ['a', 'b']);
    const { sent, send } = sender();
    const result = await run({ send, dryRun: true });
    expect(sent).toEqual([]);
    expect(result.sent).toEqual([
      { kind: 'mail', uid: 'a', mailId: 'm1' },
      { kind: 'mail', uid: 'b', mailId: 'm1' },
    ]);
    expect((await data('mails/m1'))?.deliveredUids).toBeUndefined();
  });

  it('送信中に削除されたメールは、残りの宛先に送らない', async () => {
    await addMail('m1', ['a', 'b', 'c']);
    const sentTo: string[] = [];
    const send = async (r: Recipient) => {
      sentTo.push(r.email);
      if (sentTo.length === 1) await db.doc('mails/m1').delete();
    };
    const result = await run({ send });
    expect(sentTo).toEqual(['a@example.org']);
    expect(result.completedMails).toBe(0);
    expect((await db.doc('mails/m1').get()).exists).toBe(false);
  });
});

describe('失敗が続いたとき', () => {
  it(`${MAX_CONSECUTIVE_FAILURES} 回続けて失敗したら、残りは送らずに止める`, async () => {
    const uids = ['m1', 'm2', 'm3', 'm4', 'm5'];
    for (const uid of uids) await addMember(uid, 'member');
    const attempted: string[] = [];
    const send = async (to: Recipient) => {
      attempted.push(to.email);
      throw new Error('421 too many');
    };

    const result = await run({ send });
    expect(attempted).toHaveLength(MAX_CONSECUTIVE_FAILURES);
    expect(result.failed).toHaveLength(MAX_CONSECUTIVE_FAILURES);
    expect(result.stopped).toBe(true);
    for (const uid of uids) expect((await data(`members/${uid}`))?.welcomedAt).toBeUndefined();
  });
});

describe('受け取れない宛先', () => {
  it('記録して、連続の失敗に数えずにほかの人へ送り続け、次の回からは送らない', async () => {
    const uids = ['m1', 'm2', 'm3', 'm4'];
    for (const uid of uids) await addMember(uid, 'member');
    // m1〜m3 が受け取れない。ふつうの失敗なら 3 回続いたところで止まる
    const first = sender([], ['m1@example.org', 'm2@example.org', 'm3@example.org']);
    const result = await run({ send: first.send });
    expect(result.stopped).toBe(false);
    expect(result.newMailErrors).toBe(3);
    expect(first.sent.map((s) => s.to.email)).toEqual(['m4@example.org']);
    const saved = await data(`mailErrors/${mailErrorId('m1@example.org')}`);
    expect(saved).toMatchObject({ uid: 'm1', email: 'm1@example.org', error: 'Recipient command failed: 550 no such user' });
    expect(saved?.at).toBeInstanceOf(Timestamp);

    const second = sender();
    const next = await run({ send: second.send });
    expect(second.sent).toEqual([]);
    expect(next.failed).toEqual([]);
    expect(next.skipped.map((d) => d.uid)).toEqual(['m1', 'm2', 'm3']);
  });

  it('記録を消すと、次の回にまた送る', async () => {
    await addMember('m1', 'member');
    await run({ send: sender([], ['m1@example.org']).send });
    await db.doc(`mailErrors/${mailErrorId('m1@example.org')}`).delete();

    const retry = sender();
    await run({ send: retry.send });
    expect(retry.sent.map((s) => s.to.email)).toEqual(['m1@example.org']);
  });

  it('アドレスを変えた人には、新しいアドレスへ送る', async () => {
    await addMember('m1', 'member');
    await run({ send: sender([], ['m1@example.org']).send });
    await db.doc('members/m1').update({ email: 'm1-new@example.org' });

    const retry = sender();
    await run({ send: retry.send });
    expect(retry.sent.map((s) => s.to.email)).toEqual(['m1-new@example.org']);
  });

  it('大文字と小文字の違うアドレスも、同じ宛先とみなす', async () => {
    await addMember('m1', 'member', { email: 'M1@Example.org' });
    await db.doc(`mailErrors/${mailErrorId('m1@example.org')}`).set({ uid: 'm1', email: 'm1@example.org', error: 'x', at: nextTime() });
    const { sent, send } = sender();
    const result = await run({ send });
    expect(sent).toEqual([]);
    expect(result.skipped).toEqual([{ kind: 'welcome', uid: 'm1' }]);
  });

  it('もうメンバーでない人の記録は消す', async () => {
    await db.doc(`mailErrors/${mailErrorId('gone@example.org')}`).set({ uid: 'gone', email: 'gone@example.org', error: 'x', at: nextTime() });
    await run({ send: sender().send });
    expect(await data(`mailErrors/${mailErrorId('gone@example.org')}`)).toBeUndefined();
  });

  it('dryRun では、記録済みの宛先を送らない予定として出し、記録は消さない', async () => {
    await addMember('m1', 'member');
    await db.doc(`mailErrors/${mailErrorId('m1@example.org')}`).set({ uid: 'm1', email: 'm1@example.org', error: 'x', at: nextTime() });
    await db.doc(`mailErrors/${mailErrorId('gone@example.org')}`).set({ uid: 'gone', email: 'gone@example.org', error: 'x', at: nextTime() });
    const result = await run({ dryRun: true });
    expect(result.sent).toEqual([]);
    expect(result.skipped).toEqual([{ kind: 'welcome', uid: 'm1' }]);
    expect(await data(`mailErrors/${mailErrorId('gone@example.org')}`)).toBeDefined();
  });
});

describe('問い合わせの通知', () => {
  async function addInquiry(id: string, uid: string, extra: Record<string, unknown> = {}) {
    await db.doc(`inquiries/${id}`).set({
      uid,
      realName: `${uid} 本名`,
      nickname: `${uid} さん`,
      email: `${uid}@example.org`,
      subject: '次回の持ち物',
      body: 'ノートパソコンは必要ですか？',
      createdAt: nextTime(),
      ...extra,
    });
  }

  beforeEach(async () => {
    await addMember('alice', 'member', { welcomedAt: nextTime() });
  });

  it('管理者全員に 1 通ずつ送り、返信先を送った人にして、通知済みにする', async () => {
    await addInquiry('q1', 'alice');
    const { sent, send } = sender();

    const result = await run({ send });
    expect(sent.map((s) => s.to.email)).toEqual(['owner@example.org', 'admin@example.org']);
    expect(sent[0].mail.subject).toBe('【テストの会】問い合わせ：次回の持ち物');
    expect(sent[0].mail.text).toContain('alice 本名（alice さん）');
    expect(sent[0].mail.text).toContain('ノートパソコンは必要ですか？');
    expect(sent[0].mail.replyTo).toEqual({ name: 'alice 本名', email: 'alice@example.org' });
    expect(result.notifiedInquiries).toBe(1);
    expect((await data('inquiries/q1'))?.notifiedAt).toBeInstanceOf(Timestamp);

    await run({ send });
    expect(sent).toHaveLength(2);
  });

  it('古い順に送り、通知済みのものは送らない', async () => {
    await addInquiry('q2', 'alice', { subject: '2 通目' });
    await addInquiry('q1', 'alice', { subject: '古いもの', createdAt: Timestamp.fromMillis(0) });
    await addInquiry('q0', 'alice', { notifiedAt: nextTime() });
    const { sent, send } = sender();

    await run({ send });
    expect(sent.map((s) => s.mail.subject)).toEqual([
      '【テストの会】問い合わせ：古いもの',
      '【テストの会】問い合わせ：古いもの',
      '【テストの会】問い合わせ：2 通目',
      '【テストの会】問い合わせ：2 通目',
    ]);
  });

  it('管理者が送ったときは、本人を除く管理者に送る', async () => {
    await addInquiry('q1', 'admin');
    const { sent, send } = sender();

    await run({ send });
    expect(sent.map((s) => s.to.email)).toEqual(['owner@example.org']);
  });

  it('管理者の 1 人にでも届けば通知済みにし、誰にも届かなければ次の回に送り直す', async () => {
    await addInquiry('q1', 'alice');
    const partial = sender(['admin@example.org']);
    const result = await run({ send: partial.send });
    expect(result.failed).toEqual([
      { kind: 'inquiry', uid: 'admin', inquiryId: 'q1', error: '550 rejected: admin@example.org' },
    ]);
    expect((await data('inquiries/q1'))?.notifiedAt).toBeInstanceOf(Timestamp);

    await addInquiry('q2', 'alice');
    const none = sender(['owner@example.org', 'admin@example.org']);
    await run({ send: none.send });
    expect((await data('inquiries/q2'))?.notifiedAt).toBeUndefined();

    const retry = sender();
    await run({ send: retry.send });
    expect(retry.sent.map((s) => s.mail.subject)).toEqual([
      '【テストの会】問い合わせ：次回の持ち物',
      '【テストの会】問い合わせ：次回の持ち物',
    ]);
    expect((await data('inquiries/q2'))?.notifiedAt).toBeInstanceOf(Timestamp);
  });

  it('前の回に読み終えたところより前のものは、読み直さない', async () => {
    await addInquiry('q1', 'alice');
    const first = sender();
    await run({ send: first.send });
    expect(first.sent).toHaveLength(2);
    expect((await data('group/notify'))?.inquiriesFrom).toBeInstanceOf(Timestamp);

    // 起点より前の日時で、通知済みの印のないものを置く（実際には起こらないが、読んでいないことを確かめる）
    await addInquiry('old', 'alice', { subject: '古いもの', createdAt: Timestamp.fromMillis(0) });
    await addInquiry('q2', 'alice', { subject: '新しいもの' });
    const second = sender();
    await run({ send: second.send });
    expect(second.sent.map((s) => s.mail.subject)).toEqual([
      '【テストの会】問い合わせ：新しいもの',
      '【テストの会】問い合わせ：新しいもの',
    ]);
  });

  it('送信を打ち切った回は、残ったものを次の回に送る', async () => {
    await addInquiry('q1', 'alice', { subject: '1 通目' });
    await addInquiry('q2', 'alice', { subject: '2 通目' });
    const broken = sender(['owner@example.org', 'admin@example.org', 'alice@example.org']);
    const result = await run({ send: broken.send });
    expect(result.stopped).toBe(true);

    const retry = sender();
    await run({ send: retry.send });
    expect(retry.sent.map((s) => s.mail.subject)).toEqual([
      '【テストの会】問い合わせ：1 通目',
      '【テストの会】問い合わせ：1 通目',
      '【テストの会】問い合わせ：2 通目',
      '【テストの会】問い合わせ：2 通目',
    ]);
  });

  it('送信中に削除された問い合わせは、記録できなくても止まらない', async () => {
    await addInquiry('q1', 'alice');
    const send = async () => {
      await db.doc('inquiries/q1').delete();
    };
    const result = await run({ send });
    expect(result.failed).toEqual([]);
    expect(await data('inquiries/q1')).toBeUndefined();
  });

  it('dryRun では、送らず記録もしない', async () => {
    await addInquiry('q1', 'alice');
    const { sent, send } = sender();

    const result = await run({ send, dryRun: true });
    expect(sent).toEqual([]);
    expect(result.sent).toEqual([
      { kind: 'inquiry', uid: 'owner', inquiryId: 'q1' },
      { kind: 'inquiry', uid: 'admin', inquiryId: 'q1' },
    ]);
    expect(result.notifiedInquiries).toBe(1);
    expect((await data('inquiries/q1'))?.notifiedAt).toBeUndefined();
  });
});

describe('イベントへの申込の通知', () => {
  const now = new Date('2026-12-01T12:00:00+09:00');
  const startAt = new Date('2026-12-05T10:00:00+09:00');
  /** 前の回に送ったところ。これより後の申込を知らせる */
  const since = Timestamp.fromMillis(now.getTime() - 60 * 60 * 1000);
  let minute = 0;
  /** since より後、now より前の日時を、書いた順に進める */
  const recent = () => Timestamp.fromMillis(since.toMillis() + ++minute * 60_000);

  async function addEvent(id: string, extra: Record<string, unknown> = {}) {
    await db.doc(`events/${id}`).set({
      title: `${id} のイベント`,
      body: '',
      startAt: Timestamp.fromDate(startAt),
      endAt: Timestamp.fromMillis(startAt.getTime() + 2 * 60 * 60 * 1000),
      deadlineAt: Timestamp.fromDate(startAt),
      venue: '公民館',
      address: '',
      capacity: null,
      published: true,
      registrationCount: 0,
      createdAt: nextTime(),
      updatedAt: nextTime(),
      ...extra,
    });
  }

  async function addRegistration(eventId: string, uid: string, createdAt: Timestamp) {
    await db.doc(`events/${eventId}/registrations/${uid}`).set({
      uid,
      realName: `${uid} 本名`,
      nickname: `${uid} さん`,
      email: `${uid}@example.org`,
      createdAt,
      // 本人への受付メールは送り終えたことにして、管理者への通知だけを見る
      confirmedAt: createdAt,
    });
  }

  beforeEach(async () => {
    minute = 0;
    await addEvent('e1');
    await addEvent('e2');
  });

  it('初めての回は、それまでの申込を知らせずに、今から数え始める', async () => {
    await addRegistration('e1', 'alice', recent());
    const { sent, send } = sender();
    await run({ send, now });
    expect(sent).toEqual([]);
    expect((await data('group/notify'))?.registrationsCheckedAt.toMillis()).toBe(now.getTime() - SETTLE_MS);
  });

  it('前の回より後の申込を、イベントごとにまとめて管理者全員に 1 通ずつ送り、次の回では送らない', async () => {
    await db.doc('group/notify').set({ registrationsCheckedAt: since, boardCheckedAt: since });
    await addRegistration('e1', 'old', Timestamp.fromMillis(since.toMillis() - 1));
    await addRegistration('e1', 'alice', recent());
    await addRegistration('e2', 'bob', recent());
    await addRegistration('e1', 'carol', recent());
    const { sent, send } = sender();

    const result = await run({ send, now });
    expect(sent.map((s) => s.to.email)).toEqual(['owner@example.org', 'admin@example.org']);
    const { subject, text } = sent[0].mail;
    expect(subject).toBe('【テストの会】イベントへの新しい申込が 3 件あります');
    expect(text).toContain('■ e1 のイベント\n- alice 本名（alice さん）\n- carol 本名（carol さん）');
    expect(text).toContain(`${siteUrl}/admin/events/e1`);
    expect(text).toContain('■ e2 のイベント\n- bob 本名（bob さん）');
    expect(text).not.toContain('old');
    expect(result.notifiedRegistrations).toBe(3);

    await run({ send, now: new Date(now.getTime() + 60 * 60 * 1000) });
    expect(sent).toHaveLength(2);
  });

  it('コメントがあれば、申込者の下に載せる', async () => {
    await db.doc('group/notify').set({ registrationsCheckedAt: since });
    await addRegistration('e1', 'alice', recent());
    await db.doc('events/e1/registrations/alice').update({ comment: '子ども 2 人と\n参加します' });
    const { sent, send } = sender();
    await run({ send, now });
    expect(sent[0].mail.text).toContain('- alice 本名（alice さん）\n  コメント：子ども 2 人と\n  参加します\n');
  });

  it('直前の 1 分に書かれた申込は、次の回に回す', async () => {
    await db.doc('group/notify').set({ registrationsCheckedAt: since });
    await addRegistration('e1', 'alice', Timestamp.fromMillis(now.getTime() - 10_000));
    const { sent, send } = sender();
    await run({ send, now });
    expect(sent).toEqual([]);
    await run({ send, now: new Date(now.getTime() + 60 * 60 * 1000) });
    expect(sent.map((s) => s.to.email)).toEqual(['owner@example.org', 'admin@example.org']);
  });

  it('管理者自身の申込は、その人宛てには載せない', async () => {
    await db.doc('group/notify').set({ registrationsCheckedAt: since });
    await addRegistration('e1', 'admin', recent());
    const { sent, send } = sender();
    await run({ send, now });
    expect(sent.map((s) => s.to.email)).toEqual(['owner@example.org']);
  });

  it('誰にも届かなければ、次の回に送り直す', async () => {
    await db.doc('group/notify').set({ registrationsCheckedAt: since });
    await addRegistration('e1', 'alice', recent());
    const failing = sender(['owner@example.org', 'admin@example.org']);
    const result = await run({ send: failing.send, now });
    expect(result.notifiedRegistrations).toBe(0);
    expect((await data('group/notify'))?.registrationsCheckedAt.toMillis()).toBe(since.toMillis());

    const { sent, send } = sender();
    await run({ send, now });
    expect(sent.map((s) => s.to.email)).toEqual(['owner@example.org', 'admin@example.org']);
  });

  it('dryRun では、送らず記録もしない', async () => {
    await db.doc('group/notify').set({ registrationsCheckedAt: since });
    await addRegistration('e1', 'alice', recent());
    const { sent, send } = sender();
    const result = await run({ send, now, dryRun: true });
    expect(sent).toEqual([]);
    expect(result.notifiedRegistrations).toBe(1);
    expect((await data('group/notify'))?.registrationsCheckedAt.toMillis()).toBe(since.toMillis());
  });
});

describe('掲示板の書き込みの通知', () => {
  const now = new Date('2026-12-01T12:00:00+09:00');
  const since = Timestamp.fromMillis(now.getTime() - 60 * 60 * 1000);
  let minute = 0;
  const recent = () => Timestamp.fromMillis(since.toMillis() + ++minute * 60_000);

  async function addTopic(id: string, uid: string, createdAt: Timestamp, body = `${id} の本文`) {
    await db.doc(`topics/${id}`).set({
      uid,
      nickname: `${uid} さん`,
      title: `${id} の話題`,
      body,
      createdAt,
      lastPostedAt: createdAt,
      lastReplyId: null,
    });
  }

  async function addReply(topicId: string, id: string, uid: string, createdAt: Timestamp) {
    await db.doc(`topics/${topicId}/replies/${id}`).set({ uid, nickname: `${uid} さん`, body: `${id} の本文`, createdAt });
    await db.doc(`topics/${topicId}`).update({ lastPostedAt: createdAt, lastReplyId: id });
  }

  beforeEach(() => {
    minute = 0;
  });

  it('初めての回は、それまでの書き込みを知らせずに、今から数え始める', async () => {
    await addTopic('t1', 'alice', recent());
    const { sent, send } = sender();
    await run({ send, now });
    expect(sent).toEqual([]);
    expect((await data('group/notify'))?.boardCheckedAt.toMillis()).toBe(now.getTime() - SETTLE_MS);
  });

  it('新しい話題と返信を、話題ごとにまとめて管理者全員に 1 通ずつ送り、次の回では送らない', async () => {
    await addTopic('old', 'alice', Timestamp.fromMillis(since.toMillis() - 60_000));
    await db.doc('group/notify').set({ boardCheckedAt: since });
    await addReply('old', 'r1', 'bob', recent());
    await addTopic('t1', 'alice', recent());
    await addReply('t1', 'r2', 'bob', recent());
    const { sent, send } = sender();

    const result = await run({ send, now });
    expect(sent.map((s) => s.to.email)).toEqual(['owner@example.org', 'admin@example.org']);
    const { subject, text } = sent[0].mail;
    expect(subject).toBe('【テストの会】掲示板に新しい書き込みが 3 件あります');
    expect(text).toContain('■ old の話題\n- bob さん（返信）\n  r1 の本文');
    expect(text).toContain('■ t1 の話題\n- alice さん（新しい話題）\n  t1 の本文\n- bob さん（返信）\n  r2 の本文');
    expect(text).toContain(`${siteUrl}/board/t1`);
    expect(text).not.toContain('old の本文');
    expect(result.notifiedPosts).toBe(3);

    await run({ send, now: new Date(now.getTime() + 60 * 60 * 1000) });
    expect(sent).toHaveLength(2);
  });

  it('長い書き込みは先頭だけを載せる', async () => {
    await db.doc('group/notify').set({ boardCheckedAt: since });
    await addTopic('t1', 'alice', recent(), 'あ'.repeat(POST_EXCERPT_LENGTH + 10));
    const { sent, send } = sender();
    await run({ send, now });
    expect(sent[0].mail.text).toContain(`  ${'あ'.repeat(POST_EXCERPT_LENGTH)}…\n`);
  });

  it('管理者自身の書き込みは、その人宛てには載せない', async () => {
    await db.doc('group/notify').set({ boardCheckedAt: since });
    await addTopic('t1', 'admin', recent());
    const { sent, send } = sender();
    const result = await run({ send, now });
    expect(sent.map((s) => s.to.email)).toEqual(['owner@example.org']);
    expect(result.notifiedPosts).toBe(1);
  });

  it('自分の書き込みしかない管理者だけなら、送らずに通知済みにする', async () => {
    await db.doc('group/notify').set({ boardCheckedAt: since });
    await db.doc('members/admin').delete();
    await addTopic('t1', 'owner', recent());
    const { sent, send } = sender();
    await run({ send, now });
    expect(sent).toEqual([]);
    expect((await data('group/notify'))?.boardCheckedAt.toMillis()).toBe(now.getTime() - SETTLE_MS);
  });

  it('誰にも届かなければ、次の回に送り直す', async () => {
    await db.doc('group/notify').set({ boardCheckedAt: since });
    await addTopic('t1', 'alice', recent());
    const failing = sender(['owner@example.org', 'admin@example.org']);
    await run({ send: failing.send, now });
    expect((await data('group/notify'))?.boardCheckedAt.toMillis()).toBe(since.toMillis());

    const { sent, send } = sender();
    await run({ send, now });
    expect(sent.map((s) => s.to.email)).toEqual(['owner@example.org', 'admin@example.org']);
  });
});

describe('最後に動いた日時', () => {
  it('動くたびに group/heartbeat に日時を書く。dryRun では書かない', async () => {
    await run({ dryRun: true });
    expect(await data('group/heartbeat')).toBeUndefined();
    await run();
    expect((await data('group/heartbeat'))?.ranAt).toBeInstanceOf(Timestamp);
  });
});

describe('dryRun', () => {
  it('送信も書き込みもせず、送る予定だけを返す', async () => {
    await addApplication('bob');
    await addMember('alice', 'member');
    const { sent, send } = sender();

    const result = await run({ send, dryRun: true });
    expect(sent).toEqual([]);
    expect(result.sent).toEqual([
      { kind: 'applications', uid: 'owner' },
      { kind: 'applications', uid: 'admin' },
      { kind: 'welcome', uid: 'alice' },
    ]);
    expect(result.notifiedApplications).toBe(1);
    expect((await data('applications/bob'))?.notifiedAt).toBeUndefined();
    expect((await data('members/alice'))?.welcomedAt).toBeUndefined();
  });
});

describe('掲示板の週 1 回のまとめ', () => {
  // 2026-12-07 は月曜日
  const monday = new Date('2026-12-07T09:00:00+09:00');
  const lastWeek = (days: number) => Timestamp.fromDate(new Date(new Date('2026-11-30T12:00:00+09:00').getTime() + days * DAY_MS));

  async function addTopic(id: string, createdAt: Timestamp, replies: Timestamp[] = []) {
    await db.doc(`topics/${id}`).set({
      uid: 'admin',
      nickname: 'admin さん',
      title: `${id} の話題`,
      body: '本文',
      createdAt,
      lastPostedAt: replies.at(-1) ?? createdAt,
      lastReplyId: null,
    });
    for (const [i, at] of replies.entries()) {
      await db.doc(`topics/${id}/replies/r${i}`).set({ uid: 'admin', nickname: 'admin さん', body: '返信', createdAt: at });
    }
  }

  it('受け取る設定の人だけに、先週書き込みのあった話題を月曜日に 1 度だけ送る', async () => {
    await addMember('alice', 'member', { welcomedAt: nextTime(), boardDigest: true });
    await addMember('bob', 'member', { welcomedAt: nextTime() });
    await addTopic('t1', lastWeek(1));
    await addTopic('t2', Timestamp.fromDate(new Date('2026-11-01T00:00:00+09:00')), [lastWeek(2), lastWeek(3)]);
    await addTopic('t3', Timestamp.fromDate(new Date('2026-11-01T00:00:00+09:00')));

    const first = sender();
    await run({ send: first.send, now: monday });
    const digests = first.sent.filter((s) => s.mail.subject.includes('掲示板のまとめ'));
    expect(digests.map((s) => s.to.email)).toEqual(['alice@example.org']);
    expect(digests[0].mail.subject).toBe('【テストの会】掲示板のまとめ（2 件の話題）');
    expect(digests[0].mail.text).toContain('■ t1 の話題（新しい話題）');
    expect(digests[0].mail.text).toContain('■ t2 の話題（返信 2 件）');
    expect(digests[0].mail.text).not.toContain('t3');
    expect(await data('members/alice')).toMatchObject({ digestSentFor: '2026-12-07' });

    const second = sender();
    await run({ send: second.send, now: new Date(monday.getTime() + 60 * 60 * 1000) });
    expect(second.sent.filter((s) => s.mail.subject.includes('掲示板のまとめ'))).toHaveLength(0);
  });

  it('月曜日の朝より前と、ほかの曜日には送らない。掲示板を使わないときも送らない', async () => {
    await addMember('alice', 'member', { welcomedAt: nextTime(), boardDigest: true });
    await addTopic('t1', lastWeek(1));
    const { sent, send } = sender();
    await run({ send, now: new Date('2026-12-07T07:00:00+09:00') });
    await run({ send, now: new Date('2026-12-08T09:00:00+09:00') });
    await db.doc('group/profile').update({ boardEnabled: false });
    await run({ send, now: monday });
    expect(sent.filter((s) => s.mail.subject.includes('掲示板のまとめ'))).toHaveLength(0);
  });

  it('書き込みのない週は送らない', async () => {
    await addMember('alice', 'member', { welcomedAt: nextTime(), boardDigest: true });
    const { sent, send } = sender();
    await run({ send, now: monday });
    expect(sent.filter((s) => s.mail.subject.includes('掲示板のまとめ'))).toHaveLength(0);
    expect(await data('members/alice')).toMatchObject({ digestSentFor: '2026-12-07' });
  });
});
