// 通知メールの文面。Firestore には触らず、渡された値から件名と本文を組み立てる。
import { mapUrl } from '../../web/src/lib/calendar';
import { formatDateTime, formatEventDate } from './time';
export interface Mail {
  subject: string;
  text: string;
  /** 返信先。省略すると既定の返信先（環境変数 REPLY_TO）になる */
  replyTo?: { name: string; email: string };
}

/** 申し込みの通知に載せる内容 */
export interface ApplicantSummary {
  realName: string;
  nickname: string;
  reason: string;
}

/** サイトの URL（末尾の / はあってもなくてもよい）にパスをつなぐ */
export function pageUrl(siteUrl: string, path: string): string {
  return `${siteUrl.replace(/\/+$/, '')}${path}`;
}

/** 管理者宛て：その回に見つかった新しい申し込みをまとめて知らせる */
export function applicationsMail(groupName: string, siteUrl: string, applicants: ApplicantSummary[]): Mail {
  const items = applicants.map((a) => `- ${a.realName}（${a.nickname}）\n  理由：${indent(a.reason)}`);
  return {
    subject: `【${groupName}】新しい参加申し込みが ${applicants.length} 件あります`,
    text: [
      `${groupName} に新しい参加申し込みがありました。`,
      '承認するか削除するかを、次のページで選んでください。',
      pageUrl(siteUrl, '/admin/applications'),
      '',
      ...items,
      '',
    ].join('\n'),
  };
}

/** イベントへの申込の通知に載せる内容 */
export interface RegistrationSummary {
  eventId: string;
  eventTitle: string;
  realName: string;
  nickname: string;
  /** 申し込むときに書いたコメント。書かなかったときはない */
  comment?: string;
}

/** 管理者宛て：その回に見つかったイベントへの新しい申込を、イベントごとにまとめて知らせる */
export function registrationsMail(groupName: string, siteUrl: string, registrations: RegistrationSummary[]): Mail {
  const lines: string[] = [];
  for (const [eventId, regs] of groupBy(registrations, (r) => r.eventId)) {
    lines.push(`■ ${regs[0].eventTitle}`);
    for (const r of regs) {
      lines.push(`- ${r.realName}（${r.nickname}）`);
      if (r.comment) lines.push(`  コメント：${indent(r.comment)}`);
    }
    lines.push(`申込者の一覧：${pageUrl(siteUrl, `/admin/events/${eventId}`)}`, '');
  }
  return {
    subject: `【${groupName}】イベントへの新しい申込が ${registrations.length} 件あります`,
    text: [`${groupName} のイベントに、新しい申込がありました。`, '', ...lines].join('\n'),
  };
}

/** 空きが出たキャンセル待ちの通知に載せる内容 */
export interface WaitlistSummary {
  eventId: string;
  eventTitle: string;
  /** 空いている人数 */
  seats: number;
  /** キャンセル待ちの人数 */
  waiting: number;
}

/** 管理者宛て：キャンセル待ちの人がいるイベントに空きが出たことを知らせる（繰り上げは管理者が画面で行う） */
export function waitlistMail(groupName: string, siteUrl: string, items: WaitlistSummary[]): Mail {
  const lines: string[] = [];
  for (const w of items) {
    lines.push(`■ ${w.eventTitle}`, `空き ${w.seats} 人・キャンセル待ち ${w.waiting} 人`, pageUrl(siteUrl, `/admin/events/${w.eventId}`), '');
  }
  return {
    subject: `【${groupName}】キャンセル待ちのあるイベントに空きが出ました`,
    text: [
      `${groupName} の次のイベントに空きが出ました。キャンセル待ちの人がいるあいだは、ほかの人は申し込めません。`,
      'イベントの画面の「キャンセル待ち」から、登録の早い順に繰り上げてください。',
      '',
      ...lines,
    ].join('\n'),
  };
}

