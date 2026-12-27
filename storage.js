import { describeStory, fingerprint, mapLimit, nonce, normalizeStoryRecord, readStatusOf } from './stories.js';
import { LocalChanges } from './local-store.js';
import { FileRegistry, isRegistryName } from './registry.js';
import { comparable, uniqueTitle } from './library-tools.js';
import { isManagedBackupName, managedBackupName, validateManagedBackup } from './backup.js';

// ST 1.16–1.20 provides atomic replacement of ONE file, but no compare-and-swap.
// An immutable body is published by a separate index page. A page covers one
// edit or a bounded import batch. Different writers never replace a shared list.
// Frequently changed fields have their own tiny, independently versioned files.
const PREFIX = 'ssb4-';
const ROOT = 'user/files/';
const INDEX = /^ssb4-index-([a-f0-9]{32})\.json$/;
const ITEM = /^ssb4-([a-f0-9]{16}_\d+)-(body|favorite|progress|tags|bookmarks|cover|character|deleted)-(\d{10})-([a-f0-9]{32})\.json$/;
// 4.0 rejects unknown ssb4- filenames and registry entries. Keep both the
// read-status log and its discovery markers outside the original namespace.
const READ_PREFIX = 'ssbread-';
const READ_ITEM = /^ssbread-([a-f0-9]{16}_\d+)-(readStatus)-(\d{10})-([a-f0-9]{32})\.json$/;
const itemParts = name => ITEM.exec(name) || READ_ITEM.exec(name);
const sameRevision = (left, right) => left.slice(0, -37) === right.slice(0, -37);
const indexName = token => `ssb4-index-${token}.json`;
const itemPrefix = (id, kind) => (kind === 'readStatus' ? READ_PREFIX : PREFIX) + fingerprint(id) + '-';
const isRecord = obj => obj && typeof obj === 'object' && !Array.isArray(obj);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const validFile = name => INDEX.test(name) || ITEM.test(name);

function nextFile(id, kind, base, token) {
    const revision = Number(itemParts(base)?.[3] || 0) + 1;
    return `${itemPrefix(id, kind)}${kind}-${String(revision).padStart(10, '0')}-${token}.json`;
}

function encodeBase64(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    return btoa(binary);
}

class CorruptFile extends Error { corrupt = true; }
class ListUnavailable extends Error {}
class AccountChanged extends Error {}
class Conflict extends Error {}

export class TavernFiles {
    constructor(context, request = (...args) => fetch(...args)) {
        this.context = context;
        this.request = request;
        this.readRegistry = new FileRegistry(this, name => READ_ITEM.test(name), READ_PREFIX);
    }

    async json(path, data, raw = false) {
        const ctx = this.context();
        if (typeof ctx.getRequestHeaders !== 'function') throw new Error('当前酒馆未提供 getRequestHeaders，请检查 ST 版本');
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 30000);
        try {
            const response = await this.request(path, {
                method: data === undefined ? 'GET' : 'POST',
                headers: ctx.getRequestHeaders(),
                body: data === undefined ? undefined : JSON.stringify(data),
                credentials: 'same-origin',
                mode: 'same-origin',
                redirect: 'error',
                cache: 'no-store',
                signal: controller.signal,
            });
            if (path === '/api/files/list' && [404, 405].includes(response.status)) {
                throw new ListUnavailable('当前酒馆没有 /api/files/list');
            }
            if (path === '/api/files/verify' && [404, 405].includes(response.status)) {
                throw new Error('酒馆缺少文件校验接口，已停止服务端同步。请先导出本机旧藏');
            }
            if (!response.ok) throw new Error(`酒馆文件请求失败（HTTP ${response.status}）`);
            if (path === '/api/files/delete') return;
            const text = await response.text();
            if (/^\s*</.test(text)) throw new Error('酒馆返回了网页，请检查登录状态和 ST 版本');
            if (raw) return text;
            try {
                return JSON.parse(text);
            } catch {
                if (path.startsWith('/' + ROOT)) throw new CorruptFile('文件内容不是有效 JSON');
                throw new Error('酒馆返回数据格式错误');
            }
        } catch (error) {
            if (error instanceof ListUnavailable || error instanceof CorruptFile) throw error;
            const reason = controller.signal.aborted ? new Error('酒馆文件请求超时，请检查网络后重试')
                : error instanceof TypeError ? new Error('无法连接酒馆，请检查网络或重新登录') : error;
            throw Object.assign(reason, { remote: true });
        } finally {
            clearTimeout(timeout);
        }
    }

    async user() {
        const profile = await this.json('/api/users/me');
        if (typeof profile?.handle !== 'string' || !profile.handle) throw new Error('无法确认酒馆账户');
        return profile.handle;
    }

    async checkBackupAccount(account) {
        if (!account || (this.account && this.account !== account) || await (this.identifyBackupAccount?.() ?? this.user()) !== account) {
            throw new AccountChanged('无法确认当前备份账户，请刷新酒馆页面');
        }
    }

    async listBackups(account, knownNames = []) {
        await this.checkBackupAccount(account);
        // Backup discovery must not change the live shelf's registry or listing mode.
        const known = new Set(Array.isArray(knownNames) ? knownNames.filter(isManagedBackupName) : []);
        let limited = false;
        let listed = [];
        try {
            listed = await this.json('/api/files/list', { prefix: 'ssb-backup-' });
            if (!Array.isArray(listed)) throw new Error('酒馆备份清单格式错误');
        } catch (error) {
            if (!(error instanceof ListUnavailable)) throw error;
            limited = true;
        }
        const present = await this.verify([...known]);
        for (const name of listed) {
            if (isManagedBackupName(name) && !known.has(name)) present.add(name);
        }
        await this.checkBackupAccount(account);
        return { names: [...present].sort().reverse(), limited };
    }

    async saveBackup(account, blob, register = () => {}) {
        const text = validateManagedBackup(await blob.text());
        const name = managedBackupName();
        await this.checkBackupAccount(account);
        if ((await this.verify([name])).has(name)) throw new Error('备份文件已存在，请重试');
        // Older servers cannot list files. Reserve the name before sending bytes
        // so even a lost upload response leaves a discoverable backup.
        await register(name);
        const data = encodeBase64(text);
        await this.checkBackupAccount(account);
        const result = await this.json('/api/files/upload', { name, data });
        await this.checkBackupAccount(account);
        if (result?.path !== ROOT + name && result?.path !== '/' + ROOT + name) {
            throw new Error('酒馆返回的备份路径不匹配');
        }
        // Compare the exact exported text, including whitespace, without parsing a second copy.
        const saved = await this.json('/' + ROOT + name, undefined, true);
        await this.checkBackupAccount(account);
        if (saved !== text) throw new Error('备份写后回读不一致，请检查存储后重试');
        return name;
    }

    async loadBackup(account, name) {
        if (!isManagedBackupName(name)) throw new Error('备份文件名无效');
        await this.checkBackupAccount(account);
        const text = await this.json('/' + ROOT + name, undefined, true);
        await this.checkBackupAccount(account);
        return validateManagedBackup(text);
    }

    async deleteBackup(account, name) {
        await this.loadBackup(account, name);
        await this.checkBackupAccount(account);
        await this.json('/api/files/delete', { path: ROOT + name });
        await this.checkBackupAccount(account);
        const remaining = await this.verify([name]);
        await this.checkBackupAccount(account);
        if (remaining.has(name)) throw new Error('酒馆仍保留该备份，删除未完成');
    }

    async verify(names) {
        const batches = [];
        for (let start = 0; start < names.length; start += 512) batches.push(names.slice(start, start + 512));
        const results = await mapLimit(batches, async batch => {
            const urls = batch.map(name => ROOT + name);
            const response = await this.json('/api/files/verify', { urls });
            if (!isRecord(response) || urls.some(url => typeof response[url] !== 'boolean')) {
                throw new Error('酒馆未完整返回文件校验结果，已停止同步');
            }
            return batch.filter((_, i) => response[urls[i]]);
        }, 2);
        return new Set(results.flat());
    }

    async list(prefix = PREFIX, fresh = false) {
        if (this.compat) return this.registry.list(prefix, fresh);
        let files;
        try {
            files = await this.json('/api/files/list', { prefix });
        } catch (error) {
            // Probe once. Do not mistake network/permission/server errors for a
            // change in backend capability or an account with no books.
            if (!(error instanceof ListUnavailable) || this.native) throw error;
            this.compat = true;
            this.registry = new FileRegistry(this, validFile);
            return this.registry.list(prefix, fresh);
        }
        if (!Array.isArray(files) || files.some(f => typeof f !== 'string' || !f.startsWith(prefix)
            || !(validFile(f) || isRegistryName(f)))) throw new Error('酒馆文件清单不符合预期，已停止同步');
        this.native = true;
        // After upgrading an older ST installation, retain the compatibility
        // registry as well. A rollback can then still discover new writes.
        if (!this.registry && files.some(isRegistryName)) this.registry = new FileRegistry(this, validFile);
        return files.filter(validFile).sort();
    }

    reserve(names) {
        return this.registry?.reserve(names);
    }

    async read(name) {
        if (!validFile(name) && !READ_ITEM.test(name) && !isRegistryName(name)) throw new Error('番外文件名无效');
        const result = await this.json('/' + ROOT + name);
        if (result?.schema !== 1 || result.name !== name || !result.data || result.check !== fingerprint(result.data)) {
            throw new CorruptFile('文件标识或内容校验失败');
        }
        return result.data;
    }

    async write(name, data) {
        if (!validFile(name) && !READ_ITEM.test(name) && !isRegistryName(name)) throw new Error('番外文件名无效');
        const payload = JSON.stringify({ schema: 1, name, data, check: fingerprint(data) });
        const result = await this.json('/api/files/upload', { name, data: encodeBase64(payload) });
        if (result?.path !== ROOT + name && result?.path !== '/' + ROOT + name) throw new Error('酒馆返回的文件路径不匹配');
        // Compare the actual JSON, including original whitespace in the story.
        if (!same(await this.read(name), data)) {
            throw Object.assign(new Error('写后回读不一致，请检查存储后重试'), { mismatch: true });
        }
    }

    async pruneProgress(name) {
        // Only discard a superseded progress marker, never a body, index, or deletion record.
        if (ITEM.exec(name)?.[2] !== 'progress') throw new Error('非进度文件');
        await this.json('/api/files/delete', { path: ROOT + name });
    }
}

