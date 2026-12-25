import test from 'node:test';
import assert from 'node:assert/strict';
import { startBrowser } from './browser-fixture.mjs';
import { importBackup, exampleStories } from './workflows.mjs';

test('导出阅读文件端到端',async t=>{
    const b=await startBrowser({hasList:true});
    t.after(()=>b.close());
    const p=await b.open('export',390);
    const stories=exampleStories.map(row=>({...row,promptText:'私密指令原文'}));
    await importBackup(p,{stories});
    await p.eval(`
        window.downloads=[];window.filesForDownload=new Map();
        const create=URL.createObjectURL;
        URL.createObjectURL=blob=>{const key=create.call(URL,blob);filesForDownload.set(key,blob);return key};
        HTMLAnchorElement.prototype.click=function(){
            if(!this.download) throw Error('unexpected');
            filesForDownload.get(this.href).text().then(text => downloads.push({file:this.download,text}));
        };
        window.docAt=i=>new DOMParser().parseFromString(downloads[i].text,'text/html');
        window.startExport=()=>{click('#more33');click('#export33')};
        val('#sort33','words');q('#sort33').dispatchEvent(new Event('change'));
        startExport()`);
    await t.test('默认 HTML 不含关联指令，目录和正文均按时间升序，可选篇目',async()=>{
        assert.deepEqual(await p.eval("all('.ssb-exp-story-chk').map(el=>el.value)"),['book1','book2','book3']);
        assert.equal(await p.eval("q('.ssb-format-opt.active').dataset.fmt"),'html');
        await p.eval("click('#ssb-exp-sel-none')");
        assert.equal(await p.eval("q('#ssb-exp-btn-download').disabled"),true);
        await p.eval("click('#ssb-exp-sel-invert');click('#ssb-exp-btn-download')");
        await p.wait("downloads.length===1");
        assert.deepEqual(await p.eval("[...docAt(0).querySelectorAll('.reading-entry h2')].map(el=>el.textContent)"),['旧作 1','旧作 2','旧作 3']);
        assert.ok(await p.eval(`downloads[0].file.endsWith('.html')&&!downloads[0].text.includes('私密指令原文')
            && docAt(0).querySelectorAll('.reading-toc a').length===3
            && [...docAt(0).links].every(a=>docAt(0).getElementById(a.getAttribute('href').slice(1)))`));
        await p.eval("startExport();click('.ssb-exp-story-chk[value=book2]');click('#ssb-exp-opt-prompt');click('#ssb-exp-opt-palette');click('#ssb-exp-btn-download')");
        await p.wait("downloads.length===2");
        assert.ok(await p.eval("docAt(1).querySelectorAll('.reading-prompt').length===2 && !downloads[1].text.includes('正文第2篇')"));
    });
    await t.test('单篇离线阅读与原三种格式可用，纯文本无 HTML 选项',async()=>{
        await p.eval("click('[data-book=book1] .more-action');click('#ssb-entry-actions [data-qact=export]');click('#ssb-exp-btn-download')");
        await p.wait("downloads.length===3");
        assert.ok(await p.eval("docAt(2).querySelectorAll('article').length===1&&docAt(2).querySelector('.reading-links').textContent==='返回目录'"));
        for(const fmt of ['txt','doc','md']) {
            const i=await p.eval("downloads.length");
            await p.eval("startExport();click('[data-fmt="+fmt+"]')");
            assert.ok(await p.eval("!visible('#ssb-exp-opt-keep-render')"));
            await p.eval("click('#ssb-exp-btn-download')");
            await p.wait("downloads.length>"+i);
            const file=await p.eval("downloads["+i+"]");
            assert.ok(file.file.endsWith('.'+fmt));
            assert.ok(file.text.indexOf('正文第1篇')>=0 && file.text.indexOf('正文第1篇')<file.text.indexOf('正文第3篇'));
        }
        assert.deepEqual(p.errors,[]);
    });
});
