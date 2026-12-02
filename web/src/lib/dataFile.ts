// データの書き出し・取り込みのファイル（JSON）の形。Firestore を使わない部分だけをここに置く（単体テストのため）。
// 読み書きは dataTransfer.ts、別のサイトから来た人を新しい uid につなぐのは relink.ts。
import { Timestamp } from 'firebase/firestore';

export const DATA_FILE_FORMAT = 'fireside-data';
export const DATA_FILE_VERSION = 1;

/** ドキュメント 1 つ。path は Firestore のパス（例：events/abc/registrations/uid） */
export interface DataDocument {
  path: string;
  data: Record<string, unknown>;
}

export interface DataFile {
  format: typeof DATA_FILE_FORMAT;
  version: typeof DATA_FILE_VERSION;
  /** 書き出した日時（ISO 8601） */
  exportedAt: string;
  /** 書き出したときの特権管理者の uid とメールアドレス。取り込むときに、取り込む人の uid に置き換える */
  ownerUid: string;
  ownerEmail: string;
  documents: DataDocument[];
}

/**
 * 書き出し・取り込みの対象になるパス。group/import（取り込み中の印）と relinks（サイトごとの記録）は含めない。
 * 並びは、取り込むときに書く順（members を先に書く）
 */
const PATH_PATTERNS = [
  /^group\/profile$/,
  /^members\/[^/]+$/,
  /^directory\/[^/]+$/,
  /^applications\/[^/]+$/,
  /^events\/[^/]+$/,
  /^events\/[^/]+\/private\/online$/,
  /^events\/[^/]+\/registrations\/[^/]+$/,
  /^events\/[^/]+\/attendees\/[^/]+$/,
  /^events\/[^/]+\/waitlist\/[^/]+$/,
  /^topics\/[^/]+$/,
  /^topics\/[^/]+\/replies\/[^/]+$/,
  /^mails\/[^/]+$/,
  /^inquiries\/[^/]+$/,
];

export function isDataPath(path: string): boolean {
  return PATH_PATTERNS.some((p) => p.test(path));
}

/** 取り込むときに書く順に並べる（members を先に。同じ種類の中は元の順） */
export function sortForImport(docs: DataDocument[]): DataDocument[] {
  const rank = (path: string) => PATH_PATTERNS.findIndex((p) => p.test(path));
  return docs.map((d, i) => ({ d, i })).sort((a, b) => rank(a.d.path) - rank(b.d.path) || a.i - b.i).map((x) => x.d);
}

// ------------------------------------------------------------------
// 値の変換。Firestore の Timestamp は {"$timestamp": "2026-11-29T04:00:00.123456789Z"} にする（ナノ秒まで残す）
// ------------------------------------------------------------------

const TIMESTAMP_KEY = '$timestamp';

function pad(n: number, width: number): string {
  return String(n).padStart(width, '0');
}

export function timestampToText(t: Timestamp): string {
  const iso = new Date(t.seconds * 1000).toISOString(); // 2026-11-29T04:00:00.000Z
  return `${iso.slice(0, 19)}.${pad(t.nanoseconds, 9)}Z`;
}

const TIMESTAMP_TEXT = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?Z$/;

export function textToTimestamp(text: string): Timestamp {
  const m = TIMESTAMP_TEXT.exec(text);
  if (!m) throw new DataFileError(`日時の形が正しくありません（${text}）`);
  const millis = Date.parse(`${m[1]}Z`);
  if (Number.isNaN(millis)) throw new DataFileError(`日時の形が正しくありません（${text}）`);
  const nanos = Number((m[2] ?? '').padEnd(9, '0'));
  return new Timestamp(millis / 1000, nanos);
}

/** Firestore から読んだ値を、JSON にできる値にする */
export function encodeValue(v: unknown): unknown {
  if (v instanceof Timestamp) return { [TIMESTAMP_KEY]: timestampToText(v) };
  if (Array.isArray(v)) return v.map(encodeValue);
  if (v !== null && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encodeValue(x)]));
  }
  return v;
}

/** JSON の値を、Firestore に書く値に戻す */
export function decodeValue(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(decodeValue);
  if (v !== null && typeof v === 'object') {
    const entries = Object.entries(v);
    if (entries.length === 1 && entries[0][0] === TIMESTAMP_KEY && typeof entries[0][1] === 'string') {
      return textToTimestamp(entries[0][1]);
    }
    return Object.fromEntries(entries.map(([k, x]) => [k, decodeValue(x)]));
  }
  return v;
}

// ------------------------------------------------------------------
// ファイルの読み込みと確かめ
// ------------------------------------------------------------------

