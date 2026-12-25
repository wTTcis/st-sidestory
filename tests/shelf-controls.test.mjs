import test from 'node:test';
import assert from 'node:assert/strict';
import { startBrowser } from './browser-fixture.mjs';
import { exampleStories, importBackup, ready, settle } from './workflows.mjs';

test('书架布局、阅读标记与标签操作', async t => {
    const b = await startBrowser({ hasList: true });
    t.after(() => b.close());
    const p = await b.open('shelf', 390, 844);
    const stories = exampleStories.map(s => s.id === 'book2' ? { ...s, scrollProgress: 1 } : s);
    await importBackup(p, { stories });
    await p.eval(`window.layout = mode => {
        click('#more33');
        click('#layout-toggle');
        click('[data-layout="' + mode + '"]');
    }`);

    await t.test('三种布局的首行位置一致，菜单、进度和筛选入口均可操作', async () => {
        for (const width of [320, 390, 580]) {
            await p.resize(width, 844);
            const positions = [];
            for (const mode of ['grid', 'list', 'compact']) {
                await p.eval("layout('" + mode + "')");
                await settle();
                const row = await p.eval(`(() => {
                    const [x,y,w,h] = rect('.hero33');
                    return [x,y,w,h,rect('.bar33')[1] - y - h,rect('.item33')[1]];
                })()`);
                positions.push(row);
                assert.equal(row[4], 8);
                assert.ok(await p.eval("!q('.tags33') && visible('.item33 [data-qact=tag]') && visible('.item33 button.shelf-progress')"));
                if (mode === 'list') assert.ok(await p.eval("visible('.illustrated') && !!q('.illustrated svg')"));
            }
            assert.deepEqual(positions[1], positions[0]);
            assert.deepEqual(positions[2], positions[0]);
        }
        await p.resize(390, 844);
        for (const mode of ['grid', 'list', 'compact']) {
            await p.eval("layout('" + mode + "');click('[data-book=book2] .shelf-progress');click('[data-read-action=read]')");
            await p.wait("q('[data-book=book2]').dataset.read==='read' && !q('#vbox')");
            await p.eval("click('[data-book=book2] .more-action');click('#ssb-toggle-read')");
            await p.wait("q('[data-book=book2]').dataset.read==='unread' && !q('#vbox')");
            assert.equal(await p.eval("q('[data-book=book2] .shelf-progress').textContent"), '100%');
        }
        const cold = await b.open('shelf');
        await cold.wait(ready);
        await cold.eval("click('#ssb-ext-open-stories')");
        await cold.wait("q('[data-book=book2]')?.dataset.read==='unread'");
        await cold.close();
    });

    await t.test('自定义排序与设置，标签多选、重置、新建和 Emoji', async () => {
        await p.eval(`click('[data-picker-for=sort33]');all('.ssb-picker-opt')[3].click()`);
        assert.equal(await p.eval("q('[data-picker-for=sort33]').textContent.trim()"), '字数最多');
        await p.eval(`click('#more33');v('settings');click('[data-picker-for=lines34]');all('.ssb-picker-opt')[2].click()`);
        assert.ok(await p.eval("visible('#vbox')&&val('#lines34')==='2'"));
        await p.eval(`click('[data-p33=noBanner]')`);
        assert.equal(await p.eval("visible('.hero33')"), false);
        await p.eval(`click('[data-p33=noBanner]');v('close');click('#find33');click('#ssb-filter-trigger')`);
        assert.ok(await p.eval("!/[📑🌍✒🏷]/u.test(q('.d-filter').innerText)"));
        await p.eval(`click('.d-head button');val('.d-add input','🍵闲谈');click('.d-add [type=submit]')`);
        assert.ok(await p.eval("cfg.tagCategories.some(c=>c.options.includes('🍵闲谈'))"));
        await p.eval(`click('#ssb-filter-clear-all');click('[data-fkey="role::小红"]');click('[data-fkey="type::测试"]');click('[data-logic=AND]');click('#ssb-filter-apply')`);
        assert.deepEqual(await p.eval("all('.item33').map(e=>e.dataset.book)"), ['book3']);
        await p.eval("click('#ssb-filter-trigger');click('[data-logic=OR]');click('#ssb-filter-apply')");
        assert.equal(await p.eval("all('.item33').length"), 3);
        await p.eval("click('#ssb-filter-trigger');click('#ssb-filter-clear-all');click('#ssb-filter-apply');click('#end33')");
    });

    await t.test('写入失败提示待存，重试并校验成功后移除横幅', async () => {
        await p.eval(`window.savedFetch=window.fetch;
            window.fetch=(url,...args)=>url==='/api/files/upload'
                ? Promise.resolve(new Response('offline',{status:503})) : savedFetch(url,...args);
            click('[data-book=book1] .shelf-progress');click('[data-read-action=read]')`);
        await p.wait("q('#ssb-storage-hint').innerText.includes('1 项尚未保存')");
        await p.eval("window.fetch=savedFetch;v('close');click('#ssb-storage-hint')");
        await p.wait("visible('#ssb-retry')&&!q('#ssb-retry').disabled");
        await p.eval("click('#ssb-retry')");
        await p.wait("!q('#ssb-refresh').disabled && !visible('#ssb-pending-zone')");
        await p.eval("click('#ssb-restore-close')");
        assert.ok(await p.eval("!visible('#ssb-storage-hint')&&q('[data-book=book1]').dataset.read==='read'"));
    });

    await t.test('卡片快速编辑标签，取消不修改，保存更新筛选，原正文不变', async () => {
        await p.eval(`cfg.prompts[0].tags=[];cfg.prompts[1].tags=['雨，雪'];tab('prompts')`);
        const body = await p.eval('cfg.prompts[0].content');
        await p.eval(`click('.quick-tags');click('.d-choices button');click('.d-edit .cancel')`);
        assert.deepEqual(await p.eval('cfg.prompts[0].tags'), []);
        await p.eval(`click('[data-v=pmore]');v('fasttags');click('.d-choices button');val('.d-add input','🌙夜晚');click('.d-add button');click('.d-edit .save')`);
        assert.deepEqual(await p.eval('cfg.prompts[0].tags'), ['雨，雪', '🌙夜晚']);
        await p.eval(`click('#ssb-prompt-filter');click('[data-picker-for=ssb-tag-mode]');all('.ssb-picker-opt')[1].click();
            click('#ssb-tag-list button');all('#ssb-tag-list button')[1].click();click('#ssb-tag-apply')`);
        assert.equal(await p.eval("all('.ssb-prompt-lib-card').length"), 1);
        await p.eval(`click('.quick-tags');all('.d-picked button')[1].click();click('.d-edit .save')`);
        assert.deepEqual(await p.eval('cfg.prompts[0].tags'), ['雨，雪']);
        assert.equal(await p.eval("all('.ssb-prompt-lib-card').length"), 2);
        assert.equal(await p.eval('cfg.prompts[0].content'), body);
    });
    assert.deepEqual(p.errors, []);
});
