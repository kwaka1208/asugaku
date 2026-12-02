// イベントの変更・中止を、申込者に知らせるメール。
// 管理者が申込のあるイベントの日時・会場などを変えたり、中止にしたりして保存するときに、選べば申込者宛ての管理者のメール（mails）を作る。
// 送るのは毎時の Actions で、ほかの管理者のメールと同じく、送信前ならメールの画面から取りやめられる
import { mapUrl } from './calendar';
import type { EventDoc, EventInput } from './events';
import { formatDateTime, formatEventDate } from './format';
import { LIMITS } from './limits';

/** 申込者に知らせる項目 */
export type ChangedItem = 'date' | 'deadline' | 'venue' | 'address' | 'online' | 'onlineAccess';

const ITEM_LABELS: Record<ChangedItem, string> = {
  date: '日時',
  deadline: '申込の締切',
  venue: '会場',
  address: '住所',
  online: '開き方（会場・オンライン）',
  onlineAccess: '接続先',
};

export function changedItemLabel(item: ChangedItem): string {
  return ITEM_LABELS[item];
}

/**
 * 保存しようとしている内容が、保存されているイベントからどう変わるか。申込者に関わる項目だけを見る
 * （タイトルや本文、定員の変更では知らせない）。beforeAccess は今の接続先
 */
export function eventChanges(before: EventDoc, beforeAccess: string, after: EventInput): ChangedItem[] {
  const items: ChangedItem[] = [];
  const same = (a: Date, b: Date) => a.getTime() === b.getTime();
  if (!same(before.startAt.toDate(), after.startAt) || !same(before.endAt.toDate(), after.endAt)) items.push('date');
  if (!same(before.deadlineAt.toDate(), after.deadlineAt ?? after.startAt)) items.push('deadline');
  if (before.online !== after.online) items.push('online');
  if (!after.online && before.venue !== after.venue) items.push('venue');
  if (!after.online && before.address !== after.address) items.push('address');
  if (after.online && beforeAccess !== after.onlineAccess) items.push('onlineAccess');
  return items;
}

/**
 * 申込者に知らせるメールの件名と本文。cancelling なら中止の知らせ、そうでなければ変更の知らせ。
 * 件名の【グループ名】と、本文の後ろの送り主の行は、送るときに付く（scripts/lib/messages.ts）
 */
export function changeMail(
  event: EventInput,
  changes: ChangedItem[],
  eventUrl: string,
  cancelling: boolean,
): { subject: string; body: string } {
  if (cancelling) {
    const lines = [
      'お申し込みいただいていた、次のイベントは中止になりました。',
      '',
      `■ ${event.title}`,
      `日時：${formatEventDate(event.startAt, event.endAt)}`,
      `会場：${event.venue}`,
      '',
      'ご迷惑をおかけして申し訳ありません。キャンセルの手続きは要りません。',
      'くわしくは、次のページをご覧ください。',
      eventUrl,
    ];
    return { subject: `【中止】${event.title}`.slice(0, LIMITS.mailSubject), body: lines.join('\n') };
  }
  const lines = [
    'お申し込みいただいているイベントの内容が変わりました。',
    `変わったところ：${changes.map(changedItemLabel).join('、')}`,
    '',
    '新しい内容は次のとおりです。',
    '',
    `■ ${event.title}`,
    `日時：${formatEventDate(event.startAt, event.endAt)}`,
    `会場：${event.venue}`,
    ...(event.address ? [`住所：${event.address}`, `地図：${mapUrl(event.address)}`] : []),
    ...(event.online
      ? event.onlineAccess
        ? ['接続先：', event.onlineAccess]
        : ['接続先：決まりしだい、イベントのページに表示します。']
      : []),
    `申込の締切：${formatDateTime(event.deadlineAt ?? event.startAt)}`,
    '',
    '都合が悪くなったときは、次のページからキャンセルしてください（開始日時まで受け付けます）。',
    eventUrl,
  ];
  return { subject: `【変更】${event.title}`.slice(0, LIMITS.mailSubject), body: lines.join('\n') };
}
