// イベントの入力フォームの値（文字列）と、保存する値（EventInput）の変換・検証。
// 画面から切り離して、単体テスト（tests/unit/eventForm.test.ts）で確かめる。
// 日時は <input type="datetime-local"> の形（YYYY-MM-DDTHH:mm、ブラウザの時刻）で扱う。
import { ONLINE_VENUE, type EventDoc, type EventInput } from './events';
import { LIMITS } from './limits';

export interface EventFormValues {
  title: string;
  body: string;
  startAt: string;
  endAt: string;
  /** 空なら開始日時を締切にする */
  deadlineAt: string;
  venue: string;
  address: string;
  /** オンラインのときは、会場と住所を使わず、接続先を入れる */
  online: boolean;
  /** 空なら未定 */
  onlineAccess: string;
  /** 空なら定員なし */
  capacity: string;
  published: boolean;
  /** 中止にする（編集のときだけ選べる） */
  cancelled: boolean;
  /** 申込者に印を付ける欄の名前。空なら「集金」 */
  checkLabel: string;
}

export const emptyEventForm: EventFormValues = {
  title: '',
  body: '',
  startAt: '',
  endAt: '',
  deadlineAt: '',
  venue: '',
  address: '',
  online: false,
  onlineAccess: '',
  capacity: '',
  published: false,
  cancelled: false,
  checkLabel: '',
};

const pad = (n: number) => String(n).padStart(2, '0');