const readFields = value => ({ readStatus: value?.status, readAt: value?.at, readSource: value?.source });

function checkField(kind, value) {
    switch (kind) {
        case 'deleted':
        case 'favorite': return typeof value === 'boolean';
        case 'character':
        case 'cover': return typeof value === 'string';
        case 'progress': return Number.isFinite(value) && value >= 0 && value <= 1;
        case 'readStatus': return isRecord(value) && Object.keys(value).length === 3 && !!readStatusOf(readFields(value));
        case 'bookmarks': return Array.isArray(value) && value.every(isRecord);
        case 'tags': return Array.isArray(value) && value.every(tag => typeof tag === 'string');
        default: return false;
    }
}

// Bind the recovery source to all original metadata, including prompt and
// unknown fields. A current backup can also contain later field revisions.
function recoveryChecks(story) {
    const { id, ssbOriginalId, ...core } = story;
    const checks = {};
    const fields = {
        favorite: ['favorite'], character: ['character'], tags: ['tags'],
        progress: ['scrollProgress', 'lastReadAt'], cover: ['v3Cover'], bookmarks: ['bookmarks'],
        ...(readStatusOf(story) ? { readStatus: ['readStatus', 'readAt', 'readSource'] } : {}),
    };
    for (const [kind, keys] of Object.entries(fields)) {
        checks[kind] = fingerprint(keys.map(key => core[key]));
        for (const key of keys) delete core[key];
    }
    checks.core = fingerprint(Object.keys(core).sort().map(key => [key, core[key]]));
    return checks;
}

function canRecover(entry, story) {
    const { row } = entry;
    if (row.check === fingerprint(story)) return true;
    if (!row.checks) return false;
    const source = recoveryChecks(story);
    if (row.checks.readStatus && !source.readStatus) return false;
    const effective = recoveryChecks(applyFields(entry, story));
    return Object.keys(source).every(key => {
        if (source[key] === row.checks[key]) return true;
        const field = entry.fields[key];
        return field && !field.invalid && field.file !== row.roleBase && effective[key] === source[key];
    });
}

function bodyRow(file, data) {
    const { story, roleBase = '' } = data;
    const parts = ITEM.exec(file);
    if (!parts || parts[2] !== 'body' || typeof story?.id !== 'string' || typeof story?.content !== 'string'
        || !file.startsWith(itemPrefix(story.id))) throw new CorruptFile('正文与文件标识不一致');
    return { file, meta: describeStory(story), roleBase, check: fingerprint(story), checks: recoveryChecks(story),
        ...(hasImportTitle(story) ? { renamed: true } : {}) };
}

