# 再設計の進捗と作業メモ

`docs/design.md` の再設計を、段階ごとに進めてきた。段階 1〜8 は 2026-11-07 に終わった。新しいセッションで作業を再開するときは、このファイルと `docs/design.md` を先に読む。

> [!NOTE]
> 8-C で旧版を消し、「next」の付いた名前を元に戻した（`firebase/firestore.next.rules` → `firebase/firestore.rules`、`firebase.next.json` → `firebase.json`、`firestore.next.indexes.json` → `firestore.indexes.json`、`scripts/next/` → `scripts/`、`tests/next/` → `tests/`、`vitest.next-rules.config.ts` → `vitest.rules.config.ts`、`notify:next` → `notify`、`emulators:next` → `emulators`、`test:next-rules` → `test:rules`、`web:dev`・`web:build`・`web:check` → `dev`・`build`・`check`）。各段階の記録は、当時の名前のまま残している

## 進め方の約束

- 作業は `main` を最新として進める。2026-11-06 に `redesign` の内容を main に統合した。`redesign` ブランチはその時点で止めてあり、もう使わない
- 段階ごとに、作業計画を示して確認を取ってから実装する
- 段階が終わったら、確かめた内容を報告する。コミットは確認を取ってから行う
- 指示されていないファイルは変えない

## 進捗

| 段階 | 状態 | コミット |
|---|---|---|
| 1. `web/` に SPA の骨組み、Firebase Hosting の設定 | 完了。のちに GitHub Pages 用に変更 | `af3c1eb` |
| 1'. 配信先を GitHub Pages に変更し、main に統合。CI に新版の確認を追加 | 完了 | `5193916`、このコミット |
| 2. Firestore のルールとテスト（グループ、`members`、`applications`、承認） | 完了 | `0fc9659` |
| 3. トップページ、ログイン、`/setup`、`/join`、画面の振り分け | 完了 | `fa7b04c` |
| 4-A. 申し込み一覧（`/admin/applications`）、管理者用のナビ | 完了 | `2ecfe0e` |
| 4-B. 通知メール（申請・承認）。`scripts/next/` | 完了 | `e8ef288` |
| 5-A. イベントのルールとテスト、管理者のイベント作成・編集（`/admin/events`） | 完了 | `8ea2623` |
| 5-B. 一覧・詳細（`/events`、`/events/:id`）、申込とキャンセル、申込者の一覧 | 完了 | `22f97fd` |
| 6. マイページ（`/me`）、メンバー用のナビ | 完了 | `64676db` |
| 7-A. メンバー管理（`/admin/members`）、グループの設定（`/admin/settings`） | 完了 | `733e645` |
| 7-B. メンバーへのメール（`mails`、画面、送信スクリプト） | 完了 | `e1e362b` |
| 8-A. 受付メールとリマインド | 完了 | `4e4406a` |
| 8-B. デプロイの切り替え（`deploy.yml`、`notify.yml`）、旧版のデータを消すワークフロー、画面ごとのコード分割 | 完了 | `4274646` |
| 8-C. 旧版の削除、名前の整理、README・UPDATING | 完了 | このコミット |

## README の分割（2026-12-04）

- README が 650 行ほどになり、初めて設定する人がひるみやすかったため、利用者向けの文書を `docs/` に分けた。README には、紹介・しくみ・役割・版・更新・ライセンスと、文書の一覧を残した
  - `docs/setup.md`（はじめる前に・セットアップ）、`docs/usage.md`（使い方）、`docs/operations.md`（メール・設定・OGP・ファビコン・運用の注意・よくあるトラブル）、`docs/development.md`（開発者向け）
- 中身は変えていない。見出しの位置とリンク先だけを直した（README 内のアンカー、画像のパス、UPDATING.md・custom/README.md・ワークフローのメッセージ・ヘルプのコメントからの参照）
- すべての Markdown の相対リンクとアンカーが実在することを、スクリプトで確かめた

## Firestore の軽量版（2026-12-04、v1.17）

- 画面のビルドでは `firebase/firestore` を `firebase/firestore/lite` に置き換える（`web/vite.config.ts` の `resolve.alias`）。ソースの import は変えない。ルールのテストは `@firebase/rules-unit-testing` が通常版の Firestore を渡すため、テストは通常版のまま動かす
- Firebase の塊は 594KB（gzip 180KB）→ 256KB（gzip 80KB）
- lite にないもの：`onSnapshot`（新着の知らせ `notices.ts` で使っていた）→ 開いているあいだ `NOTICE_REFETCH_MS` ごとに読み直し、自分の書き込みは書けたら手元にも反映する形にした。`getCountFromServer` → lite では `getCount`。`web/src/lib/count.ts` で、あるほうを使う
- lite にない関数を使うとビルドが止まる。lite で画面の読み書きが動くかは `tests/lite/`（`vitest.lite.config.ts` で同じ置き換えをする）で確かめ、`npm run test:rules` の中で動かす
- 手元で、エミュレーターと開発サーバーでログイン・グループの作成・管理画面・マイページ・掲示板を開き、エラーが出ないことを確かめた

## 大きな画面の分割（2026-12-04）

- 動きは変えずに、大きくなった画面を部品ごとのファイルに分けた（関数の中身はそのまま。import だけを整理した）
  - `pages/MyPage.tsx` → `pages/me/`（`MailPrefs`・`Profile`・`Withdraw`・`MyEventList`）
  - `pages/EventDetailPage.tsx` → `pages/event/`（`EventInfo`：地図・カレンダー・接続先、`RegistrationPanel`：申込・キャンセル待ち、`EventSocial`：参加者・話題）
  - `pages/admin/EventEditPage.tsx` → `pages/admin/eventFields.tsx`（日時・定員の欄）、`pages/admin/EventDeleteSection.tsx`

## 受け取れない宛先（2026-12-04、v1.16）

- SMTP サーバーが RCPT TO を 5xx で断った、または宛先の形が正しくない失敗を `RecipientError` にする（`scripts/lib/smtp.ts` の `isRecipientRejection`）。4xx・差出人・認証・接続の失敗は今までどおり
- `RecipientError` は連続の失敗に数えない。そのアドレスを `mailErrors/{小文字のアドレス}`（`uid`、`email`、`error`、`at`）に記録し、その回の残りと次の回から送らない（`result.skipped`。失敗にはしないので、毎時 GitHub の失敗通知が届くことはない）
- 管理者の画面（`NotifyHealth`）に一覧と「もう一度送る」（記録を消す）を出す。ルール：管理者が読めて消せる。書くのは Admin SDK だけ
- もうメンバーでない人の記録は、Notify が毎回消す（dryRun では消さない）
- Gmail は存在しないアドレスでも送信時には断らず、あとで不達のメールを返すことが多い。それは拾えない（README に書いた）

