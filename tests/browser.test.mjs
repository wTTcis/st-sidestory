// node --test tests/browser.test.mjs (Windows + Edge, Node 24, no live ST)
import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { startBrowser } from './browser-fixture.mjs';

const ready = `q('#ssb-sync-status').textContent.includes('已连接酒馆') && !q('#ssb-refresh').disabled`;
const count = n => `all('.item33').length === ${n}`;
const slot = id => `.item33[data-book="${id}"]`;
const uploads = requests => requests.filter(r => r.path === '/api/files/upload');
const bodyGet = requests => requests.filter(r => r.method === 'GET' && r.name?.includes('-body-'));
const saved = (files, kind) => [...files].filter(([key]) => key.includes('-' + kind + '-')).map(([, text]) => JSON.parse(text).data);
const openData = async p => {
    await p.eval(`click('#ssb-ext-open-data')`);
    await p.wait(`visible('#ssb-sync-panel') && (${ready})`);
};
async function shelf(p, n) {
    await p.eval(`click('#ssb-ext-open-stories')`);
    await p.wait(`(${ready}) && ${count(n)}`);
}
async function interceptDownloads(p) {
    // The file never leaves the isolated renderer, including mobile download fallbacks.
    await p.eval(`window.downloads=[];window.filesForDownload=new Map();
    const create=URL.createObjectURL;
    URL.createObjectURL=blob=>{const key=create.call(URL,blob);filesForDownload.set(key,blob);return key};
    HTMLAnchorElement.prototype.click=function(){
        if (!this.download || !this.href.startsWith('blob:')) throw Error('Unexpected link');
        filesForDownload.get(this.href).text().then(text => downloads.push(JSON.parse(text)));
    }`);
}

const original = [
    { id: 'ss_a', character: '沙舟', model: '模拟模型', tags: ['type::测试'], title: '同名手记',
        content: '  第一段🌿。\r\n' + '小舟横过湖心。\n\n'.repeat(260) + '最后一页里藏有春燕。 \n',
        timestamp: 1700000123456, createdAt: '2023-11-14 22:15', favorite: true, scrollProgress: .314,
        promptTitle: '远行', promptText: '途中看见青色的水鸟', chatId: 'chat-x',
        bookmarks: [{ id: 'oldmark', label: '起点', paraIdx: 2, progress: 2 }], extraInfo: { unknown: [1, '甲'] } },
    { id: 'ss_b', title: '同名手记', character: '小王', content: '测试另一篇正文。', timestamp: 1700000000000, favorite: false },
    { id: 'ss_c', title: '旧版别名', rawContent: '  原始正文  ', prompt: '原始指令', timestamp: 1600000000000, hash: '旧指纹' },
];

async function seedLegacy(p, stories = original) {
    await p.eval(`new Promise((resolve, reject) => {
        const req = indexedDB.open('SideStoryBoxGlobalDB',1);
        req.onupgradeneeded = () => {
            const store = req.result.createObjectStore('stories',{keyPath:'id'});
            store.createIndex('timestamp','timestamp');
            store.createIndex('character','character');
        };
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
            const tx = req.result.transaction('stories','readwrite');
            for (const story of ${JSON.stringify(stories)}) tx.objectStore('stories').add(story);
            tx.oncomplete = () => { req.result.close(); resolve(true); };
            tx.onabort = () => reject(tx.error);
        };
    })`);
    await p.reload();
    await p.wait(ready);
}
const readLegacy = `new Promise((resolve,reject) => {
    const req = indexedDB.open('SideStoryBoxGlobalDB',1);
    req.onsuccess=()=>{
        const store=req.result.transaction('stories').objectStore('stories'), rows=store.getAll();
        rows.onsuccess=()=>{resolve({rows:rows.result,keys:[...store.indexNames],version:req.result.version});req.result.close()};
        rows.onerror=()=>reject(rows.error);
    };
})`;

