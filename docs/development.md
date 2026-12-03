# 開発者向け

[← fireside の README に戻る](../README.md)

Node.js 22.12 以上が必要です。Firestore エミュレーターを使うテストと開発サーバーには、Java 21 以上も必要です。

```bash
npm install
```

| コマンド | 内容 |
|---|---|
| `npm run emulators` | Auth と Firestore のエミュレーターを起動する（Auth は 9199、Firestore は 8180） |
| `npm run dev` | 開発サーバーを起動する。エミュレーターにつなぐ |
| `npm run build` | 画面をビルドする（`web/dist`） |
| `npm run check` | 型チェック（画面、スクリプト、テスト） |
| `npm test` | 単体テスト |
| `npm run test:rules` | ルールとスクリプトのテスト、Firestore の軽量版での画面の読み書きのテスト（エミュレーターの中で実行する） |
| `npm run notify -- --dry-run` | 通知メールを、送らずに予定だけ出す（`SITE_URL` が必要） |
| `npm run help:screenshots` | ヘルプページのスクリーンショットを撮り直す（エミュレーターと `npx vite --config web/vite.config.ts --port 5179` を起動しておく。エミュレーターのデータは消える。Chrome を使う） |

画面をエミュレーターで動かすには、端末を 2 つ使います。

```bash
npm run emulators
```

```bash
npm run dev
```

通知メールを手元で試すとき：

```bash
FIRESTORE_EMULATOR_HOST=127.0.0.1:8180 SITE_URL=https://example.github.io/events npm run notify -- --dry-run
```

画面は、Firestore の軽量版（`firebase/firestore/lite`）でビルドします（`web/vite.config.ts`）。ソースでは `firebase/firestore` から読み込みます。軽量版には、リアルタイムの購読（`onSnapshot`）やオフラインのキャッシュがありません。使うとビルドが止まります。

ディレクトリの構成：

| パス | 中身 |
|---|---|
| `web/` | 画面（Vite + React + React Router + TanStack Query） |
| `firebase/` | Firestore のセキュリティルールとインデックス、エミュレーターの設定 |
| `scripts/` | Actions から動かすスクリプト（メールの送信、旧版のデータの削除） |
| `tests/` | テスト（`unit/` は単体、`rules/` はルール、`notify/` はスクリプト、`lite/` は Firestore の軽量版） |
| `docs/` | 利用者向けの文書（`setup.md`・`usage.md`・`operations.md`・この `development.md`）、設計（`design.md`）、作業の記録（`progress.md`） |
| `.github/workflows/` | CI、Deploy、Notify、Update fireside、Clean up old data |
