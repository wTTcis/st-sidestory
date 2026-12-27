import test from 'node:test';
import assert from 'node:assert/strict';
import { planSettings, remapTags } from '../backup-settings.js';

const prompt = { id: 'p', title: '标题', content: '正文', tags: ['甲', '乙'] };
const current = {
    templates: [], prompts: [prompt], composer: {
        prefixBlocks: [], suffixBlocks: [], draftCore: '未完成', enablePrefix: true,
    },
    tagCategories: [{ id: 'world', name: '世界', icon: '🌍', options: ['旧标签'] }],
    captureDefaultTags: ['world::旧标签'],
    regexGroups: [{ id: 'g', name: '本地', enabled: true }], regexRules: [],
    appearance: { theme: 'follow-st', fontSize: 16, localOnly: 'preserve' },
    templateOptions: { mode: 'replace', autoCapture: true },
};
const all = ['templates', 'prompts', 'blocks', 'categories', 'regex', 'options', 'draft'];

function parseRules(raw, groupId) {
    const [row] = JSON.parse(raw);
    return [{ groupId, ...row, pattern: row.pattern || row.findRegex, id: 'temporary' }];
}

function twice(data, sections = all) {
    const before = structuredClone({ current, data });
    const first = planSettings(current, data, sections, parseRules);
    assert.deepEqual({ current, data }, before);
    const snapshot = structuredClone(first.settings);
    const next = planSettings(first.settings, data, sections, parseRules);
    assert.deepEqual(next.promptIds, first.promptIds);
    assert.deepEqual(first.settings, snapshot);
    assert.deepEqual(next.settings, snapshot);
    assert.equal(next.summary, '配置无变更');
    return first;
}

test('专项草稿跟随新增、已有、冲突另存及移动版专项指令，隔离模板编号', () => {
    const data = {
        prompts: [
            { ...prompt, id: 'same', tags: ['乙', '甲'] },
            { ...prompt, id: 'fresh', title: '新增' },
            { ...prompt, id: 'p', title: '另存' },
            { ...prompt, id: 'duplicate', title: '另存' },
        ],
        templates: [
            { ...prompt, id: 'p', type: 'common' },
            { ...prompt, id: 'mobile', type: 'special', title: '移动' },
        ],
    };
    const { settings, promptIds } = twice(data);
    const newId = settings.prompts.find(row => row.title === '另存').id;
    assert.notEqual(newId, 'p');
    assert.deepEqual(promptIds, new Map([
        ['mobile', 'mobile'], ['same', 'p'], ['fresh', 'fresh'], ['p', newId], ['duplicate', newId],
    ]));
    assert.equal(twice(data, ['templates']).promptIds.size, 0);
});

test('来源重号对应多个目的时保留 null，目的有相同副本时优先精确编号', () => {
    const repeated = [{ ...prompt }, { ...prompt, title: '不同' }, { ...prompt }];
    assert.equal(twice({ prompts: repeated }).promptIds.get('p'), null);
    assert.equal(twice({ prompts: [prompt, prompt] }).promptIds.get('p'), 'p');
    const local = { ...current, prompts: [prompt, { ...prompt, id: 'other' }] };
    const data = { prompts: [prompt, { ...prompt, id: 'unknown' }] };
    const { promptIds } = planSettings(local, data, ['prompts']);
    assert.equal(promptIds.get('p'), 'p');
    assert.equal(promptIds.get('unknown'), null);
});

test('指令集按标题、正文、标签区分，忽略镜像与标签顺序，冲突另存', () => {
    const pack = {
        prompts: [
            { ...prompt, tags: ['乙', '甲'] }, { ...prompt, title: '异名' },
            { ...prompt, tags: ['别的'], createdAt: 123 }, null, { content: {} },
        ],
        templates: [{ ...prompt, type: 'common' }, { ...prompt, title: '移动版', type: 'special' }],
        fanwaiLuTemplates: [{ title: '镜像', content: '忽略' }],
        composerBlocks: { prefixBlocks: [prompt, prompt], suffixBlocks: [prompt], draftCore: '不要恢复' },
    };
    const { settings, counts } = twice(pack, ['templates', 'prompts', 'blocks']);
    assert.equal(counts.prompts, 3);
    assert.equal(counts.templates, 1);
    assert.equal(counts.blocks, 2);
    assert.equal(new Set(settings.prompts.map(p => p.id)).size, 4);
    assert.equal(settings.prompts.find(p => p.tags.includes('别的')).createdAt, 123);
    assert.equal(settings.composer.draftCore, '未完成');
    assert.deepEqual(twice(pack, ['templates']).settings.prompts, current.prompts);
    assert.deepEqual(twice(pack, ['prompts']).settings.templates, []);
});

