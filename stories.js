// Fingerprints shared with the original FanwaiLu import/export protocol.
export function computeContentHash(text) {
    const normalized = String(text ?? '').replace(/\r\n/g, '\n').trim();
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    for (let i = 0; i < normalized.length; i++) {
        const ch = normalized.charCodeAt(i);
        h1 ^= ch;
        h1 = Math.imul(h1, 0x01000193);
        h2 ^= ch + (i & 0xff);
        h2 = Math.imul(h2, 0x85ebca6b);
    }
    const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
    const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
    return `${hex1}${hex2}_${normalized.length}`;
}

export function countWords(text) {
    const s = String(text ?? '');
    if (!s) return 0;
    const cjk = (s.match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g) || []).length;
    const nonCjk = (s.replace(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g, ' ').match(/[A-Za-z0-9_]+/g) || []).length;
    return cjk + nonCjk;
}

export function extractCleanExcerpt(rawContent, maxLen = 58) {
    const cleaned = String(rawContent ?? '')
        .replace(/<(think|thinking|thought|reasoning)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
        .replace(/```[\s\S]*?```/g, '')
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<details\b[^>]*>[\s\S]*?<\/details>/gi, '')
        .replace(/:::[\s\S]*?:::/g, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!cleaned) return '（含富文本卡片或折叠内容，点击展卷阅览）';
    return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen)}…` : cleaned;
}

export function formatTimestamp(ts) {
    const d = new Date(ts ?? Date.now());
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function nonce() {
    // getRandomValues also works over HTTP on a LAN, unlike randomUUID/subtle.
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
}

// Include quotes and escapes so leading/trailing spaces, CRLF and LF stay distinct.
// Only a lookup/checksum hint. Verify the actual text before treating two entries as identical.
export const fingerprint = value => computeContentHash(JSON.stringify(value));

export function normalizeStoryRecord(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('藏书条目格式错误');
    const content = raw.content ?? raw.rawContent;
    if (typeof content !== 'string') throw new Error('藏书缺少有效正文，已停止合并');
    if (raw.tags != null && (!Array.isArray(raw.tags) || raw.tags.some(tag => typeof tag !== 'string'))) {
        throw new Error('藏书标签格式错误');
    }
    const timestamp = Number.isFinite(raw.timestamp) ? raw.timestamp
        : Number.isFinite(raw.createdAt) ? raw.createdAt : Date.parse(raw.createdAt) || 0;
    const hash = computeContentHash(content);
    return {
        ...raw,
        id: raw.id != null && raw.id !== '' ? String(raw.id) : 'ss_import_' + fingerprint(raw),
        title: String(raw.title || '未命名番外'),
        character: String(raw.character || '未命名角色'),
        tags: raw.tags ?? [],
        model: String(raw.model ?? ''),
        scrollProgress: Math.min(1, Math.max(0, Number(raw.scrollProgress) || 0)),
        content,
        promptTitle: String(raw.promptTitle || ''),
        promptText: String(raw.promptText ?? raw.prompt ?? ''),
        favorite: Boolean(raw.favorite),
        createdAt: raw.createdAt ?? (timestamp ? formatTimestamp(timestamp) : '时间未知'),
        timestamp,
        ...(raw.hash && raw.hash !== hash && !raw.originalHash ? { originalHash: raw.hash } : {}),
        hash,
    };
}

// Do not synthesize or rewrite legacy fields. Old records with only a progress
// ratio get a display-only fallback in the reader.
export function readStatusOf(story) {
    if (!['read', 'unread', 'reading'].includes(story?.readStatus)
        || !Number.isSafeInteger(story.readAt) || story.readAt < 0
        || !['auto', 'manual'].includes(story.readSource)) return undefined;
    return { status: story.readStatus, at: story.readAt, source: story.readSource };
}

// Explicit allowlist. A legacy row can contain rawContent, prompt, arbitrary mobile
// fields and large markup. None belongs in the catalog.
export function describeStory(s) {
    const { id, title, character, model, tags, favorite, timestamp, scrollProgress, hash } = s;
    return {
        id, title, character, model, tags, favorite, timestamp, scrollProgress, hash,
        ...(readStatusOf(s) ? { readStatus: s.readStatus, readAt: s.readAt, readSource: s.readSource } : {}),
        ...(typeof s.ssbSource?.key === 'string' && s.ssbSource.key.length <= 96
            ? { sourceKey: s.ssbSource.key } : {}),
        createdAt: typeof s.createdAt === 'string' ? s.createdAt : formatTimestamp(timestamp),
        updatedAt: Number(s.updatedAt) || timestamp,
        lastReadAt: Number(s.lastReadAt) || 0,
        charCount: s.content.length,
        wordCount: countWords(s.content),
        excerpt: extractCleanExcerpt(s.content, 68),
        bookmarkCount: Array.isArray(s.bookmarks) ? s.bookmarks.length : 0,
        // Thumbnails made by the v3 editor are 216x288. Keep oversized originals in the body only.
        ...(typeof s.v3Cover === 'string' && s.v3Cover.length <= 131072 ? { v3Cover: s.v3Cover } : {}),
        digest: fingerprint(s.content),
    };
}

export function mobileRecord(entry, shelf) {
    if (typeof entry?.rawContent !== 'string') throw new Error('移动端条目缺少 rawContent');
    const who = shelf?.variables?.char;
    const name = who && who !== 'TA' ? who : shelf?.id !== 'shelf_default' ? shelf?.name : '';
    const timestamp = Number.isFinite(entry.createdAt) ? entry.createdAt : Date.parse(entry.createdAt) || 0;
    return normalizeStoryRecord({
        ...entry,
        ...(shelf ? { mobileShelf: shelf } : {}),
        title: entry.title || '移动端导入番外',
        character: entry.character || name || '移动端导入',
        content: entry.rawContent,
        promptText: entry.prompt ?? entry.promptText ?? '',
        timestamp,
    });
}

// Bound concurrent GETs and settle in-flight work before reporting a batch failure.
export async function mapLimit(items, fn, limit = 4) {
    const result = new Array(items.length);
    let index = 0;
    let failure = null;
    async function worker() {
        while (!failure && index < items.length) {
            const i = index++;
            try {
                result[i] = await fn(items[i], i);
            } catch (error) {
                failure ||= error;
            }
        }
    }
    await Promise.all(Array.from({ length: Math.min(items.length, limit) }, worker));
    if (failure) throw failure;
    return result;
}
