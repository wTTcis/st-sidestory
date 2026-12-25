import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { StoryStore, TavernFiles } from '../storage.js';
import { computeContentHash, fingerprint, mobileRecord, normalizeStoryRecord } from '../stories.js';

const headers = { 'X-CSRF-Token': 'synthetic', 'Content-Type': 'application/json' };
const record = (id, content = '正文 ' + id, extra = {}) =>
    normalizeStoryRecord({ id, content, title: '同名', timestamp: 1700000000000, ...extra });
const source = rows => ({ length: rows.length, get: i => structuredClone(rows[i]) });
const body = name => name.includes('-body-');
const index = name => name.startsWith('ssb4-index-');

function journal() {
    const pending = new Map();
    return {
        list: account => structuredClone([...pending.values()].filter(op => op.account === account)),
        save: op => pending.set(op.uid, structuredClone(op)),
        remove: uid => pending.delete(uid),
    };
}

// Exercise the actual UTF-8 / base64 codec and path validation. No global fetch fallback.
function server(hasList) {
    const accounts = new Map();
    const api = {
        handle: 'a', calls: [], hasList,
        get disk() {
            if (!accounts.has(this.handle)) accounts.set(this.handle, new Map());
            return accounts.get(this.handle);
        },
        client: local => new StoryStore(new TavernFiles(() => ({ getRequestHeaders: () => headers }), request), local ?? journal()),
    };
    async function request(path, options) {
        const { disk } = api;
        const payload = options.body && JSON.parse(options.body);
        const name = payload?.name ?? (path.startsWith('/user/files/') ? path.slice('/user/files/'.length) : '');
        const call = { path, name, prefix: payload?.prefix, urls: payload?.urls };
        api.calls.push(call);
        assert.equal(options.method, path.startsWith('/api/files/') ? 'POST' : 'GET');
        assert.deepEqual(options.headers, headers);
        assert.equal(options.credentials, 'same-origin');
        assert.equal(options.cache, 'no-store');
        if (options.method === 'GET') assert.equal(options.body, undefined);
        const override = await api.intercept?.(call);
        if (override) return override;
        switch (path) {
            case '/api/users/me': return Response.json({ handle: api.handle });
            case '/api/files/verify':
                assert.ok(payload.urls.length && payload.urls.length <= 512);
                assert.ok(payload.urls.every(url => /^user\/files\/ssb4-[a-z0-9_-]+\.json$/.test(url)));
                return Response.json(Object.fromEntries(payload.urls.map(url => [url, disk.has(url.slice('user/files/'.length))])));
            case '/api/files/list':
                if (!api.hasList) return new Response('Not Found', { status: 404 });
                assert.deepEqual(Object.keys(payload), ['prefix']);
                assert.match(payload.prefix, /^ssb4-(?:[a-f0-9]{16}_\d+-)?$/);
                return Response.json([...disk.keys()].filter(n => n.startsWith(payload.prefix)).reverse());
            case '/api/files/upload': {
                assert.deepEqual(Object.keys(payload).sort(), ['data', 'name']);
                assert.match(name, /^ssb4-[a-z0-9_-]+\.json$/);
                const text = Buffer.from(payload.data, 'base64').toString('utf8');
                assert.equal(JSON.parse(text).name, name);
                disk.set(name, text);
                return Response.json({ path: 'user/files/' + name });
            }
            case '/api/files/delete':
                assert.match(payload.path, /^user\/files\/ssb4-[a-f0-9_]+-progress-/);
                assert.ok(disk.delete(payload.path.slice('user/files/'.length)));
                return new Response(null, { status: 204 });
            default:
                assert.ok(name && disk.has(name), path);
                return new Response(disk.get(name));
        }
    }
    return api;
}