/** 掲示板のまとめに載せる、話題 1 つ */
export interface DigestTopic {
  topicId: string;
  title: string;
  /** その週に立てた話題か */
  isNew: boolean;
  /** その週の返信の数 */
  replies: number;
}

/** 本人宛て：掲示板の週 1 回のまとめ（受け取る設定にした人だけ） */
export function boardDigestMail(groupName: string, siteUrl: string, nickname: string, topics: DigestTopic[]): Mail {
  const lines: string[] = [];
  for (const t of topics) {
    const what = [t.isNew ? '新しい話題' : '', t.replies > 0 ? `返信 ${t.replies} 件` : ''].filter(Boolean).join('・');
    lines.push(`■ ${t.title}（${what}）`, pageUrl(siteUrl, `/board/${t.topicId}`), '');
  }
  return {
    subject: `【${groupName}】掲示板のまとめ（${topics.length} 件の話題）`,
    text: [
      `${nickname} さん`,
      '',
      `${groupName} の掲示板で、先週書き込みのあった話題です。`,
      '',
      ...lines,
      'このメールを止めるときは、マイページの「メールの受け取り」で変えられます。',
      pageUrl(siteUrl, '/me'),
      '',
    ].join('\n'),
  };
}

/** 掲示板の通知に載せる内容 */
export interface PostSummary {
  topicId: string;
  topicTitle: string;
  /** 話題を立てたのか、返信したのか */
  kind: 'topic' | 'reply';
  nickname: string;
  body: string;
}

/** 通知に載せる書き込みの抜粋の長さ */
export const POST_EXCERPT_LENGTH = 100;

/** 管理者宛て：その回に見つかった掲示板の新しい書き込みを、話題ごとにまとめて知らせる */
export function boardMail(groupName: string, siteUrl: string, posts: PostSummary[]): Mail {
  const lines: string[] = [];
  for (const [topicId, items] of groupBy(posts, (p) => p.topicId)) {
    lines.push(`■ ${items[0].topicTitle}`);
    for (const p of items) {
      lines.push(`- ${p.nickname}（${p.kind === 'topic' ? '新しい話題' : '返信'}）`, `  ${indent(excerpt(p.body))}`);
    }
    lines.push(pageUrl(siteUrl, `/board/${topicId}`), '');
  }
  return {
    subject: `【${groupName}】掲示板に新しい書き込みが ${posts.length} 件あります`,
    text: [`${groupName} の掲示板に、新しい書き込みがありました。`, '', ...lines].join('\n'),
  };
}

/** 本人宛て：参加が承認されたことを知らせる */
export function welcomeMail(groupName: string, siteUrl: string, nickname: string): Mail {
  return {
    subject: `【${groupName}】参加が承認されました`,
    text: [
      `${nickname} さん`,
      '',
      `${groupName} への参加が承認されました。`,
      '次のページからイベントを見て、申し込めます。',
      pageUrl(siteUrl, '/events'),
      '',
    ].join('\n'),
  };
}

/** 管理者が画面で書いたメール。件名にグループ名を付け、本文の後ろに送り主を添える */
export function adminMail(groupName: string, siteUrl: string, subject: string, body: string): Mail {
  return {
    subject: `【${groupName}】${subject}`,
    text: [body.trimEnd(), '', '---', `このメールは ${groupName} の管理者が送りました。`, siteUrl, ''].join('\n'),
  };
}

/** 問い合わせの通知に載せる内容 */
export interface InquirySummary {
  realName: string;
  nickname: string;
  email: string;
  subject: string;
  body: string;
}

