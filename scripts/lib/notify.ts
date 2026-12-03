// 参加申し込みの通知（管理者宛て）、承認の通知（本人宛て）、イベントの受付メールとリマインド（本人宛て）、
// イベントへの申込と掲示板の書き込みの通知（管理者宛て）、管理者が書いたメール（mails）、
// メンバーからの問い合わせ（inquiries。管理者宛て）。毎時の Actions から実行する。
// 送ったかどうかは applications の notifiedAt、members の welcomedAt、registrations の confirmedAt・remindedAt（と remindedFor）、
// mails の deliveredUids、inquiries の notifiedAt、group/notify の日時（申込と掲示板の通知をどこまで送ったか）で判定する。
// 送信に成功してから記録するので、失敗した分は次の回に送り直す。
import { FieldValue, Timestamp, type DocumentReference, type Firestore } from 'firebase-admin/firestore';
import {
  adminMail,
  applicationsMail,
  boardDigestMail,
  boardMail,
  confirmationMail,
  inquiryMail,
  registrationsMail,
  reminderMail,
  waitlistMail,
  welcomeMail,
  type ApplicantSummary,
  type DigestTopic,
  type EventSummary,
  type Mail,
  type PostSummary,
  type RegistrationSummary,
  type WaitlistSummary,
} from './messages';
import { digestWindow, isReminderDue, wasReminded } from './time';

export interface Recipient {
  name: string;
  email: string;
}

export type SendMail = (to: Recipient, mail: Mail) => Promise<void>;

export interface NotifyOptions {
  db: Firestore;
  /** メールに載せるサイトの URL */
  siteUrl: string;
  send: SendMail;
  /** true なら送信も書き込みもせず、予定だけを返す */
  dryRun: boolean;
  /** リマインドを送り始める、開催前日の時刻（日本時間の時）。既定は DEFAULT_REMINDER_HOUR */
  reminderHour?: number;
  /** 今の時刻（テスト用）。既定は実行した時刻 */
  now?: Date;
}

export const DEFAULT_REMINDER_HOUR = 18;

/** 掲示板の週 1 回のまとめを送り始める、月曜日の時刻（日本時間の時） */
export const DIGEST_HOUR = 8;

/** REMINDER_HOUR を読む。空なら既定の時刻 */
export function parseReminderHour(value: string | undefined): number {
  if (value === undefined || value.trim() === '') return DEFAULT_REMINDER_HOUR;
  const hour = Number(value);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    throw new Error(`環境変数 REMINDER_HOUR は 0〜23 の整数にしてください（今の値：${value}）`);
  }
  return hour;
}


export type DeliveryKind =
  | 'applications'
  | 'welcome'
  | 'confirmation'
  | 'reminder'
  | 'registrations'
  | 'board'
  | 'waitlist'
  | 'digest'
  | 'mail'
  | 'inquiry';

export interface Delivery {
  kind: DeliveryKind;
  /** 宛先のメンバーの uid */
  uid: string;
  /** 管理者のメールのとき、その ID */
  mailId?: string;
  /** 受付メールとリマインドのとき、イベントの ID */
  eventId?: string;
  /** 問い合わせの通知のとき、その ID */
  inquiryId?: string;
}

export interface NotifyResult {
  /** 送ったメール（dryRun では送る予定のメール） */
  sent: Delivery[];
  failed: (Delivery & { error: string })[];
  /** 届かない宛先として記録済みのため、送らなかったもの */
  skipped: Delivery[];
  /** この回に、届かない宛先として新しく記録した件数 */
  newMailErrors: number;
  /** 失敗が続いたため、途中で送信をやめた */
  stopped: boolean;
  /** 通知済みにした申し込みの件数（dryRun では通知する予定の件数） */
  notifiedApplications: number;
  /** 管理者のメールのうち、全員に届けて送信済みにした件数 */
  completedMails: number;
  /** 管理者のメールのうち、送り直しても届かない宛先があり、一部失敗で止めた件数 */
  failedMails: number;
  /** 通知済みにした問い合わせの件数（dryRun では通知する予定の件数） */
  notifiedInquiries: number;
  /** 管理者に知らせたイベントへの申込の件数（dryRun では知らせる予定の件数） */
  notifiedRegistrations: number;
  /** 管理者に知らせた掲示板の書き込みの件数（dryRun では知らせる予定の件数） */
  notifiedPosts: number;
  /** 受付メールとリマインドの対象にしたイベント（dryRun の見本に使う） */
  events: Map<string, EventSummary>;
  warnings: string[];
}