for (const hasList of [false, true]) describe(hasList ? 'ST 1.20.1 文件列表' : 'ST 1.16–1.19 文件校验', () => {
const mockServer = () => server(hasList);

test('初始空目录无写入，拒绝异常文件名及登录页', async () => {
    const api = mockServer(), s = api.client();
    assert.deepEqual(await s.refresh(), []);
    assert.deepEqual(api.calls.map(c => c.path), ['/api/users/me', '/api/files/list', ...(hasList ? [] : ['/api/files/verify'])]);
    api.intercept = () => new Response('<html>login</html>');
    await assert.rejects(s.refresh(), /登录/);
    api.intercept = ({ prefix, urls }) => prefix ? Response.json(['ssb4-../../outside.json']) : urls ? Response.json({}) : undefined;
    await assert.rejects(s.refresh(), /清单|未完整/);
    assert.equal(api.disk.size, 0);
});

test('长篇批量迁移后冷启动只取目录，打开一篇只取对应正文', async () => {
    const api = mockServer();
    const rows = Array.from({ length: 51 }, (_, i) => record(String(i), '雪🌨️\r\n'.repeat(5000) + i,
        { promptText: 'private prompt', rawContent: 'private raw', custom: 'private custom' }));
    assert.equal((await api.client().merge(source(rows))).verified, rows.length);
    api.calls.length = 0;
    const reader = api.client();
    const catalog = await reader.refresh(true);
    assert.equal(catalog.length, rows.length);
    assert.ok(api.calls.some(c => index(c.name)));
    assert.ok(api.calls.every(c => !c.name || index(c.name) || /^ssb4-(node|map)-/.test(c.name)));
    assert.doesNotMatch(JSON.stringify(catalog), /private|"(?:rawContent|content|promptText)"/);
    assert.deepEqual(await reader.detail('17'), rows[17]);
    assert.equal(api.calls.filter(c => body(c.name)).length, 1);
});

test('旧指纹异常、同名、同 ID 异文与换行差异均保留，重复合并不再写入', async () => {
    const api = mockServer(), s = api.client();
    const text = '  雪🌨️\r\n第二行\n\t';
    const mobile = mobileRecord({ id: 'x', rawContent: text, createdAt: 1700000000000,
        hash: 'bad', prompt: ' 提示 ', bookmarks: [{ offset: 4 }] }, { name: '角色' });
    const rows = [mobile, record('x', text.trim().replace('\r\n', '\n')), record('y', '新文', { hash: 'bad' }),
        record('z', text, { character: '另一个角色' }), structuredClone(mobile)];
    const merged = await s.merge(source(rows));
    assert.equal(merged.conflicts, 1);
    assert.equal(merged.added, 4);
    assert.equal(merged.verified, 5);
    const saved = await s.detail('x');
    assert.deepEqual(saved, mobile);
    assert.equal(saved.originalHash, 'bad');
    assert.equal(saved.hash, computeContentHash(rows[1].content));
    const conflict = s.catalog().find(m => !['x', 'y', 'z'].includes(m.id));
    assert.equal((await s.detail(conflict.id)).content, rows[1].content);
    api.calls.length = 0;
    assert.equal((await s.merge(source(rows))).added, 0);
    assert.ok(!api.calls.some(c => c.path === '/api/files/upload'));
});

test('正文相同但关联指令、未知元数据或标题不同的来源都可复原，缺少时间与 ID 时续迁仍稳定', async () => {
    const s = mockServer().client();
    const rows = [
        { title: '甲', content: '同一行' },
        { title: '乙', content: '同一行' },
        { id: 'x', content: '同一行', promptText: '一', note: [1] },
        { id: 'x', content: '同一行', promptText: '二', note: [1] },
        { id: 'x', content: '同一行', promptText: '二', note: [2] },
    ];
    const result = await s.merge(source(rows));
    assert.equal(result.added, rows.length);
    assert.equal(result.verified, rows.length);
    assert.equal((await s.merge(source(rows))).added, 0);
    assert.equal(s.count, rows.length);
    const found = await Promise.all(s.catalog().map(meta => s.detail(meta.id)));
    for (const raw of rows) assert.ok(found.some(row => Object.entries(raw).every(([key, value]) =>
        JSON.stringify(key === 'id' ? row.ssbOriginalId || row.id : row[key]) === JSON.stringify(value))));
    await s.save('x', 'progress', .72);
    await s.save('x', 'favorite', true);
    const backup = await s.snapshot();
    const saved = await Promise.all(Array.from({ length: backup.length }, (_, i) => backup.get(i)));
    await backup.verify();
    assert.equal((await s.merge(source(saved))).added, 0);
    let reads = 0;
    await assert.rejects(s.merge({ length: 1, get: () => record('m', '无改动', { promptText: String(++reads) }) }), /元数据校验/);
});

test('重迁不回滚编辑、不复活删除，显式恢复才恢复', async () => {
    const s = mockServer().client(), old = source([record('1'), record('2')]);
    await s.merge(old);
    await s.save('1', 'body', record('1', '新版'));
    await s.save('2', 'deleted', true);
    const result = await s.merge(old);
    assert.equal(result.skippedDeleted, 1);
    assert.equal(result.added, 0);
    assert.equal((await s.detail('1')).content, '新版');
    assert.equal(s.metadata('2'), null);
    assert.equal((await s.merge(old, undefined, { restoreDeleted: true })).restored, 1);
    assert.deepEqual(await s.detail('2'), old.get(1));
});

test('写后回读即使校验值匹配也要比较实际内容，失败不发布目录', async () => {
    const api = mockServer();
    api.intercept = ({ path, name }) => {
        if (!path.startsWith('/user/') || !body(name)) return;
        const file = JSON.parse(api.disk.get(name));
        file.data.story.content += '!';
        file.check = fingerprint(file.data);
        return Response.json(file);
    };
    await assert.rejects(api.client().merge(source([record('x')])), /回读/);
    assert.ok(![...api.disk.keys()].some(index));
});

test('部分正文上传失败后新设备可续迁，既有正文不重写、不重复', async () => {
    const api = mockServer();
    const rows = Array.from({ length: 32 }, (_, i) => record(String(i)));
    let uploads = 0;
    api.intercept = ({ path, name }) => {
        if (path.endsWith('/upload') && body(name) && ++uploads === 27) return new Response('', { status: 503 });
    };
    await assert.rejects(api.client().merge(source(rows)), /503/);
    const written = [...api.disk.keys()].filter(body);
    assert.ok(written.length > 24 && written.length < rows.length);
    api.intercept = undefined;
    api.calls.length = 0;
    const resumed = api.client();
    assert.equal((await resumed.merge(source(rows))).verified, rows.length);
    assert.equal(resumed.count, rows.length);
    assert.equal([...api.disk.keys()].filter(body).length, rows.length);
    assert.ok(!api.calls.some(c => c.path.endsWith('/upload') && written.includes(c.name)));
});

test('损坏的目录页可从正文重建，缺正文时阻止备份', async () => {
    const api = mockServer(), s = api.client();
    await s.merge(source([record('1'), record('2')]));
    api.disk.set([...api.disk.keys()].find(index), '{');
    await assert.rejects(s.snapshot());
    await s.repair();
    assert.deepEqual(s.problems, []);
    assert.deepEqual(await s.detail('2'), record('2'));
    api.disk.delete([...api.disk.keys()].find(body));
    await assert.rejects(s.snapshot());
});

test('断网保留目录和队列，切换账户清空页面，原账户重开可重试', async () => {
    const api = mockServer(), local = journal(), s = api.client(local);
    await s.merge(source([record('1')]));
    api.intercept = ({ path }) => { if (path !== '/api/users/me') throw new TypeError('offline'); };
    await assert.rejects(s.refresh(true), /网络/);
    assert.equal(s.count, 1);
    await assert.rejects(s.save('1', 'body', record('1', '离线改稿')), /待存/);
    assert.equal(local.list('a').length, 1);
    api.intercept = undefined;
    api.handle = 'b';
    await assert.rejects(s.refresh(), /账户/);
    assert.equal(s.count, 0);
    assert.equal(s.pending.size, 0);
    await api.client(local).retry();
    assert.equal(api.disk.size, 0);
    api.handle = 'a';
    const reloaded = api.client(local);
    await assert.rejects(reloaded.snapshot(), /待存/);
    await reloaded.retry();
    assert.equal(local.list('a').length, 0);
    assert.equal((await reloaded.detail('1')).content, '离线改稿');
});

test('两端独立状态合并，只清理旧进度，快照期间变化必须报错', async () => {
    const api = mockServer(), a = api.client(), b = api.client();
    await a.merge(source([record('1')]));
    await b.refresh();
    await Promise.all([a.save('1', 'favorite', true), b.save('1', 'progress', 0.3)]);
    await b.save('1', 'progress', 0.8);
    assert.equal([...api.disk.keys()].filter(n => n.includes('-progress-')).length, 1);
    const snapshot = await a.snapshot();
    assert.equal(snapshot.length, 1);
    const item = await snapshot.get(0);
    assert.equal(item.favorite, true);
    assert.equal(item.scrollProgress, 0.8);
    await snapshot.verify();
    await b.save('1', 'tags', ['新标签']);
    await assert.rejects(snapshot.verify(), /变化/);
});

test('过期正文编辑保留待存，可另存副本', async () => {
    const api = mockServer(), a = api.client(), b = api.client();
    await a.merge(source([record('1')]));
    await b.refresh();
    const base = b.revision('1');
    await a.save('1', 'body', record('1', '甲'));
    await b.refresh();
    await assert.rejects(b.save('1', 'body', record('1', '乙'), base), /另一端/);
    await b.saveCopy([...b.pending.values()][0]);
    assert.equal(b.pending.size, 0);
    await a.refresh();
    assert.equal((await a.detail('1')).content, '甲');
    assert.equal((await a.detail(a.catalog().find(m => m.id !== '1').id)).content, '乙');
});

test('同时写入同一版的败方重试仍保留草稿', async () => {
    const api = mockServer(), clients = [api.client(), api.client()];
    await clients[0].merge(source([record('1')]));
    await Promise.all(clients.map(s => s.refresh()));
    const results = await Promise.allSettled(clients.map((s, i) => s.save('1', 'body', record('1', '稿' + i))));
    assert.equal(results.filter(r => r.status === 'rejected').length, 1);
    const loser = clients[results.findIndex(r => r.status === 'rejected')];
    assert.equal(loser.pending.size, 1);
    await assert.rejects(loser.retry(), /另一端/);
    assert.equal(loser.pending.size, 1);
});

test('晚到的同修订正文不能悄悄隐藏已确认的稿件，冷启动能查看、备份和独立编辑两版', async () => {
    const api = mockServer(), a = api.client(), b = api.client();
    await a.merge(source([record('x')]));
    await b.refresh();
    let count = 0;
    const both = Promise.withResolvers(), resume = Promise.withResolvers();
    // Both preflights finish BEFORE the first POST is allowed through.
    api.intercept = async ({ path, name }) => {
        if (path !== '/api/files/upload' || !body(name)) return;
        if (++count === 1) await both.promise;
        else if (count === 2) { both.resolve(); await resume.promise; }
    };
    const edits = [a.save('x', 'body', record('x', '来稿甲')), b.save('x', 'body', record('x', '来稿乙'))];
    await Promise.race(edits);
    resume.resolve();
    await Promise.allSettled(edits);
    api.intercept = null;
    const cold = api.client(), items = await cold.refresh();
    assert.equal(items.length, 2);
    const branch = items.find(m => m.concurrent);
    assert.ok(branch);
    const snapshot = await cold.snapshot();
    assert.equal(snapshot.length, 2);
    const drafts = await Promise.all([snapshot.get(0), snapshot.get(1)]);
    assert.deepEqual(drafts.map(s => s.content).sort(), ['来稿甲', '来稿乙'].sort());
    await snapshot.verify();
    assert.equal((await cold.merge(source(drafts))).added, 0);
    const main = await cold.detail('x');
    await cold.save(branch.id, 'favorite', true);
    await cold.save(branch.id, 'body', record(branch.id, '校订副本'));
    await a.refresh();
    assert.deepEqual(await a.detail('x'), main);
    assert.equal((await a.detail(branch.id)).content, '校订副本');
    assert.equal(a.metadata(branch.id).favorite, true);
});

test('两端并发迁移同 ID 异文，成功报告的正文都应能从目录打开', async () => {
    const api = mockServer(), clients = [api.client(), api.client()];
    const sources = ['甲原文', '乙原文'].map(text => source([record('1', text)]));
    const results = await Promise.allSettled(clients.map((s, i) => s.merge(sources[i])));
    const reader = api.client();
    const contents = async () => Promise.all((await reader.refresh(true)).map(async m => (await reader.detail(m.id)).content));
    const visible = await contents();
    for (const [i, result] of results.entries()) {
        if (result.status === 'fulfilled') assert.ok(visible.includes(sources[i].get(0).content), '成功迁移的正文被隐藏');
        else await clients[i].merge(sources[i]);
    }
    assert.deepEqual((await contents()).sort(), ['甲原文', '乙原文'].sort());
});

test('正文回读时掉线，重新加载后重试应复用已写正文并发布目录', async () => {
    const api = mockServer(), local = journal(), s = api.client(local);
    await s.refresh();
    api.intercept = ({ name, path }) => {
        if (body(name) && path.startsWith('/user/')) throw new TypeError('offline');
    };
    await assert.rejects(s.save('1', 'body', record('1')), /网络/);
    const original = [...api.disk.keys()].find(body);
    assert.ok(original);
    assert.equal(local.list('a').length, 1);
    api.intercept = undefined;
    api.calls.length = 0;
    const reader = api.client(local);
    await reader.retry();
    assert.equal(reader.pending.size, 0);
    assert.deepEqual(await reader.detail('1'), record('1'));
    assert.ok(!api.calls.some(c => c.path.endsWith('/upload') && body(c.name)));
    assert.deepEqual([...api.disk.keys()].filter(body), [original]);
});

test('提交后独立回读核对原件，拒绝源内容变化，已有正文保持完整', async () => {
    const api = mockServer(), s = api.client();
    let reads = 0;
    const changing = { length: 1, get: () => record('1', ++reads === 1 ? '初稿' : '更改') };
    await assert.rejects(s.merge(changing), /校验/);
    assert.equal((await s.detail('1')).content, '初稿');
    const original = source([record('1', '初稿')]);
    original.verify = () => { throw new Error('来源已变化'); };
    await assert.rejects(s.merge(original), /来源已变化/);
});

test('旧藏或完整备份可恢复丢失和损坏的正文，保留收藏与未知元数据', async () => {
    const api = mockServer(), writer = api.client();
    const original = record('recover', '原稿\r\n🌳', { extra: { name: '自定义' } });
    await writer.merge(source([original]));
    await writer.save('recover', 'favorite', true);
    for (const damage of ['missing', 'corrupt']) {
        const name = writer.revision('recover').body;
        if (damage === 'missing') api.disk.delete(name);
        else api.disk.set(name, '{"broken":');
        await assert.rejects(writer.repair(), /缺失/);
        await assert.rejects(writer.snapshot(), /不完整/);
        const restored = await writer.merge(source([original]));
        assert.equal(restored.recovered, 1);
        assert.equal(restored.after, 1);
        assert.notEqual(writer.revision('recover').body, name);
        if (damage === 'corrupt') assert.equal(api.disk.get(name), '{"broken":');
        const other = api.client();
        await other.refresh();
        assert.deepEqual(await other.detail('recover'), { ...original, favorite: true });
    }
});

test('孤立收藏记录允许用同 ID 备份重新挂接，损坏状态只隔离对应条目', async () => {
    const api = mockServer(), writer = api.client(), rows = [record('x'), record('y')];
    await writer.merge(source(rows));
    await writer.save('x', 'favorite', true);
    for (const name of [...api.disk.keys()]) if (body(name) || index(name)) api.disk.delete(name);
    const s = api.client();
    await s.refresh();
    assert.equal(s.problems[0].type, 'detached');
    assert.equal((await s.merge(source(rows))).added, 2);
    assert.equal((await s.detail('x')).favorite, true);
    const name = [...api.disk.keys()].find(f => f.includes('-favorite-'));
    api.disk.set(name, '{');
    await s.refresh(true);
    assert.equal(s.problems[0].type, 'field');
    assert.deepEqual(await s.detail('y'), rows[1]);
    await assert.rejects(s.snapshot(), /不完整/);
    const restored = await s.merge(source([{ ...rows[0], favorite: true }]));
    assert.equal(restored.added, 0);
    assert.equal((await s.detail('x')).favorite, true);
    assert.deepEqual(s.problems, []);
    assert.equal(api.disk.get(name), '{');
    await s.save('x', 'deleted', true);
    api.disk.set([...api.disk.keys()].find(f => f.includes('-deleted-')), '{');
    await s.refresh(true);
    assert.equal(s.metadata('x'), null);
    await assert.rejects(s.merge(source(rows)), /删除标记/);
    await s.merge(source(rows), undefined, { restoreDeleted: true });
    assert.equal(s.count, 2);
    assert.equal(s.metadata('x').favorite, true);
});

test('丢失正文后，原文相同但指令不同的旧稿不能替代最新版，完整备份携带更新的收藏进度能修复', async () => {
    const api = mockServer(), writer = api.client();
    const original = record('x', '内容不变', { promptText: '新指令', opaque: { source: 2 } });
    await writer.merge(source([original]));
    await writer.save('x', 'progress', .8);
    await writer.save('x', 'favorite', true);
    const backup = await (await writer.snapshot()).get(0);
    const file = writer.revision('x').body;
    api.disk.delete(file);
    const cold = api.client();
    await assert.rejects(cold.merge(source([{ ...original, promptText: '旧指令' }])), /未通过/);
    assert.equal(cold.revision('x').body, file);
    assert.ok(!api.disk.has(file));
    const result = await cold.merge(source([backup]));
    assert.equal(result.recovered, 1);
    assert.deepEqual(await cold.detail('x'), backup);
    const other = cold.catalog().find(m => m.id !== 'x');
    assert.equal((await cold.detail(other.id)).promptText, '旧指令');
});

test('同文同元数据的另一编号不命中其他篇目的删除状态，残留删除标记一次即可恢复', async () => {
    for (const restoreDeleted of [false, true]) {
        const api = mockServer(), s = api.client();
        const original = record('A', '相同正文');
        await s.merge(source([original]));
        await s.save('A', 'deleted', true);
        await s.merge(source([{ ...original, id: 'B' }]), undefined, { restoreDeleted });
        assert.deepEqual(s.catalog().map(m => m.id), ['B']);
        for (const name of [...api.disk.keys()]) if (body(name) || index(name)) api.disk.delete(name);
        const fresh = api.client();
        const result = await fresh.merge(source([original]), undefined, { restoreDeleted });
        assert.equal(result.after, Number(restoreDeleted));
        assert.equal(result.restored, Number(restoreDeleted));
        assert.equal(result.skippedDeleted, Number(!restoreDeleted));
    }
});

test('未完成批次内一份孤立正文被截断，仍可重建其他条目并从源文件补齐', async () => {
    const api = mockServer(), writer = api.client();
    const rows = [record('A'), record('B')];
    await writer.merge(source(rows));
    const bad = writer.revision('A').body;
    api.disk.set(bad, '{');
    api.disk.delete([...api.disk.keys()].find(index));
    const s = api.client();
    await assert.rejects(s.repair(), /缺失/);
    assert.deepEqual(await s.detail('B'), rows[1]);
    assert.equal(s.problems[0].type, 'orphan');
    assert.equal(api.disk.get(bad), '{');
    const result = await s.merge(source(rows));
    assert.equal(result.verified, 2);
    assert.equal(result.after, 2);
    assert.ok(s.revision('A').body > bad);
    assert.deepEqual(await s.detail('A'), rows[0]);
    assert.equal(api.disk.get(bad), '{');
    assert.equal((await api.client().merge(source(rows))).added, 0);
});

test('启动时离线的临时抓取须明确指定当前账户后才能重试', async () => {
    const api = mockServer(), s = api.client();
    api.intercept = () => { throw new TypeError('offline'); };
    await assert.rejects(s.save('fresh', 'body', record('fresh')), /仅在本页/);
    assert.equal(s.pending.size, 1);
    api.intercept = undefined;
    await assert.rejects(s.retry(), /所属账户/);
    await assert.rejects(s.retry({ adoptAccount: 'someone-else' }), /所属账户/);
    assert.equal(api.disk.size, 0);
    await s.retry({ adoptAccount: 'a' });
    assert.deepEqual(await s.detail('fresh'), record('fresh'));
    assert.equal(s.pending.size, 0);
    assert.equal(s.localError, '');
});

test('从文件备份还原的正文可在当前页面复核，不必清空本地缓存', async () => {
    const api = mockServer(), s = api.client();
    await s.merge(source([record('x')]));
    const name = s.revision('x').body, original = api.disk.get(name);
    for (const fault of ['missing', 'corrupt']) {
        if (fault === 'missing') api.disk.delete(name);
        else api.disk.set(name, 'broken');
        await assert.rejects(s.repair(), /缺失/);
        api.disk.set(name, original);
        await s.repair();
        assert.equal(s.problems.length, 0);
        assert.deepEqual(await s.detail('x'), record('x'));
    }
});

test('拒绝重试已过期的删除，不覆盖另一端的新版本', async () => {
    const api = mockServer(), a = api.client(), b = api.client();
    await a.merge(source([record('novel')]));
    await b.refresh();
    api.intercept = ({ path }) => path.endsWith('/upload') && new Response('', { status: 503 });
    await assert.rejects(a.save('novel', 'deleted', true), /待存/);
    api.intercept = null;
    await b.save('novel', 'body', record('novel', '更新的内容'));
    await assert.rejects(a.retry(), /另一端/);
    assert.equal(a.count, 1);
    assert.equal((await a.detail('novel')).content, '更新的内容');
});

test('断网期间多次进度变化仅重试最后一次', async () => {
    const api = mockServer(), a = api.client(), b = api.client();
    await a.merge(source([record('novel')]));
    api.intercept = () => { throw new TypeError('offline'); };
    for (const n of [.2, .6, .4]) await assert.rejects(a.save('novel', 'progress', n), /已保留/);
    assert.equal(a.pending.size, 1);
    api.intercept = null;
    await a.retry();
    assert.equal((await b.refresh())[0].scrollProgress, .4);
});

});