function checkIndex(name, page) {
    if (!Array.isArray(page?.rows) || (!page.rows.length && !page.damaged?.length)) throw new CorruptFile('目录页格式错误');
    const token = INDEX.exec(name)[1];
    const seen = new Set();
    if (page.damaged !== undefined && (!Array.isArray(page.damaged) || page.damaged.some(file => {
        const parts = ITEM.exec(file);
        return parts?.[2] !== 'body' || parts[4] !== token;
    }))) throw new CorruptFile('目录损坏记录格式错误');
    for (const row of page.rows) {
        const parts = ITEM.exec(row?.file);
        const m = row?.meta;
        if (!parts || parts[2] !== 'body' || parts[4] !== token || seen.has(row.file)
            || typeof m?.id !== 'string' || !row.file.startsWith(itemPrefix(m.id))
            || !['digest', 'title', 'character', 'model', 'excerpt', 'createdAt'].every(field => typeof m[field] === 'string')
            || !Number.isFinite(m.timestamp) || !Number.isSafeInteger(m.charCount)
            || !checkField('progress', m.scrollProgress) || !checkField('tags', m.tags)
            || ('readStatus' in m && !readStatusOf(m))
            || !checkField('favorite', m.favorite) || 'content' in m || 'rawContent' in m || 'promptText' in m) {
            throw new CorruptFile('目录条目校验失败');
        }
        seen.add(row.file);
    }
}

function latestFields(names) {
    const newest = new Map();
    for (const name of names) {
        const parts = itemParts(name);
        if (!parts || parts[2] === 'body') continue;
        const key = parts[1] + '-' + parts[2];
        if ((newest.get(key) || '') < name) newest.set(key, name);
    }
    return [...newest.values()];
}

function setField(entry, file, change) {
    const kind = itemParts(file)[2];
    const { value } = change;
    if (change.id !== entry.row.meta.id || !checkField(kind, value)) throw new CorruptFile('状态记录与藏书不匹配');
    entry.fields[kind] = { file, value, at: change.at };
}

function applyFields(entry, story, summary = false) {
    const result = { ...story };
    for (const [kind, { file, value, at, invalid, fallback }] of Object.entries(entry.fields)) {
        if (invalid) {
            if (kind === 'readStatus' && fallback) Object.assign(result, readFields(fallback));
            continue;
        }
        if (kind === 'deleted' || (kind === 'character' && file === entry.row.roleBase)) continue;
        if (kind === 'progress') {
            result.scrollProgress = value;
            result.lastReadAt = at;
        } else if (kind === 'readStatus') {
            Object.assign(result, readFields(value));
        } else if (kind === 'bookmarks' && summary) {
            result.bookmarkCount = value.length;
        } else if (kind === 'cover') {
            result.v3Cover = value;
        } else {
            result[kind] = value;
        }
    }
    return result;
}

function version(entry, kind) {
    return (kind === 'body' ? (entry?.row.sourceId ? '' : entry?.row.file) : entry?.fields[kind]?.file) || '';
}

// A client can finish its read-back before a racing client publishes the same
// revision. Make each distinct sibling independently readable and exportable
// even then. A later edit of the sibling uses its own stable ID and file prefix.
function exposeBranches(history, entries) {
    const groups = new Map();
    for (const row of history.values()) {
        const key = row.file.slice(0, -37); // all but the 32-hex nonce and .json
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(row);
    }
    for (const group of groups.values()) {
        if (group.length < 2) continue;
        group.sort((a, b) => a.file < b.file ? 1 : -1);
        const known = new Set([group[0].check]);
        for (const row of group.slice(1)) {
            if (row.check && known.has(row.check)) continue;
            known.add(row.check);
            const sourceId = row.meta.id;
            const id = 'ss_branch_' + fingerprint(sourceId) + '_' + ITEM.exec(row.file)[4];
            const branch = { ...row, sourceId, meta: { ...row.meta, id } };
            history.set(row.file, branch);
            if (!entries.has(id)) entries.set(id, { row: branch, fields: {} });
        }
    }
}

const deleted = entry => entry?.fields.deleted?.value === true;
const conflictMessage = '另一端已修改此项，已保留待存内容。请刷新核对，必要时将编辑另存为副本';

export class StoryStore {
    constructor(files, local = new LocalChanges()) {
        this.files = files;
        this.local = local;
        files.local = local;
        // Detect cookie changes during multi-step backups through the same
        // account guard that invalidates the live shelf and pending actions.
        files.identifyBackupAccount = () => this.identify();
        this.account = '';
        this.ready = false;
        this.blocked = false;
        this.entries = new Map();
        this.history = new Map();
        this.unavailable = new Set();
        this.missing = new Set();
        this.cache = new Map();
        this.pending = new Map();
        this.savingUid = null;
        this.problems = [];
        this.localError = '';
        this.tail = Promise.resolve();
    }

    serial(task) {
        const work = this.tail.then(task);
        this.tail = work.catch(() => {}); // keep the queue usable; the caller receives the original rejection
        return work;
    }

    async identify() {
        if (this.blocked) throw new AccountChanged('登录账户已变化，请刷新酒馆页面');
        const user = await this.files.user();
        if (this.account && this.account !== user) {
            this.blocked = true;
            this.ready = false;
            this.entries.clear();
            this.history.clear();
            this.cache.clear();
            this.pending.clear();
            throw new AccountChanged('登录账户已变化，请刷新酒馆页面');
        }
        if (!this.account) {
            this.account = this.files.account = user;
            try {
                for (const op of await this.local.list(user)) this.pending.set(op.uid, op);
            } catch {
                this.localError = '无法读取本机待存队列，请检查浏览器存储权限';
            }
        }
        return user;
    }

    get count() {
        let count = 0;
        for (const entry of this.entries.values()) if (!deleted(entry)) count++;
        return count;
    }

    metadata(id) {
        const entry = this.entries.get(id);
        if (!entry || deleted(entry)) return null;
        const meta = applyFields(entry, entry.row.meta, true);
        if (entry.row.sourceId) meta.concurrent = true;
        if (entry.fields.readStatus?.concurrent) meta.readConflict = true;
        return meta;
    }

    catalog() {
        return Array.from(this.entries.keys(), id => this.metadata(id)).filter(Boolean).sort((a, b) => b.timestamp - a.timestamp);
    }

    refresh(fresh = false) {
        return this.serial(() => this.scan(fresh));
    }

