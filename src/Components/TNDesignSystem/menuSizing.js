// Shared panel dimensions for TN_Menu and TN_DropdownMenu, including portalled submenus.
const sizes = {
  small: { font: 12, line: 18, row: 30, rowPadding: '6px 8px', gap: 8, icon: 16,
    width: 190, minWidth: 160, submenuWidth: 280, padding: 4, radius: 10, itemRadius: 6, border: 1, searchPadding: 8 },
  medium: { font: 13, line: 20, row: 42, rowPadding: '9px 10px', gap: 10, icon: 18,
    width: 220, minWidth: 180, submenuWidth: 340, padding: 8, radius: 16, itemRadius: 9, border: 2, searchPadding: 10 },
  large: { font: 14, line: 22, row: 48, rowPadding: '12px 14px', gap: 12, icon: 20,
    width: 260, minWidth: 220, submenuWidth: 380, padding: 10, radius: 18, itemRadius: 10, border: 2, searchPadding: 12 },
};

export function getMenuSizing(size = 'medium') {
  const name = Object.hasOwn(sizes, size) ? size : 'medium';
  const dimensions = sizes[name];
  return {
    name,
    submenuWidth: dimensions.submenuWidth,
    style: Object.fromEntries(Object.entries(dimensions).map(([key, value]) =>
      [`--tn-menu-${key}`, typeof value === 'number' ? `${value}px` : value])),
  };
}
