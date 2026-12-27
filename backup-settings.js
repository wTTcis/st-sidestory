import { tagsOf } from './prompt-tags.js';

const list = value => Array.isArray(value) ? value : [];
const text = value => typeof value === 'string' && value.trim() ? value : '';
const strings = values => [...new Set(list(values).filter(text))];
const safeId = id => typeof id === 'string' && /^[\w.-]{1,160}$/.test(id)
    && !Object.hasOwn(Object.prototype, id) && id !== 'prototype' && !id.startsWith('__');

const bool = v => typeof v === 'boolean';
const range = (min, max) => v => Number.isFinite(v) && v >= min && v <= max;
const oneOf = (...values) => v => values.includes(v);
const color = v => typeof v === 'string' && /^#[\da-f]{6}$/i.test(v);
const preset = v => v === '' || color(v);
const theme = v => typeof v === 'string' && (
    /^(liquid|eink|journal|magazine|neumorph|neon|tavern|ink35|forest35)-(light|dark)$/.test(v)
    || /^(parchment-light|ruyao-light|ivory-light|sakura-light|bamboo-light|vellum-light|ink-dark|night-sepia|pine-dark|starry-dark|zitan-dark|pure-black)$/.test(v)
);

// 旧版把预设和取色器存成相同的色值。只处理旧设置，保留新版取色器的自由选择。
export function migrateThemePresets(source) {
    if (!source || source.paletteRevision === 2) return source;
    const bg = source.customThemeBg === '#151413';
    const accent = typeof source.customAccent === 'string' && source.customAccent.toLowerCase() === '#c88d86';
    if (!bg && !accent) return source;
    const next = { ...source };
    if (bg) next.customThemeBg = '';
    if (accent) next.customAccent = '';
    return next;
}

const appearance = {
    theme: v => v === 'follow-st' || theme(v), lastLightTheme: theme, lastDarkTheme: theme,
    return34: v => v === null || theme(v), decor35: oneOf('minimal', 'standard', 'rich'),
    shelfViewMode: oneOf('hall', 'split'), readingMode: oneOf('scroll', 'paged', 'sim-paged'),
    fontFamily: oneOf('follow', 'serif', 'sans', 'kaiti'), fontSize: range(13, 24),
    lineHeight: range(1.4, 2.4), paragraphGap: range(4, 28), sheetMaxWidth: range(480, 1200),
    floatOpacity: range(0.4, 1), customBg: color, customText: color, customThemeBg: preset,
    customAccent: preset, useCustomColors: bool, paragraphIndent: bool, showModelColophon: bool,
    immersiveSidebarHidden: bool, useSTNativeRender: bool, exportCleanFolded: bool,
    exportIncludePrompt: bool, exportKeepRegexRender: bool, exportFormat: oneOf('doc', 'html', 'txt', 'md'),
    autoRead: bool, exportKeepPalette: bool, fullTextSearch: bool,
};
const templateOptions = { mode: oneOf('append', 'replace'), autoCapture: bool, replaceVars: bool, confirmReplace: bool };
const isString = v => typeof v === 'string';
const draft = { draftPrefix: isString, draftCore: isString, draftSuffix: isString, enablePrefix: bool, enableSuffix: bool };

function update(target, source, schema) {
    let count = 0;
    for (const [key, valid] of Object.entries(schema)) {
        if (valid(source?.[key]) && target[key] !== source[key]) {
            target[key] = source[key];
            count++;
        }
    }
    return count;
}

// Keep portable metadata, never spread an untrusted object into extension settings.
function metadata(item) {
    const out = {};
    for (const key of ['createdAt', 'updatedAt']) {
        if (Number.isFinite(item[key]) || text(item[key])) out[key] = item[key];
    }
    if (bool(item.favorite)) out.favorite = item.favorite;
    if (text(item.description)) out.description = item.description;
    if (Array.isArray(item.tags) || isString(item.tags)) out.tags = tagsOf(item.tags);
    return out;
}

function rememberId(map, source, id) {
    map.set(source, map.has(source) && map.get(source) !== id ? null : id);
}

