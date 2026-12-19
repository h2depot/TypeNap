import { Component, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Reload } from '../../../assets/IconList'
import { TN_Button } from '../../TNDesignSystem'
import { flowErrorDetails, observeFlowRuntime, recordFlowDiagnostic } from '../../../utils/flowDiagnostics.js'
import styles from './tab_story.module.css'

class Boundary extends Component {
    state = { failed: false, revision: 0 }

    static getDerivedStateFromError() { return { failed: true } }

    componentDidCatch(error, info) {
        recordFlowDiagnostic('react-error', {
            ...flowErrorDetails(error), componentStack: info.componentStack?.slice(0, 6000),
        })
        console.error('Flow view failed', error, info)
    }

    render() {
        if (this.state.failed) return this.props.fallback(() => {
            recordFlowDiagnostic('retry')
            this.setState(state => ({ failed: false, revision: state.revision + 1 }))
        })
        // A retry rebuilds React Flow's internal store as well as the view.
        return <div key={this.state.revision} className={styles.flowViewHost}>{this.props.children}</div>
    }
}

export default function FlowViewBoundary({ children, hidden }) {
    const { t } = useTranslation()
    useEffect(() => observeFlowRuntime(), [])
    return <div className={styles.flowViewHost} hidden={hidden}>
        <Boundary fallback={retry => <div className={styles.flowViewError} role="alert">
            <p>{t('story.views.renderFailed')}</p>
            <TN_Button variant="secondary" onClick={retry}>
                <Reload size={18} aria-hidden="true" />
                {t('story.views.retryView')}
            </TN_Button>
        </div>}>{children}</Boundary>
    </div>
}