test('旧 ST 的双份登记页可容忍单份丢失或损坏，并能修复，双份损坏时阻止误报空库', async () => {
    const api = server(false);
    await api.client().merge(source([record('A')]));
    const [a, b] = [...api.disk.keys()].filter(key => key.startsWith('ssb4-map-'));
    assert.ok(a && b);
    for (const damage of ['missing', 'corrupt']) {
        if (damage === 'missing') api.disk.delete(a);
        else api.disk.set(a, 'broken');
        const s = api.client();
        assert.equal((await s.refresh())[0].id, 'A');
        assert.match(s.files.registry.warning, /镜像/);
        await s.repair();
        assert.deepEqual(JSON.parse(api.disk.get(a)).data, JSON.parse(api.disk.get(b)).data);
    }
    api.disk.set(a, 'bad');
    api.disk.set(b, 'bad');
    await assert.rejects(api.client().refresh(), /登记页/);
});

test('旧 ST 两端登记同前缀，逐页跨设备发现，升级后仍能读取', async () => {
    const api = server(false);
    const a = api.client({ ...journal(), withWriter: (_, run) => run('aaaaaaaaaa111111' + '1'.repeat(16)) });
    const b = api.client({ ...journal(), withWriter: (_, run) => run('aaaaaaaaaa222222' + '2'.repeat(16)) });
    await a.merge(source(Array.from({ length: 300 }, (_, i) => record(String(i)))));
    await b.merge(source([record('另一本')]));
    const cold = api.client();
    assert.equal((await cold.refresh()).length, 301);
    assert.ok([...api.disk.keys()].some(name => /ssb4-map-.*-1-a\.json/.test(name)));
    api.hasList = true;
    const upgrade = api.client();
    assert.equal((await upgrade.refresh()).length, 301);
    await upgrade.save('10', 'favorite', true);
    api.hasList = false;
    await cold.refresh();
    assert.equal(cold.metadata('10').favorite, true);
});