function appendUnique(target, incoming, prefix, key, mapping) {
    const seen = new Map();
    const ids = new Map();
    for (const row of target) {
        const signature = key(row);
        rememberId(seen, signature, row.id ?? null);
        rememberId(ids, row.id, signature);
    }
    let n = 0;
    const before = target.length;
    for (const item of incoming) {
        const signature = key(item);
        let id = seen.get(signature);
        if (!seen.has(signature)) {
            id = item.id;
            while (!safeId(id) || ids.has(id)) id = prefix + '_import_' + (++n);
            ids.set(id, signature);
            seen.set(signature, id);
            target.push({ ...item, id });
        }
        if (mapping && (text(item.id) || Number.isFinite(item.id))) {
            // Draft keys are strings. Prefer an exact ID among otherwise identical
            // local copies, but never attach a draft to an ambiguous destination.
            if (ids.get(item.id) === signature) id = item.id;
            rememberId(mapping, String(item.id), id != null && ids.get(id) === signature ? String(id) : null);
        }
    }
    return target.length - before;
}

function addTexts(target, rows, prefix, fallback, titlesOf, mapping) {
    const normalized = [];
    for (const row of rows) {
        if (!text(row?.content)) continue;
        const title = text(row.title) || titlesOf?.(row.content)?.[0] || fallback;
        const item = { ...metadata(row), id: row.id, title, content: row.content };
        if (['common', 'special'].includes(row.type)) item.type = row.type;
        normalized.push(item);
    }
    return appendUnique(target, normalized, prefix, item =>
        JSON.stringify([item.title, item.content, tagsOf(item.tags).sort()]), mapping);
}

/** Apply only to incoming stories/default capture tags. Prompt and rule tags are free text. */
export function remapTags(tags, categoryIds) {
    return list(tags).map(tag => {
        const at = typeof tag === 'string' ? tag.indexOf('::') : -1;
        const id = at > 0 && categoryIds.get(tag.slice(0, at));
        return id ? id + tag.slice(at) : tag;
    });
}

// Reuse the deterministic alternate ID on subsequent restores. Never repurpose
// a local group with another name, or silently turn on a disabled rule group.
function mergeGroups(target, source, categories, mapping) {
    const byId = new Map(target.map(group => [group.id, group]));
    let changes = 0;
    for (const row of list(source)) {
        if (!text(row?.name) || !text(row.id) || (categories && !Array.isArray(row.options))) continue;
        const name = row.name.trim();
        const enabled = row.enabled !== false;
        const base = safeId(row.id) && !(categories && row.id === 'role') ? row.id : (categories ? 'cat_import' : 'grp_import');
        let id = base;
        let n = 0;
        while (byId.has(id)) {
            const old = byId.get(id);
            if (old.name === name && (categories || (old.enabled !== false) === enabled)) break;
            id = base + '_' + (++n);
        }
        if (mapping.has(row.id) && mapping.get(row.id) !== id) {
            throw new Error(categories ? '备份中多个标签分类共用了同一编号' : '备份中多个正则分组共用了同一编号');
        }
        mapping.set(row.id, id);
        if (!byId.has(id)) {
            const group = categories
                ? { id, name, icon: text(row.icon) || '🏷', options: strings(row.options), builtin: false }
                : { id, name, enabled };
            byId.set(id, group);
            target.push(group);
            changes++;
        } else if (categories) {
            const old = byId.get(id);
            const added = strings(row.options).filter(x => !old.options.includes(x));
            if (added.length) {
                old.options.push(...added);
                changes++;
            }
        }
    }
    return changes;
}

function addRules(settings, source, mapping, parseRules) {
    const rules = [];
    const groups = new Set(settings.regexGroups.map(g => g.id));
    const fallback = mapping.values().next().value || settings.regexGroups[0]?.id;
    for (const raw of list(source)) {
        if (!text(raw?.pattern) && !text(raw?.findRegex)) continue;
        const groupId = mapping.get(raw.groupId) || (groups.has(raw.groupId) ? raw.groupId : fallback);
        const [rule] = parseRules(JSON.stringify([raw]), groupId);
        if (!groupId || !text(rule?.pattern) || !text(rule.name)) continue;
        // Native rules already store a parsed pattern and flags. Parsing a second
        // time could turn a literal "/path/" into "path" on a round trip.
        const native = !text(raw.findRegex) && typeof raw.flags === 'string' && ['hide', 'fold', 'render'].includes(raw.mode);
        const flags = native ? raw.flags : (typeof rule.flags === 'string' ? rule.flags : 'gi');
        if (!/^[dgimsuvy]*$/.test(flags)) continue;
        rules.push({
            ...metadata(raw), id: raw.id, groupId, name: rule.name, pattern: native ? raw.pattern : rule.pattern, flags,
            mode: ['hide', 'fold', 'render'].includes(rule.mode) ? rule.mode : 'fold',
            enabled: rule.enabled !== false, tags: tagsOf(raw.tags ?? rule.tags),
            replaceString: typeof rule.replaceString === 'string' ? rule.replaceString : '',
            trimStrings: list(rule.trimStrings).filter(isString),
        });
    }
    return appendUnique(settings.regexRules, rules, 'rx', r => JSON.stringify([
        r.groupId, r.name, r.pattern, r.flags, r.mode, r.enabled !== false,
        r.replaceString || '', list(r.trimStrings), tagsOf(r.tags).sort(),
    ]));
}

