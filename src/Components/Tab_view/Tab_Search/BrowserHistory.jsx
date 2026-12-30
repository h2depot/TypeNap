import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { useTranslation } from 'react-i18next';
import { EllipsisVertical, ListView, Search, Trash2 } from '../../../assets/IconList';
import { useTabStore } from '../../../store/tabStore';
import { useToastStore } from '../../../store/toastStore';
import { TN_Button, TN_CheckBox, TN_TextField, TN_Toggle } from '../../TNDesignSystem';
import TN_FloatingLayer from '../../TNDesignSystem/TN_FloatingLayer';
import { AppSurface } from '../../Workspace/AppBackground';
import { SiteIcon } from './SiteIcon';
import styles from './BrowserHistory.module.css';

const PAGE_SIZE = 100;
const EMPTY_VISITS = [];
const normalizeSearch = (value) => value.normalize('NFKC').toLocaleLowerCase();

function formatSize(bytes, locale) {
    const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte'];
    let unit = 0;
    while (bytes >= 1000 && unit < units.length - 1) {
        bytes /= 1000;
        unit += 1;
    }
    return new Intl.NumberFormat(locale, {
        style: 'unit', unit: units[unit], unitDisplay: 'short', maximumFractionDigits: 1,
    }).format(bytes);
}

function VisitActions({ title, disabled, onCopy, onDelete }) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const trigger = useRef(null);
    const panel = useRef(null);
    const panelId = useId();

    useEffect(() => {
        if (!open) return;
        panel.current?.querySelector('button')?.focus();
        const dismiss = (event) => {
            if (!trigger.current?.contains(event.target) && !panel.current?.contains(event.target)) setOpen(false);
        };
        document.addEventListener('pointerdown', dismiss);
        document.addEventListener('focusin', dismiss);
        return () => {
            document.removeEventListener('pointerdown', dismiss);
            document.removeEventListener('focusin', dismiss);
        };
    }, [open]);

    const close = () => {
        setOpen(false);
        trigger.current?.focus();
    };
    return <>
        <button type="button" ref={trigger} className={styles.iconButton} disabled={disabled}
            aria-label={t('browserHistory.actions', { title })} aria-expanded={open}
            aria-controls={open ? panelId : undefined} onClick={() => setOpen(value => !value)}>
            <EllipsisVertical size={18} aria-hidden="true" />
        </button>
        {open && <TN_FloatingLayer anchorRef={trigger} interactive>
            <div ref={panel} id={panelId} data-tn-popup-panel className={styles.actionPanel}
                onKeyDown={(event) => {
                    if (event.key === 'Escape') { event.stopPropagation(); close(); }
                }}>
                <button type="button" onClick={() => { close(); onCopy(); }}>{t('browserHistory.copyUrl')}</button>
                <button type="button" className={styles.deleteAction} onClick={() => { close(); onDelete(); }}>
                    {t('browserHistory.deleteVisit')}
                </button>
            </div>
        </TN_FloatingLayer>}
    </>;
}

