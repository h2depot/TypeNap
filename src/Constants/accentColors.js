export const ACCENT_COLORS = [
    { id: 'orange', value: '#E8890D', foreground: '#1A1A1A' },
    // Mix the base palette with 35% white for brighter accents.
    { id: 'red', value: '#C18983', legacyValues: ['#A04940', '#C6928C'], foreground: '#1A1A1A' },
    { id: 'green', value: '#B0B8A0', legacyValues: ['#85916D', '#B6BDA7'], foreground: '#1A1A1A' },
    { id: 'blue', value: '#719EAF', legacyValues: ['#246A84', '#7CA6B5'], foreground: '#1A1A1A' },
];

export const DEFAULT_ACCENT_COLOR = ACCENT_COLORS[0].value;

export function getAccentColor(value) {
    const normalizedValue = String(value).toLowerCase();
    return ACCENT_COLORS.find((color) => color.value.toLowerCase() === normalizedValue
        || color.legacyValues?.some((legacyValue) => legacyValue.toLowerCase() === normalizedValue)) ?? ACCENT_COLORS[0];
}
