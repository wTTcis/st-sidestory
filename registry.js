// SillyTavern 1.16–1.19 has /verify but no /list. This registry contains
// filenames ONLY. No settings, attachments, story text or shared master list.
//
// Each installation owns a random 64-bit path in a hexadecimal prefix tree.
// e.g. 8, 8f, 8fe, ... Each prefix is a presence marker. Two writers sharing
// a prefix can write it in either order: discovery checks all 16 children.
// Both markers for a prefix have the same meaning. An immutable page marker
// also prevents a missing final page from being mistaken for a shorter log.
// The marker's optional hint just saves round trips on the first cold scan.
// Each writer appends to its own mirrored, bounded pages. Original ssb4- files
// reserve a name before upload. Read marks publish after successful read-back.
import { mapLimit, nonce } from './stories.js';

const DIGITS = '0123456789abcdef';
const SLOT = /^[a-f0-9]{16}$/;
const PAGE_SIZE = 256;
const children = prefix => [...DIGITS].map(digit => prefix + digit);

export const isRegistryName = name => /^(?:ssb4|ssbread)-(?:initialized|node-[a-f0-9]{1,16}(?:-b)?|map-[a-f0-9]{16}-\d+-(?:[ab]|mark))\.json$/.test(name);

export class FileRegistry {
    constructor(api, validFile, prefix = 'ssb4-') {
        this.prefix = prefix;
        this.initializedName = prefix + 'initialized.json';
        this.markers = path => ['', '-b'].map(side => `${prefix}node-${path}${side}.json`);
        this.pageMark = (slot, n) => `${prefix}map-${slot}-${n}-mark.json`;
        this.pair = (slot, n) => ['a', 'b'].map(side => `${prefix}map-${slot}-${n}-${side}.json`);
        this.api = api;
        this.validFile = validFile;
        this.writers = new Set();
        this.sealed = new Map();
        this.memoryId = nonce();
        this.pageCounts = new Map();
        this.warning = '';
    }

    async discover() {
        const found = new Set();
        const visited = new Set();
        const pending = new Set(['']);
        const seed = id => {
            for (let n = 1; n < id.length; n++) pending.add(id.slice(0, n));
        };
        for (const id of this.writers) seed(id);
        while (pending.size) {
            const prefixes = [...pending].filter(prefix => !visited.has(prefix));
            pending.clear();
            if (!prefixes.length) break;
            for (const prefix of prefixes) visited.add(prefix);
            const candidates = prefixes.flatMap(children);
            const test = candidates.flatMap(this.markers);
            if (prefixes.includes('')) test.push(this.initializedName);
            const exists = await this.api.verify(test);
            if (prefixes.includes('')) this.initialized = exists.has(this.initializedName);
            const hints = [];
            for (const path of candidates) {
                const present = this.markers(path).filter(name => exists.has(name));
                if (!present.length) continue;
                if (present.length < 2) this.warning = '设备登记路径镜像不完整，可检查并修复目录';
                if (path.length === 16) found.add(path);
                else if (!visited.has(path)) {
                    pending.add(path);
                    hints.push({ path, name: present[0] });
                }
            }
            await mapLimit(hints, async ({ path, name }) => {
                // A damaged hint never authorizes data access or hides another branch.
                try {
                    const { hint } = await this.api.read(name);
                    if (SLOT.test(hint) && hint.startsWith(path)) seed(hint);
                } catch (error) {
                    if (!error.corrupt) throw error;
                }
            });
        }
        if (this.initialized && !found.size) {
            throw new Error('服务端曾保存番外，但未找到设备登记，请保留原文件并检查备份');
        }
        for (const writer of this.writers) {
            if (!found.has(writer)) throw new Error(`酒馆中的设备登记不完整，请检查 ${this.prefix} 文件`);
        }
        this.writers = found;
        return found;
    }

    async pages(slot) {
        const pages = [];
        for (let n = 0; ; n += 32) {
            const batch = Array.from({ length: 32 }, (_, i) => this.pair(slot, n + i));
            const marks = batch.map((_, i) => this.pageMark(slot, n + i));
            const exists = await this.api.verify([...batch.flat(), ...marks]);
            for (let i = 0; i < batch.length; i++) {
                const present = batch[i].filter(name => exists.has(name));
                if (!present.length && exists.has(marks[i])) throw new Error('设备登记页及其镜像均缺失，请从酒馆文件备份恢复');
                if (!present.length) continue;
                if (!exists.has(marks[i])) this.warning = '设备登记页缺少标记，可检查并修复目录';
                if (pages.length !== n + i) throw new Error('设备登记页缺失，已停止同步');
                pages.push(present);
            }
            if (pages.length < n + batch.length) break;
        }
        if ((this.pageCounts.get(slot) || 0) > pages.length) throw new Error('已知设备登记页减少，已停止同步');
        this.pageCounts.set(slot, pages.length);
        return pages;
    }

