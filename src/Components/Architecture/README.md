# Architecture nodes

`Architecture.jsx` は旧アーキテクチャのデモ画面です。現在はTabStoryのNavと描画から外し、将来の出力構成機能に向けてコードを保管しています。
部・章の開閉、名前の変更、グループ・本文の追加と削除、長押しDnDによる並べ替え・階層変更を試せます。
変更は React の状態だけに保持し、再読み込みで初期状態に戻ります。
上部は左端の `TN_Button variant="proceed"` による「ノードを追加」ボタンのみを表示します。GraphMapと同じ小サイズ・高さ36px・表示倍率1.2で、追加メニューにも同じ `TN_DropdownMenu` を使用します。
選択肢は「新しいテキスト」「既存のテキスト →」「新しいグループ」の順です。「既存のテキスト」のサブメニューで、コンテンツビューと同じ作品の `contentsList` から `content_type: 'txt'` の項目を検索・選択できます。検索は全角・半角や英字の大小を区別しません。
既存テキストのノードには `source: { access_id, story_name, content_type }` を保持します。追加・名前変更・削除はツリー内の操作で、作品ファイルの作成・変更・削除やツリーの保存は行いません。

`DropDownNode` の `children` に `DropDownNode` / `TextNode` を入れると階層を作れます。
階層ごとに40pxインデントし、親の三角の下から子の行へ縦・横の補助線をつなぎます。縦線は最後の子の見出し中央で止まり、その子を展開していても下まで伸びません。折りたたみ時には子と補助線をまとめて隠します。
名前は `name`、メニュー項目は `menuItems` で渡します。操作メニューは TabStory と同じ既存の `TN_Menu`、三点リーダのボタンは `TN_IconButton` を使用します。
両ノードの名前は既存の `TN_MarqueeText` で表示し、幅に収まらないときだけ通常時は「…」で省略、名前・番号・三角の領域をHoverすると横に流れます。短い名前・三角・番号・メニューボタンは流れません。

```jsx
import { DropDownNode, TextNode } from './Components/Architecture';

function Outline({ onRename }) {
    const actions = name => [
        { label: '名前を変更', onClick: () => onRename(name) },
    ];

    return <DropDownNode name="第一部　黎明" grade={1} variant="section" menuItems={actions('第一部　黎明')}>
        <DropDownNode name="第一章　邂逅" grade={2} menuItems={actions('第一章　邂逅')}>
            <TextNode number="01" name="プロローグ"
                menuItems={actions('プロローグ')} />
            <TextNode number="02" name="城塞都市"
                menuItems={actions('城塞都市')} />
            <TextNode number="03" name="旅立ち"
                menuItems={actions('旅立ち')} />
        </DropDownNode>
        <DropDownNode name="第二章　動乱" grade={2} menuItems={actions('第二章　動乱')}>
            <TextNode number="04" name="侵攻"
                menuItems={actions('侵攻')} />
            <TextNode number="05" name="反撃"
                menuItems={actions('反撃')} />
        </DropDownNode>
    </DropDownNode>;
}
```

- `DropDownNode`: 太字の名前と、開いているときは `▼`、閉じているときは `▶` を表示します。初期状態は展開です。`defaultExpanded={false}` で閉じて開始できます。`expanded` と `onExpandedChange(next)` を渡すと親で開閉状態を管理できます。
- `grade={1}`〜`grade={6}`: 1が最大で、数字が大きいほど文字・行の高さ・三角・文字との間隔が段階的に小さくなります。文字サイズは順に26・22・20・18・16・14px、既定値は2です。数値は整数に丸めて1〜6に収め、数値以外や非有限値は2として扱います。入れ子では呼び出し元でそれぞれ指定します。デモでは部が1、章が2です。
- 部・章ともに通常時の背景は透明で、ホバー時だけ行全体に背景が付きます。大きさは `grade` で決まります。
- `TextNode`: 番号と名前の表示用です。`number` をそのまま表示し、ゼロ埋めには `"01"` のような文字列を渡します。操作は右端の三点リーダのメニューで行います。
- 両ノードの名前・番号部分は、Hoverで行全体の背景が薄く付き、内容が右へ2px動きます。Tap中は背景を少し濃くして内容を1px下へ動かし、99%に縮小します。操作終了時に戻り、選択状態は保持しません。三点リーダもTap中は94%に縮小します。これらの明示的な操作演出はOSのモーション軽減設定で無効化しません。
- 両方とも右端に三点リーダのメニューがあります。`menuItems` には `{ label, onClick, isDanger }` など、`TN_Menu` の項目を渡します。`menuLabel` でボタンの読み上げ名を変更できます。
- `theme="dark"` / `"light"` を指定できます。省略時は `TNThemeContext` に従い、`DropDownNode` に指定したテーマは子にも伝わります。
- `className`・`style`・`id` などは外側の要素に渡ります。名前の直接編集・並び替え・保存は呼び出し元で扱います。

## DnDを含むツリー

`ArchitectureTree` は2つのノードを組み合わせ、並び順と親子関係を操作する部品です。
ノードはそれぞれ一意の `id` と `name` を持ち、グループには `children: []` を付け、本文には `children` を付けません。`nodes` は最上位ノードの配列です。

```jsx
const [nodes, setNodes] = useState([
    { id: 'group', name: '第一章', children: [{ id: 'text', name: 'プロローグ' }] },
]);
const [expanded, setExpanded] = useState({});

<ArchitectureTree nodes={nodes} onNodesChange={setNodes}
    expanded={expanded}
    onExpandedChange={(id, value) => setExpanded(current => ({ ...current, [id]: value }))}
    menuItems={node => [{ label: '名前を変更', onClick: () => rename(node.id) }]} />
```

- ノードの行をマウスで250ms、タッチで300ms長押しすると移動を開始します。三点メニューからはドラッグを開始しません。短いクリックによるグループの開閉は維持します。
- 縦位置から挿入順を、ドラッグ開始位置からの横移動40pxごとに深さを推定し、可能な親子関係に補正します。挿入線のインデントと親名・順番が移動先の目印です。
- グループ見出しの中央に重ねると、そのグループの中を移動先にします。開いたグループでは先頭、閉じたグループでは既存の子の後ろに入ります。左への移動で上の階層を指定した場合はそちらを優先し、展開中の配下を分断せず、そのグループの後ろに挿入する位置へ補正します。
- グループを移動すると配下もまとめて移動します。移動中は配下を一時的に隠し、終了時には元の開閉状態に戻します。自分自身・自分の配下・本文の中への移動はできません。
- 閉じたグループを親にする位置で700ms待つと、そのグループを展開します。空グループにも移動できます。
- グループは自由に入れ子にでき、本文は末端です。最上位にも両方のノードを置けます。`grade` は深さから自動設定し、7階層目以降も大きさは6と同じです。本文番号は折りたたみ状態によらずツリー全体の順番で振り直します。
- Escapeまたは範囲外へのドロップで移動を取り消します。キーボードではSpaceで開始・確定、上下で順番、左右で階層を変更できます。移動直後のクリックによる意図しない開閉は抑制します。
- `disabled` で移動を停止できます。保存は行わず、確定時に `onNodesChange(nextNodes)` を呼びます。Hover・Tapと名前の長文スクロールは各ノードの既存処理を使用します。
