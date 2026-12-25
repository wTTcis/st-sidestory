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
