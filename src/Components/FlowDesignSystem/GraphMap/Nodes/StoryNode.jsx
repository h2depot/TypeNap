import JointMark from '../JointMark.jsx'
import CharacterNode from './CharacterNode.jsx'
import EntityNode from './EntityNode.jsx'
import WorldNode from './WorldNode.jsx'
import MemoNode from './MemoNode.jsx'
import DocumentNode from './DocumentNode.jsx'
import { useReactFlow } from '@xyflow/react'
import { useContext } from 'react'
import { DuplicateGraphNodeContext } from '../graphNodeActions.js'
import TN_NodeTip from '../../../TNDesignSystem/TN_NodeTip.jsx'
import TN_IconButton from '../../../TNDesignSystem/TN_IconButton.jsx'
import { Copy, PanelOpen, Trash2 } from '../../../../assets/original_icons/index.js'
import { contentTabProps } from '../../../../store/contentsInfo.js'
import { useTabStore } from '../../../../store/tabStore.js'

const cards = { character: CharacterNode, entity: EntityNode, world: WorldNode, memo: MemoNode, document: DocumentNode }
const widths = { character: 200, entity: 240, world: 300, memo: 340, document: 300 }

export default function StoryNode({ id, data, type, isConnectable, selected, dragging }) {
  const { updateNode, updateNodeData, deleteElements } = useReactFlow()
  const duplicateNode = useContext(DuplicateGraphNodeContext)
  const Card = cards[type]
  const canOpen = type !== 'memo' && !!data.contentsInfo
  const actions = <div className="story-node__tip-actions nodrag nopan nowheel">
    {canOpen && <TN_IconButton icon={<PanelOpen />} size="small" borderRadius="10px" theme={data.theme}
      aria-label={`${data.name || type}を開く`} title="編集ファイルを開く"
      onClick={() => {
        const props = contentTabProps(data.contentsInfo)
        useTabStore.getState().addTab('work', props.title, props)
      }} />}
    <TN_IconButton icon={<Copy />} size="small" borderRadius="10px" theme={data.theme}
      aria-label={`${type === 'memo' ? 'メモ' : data.name || type}を複製`} title="ノードを複製"
      onClick={() => duplicateNode?.(id)} />
    <TN_IconButton icon={<Trash2 />} size="small" borderRadius="10px" theme={data.theme}
      aria-label={`${type === 'memo' ? 'メモ' : data.name || type}を削除`} title="ノードを削除"
      onClick={() => deleteElements({ nodes: [{ id }] })} />
  </div>
  const card = <div className="story-node__card">
    <Card name={data.name} summary={data.summary} imagePaths={data.imagePaths} tooltip={false} theme={data.theme}
      {...(type === 'document' ? { emoji: data.emoji ?? '', onEmojiChange: emoji => updateNodeData(id, { emoji }) } : {})}
      {...(type === 'memo' ? { content: data.content, height: data.memoHeight, actions, selected, dragging, isConnectable,
        onResize: size => updateNode(id, node => ({
          position: { x: node.position.x + size.positionOffset.x, y: node.position.y + size.positionOffset.y },
          data: { ...node.data, memoWidth: size.width, memoHeight: size.height },
        })),
        onContentChange: content => updateNodeData(id, { content }) } : {})}
      width={type === 'memo' ? data.memoWidth ?? widths.memo : widths[type]}>{type === 'document' ? data.content : undefined}</Card>
  </div>
  return (
    <div className={`story-node story-node--${type}`}>
      {type === 'memo' ? card : <TN_NodeTip name={data.name} summary={data.summary || (type === 'document' ? data.content : '')}
        theme={data.theme} actions={actions}>{card}</TN_NodeTip>}
      {type !== 'memo' && <JointMark isConnectable={isConnectable} />}
    </div>
  )
}
