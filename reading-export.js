const FONT_FAMILIES = {
    follow: 'system-ui, "PingFang SC", "Microsoft YaHei", sans-serif',
    serif: '"Noto Serif SC", "Songti SC", STSong, SimSun, Georgia, serif',
    kaiti: '"LXGW WenKai", "Kaiti SC", STKaiti, KaiTi, FangSong, serif',
    sans: 'system-ui, "PingFang SC", "Microsoft YaHei", sans-serif',
};

const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';
const CONTENT_TAGS = new Set(`
    abbr article aside b bdi bdo blockquote br caption cite code col colgroup dd del details
    div dl dt em figcaption figure h3 h4 h5 h6 hr i ins kbd li mark meter ol p pre progress q
    rp rt ruby s samp section small span strong sub summary sup table tbody td tfoot th
    thead time tr u ul var wbr
`.trim().split(/\s+/));
const DROP_TAGS = new Set(`
    applet audio base canvas embed iframe link meta noembed noframes noscript object
    script source style template title track video
`.trim().split(/\s+/));
const VOID_TAGS = new Set(['br', 'col', 'hr', 'wbr']);
const CONTENT_CLASSES = new Set(`
    ssb-html-island ssb-render-box ssb-regex-fold ssb-fold-meta ssb-newspaper-card
    ssb-np-date ssb-np-title ssb-np-loc ssb-np-quote ssb-np-footer
`.trim().split(/\s+/));
const INLINE_STYLES = [
    ['text-align', /^(left|right|center|justify|start|end)$/],
    ['font-style', /^(normal|italic|oblique)$/],
    ['font-weight', /^(normal|bold|bolder|lighter|[1-9]00)$/],
    ['text-decoration-line', /^(none|underline|line-through|overline)$/],
    ['white-space', /^(normal|pre-wrap|pre-line|break-spaces)$/],
];

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[char]));
}

function renderImage(element) {
    const src = element.getAttribute('src') || '';
    const alt = element.getAttribute('alt') || '';
    // Only images carried inside the file as inert raster data survive export.
    if (!/^data:image\/(?:png|jpeg|gif|webp|avif|bmp);base64,[a-z0-9+/]+={0,2}$/i.test(src)) {
        return escapeHtml(alt);
    }
    return `<img src="${src}" alt="${escapeHtml(alt)}" loading="lazy">`;
}

function safeAttributes(element, tag, classes) {
    const attrs = [];
    if (classes.length) attrs.push(`class="${classes.join(' ')}"`);
    if (tag === 'details' && element.hasAttribute('open')) attrs.push('open');

    const dir = element.getAttribute('dir');
    if (dir === 'ltr' || dir === 'rtl' || dir === 'auto') attrs.push(`dir="${dir}"`);

    if (tag === 'td' || tag === 'th') {
        for (const name of ['colspan', 'rowspan']) {
            const value = element.getAttribute(name);
            if (/^[1-9]\d?$/.test(value)) attrs.push(`${name}="${value}"`);
        }
        const scope = element.getAttribute('scope');
        if (tag === 'th' && /^(row|col|rowgroup|colgroup)$/.test(scope)) attrs.push(`scope="${scope}"`);
    }

    if (tag === 'ol') {
        const start = element.getAttribute('start');
        if (/^-?\d{1,9}$/.test(start)) attrs.push(`start="${start}"`);
        if (element.hasAttribute('reversed')) attrs.push('reversed');
    }

    if (tag === 'meter' || tag === 'progress') {
        const names = tag === 'meter' ? ['value', 'min', 'max', 'low', 'high', 'optimum'] : ['value', 'max'];
        for (const name of names) {
            const value = element.getAttribute(name);
            if (/^-?\d{1,9}(?:\.\d{1,9})?$/.test(value)) attrs.push(`${name}="${value}"`);
        }
    }

    const styles = [];
    for (const [property, allowed] of INLINE_STYLES) {
        const value = element.style.getPropertyValue(property);
        if (allowed.test(value)) styles.push(`${property}:${value}`);
    }
    if (element.localName === 'center') styles.push('text-align:center');
    if (styles.length) attrs.push(`style="${styles.join(';')}"`);
    return attrs.length ? ` ${attrs.join(' ')}` : '';
}

