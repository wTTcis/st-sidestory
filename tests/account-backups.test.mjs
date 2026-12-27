import test from 'node:test';
import assert from 'node:assert/strict';
import { TavernFiles } from '../storage.js';
import { backupBlob, isManagedBackupName } from '../backup.js';

const root = 'user/files/';
const first = 'ssb-backup-20260101-000001-' + 'a'.repeat(32) + '.json';
const second = 'ssb-backup-20260102-235959-' + 'b'.repeat(32) + '.json';
const account = 'reader';
const sample = (source = 'server', withStory = true) => backupBlob({
    app: 'SideStoryBox', version: '4.6.2', source,
    sections: withStory ? ['stories', 'prompts'] : ['prompts'],
    prompts: [{ title: '示例', content: '写一段短文' }],
}, { length: Number(withStory), get: () => ({ id: 'sample', content: '  逐字校验\r\n🌿\n', scrollProgress: 0.37 }) });

function mockServer() {
    const disk = new Map();
    const calls = [];
    const server = { account, disk, calls };
    server.files = new TavernFiles(() => ({ getRequestHeaders: () => ({}) }), async (path, options) => {
        const body = options.body && JSON.parse(options.body);
        const op = path.startsWith('/' + root) ? 'read' : path.split('/').at(-1);
        calls.push({ op, body });
        assert.equal(options.credentials, 'same-origin');
        assert.equal(options.mode, 'same-origin');
        assert.equal(options.redirect, 'error');
        assert.equal(options.method, ['read', 'me'].includes(op) ? 'GET' : 'POST');
        const override = server.intercept?.(op, body);
        if (override) return override;
        switch (op) {
            case 'me': return Response.json({ handle: server.account });
            case 'list':
                assert.equal(body.prefix, 'ssb-backup-');
                return Response.json([...disk.keys()].filter(name => name.startsWith(body.prefix)));
            case 'verify':
                assert.ok(body.urls.every(url => url.startsWith(root) && isManagedBackupName(url.slice(root.length))));
                return Response.json(Object.fromEntries(body.urls.map(url => [url, disk.has(url.slice(root.length))])));
            case 'upload':
                assert.ok(isManagedBackupName(body.name));
                disk.set(body.name, Buffer.from(body.data, 'base64').toString('utf8'));
                return Response.json({ path: root + body.name });
            case 'read': {
                const name = path.slice(root.length + 1);
                assert.ok(isManagedBackupName(name));
                return disk.has(name) ? new Response(disk.get(name)) : new Response(null, { status: 404 });
            }
            case 'delete':
                assert.ok(body.path.startsWith(root) && isManagedBackupName(body.path.slice(root.length)));
                disk.delete(body.path.slice(root.length));
                return new Response(null, { status: 204 });
            default: assert.fail('意外的接口');
        }
    });
    return server;
}

test('全量和仅配置备份按原文存取，删除只影响指定备份', async () => {
    const { files, disk } = mockServer();
    const story = await sample();
    const options = await sample('server', false);
    const a = await files.saveBackup(account, story);
    const b = await files.saveBackup(account, options);
    assert.notEqual(a, b);
    assert.match(a, /^ssb-backup-\d{8}-\d{6}-[0-9a-f]{32}\.json$/);
    assert.equal(disk.get(a), await story.text());
    assert.equal(await files.loadBackup(account, a), await story.text());
    assert.equal(await files.loadBackup(account, b), await options.text());
    const names = [a, b].sort().reverse();
    assert.deepEqual(await files.listBackups(account), { names, limited: false });
    await files.deleteBackup(account, a);
    assert.deepEqual([...disk.keys()], [b]);
    await assert.rejects(files.loadBackup(account, a), /404/);
});

