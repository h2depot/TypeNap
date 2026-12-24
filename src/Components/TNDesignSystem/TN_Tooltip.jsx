import './TN_Selection.css';
import TN_FloatingLayer from './TN_FloatingLayer';
import { useTNTheme } from './theme';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

const VIEWPORT_PADDING = 8;
const ANCHOR_GAP = 10;
const placements = {
  top: { opposite: 'bottom', vertical: true, rotation: 45, exit: { y: -5 } },
  bottom: { opposite: 'top', vertical: true, rotation: 225, exit: { y: 5 } },
  left: { opposite: 'right', vertical: false, rotation: -45, exit: { x: -5 } },
  right: { opposite: 'left', vertical: false, rotation: 135, exit: { x: 5 } },
};

const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

const TN_Tooltip = ({
  children,
  content,
  position = 'top',
  theme: themeOverride,
  delay = 0.2,
  subtle = false,
}) => {
  const theme = useTNTheme(themeOverride);
  const [isVisible, setIsVisible] = useState(false);
  const timeoutRef = useRef(null);
  const anchorRef = useRef(null);
  const tooltipRef = useRef(null);
  const tailRef = useRef(null);
  const placementRef = useRef('top');
  const paddingY = subtle ? 6 : 8;
  const preferred = Object.hasOwn(placements, position) ? position : 'top';

  const updatePosition = useCallback((anchor) => {
    const tooltip = tooltipRef.current;
    const tail = tailRef.current;
    if (!tooltip || !tail) return;

    const { clientWidth, clientHeight } = document.documentElement;
    const rightEdge = clientWidth - VIEWPORT_PADDING;
    const bottomEdge = clientHeight - VIEWPORT_PADDING;
    tooltip.style.maxWidth = `${Math.max(0, rightEdge - VIEWPORT_PADDING)}px`;
    tooltip.style.setProperty(
      '--tn-tooltip-content-max-height',
      `${Math.max(0, bottomEdge - VIEWPORT_PADDING - paddingY * 2 - 2)}px`,
    );

    const width = tooltip.offsetWidth;
    const height = tooltip.offsetHeight;
    const centerX = anchor.left + anchor.width / 2;
    const centerY = anchor.top + anchor.height / 2;
    const available = {
      top: anchor.top - VIEWPORT_PADDING - ANCHOR_GAP - height,
      bottom: bottomEdge - anchor.bottom - ANCHOR_GAP - height,
      left: anchor.left - VIEWPORT_PADDING - ANCHOR_GAP - width,
      right: rightEdge - anchor.right - ANCHOR_GAP - width,
    };
    const { opposite } = placements[preferred];
    const order = [
      preferred,
      opposite,
      ...Object.keys(placements).filter((side) => side !== preferred && side !== opposite),
    ];
    const placement = order.find((side) => available[side] >= 0)
      ?? order.reduce((best, side) => available[side] > available[best] ? side : best);
    placementRef.current = placement;

    const { vertical, rotation } = placements[placement];
    const centeredLeft = centerX - width / 2;
    const centeredTop = centerY - height / 2;
    const coordinates = {
      top: [centeredLeft, anchor.top - ANCHOR_GAP - height],
      bottom: [centeredLeft, anchor.bottom + ANCHOR_GAP],
      left: [anchor.left - ANCHOR_GAP - width, centeredTop],
      right: [anchor.right + ANCHOR_GAP, centeredTop],
    };
    const [targetLeft, targetTop] = coordinates[placement];
    const left = clamp(targetLeft, VIEWPORT_PADDING, rightEdge - width);
    const top = clamp(targetTop, VIEWPORT_PADDING, bottomEdge - height);

    // The floating layer uses the anchor's origin. Keep the tail aimed at the anchor after shifting.
    const tailInset = Math.min(subtle ? 12 : 16, (vertical ? width : height) / 2);
    const tailX = vertical ? clamp(centerX - left, tailInset, width - tailInset) : placement === 'left' ? width : 0;
    const tailY = vertical ? (placement === 'top' ? height : 0) : clamp(centerY - top, tailInset, height - tailInset);
    Object.assign(tooltip.style, { left: `${left - anchor.left}px`, top: `${top - anchor.top}px` });
    Object.assign(tail.style, {
      left: `${tailX - 1}px`,
      top: `${tailY - 1}px`,
      transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
    });
  }, [paddingY, preferred, subtle]);

  const clearShowTimer = () => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  };

  const showTooltip = () => {
    if (!content) return;
    clearShowTimer();

    timeoutRef.current = setTimeout(() => {
      setIsVisible(true);
      timeoutRef.current = null;
    }, delay * 100);
  };

  const hideTooltip = () => {
    clearShowTimer();
    setIsVisible(false);
  };

  useEffect(() => clearShowTimer, []);

  const bgColor = theme === 'light' ? '#C9C9C9' : '#363636';
  const textColor = theme === 'light' ? 'var(--ui-text-primary-light)' : 'var(--ui-text-primary-dark)';
  const borderColor = theme === 'light'
    ? 'rgba(54, 54, 54, 0.2)'
    : 'rgba(201, 201, 201, 0.2)';

  return (
    <div data-tn-ui data-theme={theme}
      ref={anchorRef}
      style={{
        position: 'relative',
        display: 'inline-flex',
        justifyContent: 'center',
        alignItems: 'center',
      }}
      onMouseEnter={showTooltip}
      onMouseLeave={hideTooltip}
      onFocus={showTooltip}
      onBlur={hideTooltip}
    >
      {children}

      <AnimatePresence>
        {isVisible && content && (
          <TN_FloatingLayer anchorRef={anchorRef} theme={theme} onAnchorMeasure={updatePosition}>
            <motion.div
              ref={tooltipRef}
              initial={false}
              animate={{ opacity: 1, x: 0, y: 0, scale: 1, transition: { duration: 0 } }}
              exit="hidden"
              variants={{
                hidden: () => ({
                  opacity: 0,
                  ...(subtle ? {} : { ...placements[placementRef.current].exit, scale: 0.95 }),
                  transition: { duration: 0.25, ease: 'easeIn' },
                }),
              }}
              style={{
                position: 'absolute',
                width: 'max-content',
                zIndex: 1000,
                pointerEvents: 'none',
              }}
            >
              <div
                data-browser-overlay
                role="tooltip"
                style={{
                  position: 'relative',
                  background: bgColor,
                  backdropFilter: 'blur(8px)',
                  WebkitBackdropFilter: 'blur(8px)',
                  border: `1px solid ${borderColor}`,
                  borderRadius: subtle ? '8px' : '12px',
                  padding: `${paddingY}px ${subtle ? 10 : 14}px`,
                  color: textColor,
                  fontSize: '12px',
                  fontWeight: 'var(--font-weight-ui, 700)',
                  overflowWrap: 'anywhere',
                  boxShadow: '0 8px 20px rgba(0,0,0,0.15)',
                }}
              >
                <span style={{
                  position: 'relative',
                  display: 'block',
                  maxHeight: 'var(--tn-tooltip-content-max-height)',
                  overflow: 'hidden',
                  zIndex: 1,
                }}>
                  {content}
                </span>

                <div
                  ref={tailRef}
                  data-browser-overlay="diamond"
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    width: '10px',
                    height: '10px',
                    background: bgColor,
                    backdropFilter: 'blur(8px)',
                    WebkitBackdropFilter: 'blur(8px)',
                    borderBottom: `1px solid ${borderColor}`,
                    borderRight: `1px solid ${borderColor}`,
                    zIndex: 0,
                  }}
                />
              </div>
            </motion.div>
          </TN_FloatingLayer>
        )}
      </AnimatePresence>
    </div>
  );
};

export default TN_Tooltip;
