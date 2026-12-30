const imageTypes = new Map([
    ['apng', 'image/apng'], ['avif', 'image/avif'], ['bmp', 'image/bmp'],
    ['gif', 'image/gif'], ['heic', 'image/heic'], ['heif', 'image/heif'],
    ['ico', 'image/x-icon'], ['jfif', 'image/jpeg'], ['jpeg', 'image/jpeg'],
    ['jpg', 'image/jpeg'], ['jxl', 'image/jxl'], ['png', 'image/png'],
    ['svg', 'image/svg+xml'], ['svgz', 'image/svg+xml'], ['tif', 'image/tiff'],
    ['tiff', 'image/tiff'], ['webp', 'image/webp'],
]);
const textExtensions = new Set([
    'csv', 'css', 'html', 'ini', 'js', 'json', 'log', 'markdown', 'md',
    'toml', 'ts', 'tsv', 'txt', 'xml', 'yaml', 'yml',
]);

export function fileExtension(name) {
    const dot = name.lastIndexOf('.');
    return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

export function getAssetPreview(extension) {
    const mime = imageTypes.get(extension);
    if (mime) return { kind: 'image', mime };
    if (extension === 'pdf' || extension === 'docx') return { kind: extension };
    if (textExtensions.has(extension)) return { kind: 'text' };
    return { kind: 'unsupported' };
}
