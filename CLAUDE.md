# asugaku

このリポジトリは、fireside（[kwaka1208/fireside](https://github.com/kwaka1208/fireside)）のテンプレートから作ったサイトです。本体の更新は、Actions の「Update fireside」で取り込みます（[UPDATING.md](UPDATING.md)）。

## 変更の順番

- 機能や文書の変更は、先に fireside 本体に入れる。asugaku には、Actions の「Update fireside」で取り込む
- asugaku で直接変えてよいのは、`custom/` と、`.fireside-keep` に書いたファイルだけ。それ以外は、次の「Update fireside」で fireside の内容に置き換わる

## Claude に任せていること

- fireside の変更は、指示がなくても、fireside から作ったリポジトリ（下の表）すべてに取り込む。入れたくないリポジトリがあるときだけ、その旨の指示がある
- 進め方：fireside で作業ブランチを作って PR を出し、CI が通ったらマージする。そのあと、表のリポジトリそれぞれで Actions「Update fireside」を手動で実行し、できた PR（`fireside-update`）の差分と CI を確かめてマージする
- fireside と表のリポジトリで、PR のマージまで Claude が行ってよい
- 1 つでも取り込みを忘れると、そのリポジトリだけ版が遅れる。最後に、表のリポジトリすべての `.fireside-version` が fireside の `main` と同じコミットを指しているかを確かめる

| リポジトリ | 備考 |
|---|---|
| [kwaka1208/asugaku](https://github.com/kwaka1208/asugaku) | このリポジトリ |
| [kwaka1208/guild-fireside](https://github.com/kwaka1208/guild-fireside) | 独自ドメイン（`CNAME`） |
| [kwaka1208/fireside-users](https://github.com/kwaka1208/fireside-users) | |

fireside から新しくリポジトリを作ったら、この表に 1 行足す。
