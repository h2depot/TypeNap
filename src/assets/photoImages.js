import { convertFileSrc, isTauri } from '@tauri-apps/api/core';
import { normalizeImagePath, resolveImageFilePath } from '../utils/imagePaths.js';

export function photoSource(path) {
    const normalized = normalizeImagePath(path);
    if (!normalized || /^(https?:|data:|blob:|asset:|\/\/)/i.test(normalized)) return normalized;
    if (!isTauri()) return normalized;
    const filePath = resolveImageFilePath(normalized);
    return filePath ? convertFileSrc(filePath) : '';
}
