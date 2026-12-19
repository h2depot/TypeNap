import { useCallback } from 'react'
import { useTNTheme } from '../TNDesignSystem/theme'
import GraphMap from './GraphMap/GraphMap.jsx'
import { graphHistoryReducer } from './GraphMap/graphHistory.js'
import Tabular from './Tabular/Tabular.jsx'
import { tabularReducer } from './Tabular/tabularState.js'
import { graphElements } from './flowSession.js'
import './main.css'
import { useStoryStore } from '../../store/storyStore.js'

function GraphView({ entry, history, onViewAction, onViewReady, ...props }) {
  const dispatch = useCallback(action => onViewAction(entry.id, current => graphHistoryReducer(current, action)), [entry.id, onViewAction])
  const { nodes, edges } = history.present
  const onNodesChange = useCallback(changes => dispatch({ type: 'nodes', changes }), [dispatch])
  const onEdgesChange = useCallback(changes => dispatch({ type: 'edges', changes }), [dispatch])
  const onConnect = useCallback(connection => dispatch({ type: 'connect', connection }), [dispatch])
  const onReady = useCallback(() => onViewReady?.(entry.id), [entry.id, onViewReady])
  const onBeforeDelete = useCallback(({ nodes, edges }) => {
    // React Flow emits edge and node removals separately; record them as one edit.
    dispatch({ type: 'delete', nodes, edges })
    return false
  }, [dispatch])
  return <GraphMap {...props} nodes={nodes} edges={edges} onReady={onReady} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
    onConnect={onConnect} onBeforeDelete={onBeforeDelete} canUndo={!!history.past.length} canRedo={!!history.future.length}
    onUndo={() => dispatch({ type: 'undo' })} onRedo={() => dispatch({ type: 'redo' })}
    onEndEdit={() => dispatch({ type: 'endEdit' })} />
}

export default function FlowDesignSystem({ view, mountedViews, storyName, session, persistence, onViewAction, isActive = true, hidden = false, onViewReady }) {
  const theme = useTNTheme()
  const contents = useStoryStore(state => state.workspaces[storyName]?.contentsList)
  const flowViews = session.views
  const elements = graphElements(session)
  const currentName = flowViews.find(entry => entry.id === view)?.name
  return <section className="flow-design-system" data-theme={theme} aria-label={currentName} hidden={hidden}>
    {flowViews.filter(entry => mountedViews.includes(entry.id)).map(entry => entry.type === 'graph'
      ? <GraphView key={entry.id} entry={entry} history={session.histories[entry.id]} onViewAction={onViewAction} theme={theme} contents={contents} onViewReady={onViewReady} persistence={persistence}
        active={isActive && view === entry.id} hidden={view !== entry.id} />
      : <Tabular key={entry.id} theme={theme} elements={elements} contents={contents} history={session.histories[entry.id]} persistence={persistence} active={isActive && view === entry.id}
        onAction={action => onViewAction(entry.id, current => tabularReducer(current, action))} hidden={view !== entry.id} onReady={onViewReady} viewId={entry.id} />)}
  </section>
}
