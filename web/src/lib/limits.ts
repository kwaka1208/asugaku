// 入力の文字数などの上限（firebase/firestore.rules と合わせる）
export const LIMITS = {
  groupName: 100,
  groupDescription: 2000,
  /** ログインする前の人にだけ出すメッセージ */
  guestMessage: 2000,
  /** 個人情報の扱い（Markdown） */
  privacyPolicy: 10000,
  personName: 100,
  reason: 1000,
  /** イベントに申し込むときのコメント（参加者の一覧に出て、メンバー全員が読める） */
  registrationComment: 200,
  eventTitle: 100,
  eventBody: 10000,
  eventVenue: 100,
  eventAddress: 200,
  /** オンラインの接続先（URL、ミーティング ID、パスコードなど） */
  eventOnlineAccess: 1000,
  /** 定員の上限（下限は 1。定員なしは null） */
  eventCapacity: 10000,
  /** 申込者に印を付ける欄の名前（例：集金、同意書） */
  eventCheckLabel: 20,
  mailSubject: 200,
  mailBody: 10000,
  /** 1 通のメールの宛先の上限（Gmail の 1 日の送信上限が約 500 通のため） */
  mailRecipients: 500,
  inquirySubject: 200,
  inquiryBody: 5000,
  /** メンバーに付けるタグ 1 つの文字数 */
  memberTag: 20,
  /** 1 人に付けられるタグの数 */
  memberTags: 10,
  topicTitle: 100,
  /** 掲示板の話題と返信の本文 */
  postBody: 5000,
  /** メンバー一覧に出す自己紹介 */
  introBio: 100,
  /** メンバー一覧に出す URL */
  introUrl: 500,
  /** プロフィール画像（data: URL の文字数。192px 四方の JPEG で 2〜3 万字ほど） */
  introPhoto: 100000,
} as const;
