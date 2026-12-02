// イベントへの申込（events/{eventId}/registrations/{uid}）の読み書き。
// 申込とキャンセルは、申込のドキュメントと申込数（registrationCount）の ±1、参加者の一覧（attendees）を 1 回の書き込みで行う。
// 申込数は increment で変えるので、同時に申し込んでも片方が誤って失敗しない。定員はルールが確かめる。
import {
  collection,
  collectionGroup,
  deleteField,
  doc,
  getDoc,
  getDocs,
  increment,
  orderBy,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type Firestore,
  type Timestamp,
} from 'firebase/firestore';
import type { EventDoc } from './events';
import type { Member } from './membership';

export interface Registration {
  uid: string;
  realName: string;
  nickname: string;
  email: string;
  createdAt: Timestamp | null;
  /** 申し込むときに書いたコメント。書かなかったときはない */
  comment?: string;
  /** 出欠（管理者が付ける）。出席は true、欠席は false。まだ付けていなければない */
  attended?: boolean;
  /** イベントで決めた欄（既定は集金）の印を付けたら true（管理者が付ける）。まだなら、ない。古くは集金だけに使っていたので、この名前のまま */
  paid?: boolean;
  /** キャンセル待ちから繰り上げた申込は true */
  fromWaitlist?: boolean;
}

/** 自分の申込（マイページ用）。どのイベントへの申込かを eventId で持つ */
export interface MyRegistration extends Registration {
  eventId: string;
}

function eventRef(db: Firestore, eventId: string) {
  return doc(db, 'events', eventId);
}

function registrationRef(db: Firestore, eventId: string, uid: string) {
  return doc(db, 'events', eventId, 'registrations', uid);
}

export function attendeeRef(db: Firestore, eventId: string, uid: string) {
  return doc(db, 'events', eventId, 'attendees', uid);
}

/** 参加者の一覧に出す 1 人（メンバーに見せてよいものだけ） */
export interface Attendee {
  uid: string;
  nickname: string;
  /** 申し込むときに書いたコメント。書かなかったときはない */
  comment?: string;
  createdAt: Timestamp | null;
}

/**
 * 参加者の一覧を申込にそろえる。本人の分は本人が、全員の分は管理者がそろえられる。
 * - 申込があるのに一覧にない人（この機能より前の申込）を、ニックネーム・コメント・申込日時を写して足す
 * - 一覧にあるのにコメントが申込と違う人（コメントを写さずに足した分）のコメントを、申込にそろえる
 * 直した人数を返す
 */
export async function addMissingAttendees(
  db: Firestore,
  eventId: string,
  registrations: Pick<Registration, 'uid' | 'nickname' | 'createdAt' | 'comment'>[],
  attendees: Map<string, Pick<Attendee, 'comment'>>,
): Promise<number> {
  const writes: ((b: ReturnType<typeof writeBatch>) => void)[] = [];
  for (const r of registrations) {
    if (!r.createdAt) continue;
    const ref = attendeeRef(db, eventId, r.uid);
    const current = attendees.get(r.uid);
    if (!current) {
      const data = { uid: r.uid, nickname: r.nickname, createdAt: r.createdAt, ...(r.comment ? { comment: r.comment } : {}) };
      writes.push((b) => b.set(ref, data));
    } else if ((current.comment ?? '') !== (r.comment ?? '')) {
      writes.push((b) => b.update(ref, { comment: r.comment ? r.comment : deleteField() }));
    }
  }
  for (let i = 0; i < writes.length; i += 100) {
    const batch = writeBatch(db);
    for (const w of writes.slice(i, i + 100)) w(batch);
    await batch.commit();
  }
  return writes.length;
}

/** イベントの参加者を、申し込んだ順に返す（公開中のイベントはメンバー全員が読める） */
export async function listAttendees(db: Firestore, eventId: string): Promise<Attendee[]> {
  const snap = await getDocs(query(collection(db, 'events', eventId, 'attendees'), orderBy('createdAt', 'asc')));
  return snap.docs.map((d) => d.data() as Attendee);
}