    async scan(fresh = false) {
        await this.identify();
        const names = await this.files.list(PREFIX, fresh);
        if (!names.length && this.entries.size) throw new Error('服务端文件清单意外为空，已保留上次目录');
        const readNames = names.length ? await this.files.readRegistry.list(READ_PREFIX, fresh) : [];
        // Registries return unique, sorted names. Keep both immutable files
        // if another device publishes the same revision after our read-back.
        const readRaces = new Set(readNames.filter((name, i) => i && sameRevision(name, readNames[i - 1])));
        const present = new Set([...names, ...readNames]);
        const cache = new Map();
        const history = new Map();
        const entries = new Map();
        const problems = [];
        const pages = names.filter(name => INDEX.test(name));
        // A registered state may have been lost after commit or interrupted
        // before upload. Neither case permits pretending the state was empty.
        const missing = this.files.compat ? this.files.registry.absent || [] : [];
        const fields = latestFields([...present, ...missing, ...(this.files.readRegistry.absent || [])]);
        const damaged = new Set();
        const read = async name => {
            const result = !fresh && this.cache.has(name) ? this.cache.get(name) : await this.files.read(name);
            cache.set(name, result);
            return result;
        };
        const badPages = new Set();
        await mapLimit(pages, async name => {
            try {
                checkIndex(name, await read(name));
            } catch (error) {
                if (!(error instanceof CorruptFile)) throw error;
                badPages.add(name);
                cache.delete(name);
            }
        });
        for (const name of pages) {
            if (badPages.has(name)) continue;
            for (const file of cache.get(name).damaged || []) damaged.add(file);
            for (const row of cache.get(name).rows) {
                history.set(row.file, row);
                const id = row.meta.id;
                const old = entries.get(id);
                if (!old || old.row.file < row.file) entries.set(id, { row, fields: {} });
            }
        }
        exposeBranches(history, entries);
        const byPrefix = new Map([...entries].map(([id, entry]) => [itemPrefix(id), entry]));
        for (const name of damaged) {
            const current = byPrefix.get(PREFIX + ITEM.exec(name)[1] + '-');
            if (!current || name > current.row.file) problems.push({ type: 'orphan', name });
        }
        for (const name of names) {
            const parts = ITEM.exec(name);
            if (parts?.[2] === 'body' && !history.has(name) && !damaged.has(name)) badPages.add(indexName(parts[4]));
        }
        for (const name of badPages) problems.push({ type: 'index', name });
        // A server restore may have put a missing file back since the previous scan.
        for (const file of this.missing) if (present.has(file)) this.unavailable.delete(file);
        this.missing = new Set([...history.keys()].filter(file => !present.has(file)));
        for (const file of this.missing) this.unavailable.add(file);
        for (const entry of entries.values()) {
            if (this.unavailable.has(entry.row.file)) problems.push({ type: 'missing', name: entry.row.file });
        }
        await mapLimit(fields, async name => {
            const [, key, kind] = itemParts(name);
            const entry = byPrefix.get(PREFIX + key + '-');
            try {
                if (!present.has(name)) throw new CorruptFile('状态文件缺失');
                const change = await read(name);
                if (typeof change?.id !== 'string' || !name.startsWith(itemPrefix(change.id, kind)) || !checkField(kind, change.value)) {
                    throw new CorruptFile('状态文件标识或内容不匹配');
                }
                if (!entry) problems.push({ type: 'detached', name, id: change.id, kind });
                else {
                    setField(entry, name, change);
                    if (readRaces.has(name)) entry.fields[kind].concurrent = true;
                }
            } catch (error) {
                if (!(error instanceof CorruptFile)) throw error;
                cache.delete(name);
                // Quarantine this value only. A broken tombstone must not cause
                // deleted text to reappear. Keep the revision for explicit recovery.
                if (entry) entry.fields[kind] = { file: name, invalid: true, missing: !present.has(name), value: kind === 'deleted' };
                if (entry && kind === 'readStatus') {
                    // Display the last verified mark if a file has been lost or
                    // damaged. Report the problem and block complete backups.
                    const prefix = itemPrefix(entry.row.meta.id, kind);
                    for (const prior of readNames.filter(n => n < name && n.startsWith(prefix)).reverse()) {
                        try {
                            const change = await read(prior);
                            if (change?.id !== entry.row.meta.id || !checkField(kind, change.value)) continue;
                            entry.fields[kind].fallback = change.value;
                            break;
                        } catch (error) {
                            if (!error.corrupt) throw error;
                        }
                    }
                }
                problems.push({ type: 'field', name, id: entry?.row.meta.id, kind });
            }
        });
        for (const id of this.entries.keys()) {
            if (!entries.has(id) && !problems.length) throw new Error('服务端目录意外缩减，已保留上次目录，请检查文件');
        }
        // Publish only a complete read. Transport/auth/JSON errors never become an empty shelf.
        this.problems = problems;
        if (problems.some(p => p.type === 'index') && this.entries.size && !entries.size) return this.catalog();
        this.history = history;
        this.entries = entries;
        this.cache = cache;
        this.ready = true;
        return this.catalog();
    }

    async readBody(row) {
        try {
            const data = await this.files.read(row.file);
            if (data.story?.id !== (row.sourceId || row.meta.id) || typeof data.story?.content !== 'string'
                || (row.check && fingerprint(data.story) !== row.check)
                || fingerprint(data.story.content) !== row.meta.digest || data.story.content.length !== row.meta.charCount) {
                throw new CorruptFile('正文与目录不符，请在数据管理中检查目录');
            }
            this.unavailable.delete(row.file);
            return row.sourceId ? { ...data.story, id: row.meta.id, ssbOriginalId: row.sourceId } : data.story;
        } catch (error) {
            if (error instanceof CorruptFile) this.unavailable.add(row.file);
            throw error;
        }
    }

    async detail(id) {
        const entry = this.entries.get(id);
        if (!entry || deleted(entry)) throw new Error('当前篇目不可用，请刷新目录');
        return applyFields(entry, await this.readBody(entry.row));
    }

    // The token binds a bounded group of self-contained bodies to one small page.
    // Rebuilding a damaged page does not depend on any local catalog or source APK.
    async repairPages() {
        const names = await this.files.list();
        for (const problem of this.problems.filter(p => p.type === 'index')) {
            const token = INDEX.exec(problem.name)[1];
            const bodies = names.filter(name => {
                const match = ITEM.exec(name);
                return match?.[2] === 'body' && match[4] === token;
            });
            if (!bodies.length) throw new Error('损坏的目录页没有可校验正文，请从备份恢复');
            const damaged = [];
            const rows = (await mapLimit(bodies, async name => {
                try {
                    return bodyRow(name, await this.files.read(name));
                } catch (error) {
                    if (!error.corrupt) throw error;
                    damaged.push(name);
                    return null;
                }
            })).filter(Boolean);
            await this.identify();
            await this.files.reserve([problem.name]);
            await this.files.write(problem.name, { rows, ...(damaged.length ? { damaged: damaged.sort() } : {}) });
        }
        await this.scan(true);
    }

