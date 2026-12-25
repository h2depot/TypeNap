import { photoSource } from '../../assets/photoImages.js';

export function getBookCoverStyle(coverColor) {
    if (!coverColor) return {};
    if (coverColor.startsWith('var(') || CSS.supports('color', coverColor)) {
        return { backgroundColor: coverColor };
    }
    // Web URLs and bundled assets already work in both runtimes.
    const source = photoSource(coverColor);
    return { backgroundImage: `url(${JSON.stringify(source)})`, backgroundSize: 'cover', backgroundPosition: 'center', backgroundRepeat: 'no-repeat', backgroundOrigin: 'border-box' };
}
