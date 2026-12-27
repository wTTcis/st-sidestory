import { backupSections, isManagedBackupName } from './backup.js';
import { BackupDirectory } from './local-store.js';

// Folder handles stay in this browser. The account destination is opt-in each time
// the sheet opens. No backup operation changes the live file store.
export function backupLocations({ library, getSettings, saveGlobalSettings, copyText, closeChoices,
    offerBackup, clearDownload, run, preview, save, refresh }) {
    const directory = new BackupDirectory();
    const files = $('#ssb-bk-files');
    const info = $('#ssb-bk-info');
    const canSaveAs = () => !inAccount && window.isSecureContext && typeof window.showSaveFilePicker === 'function';
    let account, handle, restoring, inAccount = false;
    let warning = '';

    function mapLocations() {
        const root = $('#ssb-location-map').empty();
        const base = 'data/' + (account || '<账户>') + '/';
        const rows = [
            ['酒馆账户 · 默认根目录', base, '实际根目录由酒馆配置，插件无法获取服务器绝对路径。'],
            ['日常书架', 'user/files/ssb4-*.json', '正文、目录、进度、收藏、标签、封面、书签、角色和历史修订。'],
            ['独立阅读标记', 'user/files/ssbread-*.json', '含已读状态及登记文件。请保留以上两组文件。'],
            ['指令和设置', 'settings.json → extension_settings.sidestory_box', '指令、模板、正则、组合台、分类、外观和账户备份登记。'],
            ['账户备份', 'user/files/ssb-backup-*.json', '与日常书架分开保存，清理酒馆文件前请另留本机副本。'],
            ['本机备份', handle ? '所选目录 · ' + handle.name + '/ssb-backup-*.json' : '浏览器下载目录',
                '浏览器隐藏完整路径。另存为、旧藏、待存、阅读文件和互通包的位置由保存时决定。'],
            ['本机 · 当前站点 localStorage', 'SideStoryBox.V34.view\nSideStoryBox.V34.user:' + encodeURIComponent(account || '') + ':*',
                '布局、指令台位置、历史、头像、日志和草稿。'],
            ['本机 · 当前站点 IndexedDB', 'SideStoryBoxSyncDB → pending / info', '待存操作、同步登记、本机目录和兼容模式备份清单。'],
            ['本机旧藏 · IndexedDB', 'SideStoryBoxGlobalDB → stories', '原浏览器或原应用中的旧书架，仅供读取和迁移。'],
        ];
        for (const [title, path, desc] of rows) {
            const row = $('<div>').appendTo(root);
            $('<strong>').text(title).appendTo(row);
            $('<code>').text(path).appendTo(row);
            $('<span>').text(desc).appendTo(row);
        }
    }

    function hideList() {
        files.empty().prop('hidden', true);
        $('#ssb-bk-manage').attr('aria-expanded', 'false').text('管理备份');
    }

    function render() {
        const canChoose = window.isSecureContext && typeof window.showDirectoryPicker === 'function';
        const localDir = !inAccount && handle;
        $('#ssb-bk-local').attr('aria-pressed', String(!inAccount)).toggleClass('ssb-btn-soft', !inAccount);
        $('#ssb-bk-account').attr('aria-pressed', String(inAccount)).toggleClass('ssb-btn-soft', inAccount);
        $('.ssb-bk-path').toggleClass('has-directory', !!localDir);
        $('#ssb-bk-path').text(inAccount ? account + ' · user/files/' : restoring ? '读取本机位置…'
            : localDir ? handle.name : '浏览器下载目录');
        $('#ssb-bk-dir').toggle(!inAccount && canChoose).text(handle ? '更换目录' : '选择目录');
        $('#ssb-bk-forget').toggle(!!localDir);
        $('#ssb-bk-manage').toggle(!!localDir || inAccount);
        $('#ssb-bk-save-as').toggle(canSaveAs());
        $('#ssb-bk-select').toggleClass('ssb-bk-wide', !canSaveAs());
        $('#ssb-bk-download span').text(inAccount ? '备份完整 JSON 到酒馆账户'
            : localDir ? '保存完整 JSON 到所选目录' : '下载完整 JSON');
        info.text(inAccount ? '与书架存放在同一账户，建议另留一份本机备份。'
            : warning || (localDir ? '共享文件夹内的备份会一起显示，建议按账户分开存放。'
                : !canChoose ? '当前浏览器不支持固定目录，保存位置由浏览器或系统决定。' : ''));
        mapLocations();
        $('#ssb-copy-locations').text('复制位置清单');
    }

    function update(busy, loaded) {
        if (library.account && account !== library.account) {
            account = library.account;
            handle = null;
            restoring = directory.restore(account).then(saved => { handle = saved; })
                .catch(e => { warning = e.message; })
                .finally(() => {
                    restoring = null;
                    render();
                    // Reapply the shelf's current busy/loaded state after IndexedDB resolves.
                    refresh();
                });
            render();
        }
        if (!loaded) $('#ssb-bk-select').prop('disabled', true);
        if (!account || restoring || busy || library.blocked) {
            $('#ssb-bk-local,#ssb-bk-account,#ssb-bk-dir,#ssb-bk-forget,#ssb-bk-manage,#ssb-bk-files button,#ssb-bk-select,#ssb-bk-download')
                .prop('disabled', true);
        }
    }

    function reset() {
        inAccount = false;
        hideList();
        closeChoices();
        render();
    }

    function switchTarget(remote) {
        if (inAccount === remote) return;
        inAccount = remote;
        hideList();
        closeChoices();
        render();
    }

    function target() {
        return { remote: inAccount, account, handle: inAccount ? null : handle,
            label: inAccount ? '酒馆账户「' + account + '」的 user/files/' : '本机目录「' + handle?.name + '」' };
    }
    const known = () => {
        const names = getSettings().accountBackupNames;
        return Array.isArray(names) ? names.filter(isManagedBackupName) : [];
    };
    async function register(name, add) {
        let cacheFailed = false;
        if (library.files.compat || !add) {
            await library.local.trackBackup(account, name, add).catch(() => {
                cacheFailed = true;
            });
        }
        await check({ account });
        const names = new Set(known());
        if (add) names.add(name);
        else names.delete(name);
        getSettings().accountBackupNames = [...names];
        saveGlobalSettings();
        if (cacheFailed && add) info.text('本机无法缓存账户备份清单，请保留这次的文件名。');
    }
    function authorize(t, write = false) {
        return t.handle ? () => directory.authorize(t.handle, write) : undefined;
    }
    async function check(t) {
        if (await library.identify() !== t.account) throw new Error('请重新确认备份账户');
    }
    async function write(t, blob) {
        await check(t);
        const name = t.remote ? await library.files.saveBackup(t.account, blob, n => register(n, true))
            : await directory.write(t.handle, blob);
        hideList();
        return name;
    }
    function startExport(options) {
        const t = target();
        if (t.remote && !confirm('确认将' + (options.sections ? '所选内容' : '完整备份') + '保存到' + t.label
            + '？\nJSON 为明文，可能包含正文、指令、阅读记录和本机草稿。')) return;
        save(options, t.remote || t.handle ? t : null, authorize(t, true));
    }

    function showList(t, { names, limited }, page = 0) {
        files.empty().prop('hidden', false);
        $('#ssb-bk-manage').attr('aria-expanded', 'true').text('收起备份');
        $('<div class="ssb-data-note">').text((limited ? '兼容模式仅列出账户中已登记的备份。' : '')
            + (names.length ? '共 ' + names.length + ' 份 · 按备份时间排列' : '此位置暂无可管理的备份')).appendTo(files);
        const button = (parent, label, fn) => $('<button type="button" class="ssb-btn ssb-btn-sm">')
            .text(label).on('click', fn).appendTo(parent);
        const size = 5;
        for (const name of names.slice(page * size, (page + 1) * size)) {
            const row = $('<div class="ssb-bk-file">').appendTo(files);
            const stamp = name.replace(/^ssb-backup-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-.*$/, '$1-$2-$3 $4:$5:$6');
            const details = $('<details class="d-old">').appendTo(row);
            const summary = $('<summary>').text(stamp).appendTo(details);
            $('<span>').text('文件名').appendTo(summary);
            $('<code>').text(name).appendTo(details);
            const read = download => run(async () => {
                await check(t);
                const text = t.remote ? await library.files.loadBackup(t.account, name) : await directory.load(t.handle, name);
                if (!t.remote) await check(t);
                if (download) offerBackup(name, new Blob([text], { type: 'application/json' }));
                else preview(text);
            }, authorize(t));
            button(row, '预览恢复', () => read(false));
            if (t.remote) button(row, '下载', () => read(true));
            button(row, '删除', () => {
                if (!confirm('永久删除' + t.label + '中的这份备份？\n' + name + '\n无法撤销。日常书架和其他文件不受影响。')) return;
                run(async () => {
                    await check(t);
                    if (t.remote) {
                        await library.files.deleteBackup(t.account, name);
                        await register(name, false);
                    } else await directory.remove(t.handle, name, () => check(t));
                    closeChoices();
                    clearDownload();
                    const remaining = names.filter(n => n !== name);
                    showList(t, { names: remaining, limited }, remaining.length <= page * size ? Math.max(0, page - 1) : page);
                    info.text('已删除这份备份，日常书架未变。');
                }, authorize(t, true));
            }).addClass('ssb-btn-danger');
        }
        if (page) button(files, '上一页', () => showList(t, { names, limited }, page - 1));
        if ((page + 1) * size < names.length) button(files, '下一页', () => showList(t, { names, limited }, page + 1));
    }

    $('#ssb-bk-local').on('click', () => switchTarget(false));
    $('#ssb-bk-account').on('click', () => switchTarget(true));
    $('#ssb-bk-download').on('click', () => startExport({}));
    $('#ssb-bk-dir').on('click', () => run(() => {
        warning = '';
        hideList();
        closeChoices();
        render();
    }, async () => {
        handle = await directory.choose(account, () => check({ account }));
    }));
    $('#ssb-bk-forget').on('click', () => {
        if (!confirm('移除本机目录「' + handle.name + '」的记录？\n将恢复浏览器下载，保留目录和其中的全部文件。')) return;
        run(async () => {
            await check({ account });
            await directory.forget(account);
            handle = null;
            hideList();
            closeChoices();
            render();
        });
    });
    $('#ssb-bk-manage').on('click', () => {
        if (!files.prop('hidden')) return hideList();
        const t = target();
        run(async () => {
            await check(t);
            const cached = t.remote ? await library.local.backupNames(t.account).catch(() => []) : [];
            const result = t.remote ? await library.files.listBackups(t.account, [...known(), ...cached])
                : { names: await directory.list(t.handle) };
            if (!t.remote) await check(t);
            showList(t, result);
        }, authorize(t));
    });
    $('#ssb-copy-locations').on('click', async function () {
        $(this).text(await copyText($('#ssb-location-map')[0].innerText) ? '已复制位置清单' : '复制失败，请手动选择');
    });
    return { update, reset, write, error: e => info.text(e.message || '备份操作未完成，请重试'),
        canSaveAs, export: startExport,
        exportLabel: () => inAccount ? '保存所选到酒馆账户' : handle ? '保存所选到本机目录' : '下载所选' };
}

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
