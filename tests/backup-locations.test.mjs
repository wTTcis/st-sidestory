import test from 'node:test';
import assert from 'node:assert/strict';
import { startBrowser } from './browser-fixture.mjs';
import { openData, importBackup, exampleStories } from './workflows.mjs';
import { parseBackup, isManagedBackupName } from '../backup.js';

const idle = "!q('#ssb-refresh').disabled";
const ready = idle + " && !q('#ssb-bk-account').disabled";
const saved = ready + " && q('#ssb-sync-message').textContent.includes('已保存并核对')";
const names = disk => [...disk.keys()].filter(isManagedBackupName);
const chooseFolder = name => `window.showDirectoryPicker = async () =>
    (await navigator.storage.getDirectory()).getDirectoryHandle('${name}', {create:true});click('#ssb-bk-dir')`;

for (const hasList of [true, false]) {
    test('账户备份选择、预览、下载与单份删除 · ' + (hasList ? '文件列表' : '兼容模式'), async t => {
        const b = await startBrowser({ hasList });
        t.after(() => b.close());
        const p = await b.open('reader', 320, 680);
        await importBackup(p, { stories: exampleStories });
        await openData(p);
        await p.wait(ready);
        const disk = b.files('reader');
        const before = new Map(disk);
        assert.equal(await p.eval("q('#ssb-bk-local').getAttribute('aria-pressed')"), 'true');
        await p.eval("click('#ssb-data-locations summary')");
        const map = await p.eval("q('#ssb-location-map').innerText");
        for (const term of ['data/reader/', 'ssb4-', 'ssbread-', 'ssb-backup-', 'settings.json', 'SideStoryBoxSyncDB',
            'SideStoryBoxGlobalDB', 'SideStoryBox.V34.user:reader:']) assert.ok(map.includes(term), term);
        await p.eval("click('#ssb-data-locations summary');click('#ssb-bk-account');window.confirmResult=false;click('#ssb-bk-download')");
        assert.match(await p.eval('confirms.at(-1)'), /reader/);
        assert.deepEqual(names(disk), []);
        await p.eval("window.confirmResult=true;click('#ssb-bk-download')");
        await p.wait(saved);
        const [name] = names(disk);
        const { records, data } = parseBackup(disk.get(name));
        assert.equal(records.length, 3);
        assert.equal(data.accountBackupNames, undefined);
        assert.deepEqual(await p.eval('cfg.accountBackupNames'), [name]);
        await p.eval("click('#ssb-bk-manage')");
        await p.wait(ready + " && visible('.ssb-bk-file')");
        assert.equal(await p.eval("q('#ssb-bk-files').textContent.includes('兼容模式')"), !hasList);
        assert.equal(await p.eval("rect('#ssb-restore-backdrop .ssb-subsheet-card')[4]"), 0);
        assert.equal(await p.eval("new Set(all('.ssb-bk-file button').map(el=>el.offsetTop)).size"), 1);
        await p.eval("window.received=''; HTMLAnchorElement.prototype.click=function(){window.received=this.download}; all('.ssb-bk-file button')[1].click()");
        await p.wait(ready + ' && window.received');
        assert.equal(await p.eval('received'), name);
        await p.eval("q('#ssb-preflight').checked=false;click('.ssb-bk-file button')");
        await p.wait(ready + " && visible('#ssb-bk-choices')");
        assert.ok(await p.eval("q('#ssb-sync-message').textContent.includes('尚未写入')"));
        assert.equal(await p.eval('confirms.length'), 3); // original import, cancelled save and confirmed save
        await p.eval("window.confirmResult=false;click('.ssb-bk-file .ssb-btn-danger')");
        assert.ok(disk.has(name));
        await p.eval("window.confirmResult=true;click('.ssb-bk-file .ssb-btn-danger')");
        await p.wait(ready + " && !q('.ssb-bk-file')");
        assert.deepEqual(disk, before);
        assert.deepEqual(await p.eval('cfg.accountBackupNames'), []);
        await p.eval("click('#ssb-bk-select')");
        await p.wait(ready + " && visible('#ssb-bk-choices')");
        await p.eval("all('#ssb-bk-choices button').find(el=>el.textContent==='保存所选到酒馆账户').click()");
        await p.wait(saved);
        assert.equal(names(disk).length, 1);
        assert.equal(parseBackup(disk.get(names(disk)[0])).data.device, undefined);
        await p.eval("click('#ssb-restore-close')");
        await openData(p);
        assert.equal(await p.eval("q('#ssb-bk-local').getAttribute('aria-pressed')"), 'true');
        assert.equal(await p.eval("q('#ssb-bk-files').childElementCount"), 0);
        assert.deepEqual(p.errors, []);
    });
}

