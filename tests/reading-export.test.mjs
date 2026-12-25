import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReadingHtml } from '../reading-export.js';
import { startBrowser } from './browser-fixture.mjs';

const helpers = {
    plainBody: story => story.content,
    meta: story => story.character,
    appearance: {},
};

test('纯文本离线文档按传入顺序生成独立且完整的目录与篇首篇尾导航', () => {
    const stories = [
        { id: 'same', title: '同名', character: '乙', content: '乙的正文' },
        { id: 'same', title: '同名', character: '甲', content: '甲的正文' },
        { id: 'same', title: '末篇', character: '丙', content: '丙的正文' },
    ];
    const html = buildReadingHtml(stories, '选中合集', {}, helpers);
    const ids = Array.from(html.matchAll(/<article[^>]*\bid="([^"]+)"/g), match => match[1]);
    assert.deepEqual(ids, ['reading-entry-1', 'reading-entry-2', 'reading-entry-3']);
    assert.ok(html.indexOf('乙的正文') < html.indexOf('甲的正文'));
    assert.ok(html.indexOf('甲的正文') < html.indexOf('丙的正文'));
    assert.match(html, /<a href="#reading-entry-1">同名<span class="reading-meta">乙/);
    assert.match(html, /<a href="#reading-entry-2">同名<span class="reading-meta">甲/);

    const navTargets = [
        ['reading-contents', 'reading-entry-2'],
        ['reading-entry-1', 'reading-contents', 'reading-entry-3'],
        ['reading-entry-2', 'reading-contents'],
    ];
    Array.from(html.matchAll(/<article\b[\s\S]*?<\/article>/g)).forEach(([article], index) => {
        const navigations = Array.from(article.matchAll(/<nav\b[^>]*>(.*?)<\/nav>/g), match => match[1]);
        const targets = nav => Array.from(nav.matchAll(/href="#([^"]+)"/g), match => match[1]);
        assert.deepEqual(navigations.map(targets), [navTargets[index], navTargets[index]]);
    });
});

test('单篇导出转义标题、元数据、指令和原文，并尊重指令与排版选项', () => {
    const stories = [{
        title: '</h2><script>标题</script>',
        character: '<svg onload=metacode()>角色</svg>',
        model: '<model>',
        content: '完整正文\r\n<详情>&一行\r\n\r\n下一段',
        promptTitle: '作者的"提示"',
        promptText: '甲\n<img src=x onerror=promptcode()>乙',
    }];
    const settings = {
        ...helpers,
        appearance: { fontFamily: 'kaiti', fontSize: 24, lineHeight: 2, paragraphGap: 16, showModelColophon: false },
    };
    const html = buildReadingHtml(stories, '</title>合集', { includePrompt: true, indent: true }, settings);
    assert.match(html, /<title>&lt;\/title&gt;合集<\/title>/);
    assert.match(html, /&lt;\/h2&gt;&lt;script&gt;标题&lt;\/script&gt;/);
    assert.match(html, /&lt;svg onload=metacode\(\)&gt;角色&lt;\/svg&gt;/);
    assert.match(html, /查看番外指令 · 作者的&quot;提示&quot;<\/summary><pre>\n甲\n&lt;img src=x onerror=promptcode\(\)&gt;乙/);
    assert.match(html, /<p>完整正文<\/p>\n<p>&lt;详情&gt;&amp;一行<\/p>\n<p>下一段<\/p>/);
    assert.match(html, /font: 1\.5rem\/2 "LXGW WenKai"/);
    assert.match(html, /\.reading-body > p \{ text-indent: 2em; \}/);
    assert.doesNotMatch(html, /<script|<img|<svg|>上一篇|>下一篇|执笔模型：/);

    const clean = buildReadingHtml(stories, '书页', { cleanFolded: true }, {
        ...helpers,
        plainBody: () => '精简后正文',
    });
    assert.match(clean, /<p>精简后正文<\/p>/);
    assert.doesNotMatch(clean, /查看番外指令|作者的|完整正文/);
});

test('默认提供系统明暗模式，快照与排版字段仅接受受限值', () => {
    const html = buildReadingHtml([], '空合集', {}, helpers);
    assert.match(html, /color-scheme: light dark/);
    assert.match(html, /@media \(prefers-color-scheme: dark\)/);
    assert.match(html, /default-src 'none'/);
    assert.match(html, /width=device-width, initial-scale=1/);

    const snapshot = buildReadingHtml([], '快照', {}, {
        ...helpers,
        palette: { bg: '#1a2', text: 'rgba(251, 252, 253, 1)', accent: 'rgb(23 24 25)' },
    });
    assert.match(snapshot, /--paper: rgb\(17, 170, 34\); --text: rgb\(251, 252, 253\); --accent: rgb\(23, 24, 25\)/);

    const unsafe = '</style><script>CSS_INJECTION</script>';
    const invalid = buildReadingHtml([], '无效设置', {}, {
        ...helpers,
        palette: { bg: unsafe, text: '#fff', accent: '#eee' },
        appearance: {
            fontFamily: '__proto__', fontSize: unsafe, lineHeight: Infinity,
            paragraphGap: ' ', sheetMaxWidth: 5000,
        },
    });
    assert.match(invalid, /width: min\(1200px, 100%\)/);
    assert.match(invalid, /font: 1rem\/1\.9 system-ui/);
    assert.doesNotMatch(invalid, /CSS_INJECTION|\[object Object\]/);
});

