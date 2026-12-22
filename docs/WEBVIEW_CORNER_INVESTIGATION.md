# Windows WebView 下隅の調査と修繕案

調査日: 2026-12-20。以下は修正前の実装を対象とした調査記録。

その後の対応: ユーザーの指定により、後付けの穴ではなく最初から透明な shell に変更した。
`sceneForeground.js` は削除し、`AppFrameBackground` が外枠・角・DOM 所有領域の背景だけを描く。
native ページを表示できた領域には背景を描かず、native 側の丸い visual clip は使わない。角丸の入力判定は保持する。
以下の推奨案と旧ファイルへの参照は検討時点の記録であり、現在の構成は `WEBVIEW_WINDOWS_INTEGRATION.md` を参照。

## 結論

黒い角を作る描画の空白が、React と native WebView のマスクの不一致によって生じている。
左右の下隅に「React は消えているが WebView も描画されない」点があることを、実際の JavaScript 関数と native 側と同じ楕円の判定式で確認した。

角のがたつきは、黒い下地による輪郭の強調と、別々の描画系で境界を処理する構成をまず解消するべき。
DirectComposition の SOFT 指定は既に存在する。実機のピクセル比較は未完了なので、がたつきの独立した原因まで確定したわけではない。

## 根拠

### React の穴は四角、native の可視領域は角丸

- `src/Components/Browser/sceneForeground.js:3`: `nativeSceneHole()` は `bounds`・`host`・`clip` の矩形の交差のみを計算し、`viewport` と `radii` を参照しない。
- 同ファイルの `paint()` は、その矩形を SVG mask の黒い `rect` として描く。HTML 背景も透明にしている。
- `src/Components/Browser/nativeBrowserBridge.js:42`: 一方、native 側には `viewportShape()` の角丸形状を送っている。
- `vendor/wry/src/webview2/composition.rs:277`: native ページにはその角丸 clip が適用される。

そのため、穴の矩形内かつ角丸の外側では、前景 React と背面ページの両方が消える。
`src-tauri/tauri.conf.json` のウィンドウ背景は `#1A1A1A`。この暗い下地が露出する経路がある。
添付画像の黒い領域との対応は強いが、実行中ウィンドウの背景色を差し替える比較は行っていないため、露出色の出所までは実機で断定していない。

### 左右で同じ不一致を再現

現在の CSS の `margin: 0 2px 2px`、`border: 1px`、`border-radius: 8px` に対応する代表的な 1000 × 800 CSS px の例:

```text
workspace border box: x=2, y=40, width=996, height=758
native host:          x=3, y=90, width=994, height=707
viewport inner radii: 7 CSS px
React hole:           x=3, y=90, width=994, height=707

下隅のピクセル中心       React が消す矩形内    native 角丸内
(3.5,   796.5)         true                 false
(996.5, 796.5)         true                 false
```

実機から測定した寸法ではなく、現在の実装関数を使った幾何学上の再現。

### 全画面の共通角丸は通常の workspace を対象にしない

`composition_scene.rs:151` は `covers_window_bottom()` を満たす全幅・下端一致のページのみ、Scene root に下角の丸みを移す。
現在の workspace は外側に左右・下の余白と border があるため、この条件を通常は満たさない。
画面全体の丸みと、内側の workspace の丸みを同じ問題として修正しないこと。

### SOFT 未指定という説明は当てはまらない

`composition.rs:279` の角丸 visual と `composition_scene.rs:48` の root は SOFT。
一方、その子の `content` と外側の矩形 clip は HARD。HARD があることだけを根拠に、親の角丸 clip まで必ず aliased になるとは断定できない。
Microsoft の説明では、BorderMode は当該 visual の bitmap/clip に作用し、明示指定のない子へ継承される。

## 推奨する修繕

**内側の workspace の見える角丸は React の前景マスクに一元化し、背面ページはその境界の下まで描く。**

1. `sceneForeground.js` の穴を、固定 `viewport` の四隅の半径を持つ SVG path と、移動するページ矩形・host clip の交差に変更する。交差後の矩形に単純に `rx` を付けると、toolbar やスワイプ中の切断位置にも不要な角丸ができるので避ける。
2. この方式では native ページの角丸 visual clip を重ねない。native 側は host/screen/page の矩形制限と表示位置を担当し、角の境界に必要な背面ピクセルを残す。クリックの当たり判定には、現在の正確な角丸形状を引き続き使う。描画 clip と入力形状を分けて扱う必要がある。
3. Scene 全体を切る処理は workspace 内側の丸みの修繕には使わない。全幅 fixture など既存の別経路も、二重に角丸を適用しない方針で整理する。
4. 前景の角・余白・border には本来の React の背景を残す。固定色の三角形などを貼る方式では、テーマや背景画像に追随できない。

これなら角の境界を Chromium が一度だけ描き、ページはその下に存在するため、切り欠きから native の暗い背景が露出する構造を解消できる。
スワイプ中に複数ページが見える場合も、角丸は固定 viewport に置き、ページごとの交差だけを更新する。

### 小さい修正との比較

React の穴だけを native と同じ角丸にする変更でも、大きな黒い切り欠きの解消は期待できる。
ただし、両側で独立に antialias した場合、同じ座標と半径でも細い暗い縁が残り得る。
例えばページの境界 alpha が `a`、前景 alpha が `1-a` なら、通常の over 合成後の alpha は `1-a+a²` となり、`a=0.5` では 0.75 にしかならない。
背景が不透明なら、その不足分には下地の色が混ざる。穴を角丸にそろえるだけで完了とはせず、境界を一度だけ処理する案を推奨する。

## 実装時の確認項目

- 左右の下角で、本来の React 背景・border とページがつながり、黒い三角や暗い縁が残らない。
- 明暗テーマ、背景画像、白・黒・鮮色のページで比較する。
- 100%、125%、150%、175%、200% の表示倍率と WebView zoom、端数のある座標で比較する。
- 静止・resize・スワイプ途中・native/DOM 切替・複数 native ページで同じ形状を保つ。
- toolbar の下端やスワイプ中の切断位置に新しい角丸ができない。
- 角の外側のクリック、portal のメニューや影、modal の開閉が従来どおり動く。
- 幾何学テストに加えて、実際の合成結果の拡大比較を行う。

## 今回の検証範囲

- `nativeSceneHole()` と `viewportShape()` を使った左右の下隅の不一致を確認。
- Computer Use では TypeNap の列挙はできたが、対象アプリの画面を信頼できる形で取得できず、実機での角の比較は未完了。
- ユーザーの既存変更には手を加えず、この調査文書のみを追加。

## 参照

- [Microsoft: IDCompositionVisual::SetBorderMode](https://learn.microsoft.com/en-us/windows/win32/api/dcomp/nf-dcomp-idcompositionvisual-setbordermode)
- [Microsoft: DCOMPOSITION_BORDER_MODE](https://learn.microsoft.com/en-us/windows/win32/api/dcomptypes/ne-dcomptypes-dcomposition_border_mode)
- [Microsoft: Clipping](https://learn.microsoft.com/en-us/windows/win32/directcomp/clipping)
