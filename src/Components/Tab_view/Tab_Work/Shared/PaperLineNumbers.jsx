import styles from './PaperLineNumbers.module.css';

// Number the physical writing rows/columns, including empty ones, like ruled paper.
export default function PaperLineNumbers({ width, height, lineHeight, isVertical = false, gutter = 32 }) {
    const count = lineHeight > 0 ? Math.max(0, Math.floor((isVertical ? width : height) / lineHeight)) : 0;
    return <div className={styles.gutter} data-vertical={isVertical} aria-hidden="true"
        style={{ '--gutter-width': `${gutter}px`, '--line-step': `${lineHeight}px` }}>
        {Array.from({ length: count }, (_, index) => <span key={index} className={styles.number}
            style={isVertical ? { right: index * lineHeight, top: 0, width: lineHeight, height: gutter }
                : { left: 0, top: index * lineHeight, width: gutter, height: lineHeight }}>
            {index + 1}
        </span>)}
    </div>;
}
