const LOCAL_MEDIA_PATH = /^\/media\/([1-9]\d*)$/;
const MAX_LOOKUPS = 8;

export type PostMediaInfo = { filename?: string; content_type?: string; metadata?: { size?: number } };

function mediaId(node: Element): number | undefined {
    if (node.namespaceURI !== 'http://www.w3.org/1999/xhtml') return;
    const path = node.getAttribute(node.localName === 'img' ? 'src' : 'href') ?? '';
    const match = LOCAL_MEDIA_PATH.exec(path);
    if (!match || match[0] !== path) return;
    const id = Number(match[1]);
    if (Number.isSafeInteger(id)) return id;
}

function parseReferences(html: string) {
    // Parse only already-sanitised HTML, in an inert template. In particular,
    // never fetch metadata for code examples or external URLs.
    const template = document.createElement('template');
    template.innerHTML = html;
    const nodes = template.content.querySelectorAll('a[href^="/media/"], img[src^="/media/"]');
    return { template, nodes };
}

export function findPostMediaIds(html: string): number[] {
    if (!html.includes('/media/')) return [];
    const ids = new Set<number>();
    for (const node of parseReferences(html).nodes) {
        const id = mediaId(node);
        if (id !== undefined) ids.add(id);
        if (ids.size >= MAX_LOOKUPS) break;
    }
    return [...ids];
}

export function isPostPlaybackMedia(info: PostMediaInfo | null | undefined): boolean {
    const mime = info?.content_type;
    return typeof mime === 'string' && !/[\x00-\x1f\x7f]/.test(mime)
        && /^(audio|video)\/[a-z\d][a-z\d.+-]*(?: *;|$)/i.test(mime.trim());
}

export function renderPostMediaReferences(html: string, media: ReadonlyMap<number, PostMediaInfo> | null, pendingIds: readonly number[]): string {
    if (!media?.size && !pendingIds.length) return html;
    const { template, nodes } = parseReferences(html);
    for (const node of nodes) {
        const id = mediaId(node);
        if (id === undefined) continue;
        if (media?.has(id)) {
            // Unwrap links without discarding any already-sanitised label markup.
            if (node.localName === 'a') {
                while (node.firstChild) node.before(node.firstChild);
            }
            node.remove();
        } else if (node.localName === 'img' && pendingIds.includes(id)) {
            // Don't fetch a possibly large video or audio file as a broken image
            // while its metadata request is pending.
            node.removeAttribute('src');
        }
    }
    return template.innerHTML;
}
