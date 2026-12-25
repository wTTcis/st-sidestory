import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const csrfToken = 'sidestory-box-test-csrf';
const startupTimeout = 12_000;
const requestTimeout = 10_000;
const assetRoutes = new Map([
    ['/index.js', [new URL('../index.js', import.meta.url), 'text/javascript']],
    ...['library-tools', 'prompt-tags', 'prompt-controls', 'prompt-view', 'reading-export', 'backup-settings', 'backup-ui', 'backup', 'capture']
        .map(name => ['/' + name + '.js', [new URL('../' + name + '.js', import.meta.url), 'text/javascript']]),
    ['/registry.js', [new URL('../registry.js', import.meta.url), 'text/javascript']],
    ['/storage.js', [new URL('../storage.js', import.meta.url), 'text/javascript']],
    ['/local-store.js', [new URL('../local-store.js', import.meta.url), 'text/javascript']],
    ['/stories.js', [new URL('../stories.js', import.meta.url), 'text/javascript']],
    ['/style.css', [new URL('../style.css', import.meta.url), 'text/css']],
    ['/jquery.min.js', [process.env.SSB_TEST_JQUERY || new URL('../../develop/preview-v3.5/jquery.min.js', import.meta.url), 'text/javascript']],
]);

const fixtureHtml = String.raw`<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:,">
<link rel="stylesheet" href="/style.css">
<style>
body { background: #282832; color: white; }
#send_textarea { position: fixed; bottom: 0; left: 0; width: 85%; }
</style>
<div id="extensions_settings"></div>
<div id="extensionsMenu"></div>
<textarea id="send_textarea"></textarea>
<script src="/jquery.min.js"></script>
<script>
const events = {};
const cfg = {
    activePromptId: 'p1',
    prompts: [
        { id: 'p1', title: '雨中', content: '写一篇{{char}}雨中故事{{cursor}}', tags: ['甲'] },
        { id: 'p2', title: '湖畔', content: '湖边故事', tags: ['乙'] }
    ],
    templates: [{ id: 't1', title: '模板', content: '模版内容' }]
};
const ctx = {
    chatId: 'a',
    name2: '小红',
    name1: '我',
    characters: [{ name: '小红' }, { name: '小王' }],
    chat: [
        { is_user: true, mes: 'hello' },
        { mes: '测试段落。'.repeat(50) + '\n\n' + '故事段落。\n\n'.repeat(300) }
    ],
    extensionSettings: { sidestory_box: cfg },
    eventSource: { on(key, callback) { events[key] = callback; } },
    eventTypes: { CHAT_CHANGED: 'chat', GENERATION_ENDED: 'end' },
    saveSettingsDebounced() {},
    getRequestHeaders() {
        return { 'Content-Type': 'application/json', 'X-CSRF-Token': 'sidestory-box-test-csrf' };
    }
};
const q = selector => document.querySelector(selector);
const all = selector => Array.from(document.querySelectorAll(selector));
const click = selector => {
    const element = q(selector);
    if (!element) throw new Error('Missing test element ' + selector);
    element.click();
};
const val = (selector, value) => {
    const element = q(selector);
    if (value === undefined) return element.value;
    element.value = value;
    element.dispatchEvent(new Event('input', { bubbles: true }));
};
const alerts = [];
const confirms = [];
const toasts = [];
Object.assign(window, {
    events, cfg, ctx, q, all, click, val, alerts, confirms, toasts,
    notifications: { alerts, confirms, toasts },
    confirmResult: true,
    tab: name => click('[data-tab="' + CSS.escape(name) + '"]'),
    v: name => click('[data-v="' + CSS.escape(name) + '"]'),
    visible: selector => Boolean(q(selector)?.offsetWidth),
    rect: selector => {
        const element = q(selector);
        if (!element) return null;
        const { x, y, width, height } = element.getBoundingClientRect();
        return [x, y, width, height, element.scrollWidth - element.clientWidth].map(Math.round);
    },
    SillyTavern: { getContext: () => ctx, getRequestHeaders: ctx.getRequestHeaders },
    alert: message => { alerts.push(String(message)); },
    confirm: message => {
        confirms.push(String(message));
        return window.confirmResult;
    },
    toastr: Object.fromEntries(['success', 'info', 'warning', 'error'].map(type => [
        type, (message, title) => { toasts.push({ type, message, title }); }
    ]))
});
</script>
<script type="module" src="/index.js"></script>
`;