/**
 * 宛先そのものが受け取れないとわかった送信の失敗（SMTP サーバーが RCPT TO を 5xx で断った、宛先の形が正しくない）。
 * SMTP の設定や上限の問題ではないので、連続の失敗には数えない。その宛先は mailErrors に記録し、管理者が消すまで送らない
 */
export class RecipientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RecipientError';
  }
}

/** 届かない宛先の記録（Admin SDK だけが書く。管理者が読み、消すと次の回からまた送る） */
export const MAIL_ERRORS_COLLECTION = 'mailErrors';

/** mailErrors のドキュメントの ID。メールアドレスを小文字にし、ID に使えない / を置き換える */
export function mailErrorId(email: string): string {
  return email.trim().toLowerCase().replaceAll('/', '%2F');
}

/** 連続でこの回数失敗したら、SMTP の設定や上限の問題とみなして送信をやめる */
export const MAX_CONSECUTIVE_FAILURES = 3;

/** 管理者のメールで、届かない宛先が残ったまま、この回数送り直したら一部失敗として止める */
export const MAX_MAIL_ATTEMPTS = 3;

/**
 * イベントへの申込と掲示板の書き込みの通知では、この時間より前に書かれたものだけを扱う（残りは次の回に回す）。
 * 書き込みの日時はサーバーの時刻なので、読んでいる最中に書かれたものや、時計のずれで取りこぼさないように
 */
export const SETTLE_MS = 60_000;

/** 申込と掲示板の通知を、どこまで送ったか（Admin SDK だけが読み書きする。ルールではだれも読めない） */
export const NOTIFY_STATE_PATH = 'group/notify';

/** Notify が最後に動いた日時（管理者が読める。書くのは Admin SDK だけ） */
export const HEARTBEAT_PATH = 'group/heartbeat';

// gRPC の NOT_FOUND
const NOT_FOUND = 5;

