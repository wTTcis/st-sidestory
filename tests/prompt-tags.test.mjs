import test from 'node:test';
import assert from 'node:assert/strict';
import { changeTags, filterPrompts, tagsOf, tagStats } from '../prompt-tags.js';

const a = { title: 'ＡＢＣ　风景', content: '冬日', tags: ['Blue Sky', '海', '海'] };
const b = { title: 'abc', content: '春日', tags: '海；春，Blue' };
const c = { title: 'abc', tags: [null, 5, '  '] };
const rows = [a, b, null, 2, c];

test('文本分隔，数组保留每项中的标点和内部空格，兼容旧格式', () => {
    assert.deepEqual(tagsOf(' 春，夏,秋、冬; 风 雪；冬\r\n天 \n'), ['春', '夏', '秋', '冬', '风 雪', '天']);
    assert.deepEqual(tagsOf([' A B ', 'A B', 'a b', 'C，D', 7, null, {}, '']), ['A B', 'a b', 'C，D']);
    assert.deepEqual(tagsOf(null), []);
});

test('搜索跨标题、正文、标签分词，按 NFKC 忽略大小写，筛选按精确标签名', () => {
    assert.equal(filterPrompts(rows, { query: 'abc　冬 日  ｓＫｙ' })[0], a);
    assert.deepEqual(filterPrompts(rows, { query: '冬 春' }), []);
    assert.deepEqual(filterPrompts(rows, { query: 'abc', tags: ['海', '春'], match: 'all' }), [b]);
    assert.deepEqual(filterPrompts(rows, { tags: '海,春', match: 'any' }), [a, b]);
    assert.deepEqual(filterPrompts(rows, { tags: ['blue sky'] }), []);
    assert.deepEqual(filterPrompts(rows, { untagged: true, query: 'Ａ' }), [c]);
    assert.deepEqual(filterPrompts(rows, { untagged: true, query: '冬' }), []);
    assert.deepEqual(filterPrompts(undefined), []);
});

test('多个库合并统计，重复标签按每条记录计一次', () => {
    assert.deepEqual(tagStats([a, null], [{ tags: ['海', 'A'] }]), [
        { name: '海', count: 2 }, { name: 'A', count: 1 }, { name: 'Blue Sky', count: 1 },
    ]);
});

test('批量改动仅返回有变化的原对象，保留标签内部空格，不改写输入', () => {
    const before = structuredClone(rows);
    const added = changeTags(rows, { action: 'add', tags: '海，冬' });
    assert.equal(added[0].item, a);
    assert.deepEqual(added[0].tags, ['Blue Sky', '海', '冬']);
    assert.deepEqual(changeTags(rows, { action: 'remove', tags: ['Blue'] }), [{ item: b, tags: ['海', '春'] }]);
    assert.deepEqual(changeTags(rows, { action: 'replace', tags: [] }), [{ item: a, tags: [] }, { item: b, tags: [] }]);
    assert.deepEqual(changeTags(rows, { action: 'replace' }), []);
    assert.deepEqual(changeTags(rows, { action: 'rename', from: ' Blue Sky ', to: '海' }), [{ item: a, tags: ['海'] }]);
    assert.deepEqual(changeTags(rows, { action: 'rename', from: 'blue', to: '海' }), []);
    assert.deepEqual(changeTags(rows, { action: 'rename', from: '海', to: ' ' }), []);
    assert.deepEqual(rows, before);
});

test('批量修改后筛选使用新标签，合并和移除跨库更新并保留所有记录', () => {
    const first = { id: 'p1', title: '第一条', content: '甲', tags: ['待整理', '雨，雪'] };
    const second = { id: 'p2', title: '第二条', content: '乙', tags: ['雨，雪'] };
    const template = { id: 't1', title: '模板', content: '丙', tags: ['待整理', '雨，雪'] };
    const prompts = [first, second];
    const allRows = [...prompts, template];
    const selected = filterPrompts(prompts, { tags: ['待整理'] });
    const applyChanges = (rows, change) => {
        for (const { item, tags } of changeTags(rows, change)) item.tags = tags;
    };

    applyChanges(selected, { action: 'add', tags: ['新标签', '雨，雪'] });
    assert.deepEqual(filterPrompts(prompts, { tags: ['新标签', '雨，雪'], match: 'all' }), [first]);
    assert.deepEqual(tagStats(prompts, [template]).find(({ name }) => name === '新标签'), { name: '新标签', count: 1 });

    applyChanges(allRows, { action: 'rename', from: '待整理', to: '雨，雪' });
    assert.deepEqual(first.tags, ['雨，雪', '新标签']);
    assert.deepEqual(template.tags, ['雨，雪']);
    assert.deepEqual(filterPrompts(prompts, { tags: ['待整理'] }), []);

    applyChanges(allRows, { action: 'remove', tags: ['雨，雪'] });
    assert.deepEqual(filterPrompts(prompts, { untagged: true }), [second]);
    assert.deepEqual(tagStats(prompts, [template]), [{ name: '新标签', count: 1 }]);
    assert.deepEqual(allRows.map(({ id, content }) => [id, content]), [['p1', '甲'], ['p2', '乙'], ['t1', '丙']]);
});
