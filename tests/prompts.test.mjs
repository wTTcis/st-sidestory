import test from 'node:test';
import assert from 'node:assert/strict';
import { startBrowser } from './browser-fixture.mjs';
import { ready, settle } from './workflows.mjs';

const setup = `
    cfg.prompts=[{id:'p0',title:'未分类',content:'文本'},
        ...Array.from({length:190},(_,i)=>({id:'test'+i,title:'联想 '+i,content:'一叶小舟'.repeat(150),tags:i%2?['湖畔','雨天','图书']:['湖畔']}))];
    cfg.templates[0].tags=['图书'];
    window.card=i=>q('[data-ssb-entry="p:test'+i+'"]');
    window.pick=t=>all('#ssb-tag-list button').find(b=>b.textContent.startsWith(t+' ·')).click();
    window.owner=()=>{let el=q('#ssb-prompt-cards');while(el&&!(el.scrollHeight>el.clientHeight+1&&/auto|scroll/.test(getComputedStyle(el).overflowY)))el=el.parentElement;return el};
    window.delta=i=>card(i).getBoundingClientRect().top-owner().getBoundingClientRect().top;
    click('#ssb-ext-open-prompts')`;
test('指令与模板管理',async t=>{
    const b=await startBrowser({hasList:true});
    t.after(()=>b.close());
    const p=await b.open('tag',820);
    await p.wait(ready);
    await p.eval(setup);
    await t.test('分批显示，多标签与关键词联查，翻到下一批返回位置保留',async()=>{
        await settle();
        assert.equal(await p.eval("all('.ssb-prompt-lib-card').length"),80);
        assert.ok(await p.eval("rect('#v-pbar')[2] > 500 && rect('#ssb-prompt-cards')[1] > rect('#v-pbar')[1]"));
        await p.eval("val('#ssb-prompt-query','联想 小舟');click('#ssb-prompt-filter');pick('雨天');pick('图书');val('#ssb-tag-mode','all');click('#ssb-tag-apply')");
        assert.equal(await p.eval("q('.ssb-pcount').textContent"),'95 / 191');
        await p.eval("click('#ssb-prompts-more');card(171).querySelector('[data-v=details]').click();owner().scrollTop+=delta(171)+12;click('#ssb-close-modal')");
        await p.reload(); await p.wait(ready);
        await p.eval(setup);
        await settle();
        assert.equal(await p.eval("q('#ssb-prompt-query').value"),'联想 小舟');
        assert.ok(await p.eval("card(171).querySelector('.v-open').textContent.length === 600 && Math.abs(delta(171)+12)<3"));
        assert.equal(await p.eval("q('.ssb-pcount').textContent"),'95 / 191');
    });
    await t.test('筛选后编辑正确条目，批量更新覆盖所有匹配项，正文与其他条目不变',async()=>{
        await p.eval("card(171).querySelector('[data-v=edit]').click();val('#v-edit-title','变更 联想');v('p-save')");
        assert.equal(await p.eval("cfg.prompts[172].title"),'变更 联想');
        await p.eval("v('batch');v('checkall');v('masstag');val('#v-find','二 字，短篇');v('checkchanges');v('commit')");
        assert.equal(await p.eval("cfg.prompts.filter(p=>p.tags?.includes('二 字')).length"),95);
        await p.eval("v('masstag');val('#v-tag-op','remove');val('#v-find','短篇');v('checkchanges');v('commit');v('batch')");
        assert.equal(await p.eval("cfg.prompts.filter(p=>p.tags?.includes('短篇')).length"),0);
        assert.equal(await p.eval("cfg.prompts[0].content"),'文本');
    });
    await t.test('重名合并影响指令与模板，删除标签保留记录，模板标签编辑',async()=>{
        await p.eval("click('#ssb-prompt-filter');click('#ssb-manage-tags');pick('图书');val('#ssb-tag-target','湖畔');click('#ssb-tag-rename')");
        assert.deepEqual(await p.eval("cfg.templates[0].tags"),['湖畔']);
        assert.equal(await p.eval("cfg.prompts.some(p=>p.tags?.includes('图书'))"),false);
        await p.eval("click('#ssb-prompt-filter');click('#ssb-manage-tags');pick('雨天');click('#ssb-tag-remove')");
        assert.ok(await p.eval("cfg.prompts.length===191&&!cfg.prompts.some(p=>p.tags?.includes('雨天'))"));
        await p.eval("val('#ssb-prompt-query','');click('#ssb-prompt-filter');click('#ssb-tag-clear');click('#ssb-toggle-tpl-deck');click('.ssb-tpl-ops [data-op=edit]');val('#ssb-tpl-tags','常用，电影');click('#ssb-tpl-save-btn')");
        assert.deepEqual(await p.eval("cfg.templates[0].tags"),['常用','电影']);
        await p.eval("click('#ssb-prompt-filter');val('#ssb-tag-mode','none');click('#ssb-tag-apply')");
        assert.equal(await p.eval("all('.ssb-prompt-lib-card').length"),1);
    });
    await t.test('取消覆盖时保留酒馆输入框和组合台已有草稿，追加可填入',async()=>{
        await p.eval("window.confirmResult=false;val('#send_textarea','原来');click('[data-act=fill]');val('#ssb-comp-core-text','草稿');click('[data-act=tocomp]')");
        assert.deepEqual(await p.eval("[val('#send_textarea'),cfg.composer.draftCore]"),['原来','草稿']);
        await p.eval("click('#ssb-prompt-options-btn');click('[data-mode=append]');click('[data-act=fill]')");
        assert.equal(await p.eval("val('#send_textarea')"),'原来\n\n文本');
        assert.deepEqual(p.errors,[]);
    });
});
