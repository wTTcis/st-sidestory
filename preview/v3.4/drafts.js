// Preview v3 story editor enhancement. Insert inside the existing module closure.
const previewDraftMemory = new Map();
let previewEditorHandlers = null;

function previewDraftKey(id) { return `ssb-preview-v3-draft:${String(id)}`; }
function previewDraftStore(id, value) {
    const key = previewDraftKey(id);
    previewDraftMemory.set(key, value);
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(key, JSON.stringify(value)); } catch (_) { /* memory fallback */ }
}
function previewDraftRead(id) {
    const key = previewDraftKey(id);
    try {
        if (typeof localStorage !== 'undefined') {
            const raw = localStorage.getItem(key);
            if (raw) return JSON.parse(raw);
        }
    } catch (_) { /* fall back to memory */ }
    return previewDraftMemory.get(key) || null;
}
function previewDraftDrop(id) {
    const key = previewDraftKey(id);
    previewDraftMemory.delete(key);
    try { if (typeof localStorage !== 'undefined') localStorage.removeItem(key); } catch (_) { /* memory fallback */ }
}

function previewExitEditor() {
    if (previewEditorHandlers) {
        clearTimeout(previewEditorHandlers.timer);
        document.removeEventListener('input', previewEditorHandlers.input, true);
        document.removeEventListener('click', previewEditorHandlers.click, true);
        previewEditorHandlers = null;
    }
    document.documentElement.classList.remove('ssb-preview-editing');
}

function previewStoryEditor(current) {
    if (!current || !state.editingStory) return;
    previewExitEditor();
    const $reader = $('#ssb-story-reader');
    const $form = $reader.find('.ssb-edit-form-wrap');
    if (!$form.length) return;
    document.documentElement.classList.add('ssb-preview-editing');
    $reader.addClass('ssb-preview-editor');
    $form.prepend('<div class="ssb-preview-draft-notice" role="status"></div>');
    $reader.find('#ssb-edit-title').before('<div class="ssb-preview-title-row"><span class="ssb-preview-word-count" aria-live="polite"></span></div>');
    $reader.find('#ssb-edit-prompt').closest('.ssb-edit-field').addClass('ssb-preview-collapsible').prepend('<button type="button" class="ssb-preview-fold" aria-expanded="true">关联指令 <span>收起</span></button>');
    $reader.find('.ssb-edit-meta-grid').addClass('ssb-preview-collapsible');
    $reader.find('#ssb-edit-content').attr('spellcheck', 'true');
    const fields = ['#ssb-edit-title', '#ssb-edit-char', '#ssb-edit-model', '#ssb-edit-prompt', '#ssb-edit-content'];
    const values = () => Object.fromEntries(fields.map(sel => [sel, $reader.find(sel).val() || '']));
    const restored = previewDraftRead(current.id);
    if (restored && restored.values) {
        const notice = $reader.find('.ssb-preview-draft-notice');
        notice.html('<span>发现本地未保存草稿</span><button type="button" data-draft-act="restore">恢复</button><button type="button" data-draft-act="discard">丢弃</button>');
    }
    const update = () => {
        const text = $reader.find('#ssb-edit-content').val() || '';
        $reader.find('.ssb-preview-word-count').text(`${text.length.toLocaleString()} 字`);
        previewDraftStore(current.id, { values: values(), updatedAt: Date.now() });
    };
    const input = (e) => { if ($reader[0].contains(e.target) && fields.some(s => e.target.matches(s))) update(); };
    const click = (e) => {
        if (!$reader[0].contains(e.target)) return;
        const act = e.target.closest('[data-draft-act]')?.dataset.draftAct;
        if (act === 'restore') {
            const draft = previewDraftRead(current.id);
            fields.forEach(sel => { if (draft?.values?.[sel] !== undefined) $reader.find(sel).val(draft.values[sel]); });
            $reader.find('.ssb-preview-draft-notice').remove(); update();
        } else if (act === 'discard') { previewDraftDrop(current.id); $reader.find('.ssb-preview-draft-notice').remove(); }
        if (e.target.closest('.ssb-preview-fold')) {
            const $btn = $(e.target.closest('.ssb-preview-fold'));
            const collapsed = $btn.attr('aria-expanded') === 'true';
            $btn.attr('aria-expanded', String(!collapsed)).find('span').text(collapsed ? '展开' : '收起');
            $btn.closest('.ssb-edit-field').toggleClass('is-collapsed', collapsed);
        }
    };
    document.addEventListener('input', input, true);
    document.addEventListener('click', click, true);
    previewEditorHandlers = { input, click, timer: 0 };
    jQuery('.ssb-preview-word-count').text(current.content.length+' 字');jQuery('.ssb-preview-fold').click();
    $reader.find('#ssb-edit-fold-clean').off('click').on('click.preview', function (e) {
        e.preventDefault(); e.stopImmediatePropagation();
        openRegexCleanSheet((rules) => {
            const original = $reader.find('#ssb-edit-content').val() || '';
            let result = original;
            for (const rule of rules) {
                try {
                    const rx = buildSafeRegex(rule.pattern, rule.flags || 'gi');
                    result = rule.replaceString && rule.mode !== 'hide'
                        ? runSingleRegexRule(result, rule.pattern, rule.flags || 'gi', rule.replaceString, rule.trimStrings || [])
                        : result.replace(rx, '');
                } catch (err) { console.warn(`[番外录] 去水正则「${rule.name}」跳过`, err); }
            }
            result = result.replace(/\n{3,}/g, '\n\n').trim();
            if (result === original.trim()) return notify('info', '所选规则未命中内容');
            const preview = $('<div class="ssb-preview-diff"><strong>效果预览</strong><pre></pre><button type="button" data-preview-act="apply">应用</button><button type="button" data-preview-act="close">取消</button></div>');
            preview.find('pre').text(result.slice(0, 1800) + (result.length > 1800 ? '\n…（预览截断）' : ''));
            $reader.find('.ssb-preview-diff').remove(); $reader.append(preview);
            preview.on('click', '[data-preview-act]', function () {
                if ($(this).data('preview-act') === 'apply') { $reader.find('#ssb-edit-content').val(result); update(); jQuery('#v-undo').remove(); jQuery('<button id="v-undo" class="ssb-btn">撤销精简</button>').insertAfter('#ssb-edit-fold-clean').on('click',function(){jQuery('#ssb-edit-content').val(original);update();this.remove()}); }
                preview.remove();
            });
        });
    });
    $reader.find('#ssb-btn-save-edit').off('click.previewDraft').on('click.previewDraft', () => previewDraftDrop(current.id));
}