test('目录选择、重载恢复、切换账户和移除目录记录保留原件', async t => {
    const b = await startBrowser({ hasList: true });
    t.after(() => b.close());
    const p = await b.open('owner', 390, 832);
    await importBackup(p, { stories: exampleStories });
    await openData(p);
    await p.wait(ready);
    // Use real structured-cloneable directory handles in the disposable browser profile.
    await p.eval(chooseFolder('目录一'));
    await p.wait(ready + " && q('#ssb-bk-path').textContent==='目录一'");
    await p.eval("click('#ssb-bk-download')");
    await p.wait(saved);
    assert.deepEqual(names(b.files('owner')), []);
    await p.eval("click('#ssb-bk-manage')");
    await p.wait(ready + " && visible('.ssb-bk-file')");
    const name = await p.eval("q('.ssb-bk-file code').textContent");
    assert.ok(isManagedBackupName(name));
    const contents = "(async()=>{const f=await (await navigator.storage.getDirectory()).getDirectoryHandle('目录一');return (await (await f.getFileHandle('" + name + "')).getFile()).text()})()";
    assert.equal(parseBackup(await p.eval(contents)).records.length, 3);
    await p.reload();
    await openData(p);
    await p.wait(ready);
    assert.equal(await p.eval("q('#ssb-bk-path').textContent"), '目录一');
    await p.eval("window.showDirectoryPicker=async()=>{throw new DOMException('取消','AbortError')};click('#ssb-bk-dir')");
    await p.wait(ready);
    assert.equal(await p.eval("q('#ssb-bk-path').textContent"), '目录一');
    await p.switchAccount('another');
    await openData(p);
    await p.wait(ready);
    assert.equal(await p.eval("q('#ssb-bk-path').textContent"), '浏览器下载目录');
    await p.switchAccount('owner');
    await openData(p);
    await p.wait(ready);
    assert.equal(await p.eval("q('#ssb-bk-path').textContent"), '目录一');
    await p.eval(chooseFolder('目录二'));
    await p.wait(ready + " && q('#ssb-bk-path').textContent==='目录二'");
    await p.eval("click('#ssb-bk-download')");
    await p.wait(saved);
    await p.eval("click('#ssb-bk-manage')");
    await p.wait(ready + " && visible('.ssb-bk-file')");
    await p.eval("click('.ssb-bk-file .ssb-btn-danger')");
    await p.wait(ready + " && !q('.ssb-bk-file')");
    await p.eval(chooseFolder('目录一'));
    await p.wait(ready + " && q('#ssb-bk-path').textContent==='目录一'");
    await p.eval("click('#ssb-bk-forget')");
    await p.wait(ready);
    await p.reload();
    await openData(p);
    await p.wait(ready);
    assert.equal(await p.eval("q('#ssb-bk-path').textContent"), '浏览器下载目录');
    assert.equal(parseBackup(await p.eval(contents)).records.length, 3);
    assert.deepEqual(p.errors, []);
});

test('缺少目录与文件选择器时保留本机下载，不自动写入酒馆', async t => {
    const b = await startBrowser({ hasList: true });
    t.after(() => b.close());
    const p = await b.open('mobile', 320, 680);
    await importBackup(p, { stories: exampleStories });
    await p.eval("window.showDirectoryPicker=undefined;window.showSaveFilePicker=undefined");
    await openData(p);
    await p.wait(ready);
    assert.equal(await p.eval("visible('#ssb-bk-dir') || visible('#ssb-bk-save-as')"), false);
    assert.match(await p.eval("q('#ssb-bk-info').innerText"), /浏览器/);
    await p.eval("window.received='';HTMLAnchorElement.prototype.click=function(){received=this.download};click('#ssb-bk-download')");
    await p.wait(ready + ' && received');
    assert.match(await p.eval('received'), /全量备份.*\.json$/);
    assert.deepEqual(names(b.files('mobile')), []);
    assert.deepEqual(p.errors, []);
});

test('旧酒馆写入后断线，刷新时即使设置未同步仍能找回账户备份', async t => {
    const b = await startBrowser({ hasList: false });
    t.after(() => b.close());
    const p = await b.open('offline');
    await importBackup(p, { stories: exampleStories });
    await openData(p);
    await p.wait(ready);
    await p.eval(`const original = window.fetch;
        window.fetch=(url,...args)=>String(url).startsWith('/user/files/ssb-backup-')
            ? Promise.reject(new TypeError('offline')) : original(url,...args);
        click('#ssb-bk-account');click('#ssb-bk-download')`);
    await p.wait(ready + " && q('#ssb-sync-message').textContent.includes('未能确认保存')");
    const [name] = names(b.files('offline'));
    assert.ok(name);
    assert.match(await p.eval("q('#ssb-sync-status').innerText"), /已连接酒馆/);
    await p.reload();
    await openData(p);
    await p.wait(ready);
    assert.equal(await p.eval('cfg.accountBackupNames?.length || 0'), 0);
    await p.eval("click('#ssb-bk-account');click('#ssb-bk-manage')");
    await p.wait(ready + " && visible('.ssb-bk-file')");
    assert.equal(await p.eval("q('.ssb-bk-file code').textContent"), name);
    assert.deepEqual(p.errors, []);
});

test('读取账户备份过程中登录变化会关闭旧界面，禁止展示前一账户的预览', async t => {
    const b = await startBrowser({ hasList: true });
    t.after(() => b.close());
    const p = await b.open('first');
    await importBackup(p, { stories: exampleStories });
    await openData(p);
    await p.wait(ready);
    await p.eval("click('#ssb-bk-account');click('#ssb-bk-download')");
    await p.wait(saved);
    await p.eval("click('#ssb-bk-manage')");
    await p.wait(ready + " && visible('.ssb-bk-file')");
    await p.eval(`const original = window.fetch;
        let changed=false;
        window.fetch=async(url,...args)=>{
            if (String(url).startsWith('/user/files/ssb-backup-')) changed=true;
            if (changed && url==='/api/users/me') return Response.json({handle:'second'});
            return original(url,...args);
        };
        click('.ssb-bk-file button')`);
    await p.wait(idle + " && q('#ssb-ext-data-status').textContent.includes('登录账户已变化')");
    assert.equal(await p.eval("q('#ssb-restore-backdrop').classList.contains('open') || visible('#ssb-bk-choices')"), false);
    assert.deepEqual(p.errors, []);
});
