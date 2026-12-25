// The shelf is free to reorder itself. Readers, the table of contents and
// exports always traverse the same independent entries from oldest to newest.
export function readingOrder(rows) {
    return [...rows].sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0)
        || (a.id === b.id ? 0 : a.id < b.id ? -1 : 1));
}

export function adjacentStories(rows, id) {
    const i = rows.findIndex(row => row.id === id);
    return { previous: i > 0 ? rows[i - 1] : null, next: i < 0 ? null : rows[i + 1] || null };
}

export const comparable = text => String(text || '').normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();

// A numeric suffix in a user's title is significant until there is a collision.
// Never interpret 卷/章节, digits in the title or content similarity as identity.
export function uniqueTitle(rows, title, character, exceptId) {
    const original = String(title || '').trim() || '未命名番外';
    const who = comparable(character);
    const names = new Set(rows.filter(row => row.id !== exceptId && comparable(row.character) === who)
        .map(row => comparable(row.title)));
    if (!names.has(comparable(original))) return original;
    const base = original.replace(/\s*[（(][1-9]\d{0,6}[)）]$/u, '').trim() || original;
    const key = comparable(base);
    let max = 1;
    for (const name of names) {
        const part = name.match(/^(.*?)\s*\(([1-9]\d{0,6})\)$/u);
        if (part && comparable(part[1]) === key) max = Math.max(max, Number(part[2]));
    }
    let candidate;
    do candidate = base + '（' + (++max) + '）';
    while (names.has(comparable(candidate)));
    return candidate;
}

export function statusFor(story) {
    if (['read', 'reading', 'unread'].includes(story?.readStatus)) return story.readStatus;
    // A past scroll position is not evidence of finishing. In particular,
    // scrolling to the end with automatic marking off stays “reading”.
    return story?.scrollProgress > 0 ? 'reading' : 'unread';
}

export const readLabels = { unread: '未读', reading: '阅读中', read: '已读' };

// Only arm on an actual change, never on an initial layout or page restore.
export function createCompletionTracker(onComplete, delay = 2000) {
    let job;
    function cancel() {
        clearTimeout(job?.timer);
        job = undefined;
    }
    function update(story, progress, canFinish) {
        if (progress < .98 || story.readSource === 'manual' || story.readStatus === 'read' || !canFinish()) {
            cancel();
            return;
        }
        if (job?.story === story) return;
        cancel();
        job = { story, timer: setTimeout(() => {
            job = undefined;
            if (canFinish() && story.readSource !== 'manual' && story.scrollProgress >= .98) onComplete(story);
        }, delay) };
    }
    return { cancel, update };
}