// Parse in an inert template, then serialize only attributes and elements defined here.
// Never place the renderer's markup or style text straight into the exported document.
function renderSafeChildren(parent, cleanFolded) {
    const chunks = [];
    for (const node of parent.childNodes) {
        if (node.nodeType === 3) {
            chunks.push(escapeHtml(node.data));
            continue;
        }
        if (node.nodeType !== 1) continue;

        const sourceTag = node.localName;
        if (node.namespaceURI !== HTML_NAMESPACE) {
            if (sourceTag === 'svg') {
                const description = node.querySelector('title, desc')?.textContent;
                chunks.push(escapeHtml(description));
            }
            continue;
        }
        if (DROP_TAGS.has(sourceTag)) continue;

        const classes = Array.from(node.classList).filter(name => CONTENT_CLASSES.has(name));
        if (cleanFolded && classes.includes('ssb-regex-fold')) continue;
        if (node.classList.contains('ssb-fold-arrow')) continue;
        if (sourceTag === 'img') {
            chunks.push(renderImage(node));
            continue;
        }

        let tag = sourceTag;
        if (tag === 'center' || tag === 'main' || tag === 'header' || tag === 'footer') tag = 'div';
        if (tag === 'h1' || tag === 'h2') tag = 'h3';
        const children = renderSafeChildren(node, cleanFolded);
        if (!CONTENT_TAGS.has(tag)) {
            chunks.push(children);
            continue;
        }

        const start = `<${tag}${safeAttributes(node, tag, classes)}>`;
        const content = VOID_TAGS.has(tag) ? start : `${start}${tag === 'pre' ? '\n' : ''}${children}</${tag}>`;
        chunks.push(tag === 'table' ? `<div class="reading-table" tabindex="0">${content}</div>` : content);
    }
    return chunks.join('');
}

function renderPlainBody(bodyText) {
    return String(bodyText ?? '').split(/\r\n?|\n/)
        .filter(line => line.trim())
        .map(line => `<p>${escapeHtml(line)}</p>`)
        .join('\n');
}

function boundedNumber(value, fallback, min, max) {
    if (typeof value !== 'string' && typeof value !== 'number') return fallback;
    if (typeof value === 'string' && !value.trim()) return fallback;
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

function colorChannels(value) {
    const color = typeof value === 'string' ? value.trim() : '';
    if (/^#(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(color)) {
        const hex = color.slice(1);
        return (hex.length === 3 ? Array.from(hex, digit => digit.repeat(2)) : hex.match(/../g))
            .map(pair => parseInt(pair, 16));
    }

    const rgb = color.match(/^rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*(?:[,/]\s*1(?:\.0+)?\s*)?\)$/i);
    const channels = rgb?.slice(1).map(Number);
    return channels?.every(channel => channel <= 255) ? channels : null;
}

function paletteCss(palette) {
    const paper = colorChannels(palette?.bg);
    const foreground = colorChannels(palette?.text);
    if (!paper || !foreground) return '';

    const accent = colorChannels(palette?.accent) || foreground;
    const rgb = channels => `rgb(${channels.join(', ')})`;
    const brightness = paper[0] * 0.2126 + paper[1] * 0.7152 + paper[2] * 0.0722;
    return `:root { color-scheme: ${brightness < 128 ? 'dark' : 'light'}; --paper: ${rgb(paper)}; --text: ${rgb(foreground)}; --accent: ${rgb(accent)}; }`;
}

