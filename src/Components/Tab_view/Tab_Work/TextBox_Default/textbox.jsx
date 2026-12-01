import { useMemo } from 'react';
import { EditorContent } from '@tiptap/react';
import styles from '../writingEditor.module.css';
import LineNumbers from '../Shared/LineNumbers';

export default function DefaultEditor({ editor, titleInput, isVertical, fontSize, settings, content }) {
    const inputRef = useMemo(() => ({ current: editor?.view.dom }), [editor]);
    const showLineCount = settings.defaultEditorLineCount ?? false;
    return (
        <div className={`${styles.contentWrapper} ${isVertical ? styles.vertical : styles.horizontal}`}>
            <div className={styles.editorContainer}>
                {titleInput}
                <div className={styles.divider} />
                <div className={styles.editorShell} style={{ fontSize: `${fontSize}px` }}>
                    <EditorContent editor={editor} className={styles.editorContent}
                        data-line-count={showLineCount} data-vertical={isVertical} />
                    {showLineCount && <LineNumbers inputRef={inputRef} text={content}
                        isVertical={isVertical} fontSize={fontSize} writingFont={settings.writingFont} />}
                </div>
            </div>
        </div>
    );
}