## 60 日ルールを空のコミットで避ける（2026-12-04、v1.15）

- `notify.yml` に「60 日ルールを避ける」の手順を足した。既定のブランチの最後のコミットが 50 日より前なら、Git Data API で中身の同じ空のコミットを作り、ブランチを進める（`contents: write`）。GITHUB_TOKEN のコミットはほかのワークフローを動かさない
- 書けない（ブランチの保護など）ときは、ログに注意を出して送信は続ける
- ワークフローを有効にし直す処理（キープアライブ）は、念のため残した
- README の「Notify が止まらないようにする」を書き直した

## Notify の読み取りを絞る（2026-12-03、v1.14）

- 受付メールとリマインド：イベントを `startAt > now` で読み、公開中かどうかは読んだあとで見る（両方で絞ると複合インデックスが要るため）。過去のイベントとその申込を毎時読まなくなった
- 問い合わせ：`group/notify` に `inquiriesFrom` を持ち、その日時以降だけを読む。次の回の起点は、届かなかったもの（打ち切りで送らなかったものを含む）のうち最も古いもの。なければ最後に読んだもの（cutoff より前に限る）
- 参加申し込み（`applications`）は承認・削除で消えるので増え続けない。今のまま全件読む

## 差出人のアドレス（2026-12-03、v1.13）

- Variables の `SMTP_FROM` で差出人のアドレスを変えられるようにした。省略すると今までどおり `SMTP_USER`。ログインは `SMTP_USER` のまま
- Gmail のエイリアスから送るため。エイリアスは Gmail の「他のアドレスからメールを送信」に登録しておかないと、差出人が `SMTP_USER` に書き換わる（README に注意を書いた）
- `SMTP_USER` の説明を「Google アカウントのメールアドレス（ログインに使うアドレス）」に直した

## 印を付ける欄の名前（2026-12-02、v1.12）

- 申込者の一覧の「集金」ボタンを、イベントごとに名前を決められる汎用の印にした。events に `checkLabel`（任意、20 文字まで）。空か、ない古いイベントは「集金」（`checkLabelOf`）
- 印は今までどおり registrations の `paid` に入れる（既存の集金の記録をそのまま使うため、名前は変えない）。名簿の印刷と CSV の欄の見出しも `checkLabel` にする
- 押した状態のボタンは「✓ 名前」（「〜済み」は名前によって不自然になるため）

## 集金の記録、すぐに送る手順、Notify の止まりの注意（2026-12-02、v1.11）

- registrations に `paid`（true だけ。外すと消す）。管理者が申込者の一覧で付ける（出欠と同じルールで、`attended` と `paid` だけを変えられる）。名簿の印刷と CSV に「集金」の欄
- Notify は毎回（dryRun を除く）`group/heartbeat` の `ranAt` を書く（管理者だけが読める。書くのは Admin SDK だけ）。12 時間より古いか、ないときは、イベント管理とメールの画面に注意を出す（60 日ルールで止まったときに、サイトの画面から気づけるように）
- デプロイで `VITE_GITHUB_REPOSITORY`（`github.repository`）を埋め込み、Notify の Actions の画面へのリンクを作る。メールの画面に「すぐに送りたいとき」の手順
## メールの受け取り、掲示板のまとめ、イベントの話題（2026-12-02、v1.10）

- members に `noAnnouncements`・`boardDigest`（本人だけが変えられる。ないときは false）。マイページの「メールの受け取り」で変える
- お知らせ（イベントのお知らせ、メール画面の「メンバー全員」）は `noAnnouncements` の人を除く。メール画面では、大事な連絡のときだけ「この人たちにも送る」で含められる。受付・リマインド・変更や中止の知らせ（申込者宛て）は止めない
- 掲示板のまとめ：Notify が月曜日の 8 時（JST）以降、その日のうちに、`boardDigest` の人へ先週（月曜 0:00 からの 7 日間）に話題か返信があった話題を送る。送った週は members の `digestSentFor`。週の途中で設定した人にすぐ届かないよう、月曜日だけ送る。書き込みがなければ送らずに送ったことにする
- topics に `eventId`（任意。公開中のイベントだけ）。イベントの画面に「掲示板」の欄（その話題の一覧と、話題を立てるリンク `/board/new?event=ID`）、話題の画面にイベントへのリンク

## キャンセル待ち（2026-12-02、v1.9）

- `events/{id}/waitlist/{uid}` を足した。満員（または、すでにキャンセル待ちの人がいる）の、定員のある公開中・締切前のイベントに、本人が登録する。人数は events の `waitlistCount` に ±1（申込数と同じ作り）
- 自動では繰り上げない。急に決まっても来られない人がいるので、管理者が画面で繰り上げる（registrations を `fromWaitlist: true` で作り、キャンセル待ちを消し、申込数 +1・待ち -1）。だれの分かは events の `waitlistUid` に書き、ルールはそれで確かめる。定員を超える繰り上げは不可（先に定員を増やす）
- キャンセル待ちの人がいるあいだは、本人の申込を拒む（`waitlistCount == 0`）。空きを先着で取られて、待っていた人が飛ばされないようにするため。画面では「満員」のまま
- Notify：繰り上げた申込の受付メールは「キャンセル待ちから参加が決まりました」。空きが出たら管理者に知らせ、`waitlistNoticed` を付ける。満員に戻るかキャンセル待ちがいなくなったら外す。繰り上げた申込は「新しい申込」の通知に載せない
- 書き出し・取り込み、退会した人の記録の削除にも、キャンセル待ちを含めた
- 退会・uid の引き継ぎではキャンセル待ちを動かさない（繰り上げはメンバーでないと拒まれるので、管理者が外す）

## 個人情報の扱いと、退会した人の記録の削除（2026-12-02、v1.8）

