import { create } from 'zustand';

// Current views belong to tab instances and are not part of saved tab props.
export const useTabViewStore = create((set) => ({
    labels: {},
    setLabel: (tabId, label) => set(state => {
        if (!tabId || state.labels[tabId] === label) return state;
        return { labels: { ...state.labels, [tabId]: label } };
    }),
    removeLabel: (tabId) => set(state => {
        if (!Object.hasOwn(state.labels, tabId)) return state;
        const labels = { ...state.labels };
        delete labels[tabId];
        return { labels };
    }),
}));