test('本机浏览器保留正则卡片与折叠内容并可通过导出的链接离线阅读', async t => {
    const mock = await startBrowser();
    t.after(() => mock.close());
    const page = await mock.open('离线导出测试', 320, 660);
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jcwoAAAAASUVORK5CYII=';
    const remote = 'https://offline-export.invalid/resource';
    const card = `
        <p>${'很长的正文，'.repeat(300)}</p>
        <div id="reading-contents" class="ssb-html-island reading-links">
            <style>@import url(${remote}); body { display:none }</style>
            <script>window.cardRan = true</script>
            <iframe src="${remote}" srcdoc="<script>window.frameRan = true</script>"></iframe>
            <a href="#reading-entry-2" id="reading-entry-2" name="reading-entry-1" onclick="window.linkRan=true">失效外链的文字</a>
            <img src="${remote}" alt="未嵌入的图" onerror="window.imageRan=true">
            <img src="${png}" srcset="${remote} 2x" alt="内嵌图" onload="window.imageRan=true">
            <img src="data:image/svg+xml;base64,PHN2Zz4=" alt="SVG 图">
            <p style="background-image:url(${remote});position:fixed;text-align:center;font-weight:bold">保留基本对齐</p>
            <table><caption>名簿</caption><tr><th scope="col" colspan="2">人名</th></tr><tr><td>甲</td><td>乙</td></tr></table>
            <details class="ssb-regex-fold" name="reading-entry-1"><summary>折叠摘要</summary><pre>\n\n首行换行仍保留</pre></details>
            <details open><summary>普通卡片</summary><div><strong>卡片正文</strong></div></details>
            <svg><title>矢量图标题</title><foreignObject><p onclick="window.svgRan=true">外来节点</p></foreignObject></svg>
        </div>`;
    const documents = await page.eval(`(async () => {
        const { buildReadingHtml } = await import('/reading-export.js');
        const stories = ${JSON.stringify([{ title: '同名', character: '甲' }, { title: '同名', character: '乙' }])};
        const helpers = {
            renderBody: story => story.character === '甲' ? ${JSON.stringify(card)} : '<p>第二篇。</p>',
            plainBody: () => { throw new Error('Unexpected plain rendering'); },
            meta: story => story.character,
        };
        return [false, true].map(cleanFolded => buildReadingHtml(stories, '测试书页', { keepRegexRender: true, cleanFolded }, helpers));
    })()`);
    const [complete, cleaned] = documents;
    assert.match(complete, /<details class="ssb-regex-fold"><summary>折叠摘要<\/summary><pre>\n\n首行换行仍保留/);
    assert.match(cleaned, /<details open><summary>普通卡片<\/summary>/);
    assert.doesNotMatch(cleaned, /折叠摘要|首行换行仍保留/);
    assert.match(complete, /<div class="ssb-html-island">/);
    assert.match(complete, /<p style="text-align:center;font-weight:bold">保留基本对齐<\/p>/);
    assert.match(complete, /<th colspan="2" scope="col">人名<\/th>/);
    assert.match(complete, /失效外链的文字\s+未嵌入的图/);
    assert.match(complete, /<img src="data:image\/png;base64,[^"]+" alt="内嵌图" loading="lazy">/);
    assert.match(complete, /矢量图标题/);
    assert.doesNotMatch(complete, /offline-export\.invalid|<script|<iframe|<svg|@import|srcset=|\bon\w+=|position:fixed|window\.\w+Ran|外来节点/);

    await page.eval(`document.open(); document.write(${JSON.stringify(complete)}); document.close(); true`);
    assert.equal(await page.eval('document.querySelectorAll("#reading-contents").length'), 1);
    assert.equal(await page.eval('document.documentElement.scrollWidth <= window.innerWidth'), true);
    await page.eval('document.querySelector(".reading-toc li:first-child a").click()');
    await page.wait('location.hash === "#reading-entry-1"');
    await page.eval('document.querySelector("#reading-entry-1 .reading-links a:last-child").click()');
    await page.wait('location.hash === "#reading-entry-2"');
    await page.eval('document.querySelector("#reading-entry-2 .reading-links a:last-child").click()');
    await page.wait('location.hash === "#reading-contents"');
    await page.eval('document.querySelector(".ssb-regex-fold summary").click()');
    assert.equal(await page.eval('document.querySelector(".ssb-regex-fold").open'), true);
    await page.resize(768, 1024);
    assert.equal(await page.eval('document.documentElement.scrollWidth <= window.innerWidth'), true);
    assert.ok(mock.requests.every(request => !String(request.path).includes('offline-export.invalid')));
});