- 特権管理者が、設定の画面で個人情報の扱い（Markdown）を書けるようにした（`group/profile` の `privacyPolicy`、10000 文字まで）。`/privacy` に出し、書いてあるときはフッターにリンクを出す。ひな形（`web/src/lib/privacy.ts`）は fireside が集める情報と預け先に合わせ、【 】の中をグループが埋める。法律の専門家の確認を経たものではない旨を画面とドキュメントに書いた
- 参加の申し込み（`/join`）は、個人情報の扱いがあるときだけ、同意のチェックを入れないと送れない。同意は画面の上だけで、記録は残さない
- 退会した人の記録（`/admin/former-members`）：申込は消さずに匿名にする（名前を「退会した人」、メールアドレスを空、コメントを消す）。申込数と出欠の集計をずらさないため。参加者の一覧（attendees）もそろえる。問い合わせは消す。掲示板の書き込みは選んだときだけ消す。ルールは「もうメンバーでない」「決まった値だけ」に絞った
- メールは、送り終えたもの（`sent`・`failed`）も管理者が削除できるようにした（送り始めて途中のものは不可のまま）
- 申込のコメント欄とヘルプに、健康のことは書かずに問い合わせで伝える案内を足した。管理者向けのヘルプと README に、子どもの写真・作品を載せるときの保護者の同意を書いた

## イベントの中止と、変更・中止の連絡（2026-12-02、v1.7）

- events に `cancelled`（なくてもよい。ないときは false）を足した。ルールでは、中止のイベントへの申込を拒む。本人のキャンセルはこれまでどおりできる。作成は `cancelled` があってもなくてもよい（`hasOnly` と `hasAll` で確かめる）
- 申込の状態に `cancelled` を足し、バッジ「中止」と、イベントの画面の知らせを出す。カレンダーへの追加は出さない
- 編集の画面で、申込のある公開中のイベントの日時・締切・会場・住所・開き方・接続先が変わるか、中止にするときに、「申込者に知らせる」を出す（`lib/eventChange.ts`）。知らせは管理者のメール（mails）として作るので、送る前なら取りやめられる。最初からチェックを入れてあるのは、申込者が変更を知らないままになるのを防ぐため（イベントのお知らせは、うっかり全員に送らないよう最初は外してある）
- Notify は中止のイベントに受付メールもリマインドも送らない。リマインドは送ったときの開催日時（`remindedFor`）を残し、開催日時が変わったら送り直す。`remindedFor` のない古い記録は送ったものとみなす

## カレンダー・地図・複製・名簿（2026-12-02、v1.6）

一般的なイベント管理サービスと比べて足りなかった、データの形を変えずに足せるものを入れた。

- カレンダーに追加：イベントの画面に、Google カレンダーの作成画面を開くリンクと、.ics の保存を置いた（`lib/calendar.ts`）。どちらも画面の中で組み立て、外の API は呼ばない。オンラインの接続先は載せず、ページの URL だけを載せる。開催後と下書きでは出さない
- 地図：住所があれば「地図を開く」を出し、受付メール・リマインド・イベントのお知らせにも地図の URL を載せる。会場の名前だけでは別の場所が出ることがあるので、住所だけで探す
- 複製：`/admin/events/new?from=<id>` で、内容を写した下書きを作る（`copyForm`）。日時は曜日・時刻・長さ・締切までの間隔を保って、開始が今より後になる週まで進める。進めた締切が過ぎていれば空にする
- 名簿：`/admin/events/:id/roster` で、受付用の表を印刷できる（印刷ではヘッダーなどを隠す）。CSV にはメールアドレス・申込日時・出欠も入れる（`lib/roster.ts`）
- CSV と .ics の保存は `lib/download.ts` にまとめた

## トップページのイベント（2026-11-28）

メンバーがトップページを開いたとき、「イベントを見る」のボタンだけでなく、これからのイベントを開始の早い順に 3 件まで出すようにした。4 件目からは件数だけ出し、「すべてのイベントを見る」で一覧に移る。

- カードの一覧は `components/EventList.tsx` に移し、イベントの一覧と同じものを使う。並べ方は `lib/eventOrder.ts`（テストは `tests/unit/eventOrder.test.ts`）
- 読み込みのキーはイベントの一覧と同じなので、一覧に移っても読み直さない
- ログインの直後はこれまでどおり `/events` に移す（`homePathFor` は変えていない）

## メンバーのタグ（2026-11-28）

管理者がメンバーにタグ（グループの中での分類）を付け、タグごとに見たり、メールの宛先をタグで選んだりできるようにした。

- データ：`members/{uid}` の `tags`（文字列のリスト）。タグの一覧は別のコレクションにせず、メンバーに付いているタグから作る（使われなくなったタグは自然に消える）
- ルール：管理者が `tags` だけを変えるときに認める。リストで 10 個まで。タグ 1 つの文字数（20 文字まで）はルールで確かめられないので、画面で確かめる
- 見せ方：タグは管理者だけが見る。メンバーの画面に「役割ごと／タグごと」の切り替え。複数のタグがある人は、それぞれのタグに出す
- メール：宛先に「タグで選ぶ」を足した。選んだタグのどれかが付いている人に送る（宛先は書いた時点の写しなので、送る前にタグを変えても宛先は変わらない）
- テスト：`tests/rules/memberTags.test.ts`、`tests/unit/memberTags.test.ts`
- あわせて、アプリの中のブラウザの案内に使っていたクラス名 `notice` が、トップページとマイページの完了の表示と重なっていたので、`notice-warning` に分けた

## 掲示板（2026-11-26）

メンバー同士がやり取りできる掲示板を足した。

- 形：話題（`topics`）を立てて、返信（`topics/{id}/replies`）を書く。メールでの通知はしない
- 読み書き：メンバー全員。書いた人のニックネームは、書いた時点の `members` の写し（イベントの申込と違い、名前を変えても写しはそろえない）
- 消す：自分の書き込みは本人、どれでも管理者、話題についた返信は話題を立てた人。話題を消すときは、画面が返信を 1 件ずつ消してから話題を消す
- 一覧の並び：最後の投稿（`lastPostedAt`）の新しい順で、100 件まで。返信は話題の `lastPostedAt` と `lastReplyId` を同じ書き込みで進める。ルールは、`lastReplyId` の返信がこの書き込みで新しくできるときだけ、話題の更新を認める
- 本文は Markdown にせず、改行をそのまま出す。`http(s)://` の URL だけをリンクにする（`web/src/lib/linkify.ts`）
- テスト：`tests/rules/board.test.ts`、`tests/unit/linkify.test.ts`