/** 自分の申込を返す。申し込んでいなければ null */
export async function getMyRegistration(db: Firestore, eventId: string, uid: string): Promise<Registration | null> {
  const snap = await getDoc(registrationRef(db, eventId, uid));
  return snap.exists() ? (snap.data() as Registration) : null;
}

/**
 * 申し込む。名前とメールアドレスは members の内容を写す（ルールで一致を確かめる）。
 * コメントは前後の空白を取り、空なら書かない
 */
export async function register(db: Firestore, eventId: string, member: Member, comment = ''): Promise<void> {
  const batch = writeBatch(db);
  const trimmed = comment.trim();
  batch.set(registrationRef(db, eventId, member.uid), {
    uid: member.uid,
    realName: member.realName,
    nickname: member.nickname,
    email: member.email,
    createdAt: serverTimestamp(),
    ...(trimmed ? { comment: trimmed } : {}),
  });
  // 参加者の一覧に、ニックネームとコメントだけを写す（ルールで申込と同じかを確かめる）
  batch.set(attendeeRef(db, eventId, member.uid), {
    uid: member.uid,
    nickname: member.nickname,
    createdAt: serverTimestamp(),
    ...(trimmed ? { comment: trimmed } : {}),
  });
  batch.update(eventRef(db, eventId), { registrationCount: increment(1) });
  await batch.commit();
}

/** キャンセルする（開始日時まで） */
export async function cancelRegistration(db: Firestore, eventId: string, uid: string): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(registrationRef(db, eventId, uid));
  batch.delete(attendeeRef(db, eventId, uid));
  batch.update(eventRef(db, eventId), { registrationCount: increment(-1) });
  await batch.commit();
}

/** イベントの申込者を、申込日時の古い順に返す（管理者だけ） */
export async function listRegistrations(db: Firestore, eventId: string): Promise<Registration[]> {
  const snap = await getDocs(query(collection(db, 'events', eventId, 'registrations'), orderBy('createdAt', 'asc')));
  return snap.docs.map((d) => d.data() as Registration);
}

/** 自分の申込をすべて返す（collectionGroup で検索する。ルールが通るよう uid で絞り込む） */
export async function listMyRegistrations(db: Firestore, uid: string): Promise<MyRegistration[]> {
  const snap = await getDocs(query(collectionGroup(db, 'registrations'), where('uid', '==', uid)));
  return snap.docs.map((d) => ({ ...(d.data() as Registration), eventId: d.ref.parent.parent!.id }));
}

export type RegistrationStatus =
  /** 申し込める */
  | 'open'
  /** 申し込み済みで、まだキャンセルできる */
  | 'registered'
  /** 申し込み済みで、開始日時を過ぎた */
  | 'registered-started'
  | 'full'
  | 'closed'
  | 'ended'
  | 'draft'
  /** 中止になった（申し込んだ人にも、そうでない人にも） */
  | 'cancelled';

/** 画面に出す申込の状態。ルールと同じ条件で判断する（決めるのはルール） */
export function registrationStatus(event: EventDoc, registered: boolean, now: Date): RegistrationStatus {
  const t = now.getTime();
  if (event.cancelled) return 'cancelled';
  if (registered) return t < event.startAt.toMillis() ? 'registered' : 'registered-started';
  if (!event.published) return 'draft';
  if (t >= event.endAt.toMillis()) return 'ended';
  if (t >= event.deadlineAt.toMillis()) return 'closed';
  // キャンセル待ちの人がいるあいだは、空きが出ても満員のまま（管理者が待っている人から繰り上げる）
  if (event.capacity !== null && (event.registrationCount >= event.capacity || (event.waitlistCount ?? 0) > 0)) return 'full';
  return 'open';
}
