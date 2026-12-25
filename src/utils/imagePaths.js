export const MAX_OBJECT_IMAGES = 3;
let imageRenames = {};
let appDataPath = '';
const imageKey = path => path.replaceAll('\\', '/').toLowerCase();
const managedPathPattern = /^(?:Assets\/Image|Image|BgImage)\/(user|presets)\/([^/\\]+)$/i;

export function setImageAppDataPath(path) {
    appDataPath = path.replace(/[\\/]+$/, '');
}

export function resolveImageFilePath(path) {
    const managed = managedPathPattern.exec(path);
    if (!managed) return path;
    if (!appDataPath || managed[2] === '.' || managed[2] === '..') return '';
    const separator = appDataPath.includes('\\') ? '\\' : '/';
    return [appDataPath, 'Assets', 'Image', managed[1].toLowerCase(), managed[2]].join(separator);
}

export function registerImageRenames(renames) { imageRenames = { ...renames }; }

// Keep managed image references relative before following any rename redirects.
export function normalizeImagePath(path) {
    if (typeof path !== 'string') return '';
    const slashedPath = path.replaceAll('\\', '/');
    const root = imageKey(appDataPath);
    const relative = root && imageKey(path).startsWith(root + '/')
        ? slashedPath.slice(appDataPath.length + 1)
        : slashedPath;
    const managed = managedPathPattern.exec(relative);
    let current = managed ? `Image/${managed[1].toLowerCase()}/${managed[2]}` : path;
    for (let index = 0; index <= Object.keys(imageRenames).length; index++) {
        const next = imageRenames[imageKey(current)];
        if (!next) return current;
        if (imageKey(current) === imageKey(next)) return next;
        current = next;
    }
    throw new Error('Cyclic image rename references');
}

export function normalizeImageContent(content) {
    try {
        const value = JSON.parse(content);
        if (!Array.isArray(value?.imagePaths)) return content;
        const paths = value.imagePaths.map(path => typeof path === 'string' ? normalizeImagePath(path) : path);
        if (paths.every((path, index) => path === value.imagePaths[index])) return content;
        return JSON.stringify({ ...value, imagePaths: paths }, null, 2);
    } catch { return content; } // Keep incomplete JSON drafts intact.
}

export function validImagePaths(paths) {
    return Array.isArray(paths) && paths.length <= MAX_OBJECT_IMAGES
        && paths.every(path => typeof path === 'string' && path.trim().length > 0)
        && new Set(paths.map(normalizeImagePath)).size === paths.length;
}

export function photoPaths(paths) {
    return [...new Set((Array.isArray(paths) ? paths : [])
        .filter(path => typeof path === 'string' && path.trim())
        .map(normalizeImagePath))].slice(0, MAX_OBJECT_IMAGES);
}