## 段階 5 の計画

5-A、5-B とも完了。

- **決まったこと**（2026-11-06、すべて案どおり）
  - 日時は開始と終了の両方を持つ
  - 定員なし（`capacity: null`）を選べる。締切を入れなければ、開始日時を締切にする
  - 申込（`registrations/{uid}`）に保存するのは、uid、ニックネーム、本名、メールアドレス、申込日時
  - キャンセルは開始日時までできる（締切後でも、開始前ならできる）
  - 申込がないイベントだけ削除できる。申込があるときは、下書きに戻すだけにする
  - 定員を今の申込数より少なくできない（ルールで禁止）
  - 申込者の一覧（名前とメールアドレス）は 5-B に入れる
  - 本文の Markdown の表示には `marked` と `DOMPurify` を使う（5-B で足す）
- **5-A でやったこと**
  - `events/{id}` の項目：`title`、`body`（Markdown）、`startAt`、`endAt`、`deadlineAt`、`venue`、`address`、`capacity`（null は定員なし）、`published`、`registrationCount`、`createdAt`、`updatedAt`
  - ルール：公開中はメンバー、下書きは管理者だけが読める（メンバーの一覧は `where('published', '==', true)` で読む）。作成・編集は管理者。申込数と作成日時は編集で変えられない。編集は変える項目だけを確かめるので、Actions が送信日時などを書き足しても編集できる。削除は申込数が 0 のときだけ
  - 入力の確かめ（終了は開始より後、締切は開始以前、定員は 1〜10000）は、ルールと画面（`web/src/lib/eventForm.ts`）の両方で行う
  - 画面：`/admin/events`（一覧）、`/admin/events/new`（作成）、`/admin/events/:id`（編集、削除）。管理者ナビに「イベント管理」を足した
  - テスト：ルール `tests/next/rules/events.test.ts`（32 件）、単体 `tests/next/unit/eventForm.test.ts`（11 件）
- **5-B でやったこと**
  - `registrations/{uid}` の項目：`uid`、`realName`、`nickname`、`email`、`createdAt`。名前とメールアドレスは、ルールで `members` の内容と一致を確かめる
  - 申込：メンバー本人が、公開中で締切前のイベントに申し込む。申込の作成と申込数の +1 を 1 回の書き込みで行い、定員は書き込んだあとの申込数で確かめる
  - キャンセル：本人が開始日時まで。申込の削除と申込数の -1 を 1 回の書き込みで行う。管理者もほかの人の申込は消せない
  - 申込数は `increment` で変える。同時に申し込んでも片方が誤って失敗せず、定員を超える分だけが拒否される（テストで確かめた）
  - イベントの更新のルールは「管理者の編集」か「申込数だけの ±1（同じ書き込みで自分の申込を作る・消すときだけ）」
  - 読み取り：申込は本人と管理者。collectionGroup（`match /{path=**}/registrations/{uid}`）は `where('uid', '==', 自分)` で絞り込めば読める（段階 6 のマイページで使う。`listMyRegistrations`）
  - 画面：`/events`（これから・過去。申込済み・受付中・満員・締切・終了のバッジ）、`/events/:id`（概要、申込とキャンセル、本文の Markdown）、管理者の編集画面に申込者の一覧。`/events` 以下は `RequireMember` でメンバー以外を `/` に戻す
  - 本文は `marked`（改行をそのまま改行にする）で HTML にし、`DOMPurify` で危ないタグや属性を取り除く。外部リンクは新しいタブで開く
  - 本文の文字の大きさを 16px にした（`body`）
  - テスト：ルール `tests/next/rules/registrations.test.ts`（28 件）、単体 `tests/next/unit/registrationStatus.test.ts`（5 件）
- **残っていること**
  - 管理者が申込を取り消す機能はない（必要なら段階 7 で検討する）

## 段階 6（マイページ）

- **決まったこと**（2026-11-06、すべて案どおり）
  - 申し込んだあとに下書きに戻されたイベントは、「非公開になったイベントが n 件あります」とだけ表示する
  - メンバー全員にナビ（イベント、マイページ）を出す。管理者には、その後ろに管理のリンクを続ける
  - 本名・ニックネームの変更は入れない（必要なら段階 7 以降で検討）
  - マイページにはキャンセルのボタンを置かず、詳細画面へのリンクだけにする
- **やったこと**
  - `/me`：これから参加するイベント（終了前、早い順）、参加したイベント（終了後、新しい順）、自分の情報。自分の申込を collectionGroup で検索し、イベントを 1 件ずつ読む（`web/src/lib/myPage.ts` の `splitMyEvents` で分ける）
  - ヘッダーのナビをメンバー全員に出す（クラス名を `admin-nav` から `site-nav` に変えた）
  - 本番用のインデックス `firebase/firestore.next.indexes.json`：`registrations` の `uid` に collectionGroup 用の単一フィールドのインデックスを足す（本番では自動で作られないため）。`firebase.next.json` から参照する。本番への反映は段階 8
  - テスト：単体 `tests/next/unit/myPage.test.ts`（3 件）。ルールは 5-B で確かめ済み

## 段階 7（メンバー管理、グループの設定、メール）

- **決まったこと**（2026-11-06、すべて案どおり）
  - 7-A（メンバー管理、グループの設定）と 7-B（メール）に分ける
  - グループから削除した人の申込は残す（申込者の一覧に残るので、管理者が判断する）
  - 送信待ちのメールは、送信前なら管理者が削除できる。内容の編集はできない
  - 宛先は「全員」「一覧から選んだ人」「イベントの申込者」から選ぶ（イベントの編集画面に「申込者にメールを送る」を置く）
  - 1 通のメールの宛先は 500 人まで（Gmail の 1 日の上限が約 500 通のため）。画面に注意書きを出す
- **7-A でやったこと**
  - `/admin/members`：役割ごとにメンバーを並べる。削除（参加者は管理者が、管理者は特権管理者が。画面の中で確かめる）と、役割の変更（特権管理者だけ）。ボタンを出すかどうかは `canRemoveMember`・`canChangeRole`（ルールと同じ条件）で決める
  - `/admin/settings`：グループ名、説明、管理者の名前（特権管理者だけ。ほかの人は `/` に戻す）
  - ナビに「メンバー」（管理者）と「設定」（特権管理者）を足した
  - ルールは段階 2 のまま。メンバーの一覧を管理者が読める・参加者は読めないテストを足した（2 件）。単体 `tests/next/unit/memberPermissions.test.ts`（4 件）
