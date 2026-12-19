import { isTauri } from '@tauri-apps/api/core';
import { usesNativeBrowser } from '../Components/Browser/platform';
import LegacyTabPages from './LegacyTabPages';
import { useRef } from 'react';
import { motion } from 'framer-motion';
import useTabSwipe from './useTabSwipe';
import './TabPages.css';

function MotionTabPages({ tabs, selectedIndex, isActive, onSelect, keepMounted, children }) {
    const viewportRef = useRef(null);
    const { x, moving } = useTabSwipe({ tabs, selectedIndex, isActive, onSelect, viewportRef });
    return <div ref={viewportRef} className="tab-pages" data-tab-viewport>
        <motion.div className="tab-pages__track" style={{ x }}>
            {tabs.map((tab, index) => {
                const selected = index === selectedIndex;
                const visible = isActive && (selected || (moving && Math.abs(index - selectedIndex) <= 1));
                return <div key={tab.id} className="tab-pages__page" data-workspace-tab-type={tab.type}
                    data-tab-page={tab.id} inert={!isActive || !selected} aria-hidden={!isActive || !selected}>
                    <div className="tab-pages__body" hidden={!visible}>
                        {(visible || keepMounted(tab)) && children(tab, { isActive: isActive && selected, isVisible: visible })}
                    </div>
                </div>;
            })}
        </motion.div>
    </div>;
}

// Native layout for macOS/Linux is migrated on those machines. Keep their
// existing pager until then; never slide an unsynchronized native surface.
export default function TabPages(props) {
    return isTauri() && !usesNativeBrowser() ? <LegacyTabPages {...props} /> : <MotionTabPages {...props} />;
}
