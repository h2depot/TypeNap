import { EditorContent } from '@tiptap/react'
import useMemoEditor from '../../useMemoEditor.js'
import MemoResize, { useMemoResize } from '../../MemoResize.jsx'
import MemoHoverUI from '../../MemoHoverUI.jsx'
import JointMark from '../JointMark.jsx'
import './MemoNode.css'

export default function MemoNode({ name = 'Memo', width = 340, height = 220, content = '<p></p>', onContentChange, onResize, actions, selected = false, dragging = false, isConnectable = true }) {
  const { size, handleProps, previewOffset } = useMemoResize({ width, height, onResize })
  const { editor, isEditing, bodyProps } = useMemoEditor({ name, content, onContentChange, selected, dragging, editorClass: 'memo-node__input' })

  return (
    <section className="memo-node" data-selected={selected} style={{ width: size.width, left: previewOffset.x, top: previewOffset.y, '--memo-body-height': `${size.height}px` }} aria-label={name}>
      <MemoHoverUI actions={actions} />
      <div className={`memo-node__body ${isEditing ? 'nodrag' : 'memo-canvas-drag'} nopan nowheel`} {...bodyProps}>
        <EditorContent editor={editor} />
      </div>
      <MemoResize handleProps={handleProps} />
      <JointMark isConnectable={isConnectable}
        layoutKey={`${size.width}:${size.height}:${previewOffset.x}:${previewOffset.y}`} />
    </section>
  )
}
