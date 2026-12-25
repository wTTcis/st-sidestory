import { changeTags, tagsOf, tagStats } from './prompt-tags.js';

export function normalizeFilter(raw = {}) {
    return {
        query: typeof raw?.query === 'string' ? raw.query : '',
        tags: tagsOf(raw?.tags ?? raw?.tag), match: raw?.match === 'all' ? 'all' : 'any',
        untagged: raw?.untagged === true,
    };
}

export function editPromptFilters({ config, filter, dialog, close, notify, save, apply, bindMode }) {
    const next = normalizeFilter(filter);
    const rows = [...config.prompts, ...config.templates];
    const modal = dialog('指令与模板标签', `
        <div class="ssb-tag-tools">
            <input class="ssb-input" type="search" placeholder="搜索标签" aria-label="搜索标签" id="ssb-tag-query">
            <div class="v-row"><select class="ssb-select" id="ssb-tag-mode" aria-label="标签匹配">
                <option value="any">任一标签</option><option value="all">同时包含</option>
                <option value="none">无标签</option>
            </select><button type="button" class="ssb-btn" id="ssb-manage-tags">管理</button></div>
            <div id="ssb-tag-list"></div>
            <div id="ssb-tag-editor" hidden>
                <div class="v-label"></div><input id="ssb-tag-target" class="ssb-input" placeholder="新名称，输入已有名称即可合并">
                <div class="v-row"><button class="ssb-btn" id="ssb-tag-rename">改名或合并</button>
                <button class="ssb-btn ssb-btn-danger" id="ssb-tag-remove">移除标签</button></div>
            </div>
            <div class="ssb-data-note">在指令卡片上可直接改标签。管理标签会同时更新指令与模板，组合积木保持独立。</div>
            <div class="v-row"><button class="ssb-btn" id="ssb-tag-clear">清空标签筛选</button>
            <button class="ssb-btn ssb-btn-primary" id="ssb-tag-apply">应用</button></div>
        </div>`);
    const root = modal[0];
    const get = selector => root.querySelector(selector);
    const mode = get('#ssb-tag-mode');
    const editor = get('#ssb-tag-editor');
    const query = get('#ssb-tag-query');
    const list = get('#ssb-tag-list');
    let managing = false, active = '';
    const stats = tagStats(rows);
    mode.value = next.untagged ? 'none' : next.match;
    function refresh() {
        list.replaceChildren();
        const needle = query.value.trim().toLowerCase();
        for (const { name, count } of stats) {
            if (needle && !name.toLowerCase().includes(needle)) continue;
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = name + ' · ' + count;
            b.className = 'ssb-btn ssb-btn-sm';
            b.setAttribute('aria-pressed', String(managing ? active === name : next.tags.includes(name)));
            b.onclick = () => {
                if (managing) {
                    active = name;
                    editor.hidden = false;
                    editor.querySelector('.v-label').textContent = '已选「' + name + '」 · 影响 ' + count + ' 条';
                    get('#ssb-tag-target').value = name;
                } else {
                    if (mode.value === 'none') { mode.value = 'any'; mode.dispatchEvent(new Event('change')); }
                    next.tags = next.tags.includes(name) ? next.tags.filter(t => t !== name) : [...next.tags, name];
                }
                refresh();
            };
            list.append(b);
        }
        if (!list.childElementCount) list.textContent = '没有匹配的标签';
        get('#ssb-tag-apply').textContent = '应用' + (next.tags.length ? ' · ' + next.tags.length : '');
    }
    query.oninput = refresh;
    bindMode?.(mode);
    mode.onchange = () => { if (mode.value === 'none') next.tags = []; refresh(); };
    get('#ssb-manage-tags').onclick = e => {
        managing = !managing;
        active = '';
        editor.hidden = true;
        e.currentTarget.textContent = managing ? '完成管理' : '管理';
        refresh();
    };
    function commit(remove) {
        const to = get('#ssb-tag-target').value.trim();
        if (!remove && (!to || tagsOf(to).length !== 1 || tagsOf(to)[0] !== to)) return notify('请输入一个有效名称');
        const changes = changeTags(rows, remove ? { action:'remove', tags:[active] } : { action:'rename', from:active, to });
        if (!changes.length) return notify('标签没有变化');
        const action = remove ? '移除' : stats.some(s => s.name === to) ? '合并至「' + to + '」' : '改名为「' + to + '」';
        if (!confirm('将「' + active + '」' + action + '？将更新 ' + changes.length + ' 条指令或模板，保留正文。')) return;
        for (const { item, tags } of changes) item.tags = tags;
        next.tags = tagsOf(next.tags.map(name => name === active ? (remove ? '' : to) : name));
        save();
        finish();
    }
    const finish = () => {
        next.untagged = mode.value === 'none';
        next.match = mode.value === 'all' ? 'all' : 'any';
        close();
        apply(next);
    };
    get('#ssb-tag-apply').onclick = finish;
    get('#ssb-tag-rename').onclick = () => commit(false);
    get('#ssb-tag-remove').onclick = () => commit(true);
    get('#ssb-tag-clear').onclick = () => { next.tags = []; mode.value = 'any'; finish(); };
    refresh();
}

