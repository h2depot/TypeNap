import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'zustand/vanilla';
import { startDocumentAutosave } from './documentAutosave.js';

const wait = () => new Promise(resolve => setTimeout(resolve, 40));
const fixture = (save) => {
    const documents = createStore(() => ({ workspaces: {} }));
    const settings = createStore(() => ({ isReady: true, settings: { autoSave: false } }));
    const edit = (id, content, extra = {}) => documents.setState(state => ({ workspaces: {
        ...state.workspaces, [id]: { ...state.workspaces[id], content, isEdited: true, ...extra },
    } }));
    const mode = autoSave => settings.setState({ settings: { autoSave } });
    const stop = startDocumentAutosave({ documents, settings, delay: 5, save });
    return { documents, settings, edit, mode, stop };
};

test('manual drafts stay in memory; enabling autosave saves the latest text and JSON independently', async t => {
    const writes = [];
    const f = fixture(async id => { writes.push([id, f.documents.getState().workspaces[id].content]); });
    t.after(f.stop);
    f.edit('text', 'first'); f.edit('json', '{"summary":"draft"}'); await wait();
    assert.deepEqual(writes, []);
    f.mode(true); f.edit('text', 'latest'); await wait();
    assert.deepEqual(writes.sort(), [['json', '{"summary":"draft"}'], ['text', 'latest']]);
});

test('disabling autosave cancels pending writes, and removed or unreadable sessions never save', async t => {
    const writes = [], f = fixture(async id => writes.push(id));
    t.after(f.stop);
    f.mode(true); f.edit('text', 'draft'); f.mode(false); await wait();
    assert.deepEqual(writes, []);
    f.edit('broken', 'bad', { loadError: 'unreadable' });
    f.edit('loading', '', { isLoading: true });
    f.mode(true);
    f.documents.setState(state => ({ workspaces: { broken: state.workspaces.broken, loading: state.workspaces.loading } }));
    await wait(); assert.deepEqual(writes, []);
});

test('failed autosaves do not retry endlessly; editing or re-enabling permits another attempt', async t => {
    let attempts = 0;
    const f = fixture(async () => { attempts++; throw new Error('fixture write failed'); });
    t.after(f.stop);
    f.mode(true); f.edit('text', 'draft'); await wait();
    f.documents.setState(state => ({ workspaces: { ...state.workspaces } }));
    await wait(); assert.equal(attempts, 1);
    f.edit('text', 'revised'); await wait(); assert.equal(attempts, 2);
    f.mode(false); f.mode(true); await wait(); assert.equal(attempts, 3);
});

test('edits made during a write remain dirty and save after the write completes', async t => {
    let release;
    const writes = [];
    const f = fixture(async id => {
        const snapshot = f.documents.getState().workspaces[id].content;
        writes.push(snapshot);
        f.documents.setState(state => ({ workspaces: { [id]: { ...state.workspaces[id], isSaving: true } } }));
        if (writes.length === 1) await new Promise(resolve => { release = resolve; });
        f.documents.setState(state => ({ workspaces: { [id]: { ...state.workspaces[id], isSaving: false,
            isEdited: state.workspaces[id].content !== snapshot } } }));
    });
    t.after(f.stop);
    f.mode(true); f.edit('text', 'first'); await wait();
    f.edit('text', 'latest'); release(); await wait();
    assert.deepEqual(writes, ['first', 'latest']);
    assert.equal(f.documents.getState().workspaces.text.isEdited, false);
});
