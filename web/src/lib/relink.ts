// 別のサイトから取り込んだデータを、本人の新しい uid に移す。
// サイト（Firebase のプロジェクト）が変わると、同じ Google アカウントでも uid が変わる。取り込んだ members などは元の uid のままなので、
// 本人が初めてログインしたときに、メールアドレスが同じ members を探し、新しい uid に移す。
//   1. members と directory を移し、relinks に元の uid を記録する（1 回の書き込み。ここでメンバーになる）
//   2. 申込（registrations）、掲示板の話題と返信の uid を移し、終わったら relinks に completedAt を書く
// 2 が途中で止まっても、次にログインしたときに続きから行う。権限の確認はルール（firebase/firestore.rules）が行う。
// 問い合わせとメールの記録は、管理者だけが見る当時の記録なので、元の uid のままにする
import {
  collection,
  collectionGroup,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
  type Timestamp,
} from 'firebase/firestore';
import type { SignedInUser } from './membership';

export interface Relink {
  uid: string;
  oldUid: string;
  email: string;
  createdAt: Timestamp | null;
  /** 申込や掲示板の書き込みも移し終えた日時。まだなら undefined */
  completedAt?: Timestamp;
}

/** 1 回の書き込みで移す申込の数（ルールの get の回数の上限に収まるように） */
const REGISTRATION_CHUNK = 5;
/** 1 回の書き込みで移す掲示板の書き込みの数 */
const POST_CHUNK = 10;

function relinkRef(db: Firestore, uid: string) {
  return doc(db, 'relinks', uid);
}

export async function getRelink(db: Firestore, uid: string): Promise<Relink | null> {
  const snap = await getDoc(relinkRef(db, uid));
  return snap.exists() ? (snap.data() as Relink) : null;
}

/** 取り込んだデータの中から、自分のメールアドレスの members（元の uid）を探す。なければ null */
export async function findImportedMember(db: Firestore, user: SignedInUser): Promise<string | null> {
  const snap = await getDocs(query(collection(db, 'members'), where('email', '==', user.email), limit(2)));
  const other = snap.docs.find((d) => d.id !== user.uid);
  return other?.id ?? null;
}

/**
 * members と directory を、元の uid から新しい uid に移す（1 回の書き込み）。
 * 移すのは uid だけで、ほかの項目（参加日時、承認の通知を送った日時など）はそのまま写す。
 * 自分の申し込み（applications）が残っていれば、同じ書き込みで消す
 */
export async function moveMember(db: Firestore, user: SignedInUser, oldUid: string): Promise<void> {
  const [member, entry, application] = await Promise.all([
    getDoc(doc(db, 'members', oldUid)),
    getDoc(doc(db, 'directory', oldUid)),
    getDoc(doc(db, 'applications', user.uid)),
  ]);
  if (!member.exists()) return;
  const batch = writeBatch(db);
  batch.set(relinkRef(db, user.uid), { uid: user.uid, oldUid, email: user.email, createdAt: serverTimestamp() });
  batch.set(doc(db, 'members', user.uid), { ...member.data(), uid: user.uid });
  batch.delete(member.ref);
  batch.set(
    doc(db, 'directory', user.uid),
    entry.exists() ? { ...entry.data(), uid: user.uid } : { uid: user.uid, nickname: member.get('nickname'), bio: '', url: '' },
  );
  if (entry.exists()) batch.delete(entry.ref);
  if (application.exists()) batch.delete(application.ref);
  await batch.commit();
}

/** 申込と、掲示板の話題・返信を、元の uid から新しい uid に移し、終わったら relinks に記録する */
export async function moveRecords(db: Firestore, uid: string, oldUid: string): Promise<void> {
  const regs = (await getDocs(query(collectionGroup(db, 'registrations'), where('uid', '==', oldUid)))).docs;
  for (let i = 0; i < regs.length; i += REGISTRATION_CHUNK) {
    const batch = writeBatch(db);
    for (const r of regs.slice(i, i + REGISTRATION_CHUNK)) {
      batch.set(doc(r.ref.parent, uid), { ...r.data(), uid });
      batch.delete(r.ref);
    }
    await batch.commit();
  }

  const posts = [
    ...(await getDocs(query(collection(db, 'topics'), where('uid', '==', oldUid)))).docs,
    ...(await getDocs(query(collectionGroup(db, 'replies'), where('uid', '==', oldUid)))).docs,
  ];
  for (let i = 0; i < posts.length; i += POST_CHUNK) {
    const batch = writeBatch(db);
    for (const p of posts.slice(i, i + POST_CHUNK)) batch.update(p.ref, { uid });
    await batch.commit();
  }

  await updateDoc(relinkRef(db, uid), { completedAt: serverTimestamp() });
}

/**
 * ログインしたときに呼ぶ。isMember は、自分の members があるか。
 * 何か移したら true を返す（呼んだ側は、メンバーの情報を読み直す）。
 * 途中で止まったあとに呼んでも、relinks を見て続きから移す
 */
export async function relinkIfNeeded(db: Firestore, user: SignedInUser, isMember: boolean): Promise<boolean> {
  const relink = await getRelink(db, user.uid);
  if (relink) {
    if (relink.completedAt) return false;
    await moveRecords(db, user.uid, relink.oldUid);
    return true;
  }
  if (isMember) return false;
  const oldUid = await findImportedMember(db, user);
  if (!oldUid) return false;
  await moveMember(db, user, oldUid);
  await moveRecords(db, user.uid, oldUid);
  return true;
}