test('清单按时间降序合并登记项并排除非备份，缺少列表接口只校验登记项', async () => {
    const s = mockServer();
    const { disk, files } = s;
    disk.set(first, '1');
    disk.set(second, '2');
    const stale = second.replace('235959', '111111');
    const known = [first, stale, first, '../' + first, 'ssb4-index-x.json', null];
    const readRegistry = files.readRegistry;
    s.intercept = op => op === 'list' && Response.json([second, second, stale, 'a.json', '../' + first, null]);
    assert.deepEqual(await files.listBackups(account, known), { names: [second, first], limited: false });
    for (const status of [404, 405]) {
        s.intercept = op => op === 'list' && new Response(null, { status });
        assert.deepEqual(await files.listBackups(account, known), { names: [first], limited: true });
        assert.deepEqual(await files.listBackups(account), { names: [], limited: true });
    }
    assert.equal(files.readRegistry, readRegistry);
    assert.ok(!files.registry && !files.native && !files.compat);
    s.intercept = op => op === 'list' && new Response(null, { status: 403 });
    await assert.rejects(files.listBackups(account, known), /403/);
    s.intercept = op => op === 'list' && Response.json({});
    await assert.rejects(files.listBackups(account), /格式/);
});

test('账户备份拒绝路径、活动书架文件、旧库、互通包和损坏文件，且不会误删', async () => {
    const { files, calls, disk } = mockServer();
    for (const name of [root + first, '../' + first, first + '.bak', first + '\n', 'ssb4-initialized.json',
        'ssbread-initialized.json', 'ssb-backup-123.json', [first], null]) {
        await assert.rejects(files.loadBackup(account, name), /文件名/);
        await assert.rejects(files.deleteBackup(account, name), /文件名/);
    }
    assert.equal(calls.length, 0);
    const valid = await (await sample()).text();
    for (const text of ['{}', '{"app":"FanwaiLu","entries":[]}', '{"stories":[]}',
        await (await sample('legacy')).text(), valid.replace('逐字校验', '改动'), valid.slice(0, -2)]) {
        disk.set(first, text);
        await assert.rejects(files.saveBackup(account, new Blob([text])));
        await assert.rejects(files.loadBackup(account, first));
        await assert.rejects(files.deleteBackup(account, first));
        assert.equal(disk.get(first), text);
    }
    assert.ok(!calls.some(c => ['delete', 'upload'].includes(c.op)));
});

test('写入及删除必须核对结果，不接受错误路径、回读差异或未生效的删除', async () => {
    const s = mockServer();
    const blob = await sample();
    const text = await blob.text();
    s.intercept = op => op === 'upload' && Response.json({ path: root + 'other.json' });
    await assert.rejects(s.files.saveBackup(account, blob), /路径/);
    s.intercept = op => op === 'read' && new Response(text + '\n');
    await assert.rejects(s.files.saveBackup(account, blob), /回读/);
    s.disk.set(first, text);
    s.intercept = op => op === 'delete' && Response.json({ ok: true });
    await assert.rejects(s.files.deleteBackup(account, first), /未完成/);
    s.intercept = op => op === 'verify' && Response.json({});
    await assert.rejects(s.files.listBackups(account, [first]), /校验/);
});

test('身份不符或请求间切换账户时停止后续操作，不向新账户继续写入或删除', async () => {
    const blob = await sample();
    for (const [action, change] of [['saveBackup', 'verify'], ['saveBackup', 'upload'], ['deleteBackup', 'read'],
        ['deleteBackup', 'delete'], ['loadBackup', 'read'], ['listBackups', 'list']]) {
        const s = mockServer();
        s.disk.set(first, await blob.text());
        s.intercept = op => { if (op === change) s.account = 'other'; };
        await assert.rejects(s.files[action](account, action === 'saveBackup' ? blob : action === 'listBackups' ? [] : first), /账户/);
        const i = s.calls.findIndex(c => c.op === change);
        assert.ok(i >= 0 && s.calls.slice(i + 1).every(c => c.op === 'me'));
    }
    const s = mockServer();
    s.files.account = 'other';
    await assert.rejects(s.files.saveBackup(account, blob), /账户/);
    await assert.rejects(s.files.deleteBackup(account, first), /账户/);
    assert.equal(s.calls.length, 0);
});
