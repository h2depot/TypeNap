export const ACCENT_COLORS = [
    { id: 'orange', value: '#E8890D', foreground: '#1A1A1A' },
    { id: 'red', value: '#A04940', foreground: '#FFFFFF' },
    { id: 'green', value: '#85916D', foreground: '#1A1A1A' },
    { id: 'blue', value: '#246A84', foreground: '#FFFFFF' },
];

export const DEFAULT_ACCENT_COLOR = ACCENT_COLORS[0].value;

export function getAccentColor(value) {
    return ACCENT_COLORS.find((color) => color.value.toLowerCase() === String(value).toLowerCase()) ?? ACCENT_COLORS[0];
}
