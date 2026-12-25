import { nonce } from './stories.js';

// The original v1 store has no account column. Never upgrade, create, write or clear it.
const DB_NAME = 'SideStoryBoxGlobalDB';
const DB_VERSION = 1;
const STORE_NAME = 'stories';
const SYNC_DB = 'SideStoryBoxSyncDB';

function openDatabase(legacy) {
    return new Promise((resolve, reject) => {
        let finished = false;
        let absent = false;
        let request;
        function fail(error) {
            clearTimeout(timer);
            finished = true;
            reject(error);
        }
        const timer = setTimeout(() => fail(new Error('本机数据库打开超时，请关闭旧标签页后重试')), 10000);
        try {
            request = indexedDB.open(legacy ? DB_NAME : SYNC_DB, legacy ? DB_VERSION : 1);
        } catch (error) {
            fail(error);
            return;
        }
        request.onupgradeneeded = event => {
            if (legacy || finished) {
                // IndexedDB uses versionchange even for the first open of a nonexistent DB.
                absent = legacy && event.oldVersion === 0;
                request.transaction.abort();
                return;
            }
            const pending = request.result.createObjectStore('pending', { keyPath: 'uid' });
            pending.createIndex('account', 'account');
            request.result.createObjectStore('info');
        };
        request.onerror = event => {
            clearTimeout(timer);
            if (absent && request.error?.name === 'AbortError') {
                event.preventDefault();
                resolve(null);
            } else {
                fail(request.error || new Error('本机数据库打开失败'));
            }
        };
        request.onsuccess = () => {
            const db = request.result;
            clearTimeout(timer);
            if (finished) return db.close();
            db.onversionchange = () => db.close();
            if (legacy && !db.objectStoreNames.contains(STORE_NAME)) {
                db.close();
                return fail(new Error('旧库缺少 stories 表，已停止读取'));
            }
            resolve(db);
        };
    });
}

function transaction(db, table, mode, action) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(table, mode);
        const req = action(tx.objectStore(table));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = tx.onabort = () => reject(tx.error || (req.readyState === 'done' && req.error) || new Error('本机数据库事务未完成'));
    });
}

export class LegacyShelf {
    async count() {
        const db = await openDatabase(true);
        if (!db) return 0;
        try {
            const count = await transaction(db, STORE_NAME, 'readonly', store => store.count());
            if (!Number.isSafeInteger(count) || count < 0) throw new Error('无法确认旧藏数量');
            return count;
        } finally {
            db.close();
        }
    }

    // Fetch one record at a time; migration never holds the entire old library in memory.
    async snapshot() {
        const db = await openDatabase(true);
        if (!db) throw new Error('当前站点没有旧库，请检查原 APK、地址及端口');
        const read = fn => transaction(db, STORE_NAME, 'readonly', fn);
        try {
            const keys = await read(store => store.getAllKeys());
            if (!Array.isArray(keys)) throw new Error('无法读取旧藏主键');
            return {
                length: keys.length,
                async get(index) {
                    const story = await read(store => store.get(keys[index]));
                    if (!story || typeof story !== 'object') throw new Error(`第 ${index + 1} 篇旧藏读取失败，请重试`);
                    return story;
                },
                async verify() {
                    const current = await read(store => store.getAllKeys());
                    if (current.length !== keys.length || keys.some((key, i) => indexedDB.cmp(key, current[i]) !== 0)) {
                        throw new Error('读取期间旧库发生变化，请关闭旧版页面后重试');
                    }
                },
                close: () => db.close(),
            };
        } catch (error) {
            db.close();
            throw error;
        }
    }
}

export class LocalChanges {
    async run(table, mode, action) {
        const db = await openDatabase(false);
        try {
            return await transaction(db, table, mode, action);
        } finally {
            db.close();
        }
    }

    list(account) {
        return this.run('pending', 'readonly', store => store.index('account').getAll(account));
    }

    save(operation) {
        return this.run('pending', 'readwrite', store => store.put(operation));
    }

    remove(uid) {
        return this.run('pending', 'readwrite', store => store.delete(uid));
    }

    // Serialize this device's filename registrations across tabs, also on LAN
    // HTTP where navigator.locks may be unavailable. A busy or unavailable local
    // store gives this page a separate writer instead of risking a shared update.
    async withWriter(account, append) {
        const key = 'writer:' + account;
        let lease;
        let db;
        try {
            db = await openDatabase(false);
            lease = await new Promise((resolve, reject) => {
                const tx = db.transaction('info', 'readwrite');
                const info = tx.objectStore('info');
                const req = info.get(key);
                let owned = null;
                req.onsuccess = () => {
                    if (req.result?.until > Date.now()) return;
                    // A suspended tab or late HTTP upload can outlive its lease.
                    // Only an explicitly released writer is safe to reuse.
                    const owner = req.result?.token ? nonce() : req.result?.owner || nonce();
                    owned = { owner, until: Date.now() + 300000, token: nonce() };
                    info.put(owned, key);
                };
                tx.oncomplete = () => resolve(owned);
                tx.onabort = tx.onerror = () => reject(tx.error);
            });
        } catch {
            lease = null;
        } finally {
            db?.close();
        }
        if (!lease) {
            const owner = this.temporaryWriter || nonce();
            this.temporaryWriter = null;
            const result = await append(owner);
            this.temporaryWriter = owner;
            return result;
        }
        // Failed requests can still be in flight. Leave their slot retired.
        const result = await append(lease.owner);
        try {
            await this.run('info', 'readwrite', info => {
                const req = info.get(key);
                req.onsuccess = () => {
                    if (req.result?.token === lease.token) info.put({ owner: lease.owner }, key);
                };
                return req;
            });
        } catch {
            // A lost release simply causes the next append to use another slot.
        }
        return result;
    }

    owner() {
        return this.run('info', 'readonly', store => store.get('legacyOwner'));
    }

    async claim(account) {
        if (!account) throw new Error('无法确认登录账户');
        if (!await this.owner()) {
            // add, never put: two tabs must not both claim the same old shelf.
            try {
                await this.run('info', 'readwrite', store => store.add(account, 'legacyOwner'));
            } catch (error) {
                if (error.name !== 'ConstraintError') throw error;
            }
        }
        if (await this.owner() !== account) throw new Error('请切换至曾确认此旧库的酒馆账户');
    }
}
