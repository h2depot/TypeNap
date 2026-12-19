// A Story can reopen any of its documents; a Work tab owns one UUID.
export function exclusiveDocuments(tab, tabs, workspaces) {
    if (!tab || !['story', 'work'].includes(tab.type)) return [];
    const remaining = tabs.filter(other => other.id !== tab.id);
    return Object.entries(workspaces).filter(([id, doc]) => {
        const belongs = tab.type === 'work' ? id === tab.props.access_id : doc.story_name === tab.props.story_name;
        return belongs && !remaining.some(other => other.type === 'work' ? other.props.access_id === id
            : other.type === 'story' && other.props.story_name === doc.story_name);
    });
}