    repair(progress = () => {}) {
        return this.serial(async () => {
            await this.scan(true);
            if (this.files.registry?.warning) await this.files.registry.repair();
            if (this.files.readRegistry.warning) await this.files.readRegistry.repair();
            await this.repairPages();
            const active = [...this.entries.values()].filter(entry => !deleted(entry));
            let done = 0;
            await mapLimit(active, async ({ row }) => {
                if (!this.missing.has(row.file)) {
                    try {
                        await this.readBody(row);
                    } catch (error) {
                        if (!(error instanceof CorruptFile)) throw error;
                    }
                }
                progress(`正在核对正文 ${++done} / ${active.length}`);
            });
            await this.scan(true);
            if (this.problems.length) throw new Error('仍有正文或状态文件缺失，请导入含原文的完整备份');
        });
    }

    // A known missing/corrupt body is never overwritten. Publish a new revision
    // only when both the stable ID and the exact-text fingerprint match its index.
    async recoverBody(row, story) {
        const entry = this.entries.get(story.id);
        if (entry?.row.file !== row.file || !this.unavailable.has(row.file)
            || row.meta.digest !== fingerprint(story.content) || row.meta.charCount !== story.content.length
            || !canRecover(entry, story)) {
            throw new Error('备份与受损藏书不匹配，未替换服务端正文');
        }
        await this.identify();
        const names = await this.files.list(itemPrefix(story.id));
        const latest = names.filter(name => ITEM.exec(name)?.[2] === 'body').at(-1);
        if (latest && latest > row.file) throw new Conflict('另一端正在修复或编辑这篇藏书，请刷新后重试');
        if (names.includes(row.file)) {
            try {
                await this.readBody(row);
                return row;
            } catch (error) {
                if (!(error instanceof CorruptFile)) throw error;
            }
        }
        const token = nonce();
        const file = nextFile(story.id, 'body', row.file, token);
        const data = { story, roleBase: row.roleBase };
        const replacement = bodyRow(file, data);
        await this.files.reserve([file, indexName(token)]);
        await this.files.write(file, data);
        await this.files.write(indexName(token), { rows: [replacement] });
        entry.row = replacement;
        this.history.set(file, replacement);
        return replacement;
    }

    revision(id) {
        const entry = this.entries.get(id);
        return { body: version(entry, 'body'), character: version(entry, 'character'),
            deleted: version(entry, 'deleted'), readStatus: version(entry, 'readStatus') };
    }

    // Writes are serialized. Keep the active journal entry for crash recovery
    // and backup guards, but only offer failed or recovered work for retry.
    pendingItems() {
        return [...this.pending.values()].filter(op => op.uid !== this.savingUid);
    }

    async remember(op) {
        this.pending.set(op.uid, op);
        try {
            if (!op.account) throw new Error('未确认登录账户');
            await this.local.save(op);
            // A burst of offline scroll events needs just the last position.
            if (op.kind === 'progress') {
                for (const older of this.pending.values()) {
                    if (older.id === op.id && older.kind === op.kind && older.base === op.base && older.uid !== op.uid) {
                        await this.forget(older);
                    }
                }
            }
        } catch {
            this.localError = '待存操作仅保留在本页，关闭前请导出待存数据';
        }
    }

    async forget(op) {
        try {
            if (op.account) await this.local.remove(op.uid);
        } catch {
            this.localError = '本机待存标记清理失败，重试会重新校验';
        }
        this.pending.delete(op.uid);
        if (!this.pending.size && this.localError.startsWith('待存操作仅')) this.localError = '';
    }

    // Journal before contacting ST. Failed edits include the full record so the
    // original draft remains available even if an editor is closed or reloaded.
    save(id, kind, value, expected = this.revision(id)) {
        if (!id || typeof id !== 'string' || (kind === 'body' ? value?.id !== id : !checkField(kind, value))) {
            throw new Error('无效的藏书操作');
        }
        const op = {
            uid: nonce(), account: this.account, at: Date.now(), id, kind,
            value: JSON.parse(JSON.stringify(value)),
            base: kind === 'body' ? expected.body : kind === 'readStatus' ? expected.readStatus ?? version(this.entries.get(id), kind)
                : version(this.entries.get(id), kind),
            roleBase: expected.character, life: expected.deleted, bodyBase: expected.body,
        };
        return this.serial(async () => {
            if (this.blocked) throw new AccountChanged('请刷新酒馆页面');
            if (!this.account) {
                try {
                    await this.identify();
                } catch (error) {
                    await this.remember(op);
                    throw new Error('未能确认账户，待存数据仅在本页。请在关闭前导出待存数据', { cause: error });
                }
            }
            op.account ||= this.account;
            this.savingUid = op.uid;
            try {
                await this.remember(op);
                await this.commit(op);
                // Only a fresh, confirmed manual decision supersedes older
                // queued marks. Neither an automatic event nor a retry does.
                if (kind === 'readStatus' && op.value.source === 'manual') {
                    for (const old of this.pending.values()) {
                        if (old.account === op.account && old.id === id && old.kind === kind) await this.forget(old);
                    }
                }
            } catch (error) {
                if (error instanceof AccountChanged) throw error;
                const detail = this.localError ? '请在关闭本页前导出待存数据' : '已保留待存操作，可在数据管理中重试';
                throw new Error(error.message + '。' + detail, { cause: error });
            } finally {
                this.savingUid = null;
            }
            return this.metadata(id);
        });
    }