test('设备登记首位标记丢失仍可发现，末页双份丢失时拒绝确认数量', async () => {
    const api = server(false), s = api.client();
    await s.merge(source(Array.from({ length: 300 }, (_, i) => record(String(i)))));
    const root = [...api.disk.keys()].find(n => /^ssb4-node-[a-f0-9]\.json$/.test(n));
    assert.ok(api.disk.delete(root));
    const cold = api.client();
    assert.equal((await cold.refresh()).length, 300);
    assert.match(cold.files.registry.warning, /镜像/);
    await cold.repair();
    assert.ok(api.disk.has(root));
    for (const name of [...api.disk.keys()]) if (/^ssb4-map-.*-1-[ab]\.json$/.test(name)) api.disk.delete(name);
    await assert.rejects(api.client().refresh(), /登记页/);
    await assert.rejects(s.snapshot(), /登记页/);
    assert.equal(s.count, 300);
});

test('两台设备同时登记重叠前缀，登记提示被另一端回写也可读取所有藏书', async () => {
    const api = server(false);
    const clients = ['a', 'b'].map(letter => api.client({ ...journal(),
        withWriter: (_, fn) => fn('12345678901234' + letter.repeat(18)) }));
    await Promise.all(clients.map((client, i) => client.merge(source([record(String(i))]))));
    assert.equal((await api.client().refresh()).length, 2);
});

