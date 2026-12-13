import { useTranslation } from 'react-i18next';
import { Page, User, Map, Entity } from '../assets/IconList';
import TN_SegmentedControl from './TNDesignSystem/TN_SegmentedControl';
import styles from './ContentTypeFilter.module.css';

const contentOptions = [
    { value: 'all' },
    { value: 'txt', Icon: Page },
    { value: 'character', Icon: User },
    { value: 'world', Icon: Map },
    { value: 'entity', Icon: Entity },
];

export default function ContentTypeFilter({ value, onChange, types, 'aria-label': ariaLabel, allLabel, showAll = true }) {
    const { t } = useTranslation();
    const options = contentOptions
        .filter(option => option.value === 'all' ? showAll : !types || types.includes(option.value))
        .map(option => ({
            ...option,
            label: option.value === 'all' && allLabel ? allLabel : t(`story.files.filter.${option.value}`),
            content: option.value === 'all' ? <span className={styles.all}>All</span> : undefined,
        }));

    const selectedValue = options.some(option => option.value === value) ? value : options[0]?.value;
    return <TN_SegmentedControl value={selectedValue} onChange={onChange} options={options}
        aria-label={ariaLabel ?? t('story.files.filter.label')} />;
}
