import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TN_Button, TN_Dialog } from '../../../TNDesignSystem';
import TN_ColorPalette from '../../../TNDesignSystem/TN_ColorPalette';
import { ACCENT_COLORS, getAccentColor } from '../../../../Constants/accentColors';
import { useAppSettings } from '../../../../store/saving/appSettings';
import styles from './accent_color_dialog.module.css';

function AccentColorPicker({ onClose }) {
    const { t } = useTranslation();
    const savedColor = useAppSettings((state) => state.settings.accentColor);
    const updateSetting = useAppSettings((state) => state.updateSetting);
    const [selectedColor, setSelectedColor] = useState(() => getAccentColor(savedColor).value);
    const accent = getAccentColor(selectedColor);

    return (
        <div className={styles.content} style={{ '--brand-accent': accent.value, '--tn-accent': accent.value, '--tn-focus': accent.value, '--tn-accent-contrast': accent.foreground }}>
            <p className={styles.description}>{t('settings.accentColor.description')}</p>
            <fieldset className={styles.picker}>
                <legend>{t('settings.accentColor.choose')}</legend>
                <TN_ColorPalette variant="labeled" aria-label={t('settings.accentColor.choose')}
                    options={ACCENT_COLORS.map(color => ({ value: color.value, color: color.value,
                        foreground: color.foreground, label: t(`settings.accentColor.colors.${color.id}`) }))}
                    value={selectedColor} onChange={setSelectedColor} />
            </fieldset>
            <div className={styles.actions}>
                <TN_Button variant="secondary" borderRadius="6px" onClick={onClose}>{t('common.cancel')}</TN_Button>
                <TN_Button variant="proceed" borderRadius="6px" onClick={() => {
                    updateSetting('accentColor', selectedColor);
                    onClose();
                }}>{t('common.confirm')}</TN_Button>
            </div>
        </div>
    );
}

export default function AccentColorDialog({ isOpen, onClose }) {
    const { t } = useTranslation();
    const containerRef = useRef(null);

    useEffect(() => {
        if (!isOpen) return;
        const previousFocus = document.activeElement;
        containerRef.current?.querySelector('input:checked')?.focus();
        return () => previousFocus?.focus();
    }, [isOpen]);

    const handleKeyDown = (event) => {
        if (!isOpen) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onClose();
        } else if (event.key === 'Tab') {
            const controls = [...containerRef.current.querySelectorAll('button:not(:disabled), input:checked')];
            const first = controls[0];
            const last = controls[controls.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last?.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first?.focus();
            }
        }
    };

    return (
        <div ref={containerRef} onKeyDown={handleKeyDown}>
            <TN_Dialog isOpen={isOpen} onClose={onClose} title={t('settings.accentColor.title')} maxWidth="520px">
                {isOpen && <AccentColorPicker onClose={onClose} />}
            </TN_Dialog>
        </div>
    );
}
