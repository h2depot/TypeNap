import { useId } from 'react';
import { TN_Appear } from '../../TNDesignSystem';
import styles from './ImageView.module.css';

export default function GalleryCard({ layout, index, ready, selected, disabled, name, label, icon, thumbnail,
    description, detail, onClick, children }) {
    const detailId = useId();
    const { x, y, width, height, imageHeight } = layout;
    return <TN_Appear ready={ready} index={index} role="listitem"
        className={`${styles.item} ${selected ? styles.selected : ''}`}
        style={{ width, height, left: x, top: y }}>
        <button type="button" className={styles.card} disabled={disabled} onClick={onClick} aria-label={label}
            aria-describedby={detail ? detailId : undefined}>
            <div className={styles.thumbnail} style={{ height: imageHeight }}>{thumbnail}</div>
            <div className={styles.caption}>
                <span className={styles.name} title={name}>{icon}<span>{name}</span></span>
                <span className={styles.meta}><span>{description}</span>{detail && <span id={detailId}>{detail}</span>}</span>
            </div>
        </button>
        {children}
    </TN_Appear>;
}