    async commit(op) {
        const { id, kind, base, uid } = op;
        if (!this.ready) await this.scan();
        else await this.identify();
        if (!op.account || op.account !== this.account) throw new Error('操作所属账户未确认，请导出待存数据');
        const entry = this.entries.get(id);
        const file = nextFile(id, kind, base, uid);
        const prefix = itemPrefix(id);
        const status = kind === 'readStatus';
        if (status && (!READ_ITEM.test(file) || !checkField(kind, op.value))) throw new Error('待存阅读状态无效');
        const listFiles = async () => {
            const items = await this.files.list(prefix);
            return status ? items.concat(await this.files.readRegistry.list(itemPrefix(id, kind))) : items;
        };
        const list = await listFiles();
        const latest = (key, names = list) => {
            const live = names.filter(name => itemParts(name)?.[2] === key).at(-1) || '';
            const absent = entry?.fields[key];
            // A retry can finish its own reservation. Explicit recovery of a
            // different missing file must advance past its reserved revision.
            return absent?.missing && absent.file !== file && absent.file > live ? absent.file : live;
        };
        const body = kind === 'body';
        const data = body ? { story: op.value, roleBase: op.roleBase } : { id, value: op.value, at: op.at };
        if (list.includes(file)) {
            // A previous request may have succeeded just before the connection failed.
            if (!same(await this.files.read(file), data)) throw new Conflict(conflictMessage);
            if (latest(kind) !== file) throw new Conflict(conflictMessage);
        } else {
            const checkBase = names => {
                if (latest(kind, names) !== base || latest('deleted', names) !== op.life
                    || (kind !== 'deleted' && deleted(entry))
                    || (body && latest('character', names) !== op.roleBase)
                    || (!body && (!entry || (!latest('body', names) && !entry.row.sourceId)))) {
                    throw new Conflict(conflictMessage);
                }
                if (['deleted', 'character', 'bookmarks'].includes(kind)
                    && latest('body', names) !== (op.bodyBase ?? version(entry, 'body'))) throw new Conflict(conflictMessage);
            };
            checkBase(list);
            if (status) {
                // Publish the immutable mark only after verifying it. A failed
                // upload leaves the last good mark visible on every device.
                if ((await this.files.verify([file])).has(file)) {
                    if (!same(await this.files.read(file), data)) throw new Conflict(conflictMessage);
                } else await this.files.write(file, data);
                checkBase(await listFiles());
                await this.files.readRegistry.reserve([file]);
            } else {
                await this.files.reserve(body ? [file, indexName(uid)] : [file]);
                // Registering a new device can take longer than another edit.
                if (this.files.registry) checkBase(await listFiles());
                await this.files.write(file, data);
            }
        }
        if (status) {
            // Do not publish locally or retire a retry until the new head and
            // the story's deletion generation have both been verified.
            const after = await listFiles();
            if (latest(kind, after) !== file || latest('deleted', after) !== op.life || !entry || deleted(entry)) {
                throw new Conflict(conflictMessage);
            }
            setField(entry, file, data);
            if (after.some(name => name !== file && sameRevision(name, file))) entry.fields[kind].concurrent = true;
            this.cache.set(file, data);
            await this.forget(op);
            return;
        }
        if (body) {
            const row = bodyRow(file, data);
            const page = { rows: [row] };
            const name = indexName(uid);
            await this.files.write(name, page);
            this.cache.set(name, page);
            this.history.set(file, row);
            this.entries.set(id, { row, fields: entry?.fields || {} });
        } else {
            setField(entry, file, data);
            this.cache.set(file, data);
        }
        // A raced, same-revision write has a different nonce. Detect it even if
        // both clients passed the preflight check. Never silently discard a draft.
        const after = await this.files.list(prefix);
        const contenders = after.filter(name => name.startsWith(file.slice(0, -37)));
        if (!after.includes(file) || contenders.length > 1 || (kind !== 'deleted' &&
            (after.filter(name => ITEM.exec(name)?.[2] === 'deleted').at(-1) || '') !== op.life)) {
            await this.scan(true);
            if (version(this.entries.get(id), kind) !== file || (kind !== 'deleted' && deleted(this.entries.get(id)))) {
                throw new Conflict(conflictMessage);
            }
        }
        await this.forget(op);
        if (kind === 'progress' && base) {
            this.cache.delete(base);
            try {
                await this.files.pruneProgress(base);
            } catch {
                // Older revisions are harmless. A failed cleanup cannot invalidate a verified save.
                this.localError ||= '旧进度标记未清理，已按最新版读取';
            }
        }
    }

    retry({ adoptAccount } = {}) {
        return this.serial(async () => {
            await this.scan(true);
            const failures = [];
            for (const op of [...this.pending.values()].sort((a, b) => a.at - b.at)) {
                this.savingUid = op.uid;
                try {
                    if (!op.account && adoptAccount === this.account) {
                        op.account = this.account;
                        await this.remember(op);
                    }
                    await this.commit(op);
                } catch (error) {
                    if (error instanceof AccountChanged) throw error;
                    failures.push(error);
                } finally {
                    this.savingUid = null;
                }
            }
            await this.scan(true);
            if (failures.length) throw new Error(`仍有 ${failures.length} 项待保存。${failures[0].message}`);
        });
    }

    async saveCopy(op) {
        if (op.kind !== 'body' || op.account !== this.account || !this.pending.has(op.uid)) throw new Error('待存编辑无效');
        const branch = this.history.get(nextFile(op.id, 'body', op.base, op.uid));
        if (branch?.sourceId === op.id && !deleted(this.entries.get(branch.meta.id))
            && equivalent(await this.detail(branch.meta.id), op.value)) {
            await this.forget(op);
            return;
        }
        const story = { ...op.value, id: 'ss_' + nonce(), title: op.value.title + '（副本）' };
        await this.save(story.id, 'body', story);
        await this.forget(op);
    }

    // A new capture, or a resumed migration, cannot replace the parent list.
    // Pages are append-only. An interrupted page can be rebuilt from its token.
    importFile(id, token) {
        const damaged = this.problems.filter(p => p.type === 'orphan' && p.name.startsWith(itemPrefix(id)));
        const base = damaged.map(p => p.name).sort().at(-1) || '';
        return nextFile(id, 'body', base, token);
    }

    async publishBatch(records, token) {
        await this.identify();
        const reserved = records.map(story => this.importFile(story.id, token));
        await this.files.reserve([...reserved, indexName(token)]);
        const rows = await mapLimit(records, async story => {
            const file = this.importFile(story.id, token);
            const data = { story, roleBase: '' };
            await this.files.write(file, data);
            return bodyRow(file, data);
        });
        const name = indexName(token);
        await this.files.write(name, { rows });
        for (const row of rows) {
            this.entries.set(row.meta.id, { row, fields: {} });
            this.history.set(row.file, row);
        }
        return rows;
    }

