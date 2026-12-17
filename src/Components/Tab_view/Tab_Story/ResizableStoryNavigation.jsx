import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { NAV_COLLAPSED, NAV_DEFAULT, NAV_MIN, NAV_MAX, navigationMaxWidth, navigationWidth, dragNavigationWidth } from './navigationSizing.js'
import styles from './workspaceTree.module.css'

function loadPreference(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key))
    if (Number.isFinite(saved?.width) && typeof saved.collapsed === 'boolean') {
      return { width: Math.max(NAV_MIN, Math.min(NAV_MAX, saved.width)), collapsed: saved.collapsed }
    }
  } catch { /* A missing/unavailable preference must not prevent opening a story. */ }
  return { width: NAV_DEFAULT, collapsed: false }
}

export default function ResizableStoryNavigation({ storyName, children }) {
  const { t } = useTranslation()
  const id = useId()
  const storageKey = `typenap:story-navigation:${storyName}`
  const [preference, setPreference] = useState(() => loadPreference(storageKey))
  const [maximum, setMaximum] = useState(NAV_MAX)
  const [resizing, setResizing] = useState(false)
  const navRef = useRef(null)
  const handleRef = useRef(null)
  const dragRef = useRef(null)
  const width = navigationWidth(preference, maximum)
  const collapsed = width === NAV_COLLAPSED
  // Moving the splitter should not re-render every tree row or recreate editors.
  const content = useMemo(() => children(collapsed), [children, collapsed])

  useLayoutEffect(() => {
    const parent = navRef.current.parentElement
    const measure = () => {
      // Hidden workspace tabs have zero width; retain their last usable measurement.
      if (parent.clientWidth > 0) setMaximum(navigationMaxWidth(parent.clientWidth))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(parent)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (resizing) return
    try { localStorage.setItem(storageKey, JSON.stringify(preference)) } catch { /* Preferences are optional. */ }
  }, [preference, resizing, storageKey])

  useEffect(() => {
    if (!resizing) return
    const body = document.body
    body.classList.add('typenap-navigation-resizing')
    const stop = () => { dragRef.current = null; setResizing(false) }
    window.addEventListener('blur', stop)
    return () => {
      body.classList.remove('typenap-navigation-resizing')
      window.removeEventListener('blur', stop)
    }
  }, [resizing])

  const begin = event => {
    if (event.button !== 0 || !event.isPrimary || dragRef.current) return
    event.preventDefault()
    event.stopPropagation()
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: width,
      original: preference, collapsed, moved: false }
    event.currentTarget.focus({ preventScroll: true })
    event.currentTarget.setPointerCapture(event.pointerId)
    setResizing(true)
  }
  const move = event => {
    const drag = dragRef.current
    if (!drag || event.pointerId !== drag.pointerId) return
    event.preventDefault()
    event.stopPropagation()
    // clientX is in screen CSS pixels; widths are in the untransformed page's pixels.
    const parent = navRef.current.parentElement
    const scale = parent.getBoundingClientRect().width / parent.offsetWidth || 1
    const delta = (event.clientX - drag.startX) / scale
    if (Math.abs(delta) < 3 && !drag.moved) return
    drag.moved = true
    const next = dragNavigationWidth(drag.startWidth + delta, drag.collapsed, maximum)
    drag.collapsed = next.collapsed
    setPreference({ collapsed: next.collapsed, width: next.collapsed ? drag.original.width : next.width })
  }
  const finish = (event, cancel = false) => {
    const drag = dragRef.current
    if (!drag || (event.pointerId !== undefined && event.pointerId !== drag.pointerId)) return
    if (cancel) setPreference(drag.original)
    dragRef.current = null
    setResizing(false)
    if (handleRef.current.hasPointerCapture(drag.pointerId)) handleRef.current.releasePointerCapture(drag.pointerId)
  }
  const toggle = () => setPreference(current => ({ ...current, collapsed: !collapsed }))
  const keyDown = event => {
    if (event.key === 'Escape' && dragRef.current) {
      event.preventDefault(); event.stopPropagation(); finish(event, true); return
    }
    if (resizing || !['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter'].includes(event.key)) return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Enter') toggle()
    else if (event.key === 'Home') setPreference(current => ({ ...current, collapsed: true }))
    else if (event.key === 'End' && maximum >= NAV_MIN) setPreference({ width: maximum, collapsed: false })
    else if (event.key === 'ArrowLeft') setPreference(current => width <= NAV_MIN
      ? { ...current, collapsed: true } : { width: Math.max(NAV_MIN, width - (event.shiftKey ? 40 : 10)), collapsed: false })
    else if (event.key === 'ArrowRight' && maximum >= NAV_MIN) setPreference({
      width: collapsed ? NAV_MIN : Math.min(maximum, width + (event.shiftKey ? 40 : 10)), collapsed: false,
    })
  }

  return <>
    <nav ref={navRef} id={id} className={styles.nav} style={{ width }} data-collapsed={collapsed} aria-label={t('story.overview.navigation')}>
      {content}
    </nav>
    <div ref={handleRef} className={styles.resizeHandle} role="separator" tabIndex={0}
      aria-orientation="vertical" aria-controls={id} aria-label={t('workspaceTree.resizeNavigation')}
      aria-valuemin={NAV_COLLAPSED} aria-valuemax={maximum} aria-valuenow={width}
      aria-valuetext={collapsed ? t('workspaceTree.navigationCollapsed') : t('workspaceTree.navigationWidthValue', { width })}
      title={t('workspaceTree.resizeNavigationHint')} data-resizing={resizing} data-limit={width === maximum}
      onPointerDown={begin} onPointerMove={move} onPointerUp={finish} onPointerCancel={event => finish(event, true)}
      onLostPointerCapture={finish} onKeyDown={keyDown} />
  </>
}
