import test from 'node:test';
import assert from 'node:assert/strict';
import { backupBlob, selectSettings, deviceData, mappedDevice, parseBackup, saveVerified } from '../backup.js';
import { exampleStories } from './workflows.mjs';

const source = { length: 3, get: i => exampleStories[i] };
const header = { app:'SideStoryBox',version:'4.5.0',prompts:[{title:'示例',content:'文本',tags:['长 名称']}] };

test('完整导出逐篇校验和配置校验，空集可作为纯配置包', async()=>{
    const blob=await backupBlob(header,source);
    const text=await blob.text();
    const {data,records}=parseBackup('\uFEFF'+text);
    assert.deepEqual(data.prompts,header.prompts);
    assert.equal(records[1].content,exampleStories[1].content);
    assert.equal(parseBackup(await (await backupBlob(header,{length:0})).text()).records.length,0);
    assert.throws(()=>parseBackup(text.replace('示例','改动')),/配置校验/);
    assert.throws(()=>parseBackup(text.replace('正文第','篡改第')),/第 1 篇校验/);
    assert.throws(()=>parseBackup(JSON.stringify({...data,formatVersion:2})),/版本/);
    assert.throws(()=>parseBackup(JSON.stringify({...data,storyChecks:data.storyChecks.reverse()})),/索引校验/);
    await assert.rejects(backupBlob(header,{...source,verify(){throw Error('源变化')}}),/源变化/);
});

test('旧版、移动版兼容，不完整的配置和阅读状态提前拒绝',()=>{
    const parse=x=>parseBackup(JSON.stringify(x));
    assert.equal(parse({stories:[{rawContent:'旧文'}]}).records[0].content,'旧文');
    assert.equal(parse({app:'FanwaiLu',entries:[{rawContent:'旧文',shelfId:'s'}],shelves:[{id:'s',name:'角色'}]}).records[0].character,'角色');
    assert.throws(()=>parse({stories:[],composer:{prefixBlocks:'坏'}}),/积木/);
    assert.throws(()=>parse({stories:[],templates:[{title:'缺少内容'}]}),/正文/);
    assert.throws(()=>parse({stories:[...exampleStories,{content:'a',readStatus:'read'}]}),/状态无效/);
    assert.throws(()=>parse({stories:[],storyChecks:{}}),/篇数/);
});

test('选择性备份排除未选的草稿、照片和设备身份，只接收合法本机字段',()=>{
    const cfg = {composer:{draftCore:'隐私',prefixBlocks:[1],suffixBlocks:[2]},prompts:[3]};
    assert.deepEqual(selectSettings(cfg,['blocks','prompts'],{deviceId:'bad'}),{
        composer:{prefixBlocks:[1],suffixBlocks:[2]},prompts:[3],
    });
    const device=deviceData({view:{heading:'hide',rail:9000,bad:'evil'},extras:{
        'portrait-小王':'data:image/jpeg;base64,QQ==','portrait-坏':'https://example.invalid',
        'draft-new':{title:'旧草稿',content:'内容',tags:['a']},'draft:bad':{values:{}},
        'migratedCount':100,'promptView':{offset:34},'user:other:reads':{},
    }});
    assert.deepEqual(device.view,{heading:'hide'});
    assert.deepEqual(Object.keys(device.extras),['portrait-小王','draft-new']);
});

test('关联型偏好跟随冲突副本，不确定的旧编号不写入原书或原指令',()=>{
    const story={values:{'#ssb-edit-title':'甲','#ssb-edit-prompt':'','#ssb-edit-char':'乙','#ssb-edit-model':'','#ssb-edit-content':'丙'}};
    const prompt={title:'标题',content:'正文'};
    const {device,skipped}=mappedDevice({view:{pin:'a'},reads:{a:19,b:21},extras:{
        'draft:a':story, 'draft:b':story, 'draft-p':prompt, 'draft-bad':prompt, 'draft-new':prompt,
    }},new Map([['a','a_copy'],['b',null]]),new Map([['p','p_2']]));
    assert.equal(skipped,3);
    assert.deepEqual(device.reads,{a_copy:19});
    assert.equal(device.view.pin,'a_copy');
    assert.deepEqual(Object.keys(device.extras),['draft:a_copy','draft-p_2','draft-new']);
});

test('另存为必须在写完后逐段核对，写失败主动撤销',async()=>{
    const blob = new Blob(['甲'.repeat(90000)]);
    let aborted = false, closed = false;
    const handle = {
        async createWritable(){return {
            write: value=>assert.equal(value,blob),
            close(){closed=true},abort(){aborted=true},
        }},
        getFile:()=>{assert.equal(closed,true);return blob},
    };
    await saveVerified(handle,blob);
    await assert.rejects(saveVerified({...handle,getFile:()=>new Blob(['短'])},blob),/大小/);
    await assert.rejects(saveVerified({...handle,getFile:()=>new Blob([blob.slice(0,-1),'a'])},blob),/校验/);
    await assert.rejects(saveVerified({...handle,createWritable:async()=>({
        write(){throw Error('权限')},abort(){aborted=true}
    })},blob),/权限/);
    assert.equal(aborted,true);
});
