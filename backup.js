import { fingerprint, mapLimit, mobileRecord, nonce, normalizeStoryRecord, readStatusOf } from './stories.js';

// Backups never share a filename prefix with the live library or its registries.
export function managedBackupName() {
    const date = new Date();
    const pair = n => String(n).padStart(2, '0');
    const day = date.getFullYear() + pair(date.getMonth() + 1) + pair(date.getDate());
    const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(pair).join('');
    return 'ssb-backup-' + day + '-' + time + '-' + nonce() + '.json';
}

export function isManagedBackupName(name) {
    return typeof name === 'string' && /^ssb-backup-\d{8}-\d{6}-[a-f0-9]{32}\.json$/.test(name);
}

export function validateManagedBackup(text) {
    const { data } = parseBackup(text);
    if (data.app !== 'SideStoryBox' || data.formatVersion !== 1 || data.source !== 'server') {
        throw new Error('不是番外录管理的书架备份，已停止操作');
    }
    return text;
}

export const backupSections = {
    stories: '番外、进度与收藏', categories: '分类和抓取标签', prompts: '专项指令',
    templates: '通用模板', blocks: '组合积木', regex: '正则与分组', options: '阅读与填入偏好',
    draft: '组合台草稿', device: '本机偏好、头像和编辑草稿',
};
const draftKeys = ['draftPrefix', 'draftCore', 'draftSuffix', 'enablePrefix', 'enableSuffix'];
const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
const own = (value, key) => Object.hasOwn(value, key);

// Keep the old top-level shape readable by 4.0. The schema version is
// independent of the extension release. Checks detect accidental truncation,
// not the provenance or trustworthiness of files supplied by someone else.
export function selectSettings(cfg, sections, device) {
    const selected = new Set(sections);
    const result = {};
    if (selected.has('categories')) {
        result.tagCategories = cfg.tagCategories;
        result.captureDefaultTags = cfg.captureDefaultTags;
    }
    if (selected.has('prompts')) result.prompts = cfg.prompts;
    if (selected.has('templates')) result.templates = cfg.templates;
    if (selected.has('regex')) {
        result.regexRules = cfg.regexRules;
        result.regexGroups = cfg.regexGroups;
    }
    if (selected.has('blocks') || selected.has('draft')) {
        const keys = [...(selected.has('blocks') ? ['prefixBlocks', 'suffixBlocks'] : []),
            ...(selected.has('draft') ? draftKeys : [])];
        result.composer = Object.fromEntries(keys.map(k => [k, cfg.composer[k]]));
    }
    if (selected.has('options')) {
        result.appearance = cfg.appearance;
        result.templateOptions = cfg.templateOptions;
    }
    if (selected.has('device')) result.device = device;
    return result;
}

export async function backupBlob(base, source, progress = () => {}) {
    const header = { ...base, formatVersion: 1, storyCount: source.length };
    const parts = [JSON.stringify({ ...header, settingsCheck: fingerprint(header) }).slice(0, -1), ',"stories":['];
    const checks = [];
    for (let start = 0; start < source.length; start += 16) {
        const keys = Array.from({ length: Math.min(16, source.length - start) }, (_, i) => i + start);
        const batch = await mapLimit(keys, i => source.get(i));
        const text = batch.map(entry => {
            normalizeStoryRecord(entry);
            checks.push(fingerprint(entry));
            return JSON.stringify(entry);
        }).join(',');
        parts.push(new Blob([start ? ',' : '', text]));
        progress('准备备份 ' + (start + batch.length) + ' / ' + source.length);
    }
    await source.verify?.();
    parts.push('],"storyChecks":', JSON.stringify(checks), ',"indexCheck":', JSON.stringify(fingerprint(checks)), '}');
    return new Blob(parts, { type: 'application/json' });
}