/** 管理者宛て：メンバーからの問い合わせを知らせる。返信すると送った人に届くよう、返信先を送った人にする */
export function inquiryMail(groupName: string, siteUrl: string, inquiry: InquirySummary): Mail {
  return {
    subject: `【${groupName}】問い合わせ：${inquiry.subject}`,
    text: [
      `${groupName} のメンバーから、管理者への問い合わせが届きました。`,
      'このメールに返信すると、送った人に届きます。',
      '',
      `送った人：${inquiry.realName}（${inquiry.nickname}）`,
      `件名：${inquiry.subject}`,
      '',
      inquiry.body.trimEnd(),
      '',
      '---',
      '届いた問い合わせは、次のページでも見られます。',
      pageUrl(siteUrl, '/admin/inquiries'),
      '',
    ].join('\n'),
    replyTo: { name: inquiry.realName, email: inquiry.email },
  };
}

/** 受付メールとリマインドに載せるイベントの内容 */
export interface EventSummary {
  id: string;
  title: string;
  startAt: Date;
  endAt: Date;
  venue: string;
  address: string;
  /** オンラインの接続先。申し込んだ本人宛てのメールにだけ載せる。空なら未定 */
  onlineAccess?: string;
  online?: boolean;
}

function eventLines(siteUrl: string, event: EventSummary): string[] {
  return [
    `■ ${event.title}`,
    `日時：${formatEventDate(event.startAt, event.endAt)}`,
    `会場：${event.venue}`,
    ...(event.address ? [`住所：${event.address}`, `地図：${mapUrl(event.address)}`] : []),
    ...(event.online
      ? event.onlineAccess
        ? ['接続先：', event.onlineAccess.trim()]
        : ['接続先：決まりしだい、イベントのページに表示します。']
      : []),
    '',
    'イベントの詳細は、次のページをご覧ください。カレンダーへの追加も、このページからできます。',
    pageUrl(siteUrl, `/events/${event.id}`),
  ];
}

/** 本人宛て：イベントへの申込を受け付けたことを知らせる */
export function confirmationMail(
  groupName: string,
  siteUrl: string,
  event: EventSummary,
  nickname: string,
  /** キャンセル待ちから繰り上げた申込なら true */
  fromWaitlist = false,
): Mail {
  return {
    subject: fromWaitlist
      ? `【${groupName}】キャンセル待ちから参加が決まりました：${event.title}`
      : `【${groupName}】お申し込みを受け付けました：${event.title}`,
    text: [
      `${nickname} さん`,
      '',
      fromWaitlist
        ? `${groupName} です。キャンセル待ちに登録いただいていた次のイベントに空きが出たので、参加が決まりました。`
        : `${groupName} です。次のイベントへのお申し込みを受け付けました。`,
      '',
      ...eventLines(siteUrl, event),
      '',
      `都合が悪くなったときは、上のページからキャンセルしてください（${formatDateTime(event.startAt)} まで受け付けます）。`,
      '開催の前日に、あらためてご案内のメールをお送りします。',
      '',
    ].join('\n'),
  };
}

/** 本人宛て：開催の前日に知らせる */
export function reminderMail(groupName: string, siteUrl: string, event: EventSummary, nickname: string): Mail {
  return {
    subject: `【${groupName}】明日開催：${event.title}`,
    text: [
      `${nickname} さん`,
      '',
      `${groupName} です。お申し込みいただいたイベントは、いよいよ明日です。`,
      '',
      ...eventLines(siteUrl, event),
      '',
      '参加できなくなったときは、上のページからキャンセルしてください。',
      '',
    ].join('\n'),
  };
}

/** 理由が複数行のとき、2 行目以降を箇条書きの中にそろえる */
function indent(text: string): string {
  return text.trim().replace(/\r?\n/g, '\n  ');
}

/** 長い書き込みは、先頭だけにする */
function excerpt(text: string): string {
  const t = text.trim();
  const chars = [...t];
  return chars.length > POST_EXCERPT_LENGTH ? `${chars.slice(0, POST_EXCERPT_LENGTH).join('')}…` : t;
}

/** 出てきた順を保って、キーごとにまとめる */
function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    groups.set(k, [...(groups.get(k) ?? []), item]);
  }
  return groups;
}