test('旧版 ST 千篇长文模拟，目录请求按页读取，打开一篇只取一份正文', async t => {
    const api = server(false);
    const many = {
        length: 1000,
        get: i => record('novel-' + i, '模拟长篇的测试正文。\n'.repeat(1200) + '尾注' + i, {
            title: '测试集 ' + i, promptText: '测试指令' + i, timestamp: 1700000000000 + i,
        }),
    };
    const result = await api.client().merge(many);
    assert.equal(result.verified, many.length);
    api.calls.length = 0;
    const reader = api.client(), shelf = await reader.refresh();
    const indexGets = api.calls.filter(c => index(c.name)).length;
    const bodyGets = () => api.calls.filter(c => body(c.name)).length;
    const requests = api.calls.length;
    assert.equal(shelf.length, 1000);
    assert.equal(bodyGets(), 0);
    assert.equal(indexGets, Math.ceil(many.length / 24));
    assert.ok(requests < 90);
    assert.equal((await reader.detail('novel-999')).content, many.get(999).content);
    assert.equal(bodyGets(), 1);
    t.diagnostic(`每篇约 ${many.get(0).content.length} 字符。冷启动 ${requests} 个请求（其中目录页 ${indexGets} 个，正文 0 个），阅读后正文请求 1 个`);
});