    merge(source, progress = () => {}, { restoreDeleted = false, disambiguateTitles = false } = {}) {
        return this.serial(async () => {
            if (!Number.isSafeInteger(source.length) || source.length < 0) throw new Error('无法确认来源数量');
            await this.scan(true);
            if (this.problems.some(p => p.type === 'index')) await this.repairPages();
            if (this.problems.some(p => p.type === 'index')) throw new Error('服务端仍有损坏的目录，请先检查目录');
            if (!restoreDeleted && this.problems.some(p => p.type === 'field' && p.kind === 'deleted')) {
                throw new Error('删除标记损坏，条目已隐藏。核对备份后可勾选恢复已删除篇目');
            }
            const before = this.count;
            let renamed = 0;
            const titles = new Map();
            const registerTitle = (story, incoming = false) => {
                const who = comparable(story.character);
                if (!titles.has(who)) titles.set(who, new Map());
                const peers = titles.get(who);
                if (incoming && peers.has(comparable(story.title))) {
                    const title = uniqueTitle([...peers.values()], story.title, story.character);
                    story = withImportTitle(story, title);
                    renamed++;
                }
                peers.set(comparable(story.title), { id: story.id, title: story.title, character: story.character });
                return story;
            };
            if (disambiguateTitles) {
                for (const [id, entry] of this.entries) if (!deleted(entry)) registerTitle(this.metadata(id));
            }
            const detachedLife = new Set(this.problems.filter(p => p.type === 'detached' && p.kind === 'deleted').map(p => p.id));
            const byDigest = new Map();
            const rememberRow = row => {
                const key = row.meta.digest;
                if (!byDigest.has(key)) byDigest.set(key, []);
                byDigest.get(key).push(row);
            };
            for (const row of this.history.values()) {
                if (this.unavailable.has(row.file) && this.entries.get(row.meta.id)?.row.file !== row.file) continue;
                rememberRow(row);
            }
            const targets = [];
            let added = 0;
            let restored = 0;
            let skippedDeleted = 0;
            let recovered = 0;
            let conflicts = 0;
            let keptReadStatus = 0;
            let index = 0;
            while (index < source.length) {
                const batch = new Map();
                const token = nonce();
                let size = 0;
                while (index < source.length && batch.size < 24 && size < 2_000_000) {
                    let story = normalizeStoryRecord(await source.get(index));
                    const originalTitle = story.title;
                    const incoming = readStatusOf(story);
                    if ('readStatus' in story && !incoming) throw new Error('备份的阅读状态无效，已停止合并');
                    const digest = fingerprint(story.content);
                    const originalId = story.id;
                    // Inspect all revisions, including deleted ones. Re-running an old
                    // migration must never roll back an edit or resurrect a deletion.
                    const candidates = [...byDigest.get(digest) || []].sort((a, b) =>
                        Number(b.meta.id === originalId) - Number(a.meta.id === originalId));
                    let match;
                    for (const row of candidates) {
                        if (row.meta.id !== originalId && ((!row.renamed && row.meta.title !== story.title)
                            || row.meta.timestamp !== story.timestamp || row.meta.model !== story.model)) continue;
                        let current = batch.get(row.meta.id);
                        if (!current && !this.unavailable.has(row.file)) {
                            try {
                                current = await this.readBody(row);
                            } catch (error) {
                                if (!(error instanceof CorruptFile)) throw error;
                            }
                        }
                        if (!current) {
                            if (row.meta.id !== story.id || this.entries.get(story.id)?.row.file !== row.file) continue;
                            const entry = this.entries.get(story.id);
                            const backup = row.renamed && story.title !== row.meta.title
                                ? withImportTitle(story, row.meta.title) : story;
                            if (!canRecover(entry, backup)) continue;
                            match = await this.recoverBody(row, backup);
                            if (match.file !== row.file) recovered++;
                            rememberRow(match);
                            break;
                        }
                        if (current.content !== story.content) continue;
                        if (row.meta.id === originalId && this.entries.get(originalId)?.row.file === row.file) {
                            if (await this.restoreFields(row, current, story, restoreDeleted)) restored++;
                        }
                        const sibling = current.id === originalId || current.ssbOriginalId === originalId;
                        const other = this.entries.get(row.meta.id);
                        // An unrelated ID must never match a tombstone, or a
                        // revision that has since been changed or hidden.
                        if (!sibling && (this.entries.has(originalId) || deleted(other)
                            || (other && (other.row.file !== row.file || !equivalent(applyFields(other, current), story))))) continue;
                        if (this.matchesSource(row, current, story)) {
                            match = row;
                            break;
                        }
                    }
                    if (!match) {
                        if (this.entries.has(story.id) || batch.has(story.id)) {
                            story.ssbOriginalId = originalId;
                            story.id = `ss_conflict_${fingerprint(story)}`;
                            while (this.entries.has(story.id) || batch.has(story.id)) story.id += '_2';
                            conflicts++;
                        }
                        if (disambiguateTitles && !detachedLife.has(story.id)) story = registerTitle(story, true);
                        batch.set(story.id, story);
                        size += story.content.length + story.promptText.length;
                        match = bodyRow(this.importFile(story.id, token), { story });
                        rememberRow(match);
                    } else if (deleted(this.entries.get(match.meta.id))) {
                        if (restoreDeleted) {
                            await this.restoreMatched(match);
                            if (disambiguateTitles) registerTitle(this.metadata(match.meta.id));
                            restored++;
                        } else {
                            skippedDeleted++;
                        }
                    }
                    // Only the same live edition can gain an absent mark. Never
                    // roll back a newer decision, mark an edited book from an
                    // older edition, or create a duplicate for a mark alone.
                    const entry = this.entries.get(match.meta.id);
                    const staged = batch.get(match.meta.id);
                    let expectedRead;
                    if (match.meta.id === originalId && (staged || (entry?.row.file === match.file && !deleted(entry)))) {
                        const current = readStatusOf(staged || this.metadata(originalId));
                        expectedRead = current || incoming;
                        if (current && incoming && !same(current, incoming)) keptReadStatus++;
                        if (!current && incoming) {
                            if (staged) Object.assign(staged, readFields(incoming));
                            else await this.commit({ id: originalId, kind: 'readStatus', uid: nonce(), account: this.account,
                                value: incoming, base: version(entry, 'readStatus'), life: version(entry, 'deleted'), at: Date.now() });
                        }
                    }
                    targets.push({ file: match.file, originalId, originalTitle, incoming, expectedRead });
                    index++;
                }
                if (batch.size) {
                    await this.publishBatch([...batch.values()], token);
                    added += batch.size;
                    const reattached = [...batch.keys()].filter(id => detachedLife.has(id));
                    if (reattached.length) {
                        await this.scan(true);
                        for (const id of reattached) {
                            const entry = this.entries.get(id);
                            if (!deleted(entry)) continue;
                            added--;
                            if (restoreDeleted) {
                                await this.restoreMatched(entry.row);
                                restored++;
                            } else {
                                skippedDeleted++;
                            }
                        }
                    }
                }
                progress(`合并 ${index} / ${source.length}，已新增 ${added} 篇`);
            }
            // Re-list the server independently, then compare every original, including
            // skipped duplicates, against a fresh GET of its exact committed version.
            await this.scan(true);
            if (this.problems.length || this.count < before + added + restored || targets.length !== source.length) {
                if (this.problems.length) throw new Error('仍有正文或状态异常，未通过校验。请补充匹配的备份再续迁');
                throw new Error('迁移后目录数量未通过校验，请刷新后续迁');
            }
            for (let start = 0; start < targets.length; start += 24) {
                await mapLimit(targets.slice(start, start + 24), async ({ file, originalId, originalTitle, incoming, expectedRead }, offset) => {
                    const row = this.history.get(file);
                    const original = normalizeStoryRecord(await source.get(start + offset));
                    if (!row || originalId !== original.id || originalTitle !== original.title || !same(incoming, readStatusOf(original))
                        || (expectedRead && !same(expectedRead, readStatusOf(this.metadata(row.meta.id))))
                        || !this.matchesSource(row, await this.readBody(row), original)) {
                        throw new Error(`第 ${start + offset + 1} 篇正文或元数据校验失败，原件已保留`);
                    }
                });
                progress(`正文校验 ${Math.min(targets.length, start + 24)} / ${targets.length}`);
            }
            await source.verify?.();
            // Device history and drafts must only follow an unambiguous live
            // edition. A matching historical revision cannot identify today's text.
            const idMap = new Map();
            for (const { file, originalId } of targets) {
                const id = this.history.get(file).meta.id;
                const entry = this.entries.get(id);
                const unique = !idMap.has(originalId) || idMap.get(originalId) === id;
                idMap.set(originalId, unique && entry?.row.file === file && !deleted(entry) ? id : null);
            }
            return { before, after: this.count, added, restored, recovered, skippedDeleted, conflicts,
                renamed, keptReadStatus, idMap, verified: targets.length };
        });
    }