test('真实浏览器 + 本机内存酒馆', async t => {
    const server = await startBrowser();
    t.after(() => server.close());
    const pages = [];
    async function open(user = '测试甲', width = 390) {
        const page = await server.open(user, width);
        pages.push(page);
        await page.wait(ready);
        return page;
    }
    const old = await open();
    const disk = server.files('测试甲');

    await t.test('新端不建旧库，原 APK 可独立备份并只读预览，迁移后原始 v1 表完全不变', async () => {
        assert.deepEqual(await old.eval("indexedDB.databases().then(dbs => dbs.filter(d => d.name==='SideStoryBoxGlobalDB'))"), []);
        await seedLegacy(old);
        await interceptDownloads(old);
        await openData(old);
        assert.deepEqual(await old.eval(`[q('#ssb-server-count').textContent,q('#ssb-legacy-count').textContent]`), ['0 篇', '3 篇']);
        await old.eval(`click('#ssb-old-export')`);
        await old.wait(`downloads.length===1 && !q('#ssb-old-preview').disabled`);
        assert.deepEqual(await old.eval('downloads[0].stories'), original);
        await old.eval(`click('#ssb-old-preview')`);
        await old.wait(`${count(3)} && q('#ssb-modal').classList.contains('ssb-old-shelf')`);
        await old.eval(`click('${slot('ss_c')}')`);
        await old.wait(`q('#ssb-story-reader').innerText.includes('原始正文')`);
        assert.equal(disk.size, 0);
        await old.eval(`click('#ssb-btn-back-shelf');click('#ssb-storage-hint');click('#ssb-migrate')`);
        await old.wait(`q('#ssb-sync-message').textContent.includes('迁移完成') && !q('#ssb-migrate').disabled`);
        assert.equal(saved(disk, 'body').length, 3);
        assert.ok(await old.eval(`confirms.some(text => text.includes('3 篇') && text.includes('0 篇'))`));
        const fileCount = disk.size;
        await old.eval(`click('#ssb-migrate')`);
        await old.wait(`q('#ssb-sync-message').textContent.includes('新增 0') && !q('#ssb-migrate').disabled`);
        assert.equal(disk.size, fileCount);
        assert.deepEqual(await old.eval(readLegacy), { rows: original, keys: ['character', 'timestamp'], version: 1 });
    });

    const start = server.requests.length;
    const fresh = await open();
    await t.test('新上下文只读服务端目录，正文延迟到打开，收藏、进度和书签完整', async () => {
        await shelf(fresh, 3);
        assert.equal(bodyGet(server.requests.slice(start)).length, 0);
        assert.equal(uploads(server.requests.slice(start)).length, 0);
        assert.ok(await fresh.eval(`q('${slot('ss_a')} [data-qact="fav"]').classList.contains('is-fav')`));
        await fresh.eval(`click('${slot('ss_a')}')`);
        await fresh.wait(`visible('#ssb-main-scroll-view') && q('#ssb-main-scroll-view').scrollTop>0`);
        assert.equal(bodyGet(server.requests.slice(start)).length, 1);
        assert.equal(await fresh.eval(`click('#ssb-hud-toc-btn');click('[data-toc-tab=bookmarks]');q('#ssb-toc-body .ssb-toc-item-title').textContent`), '起点');
        await fresh.eval(`click('#ssb-toc-close')`);
        assert.ok(await fresh.eval(`q('#ssb-story-reader').textContent.includes('青色的水鸟')`));
        assert.ok(await fresh.eval(`q('#ssb-story-reader').textContent.includes('最后一页')`));
        assert.equal(await fresh.eval(`JSON.stringify(cfg).includes('小舟横过湖心')`), false);
    });

    await t.test('滚动密集事件仅持久化一次，编辑、收藏、跨端刷新及全文搜索', async () => {
        const mark = server.requests.length;
        await fresh.eval(`for(let i=0; i<80; i++) {const el=q('#ssb-main-scroll-view');
            el.scrollTop=(el.scrollHeight-el.clientHeight)*(i+1)/100;el.dispatchEvent(new Event('scroll'));}`);
        await delay(1700);
        const progress = uploads(server.requests.slice(mark)).filter(r => r.name.includes('-progress-'));
        assert.equal(progress.length, 1);
        assert.ok(Math.abs(saved(disk, 'progress')[0].value - .8) < .001);
        await fresh.eval(`click('#ssb-hud-top-edit');val('#ssb-edit-title','已改名');val('#ssb-edit-content','编辑后的正文。');click('#ssb-btn-save-edit')`);
        await fresh.wait(`q('#ssb-story-reader').textContent.includes('编辑后的正文') && !q('#ssb-edit-title')`);
        await fresh.eval(`click('#ssb-btn-back-shelf');click('${slot('ss_a')} [data-qact="fav"]')`);
        await fresh.wait(`!q('${slot('ss_a')} [data-qact="fav"]').classList.contains('is-fav')`);
        await old.eval(`click('#ssb-refresh')`);
        await old.wait(`q('${slot('ss_a')} .name33').innerText==='已改名' && !q('#ssb-refresh').disabled`);
        assert.equal(await old.eval(`q('${slot('ss_a')} .shelf-progress').textContent`), '80%');
        assert.equal(await old.eval(`q('${slot('ss_a')} [data-qact="fav"]').classList.contains('is-fav')`), false);
        await old.eval(`click('#ssb-restore-close');click('#find33');click('#ssb-full-text');val('#ssb-search-input','原始指令')`);
        await old.wait(`${count(1)} && q('.item33').dataset.book === 'ss_c'`);
        await old.eval(`val('#ssb-search-input','')`);
    });

    await t.test('另一账户隔离，完整备份可恢复，支持旧格式与 FanwaiLu', async () => {
        await openData(fresh);
        await interceptDownloads(fresh);
        await fresh.eval(`click('#ssb-bk-download')`);
        await fresh.wait('downloads.length===1');
        const backup = await fresh.eval('downloads[0]');
        assert.equal(backup.storyCount, 3);
        const first = backup.stories.find(s => s.id === 'ss_a');
        assert.equal(first.content, '编辑后的正文。');
        assert.deepEqual(first.extraInfo, original[0].extraInfo);
        assert.deepEqual(first.bookmarks, original[0].bookmarks);
        assert.equal(first.favorite, false);
        const other = await open('测试乙', 320);
        await openData(other);
        assert.equal(await other.eval(`q('#ssb-server-count').textContent`), '0 篇');
        assert.equal(await other.eval(`rect('#ssb-sync-panel')[4]`), 0);
        const restore = async data => {
            await other.eval(`val('#ssb-bk-paste-input',${JSON.stringify(JSON.stringify(data))});click('#ssb-bk-paste-import')`);
            await other.wait(`q('#ssb-sync-message').textContent.includes('导入完成') && !q('#ssb-refresh').disabled`);
        };
        await restore(backup);
        await restore({ app: 'SideStoryBox', version: '3.5.2', stories: backup.stories });
        await restore({ app: 'FanwaiLu', entries: [{ id: 'm1', rawContent: '仅在乙端', shelfId: 'm' }], shelves: [{ id: 'm', name: '样本' }] });
        assert.equal(saved(server.files('测试乙'), 'body').length, 4);
        assert.ok(![...disk.values()].some(text => text.includes('仅在乙端')));
        await fresh.eval(`click('#ssb-restore-close')`);
    });

    await t.test('删除跨端可见，可及时撤销，重复迁移不会回滚新版或复活删除', async () => {
        await fresh.eval(`click('${slot('ss_b')} .more-action');click('#ssb-entry-actions [data-qact="del"]')`);
        await fresh.wait(count(2));
        await fresh.eval(`click('#cap-note button')`);
        await fresh.wait(count(3));
        await fresh.eval(`click('${slot('ss_b')} .more-action');click('#ssb-entry-actions [data-qact="del"]')`);
        await fresh.wait(count(2));
        await openData(old);
        await old.wait(count(2));
        await old.eval(`click('#ssb-migrate')`);
        await old.wait(`q('#ssb-sync-message').textContent.includes('迁移完成') && !q('#ssb-migrate').disabled`);
        assert.ok(await old.eval(`${count(2)} && q('${slot('ss_a')} .name33').innerText==='已改名'`));
        assert.deepEqual((await old.eval(readLegacy)).rows, original);
    });

    await t.test('网络异常不清空已有目录，离线补抓的待存数据刷新后能重试', async () => {
        await fresh.eval(`window.originalFetch=fetch;window.fetch=(url,opts)=>String(url).includes('/api/files/')
            ? Promise.resolve(new Response('',{status:503})):originalFetch(url,opts);click('#ssb-ext-open-data')`);
        await fresh.wait(`q('#ssb-sync-status').textContent.includes('503')`);
        assert.ok(await fresh.eval(count(2)));
        assert.ok(await fresh.eval(`q('#ssb-bk-download').disabled && q('#ssb-server-count').textContent==='未知'`));
        await fresh.eval(`click('#ssb-restore-close');click('#ssb-manual-capture')`);
        await fresh.wait(`toasts.some(t=>t.type==='error' && t.message.includes('待存'))`);
        await fresh.reload();
        await openData(fresh);
        await fresh.wait(`q('#ssb-pending-count').textContent.includes('1 项')`);
        await fresh.eval(`click('#ssb-retry')`);
        await fresh.wait(`${count(3)} && !visible('#ssb-pending-zone') && !q('#ssb-refresh').disabled`);
        assert.ok(saved(disk, 'body').some(b => b.story.content.startsWith('测试段落')));
    });

    await t.test('指令台填入、自动抓取、正则和桌面阅读窗', async () => {
        const p = await open('指令测试', 1220);
        await p.eval(`click('#ssb-ext-open-prompts');click('[data-act="fill"]')`);
        assert.equal(await p.eval(`q('#send_textarea').value`), '写一篇小红雨中故事');
        await p.eval(`ctx.chat.push({is_user:true,mes:q('#send_textarea').value},{mes:'降雨测试。'.repeat(300)});events.end()`);
        await p.wait(`toasts.some(t=>t.message.includes('自动抓取成功'))`);
        await shelf(p, 1);
        await p.eval(`click('.item33')`);
        await p.wait(`visible('#ssb-main-scroll-view')`);
        assert.ok(await p.eval(`q('.name33').textContent.startsWith('雨中')`));
        await p.eval(`tab('regex')`);
        assert.ok(await p.eval(`visible('#ssb-panel-regex') && cfg.regexRules.length>0`));
        await p.eval(`val('#ssb-rx-pattern','降雨');val('#ssb-rx-mode','render');val('#ssb-rx-replace','<b>春雨</b>');
            val('#ssb-rx-test-input','降雨测试');click('#ssb-rx-test-btn')`);
        assert.equal(await p.eval(`q('#ssb-rx-test-preview b').textContent`), '春雨');
        await p.eval(`tab('stories');click('#v-read-more');v('pip')`);
        await p.wait(`visible('#ssb-float-reader') && q('#ssb-float-body').innerText.includes('降雨测试')`);
    });
    await t.test('批量改角色与撤销、批量设置标签、阅读书签均可从新端读取', async () => {
        const handle = '批量管理';
        const p = await open(handle);
        const rows = original.slice(0, 2);
        await seedLegacy(p, rows);
        await openData(p);
        await p.eval(`click('#ssb-migrate')`);
        await p.wait(`q('#ssb-sync-message').textContent.includes('迁移完成') && !q('#ssb-migrate').disabled`);
        await p.eval(`click('#ssb-restore-close');click('#more33');click('#batch33');click('#ssb-batch-all');
            click('#batch-role35');val('#role-query35','新分组');click('.choices35 button');click('#confirm35')`);
        await p.wait(`visible('#cap-note button') && !q('#batch-role35').disabled`);
        const other = await open(handle);
        await shelf(other, 2);
        assert.equal(await other.eval(`all('.item33').filter(el=>el.textContent.includes('新分组')).length`), 2);
        await p.eval(`click('#cap-note button')`);
        await p.wait(`!q('#batch-role35').disabled && q('#v-toast')?.textContent.includes('已撤销 2')`);
        const key = await p.eval(`click('#ssb-batch-tag');const tag=q('#ssb-tagging-body [data-tkey]:not(.selected)');
            tag.click();tag.dataset.tkey`);
        await p.wait(`q('#ssb-tagging-body [data-tkey].selected')!==null`);
        await p.eval(`click('#ssb-tagging-close');click('#more33');click('${slot('ss_b')}')`);
        await p.wait(`visible('#ssb-main-scroll-view')`);
        await p.eval(`click('#ssb-hud-top-bm')`);
        await p.wait(`toasts.some(t=>t.message==='已添加段落书签')`);
        await openData(other);
        await interceptDownloads(other);
        await other.eval(`click('#ssb-bk-download')`);
        await other.wait('downloads.length===1');
        const backup = await other.eval('downloads[0].stories');
        for (const old of rows) {
            const restored = backup.find(s => s.id === old.id);
            assert.equal(restored.character, old.character);
            assert.ok(restored.tags.includes(key));
            assert.equal(restored.bookmarks.length, 1);
        }
        assert.equal(saved(server.files(handle), 'body').length, 2);
        assert.deepEqual((await p.eval(readLegacy)).rows, rows);
    });

    await t.test('旧库打开被拒绝时显示未知，禁迁移不阻塞服务器，导入损坏备份前停止', async () => {
        const p = await open('拒绝本地读取');
        await seedLegacy(p);
        await p.eval(`const openDB = indexedDB.open.bind(indexedDB);
            indexedDB.open = (name, version) => {
                if (name === 'SideStoryBoxGlobalDB') throw new DOMException('synthetic denial','SecurityError');
                return openDB(name, version);
            };
            click('#ssb-ext-open-data')`);
        await p.wait(`q('#ssb-sync-status').textContent.includes('旧库读取失败')`);
        assert.ok(await p.eval(`q('#ssb-legacy-count').textContent==='未知' && q('#ssb-migrate').disabled &&
            q('#ssb-old-export').disabled && !q('#ssb-bk-download').disabled`));
        await p.eval(`val('#ssb-bk-paste-input',JSON.stringify({stories:[{id:'x',content:'截断'}],storyCount:2}));
            click('#ssb-bk-paste-import')`);
        await p.wait(`q('#ssb-sync-message').textContent.includes('篇数校验失败')`);
        await p.eval(`val('#ssb-bk-paste-input',JSON.stringify({stories:[{id:'x',content:'截断'}],storyCount:1,storyChecks:['bad']}));
            click('#ssb-bk-paste-import')`);
        await p.wait(`q('#ssb-sync-message').textContent.includes('第 1 篇校验失败')`);
        assert.equal(server.files('拒绝本地读取').size, 0);
        await p.reload();
        await p.wait(ready);
        assert.deepEqual((await p.eval(readLegacy)).rows, original);
    });

    await t.test('同一浏览器切换账户，旧藏归属、草稿、待存队列互相隔离', async () => {
        const p = await open('原账户');
        await seedLegacy(p);
        await openData(p);
        await p.eval(`click('#ssb-migrate')`);
        await p.wait(`q('#ssb-sync-message').textContent.includes('迁移完成')`);
        await p.eval(`click('#ssb-restore-close');click('${slot('ss_a')}')`);
        await p.wait(`visible('#ssb-main-scroll-view')`);
        await p.eval(`click('#ssb-hud-top-edit');val('#ssb-edit-content','只属于原账户的未提交稿');
            window.realFetch=fetch;window.fetch=(url,opts)=>String(url).includes('/api/files/upload')
                ? Promise.resolve(new Response('',{status:503})) : realFetch(url,opts);
            click('#ssb-btn-save-edit')`);
        await p.wait(`toasts.some(t=>t.type==='error' && t.message.includes('待存'))`);
        // A cookie change in another tab must invalidate this page before any upload.
        server.files('切换账户');
        await p.eval(`window.fetch=realFetch;fetch('/fixture?account='+encodeURIComponent('切换账户')).then(()=>click('#ssb-ext-open-data'))`);
        await p.wait(`q('#ssb-sync-status').textContent.includes('登录账户已变化')`);
        assert.equal(await p.eval(`q('#ssb-story-reader').innerText`), '');
        await p.eval("click('#ssb-ext-open-prompts');click('#ssb-ext-open-workspace');click('#ssb-ext-open-data')");
        assert.ok(await p.eval("!visible('#ssb-modal') && !visible('#ssb-restore-backdrop') && !q('#vbox') && !q('#ssb-bk-choices').childElementCount"));
        await p.switchAccount('切换账户');
        await p.wait(ready);
        await openData(p);
        assert.ok(await p.eval(`q('#ssb-legacy-count').textContent==='其他账户' && q('#ssb-old-preview').disabled
            && q('#ssb-migrate').disabled && q('#ssb-server-count').textContent==='0 篇' && !visible('#ssb-pending-zone')`));
        assert.equal(server.files('切换账户').size, 0);
        await p.eval(`val('#ssb-bk-paste-input',JSON.stringify({stories:[{id:'ss_a',title:'另一本',content:'另一用户的番外'}]}));
            click('#ssb-bk-paste-import')`);
        await p.wait(`q('#ssb-sync-message').textContent.includes('导入完成')`);
        await p.eval(`click('#ssb-restore-close');click('.item33')`);
        await p.wait(`visible('#ssb-main-scroll-view')`);
        await p.eval(`click('#ssb-hud-top-edit')`);
        assert.ok(await p.eval(`!q('[data-draft-act="restore"]') && val('#ssb-edit-content')==='另一用户的番外'`));
        await p.switchAccount('原账户');
        await p.wait(ready);
        await openData(p);
        assert.ok(await p.eval(`visible('#ssb-pending-zone') && q('#ssb-legacy-count').textContent==='3 篇'`));
        assert.deepEqual((await p.eval(readLegacy)).rows, original);
    });

    await t.test('真实 IndexedDB 的设备租约超时或请求中止后不复用旧写入标识', async () => {
        const p = await open('租约测试');
        const ids = await p.eval(`(async()=>{
            const {LocalChanges}=await import('./local-store.js'), local=new LocalChanges();
            const ids=[], dateNow=Date.now;
            const record = id=>{ ids.push(id) };
            try {
                await local.withWriter('账号', async id=>{
                    record(id);
                    Date.now=()=>dateNow()+310000;
                    await local.withWriter('账号',record);
                });
                await local.withWriter('账号',record);
                await local.withWriter('账号', id=>{record(id);throw Error('请求中断')}).catch(()=>{});
                Date.now=()=>dateNow()+620000;
                await local.withWriter('账号',record);
            } finally {Date.now=dateNow}
            return ids;
        })()`);
        assert.notEqual(ids[0], ids[1]);
        assert.equal(ids[1], ids[2]);
        assert.equal(ids[2], ids[3]);
        assert.notEqual(ids[3], ids[4]);
    });
    for (const p of pages) assert.deepEqual(p.errors, []);
});
