import { createContext } from 'react'

export const DuplicateGraphNodeContext = createContext(null)

export function duplicateGraphNode(nodes, id) {
  const source = nodes.find(node => node.id === id)
  if (!source) return null
  let offset = 40
  while (nodes.some(node => node.position.x === source.position.x + offset && node.position.y === source.position.y + offset)) offset += 40
  return {
    id: `graph-${source.type}-${crypto.randomUUID()}`,
    type: source.type,
    position: { x: source.position.x + offset, y: source.position.y + offset },
    data: structuredClone(source.data),
    selected: true,
  }
}