function validateSettings(data) {
    for (const key of ['templates', 'prompts', 'regexRules', 'regexGroups', 'tagCategories', 'captureDefaultTags']) {
        if (data[key] != null && (!Array.isArray(data[key]) || data[key].some(item =>
            key === 'captureDefaultTags' ? typeof item !== 'string' : !isObject(item)))) {
            throw new Error('备份配置格式错误 · ' + key);
        }
    }
    for (const key of ['composer', 'appearance', 'templateOptions', 'device', 'sideStoryBoxExt']) {
        if (data[key] != null && !isObject(data[key])) throw new Error('备份配置格式错误 · ' + key);
    }
    for (const key of ['prefixBlocks', 'suffixBlocks']) {
        if (data.composer?.[key] != null && (!Array.isArray(data.composer[key]) ||
            data.composer[key].some(row => !isObject(row) || typeof row.content !== 'string'))) {
            throw new Error('备份中的组合积木格式错误');
        }
    }
    for (const key of ['prompts', 'templates']) {
        if (data[key]?.some(row => typeof row.content !== 'string')) throw new Error('备份中的指令或模板缺少正文');
    }
}

export function parseBackup(text) {
    let data;
    try { data = JSON.parse(text.replace(/^\uFEFF/, '')); }
    catch { throw new Error('备份 JSON 无法解析，请检查文件是否完整'); }
    if (!Array.isArray(data?.stories) && !Array.isArray(data?.entries)) {
        throw new Error('未找到酒馆 stories 或移动版 entries');
    }
    if (['stories', 'entries', 'shelves'].some(key => data[key] != null && !Array.isArray(data[key]))) {
        throw new Error('备份中的藏书或书架格式错误');
    }
    const { stories = [], entries = [], storyChecks, settingsCheck, indexCheck, ...header } = data;
    if (data.formatVersion != null && data.app !== 'FanwaiLu') {
        if (data.formatVersion !== 1) throw new Error('不支持此备份格式版本，请先更新番外录');
        if (data.app !== 'SideStoryBox' || !Array.isArray(data.stories) || own(data, 'entries')
            || settingsCheck !== fingerprint(header)) throw new Error('备份配置校验失败，未写入任何数据');
        if (!Array.isArray(storyChecks) || indexCheck !== fingerprint(storyChecks)) throw new Error('备份索引校验失败');
    } else if (settingsCheck != null || indexCheck != null) {
        throw new Error('备份缺少可识别的版本信息');
    }
    if ((data.storyCount != null && data.storyCount !== stories.length)
        || (storyChecks != null && (!Array.isArray(storyChecks) || storyChecks.length !== stories.length))) {
        throw new Error('备份篇数校验失败，文件可能不完整');
    }
    validateSettings(data);
    if (data.sideStoryBoxExt) validateSettings(data.sideStoryBoxExt);
    const shelves = new Map((data.shelves || []).map(shelf => [shelf?.id, shelf]));
    const records = stories.map((row, i) => {
        if (storyChecks && storyChecks[i] !== fingerprint(row)) throw new Error('备份第 ' + (i + 1) + ' 篇校验失败');
        return normalizeStoryRecord(row);
    });
    for (const entry of entries) {
        if (entry?.id !== 'entry_sample_guide') records.push(mobileRecord(entry, shelves.get(entry?.shelfId)));
    }
    if (records.some(row => own(row, 'readStatus') && !readStatusOf(row))) {
        throw new Error('备份的阅读状态无效，未开始合并');
    }
    return { data, records };
}

const viewBools = ['compact', 'noTrack35', 'decor', 'illustrated', 'noSource', 'noMeta', 'noPrompt', 'openPrompt',
    'progress', 'noBanner', 'words', 'model', 'noSpine', 'noTags', 'excerpt'];
