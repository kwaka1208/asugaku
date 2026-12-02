// イベントをカレンダーに追加するためのデータと、住所から地図を開く URL。
// どれも画面の中で作り、外のサービスの API は呼ばない（URL を組み立てるだけ）。
// オンラインの接続先は、申し込んだ人だけが読めるものなので、カレンダーには載せない（イベントのページの URL だけを載せる）

/** カレンダーに載せるイベントの内容 */
export interface CalendarEvent {
  id: string;
  title: string;
  startAt: Date;
  endAt: Date;
  venue: string;
  address: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** UTC の日時を、iCalendar と Google カレンダーの形（例：20261205T010000Z）にする */
export function utcStamp(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

/** 場所の表示。会場と住所があれば、両方をつなぐ */
export function locationText(event: Pick<CalendarEvent, 'venue' | 'address'>): string {
  return event.address ? `${event.venue} ${event.address}` : event.venue;
}

/** iCalendar の値の中で意味を持つ文字（\ ; , 改行）を逃がす */
function escapeIcs(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** 1 行が 75 バイトを超えたら折り返す（iCalendar の決まり。続きの行は空白で始める） */
function fold(line: string): string {
  const encoder = new TextEncoder();
  const out: string[] = [];
  let current = '';
  let bytes = 0;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    // 続きの行は先頭の空白で 1 バイト使う
    const limit = out.length === 0 ? 75 : 74;
    if (bytes + size > limit) {
      out.push(current);
      current = '';
      bytes = 0;
    }
    current += ch;
    bytes += size;
  }
  out.push(current);
  return out.join('\r\n ');
}

/**
 * イベントの .ics ファイルの中身。uidDomain はイベントを見分ける UID の後ろに付ける名前（サイトのホスト名）。
 * 取り込み直したときに同じイベントとして扱われるよう、UID はイベントの ID から作る
 */
export function icsText(event: CalendarEvent, eventUrl: string, uidDomain: string, now: Date): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//fireside//event//JA',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${event.id}@${uidDomain}`,
    `DTSTAMP:${utcStamp(now)}`,
    `DTSTART:${utcStamp(event.startAt)}`,
    `DTEND:${utcStamp(event.endAt)}`,
    `SUMMARY:${escapeIcs(event.title)}`,
    `LOCATION:${escapeIcs(locationText(event))}`,
    `DESCRIPTION:${escapeIcs(`詳しくは、イベントのページをご覧ください。\n${eventUrl}`)}`,
    `URL:${eventUrl}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}

/** .ics ファイルの名前。イベントの ID を使う（タイトルは記号を含むことがあるため） */
export function icsFileName(event: Pick<CalendarEvent, 'id'>): string {
  return `event-${event.id}.ics`;
}

/** Google カレンダーの「予定を作成」の画面を、内容を入れた状態で開く URL */
export function googleCalendarUrl(event: CalendarEvent, eventUrl: string): string {
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title,
    dates: `${utcStamp(event.startAt)}/${utcStamp(event.endAt)}`,
    details: `詳しくは、イベントのページをご覧ください。\n${eventUrl}`,
    location: locationText(event),
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/**
 * 住所から地図を開く URL。住所がなければ null。
 * 会場の名前だけでは別の場所が出ることがあり、名前を添えるとかえって見つからないこともあるので、住所だけで探す
 */
export function mapUrl(address: string): string | null {
  const query = address.trim();
  if (!query) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}
