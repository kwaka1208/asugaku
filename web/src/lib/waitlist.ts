// キャンセル待ち（events/{eventId}/waitlist/{uid}）。
// 定員に達したイベントに、メンバーが本人で登録する。空きが出ても自動では繰り上げず、管理者が古い順に見て繰り上げる
// （急に参加が決まっても来られない人がいるので、管理者が確かめてから決める）。
// キャンセル待ちの人がいるあいだは、空きが出てもほかの人は申し込めない（先に待っていた人を飛ばさないため）。
// 人数は events の waitlistCount に、登録・取り消し・繰り上げと同じ書き込みで ±1 する
import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
  type Firestore,
  type Timestamp,
} from 'firebase/firestore';
import { attendeeRef, type Registration } from './registrations';
import type { Member } from './membership';

export interface WaitlistEntry {
  uid: string;
  realName: string;
  nickname: string;
  email: string;
  createdAt: Timestamp | null;
  comment?: string;
}

function eventRef(db: Firestore, eventId: string) {
  return doc(db, 'events', eventId);
}

function entryRef(db: Firestore, eventId: string, uid: string) {
  return doc(db, 'events', eventId, 'waitlist', uid);
}

/** 自分がキャンセル待ちに登録しているか */
export async function getMyWaitlistEntry(db: Firestore, eventId: string, uid: string): Promise<WaitlistEntry | null> {
  const snap = await getDoc(entryRef(db, eventId, uid));
  return snap.exists() ? (snap.data() as WaitlistEntry) : null;
}

/** キャンセル待ちに登録する（本人） */
export async function joinWaitlist(db: Firestore, eventId: string, member: Member, comment = ''): Promise<void> {
  const trimmed = comment.trim();
  const batch = writeBatch(db);
  batch.set(entryRef(db, eventId, member.uid), {
    uid: member.uid,
    realName: member.realName,
    nickname: member.nickname,
    email: member.email,
    createdAt: serverTimestamp(),
    ...(trimmed ? { comment: trimmed } : {}),
  });
  batch.update(eventRef(db, eventId), { waitlistCount: increment(1) });
  await batch.commit();
}

/** キャンセル待ちを取り消す（本人） */
export async function leaveWaitlist(db: Firestore, eventId: string, uid: string): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(entryRef(db, eventId, uid));
  batch.update(eventRef(db, eventId), { waitlistCount: increment(-1) });
  await batch.commit();
}

/** キャンセル待ちの人を、登録の古い順に返す（管理者） */
export async function listWaitlist(db: Firestore, eventId: string): Promise<WaitlistEntry[]> {
  const snap = await getDocs(query(collection(db, 'events', eventId, 'waitlist'), orderBy('createdAt', 'asc')));
  return snap.docs.map((d) => d.data() as WaitlistEntry);
}

/**
 * キャンセル待ちの人を申込に繰り上げる（管理者）。名前・メールアドレス・コメントはキャンセル待ちの内容を写す。
 * 定員を超えるときはルールで拒まれるので、先に定員を増やす。受付のメールは、ほかの申込と同じく毎時の Actions が送る
 * （繰り上がったことがわかる文面になる）
 */
export async function promoteFromWaitlist(db: Firestore, eventId: string, entry: WaitlistEntry): Promise<void> {
  const reg = doc(db, 'events', eventId, 'registrations', entry.uid);
  const batch = writeBatch(db);
  batch.set(reg, {
    uid: entry.uid,
    realName: entry.realName,
    nickname: entry.nickname,
    email: entry.email,
    createdAt: serverTimestamp(),
    fromWaitlist: true,
    ...(entry.comment ? { comment: entry.comment } : {}),
  });
  batch.delete(entryRef(db, eventId, entry.uid));
  batch.update(eventRef(db, eventId), {
    registrationCount: increment(1),
    waitlistCount: increment(-1),
    waitlistUid: entry.uid,
  });
  await batch.commit();
  // 参加者の一覧に写す。申込日時は申込と同じにするので、書いたあとの申込を読んでから足す
  // （失敗しても、毎時の Actions か次に画面を開いたときにそろう）
  try {
    const r = (await getDoc(reg)).data() as Registration | undefined;
    if (r) {
      await setDoc(attendeeRef(db, eventId, entry.uid), {
        uid: r.uid,
        nickname: r.nickname,
        createdAt: r.createdAt,
        ...(r.comment ? { comment: r.comment } : {}),
      });
    }
  } catch {
    // そろえるのは後でもよい
  }
}

/** キャンセル待ちから外す（管理者）。開催が終わったときや、本人から取り消しを頼まれたときに使う */
export async function removeFromWaitlist(db: Firestore, eventId: string, uid: string): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(entryRef(db, eventId, uid));
  batch.update(eventRef(db, eventId), { waitlistCount: increment(-1), waitlistUid: uid });
  await batch.commit();
}

/** 定員の空き。定員なしは null */
export function openSeats(event: { capacity: number | null; registrationCount: number }): number | null {
  return event.capacity === null ? null : Math.max(0, event.capacity - event.registrationCount);
}