function respond(response, status, value, mime = 'application/json') {
    response.writeHead(status, { 'Content-Type': mime + ';charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(mime === 'application/json' ? JSON.stringify(value) : value);
}

function filename(value) {
    if (typeof value !== 'string') return null;
    const name = value.replace(/^\/?user\/files\//, '');
    return name && name !== '.' && name !== '..' && !/[\\/\u0000-\u001f]/.test(name) ? name : null;
}

async function bodyJson(request) {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function serve(request, response, mock) {
    const url = new URL(request.url, mock.origin);
    const path = url.pathname;
    const method = request.method;
    if (url.origin !== mock.origin) {
        respond(response, 404, { error: 'Unknown origin' });
        return;
    }

    if (method === 'GET' && path === '/fixture') {
        const account = url.searchParams.get('account');
        if (!mock.accounts.has(account)) {
            respond(response, 404, { error: 'Unknown fixture account' });
            return;
        }
        response.setHeader('Set-Cookie', 'ssb_account=' + encodeURIComponent(account) + '; Path=/; HttpOnly; SameSite=Strict');
        response.setHeader('Content-Security-Policy', [
            "default-src 'self'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'",
            "img-src 'self' data: blob:", "object-src 'none'", "form-action 'none'", "base-uri 'none'",
        ].join('; '));
        respond(response, 200, fixtureHtml, 'text/html');
        return;
    }

    if (method === 'GET' && assetRoutes.has(path)) {
        const [asset, mime] = assetRoutes.get(path);
        respond(response, 200, await readFile(asset), mime);
        return;
    }

    const cookie = request.headers.cookie?.match(/(?:^|;\s*)ssb_account=([^;]*)/);
    const account = cookie ? decodeURIComponent(cookie[1]) : null;
    const files = mock.accounts.get(account);
    if (!files) {
        respond(response, 401, { error: 'Missing fixture account' });
        return;
    }

    if (method === 'GET' && path === '/api/users/me') {
        mock.requests.push({ account, path, name: null, method });
        respond(response, 200, { handle: account, name: account, admin: false });
        return;
    }

    if (method === 'GET' && path.startsWith('/user/files/')) {
        const name = filename(decodeURIComponent(path));
        mock.requests.push({ account, path, name, method });
        if (files.has(name)) {
            respond(response, 200, files.get(name), 'text/plain');
        } else {
            respond(response, 404, { error: 'File not found' });
        }
        return;
    }

    const operations = ['/api/files/upload', '/api/files/list', '/api/files/delete', '/api/files/verify'];
    if (method !== 'POST' || !operations.includes(path)) {
        respond(response, 404, { error: 'Unknown fixture route' });
        return;
    }

    const entry = { account, path, name: null, method };
    mock.requests.push(entry);
    if (request.headers['x-csrf-token'] !== csrfToken) {
        respond(response, 403, { error: 'Invalid CSRF token' });
        return;
    }

    let body;
    try {
        body = await bodyJson(request);
    } catch {
        respond(response, 400, { error: 'Invalid JSON' });
        return;
    }

    if (path.endsWith('/upload')) {
        const name = filename(body?.name);
        entry.name = name;
        const content = typeof body?.data === 'string' ? Buffer.from(body.data, 'base64') : null;
        if (!name || name !== body.name || !content || content.toString('base64') !== body.data) {
            respond(response, 400, { error: 'Expected a file name and base64 content' });
            return;
        }
        files.set(name, content.toString('utf8'));
        respond(response, 200, { path: 'user/files/' + name });
        return;
    }

    if (path.endsWith('/list')) {
        if (!mock.hasList) return respond(response, 404, { error: 'Unavailable in ST 1.16-1.19' });
        const prefix = body?.prefix;
        if (typeof prefix !== 'string') {
            respond(response, 400, { error: 'Expected a file prefix' });
            return;
        }
        respond(response, 200, Array.from(files.keys()).filter(name => name.startsWith(prefix)).sort());
        return;
    }

    if (path.endsWith('/delete')) {
        const name = filename(body?.path);
        entry.name = name;
        if (!files.delete(name)) {
            respond(response, 404, { error: 'File not found' });
            return;
        }
        respond(response, 200, { ok: true });
        return;
    }

    if (!Array.isArray(body?.urls) || !body.urls.every(item => typeof item === 'string')) {
        respond(response, 400, { error: 'Expected a list of URLs' });
        return;
    }
    respond(response, 200, Object.fromEntries(body.urls.map(item => [item, files.has(filename(item))])));
}

async function until(check, timeout, description) {
    const deadline = Date.now() + timeout;
    let lastError;
    do {
        try {
            const value = await check();
            if (value) return value;
            lastError = undefined;
        } catch (error) {
            lastError = error;
        }
        await delay(50);
    } while (Date.now() < deadline);
    throw new Error('Timed out waiting for ' + description, { cause: lastError });
}

async function openConnection(url, onEvent) {
    const websocket = new WebSocket(url);
    const pending = new Map();
    let nextId = 0;
    websocket.addEventListener('message', ({ data }) => {
        const message = JSON.parse(data);
        if (!message.id) {
            onEvent(message);
            return;
        }
        const call = pending.get(message.id);
        if (!call) return;
        pending.delete(message.id);
        clearTimeout(call.timer);
        if (message.error) {
            call.reject(new Error(call.method + ': ' + message.error.message));
        } else {
            call.resolve(message.result);
        }
    });
    websocket.addEventListener('close', () => {
        for (const call of pending.values()) {
            clearTimeout(call.timer);
            call.reject(new Error('DevTools connection closed during ' + call.method));
        }
        pending.clear();
    });

    try {
        await once(websocket, 'open', { signal: AbortSignal.timeout(startupTimeout) });
    } catch (error) {
        websocket.close();
        throw error;
    }

    return {
        close() { websocket.close(); },
        send(method, params = {}, sessionId) {
            if (websocket.readyState !== WebSocket.OPEN) throw new Error('DevTools connection is closed');
            const id = ++nextId;
            return new Promise((resolve, reject) => {
                const timer = setTimeout(() => {
                    pending.delete(id);
                    reject(new Error('DevTools request timed out: ' + method));
                }, requestTimeout);
                pending.set(id, { resolve, reject, timer, method });
                websocket.send(JSON.stringify({ id, method, params, sessionId }));
            });
        },
    };
}

async function findEdge() {
    const roots = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].filter(Boolean);
    for (const root of roots) {
        const path = join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe');
        try {
            await access(path);
            return path;
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
        }
    }
    throw new Error('Microsoft Edge was not found in Program Files');
}

export async function startBrowser({ hasList = false } = {}) {
    const edge = await findEdge();
    const tempRoot = resolve(tmpdir());
    const profile = resolve(await mkdtemp(join(tempRoot, 'sidestory-box-browser-')));
    if (dirname(profile) !== tempRoot || !basename(profile).startsWith('sidestory-box-browser-')) {
        throw new Error('Could not verify the temporary browser profile path');
    }
    const mock = { hasList, accounts: new Map(), requests: [], origin: null };
    const pages = new Map();
    const server = createServer((request, response) => {
        serve(request, response, mock).catch(error => {
            if (!response.headersSent) {
                respond(response, error.code === 'ENOENT' ? 404 : 500, { error: error.code || error.message });
            } else {
                response.end();
            }
        });
    });
    server.on('connect', (_request, socket) => socket.destroy());
    let child;
    let exited;
    let connection;
    let cleanup;
    let subprocessError;
    let diagnostic = '';

    function files(account) {
        if (typeof account !== 'string' || !account.trim()) throw new Error('Expected a fixture account name');
        if (!mock.accounts.has(account)) mock.accounts.set(account, new Map());
        return mock.accounts.get(account);
    }

    function close() {
        cleanup ??= (async () => {
            try {
                if (connection) {
                    try {
                        await connection.send('Browser.close');
                    } catch {
                        child?.kill();
                    } finally {
                        connection.close();
                    }
                } else {
                    child?.kill();
                }
                if (exited) {
                    try {
                        await until(async () => child.exitCode !== null || child.signalCode !== null
                            || subprocessError, 2_000, 'Edge to exit');
                    } catch {
                        child.kill();
                        await exited;
                    }
                }
            } finally {
                try {
                    if (server.listening) {
                        await new Promise(resolve => {
                            server.close(resolve);
                            server.closeAllConnections();
                        });
                    }
                } finally {
                    await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
                }
            }
        })();
        return cleanup;
    }

    try {
        server.listen(0, '127.0.0.1');
        await once(server, 'listening');
        mock.origin = 'http://127.0.0.1:' + server.address().port;
        child = spawn(edge, [
            '--headless=new',
            '--disable-background-networking',
            '--disable-component-update',
            '--disable-domain-reliability',
            '--disable-extensions',
            '--disable-gpu',
            '--disable-sync',
            '--disable-quic',
            '--disable-default-apps',
            '--no-first-run',
            '--no-default-browser-check',
            '--proxy-server=' + mock.origin,
            '--proxy-bypass-list=<-loopback>;127.0.0.1:' + server.address().port,
            '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
            '--remote-debugging-address=127.0.0.1',
            '--remote-debugging-port=0',
            '--user-data-dir=' + profile,
            'about:blank',
        ], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
        child.stderr.setEncoding('utf8');
        child.stderr.on('data', chunk => { diagnostic = (diagnostic + chunk).slice(-4_096); });
        child.on('error', error => { subprocessError = error; });
        exited = new Promise(resolve => child.once('close', resolve));

        const debugUrl = await until(async () => {
            if (subprocessError) throw subprocessError;
            if (child.exitCode !== null) throw new Error('Edge exited early with code ' + child.exitCode + '\n' + diagnostic);
            const content = await readFile(join(profile, 'DevToolsActivePort'), 'utf8');
            const [port, endpoint] = content.trim().split(/\r?\n/);
            if (/^\d+$/.test(port) && endpoint?.startsWith('/devtools/browser/')) {
                return 'ws://127.0.0.1:' + port + endpoint;
            }
            return undefined;
        }, startupTimeout, 'Edge DevTools');
        connection = await openConnection(debugUrl, message => {
            const page = pages.get(message.sessionId);
            if (!page) return;
            if (message.method === 'Runtime.exceptionThrown') {
                const details = message.params.exceptionDetails;
                page.errors.push(details.exception?.description || details.text);
            }
            if (message.method === 'Runtime.consoleAPICalled') {
                const { type, args } = message.params;
                page.console.push({ type, args: args.map(arg => arg.value ?? arg.description) });
            }
            if (message.method === 'Page.loadEventFired') page.loads++;
        });
    } catch (error) {
        try {
            await close();
        } catch (cleanupError) {
            throw new AggregateError([error, cleanupError], 'Could not start the browser fixture');
        }
        throw error;
    }

    async function open(account, width = 390, height = 810) {
        files(account);
        const { browserContextId } = await connection.send('Target.createBrowserContext');
        try {
            const { targetId } = await connection.send('Target.createTarget', { url: 'about:blank', browserContextId });
            const { sessionId } = await connection.send('Target.attachToTarget', { targetId, flatten: true });
            const page = { errors: [], console: [], loads: 0 };
            pages.set(sessionId, page);
            const send = (method, params) => connection.send(method, params, sessionId);
            const fixtureUrl = mock.origin + '/fixture?account=' + encodeURIComponent(account);

            async function evaluate(expression) {
                const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
                if (result.exceptionDetails) {
                    const details = result.exceptionDetails;
                    throw new Error(details.exception?.description || details.text);
                }
                return result.result.value;
            }

            function wait(expression, timeout = requestTimeout) {
                return until(() => evaluate(expression), timeout, expression);
            }

            function resize(width, height) {
                return send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
            }

            async function navigate(method, params) {
                const previousLoads = page.loads;
                const result = await send(method, params);
                if (result.errorText) throw new Error(result.errorText);
                await until(() => page.loads > previousLoads, requestTimeout, 'fixture page to load');
                await wait('Boolean(window.ctx && document.querySelector("#ssb-ext-open-stories"))');
            }

            await Promise.all([send('Page.enable'), send('Runtime.enable')]);
            await resize(width, height);
            await navigate('Page.navigate', { url: fixtureUrl });
            return {
                eval: evaluate,
                wait,
                resize,
                reload: () => navigate('Page.reload', { ignoreCache: true }),
                switchAccount(handle) {
                    files(handle);
                    return navigate('Page.navigate', { url: mock.origin + '/fixture?account=' + encodeURIComponent(handle) });
                },
                async screenshot() {
                    const { data } = await send('Page.captureScreenshot', { format: 'png' });
                    return Buffer.from(data, 'base64');
                },
                errors: page.errors,
                console: page.console,
                async close() {
                    await connection.send('Target.disposeBrowserContext', { browserContextId });
                    pages.delete(sessionId);
                },
            };
        } catch (error) {
            await connection.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
            throw error;
        }
    }

    return { open, files, requests: mock.requests, close };
}