test('兼容模式已登记的删除标记缺失时阻止复活或备份，明确确认后恢复', async () => {
    const api = server(false), writer = api.client();
    const rows = [record('x')];
    await writer.merge(source(rows));
    await writer.save('x', 'deleted', true);
    api.disk.delete(writer.revision('x').deleted);
    const cold = api.client();
    await cold.refresh();
    assert.equal(cold.count, 0);
    await assert.rejects(cold.snapshot(), /不完整/);
    await assert.rejects(cold.merge(source(rows)), /删除标记/);
    assert.equal((await cold.merge(source(rows), undefined, { restoreDeleted: true })).after, 1);
    assert.deepEqual(await cold.detail('x'), rows[0]);
});

test('兼容模式已登记的状态写入中断，保留原操作并允许原设备重试', async () => {
    for (const kind of ['favorite', 'deleted', 'progress']) {
        const api = server(false), local = journal(), s = api.client(local);
        await s.merge(source([record('x')]));
        api.intercept = ({ path, name }) => path.endsWith('/upload') && name.includes('-' + kind + '-') && new Response('', { status: 503 });
        await assert.rejects(s.save('x', kind, kind === 'progress' ? .62 : true), /待存/);
        api.intercept = undefined;
        const cold = api.client(local);
        await cold.retry();
        assert.equal(cold.problems.length, 0);
        assert.equal(cold.pending.size, 0);
        if (kind === 'deleted') assert.equal(cold.count, 0);
        else if (kind === 'favorite') assert.equal(cold.metadata('x').favorite, true);
        else assert.equal(cold.metadata('x').scrollProgress, .62);
    }
});

test('旧版 ST 已初始化过的设备根标记全部消失时不将服务端误认为空库', async () => {
    const api = server(false);
    await api.client().merge(source([record('sample')]));
    for (const name of [...api.disk.keys()]) if (/^ssb4-node-[a-f0-9](-b)?\.json$/.test(name)) api.disk.delete(name);
    api.calls.length = 0;
    const cold = api.client();
    await assert.rejects(cold.refresh(), /未找到设备登记/);
    await assert.rejects(cold.merge(source([])), /未找到设备登记/);
    assert.equal(cold.ready, false);
    assert.equal(api.calls.filter(c => c.path.endsWith('/upload')).length, 0);
});