    async readPage(slot, names, fresh = false) {
        const key = names[0];
        if (!fresh && this.sealed.has(key)) return this.sealed.get(key);
        const copies = await Promise.all(names.map(async name => {
            try {
                const data = await this.api.read(name);
                if (typeof data.owner !== 'string' || !data.owner.startsWith(slot)
                    || !Array.isArray(data.files) || !data.files.length || !data.files.every(this.validFile)) return null;
                return data;
            } catch (error) {
                if (error.corrupt) return null;
                throw error;
            }
        }));
        const valid = copies.filter(Boolean);
        if (!valid.length) throw new Error('设备登记页及其镜像均无法校验，请使用备份恢复');
        if (valid.some(copy => copy.owner !== valid[0].owner)) throw new Error('设备标识冲突，已停止写入');
        const files = [...new Set(valid.flatMap(copy => copy.files))];
        const result = { owner: valid[0].owner, files };
        if (valid.length < 2 || valid.some(copy => copy.files.length !== files.length)) {
            this.warning = '设备登记页镜像不完整，可检查并修复目录';
        } else if (files.length >= PAGE_SIZE) {
            this.sealed.set(key, result);
        }
        return result;
    }

    async list(prefix, fresh) {
        this.warning = '';
        const writers = [...await this.discover()];
        const pages = await mapLimit(writers, async slot => {
            const pairs = await this.pages(slot);
            if (!pairs.length) throw new Error('设备登记页缺失，无法确认服务端数量');
            return pairs.map(names => ({ slot, names }));
        });
        const groups = await mapLimit(pages.flat(), ({ slot, names }) => this.readPage(slot, names, fresh));
        const names = [...new Set(groups.flatMap(page => page.files).filter(name => name.startsWith(prefix)))];
        // A reserved name whose upload never completed is not a committed file.
        const present = await this.api.verify(names);
        if (prefix === this.prefix) this.absent = names.filter(name => !present.has(name));
        return [...present].sort();
    }

    async register(slot) {
        const path = Array.from({ length: slot.length }, (_, i) => slot.slice(0, i + 1));
        const exists = await this.api.verify(path.flatMap(this.markers));
        const publish = async prefix => {
            for (const name of this.markers(prefix)) {
                if (exists.has(name)) continue;
                try {
                    await this.api.write(name, { hint: slot });
                } catch (error) {
                    // Another new writer may have concurrently published a valid hint.
                    if (!error.mismatch) throw error;
                    const { hint } = await this.api.read(name);
                    if (!SLOT.test(hint) || !hint.startsWith(prefix)) throw error;
                }
            }
        };
        await mapLimit(path.slice(0, -1), publish, 6);
        await publish(slot);
        this.writers.add(slot);
    }

    async reserve(names) {
        const append = async owner => {
            const slot = owner.slice(0, 16);
            const pages = await this.pages(slot);
            let n = Math.max(0, pages.length - 1);
            let files = [];
            if (pages.length) {
                const current = await this.readPage(slot, pages[n], true);
                if (current.owner !== owner) throw new Error('设备登记已由其他客户端占用，未覆盖任何文件');
                if (current.files.length >= PAGE_SIZE) n++;
                else files = current.files;
            }
            const data = { owner, files: [...new Set([...files, ...names])] };
            for (const name of this.pair(slot, n)) await this.api.write(name, data);
            if (n >= pages.length) await this.api.write(this.pageMark(slot, n), { slot, n });
            if (!this.writers.has(slot)) await this.register(slot);
            if (!this.initialized) {
                // Existence only, never a global, mutable list of writers.
                await this.api.write(this.initializedName, { initialized: true });
                this.initialized = true;
            }
        };
        if (this.api.local?.withWriter) return this.api.local.withWriter(this.api.account, append);
        try {
            await append(this.memoryId);
        } catch (error) {
            this.memoryId = nonce();
            throw error;
        }
    }

    async repair() {
        for (const slot of await this.discover()) {
            await this.register(slot);
            const pages = await this.pages(slot);
            for (let i = 0; i < pages.length; i++) {
                const names = pages[i];
                const page = await this.readPage(slot, names, true);
                if (!(await this.api.verify([this.pageMark(slot, i)])).size) await this.api.write(this.pageMark(slot, i), { slot, n: i });
                // A lagging mirror may be repaired only if its peers already
                // contain everything in it. Never replace a newer snapshot.
                for (const name of this.pair(slot, i)) {
                    if ((await this.api.verify([name])).has(name)) {
                        try {
                            const current = await this.api.read(name);
                            if (current.owner !== page.owner || !Array.isArray(current.files)
                                || current.files.length >= page.files.length || !current.files.every(f => page.files.includes(f))) continue;
                        } catch (error) {
                            if (!error.corrupt) throw error;
                        }
                    }
                    await this.api.write(name, page);
                }
            }
        }
    }
}
