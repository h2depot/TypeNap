import './TN_Selection.css';
import TN_FloatingLayer from './TN_FloatingLayer';
import { useTNTheme } from './theme';
import { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { getMenuSizing } from './menuSizing';

const TN_Menu = ({ trigger, items = [], theme: themeOverride, placement = 'auto', size = 'medium' }) => {
  const theme = useTNTheme(themeOverride);
  const sizing = getMenuSizing(size);
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef(null);
  const popupRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target) && !popupRef.current?.contains(event.target)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handleClickOutside, true);
    return () => {
      document.removeEventListener('pointerdown', handleClickOutside, true);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const bgColor = theme === 'light' ? '#C9C9C9' : '#363636';
  const borderColor = theme === 'light' ? '#232b69' : '#D4CFBF';
  const textColor = theme === 'light' ? 'var(--ui-text-primary-light)' : 'var(--ui-text-primary-dark)';

  return (
    <div data-tn-ui data-theme={theme}
      ref={menuRef} 
      style={{ 
        position: 'relative', 
        display: 'inline-flex',
        zIndex: isOpen ? 50 : undefined
      }}
    >
      {/* Trigger element container */}
      {trigger && (
        <div 
          onClick={(e) => {
            e.stopPropagation();
            setIsOpen(!isOpen);
          }}
          style={{ display: 'inline-flex' }}
        >
          {trigger}
        </div>
      )}

      {/* Action Menu Popover */}
      <AnimatePresence>
        {isOpen && (
          <TN_FloatingLayer anchorRef={menuRef} interactive placement={placement} theme={theme}>
          <motion.div
            data-tn-popup-panel
            data-tn-menu-size={sizing.name}
            ref={popupRef}
            initial={{ opacity: 0, y: -10, scale: 0.95 }}
            animate={{ opacity: 1, y: 8, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.95 }}
            transition={{ type: "spring", stiffness: 400, damping: 30 }}
            style={{
              ...sizing.style,
              WebkitUserSelect: 'none',
              userSelect: 'none',
              position: 'absolute',
              top: 'var(--tn-popup-top, 100%)',
              bottom: 'var(--tn-popup-bottom, auto)',
              maxHeight: 'var(--tn-popup-max-height)',
              boxSizing: 'border-box',
              pointerEvents: 'auto',
              right: 0, // align menu with right edge of the trigger button
              width: 'max-content',
              minWidth: 'var(--tn-menu-minWidth)',
              maxWidth: 'calc(100vw - 24px)',
              background: bgColor,
              borderRadius: 'var(--tn-menu-radius)',
              border: `max(2px, var(--tn-menu-border)) solid ${borderColor}`,
              boxShadow: theme === 'light' ? '0 10px 25px rgba(0,0,0,0.1)' : '0 10px 25px rgba(0,0,0,0.4)',
              padding: 'var(--tn-menu-padding)',
              zIndex: 100,
              overflowY: 'auto',
              overscrollBehavior: 'contain'
            }}
          >
            {items.map((item, index) => {
              const isDanger = item.isDanger;
              const itemTextColor = isDanger ? 'var(--theme-red)' : textColor;
              
              return (
                <motion.div data-tn-ui
                  key={index}
                  whileHover={{
                    x: 4,
                    backgroundColor: theme === 'light'
                      ? (isDanger ? 'rgba(160, 73, 64, 0.15)' : 'rgba(34, 44, 149, 0.1)')
                      : (isDanger ? 'rgba(160, 73, 64, 0.15)' : 'rgba(217, 217, 217, 0.1)')
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    item.onClick?.(e);
                    setIsOpen(false);
                  }}
                  style={{
                    padding: 'var(--tn-menu-rowPadding)',
                    minHeight: 'var(--tn-menu-row)',
                    boxSizing: 'border-box',
                    borderRadius: 'var(--tn-menu-itemRadius)',
                    cursor: 'pointer',
                    fontSize: 'var(--tn-menu-font)',
                    lineHeight: 'var(--tn-menu-line)',
                    whiteSpace: 'nowrap',
                    color: itemTextColor,
                    fontWeight: 'var(--font-weight-ui, 700)',
                    transition: 'all 0.2s ease',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'flex-start'
                  }}
                >
                  {item.label}
                </motion.div>
              );
            })}
          </motion.div>
          </TN_FloatingLayer>
        )}
      </AnimatePresence>
    </div>
  );
};

export default TN_Menu;
