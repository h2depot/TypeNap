import { BookClose_TN, Import, ListView, Page, Search } from "../../assets/IconList";
import { Cookie } from 'lucide-react';
import TabStory from "../Tab_view/Tab_Story/tab_story";
import TabWork from "../Tab_view/Tab_Work/tab_work";
import TabSearch from "../Tab_view/Tab_Search/tab_search";
import BrowserHistory from "../Tab_view/Tab_Search/BrowserHistory";
import BrowserCookies from "../Tab_view/Tab_Search/BrowserCookies";
import BrowserDownloads from "../Tab_view/Tab_Search/BrowserDownloads";

// Add future dynamic tab renderers here. Fixed views never enter this registry.
export const workspaceTabTypes = {
    story: { component: TabStory, icon: BookClose_TN, keepMounted: true },
    work: { component: TabWork, icon: Page },
    search: { component: TabSearch, icon: Search, keepMounted: true },
    browserHistory: { component: BrowserHistory, icon: ListView },
    browserDownloads: { component: BrowserDownloads, icon: Import },
    browserCookies: { component: BrowserCookies, icon: Cookie },
};
