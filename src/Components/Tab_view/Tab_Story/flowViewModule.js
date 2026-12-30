import { lazy } from 'react'

let loading

function loadFlowViewModule() {
    return loading ??= import('../../FlowDesignSystem/main.jsx').catch(error => {
        loading = undefined
        throw error
    })
}

export const FlowDesignSystem = lazy(loadFlowViewModule)

export function prepareFlowView() {
    // Hover is speculative. A failed preload should leave the normal open path
    // free to try again and report any failure through its error boundary.
    if (!loading) void loadFlowViewModule().catch(() => {})
}
