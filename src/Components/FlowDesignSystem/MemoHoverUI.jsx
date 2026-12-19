import { MotionConfig } from 'framer-motion'
import './MemoHoverUI.css'

export default function MemoHoverUI({ actions }) {
  return <MotionConfig reducedMotion="never">
    <div className="memo-hover-ui" role="group" aria-label="メモの操作">
      <div className="memo-hover-ui__move" role="img" aria-label="ドラッグしてメモを移動" title="ドラッグして移動">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          {[4, 8, 12].flatMap(y => [5, 11].map(x => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.2" />))}
        </svg>
      </div>
      <div className="memo-hover-ui__actions nodrag nopan nowheel"
        onPointerDown={event => event.stopPropagation()}
        onDoubleClick={event => event.stopPropagation()}
        onKeyDown={event => event.stopPropagation()}
        onClick={event => event.stopPropagation()}>{actions}</div>
    </div>
  </MotionConfig>
}
