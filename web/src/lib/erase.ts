// 退会した人・削除した人の記録を消す（管理者）。本人から削除を求められたときや、保存する期間を過ぎたときに使う。
// イベントへの申込は、申込数や出欠の集計がずれないよう、ドキュメントは残して名前・メールアドレス・コメントだけを消す（匿名にする）。
// 問い合わせとキャンセル待ちは消す。掲示板の書き込みは、選んだときだけ消す（話題を消すと、ついている返信も消える）。
// 今のメンバーの記録は消せない（ルールで拒否する）。先にメンバーから削除してもらう
import {
  collection,
  collectionGroup,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { deleteTopic } from './board';
import { removeFromWaitlist } from './waitlist';

/** 匿名にした申込の名前。ルール（firebase/firestore.rules）と合わせる */
export const ERASED_NAME = '退会した人';

/** 記録が残っている、もうメンバーでない人 */
export interface FormerPerson {
  uid: string;
  realName: string;
  nickname: string;
  email: string;
  /** 残っている申込の数 */
  registrations: number;
  /** 残っている問い合わせの数 */
  inquiries: number;
}

/** 申込が匿名にしてあるか */
export function isErased(r: { email: string }): boolean {
  return r.email === '';
}

/**
 * 申込と問い合わせから、もうメンバーでない人を集める。匿名にした申込は数えない。
 * 名前とメールアドレスは、いちばん新しい記録のものを使う
 */
export function formerPeople(
  registrations: { uid: string; realName: string; nickname: string; email: string }[],
  inquiries: { uid: string; realName: string; nickname: string; email: string }[],
  memberUids: Set<string>,
): FormerPerson[] {
  const people = new Map<string, FormerPerson>();
  const touch = (r: { uid: string; realName: string; nickname: string; email: string }) => {
    let p = people.get(r.uid);
    if (!p) {
      p = { uid: r.uid, realName: r.realName, nickname: r.nickname, email: r.email, registrations: 0, inquiries: 0 };
      people.set(r.uid, p);
    }
    return p;
  };
  for (const r of registrations) {
    if (memberUids.has(r.uid) || isErased(r)) continue;
    touch(r).registrations++;
  }
  for (const q of inquiries) {
    if (memberUids.has(q.uid)) continue;
    touch(q).inquiries++;
  }
  return [...people.values()].sort((a, b) => a.realName.localeCompare(b.realName, 'ja'));
}

/** その人の掲示板の書き込み */
export interface PersonPosts {
  topics: { id: string; title: string }[];
  replies: { topicId: string; id: string }[];
}

/** その人の掲示板の書き込みを探す（管理者） */
export async function listPostsOf(db: Firestore, uid: string): Promise<PersonPosts> {
  const topics = await getDocs(query(collection(db, 'topics'), where('uid', '==', uid)));
  const replies = await getDocs(query(collectionGroup(db, 'replies'), where('uid', '==', uid)));
  return {
    topics: topics.docs.map((d) => ({ id: d.id, title: d.get('title') as string })),
    replies: replies.docs.map((d) => ({ topicId: d.ref.parent.parent!.id, id: d.id })),
  };
}

/**
 * その人の記録を消す。申込は匿名にし、参加者の一覧のニックネームとコメントもそろえる。問い合わせは消す。
 * withPosts なら、掲示板の書き込みも消す。途中で失敗したときは、もう一度実行すれば残りを消す
 */
export async function erasePerson(db: Firestore, uid: string, withPosts: boolean): Promise<void> {
  const regs = await getDocs(query(collectionGroup(db, 'registrations'), where('uid', '==', uid)));
  for (const d of regs.docs) {
    if (d.get('email') === '') continue;
    const eventId = d.ref.parent.parent!.id;
    const batch = writeBatch(db);
    batch.update(d.ref, { realName: ERASED_NAME, nickname: ERASED_NAME, email: '', comment: deleteField() });
    // 参加者の一覧に載っていないこともあるので、あるときだけ直す
    const attendee = doc(db, 'events', eventId, 'attendees', uid);
    if ((await getDoc(attendee)).exists()) batch.update(attendee, { nickname: ERASED_NAME, comment: deleteField() });
    await batch.commit();
  }

  // キャンセル待ちは、名前とメールアドレスが残るので外す（イベントごとに見る）
  const events = await getDocs(collection(db, 'events'));
  for (const e of events.docs) {
    if ((await getDoc(doc(db, 'events', e.id, 'waitlist', uid))).exists()) await removeFromWaitlist(db, e.id, uid);
  }

  const inquiries = await getDocs(query(collection(db, 'inquiries'), where('uid', '==', uid)));
  for (const q of inquiries.docs) await deleteDoc(q.ref);

  if (withPosts) {
    const posts = await listPostsOf(db, uid);
    for (const r of posts.replies) await deleteDoc(doc(db, 'topics', r.topicId, 'replies', r.id));
    for (const t of posts.topics) await deleteTopic(db, t.id);
  }
}
