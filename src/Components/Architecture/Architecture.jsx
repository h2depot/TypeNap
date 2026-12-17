import { useCallback, useId, useState } from 'react';
import ArchitectureTree from './ArchitectureTree.jsx';
import { updateTree } from './treeOperations.js';
import { TN_Button, TN_Dialog, TN_DropdownMenu, TN_TextField } from '../TNDesignSystem';
import { Architecture as ArchitectureIcon, Page, Plus } from '../../assets/IconList';
import { useTNTheme } from '../TNDesignSystem/theme';
import styles from './Architecture.module.css';

const demoOutline = {
    id: 'part-1', name: '第一部　黎明', children: [
        { id: 'chapter-1', name: '第一章　邂逅', children: [
            { id: 'text-1', name: 'プロローグ' },
            { id: 'text-2', name: '城塞都市' },
            { id: 'text-3', name: '旅立ち' },
        ] },
        { id: 'chapter-2', name: '第二章　動乱', children: [
            { id: 'text-4', name: '侵攻' },
            { id: 'text-5', name: '反撃' },
        ] },
    ],
};

const normalize = value => String(value ?? '').normalize('NFKC').toLocaleLowerCase();

/** In-memory outline; existing texts are referenced through their metadata only. */
export default function Architecture({ active = true, contents = [] }) {
    const theme = useTNTheme();
    const [outline, setOutline] = useState([demoOutline]);
    const [expanded, setExpanded] = useState({});
    const [renaming, setRenaming] = useState(null);
    const [contentQuery, setContentQuery] = useState('');
    const nameId = useId();
    const changeExpanded = useCallback((id, value) => setExpanded(current => ({ ...current, [id]: value })), []);
    const normalizedQuery = normalize(contentQuery).trim();
    const textCandidates = contents.filter(info => info.content_type === 'txt'
        && normalize(info.name).includes(normalizedQuery));

    const addNode = (parent, group, source) => {
        const child = {
            id: crypto.randomUUID(),
            name: source ? source.name : group ? '新しいグループ' : '新しいテキスト',
            ...(group ? { children: [] } : {}),
            ...(source ? { source: { access_id: source.access_id, story_name: source.story_name, content_type: 'txt' } } : {}),
        };
        setOutline(current => parent ? updateTree(current, parent.id, node => ({ ...node, children: [...node.children, child] })) : [...current, child]);
        if (parent) changeExpanded(parent.id, true);
    };

    const menuItems = node => [
        { label: '名前を変更', onClick: () => setRenaming({ id: node.id, name: node.name }) },
        ...(Array.isArray(node.children) ? [
            { label: 'グループを追加', onClick: () => addNode(node, true) },
            { label: '本文を追加', onClick: () => addNode(node, false) },
        ] : []),
        { label: '削除', isDanger: true, onClick: () => setOutline(current => updateTree(current, node.id, () => null)) },
    ];

    return <section className={styles.architecture} data-theme={theme} aria-label="アーキテクチャ">
        <header className={styles.toolbar}>
            <div className={styles.addMenu}>
                <TN_DropdownMenu size="medium" theme={theme}
                    trigger={<TN_Button theme={theme} variant="proceed" size="small" borderRadius="10px"
                        disabled={!active || !!renaming} style={{ height: '36px', whiteSpace: 'nowrap' }}>
                        <Plus size={16} aria-hidden="true" />ノードを追加
                    </TN_Button>}
                    items={[
                        { id: 'new-text', label: '新しいテキスト', icon: <Page size={18} aria-hidden="true" />,
                            onClick: () => addNode(null, false) },
                        { id: 'existing-text', label: '既存のテキスト', icon: <Page size={18} aria-hidden="true" />,
                            submenu: {
                                onOpen: () => setContentQuery(''),
                                title: '既存のテキスト',
                                search: { value: contentQuery, onChange: setContentQuery,
                                    placeholder: 'テキストを検索…', label: '既存のテキストを検索' },
                                emptyLabel: normalizedQuery ? '一致するテキストがありません。' : 'この作品にはテキストがありません。',
                                items: textCandidates.map(info => ({
                                    id: info.access_id, label: info.name, icon: <Page size={18} aria-hidden="true" />,
                                    onClick: () => addNode(null, false, info),
                                })),
                            } },
                        { id: 'new-group', label: '新しいグループ', icon: <ArchitectureIcon size={18} aria-hidden="true" />,
                            onClick: () => addNode(null, true) },
                    ]} />
            </div>
        </header>
        <div className={styles.outline}>
            <ArchitectureTree nodes={outline} onNodesChange={setOutline} expanded={expanded} onExpandedChange={changeExpanded}
                menuItems={menuItems} disabled={!active || !!renaming} theme={theme} />
        </div>
        {renaming && active && <TN_Dialog isOpen title="名前を変更" onClose={() => setRenaming(null)}>
            <form className={styles.renameForm} onSubmit={event => {
                event.preventDefault();
                if (!renaming.name.trim()) return;
                setOutline(current => updateTree(current, renaming.id, node => ({ ...node, name: renaming.name.trim() })));
                setRenaming(null);
            }}>
                <label htmlFor={nameId}>名前</label>
                <TN_TextField id={nameId} value={renaming.name} autoFocus maxLength={100}
                    onChange={event => setRenaming(current => ({ ...current, name: event.target.value }))} />
                <div className={styles.actions}>
                    <TN_Button variant="secondary" onClick={() => setRenaming(null)}>キャンセル</TN_Button>
                    <TN_Button type="submit" variant="proceed" disabled={!renaming.name.trim()}>変更する</TN_Button>
                </div>
            </form>
        </TN_Dialog>}
    </section>;
}