export class DataFileError extends Error {}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** 取り込む前に見せる、ファイルの中身のあらまし */
export interface DataSummary {
  groupName: string;
  exportedAt: Date;
  ownerEmail: string;
  members: number;
  applications: number;
  events: number;
  registrations: number;
  topics: number;
  replies: number;
  mails: number;
  inquiries: number;
}

export function summarize(file: DataFile): DataSummary {
  const count = (re: RegExp) => file.documents.filter((d) => re.test(d.path)).length;
  const group = file.documents.find((d) => d.path === 'group/profile');
  return {
    groupName: typeof group?.data.name === 'string' ? group.data.name : '',
    exportedAt: new Date(file.exportedAt),
    ownerEmail: file.ownerEmail,
    members: count(/^members\//),
    applications: count(/^applications\//),
    events: count(/^events\/[^/]+$/),
    registrations: count(/\/registrations\//),
    topics: count(/^topics\/[^/]+$/),
    replies: count(/\/replies\//),
    mails: count(/^mails\//),
    inquiries: count(/^inquiries\//),
  };
}

/**
 * ファイルの文字列を読み、取り込める形かを確かめる。取り込めないときは DataFileError（画面に出す文）を投げる。
 * 中身の細かい確かめはしない（取り込みは、書き出したファイルをそのまま戻すためのもの）
 */
export function parseDataFile(text: string): DataFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new DataFileError('ファイルを読めませんでした。fireside で書き出したファイル（.json）を選んでください。');
  }
  if (!isRecord(raw) || raw.format !== DATA_FILE_FORMAT) {
    throw new DataFileError('fireside で書き出したファイルではありません。');
  }
  if (raw.version !== DATA_FILE_VERSION) {
    throw new DataFileError('このファイルは、いまの fireside では取り込めない版です。サイトを最新の版に更新してから、もう一度お試しください。');
  }
  const { exportedAt, ownerUid, ownerEmail, documents } = raw;
  if (typeof exportedAt !== 'string' || typeof ownerUid !== 'string' || typeof ownerEmail !== 'string' || !Array.isArray(documents)) {
    throw new DataFileError('ファイルの中身が正しくありません。');
  }
  const seen = new Set<string>();
  for (const d of documents) {
    if (!isRecord(d) || typeof d.path !== 'string' || !isRecord(d.data) || !isDataPath(d.path)) {
      throw new DataFileError('ファイルの中に、取り込めないデータがあります。');
    }
    if (seen.has(d.path)) throw new DataFileError('ファイルの中に、同じデータが 2 つあります。');
    seen.add(d.path);
  }
  const file = raw as unknown as DataFile;
  const group = file.documents.find((d) => d.path === 'group/profile');
  if (!group) throw new DataFileError('ファイルに、グループの情報がありません。');
  const owners = file.documents.filter((d) => /^members\//.test(d.path) && d.data.role === 'owner');
  if (owners.length !== 1 || owners[0].path !== `members/${ownerUid}` || group.data.ownerUid !== ownerUid) {
    throw new DataFileError('ファイルの中の、特権管理者の情報が正しくありません。');
  }
  return file;
}

// ------------------------------------------------------------------
// uid の置き換え
// ------------------------------------------------------------------

/** 値の中の、from と同じ文字列をすべて to にする（uid は長いランダムな文字列なので、ほかの文字と重ならない） */
function replaceString(v: unknown, from: string, to: string): unknown {
  if (v === from) return to;
  if (Array.isArray(v)) return v.map((x) => replaceString(x, from, to));
  if (isRecord(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, replaceString(x, from, to)]));
  return v;
}

/**
 * 書き出したときの特権管理者の uid を、取り込む人の uid に置き換える
 * （別のサイトから取り込むと、同じ Google アカウントでも uid が変わるため）。
 * パスの中の uid（members/{uid}、registrations/{uid} など）と、値の中の uid（ownerUid、uid、宛先など）の両方を置き換える。
 * ほかのメンバーの uid はそのままにし、本人が初めてログインしたときに新しい uid に移す（relink.ts）
 */
export function remapOwner(file: DataFile, newUid: string): DataDocument[] {
  const from = file.ownerUid;
  if (from === newUid) return file.documents;
  return file.documents.map((d) => ({
    path: d.path
      .split('/')
      .map((seg) => (seg === from ? newUid : seg))
      .join('/'),
    data: replaceString(d.data, from, newUid) as Record<string, unknown>,
  }));
}

/** 書き出すファイルの名前（例：fireside-2026-11-29.json） */
export function dataFileName(now: Date): string {
  const d = `${now.getFullYear()}-${pad(now.getMonth() + 1, 2)}-${pad(now.getDate(), 2)}`;
  return `fireside-${d}.json`;
}
