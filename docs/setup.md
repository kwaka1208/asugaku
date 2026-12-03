# セットアップ

[← fireside の README に戻る](../README.md)

## はじめる前に

次のものを用意してください。

- GitHub のアカウント
- Google アカウント（Firebase とメール送信に使います。グループ用のアカウントを作ると、個人のアカウントと分けられて便利です）

GitHub と Firebase の画面で設定できれば、セットアップできます。手元のパソコンにツールを入れる必要はありません。

全体で 30 分〜1 時間ほどかかります。順番に進めてください。

### 1. テンプレートからリポジトリを作る

1. [kwaka1208/fireside](https://github.com/kwaka1208/fireside) を開き、右上の **Use this template** → **Create a new repository** を選びます。
2. リポジトリ名（例：`events`）を入れ、**Public** を選びます。
3. **Choose hash algorithm** があるときは、**SHA-1** を選びます（既定のまま）。SHA-256 を選ぶと、作るときに「We were unable to clone kwaka1208/fireside's contents」と出て失敗します。fireside は SHA-1 のリポジトリで、Git は SHA-1 と SHA-256 のリポジトリのあいだで中身をやり取りできないためです。作れたとしても、本体の更新（[本体を更新する](../README.md#本体を更新する)）を取り込めません。
4. **Create repository** を押して作成します。

> [!NOTE]
> 「Fork」ではなく「Use this template」を使ってください。フォークしたリポジトリでは、Actions が最初は動きません。
>
> 無料のプランで GitHub Pages を使うには、リポジトリを Public にする必要があります。メンバーの名前やメールアドレスなどはリポジトリには入らず、Firebase にだけ保存されます。

サイトの URL は `https://ユーザー名.github.io/リポジトリ名/` になります。

### 2. Firebase のプロジェクトを作る

1. [Firebase コンソール](https://console.firebase.google.com/)で **プロジェクトを作成** します。Google アナリティクスは不要です。
2. **セキュリティ** → **Authentication** を開いて **始める** を押し、**ログイン方法** タブで **Google** を有効にします。
3. **Firestore Database** を開いて **データベースの作成** を押します。
   - ロケーションは **asia-northeast1（東京）** などを選びます。あとから変えられません。
   - モードは **本番環境モード** を選びます。ルールは Deploy のときに自動で設定されます。

> [!IMPORTANT]
> データベースは、必ずこの手順で先に作ってください。作らないまま Deploy が動くと、データベースが米国（`nam5`）に作られてしまいます。

4. プロジェクトの概要の下の歯車（**プロジェクトの設定**）→ **全般** の下にある **マイアプリ** で、ウェブアプリ（`</>` のアイコン）を追加します。Firebase Hosting の設定は不要です。
5. 表示された `firebaseConfig` の `apiKey`・`authDomain`・`projectId`・`appId` の 4 つを控えておきます（手順 6 で使います）。これらは公開してよい値です。

### 3. ログインを許可するドメインを登録する

**Authentication** → **設定** → **承認済みドメイン** に、`ユーザー名.github.io` を追加します。独自ドメインを使う場合は、そのドメインも追加します。

これを忘れると、ログインのポップアップがすぐに閉じてしまいます。

### 4. サービスアカウントを作る

GitHub Actions が Firestore を読み書きするための鍵を作ります。

1. [Google Cloud コンソールの IAM → サービスアカウント](https://console.cloud.google.com/iam-admin/serviceaccounts)を開き、上部で手順 2 のプロジェクトを選びます。
2. **サービスアカウントを作成** を押し、名前（例：`fireside-actions`）を入れます。
3. 次の 4 つのロールを付けて作成します。

| ロール | 用途 |
|---|---|
| Firebase ルール管理者（`roles/firebaserules.admin`） | セキュリティルールのデプロイ |
| Cloud Datastore インデックス管理者（`roles/datastore.indexAdmin`） | インデックスのデプロイ |
| Cloud Datastore ユーザー（`roles/datastore.user`） | メールの送信と、送ったことの記録 |
| Service Usage コンシューマー（`roles/serviceusage.serviceUsageConsumer`） | Firestore の API が有効か確かめる |

4. 作成したサービスアカウントを開き、**鍵** タブ → **キーを追加** → **新しい鍵を作成** → **JSON** を選びます。JSON ファイルがダウンロードされます。

> [!WARNING]
> この JSON ファイルは、Firestore のすべてのデータを読み書きできる鍵です。リポジトリにコミットしたり、人に送ったりしないでください。手順 6 で GitHub に登録したら、パソコンから削除してかまいません。

> [!NOTE]
> Deploy が権限のエラー（`PERMISSION_DENIED` や `does not have ... permission`）で止まった場合は、エラーに出ている権限名（例：`firebaserules.releases.create`）を含むロールを追加してください。

### 5. Gmail のアプリパスワードを作る

メールは Gmail から送ります。送信に使う Google アカウントで、次の 2 つを行います。

1. [2 段階認証プロセス](https://myaccount.google.com/signinoptions/twosv)を有効にします。
2. [アプリパスワード](https://myaccount.google.com/apppasswords)を開き、名前（例：`fireside`）を入れて作成します。表示された 16 文字のパスワードを控えます。

### 6. GitHub に Secrets と Variables を登録する

リポジトリの **Settings** → **Secrets and variables** → **Actions** を開きます。

**Secrets** タブ → **New repository secret** で、次の 3 つを登録します。

| 名前 | 中身 |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT` | 手順 4 の JSON ファイルの中身を、そのまますべて貼り付けます |
| `SMTP_USER` | 送信に使う Google アカウントのメールアドレス（ログインに使うアドレス。エイリアスではなく、こちらを入れます） |
| `SMTP_PASSWORD` | 手順 5 のアプリパスワード（空白は除いてもそのままでもかまいません） |

**Variables** タブ → **New repository variable** で、手順 2 で控えた 4 つを登録します。

| 名前 | 中身（例） |
|---|---|
| `FIREBASE_API_KEY` | `AIza...` |
| `FIREBASE_AUTH_DOMAIN` | `your-project.firebaseapp.com` |
| `FIREBASE_PROJECT_ID` | `your-project` |
| `FIREBASE_APP_ID` | `1:1234567890:web:abcdef` |

これらがそろうまで、Deploy は何もせずに終わり、足りないものの名前をログに出します。Notify も、`FIREBASE_SERVICE_ACCOUNT` を登録するまでは何もしません（失敗の通知は届きません）。返信先やリマインドの時刻などは、[設定（Variables）](operations.md#設定variables)で変えられます。

### 7. GitHub Pages を有効にする

**Settings** → **Pages** で、**Source** を **GitHub Actions** にします。

### 8. デプロイする

**Actions** → **Deploy** → **Run workflow** を押します（このあとは `main` への push のたびに自動で動きます）。緑のチェックが付いたら、サイトの URL を開いてください。

### 9. グループを作る

サイトを開くと「グループはまだありません」と表示されます。**グループを作成** を押し、特権管理者になる人の Google アカウントでログインして、次の項目を入れます。

- グループ名、グループの説明、トップページに出す管理者の名前
- 自分の名前（本名）とニックネーム

グループは 1 つしか作れません。最初にグループを作った人が特権管理者になります。グループ名などは、あとから **設定** の画面で変えられます。グループの説明は、イベントの本文と同じように Markdown で書けます（見出しは `##`、箇条書きは `-` など）。**プレビュー** で表示を確かめられます。

初めてデプロイした直後は、Firestore のインデックスの準備に数分かかります。そのあいだは、グループを作ったあとの画面に「サイトの準備をしています」と出ます。準備ができると自動で表示が切り替わるので、そのまま待ってください。

### 10. 動作を確かめる

1. 別の Google アカウントでサイトを開いてログインし、**参加を申し込む** から申し込みます。
2. 特権管理者のアカウントで **参加申し込み** を開き、申し込みを承認します。
3. **イベント管理** → **新しいイベントを作る** で、イベントを作って公開します。
4. 承認したアカウントでイベントを開き、申し込みます。
5. **Actions** → **Notify** → **Run workflow** を開きます。**dry_run** にチェックが入ったまま実行すると、メールは送らずに、送る予定の件数と文面の見本をログに出します。
6. 問題がなければ、次の定期実行でメールが届きます。すぐに確かめたいときは、[すぐに送る](operations.md#すぐに送る)の手順で実行します。
