// イベント（events）の読み書き。権限と入力の確認はルール（firebase/firestore.rules）が行う。
// db を引数で受け取るのは、エミュレーターのテスト（tests/rules/）からも同じ関数を使うため。
import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type DocumentSnapshot,
  type Firestore,
} from 'firebase/firestore';

export interface EventDoc {
  id: string;
  title: string;
  /** Markdown */
  body: string;
  startAt: Timestamp;
  endAt: Timestamp;
  /** 申込の締切。入力がなければ開始日時と同じにする */
  deadlineAt: Timestamp;
  /** オンラインのときは ONLINE_VENUE */
  venue: string;
  address: string;
  /** オンラインで開くか。接続先は別のドキュメント（getOnlineAccess）にあり、申し込んだ人と管理者だけが読める */
  online: boolean;
  /** null は定員なし */
  capacity: number | null;
  /** false は下書き（管理者だけが見られる） */
  published: boolean;
  /** 中止にしたか。中止のイベントには申し込めない（申込の記録は残す）。古いイベントにはないので false とみなす */
  cancelled: boolean;
  /**
   * 申込者の一覧で、人ごとに印を付ける欄の名前（例：集金、同意書、資料の受け取り）。
   * 空か、ない古いイベントは「集金」。印そのものは申込の paid に入る（checkLabelOf で表示の名前にする）
   */
  checkLabel?: string;
  /** 申込数。申込とキャンセルで ±1 する */
  registrationCount: number;
  /** キャンセル待ちの人数。登録・取り消し・繰り上げで ±1 する。ない古いイベントは 0 人 */
  waitlistCount?: number;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface EventInput {
  title: string;
  body: string;
  startAt: Date;
  endAt: Date;
  /** null なら開始日時を締切にする */
  deadlineAt: Date | null;
  venue: string;
  address: string;
  online: boolean;
  /** オンラインの接続先。空なら未定（保存しない） */
  onlineAccess: string;
  capacity: number | null;
  published: boolean;
  cancelled: boolean;
  /** 申込者に印を付ける欄の名前。空なら「集金」 */
  checkLabel?: string;
}

/** 印を付ける欄の名前を決めていないときの名前（この機能の前は、参加費の集金だけに使っていたため） */
export const DEFAULT_CHECK_LABEL = '集金';

/** イベントの、印を付ける欄の名前。決めていなければ「集金」 */
export function checkLabelOf(event: Pick<EventDoc, 'checkLabel'>): string {
  return event.checkLabel?.trim() || DEFAULT_CHECK_LABEL;
}

/** オンラインのイベントの会場の表示。ルール（firebase/firestore.rules）と合わせる */
export const ONLINE_VENUE = 'オンライン';

function eventsCol(db: Firestore) {
  return collection(db, 'events');
}

function eventRef(db: Firestore, id: string) {
  return doc(db, 'events', id);
}

/** 接続先のドキュメント。イベントの本体と分けて、読める人を絞る */
function onlineRef(db: Firestore, id: string) {
  return doc(db, 'events', id, 'private', 'online');
}

function fromSnap(snap: DocumentSnapshot): EventDoc {
  // online がない古いイベントは、会場で開くものとして扱う
  return {
    ...(snap.data() as Omit<EventDoc, 'id'>),
    online: snap.get('online') === true,
    cancelled: snap.get('cancelled') === true,
    id: snap.id,
  };
}

/** 画面の入力を、保存する項目に変える（申込数・作成日時は含めない） */
function fieldsOf(input: EventInput) {
  return {
    title: input.title,
    body: input.body,
    startAt: Timestamp.fromDate(input.startAt),
    endAt: Timestamp.fromDate(input.endAt),
    deadlineAt: Timestamp.fromDate(input.deadlineAt ?? input.startAt),
    venue: input.online ? ONLINE_VENUE : input.venue,
    address: input.online ? '' : input.address,
    online: input.online,
    capacity: input.capacity,
    published: input.published,
    cancelled: input.cancelled,
    checkLabel: input.checkLabel ?? '',
  };
}

export async function getEvent(db: Firestore, id: string): Promise<EventDoc | null> {
  const snap = await getDoc(eventRef(db, id));
  return snap.exists() ? fromSnap(snap) : null;
}

/**
 * オンラインの接続先を返す。まだ決まっていなければ空文字。
 * 読めるのは申し込んだ人と管理者だけ（ほかの人は権限のエラーになる）
 */
export async function getOnlineAccess(db: Firestore, id: string): Promise<string> {
  const snap = await getDoc(onlineRef(db, id));
  return snap.exists() ? (snap.get('access') as string) : '';
}

/** 下書きを含むすべてのイベントを、開始日時の新しい順に返す（管理者だけ） */
export async function listAllEvents(db: Firestore): Promise<EventDoc[]> {
  const snap = await getDocs(query(eventsCol(db), orderBy('startAt', 'desc')));
  return snap.docs.map(fromSnap);
}

/** 公開中のイベントを返す（メンバー）。ルールが通るよう、公開中に絞り込んで読む */
export async function listPublishedEvents(db: Firestore): Promise<EventDoc[]> {
  const snap = await getDocs(query(eventsCol(db), where('published', '==', true)));
  return snap.docs.map(fromSnap);
}

/** 接続先を、イベントと同じ書き込みで保存する。オンラインでないときや空のときは消す */
function writeOnlineAccess(batch: ReturnType<typeof writeBatch>, db: Firestore, id: string, input: EventInput) {
  const access = input.online ? input.onlineAccess : '';
  if (access) batch.set(onlineRef(db, id), { access });
  else batch.delete(onlineRef(db, id));
}

/** イベントを作り、その ID を返す（管理者だけ） */
export async function createEvent(db: Firestore, input: EventInput): Promise<string> {
  const ref = doc(eventsCol(db));
  const batch = writeBatch(db);
  batch.set(ref, {
    ...fieldsOf(input),
    registrationCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  writeOnlineAccess(batch, db, ref.id, input);
  await batch.commit();
  return ref.id;
}

/** イベントを編集する（管理者だけ）。定員を今の申込数より少なくすることはルールで拒否される */
export async function updateEvent(db: Firestore, id: string, input: EventInput): Promise<void> {
  const batch = writeBatch(db);
  batch.update(eventRef(db, id), { ...fieldsOf(input), updatedAt: serverTimestamp() });
  writeOnlineAccess(batch, db, id, input);
  await batch.commit();
}

/** イベントを削除する（管理者だけ）。接続先も一緒に消す。申込があるイベントはルールで拒否される */
export async function deleteEvent(db: Firestore, id: string): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(eventRef(db, id));
  batch.delete(onlineRef(db, id));
  await batch.commit();
}
