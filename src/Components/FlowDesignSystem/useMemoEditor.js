import { useEffect, useRef, useState } from 'react'
import { useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'

export default function useMemoEditor({ name, content, onContentChange, selected, dragging, interactive = true, editorClass }) {
  const [editing, setEditing] = useState(false)
  const gesture = useRef(null)
  const isEditing = editing && selected && interactive && !dragging
  const editor = useEditor({
    extensions: [StarterKit.configure({ link: false })],
    content,
    editable: false,
    onUpdate: ({ editor }) => onContentChange?.(editor.getHTML()),
    onBlur: () => setEditing(false),
    editorProps: {
      attributes: {
        class: editorClass,
        role: 'textbox',
        'aria-label': `${name}の本文`,
        'aria-multiline': 'true',
        spellcheck: 'false',
      },
    },
  })
  useEffect(() => {
    if (editor && editor.getHTML() !== content) editor.commands.setContent(content, { emitUpdate: false })
  }, [editor, content])
  useEffect(() => { editor?.setEditable(isEditing, false) }, [editor, isEditing])
  useEffect(() => {
    if (!selected || !interactive || dragging) setEditing(false)
    if (dragging && gesture.current) gesture.current.moved = true
  }, [selected, interactive, dragging])

  const beginEditing = position => {
    if (!editor || !interactive) return
    setEditing(true)
    editor.setEditable(true, false)
    editor.commands.focus(position)
  }
  const bodyProps = {
    'data-editing': isEditing,
    tabIndex: selected && interactive && !isEditing ? 0 : -1,
    onPointerDownCapture: event => {
      // Capture selection before React Flow selects the node on mouse down.
      gesture.current = event.button === 0 ? {
        selected, x: event.clientX, y: event.clientY, moved: false,
      } : null
    },
    onPointerMoveCapture: event => {
      const start = gesture.current
      if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 3) start.moved = true
    },
    onPointerCancel: () => { gesture.current = null },
    onClick: event => {
      const start = gesture.current
      gesture.current = null
      if (!interactive || isEditing || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
      if (!start?.selected || start.moved || dragging || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 3) return
      const position = editor?.view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
      beginEditing(position ?? 'end')
    },
    onKeyDown: event => {
      if (isEditing) {
        event.stopPropagation()
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault()
          setEditing(false)
          editor?.commands.blur()
          event.currentTarget.focus({ preventScroll: true })
        }
      } else if (selected && interactive && ['Enter', 'F2'].includes(event.key)) {
        event.preventDefault()
        event.stopPropagation()
        beginEditing('end')
      }
    },
  }
  return { editor, isEditing, bodyProps }
}