function readingCss(appearance, options, palette) {
    const font = Object.hasOwn(FONT_FAMILIES, appearance.fontFamily) ? FONT_FAMILIES[appearance.fontFamily] : FONT_FAMILIES.follow;
    const fontSize = boundedNumber(appearance.fontSize, 16, 13, 24);
    const lineHeight = boundedNumber(appearance.lineHeight, 1.9, 1.4, 2.4);
    const paragraphGap = boundedNumber(appearance.paragraphGap, 14, 4, 28);
    const sheetWidth = boundedNumber(appearance.sheetMaxWidth, 720, 480, 1200);
    const indent = options.indent ?? appearance.paragraphIndent;

    return `
:root {
    color-scheme: light dark;
    --paper: #fcfbf8;
    --text: #262521;
    --accent: #557069;
    --muted: var(--text);
    --line: var(--accent);
    --panel: var(--paper);
}
@media (prefers-color-scheme: dark) {
    :root { --paper: #191b1c; --text: #efebe3; --accent: #92bfb3; }
}
@supports (color: color-mix(in srgb, black, white)) {
    :root {
        --muted: color-mix(in srgb, var(--text) 74%, var(--paper));
        --line: color-mix(in srgb, var(--text) 24%, var(--paper));
        --panel: color-mix(in srgb, var(--text) 4%, var(--paper));
    }
}
${paletteCss(palette)}
*, *::before, *::after { box-sizing: border-box; }
body {
    margin: 0 auto;
    width: min(${sheetWidth}px, 100%);
    padding: clamp(1rem, 4vw, 2.5rem) clamp(1rem, 4vw, 2rem) 3rem;
    background: var(--paper);
    color: var(--text);
    font: ${fontSize / 16}rem/${lineHeight} ${font};
    overflow-wrap: break-word;
    overflow-wrap: anywhere;
}
h1, h2, h3, h4, h5, h6 { line-height: 1.4; }
h1 { margin: 0 0 1rem; font-size: clamp(1.65rem, 4vw, 2.5rem); }
h2 { margin: 0 0 .25em; font-size: clamp(1.35rem, 3vw, 1.85rem); }
a { color: inherit; text-underline-offset: .22em; }
a, summary { -webkit-tap-highlight-color: transparent; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
#reading-contents, .reading-entry { scroll-margin-block-start: 1rem; }
.reading-toc ol { margin: 0; padding-inline-start: 1.75em; }
.reading-toc li { padding-inline-start: .25em; }
.reading-toc li::marker, .reading-meta { color: var(--muted); }
.reading-toc a { display: block; min-height: 2.75rem; padding: .5rem 0; }
.reading-meta { display: block; font-size: .85em; }
.reading-entry { margin-block-start: 2rem; padding-block-start: 1.25rem; border-block-start: 1px solid var(--line, var(--accent)); }
.reading-entry:target { border-block-start-color: var(--accent); }
.reading-title .reading-meta { margin: .35em 0 0; }
.reading-links { display: flex; flex-wrap: wrap; gap: .5rem; margin: 1rem 0 1.25rem; font-size: .875em; }
.reading-links a {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 2.75rem;
    padding: .3rem .75rem;
    border: 1px solid var(--line, var(--accent));
    border-radius: .45rem;
    text-align: center;
}
.reading-body > p { text-indent: ${indent ? '2em' : '0'}; }
.reading-body p { margin: 0 0 ${paragraphGap / 16}rem; }
.reading-body pre, .reading-prompt pre { margin: .5em 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.reading-body blockquote, .ssb-np-quote { margin: 1em 0; padding-inline-start: 1em; border-inline-start: 3px solid var(--accent); }
.reading-body hr { border: 0; border-block-start: 1px solid var(--line, var(--accent)); margin: 1.5em 0; }
.reading-body img { max-width: 100%; height: auto; }
.reading-body figure { margin: 1em 0; }
.reading-table { max-width: 100%; overflow-x: auto; }
.reading-table table { width: 100%; border-collapse: collapse; }
.reading-table th, .reading-table td { padding: .35em .6em; border: 1px solid var(--line, var(--accent)); }
.reading-table th { background: var(--panel, var(--paper)); }
.reading-prompt, .reading-body details, .ssb-html-island, .ssb-render-box, .ssb-newspaper-card {
    margin: 1em 0;
    padding: .65em .85em;
    border: 1px solid var(--line, var(--accent));
    border-radius: .5em;
    background: var(--panel, var(--paper));
}
.reading-prompt summary, .reading-body summary { padding: .35em 0; min-height: 2.75rem; cursor: pointer; font-weight: 600; }
.ssb-fold-meta, .ssb-np-date, .ssb-np-loc, .ssb-np-footer { color: var(--muted); font-size: .85em; }
.ssb-fold-meta { margin-inline-start: .5em; }
.ssb-np-footer { text-align: end; }
.ssb-np-title { font-weight: bold; }
.reading-colophon { border-block-start: 1px solid var(--line, var(--accent)); margin-block-start: 1.25rem; padding-block-start: .5rem; color: var(--muted); font-size: .85em; }
@media print {
    :root { color-scheme: light; --paper: #fff; --text: #111; --accent: #555; }
    body { width: 100%; padding: 0; }
    .reading-links { display: none; }
    .reading-entry h2 { break-after: avoid; }
}`;
}

