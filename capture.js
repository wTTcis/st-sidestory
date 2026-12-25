import { fingerprint, nonce } from './stories.js';

// A missing chat ID is common during chat creation. Keep that fallback local to
// the actual chat array instead of treating every unnamed chat as one source.
const sessions = new WeakMap();
function messageIdentity(message) {
    const id = message?.extra?.message_id;
    if (id != null && id !== '') return ['id', String(id)];
    const time = message?.send_date;
    if (time != null && time !== '') return ['time', String(time)];
    return null;
}
export function sourceOf(ctx, index, message) {
    let chat = ctx.chatId ?? ctx.getCurrentChatId?.();
    if (chat == null || chat === '') {
        if (!sessions.has(ctx.chat)) sessions.set(ctx.chat, nonce());
        chat = sessions.get(ctx.chat);
    }
    const owner = ctx.groupId != null ? ['group', ctx.groupId]
        : ['character', ctx.characters?.[ctx.characterId]?.avatar || ctx.name2 || ''];
    const origin = messageIdentity(message) || ['index', index];
    // Imports sometimes give every message the same timestamp. Disambiguate
    // only repeated assistant stamps, so a later reply cannot hide an earlier
    // one and an unrelated insertion does not change the original identity.
    if (origin[0] !== 'index') {
        let prior = 0;
        for (let i = 0; i < index; i++) {
            const item = ctx.chat[i];
            if (item?.is_user || item?.is_system) continue;
            const other = messageIdentity(item);
            if (other?.[0] === origin[0] && other[1] === origin[1]) prior++;
        }
        if (prior) origin.push(prior);
    }
    const identity = [owner, String(chat), origin];
    return { key: fingerprint(identity), index, ...(origin[0] !== 'index' ? { stamp: origin[1] } : {}),
        ...(Number.isSafeInteger(message.swipe_id) ? { swipe: message.swipe_id } : {}) };
}

// Never equate titles, old hashes, or matching first/last paragraphs with
// identity. Unproven legacy matches stay independent, including edited copies.
export async function findCapture(library, source, content) {
    const same = story => story.ssbSource?.key === source.key && story.content === content;
    for (const op of library.pending.values()) {
        if (op.kind === 'body' && same(op.value)) return { pending: true, title: op.value.title };
    }
    const digest = fingerprint(content);
    for (const meta of library.catalog()) {
        if (meta.sourceKey !== source.key || meta.digest !== digest) continue;
        if (same(await library.detail(meta.id))) return meta;
    }
    return null;
}
