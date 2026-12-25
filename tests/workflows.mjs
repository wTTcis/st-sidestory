import { setTimeout as delay } from 'node:timers/promises';

export const ready = "q('#ssb-sync-status').textContent.includes('已连接酒馆') && !q('#ssb-refresh').disabled";
export const settle = () => delay(160);

export async function openData(p) {
    await p.eval("click('#ssb-ext-open-data')");
    await p.wait(ready);
}

export async function importBackup(p, data) {
    await openData(p);
    await p.eval("val('#ssb-bk-paste-input'," + JSON.stringify(JSON.stringify(data)) + ");click('#ssb-bk-paste-import')");
    await p.wait("q('#ssb-sync-message').textContent.includes('导入完成') && !q('#ssb-refresh').disabled");
    await p.eval("click('#ssb-restore-close')");
}

export function records(files, kind = 'body') {
    return [...files].filter(([name]) => name.includes('-' + kind + '-')).map(([, text]) => JSON.parse(text).data);
}

export const exampleStories = [3, 1, 2].map(n => ({
    id: 'book' + n,
    title: '旧作 ' + n,
    timestamp: n * 1000,
    character: '小红',
    content: ('正文第' + n + '篇。\n\n').repeat(90),
    scrollProgress: n === 2 ? .37 : 0,
    tags: n === 3 ? ['type::测试'] : [],
}));
