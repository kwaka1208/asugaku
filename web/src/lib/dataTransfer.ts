// データの書き出しと取り込み（特権管理者だけ）。ファイルの形は dataFile.ts。
// 取り込みは、いまのデータをすべて消してから、ファイルの内容を書く。その間は group/import（取り込み中の印）を置き、
// ルールが特権管理者に丸ごとの書き換えを許す（ふだんの確かめを通らない書き込みのため）。毎時の Actions は、印がある間はメールを送らない。
// 途中で止まったときは、印が残る。もう一度取り込めば、最初からやり直せる
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  writeBatch,
  type Firestore,
  type WriteBatch,
} from 'firebase/firestore';
import {
  DATA_FILE_FORMAT,
  DATA_FILE_VERSION,
  DataFileError,
  decodeValue,
  encodeValue,
  remapOwner,
  sortForImport,
  type DataDocument,
  type DataFile,
} from './dataFile';
import type { SignedInUser } from './membership';

/** 上から順に読む。サブコレクションは、親のドキュメントごとに読む */
const TOP_COLLECTIONS = ['members', 'directory', 'applications', 'events', 'topics', 'mails', 'inquiries'] as const;

/**
 * 1 回の書き込み（バッチ）にまとめるドキュメントの数。Firestore の上限は 500。
 * ルールの get の回数の上限に収まるよう、取り込み中は同じドキュメント（自分の members と取り込み中の印）だけを読む
 */
const BATCH_SIZE = 200;

function importRef(db: Firestore) {
  return doc(db, 'group', 'import');
}

/** サイトのデータをすべて読む（特権管理者。管理者でも読めないものはない） */
async function readAll(db: Firestore, options: { relinks: boolean }): Promise<DataDocument[]> {
  const docs: DataDocument[] = [];
  const add = (path: string, data: Record<string, unknown>) => docs.push({ path, data });

  const group = await getDoc(doc(db, 'group', 'profile'));
  if (group.exists()) add(group.ref.path, group.data());

  for (const name of TOP_COLLECTIONS) {
    const snap = await getDocs(collection(db, name));
    for (const d of snap.docs) {
      add(d.ref.path, d.data());
      if (name === 'events') {
        const online = await getDoc(doc(db, 'events', d.id, 'private', 'online'));
        if (online.exists()) add(online.ref.path, online.data());
        for (const r of (await getDocs(collection(db, 'events', d.id, 'registrations'))).docs) add(r.ref.path, r.data());
        for (const r of (await getDocs(collection(db, 'events', d.id, 'attendees'))).docs) add(r.ref.path, r.data());
        for (const r of (await getDocs(collection(db, 'events', d.id, 'waitlist'))).docs) add(r.ref.path, r.data());
      }
      if (name === 'topics') {
        for (const r of (await getDocs(collection(db, 'topics', d.id, 'replies'))).docs) add(r.ref.path, r.data());
      }
    }
  }
  if (options.relinks) {
    for (const d of (await getDocs(collection(db, 'relinks'))).docs) add(d.ref.path, d.data());
  }
  return docs;
}

/** 書き出す。ファイルにする内容を返す（保存は画面が行う） */
export async function exportData(db: Firestore, owner: SignedInUser, now = new Date()): Promise<DataFile> {
  const docs = await readAll(db, { relinks: false });
  return {
    format: DATA_FILE_FORMAT,
    version: DATA_FILE_VERSION,
    exportedAt: now.toISOString(),
    ownerUid: owner.uid,
    ownerEmail: owner.email,
    documents: docs.map((d) => ({ path: d.path, data: encodeValue(d.data) as Record<string, unknown> })),
  };
}

/** 取り込み中の印があるか（前の取り込みが途中で止まっていないか） */
export async function isImporting(db: Firestore): Promise<boolean> {
  return (await getDoc(importRef(db))).exists();
}

export type ImportStep = 'deleting' | 'writing' | 'finishing';

export interface ImportProgress {
  step: ImportStep;
  done: number;
  total: number;
}

/**
 * 取り込む。いまのデータをすべて消し、ファイルの内容で置き換える。
 * 取り込む人は、ファイルの特権管理者と同じメールアドレスの人だけ（別の人が特権管理者を引き継ぐことはできない）。
 * ファイルの特権管理者の uid は、取り込む人の uid に置き換える
 */
export async function importData(
  db: Firestore,
  owner: SignedInUser,
  file: DataFile,
  onProgress: (p: ImportProgress) => void = () => {},
): Promise<void> {
  if (file.ownerEmail !== owner.email) {
    throw new DataFileError(
      `このファイルの特権管理者は ${file.ownerEmail} です。同じ Google アカウントでログインして取り込んでください。`,
    );
  }
  const incoming = sortForImport(remapOwner(file, owner.uid));
  const keep = new Set(['group/profile', `members/${owner.uid}`]);

  if (!(await isImporting(db))) {
    await setDoc(importRef(db), { uid: owner.uid, startedAt: serverTimestamp() });
  }

  // 消す：自分の members とグループの情報は、上書きするので残す（消すとルールの確かめができなくなる）
  const existing = (await readAll(db, { relinks: true })).filter((d) => !keep.has(d.path));
  // サブコレクションを先に消す（親を先に消して途中で止まると、残ったサブコレクションを親からたどれなくなり、やり直しても消せないため）
  existing.sort((a, b) => b.path.split('/').length - a.path.split('/').length);
  await inBatches(db, existing, (batch, d) => batch.delete(doc(db, d.path)), (done) =>
    onProgress({ step: 'deleting', done, total: existing.length }),
  );

  // 書く：自分の members を最初に（並びは sortForImport）
  await inBatches(db, incoming, (batch, d) => batch.set(doc(db, d.path), decodeValue(d.data) as Record<string, unknown>), (done) =>
    onProgress({ step: 'writing', done, total: incoming.length }),
  );

  onProgress({ step: 'finishing', done: 0, total: 0 });
  await deleteDoc(importRef(db));
}

/** 取り込み中の印だけを消す（途中で止まった取り込みを、やり直さずに終える） */
export async function cancelImport(db: Firestore): Promise<void> {
  await deleteDoc(importRef(db));
}

async function inBatches(
  db: Firestore,
  docs: DataDocument[],
  write: (batch: WriteBatch, d: DataDocument) => void,
  onDone: (done: number) => void,
): Promise<void> {
  for (let i = 0; i < docs.length; i += BATCH_SIZE) {
    const batch = writeBatch(db);
    for (const d of docs.slice(i, i + BATCH_SIZE)) write(batch, d);
    await batch.commit();
    onDone(Math.min(i + BATCH_SIZE, docs.length));
  }
}
