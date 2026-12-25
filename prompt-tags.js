const list = value => Array.isArray(value) ? value : [];
const clean = value => typeof value === 'string' ? value.trim() : '';
const fold = value => clean(value).normalize('NFKC').toLowerCase();
const validRow = row => !!row && typeof row === 'object' && !Array.isArray(row);

/** Strings come from an editor. Stored array elements are already individual tag names. */
export function tagsOf(value) {
    const parts = typeof value === 'string' ? value.split(/[,，、;；\r\n]+/) : list(value);
    return [...new Set(parts.map(clean).filter(Boolean))];
}

/** Search is forgiving, but a selected tag matches its exact stored name. */
export function filterPrompts(rows, { query, tags, match = 'any', untagged = false } = {}) {
    const words = fold(query).split(/\s+/).filter(Boolean);
    const selected = tagsOf(tags);
    return list(rows).filter(item => {
        if (!validRow(item)) return false;
        const names = tagsOf(item.tags);
        if (untagged) {
            if (names.length) return false;
        } else if (selected.length) {
            const has = name => names.includes(name);
            if (match === 'all' ? !selected.every(has) : !selected.some(has)) return false;
        }
        if (!words.length) return true;
        const body = [item.title, item.content, ...names].map(fold).join('\n');
        return words.every(word => body.includes(word));
    });
}

/** Count each distinct tag once per record across all supplied libraries. */
export function tagStats(...arrays) {
    const counts = new Map();
    for (const rows of arrays) {
        for (const item of list(rows)) {
            for (const name of tagsOf(item?.tags)) counts.set(name, (counts.get(name) || 0) + 1);
        }
    }
    return Array.from(counts, ([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));
}

/** Preview changes without modifying rows. An explicit empty replacement clears tags. */
export function changeTags(rows, { action, tags, from, to } = {}) {
    const source = clean(from);
    const target = clean(to);
    const names = tagsOf(tags);
    const changes = [];
    if (action === 'replace' && !Array.isArray(tags) && typeof tags !== 'string') return changes;
    for (const item of list(rows)) {
        if (!validRow(item)) continue;
        const old = tagsOf(item.tags);
        let next;
        switch (action) {
            case 'add': next = tagsOf([...old, ...names]); break;
            case 'remove': next = old.filter(name => !names.includes(name)); break;
            case 'replace': next = names.slice(); break;
            case 'rename':
                if (!source || !target || !old.includes(source)) continue;
                next = tagsOf(old.map(name => name === source ? target : name));
                break;
            default: return changes;
        }
        if (old.length !== next.length || next.some((name, i) => name !== old[i])) changes.push({ item, tags: next });
    }
    return changes;
}
