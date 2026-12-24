import './TN_Selection.css';
import { useTNTheme } from './theme';
import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Bell, Info, TriangleAlert, Skull, X } from '../../assets/IconList';

// Single Toast Component
export const TN_Toast = ({ id, message, type = 'info', onClose, theme: themeOverride, duration = 4000 }) => {
  const theme = useTNTheme(themeOverride);
  // Auto dismiss timer
  useEffect(() => {
    if (duration && onClose) {
      const timer = setTimeout(() => {
        onClose(id);
      }, duration);
      return () => clearTimeout(timer);
    }
  }, [id, duration, onClose]);

  /* Color mapping per toast type (glow color) */
  const glowColors = {
    success: '#85916D',
    info: '#246A84',
    warning: 'var(--status-warning)',
    error: '#A04940',
  };

  const glowColor = glowColors[type];

  // Base theme colors
  const cardBg = theme === 'light'
    ? 'var(--light-base, #E5E5E5)'
    : 'var(--dark-base, #1A1A1A)';

  const textColor = theme === 'light' ? 'var(--ui-text-primary-light)' : 'var(--ui-text-primary-dark)';
  const borderBgColor = theme === 'light' ? 'rgba(35, 43, 105, 0.15)' : 'rgba(212, 207, 191, 0.15)';

  // Choose corresponding icon and float animation per type
  let IconComponent = Bell;
  let iconAnimation = {};

  if (type === 'success') {
    IconComponent = Bell;
    // Friendly float: higher frequency, joyful jump
    iconAnimation = {
      y: [0, -6, 2, -4, 0],
      scale: [1, 1.08, 0.95, 1.03, 1],
      transition: {
        duration: 2.0,
        repeat: Infinity,
        ease: "easeInOut"
      }
    };
  } else if (type === 'info') {
    IconComponent = Info;
    // Sparkle pulse and gentle drift
    iconAnimation = {
      y: [0, -4, 0],
      scale: [1, 1.15, 1],
      rotate: [0, 15, -15, 0],
      transition: {
        duration: 2.5,
        repeat: Infinity,
        ease: "easeInOut"
      }
    };
  } else if (type === 'warning') {
    IconComponent = TriangleAlert;
    // Slow planetary orbital tilt/sway
    iconAnimation = {
      y: [0, -3, 0],
      rotate: [-12, 12, -12],
      transition: {
        duration: 3.2,
        repeat: Infinity,
        ease: "easeInOut"
      }
    };
  } else if (type === 'error') {
    IconComponent = Skull;
    // Spooky jitter / shudder
    iconAnimation = {
      x: [-0.8, 0.8, -0.6, 0.6, 0],
      y: [-0.5, 0.5, -0.4, 0.4, 0],
      rotate: [-2, 2, -1, 1, 0],
      transition: {
        duration: 0.18,
        repeat: Infinity,
        repeatType: "mirror"
      }
    };
  }

  return (
    <motion.div data-tn-ui data-theme={theme} data-browser-overlay
      layout
      initial={{ opacity: 0, y: 40, scale: 0.9, x: 20 }}
      animate={{ opacity: 1, y: 0, scale: 1, x: 0 }}
      exit={{
        opacity: 0,
        y: -60, // Ascend animation (ascends into sky)
        scale: 0.92,
        transition: { duration: 0.35, ease: 'easeIn' }
      }}
      transition={{ type: 'spring', stiffness: 350, damping: 25 }}
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        gap: '14px',
        width: '320px',
        padding: '16px',
        background: cardBg,
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        border: `2px solid ${borderBgColor}`,
        borderRadius: '18px',
        color: textColor,
        // Preserve the former 0x15 / 0x25 alpha with both hex and CSS variable colors.
        boxShadow: theme === 'light'
          ? `0 8px 24px rgba(0,0,0,0.08), 0 0 12px color-mix(in srgb, ${glowColor} 8.24%, transparent)`
          : `0 12px 36px rgba(0,0,0,0.3), 0 0 16px color-mix(in srgb, ${glowColor} 14.51%, transparent)`,
        overflow: 'hidden',
        pointerEvents: 'auto',
      }}
    >
      {/* Dynamic Type Glow Strip at the left edge */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          bottom: 0,
          width: '6px',
          background: glowColor,
          boxShadow: `0 0 10px ${glowColor}`,
          zIndex: 2,
        }}
      />

      {/* Dynamic Animated Bell Icon */}
      <motion.div
        animate={iconAnimation}
        style={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          color: glowColor,
          flexShrink: 0,
          paddingLeft: '6px', // space from glow strip
        }}
      >
        <IconComponent size={24} />
      </motion.div>

      {/* Message Text */}
      <div
        style={{
          flex: 1,
          fontSize: '14px',
          fontWeight: 'var(--font-weight-ui, 700)',
          lineHeight: 1.4,
          textAlign: 'left',
          paddingRight: '6px',
        }}
      >
        {message}
      </div>

      {/* Close button */}
      <button
        onClick={() => onClose(id)}
        style={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          background: 'transparent',
          border: 'none',
          color: textColor,
          opacity: 0.5,
          cursor: 'pointer',
          padding: '4px',
          borderRadius: '50%',
          transition: 'all 0.2s',
          flexShrink: 0,
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.opacity = '1';
          e.currentTarget.style.background = 'rgba(255,255,255,0.08)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.opacity = '0.5';
          e.currentTarget.style.background = 'transparent';
        }}
      >
        <X size={16} />
      </button>
    </motion.div>
  );
};

// Toast Fixed Container Component
export const TN_ToastContainer = ({
  toasts = [],
  onClose,
  theme: themeOverride,
}) => {
  const theme = useTNTheme(themeOverride);
  return createPortal(
    <div data-tn-ui
      style={{
        position: 'fixed',
        bottom: '24px',
        right: '24px',
        zIndex: 9999,
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
        alignItems: 'flex-end',
        pointerEvents: 'none', // Allow clicks through empty gaps
        maxWidth: '100%',
      }}
    >
      <AnimatePresence mode="popLayout">
        {toasts.map((toast) => (
          <TN_Toast
            key={toast.id}
            id={toast.id}
            message={toast.message}
            type={toast.type}
            theme={theme}
            onClose={onClose}
            duration={toast.duration}
          />
        ))}
      </AnimatePresence>
    </div>, document.body
  );
};
export default TN_ToastContainer;
