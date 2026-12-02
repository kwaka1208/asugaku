// イベントごとの名簿（管理者）。当日の受付に使う CSV と、印刷用の表の行を、申込から作る
import { attendanceLabel, toCsv } from './attendance';
import { DEFAULT_CHECK_LABEL } from './events';
import type { Registration } from './registrations';

const pad = (n: number) => String(n).padStart(2, '0');

/** 申込日時（日本時間）。例：2026-12-02 18:30 */
function jst(date: Date): string {
  const d = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/**
 * 名簿の CSV。申込の順に、番号・名前・ニックネーム・メールアドレス・申込日時・コメント・出欠・印の欄。
 * 印の欄の見出しは、イベントで決めた名前（checkLabelOf）
 */
export function rosterCsv(registrations: Registration[], checkLabel = DEFAULT_CHECK_LABEL): string {
  return toCsv([
    ['番号', '名前（本名）', 'ニックネーム', 'メールアドレス', '申込日時（日本時間）', 'コメント', '出欠', checkLabel],
    ...registrations.map((r, i) => [
      i + 1,
      r.realName,
      r.nickname,
      r.email,
      r.createdAt ? jst(r.createdAt.toDate()) : '',
      r.comment ?? '',
      attendanceLabel(r.attended ?? null),
      r.paid ? '済み' : '',
    ]),
  ]);
}

/** 名簿の CSV のファイルの名前（例：roster-<イベントの ID>.csv） */
export function rosterFileName(eventId: string): string {
  return `roster-${eventId}.csv`;
}