test('移动版分类、分组重编号后，默认标签、藏书、规则指向对应分组', () => {
    const rule = { id: 'r', groupId: 'g', name: '折叠', findRegex: 'a', tags: ['甲'] };
    const pack = {
        app: 'FanwaiLu', sideStoryBoxExt: {
            tagCategories: [{ id: 'world', name: '另一世界', options: ['新标签'] }],
            captureDefaultTags: ['world::新标签'],
            regexGroups: [{ id: 'g', name: '导入', enabled: false }],
            composer: { prefixBlocks: [prompt], enablePrefix: false },
        },
        regexRules: [rule, { ...rule, tags: ['乙'] }, { ...rule, flags: 'i' }, rule],
    };
    const { settings, categoryIds, groupIds } = twice(pack);
    const cat = categoryIds.get('world');
    assert.notEqual(cat, 'world');
    assert.deepEqual(settings.captureDefaultTags, ['world::旧标签', cat + '::新标签']);
    assert.deepEqual(remapTags(['world::新::标签', 'role::人', '散签'], categoryIds), [cat + '::新::标签', 'role::人', '散签']);
    assert.deepEqual(settings.tagCategories[0], current.tagCategories[0]);
    assert.notEqual(groupIds.get('g'), 'g');
    assert.equal(settings.regexGroups[1].enabled, false);
    assert.equal(settings.regexRules.length, 3);
    assert.equal(new Set(settings.regexRules.map(r => r.id)).size, 3);
    assert.ok(settings.regexRules.every(r => r.groupId === groupIds.get('g')));
    assert.deepEqual(settings.regexRules[1].tags, ['乙']);
    assert.equal(settings.composer.enablePrefix, false);
    assert.equal(settings.composer.prefixBlocks.length, 1);
});

test('同分类补齐选项，空集保留本机值，草稿与偏好独立选择', () => {
    const pack = {
        tagCategories: [{ id: 'world', name: '世界', options: ['新', '新', {}, '旧标签'] }],
        captureDefaultTags: [], composer: { draftCore: '', enablePrefix: false, draftSuffix: 42 },
        appearance: { theme: 'liquid-light', customText: '#Aa22bb', fontSize: 17 },
        templateOptions: { mode: 'append', autoCapture: false },
    };
    const { settings } = twice(pack);
    assert.deepEqual(settings.tagCategories[0].options, ['旧标签', '新']);
    assert.deepEqual(settings.captureDefaultTags, current.captureDefaultTags);
    assert.equal(settings.composer.draftCore, '');
    assert.equal(settings.composer.enablePrefix, false);
    assert.equal(settings.composer.draftSuffix, undefined);
    assert.equal(settings.appearance.customText, '#Aa22bb');
    assert.deepEqual(settings.templateOptions, pack.templateOptions);
    assert.deepEqual(twice(pack, ['options']).settings.composer, current.composer);
    assert.deepEqual(twice(pack, ['draft']).settings.appearance, current.appearance);
    assert.deepEqual(twice(pack, []).settings, current);
    assert.deepEqual(twice({ stories: [] }).settings, current);
});

test('危险键、任意 CSS、无效类型不进入配置，保留本地扩展字段', () => {
    const pack = JSON.parse('{"appearance":{"__proto__":{"unsafe":1},"constructor":3,"fontSize":"19","theme":"constructor","customAccent":"url(x)","fontFamily":"serif;display:none","localOnly":"x"},"prompts":[{"id":"__proto__","content":"新","tags":[null,"标签",{}],"style":"bad","prototype":42}]}');
    const { settings } = twice(pack);
    assert.deepEqual(settings.appearance, current.appearance);
    const row = settings.prompts.at(-1);
    assert.notEqual(row.id, '__proto__');
    assert.deepEqual(row.tags, ['标签']);
    assert.equal(row.style, undefined);
    assert.equal(row.prototype, undefined);
    assert.equal({}.unsafe, undefined);
});