export default function BrowserHistory({ isActive }) {
    const { t, i18n } = useTranslation();
    const locale = i18n.resolvedLanguage;
    const [snapshot, setSnapshot] = useState(null);
    const [loadError, setLoadError] = useState('');
    const [actionError, setActionError] = useState('');
    const [query, setQuery] = useState('');
    const [selected, setSelected] = useState(() => new Set());
    const [limit, setLimit] = useState(PAGE_SIZE);
    const [confirmClear, setConfirmClear] = useState(false);
    const [busy, setBusy] = useState(false);
    const busyRef = useRef(false);
    const request = useRef(0);
    const clearButton = useRef(null);
    const cancelButton = useRef(null);
    const titleId = useId();
    const confirmationId = useId();

    const refresh = useCallback(async () => {
        if (busyRef.current) return;
        const current = ++request.current;
        try {
            const next = await invoke('browser_history_snapshot');
            if (current === request.current) { setSnapshot(next); setLoadError(''); }
        } catch (error) {
            if (current === request.current) setLoadError(String(error));
        }
    }, []);

    useEffect(() => {
        if (!isActive) return;
        let disposed = false;
        let timer;
        const listener = getCurrentWebview().listen('browser-history-changed', () => {
            if (disposed || timer) return;
            timer = setTimeout(() => { timer = undefined; void refresh(); }, 100);
        });
        void listener.then(() => { if (!disposed) void refresh(); }).catch(() => {
            if (!disposed) void refresh();
        });
        return () => {
            disposed = true;
            clearTimeout(timer);
            request.current += 1;
            void listener.then(unlisten => unlisten()).catch(() => {});
        };
    }, [isActive, refresh]);

    useEffect(() => {
        if (confirmClear) cancelButton.current?.focus();
    }, [confirmClear]);

    const visits = snapshot?.visits ?? EMPTY_VISITS;
    const term = normalizeSearch(query.trim());
    const filtered = useMemo(() => term ? visits.filter(visit =>
        normalizeSearch(visit.title).includes(term) || normalizeSearch(visit.url).includes(term)
    ) : visits, [visits, term]);
    const selectedIds = filtered.filter(visit => selected.has(visit.id)).map(visit => visit.id);
    const allSelected = filtered.length > 0 && selectedIds.length === filtered.length;
    const days = useMemo(() => {
        const dateLabel = new Intl.DateTimeFormat(locale, { dateStyle: 'full' });
        const timeLabel = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' });
        const groups = new Map();
        for (const visit of filtered.slice(0, limit)) {
            const date = new Date(visit.visitedAt);
            const day = dateLabel.format(date);
            if (!groups.has(day)) groups.set(day, []);
            groups.get(day).push({ visit, time: timeLabel.format(date) });
        }
        return [...groups];
    }, [filtered, limit, locale]);

    const mutate = async (command, args, afterSave) => {
        if (busyRef.current) return;
        busyRef.current = true;
        request.current += 1;
        setBusy(true);
        setActionError('');
        try {
            setSnapshot(await invoke(command, args));
            setLoadError('');
            afterSave?.();
        } catch (error) {
            setActionError(String(error));
        } finally {
            busyRef.current = false;
            setBusy(false);
            void refresh();
        }
    };

    const remove = (ids) => mutate('browser_history_delete', { ids }, () => {
        if (ids === null) {
            setSelected(new Set());
            setConfirmClear(false);
        } else {
            setSelected(current => {
                const next = new Set(current);
                for (const id of ids) next.delete(id);
                return next;
            });
        }
    });

    const copyUrl = async (url) => {
        try {
            await navigator.clipboard.writeText(url);
            useToastStore.getState().addToast(t('browserHistory.copied'), 'success');
        } catch (error) {
            useToastStore.getState().addToast(t('browserHistory.copyFailed', { error: String(error) }), 'error');
        }
    };

    return <section className={styles.history} aria-labelledby={titleId}>
        <AppSurface />
        <div className={styles.scroll}>
            <div className={styles.content}>
                <header className={styles.header}>
                    <h1 id={titleId}><ListView size={28} aria-hidden="true" />{t('browserHistory.title')}</h1>
                    {snapshot && <TN_Toggle isOn={snapshot.recording} disabled={busy} scale={0.65}
                        label={t('browserHistory.recording')} onToggle={() => mutate('browser_history_set_recording', { enabled: !snapshot.recording })} />}
                </header>

                <TN_TextField inputMode="search" value={query} disabled={!snapshot}
                    aria-label={t('browserHistory.search')} placeholder={t('browserHistory.search')}
                    icon={<Search size={18} aria-hidden="true" />} borderRadius="10px"
                    onChange={event => {
                        setQuery(event.target.value);
                        setSelected(new Set());
                        setLimit(PAGE_SIZE);
                    }} />

                {snapshot && <>
                    <div className={styles.summary} role="status">
                        <span>{term ? t('browserHistory.resultCount', { count: filtered.length, total: visits.length })
                            : t('browserHistory.count', { count: visits.length })}</span>
                        <span>{t('browserHistory.size', { size: formatSize(snapshot.bytes, locale) })}</span>
                    </div>
                    <div className={styles.toolbar}>
                        <TN_CheckBox size="small" checked={allSelected} disabled={busy || !filtered.length}
                            indeterminate={selectedIds.length > 0 && !allSelected}
                            label={t(term ? 'browserHistory.selectResults' : 'browserHistory.selectAll')}
                            onChange={checked => setSelected(checked ? new Set(filtered.map(visit => visit.id)) : new Set())} />
                        {!!selectedIds.length && <TN_Button size="small" variant="secondary" disabled={busy}
                            onClick={() => remove(selectedIds)}>{t('browserHistory.deleteSelected', { count: selectedIds.length })}</TN_Button>}
                        <button ref={clearButton} type="button" className={styles.clearButton}
                            disabled={busy || !visits.length} aria-expanded={confirmClear} aria-controls={confirmClear ? confirmationId : undefined}
                            onClick={() => setConfirmClear(value => !value)}>
                            <Trash2 size={17} aria-hidden="true" />{t('browserHistory.clearAll')}
                        </button>
                    </div>
                    {confirmClear && <div className={styles.confirmation} id={confirmationId}>
                        <p>{t('browserHistory.clearPrompt', { count: visits.length })}</p>
                        <button ref={cancelButton} type="button" disabled={busy} onClick={() => {
                            setConfirmClear(false);
                            clearButton.current?.focus();
                        }}>{t('common.cancel')}</button>
                        <TN_Button size="small" variant="danger" disabled={busy} onClick={() => remove(null)}>{t('browserHistory.clearAll')}</TN_Button>
                    </div>}
                </>}

                {loadError && <p role="alert" className={styles.notice}>
                    {t('browserHistory.loadFailed', { error: loadError })} <button type="button" onClick={refresh}>{t('browserHistory.retry')}</button>
                </p>}
                {actionError && <p role="alert" className={styles.notice}>{t('browserHistory.actionFailed', { error: actionError })}</p>}
                {snapshot?.writeFailed && <p role="alert" className={styles.notice}>{t('browserHistory.writeFailed')}</p>}
                {!snapshot && !loadError && <p role="status" className={styles.empty}>{t('common.loading')}</p>}
                {snapshot && !filtered.length && <p className={styles.empty}>{t(term ? 'browserHistory.noResults' : 'browserHistory.empty')}</p>}

                {days.map(([day, entries]) => <section key={day} className={styles.day}>
                    <h2>{day}</h2>
                    <ul className={styles.visits} role="list">
                        {entries.map(({ visit, time }) => {
                            const checked = selected.has(visit.id);
                            const title = visit.title || visit.url;
                            const site = new URL(visit.url).hostname;
                            const icon = snapshot.icons[visit.icon];
                            return <li key={visit.id} className={styles.visit} data-selected={checked || undefined}>
                                <TN_CheckBox size="small" checked={checked} disabled={busy}
                                    aria-label={t('browserHistory.selectVisit', { title, time })}
                                    onChange={value => {
                                        setSelected(current => {
                                            const next = new Set(current);
                                            if (value) next.add(visit.id); else next.delete(visit.id);
                                            return next;
                                        });
                                    }} />
                                <time dateTime={visit.visitedAt}>{time}</time>
                                <SiteIcon size={20} icon={typeof icon === 'string' && icon.startsWith('data:image/') ? icon : null} />
                                <div className={styles.page}>
                                    <button type="button" className={styles.pageLink} title={visit.url}
                                        onClick={() => useTabStore.getState().addTab('search', title, { url: visit.url })}>{title}</button>
                                    <span className={styles.site} title={visit.url}>{site}</span>
                                </div>
                                <VisitActions title={title} disabled={busy} onCopy={() => copyUrl(visit.url)} onDelete={() => remove([visit.id])} />
                            </li>;
                        })}
                    </ul>
                </section>)}
                {filtered.length > limit && <TN_Button size="small" variant="secondary"
                    onClick={() => setLimit(value => value + PAGE_SIZE)}>{t('browserHistory.showMore')}</TN_Button>}
            </div>
        </div>
    </section>;
}
