export const NAV_COLLAPSED = 48
export const NAV_MIN = 200
export const NAV_DEFAULT = 246
export const NAV_MAX = 420
export const NAV_HANDLE = 10

export function navigationMaxWidth(availableWidth) {
  return Math.max(NAV_COLLAPSED, Math.floor(Math.min(NAV_MAX, availableWidth * .4, availableWidth - 560 - NAV_HANDLE)))
}

export function navigationWidth(preference, maximum) {
  return preference.collapsed || maximum < NAV_MIN ? NAV_COLLAPSED : Math.min(maximum, preference.width)
}

// Separate thresholds keep small pointer movements from repeatedly opening/closing the tree.
export function dragNavigationWidth(rawWidth, collapsed, maximum) {
  const nextCollapsed = maximum < NAV_MIN || rawWidth < (collapsed ? 160 : 120)
  return { collapsed: nextCollapsed, width: Math.max(NAV_MIN, Math.min(maximum, Math.round(rawWidth))) }
}