function entryId(index) {
    return `reading-entry-${index + 1}`;
}

function entryNavigation(index, count, position) {
    const previous = index > 0 ? `<a href="#${entryId(index - 1)}">上一篇</a>` : '';
    const next = index < count - 1 ? `<a href="#${entryId(index + 1)}">下一篇</a>` : '';
    return `<nav class="reading-links" aria-label="${position}导航">${previous}<a href="#reading-contents">返回目录</a>${next}</nav>`;
}

export function buildReadingHtml(stories, docTitle, options, helpers) {
    const { appearance = {}, palette, renderBody, plainBody, meta } = helpers;
    const source = options.keepRegexRender ? document.createElement('template') : null;
    const entries = stories.map((story, index) => ({
        story,
        id: entryId(index),
        title: escapeHtml(story.title || '未命名番外'),
        meta: escapeHtml(meta(story)),
    }));
    const title = escapeHtml(docTitle || '番外');
    const contents = entries.map(entry => `<li><a href="#${entry.id}">${entry.title}<span class="reading-meta">${entry.meta}</span></a></li>`).join('\n');

    const articles = entries.map((entry, index) => {
        const { story, id } = entry;
        let body;
        if (source) {
            source.innerHTML = String(renderBody(story) ?? '');
            body = renderSafeChildren(source.content, options.cleanFolded).trim();
        } else {
            body = renderPlainBody(plainBody(story));
        }
        const prompt = options.includePrompt && story.promptText
            ? `<details class="reading-prompt"><summary>查看番外指令${story.promptTitle ? ` · ${escapeHtml(story.promptTitle)}` : ''}</summary><pre>\n${escapeHtml(story.promptText)}</pre></details>`
            : '';
        const colophon = appearance.showModelColophon !== false && story.model
            ? `<footer class="reading-colophon">执笔模型：${escapeHtml(story.model)}</footer>`
            : '';
        return `<article class="reading-entry" id="${id}" aria-labelledby="${id}-title" tabindex="-1">
<header class="reading-title"><h2 id="${id}-title">${entry.title}</h2><p class="reading-meta">${entry.meta}</p></header>
${entryNavigation(index, entries.length, '篇首')}
${prompt}
<div class="reading-body">${body || '<p>（空白正文）</p>'}</div>
${colophon}
${entryNavigation(index, entries.length, '篇尾')}
</article>`;
    }).join('\n');

    return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>${readingCss(appearance, options, palette)}
</style>
</head>
<body>
<header><h1>${title}</h1></header>
<nav class="reading-toc" aria-labelledby="reading-contents">
<h2 id="reading-contents" tabindex="-1">目录</h2>
<ol>
${contents}
</ol>
</nav>
<main>
${articles}
</main>
</body>
</html>`;
}
