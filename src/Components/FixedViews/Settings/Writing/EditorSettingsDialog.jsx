import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import TN_Button from '../../../TNDesignSystem/TN_Button';
import TN_Dialog from '../../../TNDesignSystem/TN_Dialog';
import { SettingsSelect } from '../shared/SettingsListView';
import styles from './writing_settings.module.css';

const focusableSelector = 'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])';

// A portal keeps the dialog outside the settings page's scrolling containers.
export default function EditorSettingsDialog({ title, value, options, onChange, onClose, children }) {
    const { t } = useTranslation();
    const containerRef = useRef(null);

    useEffect(() => {
        const previousFocus = document.activeElement;
        containerRef.current?.querySelector('[data-editor-type] [role="button"]')?.focus({ preventScroll: true });
        return () => {
            if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
        };
    }, []);

    const handleKeyDown = (event) => {
        event.stopPropagation();
        if (event.isComposing || event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === 'Escape' && !event.defaultPrevented) {
            event.preventDefault();
            onClose();
        } else if (event.key === 'Tab') {
            // Dropdown menus are portaled too, but remain part of this dialog's
            // keyboard sequence while open.
            const floatingControls = [...document.querySelectorAll('[data-tn-floating-layer]')]
                .flatMap(layer => [...layer.querySelectorAll(focusableSelector)]);
            const controls = [...containerRef.current.querySelectorAll(focusableSelector), ...floatingControls]
                .filter(element => element.getClientRects().length && !element.closest('[inert], [aria-hidden="true"]'));
            const first = controls[0], last = controls.at(-1);
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last?.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first?.focus();
            }
        }
    };

    return createPortal(
        <div ref={containerRef} onKeyDown={handleKeyDown}>
            <TN_Dialog isOpen title={title} onClose={onClose} maxWidth="900px"
                bodyStyle={{ minHeight: 0, paddingTop: '12px', maxHeight: 'none', overscrollBehavior: 'contain' }}
                footer={<div className={styles.dialogFooter}>
                    <p>{t('settings.editorSettings.previewHint')}</p>
                    <TN_Button variant="secondary" size="small" borderRadius="8px" onClick={onClose}>{t('common.close')}</TN_Button>
                </div>}>
                <div className={styles.dialogType} data-editor-type>
                    <span className={styles.optionLabel}>{t('settings.editorSettings.type')}</span>
                    <SettingsSelect label={t('settings.editorSettings.type')} value={value} options={options} onChange={onChange} />
                </div>
                <div className={styles.workspace}>{children}</div>
            </TN_Dialog>
        </div>, document.body,
    );
}