// Suggest names without creating a second dictionary that can become stale.
export function suggestTags(input, cfg) {
    input.parentNode.querySelector('.ssb-tag-suggestions')?.remove();
    const list = document.createElement('div');
    list.className = 'ssb-tag-suggestions';
    const stats = tagStats(cfg.prompts, cfg.templates);
    function update() {
        list.replaceChildren();
        const tags = tagsOf(input.value);
        const last = input.value.split(/[,，、;；\r\n]/).pop().trim();
        const search = last && !stats.some(s => s.name === last) ? last.toLowerCase() : '';
        const candidates = stats.filter(({ name }) => !tags.includes(name) && (!search || name.toLowerCase().includes(search)));
        for (const { name } of candidates.slice(0, 8)) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'ssb-btn ssb-btn-sm';
            b.textContent = name;
            b.onclick = () => {
                input.value = [...(search ? tags.slice(0, -1) : tags), name].join('，') + '，';
                input.dispatchEvent(new Event('input', { bubbles:true }));
                input.focus();
            };
            list.append(b);
        }
    }
    input.after(list);
    input.oninput = update;
    update();
}

// Keep the selection separate until Save. Stored names can contain punctuation.
export function editPromptTags({ item, config, dialog, close, save }) {
    const selected = new Set(tagsOf(item.tags));
    const names = new Set(tagStats(config.prompts, config.templates).map(t => t.name));
    const root = dialog('编辑指令标签', `
        <div class="d-edit">
            <strong></strong><div class="d-picked" aria-label="已选标签"></div>
            <div class="d-add"><input class="ssb-input" placeholder="搜索或新建标签" aria-label="搜索或新建标签">
                <button type="button" class="ssb-btn">新增</button></div>
            <small>已有标签</small><div class="d-choices"></div>
            <div class="v-row"><button class="ssb-btn cancel">取消</button>
                <button class="ssb-btn ssb-btn-primary save">保存标签</button></div>
        </div>`)[0];
    const get = selector => root.querySelector('.d-edit ' + selector);
    get('strong').textContent = item.title;
    const input = get('input'), picked = get('.d-picked'), choices = get('.d-choices');
    function chip(name, remove) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'ssb-filter-chip';
        button.textContent = remove ? name + ' ×' : name;
        button.classList.toggle('selected', selected.has(name));
        button.setAttribute('aria-pressed', String(selected.has(name)));
        button.onclick = () => {
            if (selected.has(name)) selected.delete(name);
            else selected.add(name);
            paint();
        };
        return button;
    }
    function paint() {
        const query = input.value.trim().toLowerCase();
        picked.replaceChildren(...Array.from(selected, name => chip(name, true)));
        if (!selected.size) picked.textContent = '尚未添加标签';
        const pos = choices.scrollTop;
        choices.replaceChildren(...[...names].filter(name => name.toLowerCase().includes(query)).map(name => chip(name, false)));
        if (!choices.childElementCount) choices.textContent = '没有匹配的标签，可点新增';
        choices.scrollTop = pos;
    }
    function add() {
        for (const name of tagsOf(input.value)) {
            names.add(name);
            selected.add(name);
        }
        input.value = '';
        paint();
        input.focus();
    }
    input.oninput = paint;
    input.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); add(); } };
    get('.d-add button').onclick = add;
    get('.cancel').onclick = close;
    get('.save').onclick = () => {
        item.tags = [...selected];
        close();
        save();
    };
    paint();
}
