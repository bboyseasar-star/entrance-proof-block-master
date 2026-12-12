# 依存関係

|名称|指定方法|用途|ライセンス・配布元・通信先|
|---|---|---|---|
|BIZ UDPGothic|Google Fonts|文字表示|OFL-1.1、[公式配布元](https://github.com/googlefonts/morisawa-biz-ud-gothic)、`fonts.googleapis.com`および`fonts.gstatic.com`へ接続|
|Outfit|Google Fonts|文字表示|OFL-1.1、[Google Fonts配布元](https://github.com/google/fonts/tree/main/ofl/outfit)、`fonts.googleapis.com`および`fonts.gstatic.com`へ接続|

Webフォントの読込時には、配信元へIPアドレス、User-Agent、Referer等の通常のアクセス情報が送信されます。学習履歴・答案を送る独自通信はありません。フォントが読めないときは、端末にある日本語フォントで表示します（動作には影響しません）。

MathLive・MathJax・紙吹雪の外部部品・DragDropTouch は使いません。ドラッグは Pointer Events で自作し、紙吹雪は CSS だけで作っています。追加のnpm依存・画像・音声・外部APIはありません。図はプログラムで描くSVGです。

読み込み順: `domain-model.js` → `questions.js` → `domain-renderer.js` → `domain-judge.js` → `proof-board.js` → `modal-dialog.js` → `main.js`（すべて `body` の末尾）。

## 同梱している自作ファイル

|ファイル|用途|ライセンス|
|---|---|---|
|`domain-model.js`|点・辺・角の正規化、根拠・条件の言い方|MIT（LICENSE。作者が権利を有する独自プログラム）|
|`questions.js`|seed・出題計画・問題の型・ヒント・完成した証明|MIT（同上）|
|`domain-renderer.js`|図（SVG）とカードの文|MIT（同上）|
|`domain-judge.js`|証明の判定|MIT（同上）|
|`proof-board.js`|ドラッグ・タップ・キーボードの操作|MIT（同上）|
|`main.js`|画面と保存|MIT（同上）|
|`modal-dialog.js`|画面の真ん中に出す確認のモーダル（ブラウザ標準の確認ダイアログの代わり）|MIT（同上）|

`tests/` は開発用の検査で、公開しません。
