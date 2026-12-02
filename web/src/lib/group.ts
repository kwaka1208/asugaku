// グループ（group/profile）の読み書き。
// db を引数で受け取るのは、エミュレーターのテスト（tests/rules/）からも同じ関数を使うため。
import { deleteField, doc, getDoc, serverTimestamp, updateDoc, writeBatch, type Firestore, type Timestamp } from 'firebase/firestore';
import type { SignedInUser } from './membership';

export interface GroupProfile {
  name: string;
  description: string;
  /** トップページに出す管理者の名前 */
  ownerName: string;
  ownerUid: string;
  createdAt: Timestamp | null;
  /** 管理者が選んだテーマカラー（#rrggbb）。選んでいなければ undefined（標準の色） */
  accentColor?: string;
  /** ログインする前の人にだけ、トップページのグループの説明の下に出すメッセージ。書いていなければ undefined か空 */
  guestMessage?: string;
  /** 個人情報の扱い（Markdown）。/privacy に出す。書いていなければ undefined か空 */
  privacyPolicy?: string;
  /** 掲示板を使うか。この項目がない古いグループは、使うものとする（isBoardEnabled） */
  boardEnabled?: boolean;
}

/** 掲示板を使うか（ルールの boardOn() と同じ条件） */
export function isBoardEnabled(group: Pick<GroupProfile, 'boardEnabled'>): boolean {
  return group.boardEnabled !== false;
}

export interface GroupInput {
  name: string;
  description: string;
  ownerName: string;
}

export interface PersonInput {
  realName: string;
  nickname: string;
}

function groupRef(db: Firestore) {
  return doc(db, 'group', 'profile');
}

export async function getGroup(db: Firestore): Promise<GroupProfile | null> {
  const snap = await getDoc(groupRef(db));
  return snap.exists() ? (snap.data() as GroupProfile) : null;
}

/**
 * グループを作り、作成者を特権管理者（owner）として登録する。
 * すでにグループがある場合はルールで拒否され、permission-denied になる
 */
export async function createGroup(
  db: Firestore,
  user: SignedInUser,
  group: GroupInput,
  owner: PersonInput,
): Promise<void> {
  const batch = writeBatch(db);
  batch.set(groupRef(db), { ...group, ownerUid: user.uid, createdAt: serverTimestamp() });
  batch.set(doc(db, 'members', user.uid), {
    uid: user.uid,
    role: 'owner',
    realName: owner.realName,
    nickname: owner.nickname,
    email: user.email,
    joinedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'directory', user.uid), { uid: user.uid, nickname: owner.nickname, bio: '', url: '' });
  await batch.commit();
}

/** グループの情報を変える（特権管理者だけ）。guestMessage を渡したときは、ログイン前に出すメッセージも変える */
export async function updateGroup(db: Firestore, group: GroupInput & { guestMessage?: string }): Promise<void> {
  await updateDoc(groupRef(db), { ...group });
}

/** 個人情報の扱いを変える（特権管理者だけ）。空にすると出さない */
export async function updatePrivacyPolicy(db: Firestore, text: string): Promise<void> {
  await updateDoc(groupRef(db), { privacyPolicy: text });
}

/** 掲示板を使うかどうかを切り替える（管理者）。使わないあいだも、書き込みは消さずに残す */
export async function updateBoardEnabled(db: Firestore, enabled: boolean): Promise<void> {
  await updateDoc(groupRef(db), { boardEnabled: enabled });
}

/** テーマカラーを変える（管理者）。null なら標準の色に戻す。色はコントラストを確かめてから渡す */
export async function updateAccentColor(db: Firestore, color: string | null): Promise<void> {
  await updateDoc(groupRef(db), { accentColor: color ?? deleteField() });
}
