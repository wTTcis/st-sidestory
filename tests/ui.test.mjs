import test from 'node:test';
import assert from 'node:assert/strict';
import { startBrowser } from './browser-fixture.mjs';
import { ready, importBackup, settle } from './workflows.mjs';

const escape = "document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))";
const checkLayout = async (page, ...selectors) => {
    const errors = await page.eval(JSON.stringify(selectors) + `.filter(sel=>{
        if(!visible(sel))return true;
        const [x,y,w,h,over]=rect(sel);
        return x< -1 || x+w>innerWidth+1 || w<=0 || h<=0 || over>1;
    }).map(sel=>[sel,rect(sel)])`);
    assert.deepEqual(errors,[]);
};

test('增量布局与管理操作',async t=>{
    const b=await startBrowser({hasList:true});
    t.after(()=>b.close());
    for (const width of [320,390,820,900,1120]) {
        await t.test(width+'px 下的搜索、批量管理、设置、指令和正则入口',async()=>{
            const p=await b.open('ui'+width,width,750);
            await p.wait(ready);
            await p.eval("click('#ssb-ext-open-stories')");
            await p.wait(ready+"&&visible('#more33')");
            await p.eval("q('#ssb-modal').style.fontSize='18px';click('#more33');click('#batch33');click('#find33');click('#ssb-batch-all')");
            await checkLayout(p,'.ssb-header','#ssb-appearance-btn','#ssb-manual-capture',
                '#more33','.ssb-shelf-search-row','#ssb-batch-bar','#ssb-batch-del','#ssb-story-list');
            await p.eval("click('#ssb-filter-trigger')");
            await checkLayout(p,'.d-filter','.d-seg','#ssb-filter-apply');
            await p.eval(escape);
            await p.eval("click('#end33');click('#more33');q('#more33').focus();click('#more33')");
            await checkLayout(p, '.manage-heading', '#layout-toggle', '#vbox [data-v=settings]');
            await p.eval("v('settings')");
            assert.ok(await p.eval("q('#vbox [role=dialog]').contains(document.activeElement)"));
            await p.eval(escape);
            assert.ok(await p.eval("document.activeElement.matches('#more33')&&!q('#vbox')"));
            await p.eval("tab('prompts')");
            await checkLayout(p,'#ssb-panel-prompts','#ssb-prompt-cards','#ssb-prompt-query','#ssb-prompt-filter','#ssb-prompt-options-btn');
            await p.eval("tab('regex')");
            await checkLayout(p,'.ssb-rx-top-actions','#ssb-rx-open-import','#ssb-rx-query','#ssb-rx-options','#ssb-regex-cards');
            assert.equal(await p.eval("visible('#v-rxedit')"),width<900);
            assert.equal(await p.eval("visible('#ssb-rx-admin')"),false);
            await p.eval("click('#ssb-rx-options')");
            await checkLayout(p,'#ssb-rx-admin');
            assert.deepEqual(p.errors,[]);
            await p.close();
        });
    }

    await t.test('手账日夜配色与色板一致，旧预设退回主题色，其他色块及取色器可用', async () => {
        const p = await b.open('journal', 360, 752);
        await p.wait(ready);
        await p.eval(`cfg.appearance = { theme: 'journal-dark', customThemeBg: '#151413', customAccent: '#c88d86' };
            click('#ssb-ext-open-stories'); click('#ssb-appearance-btn')`);
        const colors = () => p.eval(`(() => {
            const modal = q('#ssb-modal'), style = getComputedStyle(modal);
            return [modal.dataset.theme, ...['--ssb-bg', '--ssb-accent'].map(k => style.getPropertyValue(k).trim()),
                all('[data-preset-bg]').length, all('[data-preset-accent]').length];
        })()`);
        assert.deepEqual(await colors(), ['journal-dark', '#473326', '#ffce80', 7, 6]);
        assert.ok(await p.eval(`!q('[data-preset-bg="#151413"],[data-preset-accent="#c88d86"]')`));
        assert.deepEqual(await p.eval("[val('#ssb-opt-theme-bg-picker'),val('#ssb-opt-custom-accent')]"), ['#473326', '#ffce80']);
        await p.eval(`click('[data-preset-bg="#191817"]');click('[data-preset-accent="#cbb382"]')`);
        assert.deepEqual(await colors(), ['journal-dark', '#191817', '#cbb382', 7, 6]);
        await p.eval("val('#ssb-opt-theme-bg-picker','#151413');val('#ssb-opt-custom-accent','#c88d86')");
        assert.deepEqual(await colors(), ['journal-dark', '#151413', '#c88d86', 7, 6]);
        await p.eval("click('#ssb-reset-theme-bg');click('#ssb-reset-accent');click('#ssb-pop-close-btn');click('#ssb-daynight-btn')");
        assert.deepEqual(await colors(), ['journal-light', '#fbf4e1', '#895114', 10, 6]);
        assert.deepEqual(p.errors, []);
        await p.close();
    });

    await t.test('跟随酒馆明暗、强调色和自定义字体，不向页面根写入插件配色',async()=>{
        const p=await b.open('themed',390);
        await p.wait(ready);
        await p.eval(`window.theme=(bg,fg,accent)=>{
            const root=document.documentElement.style;
            root.setProperty('--SmartThemeChatTintColor',bg);
            root.setProperty('--SmartThemeBodyColor',fg);
            root.setProperty('--SmartThemeQuoteColor',accent);
            root.setProperty('--mainFontFamily','"Testing Font",serif');
        };
        window.sample=()=>[q('#ssb-modal').dataset.theme,q('#ssb-modal').dataset.mode,
            getComputedStyle(q('#ssb-modal')).getPropertyValue('--ssb-accent'),
            getComputedStyle(q('#ssb-modal')).getPropertyValue('--ssb-bg'),
            getComputedStyle(q('#ssb-prompt-query')).fontFamily.includes('Testing Font'),
            getComputedStyle(document.documentElement).getPropertyValue('--ssb-accent')];
        theme('#f6fafc','#212336','#185436');click('#ssb-ext-open-prompts')`);
        assert.deepEqual(await p.eval('sample()'),['follow-st','light','rgb(24, 84, 54)','rgb(246, 250, 252)',true,'']);
        await p.eval("theme('#161b12','#efebf4','#aadcde');tab('regex')");
        assert.deepEqual(await p.eval('sample()'),['follow-st','dark','rgb(170, 220, 222)','rgb(22, 27, 18)',true,'']);
        assert.deepEqual(p.errors,[]);
        await p.close();
    });

    await t.test('130 篇先显示 60 篇，跨筛选全选和导出使用全部结果，元数据搜索不取正文',async()=>{
        const p=await b.open('many',360);
        const stories=Array.from({length:130},(_,i)=>({id:'entry'+i,character:i%2?'桃树':'梨树',
            timestamp:i+100,title:'长篇 '+i,content:'正文'.repeat(230),promptText:i===90?'独有关键词':''}));
        await importBackup(p,{stories});
        assert.equal(await p.eval("all('.item33').length"),60);
        const before=b.requests.length;
        await p.eval("click('#ssb-more-stories')");
        assert.equal(await p.eval("all('.item33').length"),120);
        await p.eval("click('#more33');click('#batch33');click('#find33');val('#ssb-search-input','桃树');click('#ssb-batch-all')");
        assert.equal(await p.eval("q('#ssb-batch-count').textContent"),'已选 65 篇');
        await p.eval("val('#ssb-search-input','梨树');click('#ssb-batch-all')");
        assert.equal(await p.eval("q('#ssb-batch-count').textContent"),'已选 130 篇（含筛选外 65 篇）');
        await checkLayout(p,'#ssb-batch-bar','#ssb-batch-del','#more33');
        await p.eval("click('#ssb-batch-export')");
        assert.equal(await p.eval("all('#ssb-exp-story-list input:checked').length"),130);
        await p.eval(escape);
        assert.ok(await p.eval("!visible('#ssb-export-backdrop') && visible('#ssb-batch-all')"));
        await p.eval("click('#ssb-batch-all');val('#ssb-search-input','桃树')");
        assert.equal(await p.eval("all('.ssb-batch-chk:checked').length"),60);
        await p.eval("click('#more33');val('#ssb-search-input','独有关键词')");
        await settle();
        assert.equal(await p.eval("all('.item33').length"),0);
        assert.equal(b.requests.slice(before).filter(r=>r.method==='GET'&&r.name?.includes('-body-')).length,0);
        await p.eval("click('#ssb-full-text')");
        await p.wait("!q('.ssb-search-progress')&&!!q('.item33')");
        assert.deepEqual(await p.eval("all('.item33').map(el=>el.dataset.book)"),['entry90']);
        assert.deepEqual(p.errors,[]);
        await p.close();
    });

    await t.test('正则导入校验、搜索和切换规则保留草稿，详情按全局顺序操作',async()=>{
        const p=await b.open('rule',390);
        await p.wait(ready);
        await p.eval("click('#ssb-ext-open-regex');click('#ssb-rx-open-import');val('#ssb-rx-import-newgrp','新组');val('#ssb-rx-paste-input','{');click('#ssb-rx-paste-import-btn')");
        assert.ok(await p.eval("!cfg.regexGroups.some(g=>g.name==='新组') && visible('#ssb-rx-import-backdrop')"));
        const input=[1,2].map(i=>({scriptName:'替换规则'+i,findRegex:'/abc/gi',replaceString:'正文'+i,tags:['测试标签','带，标点']}));
        const paste="val('#ssb-rx-paste-input',"+JSON.stringify(JSON.stringify(input))+");click('#ssb-rx-paste-import-btn')";
        await p.eval(paste);
        await p.eval("click('#ssb-rx-open-import');val('#ssb-rx-import-newgrp','新组');"+paste);
        assert.equal(await p.eval("cfg.regexRules.filter(r=>r.pattern==='abc').length"),2);
        await p.eval("val('#ssb-rx-query','测试标签');click('.ssb-rx-rule-item [data-act=expand]')");
        assert.ok(await p.eval("all('.ssb-rx-rule-item').length===2&&visible('.ssb-rx-extra')"));
        await p.eval("click('.ssb-rx-rule-item [data-act=down]')");
        assert.equal(await p.eval("cfg.regexRules.at(-1).replaceString"),'正文1');
        await p.eval("click('.ssb-rx-rule-item [data-act=edit]');val('#ssb-rx-name','保留草稿');val('#ssb-rx-group-select',cfg.regexGroups[0].id);val('#ssb-rx-query','空结果');val('#ssb-rx-query','abc')");
        await p.eval("window.confirmResult=false;all('.ssb-rx-rule-item [data-act=edit]')[1].click();window.confirmResult=true");
        assert.ok(await p.eval("q('#ssb-rx-name').value==='保留草稿'&&q('#ssb-rx-group-select').value===cfg.regexGroups[0].id"));
        await p.eval("click('#ssb-rx-save-btn')");
        assert.deepEqual(await p.eval("cfg.regexRules.find(r=>r.name==='保留草稿')?.tags"),['测试标签','带，标点']);
        assert.deepEqual(p.errors,[]);
        await p.close();
    });
});
