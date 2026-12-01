import { useRef, useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import './MemoResize.css'
import { memoResizeGeometry } from './memoResizeGeometry.js'

// Keep the live preview local: a completed gesture creates just one data edit.
export function useMemoResize({ width, height, onResize, scale = 1, rotation = 0 }) {
  const { getZoom } = useReactFlow()
  const drag = useRef(null)
  const [preview, setPreview] = useState(null)
  const size = preview ?? { width, height }
  const sizeAtPointer = event => {
    const start = drag.current
    const dx = (event.clientX - start.x) / start.zoom
    const dy = (event.clientY - start.y) / start.zoom
    return memoResizeGeometry({ ...start, dx, dy })
  }
  const finish = (event, cancelled = false, pointerId = event.pointerId) => {
    if (!drag.current || drag.current.pointerId !== pointerId) return
    event.stopPropagation()
    const next = cancelled ? null : sizeAtPointer(event)
    drag.current = null
    if (next && (next.width !== width || next.height !== height)) onResize?.(next)
    setPreview(null)
    if (event.currentTarget.hasPointerCapture(pointerId)) event.currentTarget.releasePointerCapture(pointerId)
  }
  const handleProps = direction => ({
    onPointerDown: event => {
      if (event.button !== 0 || drag.current) return
      event.preventDefault()
      event.stopPropagation()
      drag.current = { direction, width, height, rotation, scale, zoom: getZoom() * scale,
        x: event.clientX, y: event.clientY, pointerId: event.pointerId }
      event.currentTarget.focus({ preventScroll: true })
      event.currentTarget.setPointerCapture(event.pointerId)
    },
    onPointerMove: event => {
      if (!drag.current || drag.current.pointerId !== event.pointerId) return
      event.preventDefault()
      event.stopPropagation()
      setPreview(sizeAtPointer(event))
    },
    onPointerUp: event => finish(event),
    onPointerCancel: event => finish(event, true),
    onLostPointerCapture: event => finish(event, true),
    onDoubleClick: event => event.stopPropagation(),
    onKeyDown: event => {
      event.stopPropagation()
      if (event.key === 'Escape' && drag.current) {
        event.preventDefault()
        finish(event, true, drag.current.pointerId)
        return
      }
      if (drag.current) return
      const step = event.shiftKey ? 40 : 10
      const dx = { ArrowLeft: -step, ArrowRight: step }[event.key] ?? 0
      const dy = { ArrowUp: -step, ArrowDown: step }[event.key] ?? 0
      if (!dx && !dy) return
      event.preventDefault()
      const radians = rotation * Math.PI / 180
      onResize?.(memoResizeGeometry({ width, height, direction, rotation, scale,
        dx: dx * Math.cos(radians) - dy * Math.sin(radians),
        dy: dx * Math.sin(radians) + dy * Math.cos(radians) }))
    },
  })
  return { size, handleProps, previewOffset: preview?.previewOffset ?? { x: 0, y: 0 } }
}

const directions = [
  ['top', '上辺', 90], ['right', '右辺', 0], ['bottom', '下辺', 90], ['left', '左辺', 0],
  ['top-left', '左上', 45], ['top-right', '右上', 135], ['bottom-left', '左下', 135], ['bottom-right', '右下', 45],
]
const cursors = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize']

export default function MemoResize({ handleProps, rotation = 0 }) {
  return <>
    {directions.map(([direction, label, angle]) => <button key={direction} type="button"
      className={`memo-resize memo-resize--${direction} nodrag nopan nowheel`}
      style={{ cursor: cursors[((Math.round((angle + rotation) / 45) % 4) + 4) % 4] }}
      aria-label={`メモのサイズを変更（${label}）`} title="ドラッグしてサイズを変更（矢印キーでも調整）"
      {...handleProps(direction)} />)}
  </>
}