    async restoreFields(row, current, original, restoreDeleted) {
        const id = row.meta.id;
        const entry = this.entries.get(id);
        const damaged = Object.keys(entry.fields).filter(kind => entry.fields[kind].invalid);
        if (!damaged.length) return;
        const repaired = { ...entry, fields: { ...entry.fields } };
        const changes = [];
        for (const kind of damaged) {
            if (kind === 'deleted') continue; // handled by restoreMatched, only with explicit consent
            const value = kind === 'readStatus' ? readStatusOf(original)
                : kind === 'cover' ? original.v3Cover || '' : kind === 'progress' ? original.scrollProgress
                : kind === 'bookmarks' ? original.bookmarks || [] : original[kind];
            if (!checkField(kind, value)) throw new Error('备份缺少有效状态，无法修复');
            const at = kind === 'progress' ? original.lastReadAt || 0 : Date.now();
            repaired.fields[kind] = { value, at, file: version(entry, kind) };
            changes.push({ id, uid: nonce(), account: this.account, kind, value, base: version(entry, kind),
                life: version(entry, 'deleted'), at });
        }
        const source = row.renamed ? beforeImportTitle(current, original.title) : current;
        if (!equivalent(source, original) && !equivalent(applyFields(repaired, source), original)) return;
        const restored = deleted(entry) && restoreDeleted;
        if (restored) await this.restoreMatched(row);
        for (const op of changes) {
            op.life = version(entry, 'deleted');
            await this.commit(op);
        }
        return restored;
    }

    matchesSource(row, current, original) {
        if (row.renamed) current = beforeImportTitle(current, original.title);
        const matches = candidate => equivalent(candidate, original) || (row.meta.id === original.id
            && equivalent(withoutReadStatus(candidate), withoutReadStatus(original)));
        if (matches(current)) return true;
        const entry = this.entries.get(row.meta.id);
        // A full export contains the effective values of field revisions, while
        // a legacy file may match the unmodified source of an earlier revision.
        return entry?.row.file === row.file && matches(applyFields(entry, current));
    }

    async restoreMatched(row) {
        const id = row.meta.id;
        const life = version(this.entries.get(id), 'deleted');
        await this.commit({ id, uid: nonce(), account: this.account, kind: 'deleted', value: false, base: life, life, at: Date.now() });
    }

    async snapshot({ ids } = {}) {
        if (ids !== undefined && !(ids instanceof Set)) throw new Error('导出范围必须是篇目编号集合');
        const selected = ids === undefined ? null : [...ids];
        await this.refresh(true);
        if (this.problems.length) throw new Error('目录不完整，无法生成全量备份，请先检查目录');
        if (this.pending.size) throw new Error('仍有待存操作，请先重试或单独导出待存数据');
        const rows = selected ? selected.map(id => {
            const entry = this.entries.get(id);
            if (!entry || deleted(entry)) throw new Error('所选篇目已删除或不存在，请刷新后重新选择');
            return entry;
        }) : [...this.entries.values()].filter(entry => !deleted(entry));
        const signature = this.signature();
        return {
            length: rows.length,
            get: async i => applyFields(rows[i], await this.readBody(rows[i].row)),
            verify: async () => {
                await this.refresh(true);
                if (this.pending.size || this.problems.length || signature !== this.signature()) {
                    throw new Error('导出期间藏书有变化，请重试完整备份');
                }
            },
        };
    }

    signature() {
        return [...this.entries.values()].map(e =>
            [e.row.file, ...Object.values(e.fields).map(field => field.file).sort(),
                JSON.stringify(e.fields.readStatus?.value)].join('|')).sort().join('\n');
    }
}

function withImportTitle(story, title) {
    const change = { from: story.title, to: title };
    if (Object.hasOwn(story, 'ssbTitleChange')) change.previous = story.ssbTitleChange;
    return { ...story, title, ssbTitleChange: change };
}

function hasImportTitle(story) {
    const change = story.ssbTitleChange;
    return isRecord(change) && change.to === story.title && typeof change.from === 'string' && change.from !== change.to
        && Object.keys(change).every(key => ['from', 'to', 'previous'].includes(key));
}

// A re-export may already have been renamed in another library. Only unwind
// changes that actually produced this title, never a subsequent manual edit.
function beforeImportTitle(story, title) {
    while (story.title !== title && hasImportTitle(story)) {
        const { ssbTitleChange: change, ...before } = story;
        before.title = change.from;
        if (Object.hasOwn(change, 'previous')) before.ssbTitleChange = change.previous;
        story = before;
    }
    return story;
}

function withoutReadStatus(story) {
    if (!readStatusOf(story)) return story;
    const { readStatus, readAt, readSource, ...rest } = story;
    return rest;
}

// Equal text alone is insufficient: different characters, titles, notes or
// reading positions may intentionally represent different books.
function equivalent(left, right) {
    const identity = ({ id, hash, ssbOriginalId, ...rest }) =>
        Object.keys(rest).sort().map(key => [key, rest[key]]);
    return same(identity(left), identity(right));
}
