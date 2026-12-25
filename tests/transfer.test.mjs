import test from 'node:test';
import assert from 'node:assert/strict';
import { startBrowser } from './browser-fixture.mjs';
import { ready, openData, importBackup, exampleStories, records } from './workflows.mjs';
import { parseBackup } from '../backup.js';

const intercept = `window.downloads=[]; window.refs=new Map();
const create=URL.createObjectURL;
URL.createObjectURL=blob=>{const key=create.call(URL,blob);refs.set(key,blob);return key};
HTMLAnchorElement.prototype.click=function(){refs.get(this.href).text().then(s=>downloads.push(s))};
window.press=(root,title)=>{const b=all(root+' button').find(el=>el.textContent===title);if(!b)throw Error(title);b.click()};`;
const paste = json => "val('#ssb-bk-paste-input',"+JSON.stringify(JSON.stringify(json))+");click('#ssb-bk-paste-import')";
const imported = "q('#ssb-sync-message').textContent.includes('导入完成') && !q('#ssb-refresh').disabled";
test('备份保存和跨端恢复',async t=>{
    const b=await startBrowser({hasList:true});
    t.after(()=>b.close());
    const p=await b.open('book',380);
    await importBackup(p,{stories:exampleStories});
    await openData(p);
    await p.eval(intercept+`
        cfg.prompts.push({id:'kept',title:'指令',content:'雨天',tags:['偏好','天气']});
        cfg.composer.draftCore='不可公开';
        cfg.regexRules[0].tags=['标记'];
        localStorage.setItem('SideStoryBox.V34.user:book:draft-new', JSON.stringify({title:'草稿',content:'私密'}));
        localStorage.setItem('SideStoryBox.V34.user:someone:draft-new',JSON.stringify({title:'别人的',content:'不得复制'}));
        click('#ssb-bk-download')`);
    await p.wait("downloads.length===1 && !q('#ssb-refresh').disabled");
    const raw=await p.eval("downloads[0]");
    const {data}=parseBackup(raw);
    assert.equal(data.device.extras['draft-new'].title,'草稿');
    assert.ok(!raw.includes('不得复制'));
    assert.equal(data.storyCount,3);
    assert.equal(data.regexRules[0].tags[0],'标记');
    const chooser='#ssb-bk-choices';
    await t.test('选择性导出只读取指定正文，排除本机偏好和草稿',async()=>{
        await p.eval("click('#ssb-bk-select')");
        await p.wait("visible('#ssb-bk-choices') && !q('#ssb-refresh').disabled");
        const before=b.requests.length;
        await p.eval(`press('${chooser}','清空选择');press('${chooser}','选择条目');
            val('.ssb-bk-rows input[type=search]','旧作 1');click('.ssb-bk-list input');press('${chooser}','下载所选')`);
        await p.wait("downloads.length===2 && !q('#ssb-refresh').disabled");
        const {data,records} = parseBackup(await p.eval('downloads[1]'));
        assert.deepEqual(records.map(r=>r.id),['book1']);
        assert.ok(!data.device&&!data.composer&&!data.prompts&&!data.templates);
        assert.equal(b.requests.slice(before).filter(r=>r.method==='GET'&&r.name?.includes('-body-')).length,1);
    });
    await t.test('另存为使用可写句柄并核对，取消不触发下载',async()=>{
        if(!await p.eval('typeof window.showSaveFilePicker==="function"')) return;
        await p.eval(`window.showSaveFilePicker=async()=>({name:'测试.json',
            createWritable:async()=>({write:async blob=>{window.saved=blob},close:async()=>{}}),getFile:async()=>saved});
            click('#ssb-bk-save-as')`);
        await p.wait("q('#ssb-sync-message').textContent.includes('已保存并核对') && !q('#ssb-refresh').disabled");
        assert.equal(parseBackup(await p.eval("saved.text()")).records.length,3);
        await p.eval("window.showSaveFilePicker=async()=>{throw new DOMException('取消','AbortError')};click('#ssb-bk-save-as')");
        await p.wait("q('#ssb-sync-message').textContent.includes('已取消')");
        assert.equal(await p.eval('downloads.length'),2);
    });
    const u=await b.open('other',800);
    await openData(u);
    await u.eval(intercept);
    await t.test('拒绝损坏配置和未支持的版本，取消或预检无上传',async()=>{
        const before=b.requests.length;
        for (const [json,why] of [[{...data,formatVersion:2},'版本'],[{...data,prompts:[]},'校验']]) {
            await u.eval(paste(json));
            await u.wait("!q('#ssb-refresh').disabled&&q('#ssb-sync-message').textContent.includes('"+why+"')");
        }
        await u.eval("window.confirmResult=false;"+paste(data));
        await u.wait("q('#ssb-sync-message').textContent.includes('已取消')");
        await u.eval("window.confirmResult=true;click('#ssb-preflight');"+paste(data));
        await u.wait("visible('#ssb-bk-choices') && !q('#ssb-refresh').disabled");
        assert.equal(b.requests.slice(before).filter(r=>r.path.endsWith('/upload')).length,0);
        assert.equal(await u.eval("cfg.prompts.length"),2);
    });
    await t.test('只导入指令，随后完整导入，保留本机草稿，重复导入不增加数据', async()=>{
        await u.eval(`press('${chooser}','清空选择');click('[data-section=prompts]');press('${chooser}','预览并合并')`);
        await u.wait(imported);
        assert.equal(records(b.files('other')).length,0);
        assert.deepEqual(await u.eval("cfg.prompts.find(p=>p.id==='kept').tags"),['偏好','天气']);
        await u.eval(`localStorage.setItem('SideStoryBox.V34.user:other:draft-new',JSON.stringify({title:'本机',content:'保留'}));
            click('#ssb-preflight');click('#ssb-restore-options');`+paste(data));
        await u.wait(imported);
        assert.equal(records(b.files('other')).length,3);
        assert.equal(await u.eval("cfg.composer.draftCore"),'不可公开');
        assert.equal(await u.eval("JSON.parse(localStorage.getItem('SideStoryBox.V34.user:other:draft-new')).title"),'本机');
        assert.ok(await u.eval("visible('#ssb-previous-backup')"));
        const before=await u.eval("JSON.stringify(cfg)");
        await u.eval(paste(data));await u.wait(imported);
        assert.equal(records(b.files('other')).length,3);
        assert.equal(await u.eval("JSON.stringify(cfg)"),before);
        assert.equal(await u.eval("cfg.prompts.length"),3);
    });
    await t.test('同编号冲突可跳过，保留副本时按角色改名，重试不重复',async()=>{
        const diff={stories:[{...exampleStories[0],content:'全新内容'}]};
        await u.eval("click('#ssb-restore-skip');"+paste(diff));await u.wait(imported);
        assert.equal(records(b.files('other')).length,3);
        await u.eval("click('#ssb-restore-skip');"+paste(diff));await u.wait(imported);
        await u.eval(paste(diff));await u.wait(imported);
        const all=records(b.files('other'));
        assert.equal(all.length,4);
        assert.equal(all.find(r=>r.story.content==='全新内容').story.title,'旧作 3（2）');
    });
    await t.test('同编号异文导入时置顶、历史及两种草稿都指向新副本，另一个账户不会收到这些信息',async()=>{
        const x=await b.open('move',420);
        await importBackup(x,{stories:[exampleStories[1]]});
        await openData(x);
        const fields={'#ssb-edit-title':'私藏','#ssb-edit-char':'乙','#ssb-edit-content':'私密书稿','#ssb-edit-model':'','#ssb-edit-prompt':''};
        const incoming={stories:[{...exampleStories[1],content:'迁移副本'}],
            prompts:[{id:'p1',title:'新指令',content:'迁入的指令'}],
            device:{view:{pin:'book1'},reads:{book1:19},extras:{
                'draft-p1':{title:'迁入的指令',content:'未完成的指令'},'draft:book1':{values:fields}}}};
        await x.eval("click('#ssb-restore-options');"+paste(incoming));await x.wait(imported);
        const target=records(b.files('move')).find(r=>r.story.content==='迁移副本').story.id;
        const prompt=await x.eval("cfg.prompts.find(p=>p.content==='迁入的指令').id");
        assert.notEqual(target,'book1');assert.notEqual(prompt,'p1');
        const prefix='SideStoryBox.V34.user:move:';
        const pref=name=>x.eval("JSON.parse(localStorage.getItem("+JSON.stringify(prefix+name)+"))");
        assert.equal(await pref('pin'),target);
        assert.deepEqual(await pref('reads'),{[target]:19});
        assert.equal((await pref('draft-'+prompt)).content,'未完成的指令');
        assert.deepEqual((await pref('draft:'+target)).values,fields);
        assert.equal(await pref('draft-p1'),null);
        assert.equal(await pref('draft:book1'),null);
        await x.eval(paste(incoming));await x.wait(imported);
        assert.equal(records(b.files('move')).length,2);
        assert.equal(await pref('pin'),target);
        await x.switchAccount('newuser');
        await openData(x);
        await x.eval(intercept+"click('#ssb-bk-download')");
        await x.wait('downloads.length===1');
        const device=parseBackup(await x.eval("downloads[0]")).data.device;
        assert.equal(device.view.pin,'');
        assert.deepEqual(device.reads,{});
        assert.deepEqual(device.extras,{});
        assert.deepEqual(x.errors,[]);
        await x.close();
    });
    await t.test('移动版修改顶层指令、正则后不被旧镜像覆盖',async()=>{
        await p.eval("click('#ssb-bk-export-mobile')");
        await p.wait("downloads.length===3 && !q('#ssb-refresh').disabled");
        const mobile=JSON.parse(await p.eval('downloads[2]'));
        mobile.templates.find(r=>r.type==='special').content='在移动版中改写';
        mobile.regexRules[0].findRegex='new_mobile_rule';
        const x=await b.open('mobile',420);
        await openData(x);
        await x.eval(paste(mobile));await x.wait(imported);
        assert.ok(await x.eval("cfg.prompts.some(p=>p.content==='在移动版中改写')"));
        assert.ok(await x.eval("cfg.regexRules.some(r=>r.pattern==='new_mobile_rule')"));
        assert.deepEqual(x.errors,[]);
        await x.close();
    });
    assert.deepEqual(u.errors,[]);
    assert.deepEqual(p.errors,[]);
});
