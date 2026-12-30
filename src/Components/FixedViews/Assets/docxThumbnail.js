import JSZip from 'jszip';

const embeddedThumbnail = /^docProps\/thumbnail\.(png|jpe?g|gif|bmp|webp)$/i;
const rasterMime = /^image\/(?:png|jpeg|gif|bmp|webp)$/i;
const inlineImage = /^data:image\/(?:png|jpeg|gif|bmp|webp);base64,/i;
const pageTags = new Set([
    'p', 'div', 'span', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'br', 'strong', 'em', 'b', 'i', 'u',
    's', 'sup', 'sub', 'ul', 'ol', 'li', 'blockquote', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'img',
]);

function firstPageMarkup(html) {
    // Templates keep imported markup inert while we remove active content and external references.
    const template = document.createElement('template');
    template.innerHTML = html;
    const pageBreak = template.content.querySelector('hr.asset-page-break');
    if (pageBreak) {
        const rest = document.createRange();
        rest.setStartBefore(pageBreak);
        rest.setEnd(template.content, template.content.childNodes.length);
        rest.deleteContents();
    }
    for (const element of template.content.querySelectorAll('*')) {
        const tag = element.localName;
        if (tag === 'a') {
            element.replaceWith(...element.childNodes);
        } else if (!pageTags.has(tag) || (tag === 'img' && !inlineImage.test(element.getAttribute('src')))) {
            element.remove();
        } else {
            for (const { name, value } of [...element.attributes]) {
                if (tag === 'img' && name === 'src') continue;
                if ((tag === 'td' || tag === 'th') && ['rowspan', 'colspan'].includes(name) && /^\d{1,3}$/.test(value)) continue;
                element.removeAttribute(name);
            }
        }
    }
    if (template.content.textContent.trim() || template.content.querySelector('img')) return template.innerHTML;
    return null;
}

async function readSavedPageCount(zip) {
    const metadata = await zip.file('docProps/app.xml')?.async('string').catch(() => null);
    if (!metadata) return null;
    const properties = new DOMParser().parseFromString(metadata, 'application/xml').documentElement;
    if (properties?.localName !== 'Properties') return null;
    const pages = properties.getElementsByTagNameNS('*', 'Pages')[0]?.textContent.trim();
    if (!/^\+?[0-9]+$/.test(pages)) return null;
    const count = Number(pages);
    return Number.isSafeInteger(count) && count > 0 ? count : null;
}

export async function readDocxThumbnail(buffer, signal, onPageCount) {
    signal.throwIfAborted();
    const zip = await JSZip.loadAsync(buffer);
    signal.throwIfAborted();
    const pageCount = await readSavedPageCount(zip);
    signal.throwIfAborted();
    if (pageCount) onPageCount(pageCount);
    const saved = zip.file(embeddedThumbnail)[0];
    if (saved) {
        const extension = saved.name.match(embeddedThumbnail)[1].toLowerCase();
        const bytes = await saved.async('uint8array');
        if (bytes.length) {
            return { blob: new Blob([bytes], { type: `image/${extension === 'jpg' ? 'jpeg' : extension}` }) };
        }
    }

    signal.throwIfAborted();
    const { default: mammoth } = await import('mammoth');
    signal.throwIfAborted();
    // DOCX stores flowing content. Approximate the first sheet when no thumbnail was saved.
    let imageBudget = 4 * 1024 * 1024;
    const { value } = await mammoth.convertToHtml({ arrayBuffer: buffer }, {
        externalFileAccess: false,
        styleMap: ["br[type='page'] => hr.asset-page-break:fresh"],
        transformDocument: document => ({ ...document, children: document.children.slice(0, 100) }),
        convertImage: mammoth.images.imgElement(async image => {
            if (signal.aborted || imageBudget <= 0 || !rasterMime.test(image.contentType)) return {};
            const data = await image.readAsBase64String();
            imageBudget -= data.length;
            return imageBudget >= 0 ? { src: `data:${image.contentType};base64,${data}` } : {};
        }),
    });
    return { html: firstPageMarkup(value) };
}
