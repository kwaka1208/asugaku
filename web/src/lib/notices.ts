// 新着の知らせ（メニューのバッジと、一覧の「新着」の印）。
// - 掲示板（メンバー全員）：最後に掲示板の一覧を見たあとに書き込みがあった話題。開いて読んだ話題と、自分の書き込みは数えない
// - 参加申し込み（管理者）：承認・削除を待っている申し込みの数
// - イベントへの申込（管理者）：最後にイベント管理の一覧を見たあとの申込。自分の申込は数えない
// どこまで見たかは Firestore の notices/{uid} に覚える（本人だけが読み書きする）。端末をまたいで同じ数を出す。
// まだないとき（初めて開いたとき）は、その時から数え始める（昔の分をまとめて新着にしない）
import {
  collection,
  collectionGroup,
  deleteField,
  doc,
  getCountFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type DocumentData,
  type Firestore,
} from 'firebase/firestore';
import type { TopicDoc } from './board';

/** 新着として読む数の上限。これ以上は「20+」のように出す */
export const NOTICE_LIMIT = 20;

/** 新着を読み直す間隔（画面を開いているあいだ） */
export const NOTICE_REFETCH_MS = 5 * 60 * 1000;

/** 覚えておく、開いて読んだ話題の数の上限（ルールと合わせる） */
export const READ_TOPICS_LIMIT = 200;

export type SeenKind = 'board' | 'registrations';

/** どこまで見たか（日時はミリ秒） */
export interface NoticeState {
  board: number;
  registrations: number;
  /** 開いて読んだ話題と、そのとき最後の書き込みの日時 */
  readTopics: Record<string, number>;
}

const FIELD: Record<SeenKind, 'boardSeenAt' | 'registrationsSeenAt'> = {
  board: 'boardSeenAt',
  registrations: 'registrationsSeenAt',
};

function noticeRef(db: Firestore, uid: string) {
  return doc(db, 'notices', uid);
}

const millis = (v: unknown, fallback: number) => (v instanceof Timestamp ? v.toMillis() : fallback);

/** notices/{uid} の中身を読む。足りない項目は now から数える */
export function parseNoticeState(data: DocumentData, now = Date.now()): NoticeState {
  const readTopics: Record<string, number> = {};
  for (const [id, t] of Object.entries((data.readTopics ?? {}) as Record<string, unknown>)) {
    if (t instanceof Timestamp) readTopics[id] = t.toMillis();
  }
  return { board: millis(data.boardSeenAt, now), registrations: millis(data.registrationsSeenAt, now), readTopics };
}

// ---------------------------------------------------------------- どこまで見たか（画面ぜんたいで 1 つの購読を分け合う）

interface Store {
  state: NoticeState | null;
  listeners: Set<() => void>;
  stop: () => void;
}
const stores = new Map<string, Store>();

/**
 * notices/{uid} を購読する（useSyncExternalStore 用）。同じ uid は 1 つの購読を分け合い、だれも使わなくなったら止める。
 * まだなければ、今から数え始めるドキュメントを作る
 */
export function subscribeNoticeState(db: Firestore, uid: string, listener: () => void): () => void {
  let store = stores.get(uid);
  if (!store) {
    const created: Store = { state: null, listeners: new Set(), stop: () => {} };
    let creating = false;
    created.stop = onSnapshot(
      noticeRef(db, uid),
      (snap) => {
        if (!snap.exists()) {
          // キャッシュだけの「ない」は信じない（本当はあるのに、作り直して数え直さないように）
          if (!snap.metadata.fromCache && !creating) {
            creating = true;
            setDoc(noticeRef(db, uid), {
              boardSeenAt: serverTimestamp(),
              registrationsSeenAt: serverTimestamp(),
              readTopics: {},
            }).catch(() => {
              creating = false;
            });
          }
          return;
        }
        created.state = parseNoticeState(snap.data({ serverTimestamps: 'estimate' }));
        for (const l of created.listeners) l();
      },
      // 読めないとき（ログアウトした直後など）は、新着を出さないだけにする
      () => {},
    );
    store = created;
    stores.set(uid, store);
  }
  store.listeners.add(listener);
  const s = store;
  return () => {
    s.listeners.delete(listener);
    if (s.listeners.size === 0) {
      s.stop();
      stores.delete(uid);
    }
  };
}

/** 今わかっている、どこまで見たか。まだ読めていなければ null */
export function getNoticeState(uid: string): NoticeState | null {
  return stores.get(uid)?.state ?? null;
}

/** 見た日時を進める（戻しはしない） */
export async function markSeen(db: Firestore, uid: string, kind: SeenKind, at: number): Promise<void> {
  const state = getNoticeState(uid);
  if (!state || at <= state[kind]) return;
  await updateDoc(noticeRef(db, uid), { [FIELD[kind]]: Timestamp.fromMillis(at) });
}

/**
 * 話題を開いて、at までの書き込みを読んだ。
 * 掲示板の一覧を見た日時より前のものは、もう要らないので、同じ書き込みで捨てる
 */
export async function markTopicRead(db: Firestore, uid: string, topicId: string, at: number): Promise<void> {
  const state = getNoticeState(uid);
  if (!state || at <= state.board || (state.readTopics[topicId] ?? 0) >= at) return;
  const stale = Object.entries(state.readTopics).filter(([id, t]) => id !== topicId && t <= state.board);
  // 上限に近いときは、古いものから捨てる
  const kept = Object.entries(state.readTopics)
    .filter(([id, t]) => id !== topicId && t > state.board)
    .sort((a, b) => b[1] - a[1]);
  const overflow = kept.slice(READ_TOPICS_LIMIT - 1);
  const removed = [...stale, ...overflow].map(([id]) => [`readTopics.${id}`, deleteField()]);
  await updateDoc(noticeRef(db, uid), {
    [`readTopics.${topicId}`]: Timestamp.fromMillis(at),
    ...Object.fromEntries(removed),
  });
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
