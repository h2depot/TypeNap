import { createElement, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { AnimatePresence, motion as Motion, MotionConfig } from 'framer-motion'
import { loadingDots, loadingLetters, loadingShapes } from './loadingArtwork.js'
import './loading.css'

// Requires react and framer-motion.
// Keep mounted when loading becomes false so the exit animation can finish:
//   <TN_Loading loading={isLoading} />
//   <TN_Loading loading={isLoading} showDelay={200} fadeIn={0.4} fadeOut={0.3} />
// showDelay is in milliseconds; fadeIn/fadeOut are in seconds.
// For a section overlay, use fullscreen={false} inside a positioned container:
//   <section style={{ position: 'relative', minHeight: 240 }}>
//     <Content />
//     <TN_Loading loading={isLoading} fullscreen={false} />
//   </section>
export default function TN_Loading({
  loading = true,
  showDelay = 400,
  fadeIn = 0.65,
  fadeOut = 0.5,
  fullscreen = true,
  label = '読み込み中',
  className = '',
  style,
}) {
  const [visibility] = useState(createVisibility)
  const visible = useSyncExternalStore(visibility.subscribe, visibility.getSnapshot, visibility.getServerSnapshot)

  useLayoutEffect(() => {
    visibility.setLoading(loading, showDelay)
    return () => visibility.setLoading(false, 0)
  }, [loading, showDelay, visibility])

  return (
    <MotionConfig reducedMotion="never">
      <div className={`tn-loading-layer${fullscreen ? ' tn-loading-fullscreen' : ''}${className ? ` ${className}` : ''}`} style={style}>
        <AnimatePresence>
          {visible && (
            <Motion.div key="loading" className="tn-loading" role="status" aria-label={label}
              initial={{ opacity: 0 }} animate={{ opacity: 1 }}
              transition={{ duration: fadeIn, ease: 'easeInOut' }}
              exit={{ opacity: 0, transition: { duration: fadeOut, ease: 'easeInOut' } }}>
              <svg viewBox="0 0 391 115" width="391" height="115" fill="currentColor" aria-hidden="true" focusable="false">
                {loadingLetters.map((d, index) => <path key={index} d={d} />)}
                {loadingDots.map((d, index) => (
                  <Motion.path key={index} d={d} initial={false} {...thinkingDotMotion(index)} />
                ))}
                {loadingShapes.map(({ tag: Shape, attributes }, index) => (
                  <Motion.g key={index} initial={false} style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
                    {...floatingMotion(index)}>
                    {createElement(Shape, { ...attributes, fill: 'currentColor' })}
                  </Motion.g>
                ))}
              </svg>
            </Motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  )
}

// Keep timing local to each instance; reject callbacks from cancelled waits.
function createVisibility() {
  let visible = false
  let timer = null
  let generation = 0
  const listeners = new Set()
  const publish = (next) => {
    if (visible === next) return
    visible = next
    listeners.forEach((listener) => listener())
  }

  return {
    getSnapshot: () => visible,
    getServerSnapshot: () => false,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    setLoading(loading, delay) {
      const current = ++generation
      clearTimeout(timer)
      timer = null
      if (!loading) {
        publish(false)
        return
      }
      if (delay <= 0) {
        publish(true)
        return
      }
      timer = setTimeout(() => {
        if (generation !== current) return
        timer = null
        publish(true)
      }, delay)
    },
  }
}

const floatingShapes = [
  { x: [0, 2, 0], y: [0, -5, 0], rotate: [0, 6, 0], duration: 3.8 },
  { x: [0, -3, 0], y: [0, 6, 0], rotate: [0, 0, 0], duration: 4.6 },
  { x: [0, 3, 0], y: [0, -6, 0], rotate: [0, -7, 0], duration: 4.2 },
  { x: [0, -2, 0], y: [0, 5, 0], rotate: [0, 8, 0], duration: 5.1 },
]

function floatingMotion(index) {
  const { duration, ...animate } = floatingShapes[index]
  return { animate, transition: { duration, repeat: Infinity, ease: 'easeInOut' } }
}

function thinkingDotMotion(index) {
  const revealAt = 0.06 + index * 0.16
  return {
    animate: { opacity: [0, 0, 1, 1, 0, 0] },
    transition: {
      duration: 4,
      times: [0, revealAt, revealAt + 0.14, 0.72, 0.94, 1],
      repeat: Infinity,
      ease: 'easeInOut',
    },
  }
}
