import { useLayoutEffect, useRef } from 'react'

const HOVER_DELAY_MS = 150

export function useHoverPreparation(prepare, enabled = true) {
    const timer = useRef(null)
    const cancel = () => {
        clearTimeout(timer.current)
        timer.current = null
    }

    useLayoutEffect(() => cancel, [enabled, prepare])

    return {
        onPointerEnter(event) {
            if (!enabled || event.pointerType !== 'mouse' || event.buttons !== 0) return
            cancel()
            const target = event.currentTarget
            timer.current = setTimeout(() => {
                timer.current = null
                if (target.isConnected) prepare()
            }, HOVER_DELAY_MS)
        },
        onPointerLeave: cancel,
        onPointerCancel: cancel,
        onPointerDown: cancel,
    }
}
