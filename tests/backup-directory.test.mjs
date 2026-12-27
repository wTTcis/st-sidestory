import test from 'node:test';
import assert from 'node:assert/strict';
import { BackupDirectory } from '../local-store.js';
import { backupBlob, isManagedBackupName } from '../backup.js';

const backup = (source = 'server') => backupBlob(
    { app: 'SideStoryBox', version: '4.6.2', source },
    { length: 1, get: () => ({ id: 'example', title: '目录验收', content: '测试正文' }) },
);

function replaceGlobal(t, key, value) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
        if (previous) Object.defineProperty(globalThis, key, previous);
        else delete globalThis[key];
    });
}

// Only simulate the existing info store. Never open a real database or a real directory.
function memoryDatabase() {
    const records = new Map([['legacyOwner', 'old-account']]);
    return {
        records,
        open(name, version) {
            assert.equal(name, 'SideStoryBoxSyncDB');
            assert.equal(version, 1);
            const request = { result: {
                close() {},
                transaction(table, mode) {
                    assert.equal(table, 'info');
                    const tx = { objectStore() {
                        return {
                            get: key => ({ result: records.get(key) }),
                            put(handle, key) {
                                assert.equal(mode, 'readwrite');
                                if (handle.unsupported) throw new DOMException('unsupported', 'DataCloneError');
                                records.set(key, handle);
                                return { result: key };
                            },
                            delete(key) {
                                assert.equal(mode, 'readwrite');
                                records.delete(key);
                                return {};
                            },
                        };
                    } };
                    queueMicrotask(() => tx.oncomplete?.());
                    return tx;
                },
            } };
            queueMicrotask(() => request.onsuccess());
            return request;
        },
    };
}

function memoryDirectory() {
    const entries = new Map();
    return {
        kind: 'directory', files: entries, requests: [],
        async requestPermission({ mode }) {
            this.requests.push(mode);
            return this.grant ?? 'granted';
        },
        async getFileHandle(name, { create = false } = {}) {
            if (!entries.has(name) && !create) throw new DOMException('missing', 'NotFoundError');
            if (!entries.has(name)) entries.set(name, new Blob());
            return {
                kind: 'file',
                getFile: () => entries.get(name),
                async createWritable() {
                    let next;
                    return {
                        write(blob) { next = blob; },
                        close() { entries.set(name, next); },
                        abort() {},
                    };
                },
            };
        },
        async *entries() {
            for (const [name, item] of entries) yield [name, { kind: item.kind || 'file' }];
        },
        async removeEntry(name, options) {
            assert.equal(options.recursive, false);
            entries.delete(name);
        },
    };
}

test('目录选择不跨账户，取消或记忆失败保留原位置，忘记位置不动文件', async t => {
    const indexed = memoryDatabase();
    replaceGlobal(t, 'indexedDB', indexed);
    const first = memoryDirectory(), next = memoryDirectory();
    first.files.set('notes.txt', new Blob(['示例']));
    let picked = first, calls = 0;
    replaceGlobal(t, 'showDirectoryPicker', async options => {
        calls++;
        assert.equal(options.mode, 'readwrite');
        assert.equal(options.id, 'ssb-backups');
        if (!picked) throw new DOMException('cancel', 'AbortError');
        return picked;
    });
    const manager = new BackupDirectory();
    await assert.rejects(manager.choose(''), /账户/);
    assert.equal(calls, 0);
    const selected = manager.choose('user-a');
    assert.equal(calls, 1);
    assert.equal(await selected, first);
    const another = new BackupDirectory();
    assert.equal(await another.restore('user-a'), first);
    assert.deepEqual(first.requests, []);
    assert.equal(await another.restore('user-b'), null);
    picked = null;
    await assert.rejects(another.choose('user-a'), { name: 'AbortError' });
    assert.equal(await manager.restore('user-a'), first);
    picked = { ...next, unsupported: true };
    await assert.rejects(manager.choose('user-a'), /无法记住/);
    assert.equal(await manager.restore('user-a'), first);
    picked = next;
    await manager.choose('user-b');
    await another.forget('user-a');
    assert.equal(await manager.restore('user-a'), null);
    assert.equal(await manager.restore('user-b'), next);
    assert.equal(await first.files.get('notes.txt').text(), '示例');
    assert.equal(indexed.records.get('legacyOwner'), 'old-account');
});

test('浏览器不支持选目录或权限失效时明确提示，重新授权可继续', async t => {
    const manager = new BackupDirectory(), dir = memoryDirectory();
    replaceGlobal(t, 'showDirectoryPicker', undefined);
    await assert.rejects(manager.choose('user-a'), /不支持选择目录/);
    dir.grant = 'denied';
    const request = manager.authorize(dir, false);
    assert.deepEqual(dir.requests, ['read']);
    await assert.rejects(request, /读取权限/);
    await assert.rejects(manager.authorize(dir), /读写权限/);
    dir.grant = 'granted';
    await manager.authorize(dir);
    assert.deepEqual(dir.requests, ['read', 'readwrite', 'readwrite']);
    dir.requestPermission = () => { throw new DOMException('denied', 'NotAllowedError'); };
    await assert.rejects(manager.authorize(dir), /重新选择/);
});

test('备份新建并回读，列表只含本层匹配文件并按名称倒序，删除前再次验证', async () => {
    const manager = new BackupDirectory(), dir = memoryDirectory();
    const blob = await backup(), raw = await blob.text();
    const first = await manager.write(dir, blob);
    const next = await manager.write(dir, blob);
    assert.ok(isManagedBackupName(first) && isManagedBackupName(next));
    assert.notEqual(first, next);
    assert.equal(await manager.load(dir, first), raw);
    dir.files.set('ssb-backup-20000101-010101-' + 'a'.repeat(32) + '.json', { kind: 'directory' });
    for (const name of ['ssb4-index.json', 'notes.json', '../' + first, first + '.bak', first.toUpperCase()]) {
        dir.files.set(name, blob);
        await assert.rejects(manager.load(dir, name), /文件名/);
        await assert.rejects(manager.remove(dir, name), /文件名/);
        assert.equal(dir.files.get(name), blob);
    }
    assert.deepEqual(await manager.list(dir), [first, next].sort().reverse());
    for (const text of ['{}', raw.replace('测试正文', '内容被改'), '{"stories":[]}', await (await backup('legacy')).text()]) {
        dir.files.set(first, new Blob([text]));
        await assert.rejects(manager.load(dir, first));
        await assert.rejects(manager.remove(dir, first));
        assert.equal(await dir.files.get(first).text(), text);
    }
    await manager.remove(dir, next);
    assert.equal(dir.files.has(next), false);
    assert.ok(dir.files.has(first));
});

test('文件名冲突、查询被拒与回读不符时不能覆盖或误报成功', async () => {
    const manager = new BackupDirectory(), dir = memoryDirectory();
    const blob = await backup();
    const modes = [];
    dir.getFileHandle = async (name, options) => {
        modes.push(options?.create);
        return {};
    };
    await assert.rejects(manager.write(dir, blob), /冲突/);
    assert.ok(modes.length > 0 && modes.every(create => !create));
    dir.getFileHandle = async () => { throw new DOMException('no access', 'NotAllowedError'); };
    await assert.rejects(manager.write(dir, blob), { name: 'NotAllowedError' });
    dir.getFileHandle = async (name, options) => {
        if (!options?.create) throw new DOMException('missing', 'NotFoundError');
        return { getFile: () => new Blob(), createWritable: async () => ({ write() {}, close() {} }) };
    };
    await assert.rejects(manager.write(dir, blob), /大小/);
});
