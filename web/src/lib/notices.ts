// 新着の知らせ（メニューのバッジと、一覧の「新着」の印）。
// - 掲示板（メンバー全員）：最後に掲示板の一覧を見たあとに書き込みがあった話題。開いて読んだ話題と、自分の書き込みは数えない
// - 参加申し込み（管理者）：承認・削除を待っている申し込みの数
// - イベントへの申込（管理者）：最後にイベント管理の一覧を見たあとの申込。自分の申込は数えない
// どこまで見たかは、このブラウザ（localStorage）に人ごとに覚える。別の端末やブラウザでは、それぞれで数える。
// 覚えていないとき（初めて開いたときなど）は、その時から数え始める（昔の分をまとめて新着にしない）
import {
  collection,
  collectionGroup,
  getCountFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  Timestamp,
  where,
  type Firestore,
} from 'firebase/firestore';
import type { TopicDoc } from './board';

/** 新着として読む数の上限。これ以上は「20+」のように出す */
export const NOTICE_LIMIT = 20;

/** 新着を読み直す間隔（画面を開いているあいだ） */
export const NOTICE_REFETCH_MS = 5 * 60 * 1000;

export type SeenKind = 'board' | 'registrations';

// ---------------------------------------------------------------- どこまで見たか

const listeners = new Set<() => void>();
/** localStorage を使えないとき（プライベートブラウズなど）の控え */
const memory = new Map<string, string>();

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return memory.get(key) ?? null;
  }
}

function write(key: string, value: string) {
  memory.set(key, value);
  try {
    localStorage.setItem(key, value);
  } catch {
    // 覚えられなくても、この画面を開いているあいだは memory で数える
  }
  for (const l of listeners) l();
}

/** 覚えた値が変わったら知らせる（useSyncExternalStore 用） */
export function subscribeSeen(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function seenKey(uid: string, kind: SeenKind) {
  return `fireside:seen:${uid}:${kind}`;
}

function readKey(uid: string) {
  return `fireside:read:${uid}:topics`;
}

/**
 * 最後に見た日時（ミリ秒）。覚えていなければ、今を覚えて返す。
 * 画面を描くあいだにも呼ぶので、覚えるときに知らせはしない（同じ値を返し続けるだけ）
 */
export function getSeen(uid: string, kind: SeenKind, now = Date.now()): number {
  const key = seenKey(uid, kind);
  const value = Number(read(key));
  if (Number.isFinite(value) && value > 0) return value;
  memory.set(key, String(now));
  try {
    localStorage.setItem(key, String(now));
  } catch {
    // memory で数える
  }
  return now;
}

/** 見た日時を進める（戻しはしない） */
export function markSeen(uid: string, kind: SeenKind, millis: number) {
  if (millis > getSeen(uid, kind)) write(seenKey(uid, kind), String(millis));
}

/** 開いて読んだ話題を覚えた文字列そのもの（useSyncExternalStore で、変わったかを比べるため） */
export function getReadTopicsRaw(uid: string): string {
  return read(readKey(uid)) ?? '{}';
}

/** 開いて読んだ話題と、そのとき最後の書き込みの日時（ミリ秒） */
export function getReadTopics(uid: string): Record<string, number> {
  return parseReadTopics(getReadTopicsRaw(uid));
}

export function parseReadTopics(raw: string): Record<string, number> {
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === 'object' ? (value as Record<string, number>) : {};
  } catch {
    return {};
  }
}

/** 話題を開いて、millis までの書き込みを読んだ */
export function markTopicRead(uid: string, topicId: string, millis: number) {
  const topics = getReadTopics(uid);
  if ((topics[topicId] ?? 0) >= millis) return;
  // 掲示板の一覧を見た日時より前のものは、もう要らないので捨てる
  const seen = getSeen(uid, 'board');
  const kept = Object.fromEntries(Object.entries(topics).filter(([, t]) => t > seen));
  write(readKey(uid), JSON.stringify({ ...kept, [topicId]: millis }));
}

/** 話題に、まだ読んでいない書き込みがあるか */
export function isUnreadTopic(topic: Pick<TopicDoc, 'id' | 'lastPostedAt'>, since: number, readTopics: Record<string, number>) {
  const last = topic.lastPostedAt?.toMillis() ?? 0;
  return last > since && last > (readTopics[topic.id] ?? 0);
}

// ---------------------------------------------------------------- Firestore から読む

/** 承認・削除を待っている参加申し込みの数（管理者だけ） */
export async function countApplications(db: Firestore): Promise<number> {
  return (await getCountFromServer(collection(db, 'applications'))).data().count;
}

export interface NewRegistration {
  eventId: string;
  uid: string;
  createdAt: number;
}

/** since より後のイベントへの申込（管理者だけ。collectionGroup で読む）。古い順に NOTICE_LIMIT 件まで */
export async function listNewRegistrations(db: Firestore, since: number): Promise<NewRegistration[]> {
  const snap = await getDocs(
    query(
      collectionGroup(db, 'registrations'),
      where('createdAt', '>', Timestamp.fromMillis(since)),
      orderBy('createdAt'),
      limit(NOTICE_LIMIT),
    ),
  );
  return snap.docs.map((d) => ({
    eventId: d.ref.parent.parent!.id,
    uid: d.id,
    createdAt: (d.get('createdAt') as Timestamp).toMillis(),
  }));
}

/** since より後に書き込みがあった話題。新しい順に NOTICE_LIMIT 件まで */
export async function listUpdatedTopics(db: Firestore, since: number): Promise<TopicDoc[]> {
  const snap = await getDocs(
    query(
      collection(db, 'topics'),
      where('lastPostedAt', '>', Timestamp.fromMillis(since)),
      orderBy('lastPostedAt', 'desc'),
      limit(NOTICE_LIMIT),
    ),
  );
  return snap.docs.map((d) => ({ ...(d.data() as Omit<TopicDoc, 'id'>), id: d.id }));
}

/** バッジに出す数。上限まで読んだときは「20+」 */
export function badgeText(count: number): string {
  return count >= NOTICE_LIMIT ? `${NOTICE_LIMIT}+` : String(count);
}