/** Date を datetime-local の値にする */
export function toLocalInput(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** datetime-local の値を Date にする。形が違えば null */
export function fromLocalInput(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const date = new Date(y, mo - 1, d, h, mi);
  // 2 月 30 日などは、別の日に繰り上がるので受け付けない
  if (date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
  return date;
}

/**
 * 保存されたイベントを、編集フォームの値にする。締切が開始日時と同じなら、締切は空にする。
 * 接続先はイベントとは別のドキュメントにあるので、読んだものを渡す。
 * オンラインのイベントの会場（「オンライン」）は、会場に戻したときに残らないよう空にする
 */
export function eventToForm(event: EventDoc, onlineAccess = ''): EventFormValues {
  const start = event.startAt.toDate();
  const deadline = event.deadlineAt.toDate();
  return {
    title: event.title,
    body: event.body,
    startAt: toLocalInput(start),
    endAt: toLocalInput(event.endAt.toDate()),
    deadlineAt: deadline.getTime() === start.getTime() ? '' : toLocalInput(deadline),
    venue: event.online ? '' : event.venue,
    address: event.online ? '' : event.address,
    online: event.online,
    onlineAccess,
    capacity: event.capacity === null ? '' : String(event.capacity),
    published: event.published,
    cancelled: event.cancelled,
    checkLabel: event.checkLabel ?? '',
  };
}

export type EventFormResult = { ok: true; input: EventInput } | { ok: false; errors: string[] };

/**
 * フォームの値を確かめて、保存する値にする。ルール（firebase/firestore.rules）と同じ条件を、先に画面で伝えるため。
 * registrationCount は編集のときの今の申込数（定員をそれより少なくできない）
 */
export function formToInput(values: EventFormValues, registrationCount = 0): EventFormResult {
  const errors: string[] = [];
  const title = values.title.trim();
  const body = values.body.trim();
  const online = values.online;
  // オンラインのときは、会場は「オンライン」に決まり、住所は使わない
  const venue = online ? ONLINE_VENUE : values.venue.trim();
  const address = online ? '' : values.address.trim();
  const onlineAccess = online ? values.onlineAccess.trim() : '';
  const checkLabel = values.checkLabel.trim();

  if (!title) errors.push('タイトルを入力してください。');
  if (!venue) errors.push('会場を入力してください。');
  if (title.length > LIMITS.eventTitle) errors.push(`タイトルは ${LIMITS.eventTitle} 文字以内にしてください。`);
  if (body.length > LIMITS.eventBody) errors.push(`本文は ${LIMITS.eventBody} 文字以内にしてください。`);
  if (venue.length > LIMITS.eventVenue) errors.push(`会場は ${LIMITS.eventVenue} 文字以内にしてください。`);
  if (address.length > LIMITS.eventAddress) errors.push(`住所は ${LIMITS.eventAddress} 文字以内にしてください。`);
  if (onlineAccess.length > LIMITS.eventOnlineAccess) {
    errors.push(`接続先は ${LIMITS.eventOnlineAccess} 文字以内にしてください。`);
  }
  if (checkLabel.length > LIMITS.eventCheckLabel) {
    errors.push(`印を付ける欄の名前は ${LIMITS.eventCheckLabel} 文字以内にしてください。`);
  }

  const startAt = fromLocalInput(values.startAt);
  const endAt = fromLocalInput(values.endAt);
  const deadlineAt = values.deadlineAt ? fromLocalInput(values.deadlineAt) : null;
  if (!startAt) errors.push('開始日時を入力してください。');
  if (!endAt) errors.push('終了日時を入力してください。');
  if (values.deadlineAt && !deadlineAt) errors.push('締切の日時が正しくありません。');
  if (startAt && endAt && endAt <= startAt) errors.push('終了日時は、開始日時より後にしてください。');
  if (startAt && deadlineAt && deadlineAt > startAt) errors.push('締切は、開始日時より前にしてください。');

  let capacity: number | null = null;
  const capacityText = values.capacity.trim();
  if (capacityText) {
    capacity = /^\d+$/.test(capacityText) ? Number(capacityText) : NaN;
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > LIMITS.eventCapacity) {
      errors.push(`定員は 1〜${LIMITS.eventCapacity} の整数にしてください。定員なしにするときは空にします。`);
    } else if (capacity < registrationCount) {
      errors.push(`すでに ${registrationCount} 人が申し込んでいるため、定員を ${registrationCount} 人より少なくできません。`);
    }
  }

  if (errors.length > 0 || !startAt || !endAt) return { ok: false, errors };
  return {
    ok: true,
    input: {
      title,
      body,
      startAt,
      endAt,
      deadlineAt,
      venue,
      address,
      online,
      onlineAccess,
      capacity,
      published: values.published,
      cancelled: values.cancelled,
      checkLabel,
    },
  };
}

/** 開始日時を選んだときに入れる時刻 */
export const DEFAULT_START_TIME = '12:00';
/** 終了日時が空のとき、開始日時の何時間後を入れるか */
export const DEFAULT_DURATION_HOURS = 2;

/**
 * 開始日時を変えたときのフォームの値。
 * 空の状態から日付を選んだときは、時刻を 12:00 にする（ブラウザが今の時刻などを入れるため）。
 * 終了日時がまだ空なら、開始日時の 2 時間後を入れる。終了日時を入れてあれば変えない
 */
export function withStartAt(values: EventFormValues, next: string): EventFormValues {
  const startAt = !values.startAt && next ? next.replace(/T.*$/, `T${DEFAULT_START_TIME}`) : next;
  const start = fromLocalInput(startAt);
  const endAt =
    !values.endAt && start
      ? toLocalInput(new Date(start.getTime() + DEFAULT_DURATION_HOURS * 60 * 60 * 1000))
      : values.endAt;
  return { ...values, startAt, endAt };
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * 複製した新しいイベントのフォームの値。内容は元のイベントのまま、下書きにする（中止にしたイベントを複製しても、中止にはしない）。
 * 日時は、曜日・時刻・長さ・締切までの間隔を保ったまま、開始日時が now より後になるまで 1 週間ずつ進める
 * （定例会を、次の回として作りやすくするため）。元が先の日付なら、そのまま 1 週間後にする。
 * 進めた締切がもう過ぎているときは、締切を空にする（開始日時が締切になる）
 */
export function copyForm(values: EventFormValues, now: Date): EventFormValues {
  const start = fromLocalInput(values.startAt);
  if (!start) return { ...values, published: false, cancelled: false };
  let weeks = 1;
  while (start.getTime() + weeks * WEEK_MS <= now.getTime()) weeks++;
  // 夏時間のある地域でも時刻がずれないよう、日付だけを進める
  const shift = (value: string) => {
    const d = fromLocalInput(value);
    if (!d) return value;
    return toLocalInput(new Date(d.getFullYear(), d.getMonth(), d.getDate() + weeks * 7, d.getHours(), d.getMinutes()));
  };
  const deadlineAt = values.deadlineAt ? shift(values.deadlineAt) : '';
  const deadline = fromLocalInput(deadlineAt);
  return {
    ...values,
    startAt: shift(values.startAt),
    endAt: shift(values.endAt),
    deadlineAt: deadline && deadline.getTime() > now.getTime() ? deadlineAt : '',
    published: false,
    cancelled: false,
  };
}
