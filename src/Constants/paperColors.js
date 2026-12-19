export const PAPER_COLORS = [
    { value: 'white', color: '#fffdf7' },
    { value: 'legalPad', color: '#fff2b8' },
];

export function getPaperColor(value) {
    return PAPER_COLORS.find((option) => option.value === value) || PAPER_COLORS[0];
}
