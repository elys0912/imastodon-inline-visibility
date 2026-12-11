# imastodon 公開範囲・引用ワンクリック切り替え

imastodon.net（Mastodon 5 系）の投稿欄で、公開範囲のメニューや引用の設定（歯車）メニューを開かずに、並んだアイコンボタンをワンクリックするだけで公開範囲と引用範囲を切り替えられるようにする Tampermonkey 用ユーザースクリプトです。

4.0.0 から Mastodon 5 系の投稿欄だけに対応しています。Mastodon 4.5 系の投稿欄（「公開範囲と引用」ダイアログ）には 3.2.0 が対応しています。

## インストール

1. ブラウザに [Tampermonkey](https://www.tampermonkey.net/) を入れる（Firefox 版を想定）
2. [imastodon-inline-visibility.user.js（最新のリリース）](https://github.com/elys0912/imastodon-inline-visibility/releases/latest/download/imastodon-inline-visibility.user.js) を開く
3. Tampermonkey のインストール画面が出るので「インストール」

### Firefox アドオンとして入れる

4.0.0 から、Tampermonkey なしで使える Firefox アドオン版もあります（Firefox 140 以降）。

1. [最新のリリース](https://github.com/elys0912/imastodon-inline-visibility/releases/latest)の添付ファイルから `imastodon-inline-visibility-X.Y.Z.xpi` を開く
2. Firefox の確認が出るので「追加」

新しい版は自動で更新されます。ユーザースクリプト版と両方を入れると同じ処理が 2 回動くので、どちらか一方だけを入れてください。

### 3.1.0 以前を入れている方へ

3.2.0 から、配布元を main ブランチから [Releases](https://github.com/elys0912/imastodon-inline-visibility/releases) に変えました。3.2.0 への自動更新で、更新の確認先も Releases に切り替わります。

Tampermonkey のダッシュボードでこのスクリプトの版が 3.2.0 にならない場合や、スクリプトの設定にある更新の確認先の URL が `raw.githubusercontent.com` のままの場合は、上の手順で 1 回だけ入れ直してください。設定と動作は変わりません。

## 機能

- 投稿欄の公開範囲メニューと設定（歯車）メニューを、2つのボタン列に置き換え（ボタン列が 1 段目、お気に入りタグと言語が 2 段目）
  - 公開範囲：公開 / 検索非表示 / フォロワー / DM
  - 引用できるユーザー：誰でも / フォロワー / 自分のみ
- 選択中のボタンだけ名前を表示し、それ以外はアイコンのみ（マウスを乗せると本家と同じ言い方の説明を表示）
- DM（非公開メッセージ）の間もボタン列を表示し、ワンクリックで戻せる
- 見た目は本家のボタンと同じ色の変数を使うため、テーマの色に追従
- ←→↑↓キーで選択を切り替え可能
- 返信時などに公開範囲が自動で変わった場合もボタンに反映
- 本家と同じ制限を適用
  - フォロワー／DM では引用範囲は「自分のみ」で固定
  - 編集中は公開範囲を変更不可
  - 非公開投稿の自己引用では公開系を選択不可
- 引用中は「DM」を選択不可（本家の引用→リンク変換処理を再現しないため）

## 変更履歴

[CHANGELOG.md](CHANGELOG.md)（3.1.0 から [Releases](https://github.com/elys0912/imastodon-inline-visibility/releases) にも載せています）

## 仕組み

React の内部から Redux ストアを取得し、本家の公開範囲ボタンと同じアクション（`compose/visibility_change`、`compose/setQuotePolicy`）を直接 dispatch しています。切り替えはブラウザの中だけで完結し、imastodon.net のサーバーへの通信はしません（通信の手段を使っていないことを、テストでソースを検査して確かめています）。投稿欄と、隠す本家のメニューは、本家の CSS Modules の class 名（`_feat_compose__toolbar` など。本家のファイルの置き場から決まる名前）と、class の付いた要素の中での位置で見分けます。本家のメニューはボタン列のある投稿欄の中だけ CSS で隠します。見分けられないときはボタン列を出さず、本家のメニューのままにします（コンソールに `[tm-vis]` の警告を 1 回出します）。ページの監視は要素が追加されたときだけ投稿欄を探し、ストアの購読は投稿欄の状態が変わったとき（引用中は引用元の投稿の変化も）だけ値を読みます。imastodon.net のソース（[imas/mastodon](https://github.com/imas/mastodon) の imastodon ブランチ。2026-12-12 のタグ imastodon-20261212 を参照）に基づいているため、サーバー側のアップデートで動かなくなる可能性があります。ストアの状態を読めなくなった場合や、公開範囲・引用の値がボタンのどれにも当たらない場合は、本家の操作を妨げないよう、その場でストアの購読とページの監視をやめ、追加したボタン列を外して本家のメニューに戻します（ブラウザのコンソールに `[tm-vis]` の警告を出します）。再び使うにはページを再読み込みします。

## 開発

```sh
node --check imastodon-inline-visibility.user.js   # 構文の検査
node --test                                         # 判定のテスト（test/）。依存パッケージなし
```

配布は Releases の添付ファイル。`@updateURL` と `@downloadURL` は `releases/latest/download/imastodon-inline-visibility.user.js`（最新のリリースの添付）を指す。

Firefox アドオン版は、同じ .user.js を content script としてページの JavaScript と同じ世界（`"world": "MAIN"`）で動かす。AMO の unlisted で署名し、.xpi を Releases に添付する。アドオンの更新の確認先（`update_url`）は main の `addon/updates.json` で、各版の .xpi の URL が載っている。

```sh
node scripts/build-addon.mjs                                  # dist/addon/ に組み立てる
npx web-ext lint --self-hosted --source-dir dist/addon        # アドオンの検査（自分で配るので --self-hosted）
```

組み立ては、`@version`・`addon/manifest.json` の version・`addon/updates.json` の最新の version がそろっていないと止まる。手元で試すときは、Firefox の `about:debugging` で `dist/addon/manifest.json` を一時的に読み込む。

版を出す手順：

1. `@version`、CHANGELOG.md、`addon/manifest.json` の version を上げ、`addon/updates.json` に新しい版（.xpi は `releases/download/vX.Y.Z/imastodon-inline-visibility-X.Y.Z.xpi`）を足す。上の検査を通して PR を出す
2. 実際の imastodon.net で動作を確かめる
3. PR のブランチで組み立て、`npx web-ext sign --source-dir dist/addon --channel unlisted` で署名を受ける（AMO の API キーが要る）
4. PR をマージし、`gh release create vX.Y.Z imastodon-inline-visibility.user.js imastodon-inline-visibility-X.Y.Z.xpi --title vX.Y.Z --notes-file <CHANGELOG の該当の節>` でリリースを作る。.xpi は署名済みのものを上の名前に変えて添付する。添付した時点で全利用者への配布になる。マージからリリースまでの間は、アドオンの更新の確認が失敗する（次の確認で取り直す）

3.1.0 以前の利用者は、自動更新で main の 3.2.0 を受け取るまで main の raw を見ている。main の .user.js は消さない。

test/ は、制限の判定（restrictions）、通信しないこと（no-network）、本家のメニューの見分け方と投稿欄の走査の判定（detection）、ストアの値を読み直す判定（sync）。DOM やストアに触れる部分は、配布の前に実際の imastodon.net で確かめる。

## ライセンス

MIT License（[LICENSE](LICENSE)）

アイコンには Google の [Material Symbols](https://github.com/google/material-design-icons)（Apache License 2.0）を使用しています。詳細は [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) を参照してください。

配布する `.user.js` は、スクリプト本体（MIT）とアイコンのパスデータ（Apache-2.0）を含むため、`@license` を `MIT AND Apache-2.0` としています。