const viewOptions = {
    order: ['time', 'star', 'words', 'recent'], heading: ['auto', 'default', 'only', 'hide'],
    cover: ['avatar', 'art', 'custom', 'type', 'minimal', 'letter', 'solid', 'none'], ink34: ['theme', 'auto', 'custom'],
};
const editorFields = ['#ssb-edit-title', '#ssb-edit-char', '#ssb-edit-model', '#ssb-edit-prompt', '#ssb-edit-content'];
export function deviceData(source) {
    const view = {}, local = {};
    if (isObject(source?.view)) {
        const obj = source.view;
        for (const k of viewBools) if (typeof obj[k] === 'boolean') view[k] = obj[k];
        for (const [k, allowed] of Object.entries(viewOptions)) if (allowed.includes(obj[k])) view[k] = obj[k];
        for (const k of ['rail', 'composer']) if (Number.isFinite(obj[k]) && obj[k] >= 180 && obj[k] <= 1500) view[k] = obj[k];
        if (Number.isInteger(obj.lines34) && obj.lines34 >= 0 && obj.lines34 <= 6) view.lines34 = obj.lines34;
        if (typeof obj.pin === 'string') view.pin = obj.pin;
        if (typeof obj.custom34 === 'string' && /^#[a-f\d]{6}$/i.test(obj.custom34)) view.custom34 = obj.custom34;
    }
    if (isObject(source?.reads)) local.reads = Object.fromEntries(Object.entries(source.reads)
        .filter(([, value]) => Number.isFinite(value) && value >= 0));
    if (Array.isArray(source?.log33)) local.log33 = source.log33.filter(t => typeof t === 'string').slice(0, 30);
    if (isObject(source?.extras)) {
        const extras = {};
        for (const [key, value] of Object.entries(source.extras)) {
            if (key.startsWith('portrait-') && typeof value === 'string'
                && /^data:image\/jpeg;base64,[a-z\d+/]+=*$/i.test(value)) extras[key] = value;
            if (key.startsWith('draft-') && typeof value?.title === 'string' && typeof value.content === 'string') {
                const tags = Array.isArray(value.tags) ? value.tags.filter(t => typeof t === 'string') : [];
                extras[key] = { title: value.title, content: value.content, tags };
            }
            if (key.startsWith('draft:') && isObject(value?.values)
                && editorFields.every(k => typeof value.values[k] === 'string')) {
                extras[key] = { values: Object.fromEntries(editorFields.map(k => [k, value.values[k]])),
                    updatedAt: Number(value.updatedAt) || 0 };
            }
            if (key.startsWith('recent35-') && Array.isArray(value)) {
                extras[key] = value.filter(t => typeof t === 'string').slice(0, 6);
            }
        }
        local.extras = extras;
    }
    return { view, ...local };
}

// A draft must follow the exact target produced by the merge. Guessing by
// title or silently attaching it to an existing, unrelated ID loses work.
export function mappedDevice(source, idMap = new Map(), promptIds = new Map()) {
    const device = deviceData(source);
    let skipped = 0;
    if (device.view.pin) {
        const target = idMap.get(device.view.pin);
        if (target) device.view.pin = target;
        else { delete device.view.pin; skipped++; }
    }
    if (device.reads) {
        const times = new Map();
        for (const [id, time] of Object.entries(device.reads)) {
            const target = idMap.get(id);
            if (target) times.set(target, Math.max(times.get(target) || 0, time));
            else skipped++;
        }
        device.reads = Object.fromEntries(times);
    }
    const extras = {};
    for (const [key, value] of Object.entries(device.extras || {})) {
        let name = key;
        if (key.startsWith('draft:') || key.startsWith('draft-')) {
            const id = key.slice(6);
            const target = key === 'draft-new' || key === 'draft:__ssb_manual_new__' ? id :
                (key[5] === ':' ? idMap : promptIds).get(id);
            if (!target) { skipped++; continue; }
            name = key.slice(0, 6) + target;
        }
        if (own(extras, name)) skipped++;
        else extras[name] = value;
    }
    return { device: { ...device, extras }, skipped };
}

// Do not open the writer until all source reads and revision checks succeed.
// Cancellation and permission denial are distinct from browser download.
export async function saveVerified(handle, blob) {
    const stream = await handle.createWritable();
    try {
        await stream.write(blob);
        await stream.close();
    } catch (error) {
        try { await stream.abort(); } catch { /* writer already closed */ }
        throw error;
    }
    const file = await handle.getFile();
    if (file.size !== blob.size) throw new Error('备份文件大小不符，请另存后重试');
    for (let start = 0; start < blob.size; start += 65536) {
        const bytes = async part => new Uint8Array(await part.slice(start, start + 65536).arrayBuffer());
        const [left, right] = await Promise.all([bytes(file), bytes(blob)]);
        if (!left.every((b, i) => b === right[i])) throw new Error('写入后校验不符，请另存后重试');
    }
}
