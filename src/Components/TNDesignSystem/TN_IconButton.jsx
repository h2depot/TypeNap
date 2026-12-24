import './TN_Selection.css';
import { useTNTheme } from './theme';
import React from 'react';
import { motion } from 'framer-motion';

const TN_IconButton = ({ icon, onClick, variant = 'secondary', size = 'medium', theme: themeOverride, borderRadius = '50%', disabled = false, subtle = false, type = 'button', style, ...props }) => {
  const theme = useTNTheme(themeOverride);
  const isPrimary = variant === 'primary';
  const isTransparent = variant === 'ghost';

  /* color settings for light/dark theme */
  const bgColor = theme === 'light' ? '#C9C9C9' : '#363636';
  const borderColor = theme === 'light' ? '#232b69' : '#D4CFBF';
  const textColor = 'var(--tn-text)';

  /* accent color for light/dark theme */
  const accentColor = 'var(--tn-accent)';

  // Inner button styling based on variants
  let buttonBgColor = bgColor;
  let buttonTextColor = textColor;
  let borderBgColor = borderColor;

  if (isPrimary) {
    buttonBgColor = borderColor;
    buttonTextColor = 'var(--tn-on-emphasis)';
    borderBgColor = bgColor;
  } else if (isTransparent) {
    buttonBgColor = 'transparent';
    buttonTextColor = textColor;
    borderBgColor = 'transparent';
  }

  // Size calculations
  const buttonSize = size === 'extra_large' ? '80px' : size === 'small' ? '36px' : size === 'large' ? '48px' : '42px';
  const iconSize = size === 'extra_large' ? 40 : size === 'small' ? 16 : size === 'large' ? 24 : 20;

  const innerBorderRadius = borderRadius.toString().endsWith('%')
    ? borderRadius
    : `calc(${borderRadius} - 3px)`;

  // React.cloneElement to inject correct size to Lucide icons if not already set
  const clonedIcon = icon && React.isValidElement(icon)
    ? React.cloneElement(icon, { size: icon.props.size || iconSize })
    : icon;

  // Keep hover stationary; reserve a small, non-bouncing scale change for tap.
  const buttonVariants = {
    initial: { scale: 1 },
    hover: { scale: 1 },
    tap: {
      scale: 0.96,
      transition: { type: "tween", duration: 0.08, ease: "easeOut" }
    }
  };

  return (
    <motion.button data-tn-ui data-theme={theme}
      type={type}
      onClick={disabled ? undefined : onClick}
      initial={subtle ? false : "initial"}
      whileHover={disabled ? undefined : subtle ? { backgroundColor: theme === 'light' ? 'rgba(35,43,105,0.08)' : 'rgba(212,207,191,0.08)' } : "hover"}
      whileTap={disabled || subtle ? undefined : "tap"}
      variants={subtle ? undefined : buttonVariants}
      transition={{ type: 'tween', duration: subtle ? 0.15 : 0.12, ease: 'easeOut' }}
      disabled={disabled}
      style={{
        position: 'relative',
        display: 'inline-flex',
        justifyContent: 'center',
        alignItems: 'center',
        width: buttonSize,
        height: buttonSize,
        border: 'none',
        background: 'transparent',
        padding: '3px', // border width
        borderRadius: borderRadius,
        cursor: disabled ? 'not-allowed' : 'pointer',
        boxShadow: disabled || subtle
          ? 'none'
          : theme === 'light'
            ? '0 4px 10px rgba(0,0,0,0.06)'
            : '0 4px 12px rgba(0,0,0,0.2)',
        overflow: 'hidden',
        outline: 'none',
        opacity: disabled ? 0.45 : 1,
        ...style,
      }}
      {...props}
    >
      {/* 1. Solid / Semi-transparent Border Background */}
      {!isTransparent && (
        <div style={{ position: 'absolute', inset: 0, background: borderBgColor, zIndex: 0, borderRadius }} />
      )}

      {/* 2. Accent Border / Glow Background (Fades in on hover) */}
      {!disabled && !subtle && (
        <motion.div
          variants={{
            initial: { opacity: 0 },
            hover: { opacity: 1 }
          }}
          transition={{ duration: 0.25 }}
          style={{
            position: 'absolute',
            inset: 0,
            background: accentColor,
            zIndex: 0,
            borderRadius
          }}
        />
      )}

      {/* 3. Inner Container */}
      <div
        style={{
          position: 'relative',
          zIndex: 1,
          width: '100%',
          height: '100%',
          background: isTransparent ? 'transparent' : buttonBgColor,
          borderRadius: innerBorderRadius,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          color: buttonTextColor,
          transition: 'background-color 0.2s ease, border-color 0.2s ease',
        }}
      >
        {/* TN_MascotIcon hover glassmorphism background for the ghost variant */}
        {isTransparent && !disabled && !subtle && (
          <motion.div
            variants={{
              initial: { opacity: 0 },
              hover: { opacity: 0.12 }
            }}
            transition={{ duration: 0.2 }}
            style={{
              position: 'absolute',
              inset: 0,
              background: theme === 'light' ? '#000' : '#fff',
              backdropFilter: 'blur(4px)',
              borderRadius: innerBorderRadius,
              zIndex: -1,
            }}
          />
        )}

        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
          }}
        >
          {clonedIcon}
        </div>
      </div>
    </motion.button>
  );
};

export default TN_IconButton;
