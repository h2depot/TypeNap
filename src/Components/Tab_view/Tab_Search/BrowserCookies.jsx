import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Cookie } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Reload, Search, Trash2 } from '../../../assets/IconList';
import { TN_Button, TN_CheckBox, TN_TextField } from '../../TNDesignSystem';
import { AppSurface } from '../../Workspace/AppBackground';
import styles from './BrowserHistory.module.css';
import cookieStyles from './BrowserCookies.module.css';

const PAGE_SIZE = 100;
const EMPTY = [];
const normalize = value => value.normalize('NFKC').toLocaleLowerCase();
const idOf = ({ domain, name, path }) => JSON.stringify([domain, name, path]);

export default function BrowserCookies({ isActive }) {
    const { t, i18n } = useTranslation();
    const [snapshot, setSnapshot] = useState(null);
    const [query, setQuery] = useState('');
    const [selected, setSelected] = useState(() => new Set());
    const [limit, setLimit] = useState(PAGE_SIZE);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [confirmClear, setConfirmClear] = useState(false);
    const pending = useRef(false);
    const clearButton = useRef(null);
    const cancelButton = useRef(null);
    const titleId = useId();
    const confirmId = useId();

    const update = useCallback(async (selection) => {
        if (pending.current) return;
        pending.current = true;
        setBusy(true);
        setError('');
        try {
            const next = selection
                ? await invoke('browser_cookies_delete', { selection })
                : await invoke('browser_cookies_snapshot');
            setSnapshot(next);
            if (selection) setConfirmClear(false);
            const keys = new Set(next.entries.map(entry => idOf(entry.key)));
            setSelected(current => new Set([...current].filter(id => keys.has(id))));
        } catch {
            setError(selection ? 'deleteFailed' : 'loadFailed');
        } finally {
            pending.current = false;
            setBusy(false);
        }
    }, []);

    useEffect(() => {
        if (isActive) void update();
    }, [isActive, update]);

    useEffect(() => {
        if (confirmClear) cancelButton.current?.focus();
    }, [confirmClear]);

    const entries = snapshot?.entries ?? EMPTY;
    const term = normalize(query.trim());
    const filtered = useMemo(() => entries.filter(({ key }) =>
        !term || [key.domain, key.name, key.path].some(value => normalize(value).includes(term))
    ), [entries, term]);
    const selectedKeys = filtered.filter(entry => selected.has(idOf(entry.key))).map(entry => entry.key);
    const allSelected = filtered.length > 0 && selectedKeys.length === filtered.length;
    const groups = useMemo(() => {
        const grouped = new Map();
        for (const entry of filtered.slice(0, limit)) {
            const { domain } = entry.key;
            if (!grouped.has(domain)) grouped.set(domain, []);
            grouped.get(domain).push(entry);
        }
        return [...grouped];
    }, [filtered, limit]);
    const date = useMemo(() => new Intl.DateTimeFormat(i18n.resolvedLanguage, {
        dateStyle: 'medium', timeStyle: 'short',
    }), [i18n.resolvedLanguage]);

    const remove = keys => update({ type: 'selected', keys });
    const changeSelection = (id, checked) => setSelected(current => {
        const next = new Set(current);
        if (checked) next.add(id);
        else next.delete(id);
        return next;
    });

    return <section className={styles.history} aria-labelledby={titleId} aria-busy={busy}>
        <AppSurface />
        <div className={styles.scroll}>
            <div className={styles.content}>
                <header className={styles.header}>
                    <h1 id={titleId}><Cookie size={26} aria-hidden="true" />{t('browserCookies.title')}</h1>
                    <TN_Button size="small" variant="secondary" disabled={busy}
                        onClick={() => update()}>
                        <Reload size={16} aria-hidden="true" />{t('browserCookies.refresh')}
                    </TN_Button>
                </header>
                <TN_TextField inputMode="search" value={query} disabled={!snapshot}
                    aria-label={t('browserCookies.search')} placeholder={t('browserCookies.search')}
                    icon={<Search size={18} aria-hidden="true" />} borderRadius="10px"
                    onChange={event => {
                        setQuery(event.target.value);
                        setSelected(new Set());
                        setLimit(PAGE_SIZE);
                    }} />

                {snapshot && <>
                    <div className={styles.summary} role="status">
                        {term ? t('browserCookies.resultCount', { count: filtered.length, total: entries.length })
                            : t('browserCookies.count', { count: entries.length })}
                    </div>
                    <div className={styles.toolbar}>
                        <TN_CheckBox size="small" checked={allSelected} disabled={busy || !filtered.length}
                            indeterminate={selectedKeys.length > 0 && !allSelected}
                            label={t(term ? 'browserHistory.selectResults' : 'browserHistory.selectAll')}
                            onChange={checked => setSelected(checked ? new Set(filtered.map(entry => idOf(entry.key))) : new Set())} />
                        {!!selectedKeys.length && <TN_Button size="small" variant="secondary" disabled={busy}
                            onClick={() => remove(selectedKeys)}>{t('browserCookies.deleteSelected', { count: selectedKeys.length })}</TN_Button>}
                        <button ref={clearButton} type="button" className={styles.clearButton}
                            disabled={busy || !entries.length} aria-expanded={confirmClear}
                            aria-controls={confirmClear ? confirmId : undefined}
                            onClick={() => setConfirmClear(value => !value)}>
                            <Trash2 size={17} aria-hidden="true" />{t('browserCookies.clearAll')}
                        </button>
                    </div>
                    {confirmClear && <div className={styles.confirmation} id={confirmId}>
                        <p>{t('browserCookies.clearPrompt', { count: entries.length })}</p>
                        <button ref={cancelButton} type="button" disabled={busy} onClick={() => {
                            setConfirmClear(false);
                            clearButton.current?.focus();
                        }}>{t('common.cancel')}</button>
                        <TN_Button size="small" variant="danger" disabled={busy}
                            onClick={() => update({ type: 'all' })}>{t('browserCookies.clearAll')}</TN_Button>
                    </div>}
                </>}

                {(error || snapshot?.deleteFailed) && <p role="alert" className={styles.notice}>
                    {t(`browserCookies.${error || 'deleteFailed'}`)}
                </p>}
                {snapshot?.writeFailed && <p role="alert" className={styles.notice}>{t('browserCookies.writeFailed')}</p>}
                {!snapshot && !error && <p className={styles.empty}>{t('common.loading')}</p>}
                {snapshot && !filtered.length && <p className={styles.empty}>{t(term ? 'browserCookies.noResults' : 'browserCookies.empty')}</p>}

                {groups.map(([domain, cookies]) => <section key={domain} className={styles.day}>
                    <h2 className={cookieStyles.domain}>{domain}</h2>
                    <ul className={styles.visits} role="list">
                        {cookies.map(({ key, expiresAt, secure, httpOnly }) => {
                            const id = idOf(key);
                            const checked = selected.has(id);
                            const labels = { name: key.name, domain, path: key.path };
                            const expiration = expiresAt === null ? null : new Date(expiresAt * 1000);
                            return <li key={id} className={`${styles.visit} ${cookieStyles.row}`} data-selected={checked || undefined}>
                                <TN_CheckBox size="small" checked={checked} disabled={busy}
                                    aria-label={t('browserCookies.selectCookie', labels)}
                                    onChange={checked => changeSelection(id, checked)} />
                                <div className={cookieStyles.identity}>
                                    <strong>{key.name}</strong>
                                    <span>{t('browserCookies.path', { path: key.path })}</span>
                                </div>
                                <div className={cookieStyles.details}>
                                    {expiration ? <time dateTime={expiration.toISOString()}>
                                        {t('browserCookies.expires', { date: date.format(expiration) })}
                                    </time> : <span>{t('browserCookies.session')}</span>}
                                    {(secure || httpOnly) && <span>{[secure && 'Secure', httpOnly && 'HttpOnly'].filter(Boolean).join(' · ')}</span>}
                                </div>
                                <button type="button" className={styles.iconButton} disabled={busy}
                                    aria-label={t('browserCookies.deleteCookie', labels)}
                                    title={t('browserCookies.deleteCookie', labels)}
                                    onClick={() => remove([key])}><Trash2 size={17} aria-hidden="true" /></button>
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
