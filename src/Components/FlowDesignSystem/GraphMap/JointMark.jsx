import { Handle, Position, useConnection, useNodeConnections, useNodeId, useUpdateNodeInternals } from '@xyflow/react'
import { useLayoutEffect } from 'react'
import './JointMark.css'

const joints = [
  { id: 'top', type: 'target', position: Position.Top },
  { id: 'left', type: 'target', position: Position.Left },
  { id: 'bottom', type: 'source', position: Position.Bottom },
  { id: 'right', type: 'source', position: Position.Right },
]

function JointHandle({ joint, isConnectable }) {
  const connections = useNodeConnections({ handleType: joint.type, handleId: joint.id })
  const connecting = useConnection((connection) => connection.inProgress)
  return (
    <Handle {...joint} className="joint-mark" isConnectable={isConnectable}
      data-visible={connections.length > 0 || connecting ? 'true' : 'false'} />
  )
}

export default function JointMark({ isConnectable = true, layoutKey }) {
  const nodeId = useNodeId()
  const updateNodeInternals = useUpdateNodeInternals()
  useLayoutEffect(() => {
    // Local resize previews also move handles without moving the outer React Flow node.
    // Refresh its cached handle bounds so connected edges follow, including on cancel/undo.
    if (nodeId && layoutKey !== undefined) updateNodeInternals(nodeId)
  }, [nodeId, layoutKey, updateNodeInternals])
  return joints.map((joint) => (
    <JointHandle key={joint.id} joint={joint} isConnectable={isConnectable} />
  ))
}
