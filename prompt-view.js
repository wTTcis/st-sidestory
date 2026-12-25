// Anchor a prompt by its stable ID. The scroll owner changes between the
// desktop split view, the compact workspace and narrow screens.
const finite = n => Number.isFinite(n) ? n : 0;
const entries = '[data-ssb-entry]';

function scrollOwner(node) {
    for (let el = node; el; el = el.parentElement) {
        if (el.id === 'ssb-panel-prompts') break;
        if (/(auto|scroll)/.test(getComputedStyle(el).overflowY)
            && el.scrollHeight > el.clientHeight + 1) return el;
    }
    return node.closest('.ssb-prompts-column') || node;
}

function anchorFor(root, owner) {
    const box = owner.getBoundingClientRect();
    const rows = [...root.querySelectorAll(entries)];
    const i = rows.findIndex(row => {
        const rect = row.getBoundingClientRect();
        return rect.height > 0 && rect.bottom > box.top + 1 && rect.top < box.bottom;
    });
    const key = index => rows[index]?.dataset.ssbEntry;
    return {
        top: owner.scrollTop,
        ...(i < 0 ? {} : {
            key: key(i), after: key(i + 1), before: key(i - 1),
            offset: rows[i].getBoundingClientRect().top - box.top,
        }),
    };
}

function restoreAnchor(root, owner, anchor) {
    if (!anchor || !owner) return;
    const rows = [...root.querySelectorAll(entries)];
    for (const key of [anchor.key, anchor.after, anchor.before]) {
        if (!key) continue;
        const row = rows.find(el => el.dataset.ssbEntry === key);
        if (!row) continue;
        const pos = row.getBoundingClientRect();
        if (!pos.height) continue;
        const offset = Math.min(owner.clientHeight - 24, Math.max(12 - pos.height, finite(anchor.offset)));
        owner.scrollTop += pos.top - owner.getBoundingClientRect().top - offset;
        return;
    }
    owner.scrollTop = finite(anchor.top);
}

export function createPromptView({ account, load, save, filters, setFilters }) {
    let current, user, panel, visible = false, restoring = false;
    let timer, frame, observer;
    const $el = selector => panel.querySelector(selector);
    const open = () => panel?.offsetHeight && panel.closest('#ssb-modal-overlay')?.classList.contains('open');

    function snapshot(write = false) {
        clearTimeout(timer);
        if (!visible || !open() || restoring || user !== account()) return;
        const cards = $el('#ssb-prompt-cards');
        const deck = $el('#ssb-tpl-deck-panel');
        const composer = $el('.ssb-composer-section');
        const owner = scrollOwner(cards);
        const other = scrollOwner(composer);
        const column = $el('.ssb-prompts-column');
        current = {
            filters: filters(),
            list: anchorFor(cards, owner),
            templates: !!deck.offsetHeight,
            deck: deck.offsetHeight ? anchorFor(deck, scrollOwner($el('.ssb-template-grid') || deck)) : current?.deck,
            folded: panel.classList.contains('v-foldcomp'),
            options: !$el('#ssb-prompt-options').hidden,
            composer: other !== owner ? other.scrollTop : 0,
            column: owner !== column ? column.scrollTop : 0,
            expanded: [...cards.querySelectorAll('.ssb-card-code.v-open')]
                .map(el => el.closest(entries)?.dataset.ssbEntry).filter(Boolean),
        };
        if (write && user) save(current);
    }

    function apply() {
        if (!visible || !open() || user !== account() || !current) return;
        const cards = $el('#ssb-prompt-cards');
        const deck = $el('#ssb-tpl-deck-panel');
        const owner = scrollOwner(cards);
        const other = scrollOwner($el('.ssb-composer-section'));
        const column = $el('.ssb-prompts-column');
        if (owner !== column) column.scrollTop = finite(current.column);
        if (other !== owner) other.scrollTop = finite(current.composer);
        const grid = $el('.ssb-template-grid');
        const deckOwner = grid ? scrollOwner(grid) : null;
        if (current.templates && deckOwner && (deckOwner !== owner || !current.list?.key)) {
            restoreAnchor(deck, deckOwner, current.deck);
        }
        if (!current.templates || deckOwner !== owner || current.list?.key) restoreAnchor(cards, owner, current.list);
    }

    function settle() {
        if (!visible || !current || !open()) return;
        cancelAnimationFrame(frame);
        restoring = true;
        apply();
        frame = requestAnimationFrame(() => {
            apply();
            restoring = false;
        });
    }

    function bind() {
        if (panel) return;
        panel = document.getElementById('ssb-panel-prompts');
        panel.addEventListener('scroll', () => {
            if (!visible || restoring) return;
            clearTimeout(timer);
            timer = setTimeout(() => snapshot(true), 160);
        }, true);
        for (const name of ['wheel', 'pointerdown', 'keydown', 'touchstart']) {
            panel.addEventListener(name, () => {
                cancelAnimationFrame(frame);
                restoring = false;
            }, { capture: true, passive: true });
        }
        window.addEventListener('pagehide', () => snapshot(true));
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) snapshot(true);
        });
        if (typeof ResizeObserver === 'function') {
            let width = 0;
            observer = new ResizeObserver(() => {
                const next = panel.clientWidth;
                if (next && width && next !== width && visible) settle();
                if (next) width = next;
            });
            observer.observe(panel);
        }
    }

    return {
        beforeRender(reset = false) {
            bind();
            if (!open()) return;
            if (!visible || user !== account()) {
                const next = account();
                // If browser storage is full/disabled, this window still has the
                // latest position. Never carry that fallback across accounts.
                if (user !== next || !current) {
                    const saved = next ? load() : null;
                    current = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : null;
                }
                user = next;
                setFilters(current?.filters);
            } else snapshot();
            if (reset) current = { ...current, filters: filters(), list: { top: 0 }, deck: null, expanded: [] };
            visible = true;
            return { ...current?.list, expanded: current?.expanded, deck: current?.deck };
        },
        afterRender() {
            if (!visible || !open() || !current) return;
            const expanded = new Set(Array.isArray(current.expanded) ? current.expanded : []);
            for (const card of $el('#ssb-prompt-cards').querySelectorAll(entries)) {
                if (expanded.has(card.dataset.ssbEntry)) card.querySelector('.ssb-card-code')?.classList.add('v-open');
            }
            $el('#ssb-prompt-options').hidden = !current.options;
            $el('#ssb-prompt-options-btn').setAttribute('aria-expanded', String(!!current.options));
            $el('#ssb-toggle-tpl-deck').setAttribute('aria-expanded', String(!!current.templates));
            panel.classList.toggle('v-foldcomp', !!current.folded);
            $el('#v-compdrop').textContent = current.folded ? '展开' : '收起';
            $el('#ssb-tpl-deck-panel').style.display = current.templates ? 'flex' : 'none';
            $el('#ssb-toggle-tpl-deck').classList.toggle('ssb-btn-soft', !!current.templates);
            settle();
        },
        leave() {
            cancelAnimationFrame(frame);
            restoring = false;
            snapshot(true);
            visible = false;
        },
        snapshot,
        settle,
    };
}
