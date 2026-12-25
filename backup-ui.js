import { backupSections } from './backup.js';

// The same chooser is used for import and export. Selection is by array
// position, since two incoming records can legitimately share the same ID.
export function chooseBackup(root, settings, records, defaults, submit, cancel) {
    root.replaceChildren();
    root.hidden = false;
    const picked = new Set(defaults);
    const pools = { stories: records, prompts: settings.prompts, templates: settings.templates, regex: settings.regexRules };
    const readers = {};
    const sections = new Map();
    const element = (tag, parent, text, klass) => {
        const el = document.createElement(tag);
        if (text) el.textContent = text;
        if (klass) el.className = klass;
        if (tag === 'button') el.type = 'button';
        parent.append(el);
        return el;
    };
    const button = (parent, text, click) => {
        const el = element('button', parent, text, 'ssb-btn ssb-btn-sm');
        el.onclick = click;
        return el;
    };
    const actions = element('div', root, '', 'ssb-tool-row');
    button(actions, '全选', () => sections.forEach(s => s(true)));
    button(actions, '清空选择', () => sections.forEach(s => s(false)));
    for (const [name, label] of Object.entries(backupSections)) {
        const rows = pools[name] || [];
        const available = rows.length || (name === 'regex' && settings.regexGroups?.length)
            || (name === 'categories' && settings.tagCategories) || (name === 'options' && (settings.templateOptions || settings.appearance))
            || (name === 'device' && settings.device) || (name === 'blocks' && (settings.composer?.prefixBlocks || settings.composer?.suffixBlocks))
            || (name === 'draft' && typeof settings.composer?.draftCore === 'string');
        if (!available) { picked.delete(name); continue; }
        const bar = element('div', root, '', 'ssb-bk-row');
        const title = element('label', bar, '', 'ssb-data-option');
        const toggle = element('input', title);
        toggle.type = 'checkbox';
        toggle.dataset.section = name;
        toggle.checked = picked.has(name);
        element('span', title, label);
        const set = active => {
            toggle.checked = active;
            if (active) picked.add(name);
            else picked.delete(name);
        };
        toggle.onchange = () => set(toggle.checked);
        sections.set(name, set);
        if (!rows.length) continue;
        let selection = new Set(rows.keys());
        const count = element('span', bar);
        const panel = element('div', root, '', 'ssb-bk-rows');
        panel.hidden = true;
        const update = () => { count.textContent = selection.size + '/' + rows.length; };
        update();
        readers[name] = () => rows.filter((_, i) => selection.has(i));
        const needle = element('input', panel, '', 'ssb-input');
        needle.type = 'search';
        needle.placeholder = '筛选' + label;
        needle.setAttribute('aria-label', needle.placeholder);
        const commands = element('div', panel, '', 'ssb-tool-row');
        const list = element('div', panel, '', 'ssb-bk-list');
        let page = 0, indices;
        const pager = element('div', panel, '', 'ssb-tool-row');
        const prev = button(pager, '上一页', () => { page--; render(); });
        const stats = element('span', pager);
        const next = button(pager, '下一页', () => { page++; render(); });
        const size = 50;
        const render = () => {
            list.replaceChildren();
            const query = needle.value.trim().toLowerCase();
            indices = [...rows.keys()].filter(i => !query ||
                [rows[i].title, rows[i].character, rows[i].name, rows[i].tags].join(' ').toLowerCase().includes(query));
            for (const i of indices.slice(page * size, (page + 1) * size)) {
                const row = rows[i];
                const label = element('label', list, '', 'ssb-data-option');
                const box = element('input', label);
                box.type = 'checkbox';
                box.checked = selection.has(i);
                box.onchange = () => {
                    if (box.checked) selection.add(i);
                    else selection.delete(i);
                    set(selection.size > 0);
                    update();
                };
                element('span', label, [row.title || row.name || '未命名', row.character, row.createdAt].filter(Boolean).join(' · '));
            }
            prev.disabled = !page;
            next.disabled = (page + 1) * size >= indices.length;
            stats.textContent = indices.length ? (page + 1) + ' / ' + Math.ceil(indices.length / size) : '没有匹配项';
            list.scrollTop = 0;
        };
        const pick = value => {
            for (const i of indices) value ? selection.add(i) : selection.delete(i);
            set(selection.size > 0);
            update();
            render();
        };
        button(commands, '选中匹配', () => pick(true));
        button(commands, '取消匹配', () => pick(false));
        const edit = button(bar, '选择条目', () => {
            panel.hidden = !panel.hidden;
            edit.textContent = panel.hidden ? '选择条目' : '收起';
            if (!panel.hidden) render();
        });
        needle.oninput = () => { page = 0; render(); };
        const reset = value => {
            selection = value ? new Set(rows.keys()) : new Set();
            set(value);
            update();
            if (!panel.hidden) render();
        };
        sections.set(name, reset);
        toggle.onchange = () => reset(toggle.checked);
    }
    const foot = element('div', root, '', 'ssb-tool-row');
    button(foot, '取消', cancel);
    for (const [label, fn] of Object.entries(submit)) button(foot, label, () => {
        if (!picked.size) { stats.textContent = '请至少选择一项'; return; }
        const pool = name => picked.has(name) ? readers[name]?.() || [] : [];
        const cfg = { ...settings, prompts: pool('prompts'), templates: pool('templates'), regexRules: pool('regex') };
        fn([...picked], cfg, pool('stories'));
    }).classList.add('ssb-btn-primary');
    const stats = element('div', root, '选中的番外包含关联指令原文、书签、封面和标签。仅恢复来自可信来源的正则。', 'ssb-data-note');
}
