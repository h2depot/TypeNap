import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import TabPages from '../../src/InputEvent/TabPages';
import { useNativeBrowser } from '../../src/Components/Browser/useNativeBrowser';
import { useBrowserStore } from '../../src/store/webbrowser/browserStore';
import { useContextMenuStore } from '../../src/store/contextMenuStore';
import NomalContextMenu from '../../src/Components/ContextMenu/NomalContextMenu';
import TN_Tooltip from '../../src/Components/TNDesignSystem/TN_Tooltip';
import { Copy } from '../../src/assets/IconList';

const tabs = [{ id: 'integration-a', type: 'search' }, { id: 'integration-dom', type: 'work' }, { id: 'integration-b', type: 'search' }];
function NativePage({ tabId, isActive, isVisible }) {
    const ref = useRef(null);
    const [ever, setEver] = useState(isActive);
    const [label, setLabel] = useState('');
    const [error, setError] = useState('');
    useEffect(() => { if (isActive) setEver(true); }, [isActive]);
    useNativeBrowser({ elementRef: ref, tabId, url: 'https://example.com', enabled: ever,
        visible: isVisible, interactive: isActive,
        onReady: value => { useBrowserStore.getState().registerWebview(tabId, value); setLabel(value); },
        onClosed: value => useBrowserStore.getState().unregisterWebview(tabId, value), onError: setError });
    return <section style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
        <output>{tabId} {label} {error}</output><div ref={ref} style={{ flex: 1 }} />
    </section>;
}
function App() {
    const [selected, setSelected] = useState(0), [result, setResult] = useState('');
    const labels = useBrowserStore(state => state.webviews);
    useEffect(() => {
        const close = event => { if (!event.target.closest('#nomal-context-menu')) useContextMenuStore.getState().closeMenu(); };
        const escape = event => { if (event.key === 'Escape') useContextMenuStore.getState().closeMenu(); };
        window.addEventListener('pointerdown', close, true); window.addEventListener('keydown', escape);
        return () => { window.removeEventListener('pointerdown', close, true); window.removeEventListener('keydown', escape); };
    }, []);
    const navigate = async url => {
        try { await useBrowserStore.getState().navigate(tabs[selected].id, url); setResult(url); } catch (error) { setResult(String(error)); }
    };
    const history = async action => {
        try { await useBrowserStore.getState()[action](tabs[selected].id); setResult(JSON.stringify(await useBrowserStore.getState().navigationState(tabs[selected].id))); }
        catch (error) { setResult(String(error)); }
    };
    return <main style={{ height: 'calc(100vh - 24px)', display: 'flex', flexDirection: 'column', padding: 12, gap: 8 }}>
        <header style={{ display: 'flex', gap: 10 }}>
            {tabs.map((tab, index) => <button key={tab.id} onClick={() => setSelected(index)}>Tab {index + 1}</button>)}
            <button onClick={() => navigate('https://www.iana.org/help/example-domains')}>Navigate IANA</button>
            <button onClick={() => history('back')}>Back</button><button onClick={() => history('forward')}>Forward</button>
            <TN_Tooltip content="TypeNap tooltip"><button>Tooltip</button></TN_Tooltip>
            <button onClick={() => useContextMenuStore.getState().showMenu(450, 170, [
                { label: 'App icon retained', icon: Copy, onClick: () => setResult('App icon action worked') },
                { label: 'TabLauncher retained', submenu: true },
            ])}>App menu</button>
        </header>
        <output>Selected: {selected + 1}; Native views: {Object.keys(labels).length}; {result}</output>
        <div style={{ flex: 1, minHeight: 0 }}>
            <TabPages tabs={tabs} selectedIndex={selected} isActive onSelect={setSelected} keepMounted={() => true}>
                {(tab, page) => tab.type === 'search' ? <NativePage tabId={tab.id} {...page} /> :
                    <div style={{ height: '100%', padding: 40, background: '#f6dfb8' }}><h1>DOM page</h1><p>Swipe here to a native page.</p><textarea aria-label="Retained text" defaultValue="preserved text" /></div>}
            </TabPages>
        </div>
        <NomalContextMenu />
    </main>;
}
createRoot(document.getElementById('root')).render(<React.StrictMode><App /></React.StrictMode>);
