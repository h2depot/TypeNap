import { useLayoutEffect, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import { EditorState } from '@tiptap/pm/state'
import { Check } from '../../../assets/IconList.js'
import TN_IconButton from '../../TNDesignSystem/TN_IconButton.jsx'
import { PlainStarterKit, PlainParagraph, PlainTextClipboard, PlainTextPlaceholder, textToDocument, documentToText } from '../../Tab_view/Tab_Work/Shared/plainTextEditor.js'

// Mounted only while a cell is being edited; display cells have no live editor.
export default function TabularCellEditor({ value, label, onChange, onFinish, onCancel, theme }) {
  const [isComposing, setIsComposing] = useState(false)

  function keyboard(event, composing) {
    if (composing || event.isComposing || event.keyCode === 229) return false
    if (event.key === 'Escape') {
      event.preventDefault()
      onCancel()
      return true
    }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      onFinish(true)
      return true
    }
    return false
  }

  const editor = useEditor({
    extensions: [PlainStarterKit, PlainParagraph, PlainTextClipboard,
      PlainTextPlaceholder.configure({ placeholder: '入力…' })],
    content: textToDocument(value),
    autofocus: 'end',
    enableInputRules: false,
    enablePasteRules: false,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: {
        class: 'tabular__cell-input', role: 'textbox',
        'aria-label': `${label}の本文`, 'aria-multiline': 'true', spellcheck: 'false',
      },
      handleKeyDown(view, event) {
        return keyboard(event, view.composing)
      },
      handleDOMEvents: {
        compositionstart: () => { setIsComposing(true); return false },
        compositionend: () => { setIsComposing(false); return false },
      },
    },
    onUpdate: ({ editor }) => onChange({ text: documentToText(editor.state.doc) }),
  })

  // Synchronize before the next input event, so an older render cannot replace
  // a newer local edit (and clear its undo history) in a deferred effect.
  useLayoutEffect(() => {
    if (!editor || isComposing || editor.view.composing) return
    const text = value.replace(/\r\n?/g, '\n')
    if (documentToText(editor.state.doc) === text) return
    // External table Undo/Redo must also replace the cell's local undo history.
    editor.view.updateState(EditorState.create({
      schema: editor.schema,
      doc: editor.schema.nodeFromJSON(textToDocument(text)),
      plugins: editor.state.plugins,
    }))
  }, [editor, value, isComposing])

  return <div className="tabular__cell-editor" onKeyDown={event => {
    if (!event.defaultPrevented) keyboard(event, editor?.view.composing || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)
  }} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) onFinish()
  }}>
    <EditorContent editor={editor} className="tabular__cell-editor-content" />
    <div className="tabular__cell-tools">
      <TN_IconButton theme={theme} subtle variant="ghost" size="small" borderRadius="4px"
        style={{ width: 24, height: 24 }} aria-label="マスの編集を完了" title="編集を完了（Ctrl・⌘ + Enter）"
        onClick={() => onFinish(true)} icon={<Check size={14} />} />
    </div>
  </div>
}