- **7-B でやったこと**
  - `mails/{id}` の項目：`subject`、`body`、`recipients`（uid・name・email の写し、1〜500 人）、`createdByUid`、`createdByName`、`createdAt`、`status`（`pending` で作る）。Actions が `deliveredUids`、`failedUids`、`attempts`、`sentAt` を書き、`status` を `sent` か `failed` にする
  - ルール：管理者だけが読み書きする。内容は変えられない。削除は `pending` で、まだ誰にも届けていないときだけ。宛先が本当にメンバーかはルールで確かめない（管理者を信頼する）
  - 送信（`scripts/next/lib/notify.ts`）：申し込み・承認の通知のあと、`pending` のメールを書いた順に、宛先へ 1 人ずつ送る。届けた人はその都度 `deliveredUids` に足すので、途中で止まっても二重に送らない。全員に届けば `sent`。届かない人がいれば次の回にその人だけ送り直し、3 回（`MAX_MAIL_ATTEMPTS`）続いたら `failed`。失敗が続いて送信をやめた回は数えない。送信中に削除されたら残りは送らない。件名に【グループ名】、本文の後ろに送り主とサイトの URL を付ける。公開のログに本文を出さないよう、`--dry-run` でも見本は出さない
  - 画面：`/admin/mails`（履歴、送信状況、届かなかった人、本文と宛先、送信前の削除）、`/admin/mails/new`（宛先は全員・選んだ人・`?event=ID` のときはイベントの申込者。確かめてから保存）。メンバー一覧と申込者一覧からのリンク、ナビの「メール」
  - テスト：ルール `tests/next/rules/mails.test.ts`（12 件）、送信 `tests/next/notify/notify.test.ts`（8 件追加）、文面 `tests/next/unit/messages.test.ts`（1 件追加）
- **段階 8 でやること（7-B から）**：`notify.yml` は今のままで管理者のメールも送る（新版のスクリプトに切り替えたあと）。Gmail の 1 日の上限を超えたときの動き（失敗が続いて止まり、次の回に続きを送る）を本番で確かめる

## 段階 8（受付メール・リマインド、デプロイ、旧版の削除）

- **決まったこと**（2026-11-07、すべて案どおり）
  - 8-A（受付メールとリマインド）、8-B（デプロイの切り替え、コード分割）、8-C（旧版の削除と仕上げ）に分ける
  - 受付メールは常に送る。リマインドは開催前日の 18 時（日本時間）から。Variables の `REMINDER_HOUR`（0〜23）で変えられる
  - Firebase の Web 設定は、リポジトリの Variables（`FIREBASE_API_KEY`、`FIREBASE_AUTH_DOMAIN`、`FIREBASE_PROJECT_ID`、`FIREBASE_APP_ID`）に置く
  - 旧版のデータ（`events` とその申込、`config/admins`）は、手動で実行するワークフローで消す（`--dry-run` で件数を確かめられる）。旧版の申込の記録は消える
  - 旧版の最後のコミットにタグ `v1` を付ける。派生リポジトリには、PR の説明と `UPDATING.md` で移行の準備を伝える。デプロイを新版に切り替えるのは 8-B なので、タグは 8-B を main に入れる前（旧版として最後に動く `4e4406a`）に付ける
- **8-A でやったこと**
  - `scripts/next/lib/notify.ts`：承認の通知のあと、管理者のメールの前に、開始前の公開中のイベントの申込者へ送る。受付メールは `confirmedAt`、リマインドは `remindedAt` を申込に記録する（Actions だけが書く。キャンセルした人は申込が消えているので送らない）。リマインドの時間帯（前日の指定の時刻〜開催日の 0 時）は旧版と同じ。その時間帯に申し込んだ人には、受付メールとリマインドを続けて送る
  - 日本時間の計算と表示は `scripts/next/lib/time.ts`（旧版の `app/src/lib/time.ts` から必要な分を書き写した）
  - 文面は `confirmationMail`・`reminderMail`（イベント名、日時、会場、住所、詳細ページの URL、キャンセルの期限）。`--dry-run` では、イベントの内容で見本を出す（名前は伏せる）
  - 環境変数 `REMINDER_HOUR`（省略すると 18。範囲外ならエラーで止める）
  - テスト：送信の流れ 8 件、日本時間 9 件、文面 3 件を足した

- **8-B でやったこと**
  - `deploy.yml`：新版用に書き直した。Firestore のルールとインデックス（`firebase.next.json`）を反映してから、`web/` をビルドして Pages に公開する。`BASE_PATH` は `actions/configure-pages` の `base_path`、Firebase の Web 設定は Variables から `VITE_FIREBASE_*` で渡す。Secret の `FIREBASE_SERVICE_ACCOUNT` と 4 つの Variables のどれかがなければ、足りないものを名前で知らせて、何もしない。旧版の同期（`npm run sync`）はなくなった
  - `notify.yml`：`npm run notify:next` に切り替えた。`SITE_URL` は `configure-pages` の `base_url`。Variables の `SMTP_HOST`、`SMTP_PORT`、`REPLY_TO`、`REMINDER_HOUR` を渡す（空なら既定の値）。旧版の件数の補正と古い申込の削除はなくなった
  - `cleanup-old-data.yml`（Clean up old data）：手動で実行し、旧版のデータを消す（`npm run cleanup:old`、`scripts/next/cleanup-old.ts`）。`dry_run` が既定。旧版のイベントは `registrationCount` を持たないことで見分け、申込ごと消す。`config/admins` も消す。新版のデータには触らない（テスト 4 件）
  - 画面ごとのコード分割：トップと「見つかりません」以外のページを `React.lazy` で読み込み、`Layout` の `Suspense` で読み込み中を出す。最初に読み込む JS は 1,044KB → 917KB（`index` 239KB、Firebase の SDK 678KB）。Markdown の表示（約 83KB）は詳細画面だけで読む。警告の上限は 700KB にした（Firebase の SDK が分けられないため）。さらに小さくするなら `firebase/firestore/lite` に替える案があるが、ルールのテストの作りも変わるので見送った
  - 本番での確かめ（Firebase への実際のデプロイ、SMTP での送信）は、まだできていない