test('来源内重号且异名的正则分组无法消歧，预检仅阻止选中该分区的导入', () => {
    const pack = { regexGroups: [{ id: 'g', name: '甲' }, { id: 'g', name: '乙' }] };
    assert.throws(() => planSettings(current, pack, ['regex'], parseRules), /共用了同一编号/);
    assert.deepEqual(twice(pack, ['categories']).settings, current);
});

test('原生规则不重复解析正斜杠，保留同一表达式的不同操作、标签和启用状态', () => {
    const original = { id: 'r', groupId: 'g', name: '路径', pattern: '/path/', flags: 'gi',
        mode: 'render', enabled: true, trimStrings: ['x'], replaceString: '$1', tags: ['路径'] };
    const local = { ...current, regexRules: [original] };
    const data = { regexRules: [original, { ...original, enabled: false }, { ...original, trimStrings: [] },
        { ...original, tags: ['另一标签'] }, { ...original, replaceString: '' }] };
    const parse = raw => [{ ...JSON.parse(raw)[0], pattern: 'path' }];
    const first = planSettings(local, data, ['regex'], parse);
    assert.equal(first.counts.regex, 4);
    assert.ok(first.settings.regexRules.every(rule => rule.pattern === '/path/'));
    assert.deepEqual(planSettings(first.settings, data, ['regex'], parse).settings, first.settings);
});

test('旧备份只重置已下架的预设，新版取色器的自选值照常恢复', () => {
    const restore = appearance => twice({ appearance }, ['options']).settings.appearance;
    const bg = restore({ customThemeBg: '#151413', customAccent: '#cbb382', customBg: '#151413' });
    assert.equal(bg.customThemeBg, '');
    assert.equal(bg.customAccent, '#cbb382');
    assert.equal(bg.customBg, '#151413');
    const accent = restore({ customThemeBg: '#191817', customAccent: '#C88D86' });
    assert.equal(accent.customThemeBg, '#191817');
    assert.equal(accent.customAccent, '');
    const picked = restore({ paletteRevision: 2, customThemeBg: '#151413', customAccent: '#c88d86' });
    assert.equal(picked.customThemeBg, '#151413');
    assert.equal(picked.customAccent, '#c88d86');
});

test('动态主题、布尔偏好及外观控件有效范围', () => {
    const appearance = { theme: 'ink35-dark', lastDarkTheme: 'forest35-dark', lastLightTheme: 'forest35-light',
        return34: 'ink35-light', autoRead: false, exportKeepPalette: true, fullTextSearch: false,
        fontSize: 24, lineHeight: 2.4, paragraphGap: 4, sheetMaxWidth: 1200, floatOpacity: 0.4 };
    const templateOptions = { confirmReplace: false };
    const { settings } = twice({ appearance, templateOptions }, ['options']);
    assert.deepEqual(settings.appearance, { ...current.appearance, ...appearance });
    assert.equal(settings.templateOptions.confirmReplace, false);
    const invalid = { fontSize: 25, lineHeight: 1.39, paragraphGap: 29, sheetMaxWidth: 479, floatOpacity: 0.39,
        theme: 'forest35-test', autoRead: 1, exportKeepPalette: 'true', fullTextSearch: {} };
    assert.deepEqual(twice({ appearance: invalid, templateOptions: { confirmReplace: 1 } }).settings, current);
});

test('移动端专项指令保留原有字段、时间与字符串标签', () => {
    const mobile = { id: 'mobile-1', title: '短篇', type: 'special', content: '正文', createdAt: 1234567,
        updatedAt: 2345678, tags: '校园 日常；春', favorite: true, description: '说明' };
    const { settings } = twice({ app: 'FanwaiLu', templates: [mobile] });
    assert.deepEqual(settings.prompts.at(-1), { ...mobile, tags: ['校园 日常', '春'] });
});