export async function runNotify(opts: NotifyOptions): Promise<NotifyResult> {
  const { db, siteUrl, dryRun } = opts;
  const result: NotifyResult = {
    sent: [],
    failed: [],
    skipped: [],
    newMailErrors: 0,
    stopped: false,
    notifiedApplications: 0,
    completedMails: 0,
    failedMails: 0,
    notifiedInquiries: 0,
    notifiedRegistrations: 0,
    notifiedPosts: 0,
    events: new Map(),
    warnings: [],
  };
  let consecutiveFailures = 0;
  /** 届かない宛先（mailErrors の ID）。読むのはグループを確かめたあと */
  const badRecipients = new Set<string>();

  /** 1 通送る。送れたら true */
  const deliver = async (delivery: Delivery, to: Recipient, mail: Mail): Promise<boolean> => {
    if (badRecipients.has(mailErrorId(to.email))) {
      result.skipped.push(delivery);
      return false;
    }
    if (dryRun) {
      result.sent.push(delivery);
      return true;
    }
    if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
      result.stopped = true;
      return false;
    }
    try {
      await opts.send(to, mail);
    } catch (e) {
      result.failed.push({ ...delivery, error: (e as Error).message });
      if (e instanceof RecipientError) {
        // 宛先の問題なので、ほかの宛先への送信は続ける。この回の残りと次の回からは、管理者が記録を消すまで送らない
        const id = mailErrorId(to.email);
        badRecipients.add(id);
        result.newMailErrors++;
        await db.collection(MAIL_ERRORS_COLLECTION).doc(id).set({
          uid: delivery.uid,
          email: to.email,
          error: e.message,
          at: FieldValue.serverTimestamp(),
        });
      } else {
        consecutiveFailures++;
      }
      return false;
    }
    consecutiveFailures = 0;
    result.sent.push(delivery);
    return true;
  };

  const group = await db.doc('group/profile').get();
  if (!group.exists) {
    result.warnings.push('グループがまだ作られていないため、何も送りませんでした');
    return result;
  }
  // 特権管理者がデータを取り込んでいる間は送らない（取り込み途中のデータに、送ってはいけないメールが混ざらないように）
  if ((await db.doc('group/import').get()).exists) {
    result.warnings.push('データの取り込み中のため、何も送りませんでした');
    return result;
  }
  const groupName: string = group.get('name');

  const members = (await db.collection('members').orderBy('joinedAt').get()).docs;
  const admins = members.filter((m) => ['owner', 'admin'].includes(m.get('role')));

  // 届かない宛先の記録を読む。もうメンバーでない人の記録は、個人情報を残さないよう消す
  const memberIds = new Set(members.map((m) => m.id));
  for (const doc of (await db.collection(MAIL_ERRORS_COLLECTION).get()).docs) {
    if (!memberIds.has(doc.get('uid'))) {
      if (!dryRun) await doc.ref.delete();
      continue;
    }
    badRecipients.add(doc.id);
  }

  /**
   * 管理者宛てのまとめの通知を、管理者 1 人につき 1 通送る。本人が書いたもの（uid が同じもの）は、その人宛てには載せない。
   * 1 人にでも届けば（載せるものがだれにもなければ、それも）true。申し込みの通知と同じく、
   * 壊れた宛先が 1 つあるだけで、ほかの管理者に同じ通知が毎時届かないようにする
   */
  const notifyAdmins = async <T extends { uid: string }>(
    kind: DeliveryKind,
    items: T[],
    compose: (items: T[]) => Mail,
  ): Promise<boolean> => {
    if (items.length === 0) return false;
    let delivered = false;
    let anyone = false;
    for (const admin of admins) {
      const mine = items.filter((i) => i.uid !== admin.id);
      if (mine.length === 0) continue;
      anyone = true;
      const to = { name: admin.get('realName'), email: admin.get('email') };
      if (await deliver({ kind, uid: admin.id }, to, compose(mine))) delivered = true;
    }
    return delivered || !anyone;
  };

  // 申し込みの通知：その回の新しい申し込みをまとめて、管理者 1 人につき 1 通送る
  const pending = (await db.collection('applications').orderBy('createdAt').get()).docs.filter(
    (a) => a.get('notifiedAt') == null,
  );
  if (pending.length > 0) {
    const applicants: ApplicantSummary[] = pending.map((a) => ({
      realName: a.get('realName'),
      nickname: a.get('nickname'),
      reason: a.get('reason'),
    }));
    const mail = applicationsMail(groupName, siteUrl, applicants);
    let delivered = false;
    for (const admin of admins) {
      const to = { name: admin.get('realName'), email: admin.get('email') };
      if (await deliver({ kind: 'applications', uid: admin.id }, to, mail)) delivered = true;
    }
    // 1 人にでも届けば通知済みにする（壊れた宛先が 1 つあるだけで、ほかの管理者に毎時同じメールが届かないように）
    if (delivered) {
      result.notifiedApplications = pending.length;
      if (!dryRun) for (const a of pending) await record(a.ref, 'notifiedAt');
    }
  }

  // 承認の通知：特権管理者は自分でグループを作ったので送らない
  for (const member of members) {
    if (member.get('role') === 'owner' || member.get('welcomedAt') != null) continue;
    const to = { name: member.get('realName'), email: member.get('email') };
    const mail = welcomeMail(groupName, siteUrl, member.get('nickname'));
    if ((await deliver({ kind: 'welcome', uid: member.id }, to, mail)) && !dryRun) await record(member.ref, 'welcomedAt');
  }

  // 申込と掲示板の通知は、前の回に送ったところ（group/notify）より後に書かれ、cutoff までに書かれたものを送る。
  // 初めての回は、それまでの分を送らずに、今から数え始める（この機能を入れたときに、昔の分がまとめて届かないように）
  const now = opts.now ?? new Date();
  const cutoff = Timestamp.fromMillis(now.getTime() - SETTLE_MS);
  const stateRef = db.doc(NOTIFY_STATE_PATH);
  const state = await stateRef.get();
  const registrationsSince: Timestamp | undefined = state.get('registrationsCheckedAt') ?? undefined;
  const boardSince: Timestamp | undefined = state.get('boardCheckedAt') ?? undefined;
  const isNew = (t: Timestamp | null | undefined, since: Timestamp | undefined) =>
    since !== undefined && t != null && t.toMillis() > since.toMillis() && t.toMillis() <= cutoff.toMillis();
  const newRegistrations: (RegistrationSummary & { uid: string })[] = [];
  // キャンセル待ちの人がいるのに空きが出たイベント。知らせたら waitlistNoticed を付け、満員に戻るかキャンセル待ちがいなくなったら外す
  const openedWaitlists: { summary: WaitlistSummary & { uid: string }; ref: DocumentReference }[] = [];

  // 受付メールとリマインド：開始前の公開中のイベントの申込者に送る。キャンセルした人は申込が消えているので送らない。
  // 中止にしたイベントには送らない（中止は、管理者が画面で選べば、申込者宛てのメールで知らせる）。中止のイベントには申し込めないので、
  // 新しい申込の通知の対象にもならない
  // リマインドは、開催日を後ろにずらしたら、新しい日の前日に送り直す（wasReminded）
  const reminderHour = opts.reminderHour ?? DEFAULT_REMINDER_HOUR;
  // 開始前のものだけを Firestore から読む（過去のイベントは増え続けるので、毎時すべて読まない）。
  // 公開中かどうかは読んだあとで見る（両方で絞ると複合インデックスが要るため。開始前の非公開のイベントはわずか）
  const events = (await db.collection('events').where('startAt', '>', Timestamp.fromDate(now)).get()).docs
    .filter((e) => e.get('published') === true && e.get('cancelled') !== true)
    .sort((a, b) => a.get('startAt').toMillis() - b.get('startAt').toMillis());
  for (const doc of events) {
    const event: EventSummary = {
      id: doc.id,
      title: doc.get('title'),
      startAt: doc.get('startAt').toDate(),
      endAt: doc.get('endAt').toDate(),
      venue: doc.get('venue'),
      address: doc.get('address') ?? '',
      online: doc.get('online') === true,
    };
    // 接続先は、申込者だけが読める別のドキュメントにある
    if (event.online) {
      const online = await doc.ref.collection('private').doc('online').get();
      event.onlineAccess = online.get('access') ?? '';
    }
    result.events.set(doc.id, event);
    const capacity: number | null = doc.get('capacity') ?? null;
    const waiting: number = doc.get('waitlistCount') ?? 0;
    const seats = capacity === null ? 0 : capacity - (doc.get('registrationCount') as number);
    if (waiting > 0 && seats > 0) {
      if (doc.get('waitlistNoticed') !== true) {
        openedWaitlists.push({
          summary: { uid: '', eventId: doc.id, eventTitle: event.title, seats, waiting },
          ref: doc.ref,
        });
      }
    } else if (doc.get('waitlistNoticed') === true && !dryRun) {
      await update(doc.ref, { waitlistNoticed: FieldValue.delete() });
    }
    const remind = isReminderDue(event.startAt, reminderHour, now);
    const regs = await doc.ref.collection('registrations').orderBy('createdAt').get();
    for (const reg of regs.docs) {
      // キャンセル待ちから繰り上げた申込は、繰り上げた管理者が知っているので、通知に載せない
      if (isNew(reg.get('createdAt'), registrationsSince) && reg.get('fromWaitlist') !== true) {
        newRegistrations.push({
          uid: reg.id,
          eventId: doc.id,
          eventTitle: event.title,
          realName: reg.get('realName'),
          nickname: reg.get('nickname'),
          ...(reg.get('comment') ? { comment: reg.get('comment') as string } : {}),
        });
      }
      const to = { name: reg.get('realName'), email: reg.get('email') };
      const delivery = { uid: reg.id, eventId: doc.id };
      if (reg.get('confirmedAt') == null) {
        const mail = confirmationMail(groupName, siteUrl, event, reg.get('nickname'), reg.get('fromWaitlist') === true);
        if ((await deliver({ kind: 'confirmation', ...delivery }, to, mail)) && !dryRun) await record(reg.ref, 'confirmedAt');
      }
      const remindedAt: Timestamp | null = reg.get('remindedAt') ?? null;
      const remindedFor: Timestamp | null = reg.get('remindedFor') ?? null;
      if (remind && !wasReminded(remindedAt?.toDate() ?? null, remindedFor?.toDate() ?? null, event.startAt)) {
        const mail = reminderMail(groupName, siteUrl, event, reg.get('nickname'));
        if ((await deliver({ kind: 'reminder', ...delivery }, to, mail)) && !dryRun) {
          // どの開催日時に向けて送ったかも残す（日時を変えたら送り直すため）
          await update(reg.ref, { remindedAt: FieldValue.serverTimestamp(), remindedFor: Timestamp.fromDate(event.startAt) });
        }
      }
    }
  }

  // イベントへの申込の通知：その回の新しい申込をまとめて、管理者 1 人につき 1 通送る（自分の申込は載せない）。
  // 申込は、公開中で締切前（開始前）のイベントにしかできないので、上で読んだ開始前のイベントの分だけを見ればよい
  if (
    await notifyAdmins(
      'registrations',
      newRegistrations,
      (items) => registrationsMail(groupName, siteUrl, items),
    )
  ) {
    result.notifiedRegistrations = newRegistrations.length;
  }
  if (!dryRun && (registrationsSince === undefined || result.notifiedRegistrations > 0 || newRegistrations.length === 0)) {
    await stateRef.set({ registrationsCheckedAt: cutoff }, { merge: true });
  }

  // 空きが出たキャンセル待ちの通知：管理者全員に 1 通（届いたら、そのイベントは満員に戻るまで知らせない）
  if (
    (await notifyAdmins(
      'waitlist',
      openedWaitlists.map((o) => o.summary),
      (items) => waitlistMail(groupName, siteUrl, items),
    )) &&
    !dryRun
  ) {
    for (const o of openedWaitlists) await update(o.ref, { waitlistNoticed: true });
  }

  // 掲示板の通知：前の回より後の、新しい話題と返信をまとめて、管理者 1 人につき 1 通送る（自分の書き込みは載せない）
  const newPosts: (PostSummary & { uid: string })[] = [];
  if (boardSince !== undefined) {
    const topics = await db.collection('topics').where('lastPostedAt', '>', boardSince).orderBy('lastPostedAt').get();
    for (const topic of topics.docs) {
      const base = { topicId: topic.id, topicTitle: topic.get('title') as string };
      if (isNew(topic.get('createdAt'), boardSince)) {
        newPosts.push({ ...base, kind: 'topic', uid: topic.get('uid'), nickname: topic.get('nickname'), body: topic.get('body') });
      }
      const replies = await topic.ref.collection('replies').where('createdAt', '>', boardSince).orderBy('createdAt').get();
      for (const r of replies.docs) {
        if (!isNew(r.get('createdAt'), boardSince)) continue;
        newPosts.push({ ...base, kind: 'reply', uid: r.get('uid'), nickname: r.get('nickname'), body: r.get('body') });
      }
    }
  }
  if (await notifyAdmins('board', newPosts, (items) => boardMail(groupName, siteUrl, items))) {
    result.notifiedPosts = newPosts.length;
  }
  if (!dryRun && (boardSince === undefined || result.notifiedPosts > 0 || newPosts.length === 0)) {
    await stateRef.set({ boardCheckedAt: cutoff }, { merge: true });
  }

  // 掲示板の週 1 回のまとめ：受け取る設定（boardDigest）にした人に、月曜日の朝、先週書き込みのあった話題を送る。
  // 送った週は members の digestSentFor に覚える（届かなかった人には、次の回に送り直す）。掲示板を使わないときは送らない
  const digest = digestWindow(now, DIGEST_HOUR);
  const readers = members.filter((m) => m.get('boardDigest') === true && m.get('digestSentFor') !== digest?.week);
  if (digest && readers.length > 0 && group.get('boardEnabled') !== false) {
    const from = Timestamp.fromDate(digest.from);
    const to = Timestamp.fromDate(digest.to);
    const topics: DigestTopic[] = [];
    const active = await db.collection('topics').where('lastPostedAt', '>=', from).orderBy('lastPostedAt', 'desc').get();
    for (const topic of active.docs) {
      const created: Timestamp | null = topic.get('createdAt') ?? null;
      const isNew = created != null && created.toMillis() >= from.toMillis() && created.toMillis() < to.toMillis();
      const replies = await topic.ref.collection('replies').where('createdAt', '>=', from).where('createdAt', '<', to).get();
      if (isNew || replies.size > 0) topics.push({ topicId: topic.id, title: topic.get('title'), isNew, replies: replies.size });
    }
    for (const member of readers) {
      if (topics.length > 0) {
        const recipient = { name: member.get('realName'), email: member.get('email') };
        const mail = boardDigestMail(groupName, siteUrl, member.get('nickname'), topics);
        if (!(await deliver({ kind: 'digest', uid: member.id }, recipient, mail))) continue;
      }
      // 書き込みのない週は送らずに、送ったことにする
      if (!dryRun) await update(member.ref, { digestSentFor: digest.week });
    }
  }

  // 管理者のメール：送信待ちのものを、書いた順に宛先へ 1 人ずつ送る（ほかの人のアドレスが見えないように）。
  // 届けた人は 1 人ごとに deliveredUids に記録するので、途中で止まっても、次の回に同じ人へは送らない
  const mails = (await db.collection('mails').where('status', '==', 'pending').get()).docs.sort(
    (a, b) => (a.get('createdAt')?.toMillis() ?? 0) - (b.get('createdAt')?.toMillis() ?? 0),
  );
  for (const doc of mails) {
    if (result.stopped) break;
    const delivered = new Set<string>(doc.get('deliveredUids') ?? []);
    const mail = adminMail(groupName, siteUrl, doc.get('subject'), doc.get('body'));
    const failedUids: string[] = [];
    let removed = false;
    for (const r of doc.get('recipients') as (Recipient & { uid: string })[]) {
      if (delivered.has(r.uid)) continue;
      if (await deliver({ kind: 'mail', uid: r.uid, mailId: doc.id }, { name: r.name, email: r.email }, mail)) {
        delivered.add(r.uid);
        // 送信中に管理者が削除したら、残りは送らない
        if (!dryRun && !(await update(doc.ref, { deliveredUids: FieldValue.arrayUnion(r.uid) }))) {
          removed = true;
          break;
        }
      } else {
        failedUids.push(r.uid);
      }
    }
    // 送信をやめたときは、SMTP の問題とみなして、送り直しの回数に数えない
    if (dryRun || removed || result.stopped) continue;
    if (failedUids.length === 0) {
      if (await update(doc.ref, { status: 'sent', failedUids: [], sentAt: FieldValue.serverTimestamp() })) {
        result.completedMails++;
      }
    } else {
      const attempts = (doc.get('attempts') ?? 0) + 1;
      const giveUp = attempts >= MAX_MAIL_ATTEMPTS;
      const saved = await update(doc.ref, {
        attempts,
        failedUids,
        ...(giveUp ? { status: 'failed', sentAt: FieldValue.serverTimestamp() } : {}),
      });
      if (saved && giveUp) result.failedMails++;
    }
  }

  // 問い合わせ：古い順に、送った人を除く管理者全員へ 1 通ずつ送る。返信先は送った人。
  // 申し込みの通知と同じく、1 人にでも届けば通知済みにする
  // 問い合わせは管理者が消すまで残るので、前の回に読み終えたところ（group/notify の inquiriesFrom）から後だけを読む。
  // 次の回の起点は、まだ届いていないもののうち最も古いもの。なければ最後に読んだもの（ただし cutoff より前。
  // 書き込みの確定が前後して、読んだ時点でまだ見えていなかったものを取りこぼさないように）
  const inquiriesFrom: Timestamp | undefined = state.get('inquiriesFrom') ?? undefined;
  const inquiryDocs = (
    await (inquiriesFrom ? db.collection('inquiries').where('createdAt', '>=', inquiriesFrom) : db.collection('inquiries'))
      .orderBy('createdAt')
      .get()
  ).docs;
  const inquiries = inquiryDocs.filter((q) => q.get('notifiedAt') == null);
  /** 届いていない（打ち切りで送らなかったものを含む）うち、最も古いもの */
  let firstUndone: Timestamp | undefined;
  for (const doc of inquiries) {
    if (result.stopped) {
      firstUndone ??= doc.get('createdAt');
      break;
    }
    const mail = inquiryMail(groupName, siteUrl, {
      realName: doc.get('realName'),
      nickname: doc.get('nickname'),
      email: doc.get('email'),
      subject: doc.get('subject'),
      body: doc.get('body'),
    });
    const recipients = admins.filter((a) => a.id !== doc.get('uid'));
    // 送る相手がいない（送った人のほかに管理者がいない）ときは、送るものがないので通知済みにする
    let delivered = recipients.length === 0;
    for (const admin of recipients) {
      const to = { name: admin.get('realName'), email: admin.get('email') };
      if (await deliver({ kind: 'inquiry', uid: admin.id, inquiryId: doc.id }, to, mail)) delivered = true;
    }
    if (delivered) {
      result.notifiedInquiries++;
      if (!dryRun) await record(doc.ref, 'notifiedAt');
    } else firstUndone ??= doc.get('createdAt');
  }
  if (!dryRun) {
    const last: Timestamp | undefined = inquiryDocs.at(-1)?.get('createdAt');
    const next = firstUndone ?? (last && last.toMillis() < cutoff.toMillis() ? last : cutoff);
    if (!inquiriesFrom || next.toMillis() !== inquiriesFrom.toMillis()) await stateRef.set({ inquiriesFrom: next }, { merge: true });
  }

  // 最後に動いた日時を残す。管理者の画面が、定期実行が止まっていないか（GitHub の 60 日ルールなど）を見て知らせる
  if (!dryRun) await db.doc(HEARTBEAT_PATH).set({ ranAt: FieldValue.serverTimestamp() });

  return result;
}

/** 書き込む。送信中に削除されていたら false を返す */
async function update(ref: DocumentReference, data: Record<string, unknown>): Promise<boolean> {
  try {
    await ref.update(data);
    return true;
  } catch (e) {
    if ((e as { code?: unknown }).code === NOT_FOUND) return false;
    throw e;
  }
}

async function record(ref: DocumentReference, field: string) {
  try {
    await ref.update({ [field]: FieldValue.serverTimestamp() });
  } catch (e) {
    // 送信中に削除された申し込みやメンバーは、記録できなくてよい
    if ((e as { code?: unknown }).code !== NOT_FOUND) throw e;
  }
}