- **8-C でやったこと**
  - 旧版（`app/`、`site/`、旧 `scripts/`・`tests/`、旧ルール、`vitest` の旧設定）を消し、「next」の付いた名前を元に戻した（冒頭の注を参照）。Astro、`yaml`、`zod` の依存を外した
  - `npm run check` は、画面（`web/tsconfig.json`）と、スクリプトとテスト（ルートの `tsconfig.json`。新しく作った）の両方を型チェックする。CI は型チェック、単体テスト、ビルド、ルールとスクリプトのテストだけにした
  - README を新版の手順で書き直した（セットアップ、使い方、メール、Variables、運用、トラブル、開発者向け）。画面の写真（`docs/images/`）も新版で撮り直した
  - `UPDATING.md`：残すパスの説明を新版に合わせ、「旧版（v1）から移る」を足した（Variables の登録、切り替え、旧データの削除、グループの作成、旧版に留まるとき）
  - `update.yml`：旧版（`app/` がある）から新版への切り替えを含む PR には、移行の準備を促す注意を説明の先頭に入れる
  - タグ `v1`（`4e4406a`）は、この環境からは push できなかった（タグの push だけが接続を切られる）。GitHub の画面で付ける必要がある
- **段階 8 のあとに残っていること**
  - タグ `v1` を GitHub に付ける（のちに旧版は `v0` と呼ぶことにし、タグ `v0` を付けた）
  - 本番での確かめ：Firebase へのデプロイ、Pages への公開、ログイン（ポップアップ）、SMTP での送信、collectionGroup のインデックス
  - asugaku の移行（`UPDATING.md` の「旧版（v1）から移る」）
  - さらに軽くするなら、Firestore の軽量版（`firebase/firestore/lite`）に替える（ルールのテストの作りも変わる）

## 配信先を GitHub Pages に変えたこと（2026-11-06）

ほかのサイトと運用を揃えるため、Firebase Hosting をやめて GitHub Pages で配信する。

- Firebase の Web 設定：`/__/firebase/init.json`（Hosting 専用）は使えないので、ビルド時に `VITE_FIREBASE_API_KEY`、`VITE_FIREBASE_AUTH_DOMAIN`、`VITE_FIREBASE_PROJECT_ID`、`VITE_FIREBASE_APP_ID` で埋め込む（`web/src/lib/firebase.ts`）。ないまま本番用にビルドすると、開いたときにエラーになる
- サブパス：`BASE_PATH`（例：`/fireside`）を Vite の `base` と React Router の `basename` に使う。省略すると `/`
- 直接開いた URL：ビルドの最後に `index.html` を `404.html` に複製する（`web/vite.config.ts`）。ステータスは 404 になるが、画面は出る
- `firebase/firebase.json` から `hosting` を外し、main と同じ内容に戻した
- main の `deploy.yml` は `app/`（旧版）だけをビルドして公開する。そのため、新版を main に入れても、公開中のサイトは段階 8 まで旧版のまま
- **段階 8 でやること**：`deploy.yml` を新版用にする。`VITE_FIREBASE_*` の出どころ（設定ファイルかリポジトリの Variables か）、`BASE_PATH`（`actions/configure-pages` の `base_path`）、通知メールの `SITE_URL`（サブパスを含める）を決める。Firebase Authentication の承認済みドメインに `<ユーザー>.github.io`（または独自ドメイン）を足す手順を README に書く

## 派生リポジトリへの反映（2026-11-06）

テンプレートから作ったリポジトリ（例：`kwaka1208/asugaku`）に本体の更新を届ける仕組み。

- `.github/workflows/update.yml`（Update fireside）：派生リポジトリで、毎週月曜と手動で、元のリポジトリの本体を取り込む PR を作る。元のリポジトリ自身では動かない
- 残すのは `site/`、`.fireside-keep`（とそこに書いたパス）、`.fireside-version`（取り込んだ版の記録）。それ以外は元と同じにする。本体のパスを一覧で持たないので、`web/` のような新しいディレクトリにも追従する
- 派生リポジトリには、Secret `FIRESIDE_UPDATE_TOKEN`（fine-grained PAT。Contents・Pull requests・Workflows を Read and write）が要る。`GITHUB_TOKEN` では `.github/workflows/` の変更を push できず、作った PR で CI も動かないため
- 手順は `UPDATING.md`。手作業の手順も同じ方式に揃えた
- **注意**：main には作業中の新版（`web/` など）が入っている。派生リポジトリが取り込んでも、`deploy.yml` が旧版を公開する間は影響がない。段階 8 で `deploy.yml` を新版に切り替えると、取り込んだ時点で新版に移る。段階 8 では、派生リポジトリの移行手順（Firebase の設定、データ）を先に用意する

## 段階 4 の計画

4-A（画面）と 4-B（通知メール）は完了。

- **画面**：`/admin/applications`
  - 申し込みを申込日時の順に並べる（本名、ニックネーム、メールアドレス、理由、申込日時）
  - 1 件ごとに、役割の選択（参加者 / 管理者）、承認、削除のボタンを置く。「管理者」を選べるのは特権管理者だけ
  - 削除は確認してから行う。ブラウザの `confirm()` は使わず、画面の中で確かめる
  - 管理者以外は `/` に戻す。管理者用のナビゲーション（ヘッダーなど）を追加する
- **ルール**：申し込みの一覧（list クエリ）を管理者が読めることを、テストで確かめる。今のルールのままで通るはず
- **通知メール**：`scripts/next/` に新しく作る（Admin SDK を使う。旧版の `scripts/lib/smtp.ts` を参考に流用する）
  - 新しい申し込み → 管理者全員（`owner` と `admin`）に通知し、`applications` に `notifiedAt` を書く
  - 承認 → 本人に通知し、`members` に `welcomedAt` を書く。グループを作った特権管理者には送らない
  - `notifiedAt` が「ない」ドキュメントは `== null` のクエリで取れない。そのため、全件を読んでコードで絞り込む
  - サイトの URL は環境変数（例：`SITE_URL`）で渡す
  - テストは Firestore エミュレーターで行い、`--dry-run`（送らずに内容を表示する）を用意する
  - GitHub Actions のワークフローは段階 8 で作る
