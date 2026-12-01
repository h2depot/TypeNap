import { ROADMAP_NODE_SIZES, ROADMAP_STAMP_SCALE } from '../roadMapNodeSizes.js'
import { EditorContent } from '@tiptap/react'
import useMemoEditor from '../../useMemoEditor.js'
import MemoResize, { useMemoResize } from '../../MemoResize.jsx'
import MemoHoverUI from '../../MemoHoverUI.jsx'
import './RoadMapMemoNode.css'

export default function RoadMapMemoNode({ name = 'Memo', width = ROADMAP_NODE_SIZES.memo.width, height = ROADMAP_NODE_SIZES.memo.bodyHeight, content = '<p></p>', onContentChange, onResize, rotation = 0, interactive = true, actions, selected = false, dragging = false }) {
  const { size, handleProps, previewOffset } = useMemoResize({ width, height, onResize, scale: ROADMAP_STAMP_SCALE, rotation })
  const { editor, isEditing, bodyProps } = useMemoEditor({ name, content, onContentChange, selected, dragging, interactive, editorClass: 'roadmap-memo-node__input' })

  return (
    <section className="roadmap-memo-node" data-selected={selected} style={{ width: size.width, left: previewOffset.x, top: previewOffset.y, '--roadmap-memo-body-height': `${size.height}px` }} aria-label={name}>
      {interactive && <MemoHoverUI actions={actions} />}
      <div className={`roadmap-memo-node__body ${isEditing ? 'nodrag' : 'memo-canvas-drag'} nopan nowheel`} {...bodyProps}>
        <EditorContent editor={editor} />
      </div>
      {interactive && <MemoResize handleProps={handleProps} rotation={rotation} />}
    </section>
  )
}
