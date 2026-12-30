import { useTranslation } from "react-i18next";
import { useTabStore } from "../../store/tabStore";
import { TN_Button } from "../TNDesignSystem";
import TypeNapLogo from "../TypeNapLogo/TypeNapLogo";
import { workspaceTabTypes } from "./workspaceTabTypes";
import styles from "./workspace.module.css";
import ContentZoom from './ContentZoom';
import TabPages from '../../InputEvent/TabPages';
import { AppSurface } from './AppBackground';

export default function WorkspaceContent({ isActive }) {
    const { t } = useTranslation();
    const { tabsList, selectedIndex, setAppMode, addTab } = useTabStore();
    const activeTab = tabsList[selectedIndex];
    return (
        <div className={styles.content} data-browser-viewport data-shell-viewport data-workspace-tab-content={isActive ? '' : undefined}>
            {!activeTab && <AppSurface />}
            {activeTab && <TabPages tabs={tabsList} selectedIndex={selectedIndex} isActive={isActive}
                keepMounted={tab => workspaceTabTypes[tab.type]?.keepMounted}>
                {(tab, page) => {
                    const Content = workspaceTabTypes[tab.type]?.component;
                    return <ContentZoom>{Content ? <Content {...tab.props} tabId={tab.id} isRestored={tab.isRestored} {...page} /> : t("tabs.noContent")}</ContentZoom>;
                }}
            </TabPages>}
            {!activeTab && <ContentZoom><div className={styles.empty}>
                <div className={styles.workspaceIntro}>
                    <TypeNapLogo className={styles.workspaceLogo} />
                    <h1>{t("navigation.workspace")}</h1>
                    <div className={styles.introActions}>
                        <TN_Button variant="secondary" onClick={() => setAppMode("library")}>{t("navigation.chooseStory")}</TN_Button>
                        <TN_Button variant="secondary" onClick={() => addTab("search", "Search")}>{t("navigation.addSearch")}</TN_Button>
                    </div>
                </div>
            </div></ContentZoom>}
        </div>
    );
}