- **決まったこと**
  - メールの文面はコードに書く（テンプレートファイルは作らない）
  - 返信先（Reply-To）は環境変数 `REPLY_TO` で指定する
  - SMTP は環境変数 `SMTP_USER`、`SMTP_PASSWORD`、`SMTP_HOST`（既定 `smtp.gmail.com`）、`SMTP_PORT`（既定 465）。差出人名は `group/profile` のグループ名
  - 旧版の `scripts/lib/smtp.ts` は `site/config.yml` に依存するので、import せず書き写して流用する
- **4-B の仕様**（`npm run notify:next`、`--dry-run` で送らずに内容を表示する）
  - 環境変数：`SITE_URL`、`SMTP_USER`、`SMTP_PASSWORD` は必須。`SMTP_HOST` の既定は `smtp.gmail.com`、`SMTP_PORT` の既定は 465。`REPLY_TO` は省略できる
  - 接続先：`FIRESTORE_EMULATOR_HOST` があれば `demo-fireside`、なければ `GOOGLE_CLOUD_PROJECT`
  - 申し込みの通知：その回の新しい申し込みをまとめて、管理者（`owner` と `admin`）1 人につき 1 通送る。1 人にでも届けば `notifiedAt` を書く
  - 承認の通知：`welcomedAt` がなく、`role != 'owner'` のメンバーに送る
  - 送信：3 回続けて失敗したら止める。失敗があれば終了コード 1 で終わる。ログには名前やメールアドレスを出さない
  - テスト：文面は `tests/next/unit/messages.test.ts`、送信の流れは `tests/next/notify/`（`npm run test:next-rules` に含まれる）
- **段階 8 でやること（4-B から）**
  - ワークフロー（`notify.yml`）に上の環境変数を渡す
  - 最初に本番で動かすと、`welcomedAt` がない既存メンバー全員に承認の通知が届く。本番ではまだ誰も承認されていないので問題はないが、念のため確かめる

## 開発環境のメモ

- ルールは `firebase/firestore.rules`、インデックスは `firebase/firestore.indexes.json`、エミュレーターの設定は `firebase/firebase.json`（Auth は 9199、Firestore は 8180）
- CI（`ci.yml`）は、型チェック（`npm run check`）、単体テスト、ビルド、ルールとスクリプトのテスト（`npm run test:rules`）を実行する
- テストの置き場所
  - ルール：`tests/rules/`（`npm run test:rules`）
  - スクリプト（通知メール、旧データの削除）：`tests/notify/`（`npm run test:rules` に含まれる）
  - 単体：`tests/unit/`（`npm test`）
- 型チェック：`npm run check`（画面は `web/tsconfig.json`、スクリプトとテストはルートの `tsconfig.json`）
- 画面の確認：`npm run emulators` と `npx vite --config web/vite.config.ts --port 5179` を起動する
  - エミュレーターのデータを消すとき：`curl -X DELETE "http://127.0.0.1:8180/emulator/v1/projects/demo-fireside/databases/(default)/documents"`
  - スクリーンショットで日時を確かめるときは、ブラウザを日本時間にする（Playwright なら `timezoneId: 'Asia/Tokyo'`）
- この端末では `java` に PATH が通っていない。エミュレーターを使うコマンドの前に `export PATH="/opt/homebrew/opt/openjdk@21/bin:$PATH"` を付ける
- ポート 8080 では、利用者が旧版のエミュレーターを動かしていることがある。止めたり、データを消したりしない
- Chrome での確認：ログインのポップアップは別ウィンドウで開くため、拡張機能からは操作できない。ページ上の JavaScript で、エミュレーターのテスト用アカウントでログインする

  ```js
  const src = await fetch('/src/lib/firebase.ts').then(r => r.text());
  const authUrl = src.match(/from "([^"]*firebase_auth[^"]*)"/)[1];
  const fb = await import('/src/lib/firebase.ts');
  const a = await import(authUrl);
  await a.signInWithCredential(fb.auth, a.GoogleAuthProvider.credential(
    JSON.stringify({ sub: 'alice-1', email: 'alice@example.com', email_verified: true, name: '山田 花子' })));
  ```

  ページを移動すると、この関数は消える。移動するたびに実行し直す
- Auth エミュレーターでは、`sub` に何を渡しても uid は別に振られる。テストでメンバーを REST などで用意するときは、ログインしたあとに `cred.user.uid` を取り出して、その uid で作る

## オンラインのイベント

- `events/{id}` に `online`（bool）を足した。オンラインのときは、会場（`venue`）は「オンライン」、住所は空（ルールで確かめる）。`online` がない古いイベントは、会場で開くものとして扱う
- 接続先は、イベントの本体とは別の `events/{id}/private/online`（項目は `access`、1〜1000 文字）に置く。本体はメンバー全員が読めるので、申し込んだ人と管理者だけが読めるようにするため。書けるのは管理者だけ
- 画面：作成・編集で「オンラインで開く」を選ぶと、会場は「オンライン」でグレーアウトし、接続先の入力が使えるようになる。イベントの本体と接続先は、同じバッチで書く（会場に戻すか接続先を空にすると、接続先のドキュメントを消す。イベントを削除するときも一緒に消す）
- 詳細ページ：申し込んだ人と管理者には接続先を表示する（URL はリンクにする）。ほかの人には「申し込んだ人だけに表示します」と出す
- メール：受付メールとリマインドに接続先を載せる。メンバー全員へのお知らせには載せない。`--dry-run` の見本では、Actions のログに残らないよう接続先を伏せる

## データの書き出しと取り込み

- 特権管理者が `/admin/data`（設定から入る）で、全データを JSON 1 つに書き出し、取り込む（置き換え）。別のサイトへの引っ越しにも使う。設計は `docs/design.md` の「データの書き出しと取り込み」
- 取り込みの間は `group/import` を置き、その間だけ特権管理者にほとんどの書き換えを許す。毎時の Actions は送らない
- 別のサイトから来たメンバーは、初めてログインしたときに、メールアドレスで元の `members` を見つけて新しい uid に移す（`relinks`）。申込と掲示板の書き込みも移す
- 確かめたこと：ルールのテスト（`tests/rules/dataTransfer.test.ts`）、単体テスト（`tests/unit/dataFile.test.ts`）、エミュレーターと Playwright で、書き出し → uid の違うサイトに取り込み → 参加者が初めてログインして申込・自己紹介・話題がつながるまで

## 掲示板のオン・オフ、ヘルプのスクリーンショット、v1.0