/**
 * Preview only. Apply settings after confirmation and successful story import.
 * For a standalone instruction pack pass ['prompts', 'templates', 'blocks'].
 * counts contains additions for lists and changed fields for options/draft.
 * promptIds maps imported prompt IDs to actual draft owners, or null when
 * ambiguous. There is no mapping for a skipped section or an absent source ID.
 * Ignore the mobile compatibility mirror when native instruction arrays exist.
 */
export function planSettings(current, data, sections, parseRules, titlesOf) {
    // Older WebViews may lack structuredClone. ST settings are JSON data,
    // sometimes wrapped in a proxy that structuredClone cannot read.
    let settings;
    try {
        settings = typeof structuredClone === 'function' ? structuredClone(current) : JSON.parse(JSON.stringify(current));
    } catch (error) {
        if (error.name !== 'DataCloneError') throw error;
        settings = JSON.parse(JSON.stringify(current));
    }
    const selected = new Set(sections);
    const categoryIds = new Map();
    const groupIds = new Map();
    const promptIds = new Map();
    const counts = { prompts: 0, templates: 0, blocks: 0, categories: 0, defaults: 0, groups: 0, regex: 0, options: 0, draft: 0 };
    const ext = data?.sideStoryBoxExt;
    const read = key => ext?.[key] ?? data?.[key];
    const composer = read('composer') ?? read('composerBlocks');
    const templates = Array.isArray(data) ? data : list(read('templates') ?? (read('prompts') ? [] : read('fanwaiLuTemplates')));
    if (selected.has('prompts')) {
        const rows = templates.filter(t => t?.type === 'special').concat(list(read('prompts')));
        counts.prompts = addTexts(settings.prompts, rows, 'pr', '导入专项指令', titlesOf, promptIds);
    }
    if (selected.has('templates')) {
        counts.templates = addTexts(settings.templates, templates.filter(t => t?.type !== 'special'), 'tpl', '导入通用模板');
    }
    if (selected.has('blocks')) {
        counts.blocks = addTexts(settings.composer.prefixBlocks, list(composer?.prefixBlocks), 'pfx', '导入前段约束')
            + addTexts(settings.composer.suffixBlocks, list(composer?.suffixBlocks), 'sfx', '导入后段约束');
    }
    if (selected.has('categories')) {
        counts.categories = mergeGroups(settings.tagCategories, read('tagCategories'), true, categoryIds);
        const added = new Set(remapTags(strings(read('captureDefaultTags')), categoryIds));
        for (const tag of settings.captureDefaultTags) added.delete(tag);
        settings.captureDefaultTags.push(...added);
        counts.defaults = added.size;
    }
    if (selected.has('regex')) {
        counts.groups = mergeGroups(settings.regexGroups, read('regexGroups'), false, groupIds);
        counts.regex = addRules(settings, read('regexRules') ?? read('regex_scripts'), groupIds, parseRules);
    }
    if (selected.has('options')) {
        counts.options = update(settings.appearance, migrateThemePresets(read('appearance')), appearance)
            + update(settings.templateOptions, read('templateOptions'), templateOptions);
    }
    if (selected.has('draft')) counts.draft = update(settings.composer, composer, draft);
    const labels = { prompts: '新增专项指令', templates: '新增通用模板', blocks: '新增积木', categories: '合并分类',
        defaults: '新增抓取标签', groups: '新增正则组', regex: '新增正则', options: '替换偏好字段', draft: '替换草稿字段' };
    const summary = Object.entries(counts).filter(([, n]) => n).map(([k, n]) => labels[k] + ' ' + n).join('，');
    return { settings, summary: summary || '配置无变更', categoryIds, groupIds, promptIds, counts };
}
