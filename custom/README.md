# custom/

グループごとのファイルを置くフォルダです。本体を更新しても、このフォルダの中は変わりません。

| ファイル | 用途 |
|---|---|
| `ogp.png`（または `ogp.jpg`） | SNS でリンクを共有したときに出す画像。1200×630 ピクセルがおすすめです |
| `ogp.svg` | `ogp.png` の元データ（公開はしない）。画像を直すときはこれを直して、PNG に書き出し直す |
| `favicon.svg` | ブラウザのタブのアイコン |
| `favicon.png` | ホーム画面に追加したときのアイコン（512×512） |
| `favicon-touch.svg` | `favicon.png` の元データ（公開はしない）。Chrome などで開いて PNG に書き出す |

置き方と、URL で指定するやり方は、[メールと運用](../docs/operations.md)の「SNS での見え方（OGP）」を見てください。

## OGP 画像を直すとき

`ogp.png` は `ogp.svg` から書き出しています。PNG を直接書き換えず、SVG の文言や色を直してから書き出してください。

1. 書体の [Zen Maru Gothic](https://fonts.google.com/specimen/Zen+Maru+Gothic)（Google Fonts）を入れておきます。
2. `ogp.svg` を Chrome で開き、1200×630 ピクセルで撮ります。たとえば次のコマンドです（Mac の場合）。

   ```
   "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless --screenshot=ogp.png --window-size=1200,630 --hide-scrollbars ogp.svg
   ```

3. 書き出した `ogp.png` を開いて、文字のはみ出しや書体の置き換わりがないかを確かめます。

SNS は画像をしばらく覚えているので、差し替えてもすぐには新しい画像にならないことがあります。