- 掲示板を使うかどうかを、管理者が設定で切り替えられるようにした（`group/profile` の `boardEnabled`）。使わないときは、ルールでメンバーの読み書きを止め、画面はメニューから外して `/board` を「ページが見つかりません」にする（`RequireBoard`）。書き込みは残す
- ヘルプページにスクリーンショットを入れた（`web/src/assets/help/`）。撮り直すときは `npm run help:screenshots`（`scripts/help-screenshots.ts`。エミュレーターに見本のデータを入れ、スマホの幅で撮る。`playwright-core` を使い、ブラウザは Chrome か `CHROMIUM_PATH`）
- 版を `v1.0` にした。版はメジャーとマイナーの 2 つの数字で表し、フッターに出す（`package.json` の `version` から、ビルドのときに埋め込む）。タグとリリースも `v1.0` の形で付ける。作り直す前の旧版は `v0` と呼ぶことにした（これまでの文書の「旧版（v1）」を直した）

## グループの説明の Markdown、v1.1

- グループの説明を Markdown で書けるようにした。トップページでは、イベントの本文と同じ `Markdown` コンポーネント（marked と DOMPurify）で表示する。設定とグループ作成の入力欄、管理者向けのヘルプ、README に書けることを足した
- イベントの本文は、もとから Markdown で書ける
- OGP の説明（`og:description`）は、Markdown を HTML にしてからタグを外した文にする（`scripts/lib/ogp.ts` の `markdownToText`）。`##` や `**` が SNS にそのまま出ないように
- Markdown で書く欄（イベントの本文、グループの説明）に、「書く」と「プレビュー」の切り替えを付けた（`TextField` の `markdown`）。プレビューは、表示する画面と同じ `Markdown` コンポーネントで出す
- 版を `v1.1` にした
- 確かめたこと：単体テスト（`tests/unit/ogp.test.ts`）、エミュレーターと Playwright で、見出し・強調・リンク・箇条書きを入れた説明がトップページに表示されること

## 申込と掲示板の通知、新着のバッジ、v1.2

- イベントへの申込と、掲示板の新しい話題・返信を、毎時の Actions が管理者全員にメールで知らせるようにした（その回の分をまとめて 1 通。自分の分は載せない）。どこまで送ったかは `group/notify` に日時で覚え、初めての回は送らずにその時から数える。実行の直前 1 分の分は次の回に回す
- メニューに新着の件数を出すようにした（掲示板はメンバー全員、参加申し込みとイベント管理は管理者）。どこまで見たかはブラウザ（localStorage）に覚える。設計は `docs/design.md` の「新着の知らせ（画面）」
- 管理者が `registrations` を collectionGroup で読めるよう、ルールとインデックス（`createdAt` の COLLECTION_GROUP）を足した
- 版を `v1.2` にした
- どこまで見たかを、ブラウザ（localStorage）ではなく Firestore の `notices/{uid}` に覚えるように変えた。端末をまたいで同じ数を出すため
- 確かめたこと：通知のテスト（`tests/notify/notify.test.ts`）、ルールのテスト、単体テスト（`tests/unit/notices.test.ts`）、`notices` のルールと読み書きのテスト（`tests/rules/notices.test.ts`）、エミュレーターと Playwright で、バッジの表示（広い画面とスマホのドロワー）と、一覧を開くと数が消えること

## 申込のコメント、v1.3

- イベントに申し込むときに、コメント（任意、200 文字まで）を書けるようにした。`registrations` の `comment`。空なら書かない。あとから直すことはできない（キャンセルして申し込み直す）
- コメントは、管理者の申込者の一覧、「イベントへの新しい申込」のメール、本人のイベントの画面に出す
- 版を `v1.3` にした
- 確かめたこと：ルールのテスト（`tests/rules/registrations.test.ts`）、通知のテスト、エミュレーターと Playwright で、コメントを書いて申し込み、申込者の一覧に出ること

## 出欠と出席状況、v1.4

- イベントの申込者の一覧で、管理者がひとりずつ出席・欠席を付けられるようにした（`registrations` の `attended`）
- 出席状況の画面（`/admin/attendance`）を足した。開始日時を過ぎたイベントの出欠を、メンバーごと・イベントごとに集計し、期間で絞り込める。メンバーごと・イベントごと・出欠の一覧の 3 つを CSV でダウンロードできる
- 版を `v1.4` にした
- 確かめたこと：ルールのテスト（出欠を付けられるのは管理者だけ、真偽値だけ）、単体テスト（`tests/unit/attendance.test.ts`。集計、期間、CSV の書き方）、エミュレーターと Playwright で、出欠を付けて集計に出ることと、CSV のダウンロード

## 参加者の一覧、v1.5

- イベントの画面に参加者の一覧を足した。メンバー全員が、申し込んだ人のニックネーム、プロフィール画像、コメントを見られる。本名とメールアドレスは見せない
- 申込（`registrations`）は本人と管理者しか読めないので、見せてよいものだけを `events/{id}/attendees/{uid}` に写す。申込・キャンセル・名前の変更と同じ書き込みで作り・消し・直す
- 毎時の Actions が、ずれた参加者の一覧をそろえる（この機能より前の申込、新しい uid への引き継ぎ、名前の違い）。初めての回はすべてのイベント、そのあとは開始前のイベントだけ
- はじめは、v1.4 までに書かれたコメントを（「管理者だけが読める」と案内していたため）参加者の一覧に写さなかった。利用者の判断で、前のコメントも写すことにした。写さずに足した分は、画面と Actions が申込にそろえる（Actions は `FULL_SYNC_FIELD` を変えて、もう一度すべてのイベントをそろえる）
- データの書き出し・取り込みに `attendees` を足した
- 版を `v1.5` にした
- 公開したあと、毎時の Actions がしばらく動かず、前からの申込（特権管理者の分など）が一覧に出ないままになった。画面でも足すようにした：本人がイベントの画面を開くと自分の分を、管理者が開くと全員の分を（`useHealAttendees`）
- 確かめたこと：ルールのテスト（`tests/rules/registrations.test.ts`）、そろえる処理のテスト（`tests/notify/attendees.test.ts`）、エミュレーターと Playwright で、ほかのメンバーの画面に参加者とコメントが出ること

## 後回しにしていること

- ポップアップでのログインは、利用者が手元で確かめる必要がある（拡張機能からは操作できないため）
- 旧版のヘルプページの変更は `main` の `git stash` に退避してある（名前は「help page (before redesign)」）
