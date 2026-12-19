export default function NotoEmoji({ value, size = 20 }) {
  return <span aria-hidden="true" style={{ fontFamily: '"Noto Color Emoji", sans-serif', fontWeight: 400,
    fontSize: size, lineHeight: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
    width: size + 2, height: size + 2, flexShrink: 0 }}>{value}</span>
}
