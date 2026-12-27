import { buildReadingHtml } from './reading-export.js';
import { backupSections, backupBlob, deviceData, mappedDevice, parseBackup, saveVerified, selectSettings } from './backup.js';
import { backupLocations, chooseBackup } from './backup-ui.js';
import { migrateThemePresets, planSettings, remapTags } from './backup-settings.js';
import { editPromptFilters, editPromptTags, normalizeFilter, suggestTags } from './prompt-controls.js';
import { tagsOf, tagStats, filterPrompts, changeTags } from './prompt-tags.js';
import { StoryStore, TavernFiles } from './storage.js';
import { sourceOf, findCapture } from './capture.js';
import { createPromptView } from './prompt-view.js';
import { readingOrder, adjacentStories, uniqueTitle, statusFor, readLabels, createCompletionTracker } from './library-tools.js';
import { LegacyShelf } from './local-store.js';
import { computeContentHash, countWords, describeStory, fingerprint, formatTimestamp, mapLimit, nonce, normalizeStoryRecord } from './stories.js';

(() => {
    const MODULE_NAME = 'sidestory_box';
    const VERSION = '4.6.2';
    // =========================================================================
    // 0. 18 款组件级材质主题（9 日间 + 9 夜间）、平滑映射与预设色板定义
    // =========================================================================
    const THEMES = [
        // 日间系列 (7 款)
        { id: 'liquid-light', style: 'liquid', name: '液态毛玻璃', shortName: '毛玻璃', sub: '暖雾半透磨砂', mode: 'light', bg: '#f2ece4', fg: '#2e2925', accent: '#a6846e', pairId: 'liquid-dark' },
        { id: 'eink-light', style: 'eink', name: '极简线条', shortName: '极简', sub: '素纸几何微标', mode: 'light', bg: '#f6f5f0', fg: '#242320', accent: '#3d3b36', pairId: 'eink-dark' },
        { id: 'journal-light', style: 'journal', name: '莫兰迪手账', shortName: '手账', sub: '麦芽纸与琥珀墨', mode: 'light', bg: '#fbf4e1', fg: '#49341f', accent: '#895114', pairId: 'journal-dark' },
        { id: 'magazine-light', style: 'magazine', name: '现代报刊', shortName: '报刊', sub: '双线刊头衬线', mode: 'light', bg: '#f3efe6', fg: '#1e1c1a', accent: '#735c53', pairId: 'magazine-dark' },
        { id: 'neumorph-light', style: 'neumorph', name: '暖调柔胶', shortName: '柔胶', sub: '燕麦浮雕凹槽', mode: 'light', bg: '#efeae2', fg: '#453e37', accent: '#9e826b', pairId: 'neumorph-dark' },
        { id: 'neon-light', style: 'neon', name: '星夜卷轴', shortName: '星卷', sub: '柔紫星轨微光', mode: 'light', bg: '#f2f0f6', fg: '#2d2938', accent: '#7f6d9e', pairId: 'neon-dark' },
        { id: 'tavern-light', style: 'tavern', name: '酒馆冷白', shortName: '黑白', sub: '利落极简灰白', mode: 'light', bg: '#f4f5f6', fg: '#141416', accent: '#1e2024', pairId: 'tavern-dark' },
        // 夜间系列 (7 款)
        { id: 'liquid-dark', style: 'liquid', name: '夜雾毛玻璃', shortName: '毛玻璃', sub: '琥珀暗透磨砂', mode: 'dark', bg: '#1b1817', fg: '#f2eee8', accent: '#cdb39b', pairId: 'liquid-light' },
        { id: 'eink-dark', style: 'eink', name: '暗夜极简', shortName: '极简', sub: '乌木几何线条', mode: 'dark', bg: '#181817', fg: '#dad9d2', accent: '#c4c2b8', pairId: 'eink-light' },
        { id: 'journal-dark', style: 'journal', name: '可可手账', shortName: '手账', sub: '栗棕纸与蜂蜜金', mode: 'dark', bg: '#473326', fg: '#fff1d9', accent: '#ffce80', pairId: 'journal-light' },
        { id: 'magazine-dark', style: 'magazine', name: '铅字夜刊', shortName: '报刊', sub: '油墨双线副刊', mode: 'dark', bg: '#191817', fg: '#eae6dd', accent: '#b39b90', pairId: 'magazine-light' },
        { id: 'neumorph-dark', style: 'neumorph', name: '暖炭柔胶', shortName: '柔胶', sub: '暗褐微雕质感', mode: 'dark', bg: '#262320', fg: '#e0dad0', accent: '#bfa38a', pairId: 'neumorph-light' },
        { id: 'neon-dark', style: 'neon', name: '暮光星卷', shortName: '星卷', sub: '紫檀香槟星轨', mode: 'dark', bg: '#1c1921', fg: '#ebe6f0', accent: '#d8c295', pairId: 'neon-light' },
        { id: 'tavern-dark', style: 'tavern', name: '酒馆炭黑', shortName: '黑白', sub: '纯净中性暗黑', mode: 'dark', bg: '#141415', fg: '#f1f1f3', accent: '#e4e4e7', pairId: 'tavern-light' },
    ];

    const LEGACY_THEME_MAP = {
        'parchment-light': 'magazine-light',
        'ruyao-light': 'eink-light',
        'ivory-light': 'tavern-light',
        'sakura-light': 'journal-light',
        'bamboo-light': 'neumorph-light',
        'vellum-light': 'liquid-light',
        'ink-dark': 'tavern-dark',
        'night-sepia': 'liquid-dark',
        'pine-dark': 'journal-dark',
        'starry-dark': 'neon-dark',
        'zitan-dark': 'magazine-dark',
        'pure-black': 'eink-dark',
    };

    const ACCENT_PRESETS = [
        { name: '暖陶灰', hex: '#b8a398' },
        { name: '鼠尾草', hex: '#86a388' },
        { name: '星光金', hex: '#cbb382' },
        { name: '藕荷紫', hex: '#9e8bb5' },
        { name: '朱砂印', hex: '#9e4c43' },
        { name: '雾暖灰', hex: '#8f8880' },
    ];

    const BG_PRESETS_LIGHT = [
        { name: '宣纸米', hex: '#f1eadf' },
        { name: '奶油燕麦', hex: '#f5efe6' },
        { name: '杏仁暖白', hex: '#faf4ea' },
        { name: '暖杏纸', hex: '#f6ede0' },
        { name: '樱花粉雾', hex: '#f7ecee' },
        { name: '暖桃粉雾', hex: '#f6eae6' },
        { name: '羊皮黄', hex: '#f2e4cc' },
        { name: '浅驼暖沙', hex: '#ede2d2' },
        { name: '浅藕荷', hex: '#f2ecf4' },
        { name: '暖雾灰', hex: '#efeeec' },
    ];

    const BG_PRESETS_DARK = [
        { name: '深暖灰', hex: '#191817' },
        { name: '暖岩灰', hex: '#211f1d' },
        { name: '暖咖褐', hex: '#1f1b18' },
        { name: '焦糖可可', hex: '#26201c' },
        { name: '胡桃深棕', hex: '#241d18' },
        { name: '暮光紫灰', hex: '#221e26' },
        { name: '暗红檀', hex: '#261d1e' },
    ];

    const FONT_FAMILIES = {
        follow: 'var(--mainFontFamily, inherit)',
        serif: '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", Georgia, serif',
        kaiti: '"LXGW WenKai", "Kaiti SC", "STKaiti", "KaiTi", "FangSong", serif',
        sans: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif',
    };

    const EXPORT_FORMATS = [
        { id: 'html', ext: 'html', mime: 'text/html;charset=utf-8', name: '离线阅读 HTML', desc: '单文件 · 目录跳转、上一篇和下一篇' },
        { id: 'doc', ext: 'doc', mime: 'application/msword;charset=utf-8', name: 'Word 文档 (.doc)', desc: '带中文书卷排版，适合 WPS / Word' },
        { id: 'md', ext: 'md', mime: 'text/markdown;charset=utf-8', name: 'Markdown (.md)', desc: '通用笔记文档，适合归档与二次编辑' },
        { id: 'txt', ext: 'txt', mime: 'text/plain;charset=utf-8', name: '纯文本 (.txt)', desc: '极简轻量，适配阅读器与 Kindle 转换' },
    ];

    const DEFAULT_TAG_CATEGORIES = [
        {
            id: 'type',
            name: '番外类型',
            icon: '📑',
            builtin: true,
            options: ['日常甜饼', 'IF平行线', '前传往事', '角色独白', '节日特典', '书信/论坛体', '剧情补完'],
        },
        {
            id: 'world',
            name: '世界观',
            icon: '🌍',
            builtin: true,
            options: ['原著向', '现代都市', '古风仙侠', '西幻魔法', '科幻赛博', '校园青春', '末世废土', '架空AU'],
        },
        {
            id: 'style',
            name: '文风类型',
            icon: '✒️',
            builtin: true,
            options: ['细腻慢热', '轻松欢脱', '虐恋刀子', '悬疑推演', '古雅书卷', '意识流', '甜宠治愈'],
        },
    ];

    const SAMPLE_TEMPLATES = [
        {
            id: 'tpl_sample_daily',
            title: '日常番外通用框架',
            content:
                '【番外指令｜不计入主线剧情】\n请以当前人物关系与性格为基准，为 {{char}} 与 {{user}} 撰写一篇独立日常番外。\n主题设定：{{cursor}}\n写作要求：注重环境细节与对话张力，节奏舒缓自然，约 1500 字，结尾留白。',
        },
        {
            id: 'tpl_sample_pov',
            title: '角色单人视角独白',
            content:
                '【番外指令｜独立视角】\n请切换至 {{char}} 的第一人称内心独白视角，回顾或补全以下片段：{{cursor}}\n要求：贴合原著人设，克制细腻，避免 OOC，不推进主线时间轴。',
        },
        {
            id: 'tpl_sample_if',
            title: '平行时空 IF 线剧场',
            content:
                '【番外指令｜平行世界 IF】\n保留 {{char}} 与 {{user}} 的核心性格底色，剥离原有主线包袱，构建如下平行世界情境：{{cursor}}\n要求：自然展开初遇或重逢的对手戏，细节丰满，独立成篇。',
        },
    ];

    const DEFAULT_COMPOSER = {
        enablePrefix: true,
        enableSuffix: true,
        draftPrefix: '【独立番外支线｜零主线污染声明】\n本次生成为独立番外剧场，请暂停主线剧情时间轴推进，暂时关闭所有代码块状态栏与数值面板，仅专注于文学叙事本身。',
        draftCore: '',
        draftSuffix: '【文风与收束约束】\n请采用细腻克制的第三人称笔触，多用环境光影、器物细节与人物微表情传递潜台词，字数约 1800~2500 字；结尾自然定格留有余韵，严禁输出文末行动选项或 OOC 总结。',
        prefixBlocks: [
            {
                id: 'pfx_clean',
                title: '独立番外·禁状态栏',
                content: '【独立番外支线｜零主线污染声明】\n本次生成为独立番外剧场，请暂停主线剧情时间轴推进，暂时关闭所有代码块状态栏与数值面板，仅专注于文学叙事本身。',
            },
            {
                id: 'pfx_keep_ui',
                title: '独立番外·保留状态栏',
                content: '【独立番外支线】\n以下为不计入正篇时间线的番外篇章，请保持当前角色人设与交互卡片格式，围绕指定情境展开独立故事：',
            },
            {
                id: 'pfx_pov_char',
                title: '{{char}}专属视角起手',
                content: '【番外视角锁定：{{char}}】\n请完全切入 {{char}} 的主观感知与隐秘心绪视角展开叙事，展现其在主线未曾袒露的侧面：',
            },
        ],
        suffixBlocks: [
            {
                id: 'sfx_literary',
                title: '细腻文学·留白禁OOC',
                content: '【文风与收束约束】\n请采用细腻克制的第三人称笔触，多用环境光影、器物细节与人物微表情传递潜台词，字数约 1800~2500 字；结尾自然定格留有余韵，严禁输出文末行动选项或 OOC 总结。',
            },
            {
                id: 'sfx_sweet',
                title: '轻快日常·生活感互动',
                content: '【文风与收束约束】\n基调轻松温情，富有烟火气与自然的对话推拉感，避免刻板抒情，约 1500 字左右，在温馨日常细节处收尾，不抛悬念钩子。',
            },
            {
                id: 'sfx_long',
                title: '长篇起承转合·3000字',
                content: '【篇幅与结构要求】\n请按完整的起承转合结构铺陈篇幅（目标 2800~3500 字），铺垫充分，情绪递进自然，严禁仓促快进，结尾严禁附带系统提示或选项。',
            },
        ],
    };

    const DEFAULT_REGEX_GROUPS = [
        { id: 'grp_default', name: '通用基础组', enabled: true },
        { id: 'grp_status', name: '状态栏与卡片组', enabled: true },
        { id: 'grp_clean', name: '纯净去水组', enabled: false },
    ];

    const DEFAULT_REGEX_RULES = [
        {
            id: 'rx_thinking',
            groupId: 'grp_default',
            name: '思维链 (Thinking)',
            pattern: '<(thinking|thought|think|reasoning)\\b[^>]*>([\\s\\S]*?)</\\1>',
            flags: 'gi',
            mode: 'fold',
            replaceString: '',
            trimStrings: [],
            enabled: true,
        },
        {
            id: 'rx_details',
            groupId: 'grp_status',
            name: '状态栏 / Details 块折叠',
            pattern: '<details[\\s\\S]*?</details>',
            flags: 'gi',
            mode: 'fold',
            replaceString: '',
            trimStrings: [],
            enabled: false,
        },
        {
            id: 'rx_ooc_hide',
            groupId: 'grp_clean',
            name: '文末括号 OOC 备注隐藏',
            pattern: '[（(]\\s*OOC[:：][\\s\\S]*?[)）]\\s*$',
            flags: 'gi',
            mode: 'hide',
            replaceString: '',
            trimStrings: [],
            enabled: true,
        },
    ];

    const DEFAULT_TEMPLATE_OPTIONS = {
        mode: 'replace',
        confirmReplace: true,
        autoCapture: true,
        replaceVars: true,
    };

    const DEFAULT_APPEARANCE = {
        theme: 'follow-st',
        lastDarkTheme: 'liquid-dark',
        lastLightTheme: 'liquid-light',
        shelfViewMode: 'hall', // 'hall' (拟物藏书架网格) | 'split' (分栏目录)
        readingMode: 'scroll', // 'scroll' (滚动) | 'paged' (左右翻页)
        immersiveSidebarHidden: false,
        fontSize: 16,
        lineHeight: 1.9,
        paragraphGap: 14,
        fontFamily: 'follow',
        sheetMaxWidth: 720,
        paragraphIndent: true,
        showModelColophon: true,
        floatOpacity: 0.96,
        paletteRevision: 2,
        customAccent: '',
        customThemeBg: '',
        useCustomColors: false,
        customBg: '#1b1817',
        customText: '#e8e2da',
        useSTNativeRender: true,
        autoRead: false,
        fullTextSearch: false,
        exportCleanFolded: false,
        exportIncludePrompt: false,
        exportKeepPalette: false,
        exportKeepRegexRender: true,
        exportFormat: 'html',
    };

    const stThemeSnapshot = {
        isDark: true,
        bg: '#141210',
        sheetBg: '#1b1815',
        text: '#e6ded3',
        muted: '#9b9184',
        border: '#38312a',
        accent: '#d9b26f',
    };

    const state = {
        captureEnabled: false,
        activeTab: 'stories',
        stories: [],
        selectedStoryId: null,
        hallReadingOpen: false,
        editingStory: false,
        editingTemplateId: null,
        editingRegexId: null,
        searchQuery: '',
        readFilter: '',
        selectedFilters: [], // ['__CURRENT__', '__FAV__', 'role::xxx', 'type::日常甜饼', ...]
        filterLogic: 'OR', // 'OR' | 'AND'
        batchMode: false,
        batchSelectedIds: new Set(),
        taggingTargetIds: [],
        viewingRegexGroupId: '__ALL__',
        readerOverrides: new Map(), // Per-entry preview only, never affects other entries or the rule editor.
        applyRegexInReader: true,
        dbReady: false,
        exportCtx: null,
        // 翻页与滚动状态
        pagedState: { page: 0, total: 1, pageWidth: 600, gap: 48, resizeObs: null },
        floatPagedState: { page: 0, total: 1, pageWidth: 380, gap: 36, resizeObs: null },
        lastRenderedStoryId: null,
        preserveScrollOnRerender: null,
        resumeToastTimer: null,
        // 自动平滑滚屏状态
        autoScroll: {
            active: false,
            speed: 1, // 0.5, 1, 2, 3
            rafId: null,
            lastTs: 0,
            carry: 0,
            target: 'main', // 'main' | 'float'
        },
        // 悬浮阅读小窗状态
        floatReader: {
            open: false,
            minimized: false,
            storyId: null,
        },
        // 沉浸阅读器 HUD 与目录书签状态
        hudVisible: true,
        tocTab: 'bookmarks',
        // Shadow DOM 隔离岛水合池
        pendingShadowIslands: new Map(),
        shadowSeq: 0,
    };

    function getCtx() {
        return typeof SillyTavern !== 'undefined' && SillyTavern.getContext ? SillyTavern.getContext() : {};
    }

    function isMobileOrWebView() {
        const ua = navigator.userAgent || '';
        return /Android|iPhone|iPad|iPod|Mobile|wv|WebView/i.test(ua) || window.innerWidth <= 768;
    }

    // =========================================================================
    // 1. 颜色采样与「跟随酒馆主题」实时同步引擎
    // =========================================================================
    function parseCssColor(colorStr) {
        if (!colorStr || colorStr === 'transparent' || colorStr === 'none') return null;
        const probe = document.createElement('span');
        probe.style.color = colorStr.trim();
        probe.style.display = 'none';
        document.body.appendChild(probe);
        const computed = getComputedStyle(probe).color;
        document.body.removeChild(probe);
        const m = computed.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
        if (!m) return null;
        return {
            r: Math.round(Number(m[1])),
            g: Math.round(Number(m[2])),
            b: Math.round(Number(m[3])),
            a: m[4] === undefined ? 1 : Number(m[4]),
        };
    }

    function blendColor(fg, bg) {
        const a = Math.max(0, Math.min(1, fg.a));
        return {
            r: Math.round(fg.r * a + bg.r * (1 - a)),
            g: Math.round(fg.g * a + bg.g * (1 - a)),
            b: Math.round(fg.b * a + bg.b * (1 - a)),
            a: 1,
        };
    }

    function shiftColor(c, delta) {
        const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
        return { r: clamp(c.r + delta), g: clamp(c.g + delta), b: clamp(c.b + delta), a: 1 };
    }

    function mixColor(c1, c2, ratio) {
        const t = Math.max(0, Math.min(1, ratio));
        return {
            r: Math.round(c1.r * (1 - t) + c2.r * t),
            g: Math.round(c1.g * (1 - t) + c2.g * t),
            b: Math.round(c1.b * (1 - t) + c2.b * t),
            a: 1,
        };
    }

    function toRgbStr(c) {
        return `rgb(${c.r}, ${c.g}, ${c.b})`;
    }

    function toRgbaStr(c, alpha) {
        return `rgba(${c.r}, ${c.g}, ${c.b}, ${alpha})`;
    }

    function getLuminance(c) {
        return (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) / 255;
    }

    function readRootVar(varNames) {
        const rootStyle = getComputedStyle(document.documentElement);
        const bodyStyle = getComputedStyle(document.body);
        for (const name of varNames) {
            const v = (rootStyle.getPropertyValue(name) || bodyStyle.getPropertyValue(name) || '').trim();
            if (v) {
                const parsed = parseCssColor(v);
                if (parsed) return parsed;
            }
        }
        return null;
    }

    function computeSillyTavernPalette() {
        const bodyBgRaw = parseCssColor(getComputedStyle(document.body).backgroundColor);
        const chatEl = document.getElementById('chat');
        const mesEl = document.querySelector('#chat .mes:not([is_user="true"])') || document.querySelector('#chat .mes');
        const mesBgRaw = mesEl ? parseCssColor(getComputedStyle(mesEl).backgroundColor) : null;
        const chatBgRaw = chatEl ? parseCssColor(getComputedStyle(chatEl).backgroundColor) : null;

        const varText = readRootVar(['--SmartThemeBodyColor', '--text_color']) || parseCssColor(getComputedStyle(document.body).color);
        const varBlur = readRootVar(['--SmartThemeBlurTintColor']);
        const varChat = readRootVar(['--SmartThemeChatTintColor']);
        const varBotMes = readRootVar(['--SmartThemeBotMesBlurTintColor']);
        const varBorder = readRootVar(['--SmartThemeBorderColor']);
        const varQuote = readRootVar(['--SmartThemeQuoteColor', '--SmartThemeEmColor']);

        const fallbackDark = varText ? getLuminance(varText) > 0.45 : true;
        const canvasBase =
            bodyBgRaw && bodyBgRaw.a > 0.2
                ? blendColor(bodyBgRaw, fallbackDark ? { r: 18, g: 18, b: 22, a: 1 } : { r: 244, g: 242, b: 238, a: 1 })
                : fallbackDark
                ? { r: 18, g: 18, b: 22, a: 1 }
                : { r: 244, g: 242, b: 238, a: 1 };

        const surfaceSource = varChat || varBlur || chatBgRaw || canvasBase;
        const bg = blendColor(surfaceSource, canvasBase);
        const isDark = getLuminance(bg) < 0.5;

        const sheetSource =
            (mesBgRaw && mesBgRaw.a > 0.08 ? mesBgRaw : null) ||
            (varBotMes && varBotMes.a > 0.08 ? varBotMes : null) ||
            (varBlur && varBlur.a > 0.08 ? varBlur : null);

        const sheetBg = sheetSource ? blendColor(sheetSource, bg) : shiftColor(bg, isDark ? 6 : 4);
        const headerBg = shiftColor(bg, isDark ? 5 : -5);
        const cardBg = shiftColor(bg, isDark ? 8 : 5);
        const cardActiveBg = shiftColor(cardBg, isDark ? 10 : -10);
        const inputBg = shiftColor(bg, isDark ? -4 : 6);
        const foldBg = shiftColor(sheetBg, isDark ? -4 : -5);

        const text = varText ? blendColor(varText, bg) : isDark ? { r: 230, g: 228, b: 224, a: 1 } : { r: 34, g: 34, b: 38, a: 1 };
        const textContent = mixColor(text, bg, 0.05);
        const textMuted = mixColor(text, bg, 0.42);

        const border = varBorder
            ? blendColor({ ...varBorder, a: Math.max(0.28, varBorder.a) }, bg)
            : mixColor(text, bg, 0.82);
        const borderStrong = mixColor(border, text, 0.25);

        let accent = isDark ? { r: 217, g: 178, b: 111, a: 1 } : { r: 140, g: 74, b: 39, a: 1 };
        if (varQuote) {
            const qBlended = blendColor(varQuote, bg);
            if (Math.abs(getLuminance(qBlended) - getLuminance(bg)) > 0.22) {
                accent = qBlended;
            }
        }
        const accentText = getLuminance(accent) > 0.52 ? { r: 18, g: 18, b: 20, a: 1 } : { r: 250, g: 250, b: 250, a: 1 };

        return {
            isDark,
            vars: {
                '--ssb-bg': toRgbStr(bg),
                '--ssb-bg-header': toRgbStr(headerBg),
                '--ssb-bg-sidebar': toRgbStr(bg),
                '--ssb-bg-card': toRgbStr(cardBg),
                '--ssb-bg-card-active': toRgbStr(cardActiveBg),
                '--ssb-bg-input': toRgbStr(inputBg),
                '--ssb-bg-reader': toRgbStr(bg),
                '--ssb-bg-sheet': toRgbStr(sheetBg),
                '--ssb-bg-fold': toRgbStr(foldBg),
                '--ssb-border': toRgbStr(border),
                '--ssb-border-strong': toRgbStr(borderStrong),
                '--ssb-text': toRgbStr(text),
                '--ssb-text-content': toRgbStr(textContent),
                '--ssb-text-muted': toRgbStr(textMuted),
                '--ssb-accent': toRgbStr(accent),
                '--ssb-accent-soft': toRgbaStr(accent, 0.15),
                '--ssb-accent-text': toRgbStr(accentText),
            },
            snapshot: {
                isDark,
                bg: toRgbStr(bg),
                sheetBg: toRgbStr(sheetBg),
                text: toRgbStr(textContent),
                muted: toRgbStr(textMuted),
                border: toRgbStr(border),
                accent: toRgbStr(accent),
            },
        };
    }

    const FOLLOW_VAR_KEYS = [
        '--ssb-bg',
        '--ssb-bg-header',
        '--ssb-bg-sidebar',
        '--ssb-bg-card',
        '--ssb-bg-card-active',
        '--ssb-bg-input',
        '--ssb-bg-reader',
        '--ssb-bg-sheet',
        '--ssb-bg-fold',
        '--ssb-border',
        '--ssb-border-strong',
        '--ssb-text',
        '--ssb-text-content',
        '--ssb-text-muted',
        '--ssb-accent',
        '--ssb-accent-soft',
        '--ssb-accent-text',
        '--ssb-neu-out',
        '--ssb-neu-out-sm',
        '--ssb-neu-in',
        '--ssb-shadow',
    ];

    // =========================================================================
    // 2. 当前账户的服务端目录、只读旧藏及按需加载
    // =========================================================================
    const library = new StoryStore(new TavernFiles(getCtx));
    const legacyShelf = new LegacyShelf();
    const sync = {
        loading: null, busy: false, error: '', message: '', legacyError: '', legacyCount: null,
        legacyOwner: '', legacy: null, legacyKeys: new Map(), render: 0, floating: 0,
    };
    const details = new Map();
    const loadedVersions = new WeakMap();
    const loadingBodies = new Map();
    let shelfGeneration = 0;

    function storageError(error) {
        const message = error?.message || '未能完成数据操作';
        if (error?.remote || error?.cause?.remote) {
            sync.error = message;
            if (library.pendingItems().length && !library.blocked) sync.writeError = message;
        }
        if (library.blocked) {
            // ST may have changed the session cookie in another tab. Never
            // leave a prompt editor, pending import, or prior account visible.
            state.stories = [];
            state.captureEnabled = false;
            clearTimeout(captureTimer);
            clearPromptLinks();
            closeFloatingReader();
            closeModal();
            closeChoices();
            sync.legacy?.close();
            sync.legacy = null;
            sync.legacyKeys.clear();
            state.dbReady = false;
            invalidateDetails();
            $('#ssb-story-list, #ssb-story-reader, #ssb-float-body, #ssb-prompt-cards, #ssb-template-grid-wrap, #ssb-regex-cards').empty();
            $('#ssb-modal textarea, #ssb-prompt-query, #ssb-rx-query').val('');
            $('#ssb-ext-capture-toggle').prop({ checked: false, disabled: true });
            sync.error = message;
        }
        sync.message = message;
        updateStorageStatus();
        notify('error', escapeHtml(message));
    }

    function invalidateDetails() {
        shelfGeneration++;
        details.clear();
        loadingBodies.clear();
        sync.render++;
        sync.floating++;
        cancelSearch();
    }

    function setCatalog(stories) {
        invalidateDetails();
        state.stories = stories;
        if (!stories.some(s => s.id === state.selectedStoryId)) {
            state.selectedStoryId = null;
            state.hallReadingOpen = false;
            state.editingStory = false;
            $('#ssb-panel-stories').removeClass('mobile-reading hall-reading');
        }
        const ids = new Set(stories.map(s => s.id));
        for (const id of state.batchSelectedIds) if (!ids.has(id)) state.batchSelectedIds.delete(id);
        if (state.floatReader.open && !ids.has(state.floatReader.storyId)) closeFloatingReader();
        if (state.searchQuery) searchBodies();
    }

    async function checkLegacy() {
        try {
            sync.legacyCount = await legacyShelf.count();
            sync.legacyOwner = sync.legacyCount ? await library.local.owner() || '' : '';
            sync.legacyError = '';
        } catch (error) {
            sync.legacyCount = null;
            sync.legacyError = '旧库读取失败，' + error.message;
        }
    }

    function loadGlobalShelf(fresh = false) {
        if (sync.loading) return sync.loading;
        sync.loading = (async () => {
            const legacy = checkLegacy();
            try {
                const catalog = await library.refresh(fresh);
                sync.error = '';
                state.dbReady = true;
                if (!sync.legacy && !state.editingStory) setCatalog(catalog);
            } catch (error) {
                sync.error = error.message;
                if (library.blocked) storageError(error);
            } finally {
                await legacy;
                sync.migrated = sync.legacyCount > 0 && readPref('migratedCount', 0) === sync.legacyCount;
                sync.loading = null;
                updateStorageStatus();
            }
        })();
        updateStorageStatus();
        return sync.loading;
    }

    async function readStory(meta, cache = false) {
        if (!meta) throw new Error('没有选中篇目');
        if (details.has(meta.id)) return details.get(meta.id);
        const generation = shelfGeneration;
        const task = loadingBodies.get(meta.id) || (async () => {
            const revision = !sync.legacy && library.revision(meta.id);
            const story = sync.legacy
                ? normalizeStoryRecord(await sync.legacy.get(sync.legacyKeys.get(meta.id)))
                : await library.detail(meta.id);
            story.id = meta.id;
            if (revision) loadedVersions.set(story, revision);
            return story;
        })();
        loadingBodies.set(meta.id, task);
        try {
            const story = await task;
            if (generation !== shelfGeneration) throw new Error('目录已变化，请重新打开篇目');
            if (cache) {
                details.set(meta.id, story);
                if (details.size > 4) details.delete(details.keys().next().value);
            }
            return story;
        } finally {
            if (loadingBodies.get(meta.id) === task) loadingBodies.delete(meta.id);
        }
    }

    function showReadError(container, error, retry) {
        if (library.blocked) return storageError(error);
        container.empty();
        const box = $('<div class="ssb-empty">').text('读取失败，' + error.message).appendTo(container);
        $('<button type="button" class="ssb-btn">重试</button>').appendTo(box).on('click', retry);
        $('<button type="button" class="ssb-btn">返回藏书阁</button>').appendTo(box).on('click', () => {
            if (container.is('#ssb-float-body')) return closeFloatingReader();
            state.hallReadingOpen = state.editingStory = false;
            $('#ssb-panel-stories').removeClass('mobile-reading hall-reading');
            updateModalReadingClasses();
        });
    }

    function writable() {
        if (!sync.legacy) return true;
        tell('旧藏仅供查看，请在数据管理中迁移后再修改');
        return false;
    }

    async function saveField(story, kind, value) {
        if (!writable()) return false;
        try {
            const meta = await library.save(story.id, kind, value);
            const card = state.stories.find(s => s.id === story.id);
            if (meta && card && !sync.legacy) {
                const progress = card.scrollProgress;
                if (kind === 'readStatus') delete card.readConflict;
                Object.assign(card, meta);
                if (kind !== 'progress' && scrollSaveTimers.has(story.id)) card.scrollProgress = progress;
                const detail = details.get(story.id);
                if (detail) {
                    const field = kind === 'cover' ? 'v3Cover' : kind === 'progress' ? 'scrollProgress' : kind;
                    if (kind === 'readStatus') {
                        Object.assign(detail, { readStatus: meta.readStatus, readAt: meta.readAt, readSource: meta.readSource });
                    } else detail[field] = value;
                    if (kind === 'character' && loadedVersions.has(detail)) {
                        loadedVersions.get(detail).character = library.revision(story.id).character;
                    }
                }
            }
            updateStorageStatus();
            return true;
        } catch (error) {
            storageError(error);
            return false;
        }
    }

    const search = { generation: 0, hits: new Set(), timer: null, busy: false, failed: false };
    function cancelSearch() {
        search.generation++;
        clearTimeout(search.timer);
        search.hits.clear();
        search.busy = search.failed = false;
    }

    function matchesMetadata(s, query) {
        return [s.title, s.character, s.model, s.tags.join(' '), s.excerpt].some(text => text?.toLowerCase().includes(query));
    }

    function searchBodies() {
        cancelSearch();
        const query = state.searchQuery.trim().toLowerCase();
        if (!query || !getSettings().appearance.fullTextSearch) return;
        const generation = search.generation;
        search.busy = true;
        search.timer = setTimeout(async () => {
            const candidates = state.stories.filter(s => !matchesMetadata(s, query));
            try {
                await mapLimit(candidates, async meta => {
                    if (generation !== search.generation) return;
                    const record = await readStory(meta);
                    if (generation === search.generation && [record.content, record.promptText].some(s => s.toLowerCase().includes(query))) {
                        search.hits.add(meta.id);
                    }
                }, 3);
            } catch (error) {
                if (generation !== search.generation) return;
                search.failed = true;
                storageError(error);
            }
            if (generation !== search.generation) return;
            search.busy = false;
            if (state.activeTab === 'stories') renderStoriesPanel({ shelfOnly: true });
        }, 550);
    }

    // =========================================================================
    // 3. 插件全局设置与平滑数据迁移 (v2 -> v3 无损升级)
    // =========================================================================
    function getSettings() {
        const ctx = getCtx();
        if (!ctx.extensionSettings) ctx.extensionSettings = {};
        if (!ctx.extensionSettings[MODULE_NAME]) {
            ctx.extensionSettings[MODULE_NAME] = {};
        }
        const cfg = ctx.extensionSettings[MODULE_NAME];

        if (!Array.isArray(cfg.templates)) cfg.templates = [];
        if (!cfg.templateOptions || typeof cfg.templateOptions !== 'object') {
            cfg.templateOptions = { ...DEFAULT_TEMPLATE_OPTIONS };
        } else {
            cfg.templateOptions = { ...DEFAULT_TEMPLATE_OPTIONS, ...cfg.templateOptions };
        }

        if (!Array.isArray(cfg.prompts)) cfg.prompts = [];
        // 旧版全局关联不能跨聊天或刷新沿用。
        if (cfg.activePromptId != null) {
            cfg.activePromptId = null;
            saveGlobalSettings();
        }

        // 三段式指令组合器配置
        if (!cfg.composer || typeof cfg.composer !== 'object') {
            cfg.composer = JSON.parse(JSON.stringify(DEFAULT_COMPOSER));
        } else {
            if (!Array.isArray(cfg.composer.prefixBlocks)) {
                cfg.composer.prefixBlocks = JSON.parse(JSON.stringify(DEFAULT_COMPOSER.prefixBlocks));
            }
            if (!Array.isArray(cfg.composer.suffixBlocks)) {
                cfg.composer.suffixBlocks = JSON.parse(JSON.stringify(DEFAULT_COMPOSER.suffixBlocks));
            }
            if (typeof cfg.composer.enablePrefix !== 'boolean') cfg.composer.enablePrefix = true;
            if (typeof cfg.composer.enableSuffix !== 'boolean') cfg.composer.enableSuffix = true;
            if (typeof cfg.composer.draftPrefix !== 'string') cfg.composer.draftPrefix = DEFAULT_COMPOSER.draftPrefix;
            if (typeof cfg.composer.draftCore !== 'string') cfg.composer.draftCore = '';
            if (typeof cfg.composer.draftSuffix !== 'string') cfg.composer.draftSuffix = DEFAULT_COMPOSER.draftSuffix;
        }

        // 多维分类与自定义分组标签配置
        if (!Array.isArray(cfg.tagCategories) || !cfg.tagCategories.length) {
            cfg.tagCategories = JSON.parse(JSON.stringify(DEFAULT_TAG_CATEGORIES));
        } else {
            cfg.tagCategories.forEach((cat) => {
                if (!Array.isArray(cat.options)) cat.options = [];
                if (!cat.icon) cat.icon = '🏷';
            });
        }
        if (!Array.isArray(cfg.captureDefaultTags)) cfg.captureDefaultTags = [];

        // 正则分组与规则配置
        if (!Array.isArray(cfg.regexGroups) || !cfg.regexGroups.length) {
            cfg.regexGroups = JSON.parse(JSON.stringify(DEFAULT_REGEX_GROUPS));
        }
        const validGroupIds = new Set(cfg.regexGroups.map((g) => g.id));
        const fallbackGrpId = cfg.regexGroups[0].id;

        if (!Array.isArray(cfg.regexRules)) {
            cfg.regexRules = DEFAULT_REGEX_RULES.map((r) => ({ ...r }));
        } else {
            cfg.regexRules.forEach((r) => {
                if (typeof r.replaceString !== 'string') r.replaceString = '';
                if (!Array.isArray(r.trimStrings)) r.trimStrings = [];
                if (!r.groupId || !validGroupIds.has(r.groupId)) {
                    r.groupId = fallbackGrpId;
                }
            });
        }

        if (!cfg.appearance || typeof cfg.appearance !== 'object') {
            cfg.appearance = { ...DEFAULT_APPEARANCE };
        } else {
            cfg.appearance = { ...DEFAULT_APPEARANCE, ...migrateThemePresets(cfg.appearance) };
        }
        if (LEGACY_THEME_MAP[cfg.appearance.theme]) {
            cfg.appearance.theme = LEGACY_THEME_MAP[cfg.appearance.theme];
        }
        if (LEGACY_THEME_MAP[cfg.appearance.lastDarkTheme]) {
            cfg.appearance.lastDarkTheme = LEGACY_THEME_MAP[cfg.appearance.lastDarkTheme];
        }
        if (LEGACY_THEME_MAP[cfg.appearance.lastLightTheme]) {
            cfg.appearance.lastLightTheme = LEGACY_THEME_MAP[cfg.appearance.lastLightTheme];
        }
        if (cfg.appearance.theme !== 'follow-st' && !THEMES.some((t) => t.id === cfg.appearance.theme)) {
            cfg.appearance.theme = 'liquid-dark';
        }
        if (!THEMES.some((t) => t.id === cfg.appearance.lastDarkTheme)) {
            cfg.appearance.lastDarkTheme = 'liquid-dark';
        }
        if (!THEMES.some((t) => t.id === cfg.appearance.lastLightTheme)) {
            cfg.appearance.lastLightTheme = 'liquid-light';
        }
        return cfg;
    }

    function saveGlobalSettings() {
        if (library.blocked) return;
        const ctx = getCtx();
        if (typeof ctx.saveSettingsDebounced === 'function') {
            ctx.saveSettingsDebounced();
        }
    }

    // =========================================================================
    // 4. 通用工具与多源 AI 执笔模型名称抓取
    // =========================================================================
    function escapeHtml(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function formatNow() {
        return formatTimestamp(Date.now());
    }

    function sanitizeFilename(name) {
        return String(name || '番外').replace(/[\\/:*?"<>|]/g, '_').slice(0, 68);
    }

    const ICON_PATHS = {
        float: '<rect width="18" height="14" x="3" y="3" rx="2"/><rect width="9" height="6" x="12" y="13" rx="1.5"/>',
        sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
        moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
        palette: '<circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2Z"/>',
        close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
        book: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
        layers: '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
        sparkles: '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/>',
        grid: '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
        list: '<line x1="8" x2="21" y1="6" y2="6"/><line x1="8" x2="21" y1="12" y2="12"/><line x1="8" x2="21" y1="18" y2="18"/><line x1="3" x2="3.01" y1="6" y2="6"/><line x1="3" x2="3.01" y1="12" y2="12"/><line x1="3" x2="3.01" y1="18" y2="18"/>',
        search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
        bolt: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
        checkSquare: '<path d="m9 11 3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
        download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
        upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/>',
        arrowUpDown: '<path d="m21 16-4 4-4-4"/><path d="M17 20V4"/><path d="m3 8 4-4 4 4"/><path d="M7 4v16"/>',
        tag: '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/>',
        star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
        starFilled: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" fill="currentColor"/>',
        trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
        scroll: '<path d="M19 17V5a2 2 0 0 0-2-2H4"/><path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3"/>',
        play: '<polygon points="6 3 20 12 6 21 6 3"/>',
        pause: '<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>',
        copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
        edit: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
        arrowLeft: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
        arrowUp: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
        chevronLeft: '<path d="m15 18-6-6 6-6"/>',
        chevronRight: '<path d="m9 18 6-6-6-6"/>',
        send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
        save: '<path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7"/><path d="M7 3v4a1 1 0 0 0 1 1h7"/>',
        folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
        rotateCcw: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
        sidebar: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
        maximize: '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/>',
        minimize: '<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" x2="21" y1="10" y2="3"/><line x1="3" x2="10" y1="21" y2="14"/>',
        monitor: '<rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/>',
        minus: '<path d="M5 12h14"/>',
        grip: '<circle cx="9" cy="12" r="1"/><circle cx="9" cy="5" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="19" r="1"/>',
        pipette: '<path d="m2 22 1-1h3l9-9"/><path d="M3 21v-3l9-9"/><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z"/>',
        sliders: '<line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/>',
        inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
        smartphone: '<rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/>',
        check: '<path d="M20 6 9 17l-5-5"/>',
        bookmark: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>',
        plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
    };

    function iconSvg(name, extraClass = '') {
        const body = ICON_PATHS[name] || ICON_PATHS.sparkles;
        return `<svg class="ssb-icon ${extraClass}" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
    }

    function formatVarsPillHtml(rawText) {
        return escapeHtml(rawText).replace(/\{\{\s*(char|user|cursor)\s*\}\}/gi, (_, key) => {
            const lower = key.toLowerCase();
            return `<span class="ssb-var-pill">{{${escapeHtml(lower)}}}</span>`;
        });
    }

    function parseHex(hex) {
        const clean = String(hex || '#888888').replace('#', '').trim();
        const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0').slice(0, 6);
        const num = parseInt(full, 16) || 0;
        return {
            r: (num >> 16) & 255,
            g: (num >> 8) & 255,
            b: num & 255,
        };
    }

    function rgbToHex(r, g, b) {
        const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
        return '#' + [clamp(r), clamp(g), clamp(b)].map((v) => v.toString(16).padStart(2, '0')).join('');
    }

    function hexToRgba(hex, alpha) {
        const { r, g, b } = parseHex(hex);
        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }

    function mixHex(hexA, hexB, weightA) {
        const a = parseHex(hexA);
        const b = parseHex(hexB);
        const w = Math.max(0, Math.min(1, weightA));
        return rgbToHex(
            a.r * w + b.r * (1 - w),
            a.g * w + b.g * (1 - w),
            a.b * w + b.b * (1 - w)
        );
    }

    function shiftHex(hex, delta) {
        const { r, g, b } = parseHex(hex);
        return rgbToHex(r + delta, g + delta, b + delta);
    }

    function relativeLuminance(hex) {
        const { r, g, b } = parseHex(hex);
        const norm = (v) => {
            const s = v / 255;
            return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * norm(r) + 0.7152 * norm(g) + 0.0722 * norm(b);
    }

    async function copyText(text) {
        try {
            if (navigator.clipboard && window.isSecureContext) {
                await navigator.clipboard.writeText(text);
                return true;
            }
        } catch (_) {
            // fallback
        }
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', 'readonly');
        ta.style.position = 'fixed';
        ta.style.top = '-9999px';
        ta.style.left = '-9999px';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, ta.value.length);
        let ok = false;
        try {
            ok = document.execCommand('copy');
        } catch (_) {
            ok = false;
        }
        document.body.removeChild(ta);
        return ok;
    }

    function downloadViaBlob(filename, content, mime) {
        const blob = new Blob(['\uFEFF', content], { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.rel = 'noopener';
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        }, 2500);
    }

    function downloadViaDataUrl(filename, content, mime) {
        const bytes = new TextEncoder().encode('\uFEFF' + content);
        let binary = '';
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
        }
        const base64 = btoa(binary);
        const cleanMime = String(mime || 'application/octet-stream').split(';')[0];
        const a = document.createElement('a');
        a.href = `data:${cleanMime};base64,${base64}`;
        a.download = filename;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => document.body.removeChild(a), 1500);
    }

    async function shareFileNative(filename, content, mime, title) {
        if (typeof navigator.share !== 'function') {
            return { ok: false, reason: 'unsupported' };
        }
        try {
            const file = new File(['\uFEFF', content], filename, { type: mime.split(';')[0] });
            if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
                await navigator.share({ title: title || filename, files: [file] });
                return { ok: true, mode: 'file' };
            }
            await navigator.share({ title: title || filename, text: content });
            return { ok: true, mode: 'text' };
        } catch (err) {
            if (err && err.name === 'AbortError') {
                return { ok: false, reason: 'cancelled' };
            }
            return { ok: false, reason: 'error', err };
        }
    }

    async function triggerSmartDownloadOrShare(filename, content, mime, title) {
        if (isMobileOrWebView() && typeof navigator.share === 'function') {
            const res = await shareFileNative(filename, content, mime, title);
            if (res.ok) {
                notify('success', '已调起系统分享保存');
                return;
            }
            if (res.reason === 'cancelled') return;
        }
        try {
            downloadViaBlob(filename, content, mime);
            notify('success', `已导出：${filename}`);
        } catch (_) {
            downloadViaDataUrl(filename, content, mime);
            notify('info', `已使用兼容模式导出：${filename}`);
        }
    }

    function notify(type, msg) {
        if (window.toastr && typeof window.toastr[type] === 'function') {
            window.toastr[type](msg, '番外录');
        } else {
            console.log(`[番外录][${type}] ${msg}`);
        }
    }

    function stripHtmlToPlainText(html) {
        const tpl = document.createElement('template');
        tpl.innerHTML = String(html ?? '');
        tpl.content.querySelectorAll('style, script').forEach((el) => el.remove());
        return (tpl.content.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
    }

    /** 精准抓取生成该楼层使用的 AI 模型名称 */
    function detectMessageModel(msg) {
        if (msg && msg.extra) {
            if (typeof msg.extra.model === 'string' && msg.extra.model.trim()) {
                return msg.extra.model.trim();
            }
        }
        const ctx = getCtx();
        const oai = ctx.chatCompletionSettings || window.oai_settings || {};
        const src = String(oai.chat_completion_source || '').toLowerCase();
        const sourceModelMap = {
            openai: oai.openai_model,
            claude: oai.claude_model,
            makersuite: oai.google_model,
            vertexai: oai.vertexai_model || oai.google_model,
            openrouter: oai.openrouter_model,
            custom: oai.custom_model,
            deepseek: oai.deepseek_model,
            mistralai: oai.mistralai_model,
            cohere: oai.cohere_model,
            perplexity: oai.perplexity_model,
            groq: oai.groq_model,
            xai: oai.grok_model,
            ai21: oai.ai21_model,
             zerooneai: oai.zerooneai_model,
        };
        if (src && sourceModelMap[src]) {
            return String(sourceModelMap[src]).trim();
        }
        if (typeof ctx.getChatCompletionModel === 'function') {
            try {
                const m = ctx.getChatCompletionModel();
                if (m) return String(m).trim();
            } catch (_) {
                // ignore
            }
        }
        if (msg?.extra?.api) {
            return String(msg.extra.api).trim();
        }
        return '';
    }

    // =========================================================================
    // 5. v3.0 核心渲染引擎：HTML 保护岛 + Shadow DOM 隔离 + 智能中文段落缩进归一化
    // =========================================================================
    function buildSafeRegex(pattern, flags) {
        const cleanFlags = String(flags || 'gi').replace(/[^gimsuy]/g, '');
        const finalFlags = cleanFlags.includes('g') ? cleanFlags : `${cleanFlags}g`;
        return new RegExp(pattern, finalFlags);
    }

    function parseRegexLiteral(rawPattern, fallbackFlags = 'gi') {
        const str = String(rawPattern ?? '').trim();
        if (!str) return { pattern: '', flags: fallbackFlags };
        if (str.startsWith('/')) {
            const lastSlash = str.lastIndexOf('/');
            if (lastSlash > 0) {
                const candidateFlags = str.slice(lastSlash + 1);
                if (/^[gimsuy]*$/.test(candidateFlags)) {
                    const body = str.slice(1, lastSlash).replace(/\\\//g, '/');
                    return { pattern: body, flags: candidateFlags || fallbackFlags };
                }
            }
        }
        return { pattern: str, flags: fallbackFlags };
    }

    function runSingleRegexRule(text, pattern, flags, replaceTemplate, trimStrings = []) {
        const rx = buildSafeRegex(pattern, flags);
        const trims = Array.isArray(trimStrings) ? trimStrings.filter((t) => typeof t === 'string' && t.length > 0) : [];

        return String(text ?? '').replace(rx, (...args) => {
            const rawMatch = args[0];
            if (rawMatch === undefined) return rawMatch;

            let groups = undefined;
            let tailIdx = args.length - 1;
            if (typeof args[tailIdx] === 'object' && args[tailIdx] !== null) {
                groups = args[tailIdx];
                tailIdx -= 1;
            }
            const fullStr = args[tailIdx];
            const offset = args[tailIdx - 1];
            const captures = args.slice(1, tailIdx - 1);

            let filteredMatch = rawMatch;
            for (const tr of trims) {
                filteredMatch = filteredMatch.split(tr).join('');
            }

            const tpl = String(replaceTemplate ?? '').replace(/\{\{match\}\}/gi, () => filteredMatch.replace(/\$/g, '$$$$'));
            return tpl.replace(/\$(\$|&|`|'|\d{1,2}|<[^>]+>)/g, (tok, key) => {
                if (key === '$') return '$';
                if (key === '&') return filteredMatch;
                if (key === '`') return fullStr.slice(0, offset);
                if (key === "'") return fullStr.slice(offset + rawMatch.length);
                if (key.startsWith('<') && key.endsWith('>')) {
                    const gName = key.slice(1, -1);
                    return groups && groups[gName] !== undefined ? groups[gName] : '';
                }
                const num = Number(key);
                if (num >= 1 && num <= captures.length) {
                    let val = captures[num - 1] ?? '';
                    for (const tr of trims) {
                        val = val.split(tr).join('');
                    }
                    return val;
                }
                return tok;
            });
        });
    }

    /** 获取当前生效的独立正则规则（支持正则分组开关 & 阅读器临时分组独享覆盖） */
    function readerOverride(id) {
        return state.readerOverrides.get(id) || '__ACTIVE__';
    }

    function getEffectiveRegexRules(override = '__ACTIVE__') {
        const cfg = getSettings();
        if (override === '__OFF__') return [];
        const enabledGroups = new Set(
            cfg.regexGroups.filter((g) => g.enabled !== false).map((g) => g.id)
        );
        return cfg.regexRules.filter((r) => {
            if (!r.enabled || !r.pattern) return false;
            if (override && override !== '__ACTIVE__') {
                return r.groupId === override;
            }
            return enabledGroups.has(r.groupId);
        });
    }

    function collectSillyTavernRegexScripts(storyCharName, includeGlobalAndPreset = true) {
        const ctx = getCtx();
        const collected = [];
        const seen = new Set();
        const pushScripts = (arr) => {
            if (!Array.isArray(arr)) return;
            for (const item of arr) {
                if (!item || item.disabled === true) continue;
                if (typeof item.findRegex !== 'string' || !item.findRegex.trim()) continue;
                if (
                    Array.isArray(item.placement) &&
                    item.placement.length > 0 &&
                    !item.placement.some((p) => Number(p) === 2 || String(p) === '2')
                ) {
                    continue;
                }
                if (item.promptOnly === true) continue;
                const dedupeKey = `${item.id || ''}|${item.findRegex}|${item.replaceString || ''}`;
                if (seen.has(dedupeKey)) continue;
                seen.add(dedupeKey);
                collected.push(item);
            }
        };

        if (includeGlobalAndPreset) {
            pushScripts(ctx.extensionSettings?.regex);
            pushScripts(ctx.chatCompletionSettings?.extensions?.regex_scripts);
            if (typeof window !== 'undefined') {
                pushScripts(window.oai_settings?.extensions?.regex_scripts);
            }
        }

        if (Array.isArray(ctx.characters)) {
            let targetChar = null;
            if (storyCharName && storyCharName !== '未命名角色') {
                targetChar = ctx.characters.find((c) => c && c.name === storyCharName) || null;
            }
            if (!targetChar && ctx.characterId !== undefined && ctx.characters[ctx.characterId]) {
                targetChar = ctx.characters[ctx.characterId];
            }
            pushScripts(targetChar?.data?.extensions?.regex_scripts);
        }
        return collected;
    }

    function applySillyTavernRegexList(text, scripts, storyCharName = '') {
        let out = String(text ?? '');
        const ctx = getCtx();
        const charName = (storyCharName && storyCharName !== '未命名角色' ? storyCharName : '') || ctx.name2 || '';
        const userName = ctx.name1 || '';
        for (const sc of scripts) {
            try {
                let rawFind = sc.findRegex;
                if (sc.substituteRegex && Number(sc.substituteRegex) > 0) {
                    rawFind = rawFind.replace(/\{\{char\}\}/gi, charName).replace(/\{\{user\}\}/gi, userName);
                }
                const { pattern, flags } = parseRegexLiteral(rawFind, 'gi');
                if (!pattern) continue;
                let repl = sc.replaceString || '';
                if (charName) repl = repl.replace(/\{\{char\}\}/gi, charName);
                if (userName) repl = repl.replace(/\{\{user\}\}/gi, userName);
                out = runSingleRegexRule(out, pattern, flags, repl, sc.trimStrings || []);
            } catch (err) {
                console.warn(`[番外录] 酒馆正则 "${sc.scriptName || ''}" 执行跳过:`, err);
            }
        }
        return out;
    }

    function sanitizeRenderedHtml(html, allowStyleTag = true) {
        const tpl = document.createElement('template');
        tpl.innerHTML = String(html ?? '');

        const blockedTags = new Set(['SCRIPT', 'IFRAME', 'OBJECT', 'EMBED', 'APPLET', 'META', 'LINK', 'BASE', 'FORM']);
        const urlAttrs = new Set(['href', 'src', 'action', 'formaction', 'xlink:href', 'poster']);

        const walk = (root) => {
            const children = Array.from(root.children || []);
            for (const el of children) {
                const tag = el.tagName ? el.tagName.toUpperCase() : '';
                if (blockedTags.has(tag) || (!allowStyleTag && tag === 'STYLE')) {
                    el.remove();
                    continue;
                }
                if (tag === 'STYLE') {
                    let cssText = el.textContent || '';
                    cssText = cssText
                        .replace(/@import[\s\S]*?;/gi, '')
                        .replace(/expression\s*\(/gi, '/*blocked*/(')
                        .replace(/javascript\s*:/gi, '');
                    el.textContent = cssText;
                    continue;
                }
                for (const attr of Array.from(el.attributes || [])) {
                    const name = attr.name.toLowerCase();
                    const val = (attr.value || '').trim();
                    if (name.startsWith('on')) {
                        el.removeAttribute(attr.name);
                        continue;
                    }
                    if (urlAttrs.has(name) && /^(javascript|vbscript|data:text\/html)/i.test(val.replace(/\s+/g, ''))) {
                        el.removeAttribute(attr.name);
                        continue;
                    }
                    if (name === 'style' && /(expression\s*\(|javascript\s*:)/i.test(val)) {
                        el.removeAttribute(attr.name);
                    }
                }
                walk(el);
            }
        };

        walk(tpl.content);
        const wrapper = document.createElement('div');
        wrapper.appendChild(tpl.content.cloneNode(true));
        return wrapper.innerHTML;
    }

    function renderNewspaperCardHtml(inner) {
        const raw = stripHtmlToPlainText(inner).replace(/\s+/g, ' ').trim();
        if (!raw) return '';
        let poetic = '';
        let mainPart = raw;
        const starIdx = mainPart.indexOf('✦');
        if (starIdx !== -1) {
            poetic = mainPart.slice(starIdx + 1).trim();
            mainPart = mainPart.slice(0, starIdx).trim();
        }
        const hashParts = mainPart.split('#').map((s) => s.trim()).filter(Boolean);
        const firstSeg = hashParts[0] || '';
        let dateStr = firstSeg;
        let author = '';
        const slashIdx = firstSeg.indexOf('/');
        if (slashIdx !== -1) {
            dateStr = firstSeg.slice(0, slashIdx).trim();
            author = firstSeg.slice(slashIdx + 1).trim();
        }
        dateStr = dateStr.replace(/\s*\|\s*/g, ' · ');
        const title = hashParts[1] || '';
        const quote = hashParts[2] || '';
        const location = hashParts[3] || '';

        if (hashParts.length <= 1 && !starIdx) {
            return `<div class="ssb-newspaper-card"><div class="ssb-np-date">📰 邸报轶闻</div><div class="ssb-np-quote">${escapeHtml(raw)}</div></div>`;
        }

        return `
            <div class="ssb-newspaper-card">
                ${dateStr ? `<div class="ssb-np-date">${escapeHtml(dateStr)}</div>` : ''}
                ${title ? `<div class="ssb-np-title">${escapeHtml(title)}</div>` : ''}
                ${location ? `<div class="ssb-np-loc">${escapeHtml(location)}</div>` : ''}
                ${quote ? `<div class="ssb-np-quote">${escapeHtml(quote)}</div>` : ''}
                ${
                    author || poetic
                        ? `<div class="ssb-np-footer">
                               ${author ? `<div>${escapeHtml(author)}</div>` : ''}
                               ${poetic ? `<div>${escapeHtml(poetic)}</div>` : ''}
                           </div>`
                        : ''
                }
            </div>
        `;
    }

    /**
     * 扫描并保护顶层完整多行块级 HTML（如 <div>...</div> / <details>...</details> / <table>...</table>），
     * 防止后续换行分段器按单行 \n 将多行 HTML 劈碎，或被 Markdown 将 4 空格缩进转成代码块！
     */
    function extractBalancedTopLevelHtmlBlocks(input, registerInlineIsland, registerShadowIsland) {
        const blockTagRx = /<(div|section|article|table|details|aside|header|footer|figure|svg|blockquote|center|main)\b[^>]*>/gi;
        let result = '';
        let cursor = 0;
        let match;

        while ((match = blockTagRx.exec(input)) !== null) {
            if (match.index < cursor) continue;
            const tagName = match[1].toLowerCase();
            const startIdx = match.index;

            // 用栈寻找匹配的闭合标签
            const stepRx = new RegExp(`<(\\/)?${tagName}\\b[^>]*>`, 'gi');
            stepRx.lastIndex = startIdx;
            let depth = 0;
            let endIdx = -1;
            let sub;
            while ((sub = stepRx.exec(input)) !== null) {
                const fullTok = sub[0];
                const isSelfClosing = /\/>\s*$/.test(fullTok);
                if (sub[1] === '/') {
                    depth -= 1;
                    if (depth === 0) {
                        endIdx = sub.index + fullTok.length;
                        break;
                    }
                } else if (!isSelfClosing) {
                    depth += 1;
                } else if (depth === 0) {
                    endIdx = sub.index + fullTok.length;
                    break;
                }
            }

            if (endIdx !== -1) {
                result += input.slice(cursor, startIdx);
                const htmlChunk = input.slice(startIdx, endIdx);
                if (/<style\b/i.test(htmlChunk)) {
                    result += registerShadowIsland(htmlChunk);
                } else {
                    result += registerInlineIsland(htmlChunk);
                }
                cursor = endIdx;
                blockTagRx.lastIndex = cursor;
            }
        }
        result += input.slice(cursor);
        return result;
    }

    /**
     * 智能中文叙事文本分段与缩进归一化：
     * 1. 保留占位 Token 与合法 HTML 片段（不破坏原版样式、对齐与卡片结构）；
     * 2. 合并连续 > 引用为单个规范 blockquote，支持标题、分割线、粗体、斜体、行内代码；
     * 3. 剥离普通正文段首多余全角/半角空格，交由 CSS .ssb-para 统一控制缩进与段距。
     */
    function formatInlineMarkdown(escapedLine) {
        return escapedLine
            .replace(/`([^`]+)`/g, '<code>$1</code>')
            .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
            .replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
    }

    function cleanParagraphLeadingSpaces(str) {
        return String(str ?? '')
            .replace(/^(\u3000|\s|&nbsp;|&#12288;)+/gi, '')
            .trim();
    }

    function isRawHtmlFragment(line) {
        return /^<(?:p|div|span|h[1-6]|hr|br|blockquote|center|small|strong|b|em|i|font|ruby|mark|del|ins|sub|sup|img|a|ul|ol|li|pre|code|details|summary|table|style)\b[^>]*>/i.test(
            line
        );
    }

    function narrativeTextToNormalizedHtml(text) {
        const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n');
        const out = [];
        let quoteBuffer = [];

        const flushQuote = () => {
            if (!quoteBuffer.length) return;
            const inner = quoteBuffer
                .map((q) => (isRawHtmlFragment(q) ? sanitizeRenderedHtml(q, false) : formatInlineMarkdown(escapeHtml(q))))
                .join('<br />');
            out.push(`<blockquote class="ssb-md-quote"><p>${inner}</p></blockquote>`);
            quoteBuffer = [];
        };

        for (const rawLine of lines) {
            const trimmed = rawLine.trim();
            if (!trimmed) {
                flushQuote();
                continue;
            }

            if (trimmed.startsWith('>')) {
                const quoteBody = cleanParagraphLeadingSpaces(trimmed.replace(/^>\s?/, ''));
                if (quoteBody) quoteBuffer.push(quoteBody);
                continue;
            }
            flushQuote();

            if (/^@@SSB_(?:ISLAND|FOLD)_\d+@@$/.test(trimmed)) {
                out.push(trimmed);
                continue;
            }
            if (/^[-*_]{3,}$/.test(trimmed)) {
                out.push('<hr class="ssb-md-hr" />');
                continue;
            }
            const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
            if (headingMatch) {
                const lv = Math.min(4, headingMatch[1].length + 1);
                out.push(`<h${lv} class="ssb-md-heading">${formatInlineMarkdown(escapeHtml(headingMatch[2].trim()))}</h${lv}>`);
                continue;
            }
            if (isRawHtmlFragment(trimmed)) {
                out.push(sanitizeRenderedHtml(trimmed, true));
                continue;
            }
            const cleanPara = cleanParagraphLeadingSpaces(trimmed);
            if (cleanPara) {
                out.push(`<p class="ssb-para">${formatInlineMarkdown(escapeHtml(cleanPara))}</p>`);
            }
        }
        flushQuote();
        return out.join('\n');
    }

    /**
     * 对酒馆原生 messageFormatting 输出的 HTML 进行段落与缩进归一化修复：
     * - 保护自带 style / class / align 的排版段落（日期、副标、右对齐落款等）原样不被破坏；
     * - 仅对普通无样式叙事 <p> 拆 <br> 并加 .ssb-para 统一首行缩进；
     * - 清除空 <p> 与多余全角空格。
     */
    function normalizeSTFormattedHtml(rawHtml) {
        const tpl = document.createElement('template');
        tpl.innerHTML = String(rawHtml ?? '');

        const paragraphs = Array.from(tpl.content.querySelectorAll('p'));
        for (const p of paragraphs) {
            const insideContainer = p.parentElement && p.parentElement !== tpl.content;
            if (insideContainer) continue;
            // 保护自带样式、类名或对齐属性的排版段落（如日期、居中标题、右对齐落款）
            if (p.getAttribute('style') || p.getAttribute('class') || p.getAttribute('align')) {
                continue;
            }

            const inner = p.innerHTML;
            if (/<br\s*\/?>/i.test(inner)) {
                const segments = inner
                    .split(/(?:<br\s*\/?>\s*)+/i)
                    .map((seg) => seg.replace(/^(\u3000|\s|&nbsp;|&#12288;)+/gi, '').trim())
                    .filter(Boolean);

                if (!segments.length) {
                    p.remove();
                    continue;
                }
                const frag = document.createDocumentFragment();
                for (const seg of segments) {
                    if (/^@@SSB_(?:ISLAND|FOLD)_\d+@@$/.test(seg)) {
                        const holder = document.createTextNode(`\n${seg}\n`);
                        frag.appendChild(holder);
                    } else {
                        const newP = document.createElement('p');
                        newP.className = 'ssb-para';
                        newP.innerHTML = seg;
                        frag.appendChild(newP);
                    }
                }
                p.replaceWith(frag);
            } else {
                const cleaned = inner.replace(/^(\u3000|\s|&nbsp;|&#12288;)+/gi, '').trim();
                if (!cleaned) {
                    p.remove();
                } else if (/^@@SSB_(?:ISLAND|FOLD)_\d+@@$/.test(cleaned)) {
                    p.replaceWith(document.createTextNode(`\n${cleaned}\n`));
                } else {
                    p.classList.add('ssb-para');
                    p.innerHTML = cleaned;
                }
            }
        }

        const wrapper = document.createElement('div');
        wrapper.appendChild(tpl.content.cloneNode(true));
        return wrapper.innerHTML;
    }

    function decorateReaderParagraphsWithBookmarks(html, bookmarks = []) {
        const tpl = document.createElement('template');
        tpl.innerHTML = String(html ?? '');
        const bmSet = new Set((Array.isArray(bookmarks) ? bookmarks : []).map((b) => Number(b.paraIdx)));
        let idx = 0;
        const nodes = Array.from(tpl.content.children);
        for (const el of nodes) {
            const tag = (el.tagName || '').toUpperCase();
            if (tag === 'HR' || tag === 'STYLE' || el.classList.contains('ssb-regex-fold')) continue;
            const txt = (el.textContent || '').trim();
            if (!txt && !el.querySelector('.ssb-shadow-host, img, svg')) continue;
            el.setAttribute('data-para-idx', String(idx));
            el.classList.add('ssb-bookmarkable');
            if (bmSet.has(idx)) {
                el.classList.add('ssb-para-bookmarked');
            }
            idx += 1;
        }
        const wrapper = document.createElement('div');
        wrapper.appendChild(tpl.content.cloneNode(true));
        return wrapper.innerHTML;
    }

    function renderStoryContent(rawText, useRegex, storyCharName = '', forStaticExport = false, override = '__ACTIVE__') {
        const source = String(rawText ?? '').replace(/\r\n/g, '\n');
        if (!source.trim()) return '<p class="ssb-para">（空白内容）</p>';

        if (!useRegex || override === '__OFF__') {
            return source
                .split(/\n+/)
                .map((p) => cleanParagraphLeadingSpaces(p))
                .filter(Boolean)
                .map((p) => `<p class="ssb-para">${escapeHtml(p)}</p>`)
                .join('\n');
        }

        const cfg = getSettings();
        const useSTNative = cfg.appearance.useSTNativeRender !== false;
        const activeRules = getEffectiveRegexRules(override);
        const foldTokens = [];
        const htmlIslands = [];

        const registerInlineIsland = (htmlStr) => {
            const idx = htmlIslands.length;
            htmlIslands.push({ kind: 'inline', html: sanitizeRenderedHtml(htmlStr, true) });
            return `\n\n@@SSB_ISLAND_${idx}@@\n\n`;
        };

        const registerShadowIsland = (htmlStr) => {
            if (forStaticExport) {
                return registerInlineIsland(htmlStr);
            }
            const shadowId = `ssb_sh_${++state.shadowSeq}`;
            state.pendingShadowIslands.set(shadowId, sanitizeRenderedHtml(htmlStr, true));
            const idx = htmlIslands.length;
            htmlIslands.push({
                kind: 'shadow',
                html: `<div class="ssb-shadow-host" data-ssb-shadow-id="${shadowId}"></div>`,
            });
            return `\n\n@@SSB_ISLAND_${idx}@@\n\n`;
        };

        let working = source;

        // 1. 执行折叠 / 隐藏规则（若填写了替换文本则按酒馆正则执行替换，留空则移除）
        const foldAndHideRules = activeRules.filter((r) => r.mode === 'fold' || r.mode === 'hide');
        for (const rule of foldAndHideRules) {
            try {
                const rx = buildSafeRegex(rule.pattern, rule.flags);
                working = working.replace(rx, (match) => {
                    if (!match) return match;
                    if (rule.mode === 'hide') {
                        if (rule.replaceString && rule.replaceString.length > 0) {
                            return runSingleRegexRule(match, rule.pattern, rule.flags, rule.replaceString, rule.trimStrings || []);
                        }
                        return '';
                    }
                    const idx = foldTokens.length;
                    foldTokens.push({ name: rule.name || '已折叠内容', raw: match });
                    return `\n\n@@SSB_FOLD_${idx}@@\n\n`;
                });
            } catch (err) {
                console.warn(`[番外录] 折叠/隐藏正则 "${rule.name}" 无效:`, err);
            }
        }

        // 2. 执行番外录独立 HTML 渲染正则，并立即保护其产出的 HTML 块不被后续劈碎
        const customRenderRules = activeRules.filter((r) => r.mode === 'render');
        for (const rule of customRenderRules) {
            try {
                const rx = buildSafeRegex(rule.pattern, rule.flags);
                working = working.replace(rx, (fullMatch) => {
                    const rendered = runSingleRegexRule(fullMatch, rule.pattern, rule.flags, rule.replaceString, rule.trimStrings);
                    if (!/<[a-z][\s\S]*>/i.test(rendered)) return rendered;
                    return /<style\b/i.test(rendered) ? registerShadowIsland(rendered) : registerInlineIsland(rendered);
                });
            } catch (err) {
                console.warn(`[番外录] 渲染正则 "${rule.name}" 无效:`, err);
            }
        }

        // 3. 优先使用酒馆官方正则接口（完整覆盖全局/预设/角色卡正则），降级时再手动执行列表
        if (useSTNative) {
            const ctx = getCtx();
            if (typeof ctx.getRegexedString === 'function') {
                try {
                    working = ctx.getRegexedString(working, 2, { isMarkdown: true });
                } catch (err) {
                    console.warn('[番外录] getRegexedString 降级:', err);
                    const stScripts = collectSillyTavernRegexScripts(storyCharName, true);
                    if (stScripts.length) working = applySillyTavernRegexList(working, stScripts, storyCharName);
                }
            } else {
                const stScripts = collectSillyTavernRegexScripts(storyCharName, true);
                if (stScripts.length) working = applySillyTavernRegexList(working, stScripts, storyCharName);
            }
        }

        // 4. 提取 ```html / ```svg 代码块为 Shadow DOM 隔离渲染卡片
        working = working.replace(/```(?:html|svg)\s*\n([\s\S]*?)```/gi, (_, codeBody) => {
            const trimmed = String(codeBody ?? '').trim();
            if (!trimmed) return '';
            return registerShadowIsland(trimmed);
        });

        // 5. 仅将含 <style> 的完整 HTML 美化卡片隔离进 Shadow DOM；普通语义 HTML 留给 messageFormatting 一并渲染 Markdown
        working = working.replace(/<html\b[^>]*>[\s\S]*?<\/html>/gi, (fullDoc) => registerShadowIsland(fullDoc));
        working = working.replace(
            /(?:<style\b[^>]*>[\s\S]*?<\/style>\s*)+(?:<(?:div|section|article|table|details|header|main|aside|blockquote|center|p|svg)\b[\s\S]*?<\/(?:div|section|article|table|details|header|main|aside|blockquote|center|p|svg)>\s*)+/gi,
            (styledChunk) => registerShadowIsland(styledChunk)
        );
        working = working.replace(
            /(?:<(?:div|section|article|table|details|header|main|aside|blockquote|center)\b[\s\S]*?<\/(?:div|section|article|table|details|header|main|aside|blockquote|center)>\s*)+(?:<style\b[^>]*>[\s\S]*?<\/style>\s*)+/gi,
            (styledChunk) => registerShadowIsland(styledChunk)
        );

        // 6. 提取 :::newspaper 自定义邸报容器为保护岛
        if (/:::newspaper/i.test(working)) {
            working = working.replace(/:::newspaper\s*([\s\S]*?)\s*:::/gi, (_, inner) => {
                const card = renderNewspaperCardHtml(inner);
                return card ? registerInlineIsland(card) : '';
            });
        }

        // 7. 叙事正文与非隔离 HTML 交由酒馆 messageFormatting 完整渲染（传入真实角色名以保留原生美化与 Markdown）
        let htmlOut = '';
        const ctx = getCtx();
        if (useSTNative && typeof ctx.messageFormatting === 'function') {
            try {
                const formatted = ctx.messageFormatting(working, storyCharName || '', false, false);
                const sanitized = sanitizeRenderedHtml(formatted, true);
                if (/<style\b/i.test(sanitized)) {
                    const protectedHtml = sanitized.replace(
                        /(?:<style\b[^>]*>[\s\S]*?<\/style>\s*)+(?:<(?:div|section|article|table|details|header|main|aside|blockquote|p)\b[\s\S]*?<\/(?:div|section|article|table|details|header|main|aside|blockquote|p)>\s*)+/gi,
                        (chunk) => registerShadowIsland(chunk)
                    );
                    htmlOut = normalizeSTFormattedHtml(protectedHtml);
                } else {
                    htmlOut = normalizeSTFormattedHtml(sanitized);
                }
            } catch (err) {
                console.warn('[番外录] messageFormatting 降级为内置分段渲染:', err);
                working = extractBalancedTopLevelHtmlBlocks(working, registerInlineIsland, registerShadowIsland);
                htmlOut = narrativeTextToNormalizedHtml(working);
            }
        } else {
            working = extractBalancedTopLevelHtmlBlocks(working, registerInlineIsland, registerShadowIsland);
            htmlOut = narrativeTextToNormalizedHtml(working);
        }

        // 9. 还原 HTML 隔离岛与折叠块
        if (htmlIslands.length) {
            const buildIsland = (idx) => {
                const item = htmlIslands[idx];
                if (!item) return '';
                return item.kind === 'shadow' ? item.html : `<div class="ssb-html-island">${item.html}</div>`;
            };
            htmlOut = htmlOut.replace(/<p[^>]*>\s*@@SSB_ISLAND_(\d+)@@\s*<\/p>/gi, (_, i) => buildIsland(Number(i)));
            htmlOut = htmlOut.replace(/@@SSB_ISLAND_(\d+)@@/g, (_, i) => buildIsland(Number(i)));
        }

        if (foldTokens.length) {
            const buildFold = (idx) => {
                const tok = foldTokens[idx];
                if (!tok) return '';
                return `
                    <details class="ssb-regex-fold">
                        <summary>
                            <span class="ssb-fold-summary-left">
                                <span class="d-fold-label"></span>
                                <span>${escapeHtml(tok.name)}</span>
                            </span>
                            <span class="ssb-fold-meta">点击展开 · ${tok.raw.length} 字</span>
                        </summary>
                        <pre>${escapeHtml(tok.raw)}</pre>
                    </details>
                `;
            };
            htmlOut = htmlOut.replace(/<p[^>]*>\s*@@SSB_FOLD_(\d+)@@\s*<\/p>/gi, (_, i) => buildFold(Number(i)));
            htmlOut = htmlOut.replace(/@@SSB_FOLD_(\d+)@@/g, (_, i) => buildFold(Number(i)));
        }

        return htmlOut.trim() || '<p class="ssb-para">（内容已按正则规则隐藏）</p>';
    }

    /** 将页面内所有待水合的 Shadow DOM 隔离卡片挂载真实 ShadowRoot，彻底隔离样式污染 */
    function hydrateShadowIslands(containerEl) {
        if (!containerEl) return;
        const hosts = containerEl.querySelectorAll('[data-ssb-shadow-id]');
        if (!hosts.length) return;

        const scopeEl = document.getElementById('ssb-modal') || document.body;
        const cs = getComputedStyle(scopeEl);
        const textCol = cs.getPropertyValue('--ssb-text-content').trim() || '#e4e4e7';
        const surfaceCol = cs.getPropertyValue('--ssb-bg-fold').trim() || '#1b1817';
        const borderCol = cs.getPropertyValue('--ssb-border').trim() || 'rgba(128,128,128,0.25)';
        const accentCol = cs.getPropertyValue('--ssb-accent').trim() || '#d9b26f';
        const fontSize = cs.getPropertyValue('--ssb-font-size').trim() || '15px';

        const baseResetCss = `
            :host {
                display: block;
                color: ${textCol};
                font-size: ${fontSize};
                line-height: 1.62;
                text-indent: 0;
                box-sizing: border-box;
            }
            *, *::before, *::after { box-sizing: border-box; max-width: 100%; }
            img, svg, canvas, table { max-width: 100%; }
            details {
                border: 1px solid ${borderCol};
                border-radius: 8px;
                padding: 8px 12px;
                background: ${surfaceCol};
                margin: 6px 0;
            }
            summary { cursor: pointer; font-weight: 600; color: ${accentCol}; }
        `;

        hosts.forEach((host) => {
            const id = host.getAttribute('data-ssb-shadow-id');
            const rawHtml = state.pendingShadowIslands.get(id);
            if (!rawHtml) return;
            state.pendingShadowIslands.delete(id);

            try {
                const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });
                shadow.innerHTML = '';
                const baseStyle = document.createElement('style');
                baseStyle.textContent = baseResetCss;
                shadow.appendChild(baseStyle);

                const rootWrap = document.createElement('div');
                rootWrap.className = 'ssb-shadow-card-root';
                rootWrap.innerHTML = rawHtml;
                shadow.appendChild(rootWrap);
            } catch (err) {
                console.warn('[番外录] Shadow DOM 挂载降级:', err);
                host.innerHTML = rawHtml;
            }
        });
    }

    function stripFoldedForExport(rawText, override) {
        let out = String(rawText ?? '').replace(/\r\n/g, '\n');
        const rules = getEffectiveRegexRules(override);
        for (const rule of rules) {
            try {
                if (rule.mode === 'render') {
                    out = runSingleRegexRule(out, rule.pattern, rule.flags, rule.replaceString, rule.trimStrings);
                    out = stripHtmlToPlainText(out);
                } else {
                    const rx = buildSafeRegex(rule.pattern, rule.flags);
                    out = out.replace(rx, '');
                }
            } catch (_) {
                // ignore
            }
        }
        return out.replace(/\n{3,}/g, '\n\n').trim();
    }

    function parseImportedRegexRules(rawJsonText, targetGroupId = 'grp_default') {
        const parsed = JSON.parse(rawJsonText);
        let rawList = [];

        if (Array.isArray(parsed)) {
            rawList = parsed;
        } else if (parsed && Array.isArray(parsed.regexRules)) {
            rawList = parsed.regexRules;
        } else if (parsed && Array.isArray(parsed.regex_scripts)) {
            rawList = parsed.regex_scripts;
        } else if (parsed && typeof parsed === 'object') {
            rawList = [parsed];
        }

        const converted = [];
        for (const item of rawList) {
            if (!item || typeof item !== 'object') continue;

            if (typeof item.findRegex === 'string' && item.findRegex.trim()) {
                const { pattern, flags } = parseRegexLiteral(item.findRegex, item.flags || 'gi');
                if (!pattern) continue;
                const replaceStr = typeof item.replaceString === 'string' ? item.replaceString : '';
                let inferredMode = 'render';
                if (item.simpleAction === 'collapse' || item.mode === 'fold') inferredMode = 'fold';
                else if (item.simpleAction === 'hide' || item.mode === 'hide' || !replaceStr.trim()) inferredMode = 'hide';

                converted.push({
                    id: `rx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                    groupId: item.groupId || targetGroupId,
                    tags: tagsOf(item.tags),
                    name: String(item.scriptName || item.name || '导入酒馆正则').trim(),
                    pattern,
                    flags,
                    mode: ['fold', 'hide', 'render'].includes(inferredMode) ? inferredMode : 'render',
                    replaceString: replaceStr,
                    trimStrings: Array.isArray(item.trimStrings) ? item.trimStrings : [],
                    enabled: item.disabled === true ? false : true,
                });
                continue;
            }

            if (typeof item.pattern === 'string' && item.pattern.trim()) {
                const { pattern, flags } = parseRegexLiteral(item.pattern, item.flags || 'gi');
                converted.push({
                    id: `rx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                    groupId: item.groupId || targetGroupId,
                    tags: tagsOf(item.tags),
                    name: String(item.name || '导入正则规则').trim(),
                    pattern,
                    flags,
                    mode: ['fold', 'hide', 'render'].includes(item.mode) ? item.mode : 'fold',
                    replaceString: typeof item.replaceString === 'string' ? item.replaceString : '',
                    trimStrings: Array.isArray(item.trimStrings) ? item.trimStrings : [],
                    enabled: item.enabled !== false,
                });
            }
        }
        return converted;
    }

    // =========================================================================
    // 6. 模板与三段式指令组合器填入引擎
    // =========================================================================
    function buildComposedPromptText() {
        const cfg = getSettings();
        const comp = cfg.composer;
        const parts = [];
        if (comp.enablePrefix && comp.draftPrefix && comp.draftPrefix.trim()) {
            parts.push(comp.draftPrefix.trim());
        }
        if (comp.draftCore && comp.draftCore.trim()) {
            parts.push(comp.draftCore.trim());
        }
        if (comp.enableSuffix && comp.draftSuffix && comp.draftSuffix.trim()) {
            parts.push(comp.draftSuffix.trim());
        }
        return parts.join('\n\n');
    }

    // 只把标题关联到本次填入后的用户楼层。生成期间可继续准备下一条。
    let promptLinks = [];
    let captureTimer;
    const chatKey = (ctx) => ctx.chatId ?? ctx.getCurrentChatId?.() ?? ctx.chat;

    function clearPromptLinks() {
        promptLinks = [];
        $('#ssb-pending-link, #ssb-prompt-cards .ssb-badge-inline').remove();
        $('#ssb-prompt-cards .active-card').removeClass('active-card');
    }

    function pendingPromptLink() {
        const link = promptLinks[promptLinks.length - 1];
        if (!link) return null;
        if (link.chat !== chatKey(getCtx())) {
            clearPromptLinks();
            return null;
        }
        return link;
    }

    function sendPromptObjectToChatInput(tplTitle, tplContent, promptId = null) {
        const $ta = $('#send_textarea');
        if (!$ta.length) {
            notify('warning', '未找到酒馆聊天输入框，已改用剪贴板复制');
            copyText(tplContent);
            return;
        }

        const cfg = getSettings();
        const opts = cfg.templateOptions;
        const ctx = getCtx();

        let text = String(tplContent || '');
        if (opts.replaceVars) {
            const charName = ctx.name2 || '';
            const userName = ctx.name1 || '';
            if (charName) text = text.replace(/\{\{char\}\}/gi, charName);
            if (userName) text = text.replace(/\{\{user\}\}/gi, userName);
        }

        const cursorMarker = '{{cursor}}';
        const cursorOffsetInText = text.indexOf(cursorMarker);
        if (cursorOffsetInText !== -1) {
            text = text.replace(cursorMarker, '');
        }

        let finalValue = '';
        let finalCursorPos = null;

        if (opts.mode === 'append') {
            const existing = String($ta.val() || '');
            const sep = existing.trim() ? '\n\n' : '';
            finalValue = existing + sep + text;
            finalCursorPos =
                cursorOffsetInText !== -1 ? existing.length + sep.length + cursorOffsetInText : finalValue.length;
        } else {
            finalValue = text;
            finalCursorPos = cursorOffsetInText !== -1 ? cursorOffsetInText : finalValue.length;
        }

        if (opts.mode !== 'append' && opts.confirmReplace !== false && String($ta.val()).trim() &&
            $ta.val() !== finalValue && !confirm('酒馆输入框已有内容。确认覆盖？也可以在指令台的「选项」里改用追加。')) return;
        $ta.val(finalValue).trigger('input').trigger('change');
        const next = ctx.chat?.length ?? 0;
        // 仅保留正在生成或刚生成、尚未完成入库的上一条。
        promptLinks = promptLinks.filter(link => link.chat === chatKey(ctx) && link.next >= next - 2 &&
            link.next < next && ctx.chat[link.next]?.is_user);
        if (promptId != null) {
            promptLinks.push({ id: promptId, title: tplTitle, next, chat: chatKey(ctx),
                before: finalValue.slice(0, finalCursorPos).trim(), after: finalValue.slice(finalCursorPos).trim() });
        }

        if (opts.autoCapture && !state.captureEnabled) {
            setCaptureEnabled(true);
        }

        closeModal();

        setTimeout(() => {
            const el = $ta[0];
            if (!el) return;
            el.focus();
            if (typeof finalCursorPos === 'number' && typeof el.setSelectionRange === 'function') {
                el.setSelectionRange(finalCursorPos, finalCursorPos);
            }
        }, 60);

        notify(
            'success',
            opts.autoCapture
                ? `已填入「${tplTitle}」（番外抓取已就绪）`
                : `已填入「${tplTitle}」`
        );
    }

    function applyTemplateToChatInput(tpl) {
        sendPromptObjectToChatInput(tpl.title || '番外模板', tpl.content || '', tpl.id ?? null);
    }

    function insertTextAtTextareaCursor($ta, snippet) {
        const el = $ta[0];
        if (!el) return;
        const start = el.selectionStart ?? el.value.length;
        const end = el.selectionEnd ?? el.value.length;
        el.value = el.value.slice(0, start) + snippet + el.value.slice(end);
        $(el).trigger('input');
        el.focus();
        const pos = start + snippet.length;
        if (typeof el.setSelectionRange === 'function') {
            el.setSelectionRange(pos, pos);
        }
    }

    // =========================================================================
    // 7. 多格式文档构建器 + 指令集导出/导入 + 安卓/iOS (FanwaiLu) 双向互通引擎
    // =========================================================================
    function formatTagDisplay(tagKey) {
        const s = String(tagKey || '');
        const sep = s.indexOf('::');
        if (sep === -1) return s;
        return s.slice(sep + 2);
    }

    function getProcessedBody(story, cleanFolded) {
        return cleanFolded ? stripFoldedForExport(story.content, readerOverride(story.id)) : String(story.content ?? '');
    }

    function splitParagraphs(text) {
        return String(text ?? '')
            .replace(/\r\n/g, '\n')
            .split(/\n+/)
            .map((p) => cleanParagraphLeadingSpaces(p))
            .filter(Boolean);
    }

    function buildStoryMetaLine(story, wordLen) {
        const parts = [story.character || '未知角色', story.createdAt || '', `${wordLen} 字`];
        if (Array.isArray(story.tags) && story.tags.length) {
            parts.push(story.tags.map(formatTagDisplay).join(' / '));
        }
        if (story.model) {
            parts.push(`模型：${story.model}`);
        }
        return parts.filter(Boolean).join(' · ');
    }

    function buildWordDocDocument(stories, docTitle, options) {
        const indentCss = options.indent ? 'text-indent: 2em;' : 'text-indent: 0;';
        const isCollection = stories.length > 1;

        const tocHtml = isCollection
            ? `
                <div style="margin-bottom:24pt;padding:12pt 14pt;border:1pt solid #d8d0c0;background:#faf7f0;">
                    <p style="font-size:13pt;font-weight:bold;margin:0 0 8pt;text-indent:0;">目录（共 ${stories.length} 卷）</p>
                    ${stories
                        .map(
                            (s, idx) =>
                                `<p style="font-size:10.5pt;margin:3pt 0;text-indent:0;color:#4a4338;">${idx + 1}. ${escapeHtml(s.title)} <span style="color:#888;">（${escapeHtml(s.character || '未知')} · ${escapeHtml(s.createdAt || '')}）</span></p>`
                        )
                        .join('')}
                </div>
                <br clear="all" style="page-break-before:always;" />
            `
            : '';

        const sectionsHtml = stories
            .map((story, idx) => {
                const bodyText = getProcessedBody(story, options.cleanFolded);
                const paras = splitParagraphs(bodyText)
                    .map((p) => `<p class="body-p">${escapeHtml(p)}</p>`)
                    .join('\n');

                const promptBlock =
                    options.includePrompt && story.promptText
                        ? `<div class="prompt-box"><div class="prompt-title">【番外指令】${story.promptTitle ? ` ${escapeHtml(story.promptTitle)}` : ''}</div><div class="prompt-text">${escapeHtml(story.promptText).replace(/\n/g, '<br/>')}</div></div>`
                        : '';

                const colophon = story.model
                    ? `<p style="margin-top:18pt;padding-top:8pt;border-top:1pt dashed #cccccc;font-size:9.5pt;color:#777777;text-align:right;text-indent:0;">✦ 执笔模型：${escapeHtml(story.model)}</p>`
                    : '';

                const pageBreak = idx > 0 ? '<br clear="all" style="page-break-before:always;" />' : '';
                return `
                    ${pageBreak}
                    <div class="chapter">
                        <h1>${escapeHtml(story.title)}</h1>
                        <p class="meta">${escapeHtml(buildStoryMetaLine(story, bodyText.length))}</p>
                        ${promptBlock}
                        ${paras || '<p class="body-p">（空白正文）</p>'}
                        ${colophon}
                    </div>
                `;
            })
            .join('\n');

        return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40" lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(docTitle)}</title>
<style>
@page { size: A4; margin: 2.2cm 2.4cm; }
body { font-family: "Songti SC", "SimSun", "STSong", "Noto Serif SC", serif; color: #222222; font-size: 12pt; line-height: 1.85; }
h1 { text-align: center; font-size: 18pt; font-weight: bold; letter-spacing: 1.5pt; margin: 0 0 6pt; color: #111111; }
.meta { text-align: center; font-size: 9.5pt; color: #666666; margin: 0 0 16pt; padding-bottom: 10pt; border-bottom: 1pt solid #cccccc; text-indent: 0; }
.prompt-box { margin: 0 0 16pt; padding: 9pt 12pt; background: #f6f4ee; border-left: 3pt solid #8a7e6b; font-size: 10pt; color: #444444; line-height: 1.6; }
.prompt-title { font-weight: bold; margin-bottom: 4pt; color: #2c261f; }
.body-p { margin: 0 0 9pt; ${indentCss} text-align: justify; }
</style>
</head>
<body>
${isCollection ? `<h1 style="font-size:22pt;margin-bottom:8pt;">${escapeHtml(docTitle)}</h1><p class="meta">导出于 ${escapeHtml(formatNow())} · 共收录 ${stories.length} 篇番外</p>` : ''}
${tocHtml}
${sectionsHtml}
</body>
</html>`;
    }

    function buildStandaloneHtmlDocument(stories, docTitle, options) {
        const app = getSettings().appearance;
        const follow = app.theme === 'follow-st';
        const theme = THEMES.find(t => t.id === (LEGACY_THEME_MAP[app.theme] || app.theme)) || THEMES[0];
        const palette = app.exportKeepPalette ? {
            bg: app.useCustomColors ? app.customBg : app.customThemeBg || (follow ? stThemeSnapshot.sheetBg : theme.bg),
            text: app.useCustomColors ? app.customText : (follow ? stThemeSnapshot.text : theme.fg),
            accent: app.customAccent || (follow ? stThemeSnapshot.accent : theme.accent),
        } : null;
        return buildReadingHtml(stories, docTitle, options, {
            appearance: app, palette,
            meta: story => buildStoryMetaLine(story, countWords(story.content)),
            plainBody: story => getProcessedBody(story, options.cleanFolded),
            renderBody: story => renderStoryContent(story.content, true, story.character, true, readerOverride(story.id)),
        });
    }

    function buildMarkdownDocument(stories, docTitle, options) {
        const blocks = stories.map((story) => {
            const body = getProcessedBody(story, options.cleanFolded);
            const lines = [
                `# ${story.title}`,
                '',
                `- **角色**：${story.character || '未知'}`,
                `- **收录时间**：${story.createdAt || ''}`,
            ];
            if (Array.isArray(story.tags) && story.tags.length) {
                lines.push(`- **分类标签**：${story.tags.map(formatTagDisplay).join('、')}`);
            }
            if (story.model) {
                lines.push(`- **执笔模型**：\`${story.model}\``);
            }
            if (options.includePrompt && story.promptText) {
                lines.push('', '## 番外指令', '', '```text', story.promptText, '```');
            }
            lines.push('', '## 正文', '', body, '');
            if (story.model) {
                lines.push(`> ✦ 本篇由 \`${story.model}\` 执笔`, '');
            }
            return lines.join('\n');
        });

        if (stories.length > 1) {
            return `# ${docTitle}\n\n> 共收录 ${stories.length} 篇 · 导出于 ${formatNow()}\n\n---\n\n${blocks.join('\n---\n\n')}`;
        }
        return blocks[0] || '';
    }

    function buildPlainTextDocument(stories, docTitle, options) {
        const blocks = stories.map((story) => {
            const body = getProcessedBody(story, options.cleanFolded);
            const parts = [
                story.title,
                buildStoryMetaLine(story, body.length),
                '----------------------------------------',
            ];
            if (options.includePrompt && story.promptText) {
                parts.push('【番外指令】', story.promptText, '----------------------------------------');
            }
            parts.push(body);
            if (story.model) {
                parts.push('----------------------------------------', `✦ 执笔模型：${story.model}`);
            }
            return parts.join('\n');
        });

        if (stories.length > 1) {
            return `${docTitle}\n共 ${stories.length} 篇 · 导出于 ${formatNow()}\n========================================\n\n${blocks.join('\n\n========================================\n\n')}`;
        }
        return blocks[0] || '';
    }

    async function buildExportPayload(formatId) {
        const ctx = state.exportCtx;
        if (!ctx) return null;

        const app = getSettings().appearance;
        const options = {
            cleanFolded: Boolean(app.exportCleanFolded),
            includePrompt: Boolean(app.exportIncludePrompt),
            keepRegexRender: Boolean(app.exportKeepRegexRender),
            indent: Boolean(app.paragraphIndent),
        };

        let stories = [];
        let baseTitle = '番外';

        if (ctx.scope === 'single' && ctx.story) {
            stories = [ctx.story];
            baseTitle = ctx.story.title || '番外';
        } else {
            const pool = ctx.pool;
            if (ctx.selectedIds instanceof Set) {
                stories = pool.filter((s) => ctx.selectedIds.has(s.id));
            } else {
                stories = pool;
            }
            baseTitle =
                ctx.scope === 'batch'
                    ? `选定番外合集_${stories.length}篇`
                    : state.selectedFilters.length || state.readFilter || state.searchQuery
                    ? `筛选番外合集_${stories.length}篇`
                    : `全局番外合集_${stories.length}篇`;
        }

        if (!stories.length) return null;
        try {
            stories = await mapLimit(stories, story => readStory(story));
        } catch (error) {
            storageError(error);
            return null;
        }
        if (ctx !== state.exportCtx) return null;

        const fmt = EXPORT_FORMATS.find((f) => f.id === formatId) || EXPORT_FORMATS[0];
        let content = '';
        if (fmt.id === 'doc') {
            content = buildWordDocDocument(stories, baseTitle, options);
        } else if (fmt.id === 'html') {
            content = buildStandaloneHtmlDocument(stories, baseTitle, options);
        } else if (fmt.id === 'txt') {
            content = buildPlainTextDocument(stories, baseTitle, options);
        } else {
            content = buildMarkdownDocument(stories, baseTitle, options);
        }

        return {
            filename: `${sanitizeFilename(baseTitle)}.${fmt.ext}`,
            mime: fmt.mime,
            title: baseTitle,
            count: stories.length,
            content,
        };
    }

    /** 构建指令集导出（支持 JSON 跨端互通 / Markdown 提示词分享手册 / TXT） */
    function buildPromptsExportPayload(scope, format) {
        const cfg = getSettings();
        const templates = scope === 'prompts' ? [] : cfg.templates;
        const prompts = scope === 'templates' ? [] : cfg.prompts;
        const includeComposer = scope === 'all';

        if (!templates.length && !prompts.length && !includeComposer) {
            return null;
        }

        const stamp = formatNow().replace(/[: ]/g, '-');
        if (format === 'json') {
            // 同时携带 FanwaiLu 移动端兼容的 Unified Templates 数组
            const fanwaiTemplates = [
                ...templates.map((t, i) => ({
                    id: t.id,
                    type: 'common',
                    title: t.title,
                    content: t.content, tags: tagsOf(t.tags),
                    createdAt: Date.now() - i * 100,
                })),
                ...prompts.map((p, i) => ({
                    id: p.id,
                    type: 'special',
                    title: p.title,
                    content: p.content, tags: tagsOf(p.tags),
                    createdAt: Date.now() - i * 100,
                })),
            ];
            const payload = {
                type: 'SideStoryBox_Prompts',
                version: VERSION,
                exportedAt: formatNow(),
                templates,
                prompts,
                fanwaiLuTemplates: fanwaiTemplates,
                ...(includeComposer
                    ? {
                          composerBlocks: {
                              prefixBlocks: cfg.composer.prefixBlocks,
                              suffixBlocks: cfg.composer.suffixBlocks,
                          },
                      }
                    : {}),
            };
            return {
                filename: `番外录指令集_${stamp}.json`,
                mime: 'application/json;charset=utf-8',
                content: JSON.stringify(payload, null, 2),
            };
        }

        if (format === 'md') {
            const lines = [`# 番外录提示词指令集`, '', `> 导出时间：${formatNow()}`, ''];
            if (templates.length) {
                lines.push(`## 一、 番外通用模板（${templates.length} 条）`, '');
                templates.forEach((t, i) => {
                    lines.push(`### ${i + 1}. ${t.title}`, '', '```text', t.content, '```', '');
                });
            }
            if (prompts.length) {
                lines.push(`## 二、 专项提示词指令（${prompts.length} 条）`, '');
                prompts.forEach((p, i) => {
                    lines.push(`### ${i + 1}. ${p.title}`, '', '```text', p.content, '```', '');
                });
            }
            if (includeComposer) {
                lines.push(`## 三、 指令组合积木（前段约束 / 后段约束）`, '');
                cfg.composer.prefixBlocks.forEach((b) => {
                    lines.push(`- **[前段约束] ${b.title}**`, '  ```text', `  ${b.content.replace(/\n/g, '\n  ')}`, '  ```');
                });
                cfg.composer.suffixBlocks.forEach((b) => {
                    lines.push(`- **[后段约束] ${b.title}**`, '  ```text', `  ${b.content.replace(/\n/g, '\n  ')}`, '  ```');
                });
            }
            return {
                filename: `番外录指令手册_${stamp}.md`,
                mime: 'text/markdown;charset=utf-8',
                content: lines.join('\n'),
            };
        }

        // TXT
        const txtParts = [`番外录提示词指令集（导出于 ${formatNow()}）`, '========================================'];
        templates.forEach((t, i) => {
            txtParts.push(`\n[通用模板 ${i + 1}] ${t.title}\n----------------------------------------\n${t.content}`);
        });
        prompts.forEach((p, i) => {
            txtParts.push(`\n[专项指令 ${i + 1}] ${p.title}\n----------------------------------------\n${p.content}`);
        });
        return {
            filename: `番外录指令集_${stamp}.txt`,
            mime: 'text/plain;charset=utf-8',
            content: txtParts.join('\n'),
        };
    }

    function importPromptsJsonText(rawText) {
        const data = JSON.parse(rawText.replace(/^\uFEFF/, ''));
        const cfg = getSettings();
        const plan = planSettings(cfg, data, ['prompts', 'templates', 'blocks'], parseImportedRegexRules, titlesOf);
        const { prompts: addedPr, templates: addedTpl, blocks: addedBlocks } = plan.counts;
        if (addedPr || addedTpl || addedBlocks) {
            cfg.prompts = plan.settings.prompts;
            cfg.templates = plan.settings.templates;
            cfg.composer = plan.settings.composer;
            saveGlobalSettings();
        }
        return { addedTpl, addedPr, addedBlocks };
    }

    /**
     * 导出安卓/iOS 独立版「番外录 (FanwaiLuDB)」互通 JSON 备份包
     */
    function buildMobileFanwaiLuBackupJson(stories) {
        const cfg = getSettings();
        const ctx = getCtx();
        const userName = ctx.name1 || '旅人';

        const shelvesMap = new Map();
        shelvesMap.set('shelf_default', {
            id: 'shelf_default',
            name: '默认书架',
            keywords: [],
            variables: { user: userName, char: ctx.name2 || 'TA' },
            defaultPreset: 'ST',
        });

        const charToShelfId = (charName) => {
            const clean = String(charName || '').trim();
            if (!clean || clean === '未命名角色') return 'shelf_default';
            const sid = `shelf_char_${computeContentHash(clean).slice(0, 8)}`;
            if (!shelvesMap.has(sid)) {
                shelvesMap.set(sid, {
                    id: sid,
                    name: clean,
                    keywords: [clean],
                    variables: { user: userName, char: clean },
                    defaultPreset: 'ST',
                });
            }
            return sid;
        };

        const entries = stories.map((s) => {
            const shelfId = s.shelfId || charToShelfId(s.character);
            if (!shelvesMap.has(shelfId)) {
                shelvesMap.set(shelfId, s.mobileShelf || { id: shelfId, name: s.character, keywords: [], variables: { user: userName, char: s.character } });
            }
            const ts = s.timestamp || Date.now();
            return {
                ...Object.fromEntries(Object.entries(s).filter(([key]) => !['content', 'promptText', 'mobileShelf'].includes(key))),
                id: s.id,
                title: s.title,
                shelfId,
                rawContent: s.content,
                prompt: s.promptText || '',
                wordCount: countWords(s.content),
                hash: s.hash || computeContentHash(s.content),
                renderPresetOverride: s.renderPresetOverride || '',
                scrollProgress: typeof s.scrollProgress === 'number' ? s.scrollProgress : 0,
                createdAt: ts,
                updatedAt: s.updatedAt || ts,
                // 扩展互通元数据（供升级后的移动端或回导酒馆时无损还原）
                character: s.character || '',
                model: s.model || '',
                tags: Array.isArray(s.tags) ? s.tags : [],
                favorite: Boolean(s.favorite),
            };
        });

        const templates = [
            ...cfg.templates.map((t, idx) => ({
                id: t.id,
                type: 'common',
                title: t.title,
                content: t.content, tags: tagsOf(t.tags),
                createdAt: Date.now() - idx * 100,
            })),
            ...cfg.prompts.map((p, idx) => ({
                id: p.id,
                type: 'special',
                title: p.title,
                content: p.content, tags: tagsOf(p.tags),
                createdAt: Date.now() - idx * 100,
            })),
        ];

        const regexRules = cfg.regexRules.map((r, idx) => ({
            id: r.id,
            name: r.name,
            findRegex: r.pattern, tags: tagsOf(r.tags),
            flags: r.flags || 'gi',
            replaceString:
                r.mode === 'render'
                    ? r.replaceString || ''
                    : r.mode === 'fold'
                    ? `<details class="fw-status-collapse"><summary>📌 ${escapeHtml(r.name)}（点击展开）</summary><div class="fw-status-body">$&</div></details>`
                    : '',
            trimStrings: Array.isArray(r.trimStrings) ? r.trimStrings : [],
            mode: r.mode === 'render' ? 'expert' : 'simple',
            simpleAction: r.mode === 'hide' ? 'hide' : r.mode === 'fold' ? 'collapse' : 'card',
            scope: 'global',
            stripOnPurify: r.mode !== 'render',
            disabled: !r.enabled,
            order: (idx + 1) * 10,
            groupId: r.groupId || 'grp_default',
        }));

        const payload = {
            app: 'FanwaiLu',
            version: 1,
            exportedAt: Date.now(),
            entries,
            shelves: Array.from(shelvesMap.values()),
            templates,
            regexRules,
            settings: null,
            // 附带酒馆侧扩展配置以便双向往返不丢分组和标签定义
            sideStoryBoxExt: {
                version: VERSION,
                ...selectSettings(cfg, allSections.filter(name => name !== 'device')),
                mobileMirror: { templates: fingerprint(templates), regexRules: fingerprint(regexRules) },
            },
        };

        return JSON.stringify(payload, null, 2);
    }

    function legacyLocked() {
        return Boolean(sync.legacyOwner && sync.legacyOwner !== library.account);
    }

    function updateStorageStatus() {
        const loaded = library.ready && !sync.error;
        const incomplete = library.problems.length;
        const oldCount = legacyLocked() ? '其他账户' : sync.legacyCount == null ? '未知' : sync.legacyCount + ' 篇';
        const count = !loaded || (incomplete && !library.count) ? '未知' : library.count + ' 篇' + (incomplete ? '（待核对）' : '');
        const pending = library.pendingItems().length;
        // A completed write clears only its own warning, never an unrelated read error.
        if (sync.writeError && !library.pending.size && !library.blocked) {
            if (sync.error === sync.writeError) sync.error = '';
            if (sync.message === sync.writeError) sync.message = '';
            sync.writeError = '';
        }
        const branches = [...library.entries.values()].filter(e => e.row.sourceId && !e.fields.deleted?.value).length;
        const branchHint = branches ? `同时修改的 ${branches} 份稿件已在书架标记为「并发副本」，请核对${pending ? '待存稿和副本' : ''}` : '';
        const mode = library.files.compat ? '兼容模式' : '文件列表模式';
        const status = sync.error || (sync.loading ? '正在同步…' :
            incomplete ? '发现目录或文件异常，请检查并修复' :
            !loaded ? '等待连接酒馆' : sync.legacy ? '正在查看本机旧藏 · 只读' : '已连接酒馆 · ' + mode);
        $('#ssb-server-count').text(count);
        $('#ssb-legacy-count').text(oldCount);
        $('#ssb-sync-account').text(library.account || '尚未确认账户');
        $('#ssb-sync-status').text([status, branchHint, sync.legacyError, library.localError, library.files.registry?.warning, library.files.readRegistry?.warning].filter(Boolean).join(' · '));
        $('#ssb-sync-message').text(sync.message);
        $('#ssb-sync-panel').toggleClass('ssb-sync-warning', !!(sync.error || sync.legacyError || incomplete || pending || library.localError));
        $('#ssb-pending-zone').toggle(pending > 0);
        $('#ssb-pending-count').text(pending + ' 项待存');
        $('#ssb-restore-backdrop button').not('#ssb-restore-close,#ssb-bk-choices button').prop('disabled', sync.busy);
        $('#ssb-bk-choices, #ssb-restore-backdrop input').prop('disabled', sync.busy);
        $('#ssb-old-preview').text(sync.legacy ? '返回服务端' : '查看旧藏');
        const available = !!sync.legacyCount && !legacyLocked();
        if (sync.legacy || (available && (!sync.migrated || !library.count))) $('#ssb-legacy-section').prop('open', true);
        $('#ssb-old-preview').prop('disabled', sync.busy || (!sync.legacy && !available));
        $('#ssb-old-export, #ssb-old-copy').prop('disabled', sync.busy || !available);
        $('#ssb-migrate').prop('disabled', sync.busy || !available || !loaded);
        $('#ssb-bk-download, #ssb-bk-save-as, #ssb-bk-copy-json, #ssb-bk-export-mobile, #ssb-bk-copy-mobile')
            .prop('disabled', sync.busy || !loaded || !!incomplete || pending > 0);
        if ($('#ssb-restore-backdrop').hasClass('open')) locations?.update(sync.busy, loaded);
        $('#ssb-modal').toggleClass('ssb-old-shelf', !!sync.legacy);
        const hint = sync.legacy ? '本机旧藏 · 只读，点此返回或迁移' : pending ? `${pending} 项尚未保存 · 前往重试` :
            sync.error ? '读取服务端失败 · 点击重试' : incomplete ? '目录需要检查 · 数据管理' :
            branches ? branchHint : available && !library.count ? `本机有 ${oldCount}旧藏 · 备份与迁移` :
            sync.legacyError ? '旧藏读取失败 · 数据管理' : '';
        $('#ssb-storage-hint').text(hint).toggle(Boolean(hint));
        $('#ssb-ext-data-status').text(`服务端 ${count} · 本机旧藏 ${oldCount}${pending ? ' · 待存 ' + pending : ''}`);
        if (library.blocked) $('#ssb-ext-data-status').text('登录账户已变化，请刷新酒馆页面');
        if ($('#ssb-restore-backdrop').hasClass('open')) renderPending();
    }

    function renderPending() {
        const list = $('#ssb-pending-list').empty();
        const types = { body: '正文', readStatus: '阅读标记', progress: '阅读进度', tags: '标签', favorite: '收藏', bookmarks: '书签', cover: '封面', character: '角色', deleted: '移除或撤销' };
        for (const op of library.pendingItems()) {
            const title = (op.kind === 'body' ? op.value.title : library.metadata(op.id)?.title) || op.id;
            const line = $('<div class="ssb-tool-row">').appendTo(list);
            $('<span>').text(`${types[op.kind]} · ${title}`).appendTo(line);
            if (op.kind === 'body' && op.account && op.base) {
                $('<button class="ssb-btn ssb-btn-sm">另存副本</button>').prop('disabled', sync.busy).appendTo(line).on('click', () => dataAction(async () => {
                    if (!confirm('将这份待存稿另存为新篇？原篇不会被修改。')) return;
                    await library.saveCopy(op);
                    showServerCatalog();
                    reportProgress('已另存副本');
                }));
            }
            $('<button class="ssb-btn ssb-btn-sm">放弃</button>').prop('disabled', sync.busy).appendTo(line).on('click', () => dataAction(async () => {
                if (confirm('确定放弃这项本机待存操作？请先导出需要保留的内容。已写入酒馆的内容不会回滚。')) await library.forget(op);
            }));
        }
    }

    async function dataAction(task, { manage = false, authorize } = {}) {
        if (sync.busy) return;
        sync.busy = true;
        sync.message = '';
        if (!manage) $('#ssb-restore-backdrop .ssb-subsheet-card').scrollTop(0);
        updateStorageStatus();
        try {
            // Browser permission dialogs require the original click's user activation.
            if (authorize) await authorize();
            if (sync.loading) await sync.loading;
            if (!manage) await flushAllProgress();
            await task();
        } catch (error) {
            if (error.name === 'AbortError' && manage) return;
            // A failed backup request doesn't mean the live shelf is unavailable.
            if (manage && !library.blocked) locations.error(error);
            else storageError(error);
        } finally {
            sync.busy = false;
            updateStorageStatus();
        }
    }

    async function openLegacySnapshot() {
        const account = await library.identify();
        if (legacyLocked()) throw new Error('请切换到之前确认此旧库的账户');
        if (!sync.legacyOwner) {
            if (!confirm(`旧版在本机按站点保存，未区分账户。确认此旧库属于当前酒馆账户「${account}」？确认后仅允许该账户在本机访问。此步骤不会上传或修改旧库。`)) return;
            await library.local.claim(account);
            sync.legacyOwner = account;
        }
        return legacyShelf.snapshot();
    }

    function resetShelfView() {
        promptView.leave();
        readerIds = null;
        state.readerOverrides.clear();
        state.selectedStoryId = null;
        state.hallReadingOpen = state.batchMode = state.editingStory = false;
        state.batchSelectedIds.clear();
        state.selectedFilters = [];
        state.readFilter = '';
        state.searchQuery = '';
        $('#ssb-search-input').val('');
        $('#ssb-panel-stories').removeClass('mobile-reading hall-reading');
        state.activeTab = 'stories';
    }

    function showServerCatalog() {
        if (sync.legacy) {
            sync.legacy.close();
            sync.legacy = null;
            sync.legacyKeys.clear();
            resetShelfView();
        }
        sync.error = '';
        state.dbReady = library.ready;
        if (!state.editingStory) {
            setCatalog(library.catalog());
            if (state.activeTab === 'stories') renderAll();
        }
    }

    async function toggleLegacy() {
        if (sync.legacy) {
            await library.refresh(true);
            showServerCatalog();
        } else {
            const source = await openLegacySnapshot();
            if (!source) return;
            try {
                const catalog = [];
                const keys = new Map();
                for (let i = 0; i < source.length; i++) {
                    const meta = describeStory(normalizeStoryRecord(await source.get(i)));
                    while (keys.has(meta.id)) meta.id += '_old';
                    keys.set(meta.id, i);
                    catalog.push(meta);
                    if (i % 25 === 0) reportProgress(`读取本机目录 ${i + 1} / ${source.length}`);
                }
                await source.verify();
                clearBackupLink();
                sync.legacy = source;
                sync.legacyKeys = keys;
                resetShelfView();
                setCatalog(catalog.sort((a, b) => b.timestamp - a.timestamp));
                renderAll();
            } catch (error) {
                source.close();
                throw error;
            }
        }
        $('#ssb-restore-backdrop').removeClass('open');
    }

    async function migrateLegacy() {
        const source = await openLegacySnapshot();
        if (!source) return;
        try {
            await library.refresh(true);
            if (!source.length) throw new Error('本机旧库为空，未写入任何数据');
            const warning = library.problems.length ? '有未完成的目录，将先尝试用已上传正文修复。' : '';
            if (!confirm(`本机旧藏 ${source.length} 篇，账户「${library.account}」服务端已识别 ${library.count} 篇。${warning}确认合并并校验？不会清空服务端或删除本机原件。`)) return;
            const result = await library.merge(source, reportProgress).catch(error => {
                throw new Error(error.message + '。本机原件未删除，刷新后可再次点击「合并 / 续迁」', { cause: error });
            });
            showServerCatalog();
            sync.migrated = true;
            writePref('migratedCount', source.length);
            reportProgress('迁移完成。' + mergeResult(result) + '。本机原件已保留');
        } finally {
            source.close();
        }
    }

    let locations;
    function openDataManagement() {
        if (library.blocked) return;
        if (!sync.busy) locations.reset();
        $('#ssb-restore-backdrop').addClass('open').find('.ssb-subsheet-card').scrollTop(0);
        updateStorageStatus();
        if (!sync.busy && !sync.loading) loadGlobalShelf().then(() => {
            if (state.activeTab === 'stories' && !state.editingStory) renderStoriesPanel();
        });
    }

    function bindDataActions() {
        locations = backupLocations({
            library, getSettings, saveGlobalSettings, copyText, closeChoices, offerBackup, refresh: updateStorageStatus,
            clearDownload: () => clearBackupLink(false),
            run: (task, authorize) => dataAction(task, { manage: true, authorize }),
            preview: text => importJsonBackupText(text, true),
            save: (options, target, authorize) => dataAction(() => exportBackup({ ...options, target }), { authorize }),
        });
        $('#ssb-storage-hint').on('click', openDataManagement);
        $('#ssb-refresh').on('click', () => dataAction(async () => {
            await loadGlobalShelf(true);
            if (!sync.error && !sync.legacy && !state.editingStory && state.activeTab === 'stories') renderStoriesPanel();
        }));
        $('#ssb-repair').on('click', () => dataAction(async () => {
            if (!confirm('检查所有正文和目录，并用校验通过的文件重建缺失或损坏的目录页？可能需要一些时间，不会删除正文。')) return;
            await library.repair(reportProgress);
            showServerCatalog();
            reportProgress('目录检查完成，正文文件与目录已对应');
        }));
        $('#ssb-old-preview').on('click', () => dataAction(toggleLegacy));
        $('#ssb-migrate').on('click', () => dataAction(migrateLegacy));
        $('#ssb-retry').on('click', () => dataAction(async () => {
            let adoptAccount;
            const unknown = library.pendingItems().filter(op => !op.account).length;
            if (unknown) {
                adoptAccount = await library.identify();
                if (!confirm(`有 ${unknown} 项本页临时操作在断网时未能确认账户。确认属于当前账户「${adoptAccount}」并保存吗？`)) return;
            }
            await library.retry({ adoptAccount });
            showServerCatalog();
            reportProgress('待存操作已重试并校验');
        }));
        $('#ssb-pending-export').on('click', () => dataAction(async () => {
            const changes = library.pendingItems();
            const stories = changes.filter(op => op.kind === 'body').map(op => op.value);
            offerBackup('番外录待存数据.json', new Blob([JSON.stringify({ app: 'SideStoryBox', stories, changes })], { type: 'application/json' }));
            reportProgress('待存数据已发起下载。正文可用导入恢复，其他操作请在本机重试');
        }));
        for (const [id, options] of Object.entries({
            'ssb-old-export': { old: true }, 'ssb-old-copy': { old: true, copy: true },
            'ssb-bk-copy-json': { copy: true },
            'ssb-bk-export-mobile': { mobile: true }, 'ssb-bk-copy-mobile': { mobile: true, copy: true },
        })) {
            $('#' + id).on('click', () => dataAction(() => exportBackup(options)));
        }
        $('#ssb-bk-select').on('click', () => dataAction(async () => {
            await library.refresh(true);
            chooseExport();
        }));
        $('#ssb-bk-save-as').on('click', () => chooseDestination());
        $('#ssb-bk-pick-file').on('click', () => $('#ssb-backup-file-input').click());
        $('#ssb-backup-file-input').on('change', function () {
            const file = this.files?.[0];
            this.value = '';
            if (file) dataAction(async () => importJsonBackupText(await file.text()));
        });
        $('#ssb-bk-paste-import').on('click', () => dataAction(() => importJsonBackupText($('#ssb-bk-paste-input').val().trim())));
    }

    const allSections = Object.keys(backupSections);
    const transferable = ['stories', 'categories', 'prompts', 'templates', 'blocks', 'regex'];

    function collectDevice() {
        const extras = {};
        const prefix = prefKey('');
        if (prefix) {
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                const claimed = sync.legacyOwner && sync.legacyOwner === library.account;
                const k = key?.startsWith(prefix) ? key.slice(prefix.length) :
                    claimed && key?.startsWith(storeKey) ? key.slice(storeKey.length) : '';
                if (!/^(portrait-|draft[:-]|recent35-)/.test(k)) continue;
                const value = JSON.parse(localStorage.getItem(prefix + k) ?? localStorage.getItem(key));
                if (value != null) extras[k] = value;
            }
            for (const [key, value] of previewDraftMemory) {
                if (key.startsWith(prefix)) extras[key.slice(prefix.length)] = value;
            }
        }
        return deviceData({ view: { ...prefs, pin: pinnedStory() }, reads: readPref('reads', {}), log33: readPref('log33', []), extras });
    }

    function nativeConfig(data) {
        const cfg = { ...data, ...data.sideStoryBoxExt };
        // A mobile client may edit the top-level arrays and preserve our old
        // compatibility block verbatim. Only prefer an unchanged mirror.
        if (data.app === 'FanwaiLu') {
            const mirror = data.sideStoryBoxExt?.mobileMirror;
            if (data.templates && mirror?.templates !== fingerprint(data.templates)) {
                cfg.templates = data.templates;
                cfg.prompts = data.prompts;
            }
            if (data.regexRules && mirror?.regexRules !== fingerprint(data.regexRules)) cfg.regexRules = data.regexRules;
        }
        const templates = cfg.templates || [];
        return {
            ...cfg, sideStoryBoxExt: undefined,
            templates: templates.filter(row => row.type !== 'special'),
            prompts: [...(cfg.prompts || []), ...templates.filter(row => row.type === 'special')],
            regexRules: cfg.regexRules || cfg.regex_scripts,
        };
    }

    function backupHeader(source, sections, cfg, rows) {
        const selected = selectSettings(cfg, sections, sections.includes('device') ? collectDevice() : undefined);
        // A story never loses tag names if classification data was excluded.
        // Include only the definitions referenced by the selected stories.
        if (!sections.includes('categories') && rows?.length) {
            const tags = new Set(rows.flatMap(s => s.tags));
            selected.tagCategories = cfg.tagCategories.map(cat => ({
                ...cat, options: cat.options.filter(t => tags.has(cat.id + '::' + t)),
            })).filter(cat => cat.options.length);
        }
        return { app: 'SideStoryBox', version: VERSION, exportedAt: formatNow(), source, sections, ...selected };
    }

    function reportProgress(message) {
        sync.message = message;
        $('#ssb-sync-message').text(message);
    }

    function closeChoices() {
        $('#ssb-bk-choices').empty().prop('hidden', true);
    }

    function openChoices(settings, records, selected, actions) {
        const root = document.getElementById('ssb-bk-choices');
        chooseBackup(root, settings, records, selected, actions, closeChoices);
        root.scrollIntoView({ block: 'nearest' });
    }

    async function chooseDestination(options = {}) {
        if (sync.busy) return;
        try {
            const handle = await window.showSaveFilePicker({
                suggestedName: '番外录备份_' + formatNow().replace(/[: ]/g, '-') + '.json',
                types: [{ description: '番外录 JSON 备份', accept: { 'application/json': ['.json'] } }],
            });
            await dataAction(() => exportBackup({ ...options, handle }));
        } catch (error) {
            if (error.name === 'AbortError') return reportProgress('已取消另存');
            storageError(new Error('当前环境无法选择位置，请使用下载或复制。' + error.message));
        }
    }

    function chooseExport() {
        const settings = { ...getSettings(), device: true };
        const actions = { [locations.exportLabel()]: (sections, cfg, rows) => locations.export({ sections, cfg, rows }) };
        if (locations.canSaveAs()) actions['所选另存为'] = (sections, cfg, rows) => chooseDestination({ sections, cfg, rows });
        openChoices(settings, library.catalog(), transferable, actions);
    }

    async function exportBackup({ old = false, mobile = false, copy = false, handle, target,
        sections = allSections, cfg = getSettings(), rows } = {}) {
        const source = old ? await openLegacySnapshot() : !sections.includes('stories') ? { length: 0 } :
            await library.snapshot({ ids: rows && new Set(rows.map(s => s.id)) });
        if (!source) return;
        try {
            if (!old) await library.identify();
            let blob;
            if (mobile) {
                const entries = await mapLimit(Array.from({ length: source.length }, (_, i) => i), i => source.get(i));
                await source.verify?.();
                blob = new Blob([buildMobileFanwaiLuBackupJson(entries)], { type: 'application/json' });
            } else {
                const base = backupHeader(old ? 'legacy' : 'server', old ? ['stories'] : sections, cfg, rows);
                blob = await backupBlob(base, source, reportProgress);
            }
            const label = mobile ? 'FanwaiLu_Sync' : old ? '番外录本机旧藏' : rows ? '番外录选项备份' : '番外录全量备份';
            const filename = label + '_' + source.length + '篇_' + formatNow().replace(/[: ]/g, '-') + '.json';
            if (copy) {
                if (!await copyText(await blob.text())) throw new Error('未能复制，请尝试下载到本机');
                reportProgress('已复制 ' + source.length + ' 篇的 JSON 备份');
            } else if (handle) {
                await saveVerified(handle, blob);
                reportProgress('已保存并核对 ' + handle.name + '，共 ' + source.length + ' 篇');
            } else if (target) {
                clearBackupLink(false);
                const name = await locations.write(target, blob).catch(error => {
                    throw new Error('备份未能确认保存。' + error.message);
                });
                reportProgress('已保存并核对 · ' + target.label + ' · ' + source.length + ' 篇\n' + name);
            } else {
                offerBackup(filename, blob);
                reportProgress('已发起下载，共 ' + source.length + ' 篇。请确认文件确实保存到本机');
            }
            closeChoices();
        } finally {
            source.close?.();
        }
    }

    let backupUrl, previousUrl;
    function setPreviousBackup(blob) {
        if (previousUrl) URL.revokeObjectURL(previousUrl);
        previousUrl = blob ? URL.createObjectURL(blob) : null;
        const link = $('#ssb-previous-backup').removeAttr('href download').hide();
        if (blob) link.attr({ href: previousUrl, download: '番外录恢复前配置.json' }).show();
    }

    function clearBackupLink(all = true) {
        if (all) {
            setPreviousBackup(null);
            closeChoices();
        }
        if (backupUrl) URL.revokeObjectURL(backupUrl);
        backupUrl = null;
        $('#ssb-save-again').removeAttr('href download').hide();
    }

    function offerBackup(filename, blob) {
        clearBackupLink(false);
        backupUrl = URL.createObjectURL(blob);
        const link = $('#ssb-save-again').attr({ href: backupUrl, download: filename }).show()[0];
        link.click();
    }

    function mergeResult(result) {
        const { before, after, added, restored, skippedDeleted, conflicts, verified } = result;
        return `服务端 ${before} → ${after} 篇。新增 ${added}，已核对原文 ${verified} 篇`
            + (result.renamed ? '，重名另取标题 ' + result.renamed + ' 篇' : '')
            + (result.keptReadStatus ? '，保留当前阅读标记 ' + result.keptReadStatus + ' 篇' : '')
            + (result.recovered ? `，修复正文 ${result.recovered} 篇` : '')
            + (conflicts ? `，其中 ${conflicts} 篇同编号但内容或元数据有差异，已另存` : '')
            + (restored ? `，恢复已删除 ${restored} 篇` : '')
            + (skippedDeleted ? `，保留 ${skippedDeleted} 篇的删除状态` : '');
    }

    function deviceWrites(incoming) {
        const { view, reads, log33, extras } = deviceData(incoming);
        const puts = new Map();
        if (!prefKey('reads')) throw new Error('请先确认当前账户');
        if ('pin' in view) {
            puts.set('pin', view.pin);
            delete view.pin;
        }
        if (Object.keys(view).length) puts.set('view', { ...prefs, ...view });
        if (reads) puts.set('reads', { ...reads, ...readPref('reads', {}) });
        if (log33) puts.set('log33', [...new Set([...readPref('log33', []), ...log33])].slice(0, 30));
        let kept = 0;
        for (const [key, value] of Object.entries(extras || {})) {
            if (readPref(key, null) != null || previewDraftMemory.has(prefKey(key))) { kept++; continue; }
            puts.set(key, value);
        }
        return { kept, puts };
    }

    function applyRestore(plan, writes) {
        const cfg = getSettings();
        const undo = new Map(), originals = {};
        const previousView = { ...prefs };
        try {
            for (const [name, value] of writes) {
                const key = prefKey(name);
                if (!key) throw new Error('酒馆账户已变化');
                undo.set(key, localStorage.getItem(key));
                localStorage.setItem(key, JSON.stringify(name === 'view' ? preserveLegacyPin(value) : value));
            }
            if (writes.has('view')) Object.assign(prefs, writes.get('view'));
            for (const k of ['templates', 'prompts', 'composer', 'tagCategories', 'captureDefaultTags',
                'regexGroups', 'regexRules', 'appearance', 'templateOptions']) {
                if (JSON.stringify(cfg[k]) === JSON.stringify(plan.settings[k])) continue;
                originals[k] = cfg[k];
                cfg[k] = plan.settings[k];
            }
            if (Object.keys(originals).length) saveGlobalSettings();
        } catch (error) {
            Object.assign(cfg, originals);
            for (const k of Object.keys(prefs)) delete prefs[k];
            Object.assign(prefs, previousView);
            for (const [key, old] of [...undo].reverse()) {
                if (old == null) localStorage.removeItem(key);
                else localStorage.setItem(key, old);
            }
            throw new Error('配置恢复失败，已撤回本次本机更改。' + error.message);
        }
        if (writes.has('view')) applyPrefs();
    }

    function defaultImportSections() {
        return [
            ...($('#ssb-restore-settings').prop('checked') ? transferable : ['stories']),
            ...($('#ssb-restore-options').prop('checked') ? ['options', 'draft', 'device'] : []),
        ];
    }

    function importJsonBackupText(text, preview = false) {
        const { data, records } = parseBackup(text);
        const settings = nativeConfig(data);
        const sections = defaultImportSections();
        const note = data.formatVersion === 1 ? '配置、篇数与逐篇校验已通过' :
            data.storyChecks ? '旧版逐篇校验已通过' : '旧格式可读取，无完整校验信息';
        if (preview || $('#ssb-preflight').prop('checked')) {
            reportProgress(note + ' · ' + records.length + ' 篇，尚未写入。可调整范围或取消。');
            openChoices(settings, records, sections, {
                '预览并合并': (selected, cfg, rows) => dataAction(() => restoreSelection(selected, cfg, rows, note)),
            });
            return;
        }
        return restoreSelection(sections, settings, records, note);
    }

    async function restoreSelection(sections, data, rows, note) {
        const restoreDeleted = $('#ssb-restore-deleted').prop('checked');
        await library.refresh(true);
        if (library.pending.size) throw new Error('请先重试或处理本机待存操作，再恢复备份');
        const skip = $('#ssb-restore-skip').prop('checked');
        const known = rows.filter(s => library.entries.has(s.id));
        const records = skip ? rows.filter(s => !library.entries.has(s.id)) : rows;
        if (records.length && !sections.includes('categories') && data.tagCategories) {
            const tags = new Set(records.flatMap(r => r.tags));
            const tagCategories = data.tagCategories.map(c => ({
                ...c, options: (c.options || []).filter(t => tags.has(c.id + '::' + t)),
            })).filter(c => c.options.length);
            data = { ...data, tagCategories, captureDefaultTags: [] };
            sections = [...sections, 'categories'];
        }
        const cfg = getSettings();
        const plan = planSettings(cfg, data, sections, parseImportedRegexRules, titlesOf);
        const before = JSON.stringify(cfg);
        const incoming = sections.includes('device') ? data.device : null;
        const deviceBefore = incoming ? JSON.stringify(collectDevice()) : null;
        let restoredDevice = false, skippedDevice = 0, keptDevice = 0;
        const warning = [note, '账户「' + library.account + '」现有 ' + library.count + ' 篇，本次核对 ' + records.length + ' 篇。',
            known.length ? '已有编号 ' + known.length + ' 篇。' + (skip ? '已排除这些编号。' : '重复跳过，差异另存，不覆盖原文。') : '',
            restoreDeleted ? '允许恢复匹配的删除记录。' : '保留现有删除状态。',
            plan.summary, plan.counts.regex ? '仅导入可信来源的正则。' : '',
            incoming ? '恢复本机偏好与历史，保留已有头像和草稿。无法确认对应篇目或指令的本机记录将跳过。' : '',
            '确认合并？'].filter(Boolean).join('\n');
        if (!confirm(warning)) return reportProgress('已取消，未开始合并');
        if (incoming || plan.counts.options || plan.counts.draft) {
            const previous = await backupBlob(backupHeader('beforeRestore', allSections.filter(k => k !== 'stories'), cfg), { length: 0 });
            setPreviousBackup(previous);
        }
        let result;
        try {
            if (records.length) {
                result = await library.merge({
                    length: records.length,
                    get: i => ({ ...records[i], tags: remapTags(records[i].tags, plan.categoryIds) }),
                }, reportProgress, { restoreDeleted, disambiguateTitles: true });
            }
            await library.identify();
            if (JSON.stringify(getSettings()) !== before || (incoming && JSON.stringify(collectDevice()) !== deviceBefore)) {
                throw new Error('导入期间设置或草稿发生变化，保留当前配置，请重新导入');
            }
            const { device, skipped } = mappedDevice(incoming, result?.idMap, plan.promptIds);
            const { kept, puts } = deviceWrites(device);
            skippedDevice = skipped;
            keptDevice = kept;
            restoredDevice = !!puts.size;
            applyRestore(plan, puts);
        } catch (error) {
            if (records.length && !library.blocked) {
                reportProgress('合并中断，正在重新核对服务端');
                try { await library.refresh(true); showServerCatalog(); } catch { /* keep the original failure */ }
                throw new Error(error.message + '。部分篇目可能已保存，可用同一备份续传。', { cause: error });
            }
            throw error;
        }
        showServerCatalog();
        reportProgress('导入完成。' + (result ? mergeResult(result) + '。' : '') + plan.summary +
            (skip && known.length ? '，按编号跳过 ' + known.length + ' 篇' : '') +
            (restoredDevice ? '，本机偏好已恢复' : '') +
            (keptDevice ? '，保留本机已有记录 ' + keptDevice + ' 项' : '') +
            (skippedDevice ? '，跳过无法关联的本机记录 ' + skippedDevice + ' 项，请保留原始备份' : ''));
        $('#ssb-bk-paste-input').val('');
        closeChoices();
    }

    // =========================================================================
    // 8. 外观、18 款组件级主题应用（主窗口与悬浮阅读小窗同步渲染）
    // =========================================================================
    function applyThemeVarsToScope(el, app, palette, resolvedFont) {
        if (!el) return;
        const isFollow = app.theme === 'follow-st';
        FOLLOW_VAR_KEYS.forEach((k) => el.style.removeProperty(k));

        let isDarkNow = true;
        let curTheme = null;
        let curStyle = 'follow-st';

        if (isFollow && palette) {
            isDarkNow = palette.isDark;
            el.setAttribute('data-theme', 'follow-st');
            el.setAttribute('data-style', 'follow-st');
            Object.entries(palette.vars).forEach(([k, v]) => el.style.setProperty(k, v));
        } else {
            const resolvedId = LEGACY_THEME_MAP[app.theme] || app.theme;
            curTheme = THEMES.find((t) => t.id === resolvedId) || THEMES.find((t) => t.id === 'liquid-dark') || THEMES[0];
            curStyle = curTheme.style || 'tavern';
            isDarkNow = curTheme.mode === 'dark';
            el.setAttribute('data-theme', curTheme.id);
            el.setAttribute('data-style', curStyle);
        }
        el.setAttribute('data-mode', isDarkNow ? 'dark' : 'light');

        const baseAccent = isFollow ? (palette?.snapshot?.accent || stThemeSnapshot.accent) : curTheme.accent;
        const baseBg = isFollow ? (palette?.snapshot?.bg || stThemeSnapshot.bg) : curTheme.bg;
        const effectiveAccent = app.customAccent || baseAccent;
        const effectiveBg = app.customThemeBg || baseBg;

        // 1) 自定义强调色联动（基于 RGB 相对亮度自动计算高对比 --ssb-accent-text）
        if (app.customAccent) {
            el.style.setProperty('--ssb-accent', app.customAccent);
            el.style.setProperty('--ssb-accent-soft', hexToRgba(app.customAccent, isDarkNow ? 0.18 : 0.14));
            const accLum = relativeLuminance(app.customAccent);
            el.style.setProperty('--ssb-accent-text', accLum > 0.42 ? '#161412' : '#fbfaf8');
        }

        // 2) 自定义主题背景色联动（自动派生纸面/卡片/栏头色调与柔胶凹凸阴影）
        if (app.customThemeBg) {
            el.style.setProperty('--ssb-bg', app.customThemeBg);
            el.style.setProperty('--ssb-bg-reader', app.customThemeBg);
            el.style.setProperty('--ssb-bg-sidebar', app.customThemeBg);
            const tintedBase = mixHex(app.customThemeBg, effectiveAccent, 0.94);

            if (curStyle === 'neumorph') {
                el.style.setProperty('--ssb-bg-header', app.customThemeBg);
                el.style.setProperty('--ssb-bg-card', app.customThemeBg);
                el.style.setProperty('--ssb-bg-card-active', shiftHex(tintedBase, isDarkNow ? 8 : -8));
                el.style.setProperty('--ssb-bg-input', app.customThemeBg);
                el.style.setProperty('--ssb-bg-sheet', app.customThemeBg);
                el.style.setProperty('--ssb-bg-fold', shiftHex(tintedBase, isDarkNow ? -5 : -5));
                const darkShadow = mixHex('#000000', effectiveBg, isDarkNow ? 0.58 : 0.24);
                const lightShadow = mixHex('#ffffff', effectiveBg, isDarkNow ? 0.14 : 0.72);
                el.style.setProperty('--ssb-neu-out', `7px 7px 15px ${hexToRgba(darkShadow, 0.62)}, -6px -6px 14px ${hexToRgba(lightShadow, 0.85)}`);
                el.style.setProperty('--ssb-neu-out-sm', `4px 4px 9px ${hexToRgba(darkShadow, 0.56)}, -3px -3px 8px ${hexToRgba(lightShadow, 0.82)}`);
                el.style.setProperty('--ssb-neu-in', `inset 4px 4px 8px ${hexToRgba(darkShadow, 0.58)}, inset -4px -4px 8px ${hexToRgba(lightShadow, 0.80)}`);
                el.style.setProperty('--ssb-shadow', `10px 10px 24px ${hexToRgba(darkShadow, 0.65)}, -8px -8px 20px ${hexToRgba(lightShadow, 0.88)}`);
            } else if (curStyle === 'eink') {
                el.style.setProperty('--ssb-bg-card', 'transparent');
                el.style.setProperty('--ssb-bg-header', shiftHex(tintedBase, isDarkNow ? 5 : -3));
                el.style.setProperty('--ssb-bg-sheet', shiftHex(tintedBase, isDarkNow ? 9 : 6));
                el.style.setProperty('--ssb-bg-input', 'transparent');
                el.style.setProperty('--ssb-bg-fold', shiftHex(tintedBase, isDarkNow ? 14 : -8));
                el.style.setProperty('--ssb-bg-card-active', shiftHex(tintedBase, isDarkNow ? 16 : -10));
            } else if (curStyle === 'liquid') {
                el.style.setProperty('--ssb-bg-header', isDarkNow ? 'rgba(255, 250, 245, 0.095)' : 'rgba(255, 255, 255, 0.44)');
                el.style.setProperty('--ssb-bg-card', isDarkNow ? 'rgba(255, 250, 245, 0.085)' : 'rgba(255, 255, 255, 0.36)');
                el.style.setProperty('--ssb-bg-sheet', isDarkNow ? 'rgba(255, 250, 245, 0.105)' : 'rgba(255, 255, 255, 0.48)');
                el.style.setProperty('--ssb-bg-fold', isDarkNow ? 'rgba(255, 250, 245, 0.06)' : 'rgba(255, 255, 255, 0.30)');
            } else {
                el.style.setProperty('--ssb-bg-header', shiftHex(tintedBase, isDarkNow ? 6 : -4));
                el.style.setProperty('--ssb-bg-card', shiftHex(tintedBase, isDarkNow ? 10 : 8));
                el.style.setProperty('--ssb-bg-card-active', shiftHex(tintedBase, isDarkNow ? 18 : -10));
                el.style.setProperty('--ssb-bg-input', shiftHex(tintedBase, isDarkNow ? -4 : 10));
                el.style.setProperty('--ssb-bg-sheet', shiftHex(tintedBase, isDarkNow ? 8 : 10));
                el.style.setProperty('--ssb-bg-fold', shiftHex(tintedBase, isDarkNow ? 4 : -6));
            }
        }

        // 3) 自适应边框与强调色 color-mix 动态联动
        if (app.customThemeBg || app.customAccent) {
            if (curStyle === 'liquid') {
                const glassBase = isDarkNow ? 'rgba(255, 255, 255, 0.22)' : 'rgba(255, 255, 255, 0.74)';
                el.style.setProperty('--ssb-border', `color-mix(in srgb, ${effectiveAccent} 25%, ${glassBase})`);
                el.style.setProperty('--ssb-border-strong', `color-mix(in srgb, ${effectiveAccent} 45%, ${glassBase})`);
            } else {
                el.style.setProperty(
                    '--ssb-border',
                    `color-mix(in srgb, ${effectiveAccent} 25%, color-mix(in srgb, var(--ssb-text) 12%, ${effectiveBg}))`
                );
                el.style.setProperty(
                    '--ssb-border-strong',
                    `color-mix(in srgb, ${effectiveAccent} 42%, color-mix(in srgb, var(--ssb-text) 18%, ${effectiveBg}))`
                );
            }
        }

        el.style.setProperty('--ssb-font-size', `${app.fontSize}px`);
        el.style.setProperty('--ssb-line-height', String(app.lineHeight));
        el.style.setProperty('--ssb-para-gap', `${app.paragraphGap || 14}px`);
        el.style.setProperty('--ssb-font-family', resolvedFont);
        el.style.setProperty('--ssb-sheet-max-width', `${app.sheetMaxWidth}px`);

        if (app.useCustomColors) {
            el.style.setProperty('--ssb-bg-sheet', app.customBg);
            el.style.setProperty('--ssb-text-content', app.customText);
        }
        return isDarkNow;
    }

    function switchAppearanceTab(tabName = 'theme') {
        $('.ssb-app-tab-btn').removeClass('active');
        $(`.ssb-app-tab-btn[data-app-tab="${tabName}"]`).addClass('active');
        $('.ssb-app-pane').removeClass('active');
        $(`#ssb-app-pane-${tabName}`).addClass('active');
    }

    // 两个滑块保留原始百分比，只有渲染时才增强高段不透明度。
    const floatAlphaStops = [80, 88, 94, 98, 100]; // 80% 起，每 5% 一个控制点
    function floatSurface(percent) {
        const level = Number.isFinite(percent) ? Math.max(40, Math.min(100, Math.round(percent))) : 96;
        if (level <= 80 || level === 100) return { level, alpha: level / 100, filter: 'none' };

        const index = Math.floor((level - 80) / 5);
        const start = floatAlphaStops[index];
        const alpha = (start + (floatAlphaStops[index + 1] - start) * (level % 5) / 5) / 100;
        const blur = level <= 90 ? (level - 80) * 8 / 10 : 8 + (level - 90) * 6 / 9;
        return { level, alpha, filter: `blur(${blur.toFixed(2)}px)` };
    }

    function applyFloatBackdropOpacity(floatEl, app) {
        if (!floatEl) return;
        const { level, alpha, filter } = floatSurface(Number(app.floatOpacity ?? 0.96) * 100);
        const isOpaque = level === 100;
        $('#ssb-float-opacity').val(String(level / 100));
        $('#ssb-float-opacity-val').text(`${level}%`);

        const isFollow = app?.theme === 'follow-st';
        const themeMeta = THEMES.find((t) => t.id === app?.theme);
        const isLight = floatEl.getAttribute('data-mode') === 'light' || themeMeta?.mode === 'light';
        const baseColorCandidate =
            (app?.useCustomColors && app?.customBg) ||
            app?.customThemeBg ||
            (isFollow ? stThemeSnapshot.sheetBg || stThemeSnapshot.bg : themeMeta?.bg) ||
            (isLight ? '#f6f4ef' : '#18161a');

        const parsedRgb =
            parseCssColor(baseColorCandidate) ||
            parseHex(baseColorCandidate) ||
            (isLight ? { r: 246, g: 244, b: 239 } : { r: 24, g: 22, b: 26 });

        const solidBg = toRgbStr(parsedRgb);
        const surfaceBg = isOpaque ? solidBg : toRgbaStr(parsedRgb, Number(alpha.toFixed(3)));

        floatEl.style.removeProperty('opacity');
        floatEl.style.setProperty('--ssb-float-filter', filter);
        floatEl.style.setProperty('--ssb-float-solid-bg', solidBg);
        floatEl.style.setProperty('--ssb-float-surface-bg', surfaceBg);
        floatEl.classList.toggle('ssb-float-opaque', isOpaque);
    }

    function applyAppearance() {
        const app = getSettings().appearance;
        syncDecor35(app);
        const modalEl = document.getElementById('ssb-modal');
        const floatEl = document.getElementById('ssb-float-reader');
        const miniEl = document.getElementById('ssb-float-mini-pill');

        const isFollow = app.theme === 'follow-st';
        let palette = null;
        if (isFollow) {
            palette = computeSillyTavernPalette();
            Object.assign(stThemeSnapshot, palette.snapshot);
            $('#ssb-follow-st-dot').css({
                background: palette.snapshot.sheetBg,
                boxShadow: `inset 0 0 0 3px ${palette.snapshot.accent}`,
            });
        }

        const rootFontVar = (getComputedStyle(document.documentElement).getPropertyValue('--mainFontFamily') || '').trim();
        const stMesEl = document.querySelector('#chat .mes_text') || document.querySelector('#chat') || document.body;
        const stStyle = getComputedStyle(stMesEl);
        syncRegexTypography(document.querySelector('#ssb-story-reader .matched32 .ssb-book-title'), stStyle);
        const resolvedFont =
            app.fontFamily === 'follow'
                ? (document.querySelector('#chat .mes_text') ? stStyle.fontFamily : '') || rootFontVar || stStyle.fontFamily || FONT_FAMILIES.follow
                : FONT_FAMILIES[app.fontFamily] || FONT_FAMILIES.serif;

        const isDarkNow = applyThemeVarsToScope(modalEl, app, palette, resolvedFont);
        applyThemeVarsToScope(floatEl, app, palette, resolvedFont);
        applyThemeVarsToScope(miniEl, app, palette, resolvedFont);

        applyFloatBackdropOpacity(floatEl, app);

        $('.ssb-book-content').toggleClass('no-indent', !app.paragraphIndent);

        $('#ssb-daynight-btn').html(isDarkNow ? iconSvg('sun') : iconSvg('moon'));
        $('#ssb-daynight-btn,#ssb-hud-daynight-btn').attr({'aria-label': isDarkNow ? '切换到日间' : '切换到夜间', title: isDarkNow ? '切换到日间' : '切换到夜间'}).html(iconSvg(isDarkNow ? 'sun' : 'moon'));
        const curThemeMeta = THEMES.find((t) => t.id === app.theme);
        const shortLabel = isFollow ? '跟随' : (curThemeMeta?.shortName || curThemeMeta?.name || '主题');
        $('#ssb-shelf-theme-name').text(shortLabel);

        $('#ssb-follow-st-card').toggleClass('active', isFollow);
        $('#ssb-follow-st-status').text(isFollow ? '使用中' : '点击启用');

        $('.ssb-theme-swatch').removeClass('active');
        if (!isFollow) {
            $(`.ssb-theme-swatch[data-theme-id="${app.theme}"]`).addClass('active');
        }

        // 渲染柔和背景预设色点与自定义强调色预设色点
        const bgPresets = isDarkNow ? BG_PRESETS_DARK : BG_PRESETS_LIGHT;
        const $bgRow = $('#ssb-bg-preset-row');
        if ($bgRow.length) {
            const dotsHtml = bgPresets
                .map(
                    (c) =>
                        `<button type="button" class="ssb-preset-dot ${app.customThemeBg === c.hex ? 'active' : ''}" data-preset-bg="${c.hex}" title="${escapeHtml(c.name)}" style="background:${c.hex};"></button>`
                )
                .join('');
            const pickerVal = app.customThemeBg || curThemeMeta?.bg || (isDarkNow ? '#1b1817' : '#f2ece4');
            $bgRow.html(
                `${dotsHtml}<label class="ssb-pipette-btn" title="自由取主题背景色">${iconSvg('pipette', 'ssb-icon-xs')}<input type="color" id="ssb-opt-theme-bg-picker" value="${escapeHtml(pickerVal)}" /></label>`
            );
            $('#ssb-reset-theme-bg').prop('disabled', !app.customThemeBg);
        }

        const $accRow = $('#ssb-accent-preset-row');
        if ($accRow.length) {
            const dotsHtml = ACCENT_PRESETS.map(
                (c) =>
                    `<button type="button" class="ssb-preset-dot ${app.customAccent === c.hex ? 'active' : ''}" data-preset-accent="${c.hex}" title="${escapeHtml(c.name)}" style="background:${c.hex};"></button>`
            ).join('');
            const accVal = app.customAccent || (curThemeMeta?.accent || '#b8a398');
            $accRow.html(
                `${dotsHtml}<label class="ssb-pipette-btn" title="自由取强调色">${iconSvg('pipette', 'ssb-icon-xs')}<input type="color" id="ssb-opt-custom-accent" value="${escapeHtml(accVal)}" /></label>`
            );
            $('#ssb-reset-accent').prop('disabled', !app.customAccent);
        }

        $('#ssb-opt-fontsize').val(app.fontSize);
        $('#ssb-val-fontsize').text(`${app.fontSize}px`);
        $('#ssb-opt-lineheight').val(app.lineHeight);
        $('#ssb-val-lineheight').text(Number(app.lineHeight).toFixed(2));
        $('#ssb-opt-paragap').val(app.paragraphGap || 14);
        $('#ssb-val-paragap').text(`${app.paragraphGap || 14}px`);
        $('#ssb-opt-width').val(app.sheetMaxWidth);
        $('#ssb-val-width').text(`${app.sheetMaxWidth}px`);

        $('.ssb-font-btn').removeClass('active');
        $(`.ssb-font-btn[data-font="${app.fontFamily}"]`).addClass('active');
        $('.ssb-readmode-btn').removeClass('active');
        $(`.ssb-readmode-btn[data-rmode="${app.readingMode || 'scroll'}"]`).addClass('active');

        $('#ssb-opt-indent').prop('checked', Boolean(app.paragraphIndent));
        $('#ssb-opt-colophon').prop('checked', app.showModelColophon !== false);
        $('#ssb-opt-custom-color').prop('checked', Boolean(app.useCustomColors));
        $('#ssb-opt-custom-bg').val(app.customBg);
        $('#ssb-opt-custom-text').val(app.customText);
        $('#ssb-opt-export-clean').prop('checked', Boolean(app.exportCleanFolded));
        $('#ssb-opt-st-native-render').prop('checked', app.useSTNativeRender !== false);

    }

    function toggleDayNight() {
        const cfg = getSettings();
        const app = cfg.appearance;
        if (app.return34 && app.return34 === app.theme) {
            app.return34 = null;
            app.theme = 'follow-st';
            app.customThemeBg = '';
            saveGlobalSettings();
            applyAppearance();
            return;
        }
        const remember34 = app.theme === 'follow-st';
        const curThemeMeta = THEMES.find((t) => t.id === app.theme);
        const currentlyDark =
            app.theme === 'follow-st'
                ? stThemeSnapshot.isDark
                : (curThemeMeta?.mode || 'dark') === 'dark';

        if (currentlyDark) {
            if (app.theme !== 'follow-st') app.lastDarkTheme = app.theme;
            app.theme = (curThemeMeta && curThemeMeta.pairId) || app.lastLightTheme || 'liquid-light';
            app.lastLightTheme = app.theme;
        } else {
            if (app.theme !== 'follow-st') app.lastLightTheme = app.theme;
            app.theme = (curThemeMeta && curThemeMeta.pairId) || app.lastDarkTheme || 'liquid-dark';
            app.lastDarkTheme = app.theme;
        }
        app.return34 = remember34 ? app.theme : null;
        app.customThemeBg = '';
        saveGlobalSettings();
        applyAppearance();
    }

    function syncVisualViewportHeight() {
        const $modal = $('#ssb-modal');
        if (!$modal.length) return;
        $modal.css({ height: '', maxHeight: '' });
        if (window.innerWidth <= 899 && window.visualViewport && window.visualViewport.height > 120) {
            const h = Math.round(window.visualViewport.height);
            $modal[0].style.setProperty('--ssb-vvh', `${h}px`);
        } else {
            $modal[0].style.removeProperty('--ssb-vvh');
        }
    }

    // =========================================================================
    // 9. 自动/手动抓取最新 AI 回复（含执笔模型抓取与默认标签绑定）
    // =========================================================================
    const capturing = new Set();
    function nextStoryTitle(title, character, exceptId) {
        const pending = [...library.pending.values()].filter(op => op.kind === 'body').map(op => op.value);
        return uniqueTitle(library.catalog().concat(pending), title, character, exceptId);
    }

    async function captureLatestAssistantMessage(isManual = false) {
        if (library.blocked) return;
        const ctx = getCtx();
        const chat = ctx.chat;
        if (!Array.isArray(chat) || chat.length === 0) {
            if (isManual) notify('warning', '当前聊天没有可抓取的楼层');
            return;
        }

        let targetIdx = -1;
        for (let i = chat.length - 1; i >= 0; i--) {
            const m = chat[i];
            if (m && !m.is_user && !m.is_system && m.mes && m.mes.trim()) {
                targetIdx = i;
                break;
            }
        }

        if (targetIdx === -1) {
            if (isManual) notify('warning', '未找到有效的 AI 回复楼层');
            return;
        }

        const msg = chat[targetIdx];
        const capturedChat = chatKey(ctx);
        const content = msg.mes.trim();
        const source = sourceOf(ctx, targetIdx, msg);
        const token = source.key + ':' + fingerprint(content);
        if (capturing.has(token)) return;

        const cfg = getSettings();
        const preceding = chat[targetIdx - 1];
        const sent = preceding?.is_user ? String(preceding.mes || '').trim() : '';
        const activePrompt = promptLinks.find(link => link.chat === capturedChat && link.next === targetIdx - 1 &&
            sent && sent.startsWith(link.before) && sent.endsWith(link.after));

        const promptTitle = activePrompt?.title || (sent ? '上一楼发送指令' : '');
        const promptText = sent;

        const charName = ctx.name2 || '未命名角色';
        const modelName = detectMessageModel(msg);
        const newStory = normalizeStoryRecord({
            id: 'ss_' + nonce(),
            title: activePrompt?.title || charName + '番外',
            character: charName,
            tags: [...cfg.captureDefaultTags],
            model: modelName,
            chatId: ctx.chatId ?? ctx.getCurrentChatId?.() ?? '',
            ssbSource: source,
            ...(activePrompt?.id ? { promptId: activePrompt.id } : {}),
            promptTitle, promptText, content,
            createdAt: formatNow(),
            timestamp: Date.now(),
        });

        capturing.add(token);
        try {
            if (sync.loading) await sync.loading;
            const duplicate = await findCapture(library, source, content);
            if (duplicate) {
                if (isManual) notify('info', duplicate.pending ? '本条回复已在待存列表中，请在数据管理中重试' :
                    '这条回复已收录为「' + duplicate.title + '」，未重复保存');
                return;
            }
            newStory.title = nextStoryTitle(newStory.title, charName);
            const meta = await library.save(newStory.id, 'body', newStory, { body: '', character: '', deleted: '' });
            if (!sync.legacy) {
                state.stories.unshift(meta);
                details.set(newStory.id, newStory);
                loadedVersions.set(newStory, library.revision(newStory.id));
                if (details.size > 4) details.delete(details.keys().next().value);
                if (state.searchQuery) searchBodies();
            }
            updateStorageStatus();
            promptLinks = promptLinks.filter(link => link.chat !== capturedChat || link.next >= targetIdx);
            if (!promptLinks.length) clearPromptLinks();
            if (sync.legacy) return tell('已收录到服务端。当前正在查看只读旧藏');
            captureNotice(newStory, isManual);
            if (!state.editingStory && state.activeTab === 'stories' && $('#ssb-modal-overlay').hasClass('open')) {
                renderStoriesPanel({ shelfOnly: true });
            }
            if (state.floatReader.open && !state.floatReader.storyId) {
                state.floatReader.storyId = newStory.id;
                renderFloatingReader();
            }
        } catch (err) {
            console.error('[番外录] 保存番外失败:', err);
            storageError(err);
        } finally {
            capturing.delete(token);
        }
    }

    function setCaptureEnabled(flag) {
        state.captureEnabled = Boolean(flag);
        if (!state.captureEnabled) clearTimeout(captureTimer);
        syncCaptureUI();
        banner(state.captureEnabled ? '自动抓取已开启 · 新回复将自动收录' : '自动抓取已关闭 · 可使用补抓');
    }

    function syncCaptureUI() {
        const on = state.captureEnabled;
        $('#ssb-capture-badge').toggleClass('active', on);
        const $sw = $('#ssb-modal-capture-switch').toggleClass('on', on);
        $sw.attr('title', on ? '自动抓取：已开启（点击暂停）' : '自动抓取：已关闭（点击开启）');
        syncBadge();
        $('#ssb-ext-capture-toggle').prop('checked', on);
    }

    // =========================================================================
    // 10. 多维分类筛选器（角色 / 番外类型 / 世界观 / 文风 / 自定义类型多选）
    // =========================================================================
    function getAllCharacterCounts() {
        const charCounts = new Map();
        for (const s of state.stories) {
            const c = s.character || '未命名角色';
            charCounts.set(c, (charCounts.get(c) || 0) + 1);
        }
        return charCounts;
    }

    function describeFilterKey(key) {
        if (key === '__CURRENT__') return `当前角色：${getCtx().name2 || '无'}`;
        if (key === '__FAV__') return '★ 星标收藏';
        if (key.startsWith('role::')) return key.slice(6);
        return formatTagDisplay(key);
    }

    function storyMatchesSingleFilter(story, key, curChar) {
        if (key === '__CURRENT__') return Boolean(curChar && story.character === curChar);
        if (key === '__FAV__') return Boolean(story.favorite);
        if (key.startsWith('role::')) {
            const targetRole = key.slice(6);
            return story.character === targetRole || (Array.isArray(story.tags) && story.tags.includes(key));
        }
        return Array.isArray(story.tags) && story.tags.includes(key);
    }

    function getFilteredStories() {
        return order32(matchingStories(state.selectedFilters, state.filterLogic, state.readFilter));
    }

    function matchingStories(filters, logic, status) {
        const curChar = getCtx().name2 || '';
        const q = state.searchQuery.trim().toLowerCase();
        return state.stories.filter((s) => {
            if (status && statusFor(s) !== status) return false;
            if (filters.length > 0) {
                if (logic === 'AND') {
                    const allHit = filters.every((fk) => storyMatchesSingleFilter(s, fk, curChar));
                    if (!allHit) return false;
                } else {
                    const anyHit = filters.some((fk) => storyMatchesSingleFilter(s, fk, curChar));
                    if (!anyHit) return false;
                }
            }
            if (!q) return true;
            return matchesMetadata(s, q) || search.hits.has(s.id);
        });
    }

    // Freeze the chosen scope during reading (changes in recency, read status,
    // favorites or newly captured entries must not jump to an unrelated item).
    let readerIds = null;
    function startSequence(list) {
        readerIds = readingOrder(list).map(s => s.id);
    }

    function readerList(id) {
        if (!readerIds || !readerIds.includes(id)) {
            const scope = getFilteredStories();
            startSequence(scope.some(row => row.id === id) ? scope : state.stories);
        }
        const current = new Map(state.stories.map(s => [s.id, s]));
        return readerIds.map(key => current.get(key)).filter(Boolean);
    }

    function toggleFilterSelection(filterKey) {
        const idx = state.selectedFilters.indexOf(filterKey);
        if (idx === -1) {
            state.selectedFilters.push(filterKey);
        } else {
            state.selectedFilters.splice(idx, 1);
        }
        renderStoriesPanel();
    }

    // =========================================================================
    // 11. 阅读进度记忆与自动回滚 + 自动平滑滚屏 + 左右平滑翻页引擎
    // =========================================================================
    const marking = new Set();
    const completion = createCompletionTracker(story => setReadMark(story, 'read', 'auto'));

    function readLabel(card, story) {
        if (!card) return;
        const status = statusFor(story);
        card.dataset.read = status;
        const progress = card.querySelector('.shelf-progress');
        const label = readLabels[status] + (story.readConflict ? ' · 待核对' : '');
        if (progress) {
            progress.dataset.status = label;
            progress.setAttribute('aria-label', label + '，进度 ' + progress.textContent);
        }
    }

    function canAutoRead(story, floating, generation) {
        if (document.hidden || sync.legacy || sync.busy || library.blocked || state.editingStory ||
            marking.has(story.id) || story.readConflict || !getSettings().appearance.autoRead) return false;
        if (floating) return generation === sync.floating && state.floatReader.open &&
            !state.floatReader.minimized && state.floatReader.storyId === story.id;
        return generation === sync.render && state.activeTab === 'stories' &&
            state.selectedStoryId === story.id && $('#ssb-story-reader').is(':visible') && !$('#vbox').length;
    }

    async function setReadMark(story, status, source = 'manual') {
        if (!writable() || marking.has(story.id)) return false;
        const card = state.stories.find(s => s.id === story.id);
        if (!card || (source === 'auto' && (card.readSource === 'manual' || card.readConflict))) return false;
        const queued = library.pendingItems().some(op => op.id === card.id && op.kind === 'readStatus');
        if (queued && source === 'auto') return false;
        if (!queued && !card.readConflict && card.readStatus === status && card.readSource === source) return true;
        marking.add(story.id);
        completion.cancel();
        try {
            const ok = await saveField(card, 'readStatus', { status, source, at: Date.now() });
            if (ok) {
                readLabel(document.querySelector('#ssb-story-list [data-book="' + CSS.escape(card.id) + '"]'), card);
                if (source === 'auto') tell('已读完 · 已自动标为已读');
            }
            return ok;
        } finally { marking.delete(story.id); }
    }

    function readButton(story, next = statusFor(story) === 'read' ? 'unread' : 'read') {
        return $('<button type="button" class="ssb-btn" id="ssb-toggle-read">')
            .text(next === 'read' ? '标为已读' : '标为未读')
            .on('click', async function () {
                this.disabled = true;
                if (!await setReadMark(story, next)) { this.disabled = false; return; }
                vclose();
                tell('已标为' + readLabels[next] + '，阅读进度保留');
                if (state.activeTab === 'stories' && !state.editingStory) renderStoriesPanel({ shelfOnly: true });
            });
    }

    function openReadMark(story) {
        const layer = vbox('阅读状态', '<p></p><div class="v-row"></div>');
        layer.find('p').text(story.title + ' · ' + Math.round((story.scrollProgress || 0) * 100) + '%');
        for (const value of ['unread', 'read']) {
            const active = statusFor(story) === value;
            readButton(story, value).removeAttr('id').attr({'data-read-action': value, 'aria-pressed': String(active)})
                .toggleClass('ssb-btn-primary', active).appendTo(layer.find('.v-row'));
        }
    }

    function batchReadDialog() {
        if (!writable()) return;
        const rows = state.stories.filter(s => state.batchSelectedIds.has(s.id));
        if (!rows.length) return tell('请先选择篇目');
        const visible = new Set(getFilteredStories().map(s => s.id));
        const hidden = rows.filter(s => !visible.has(s.id)).length;
        const layer = vbox('阅读标记 · ' + rows.length + ' 篇',
            '<p>保持每篇的原阅读进度。' + (hidden ? '含筛选外 ' + hidden + ' 篇。' : '') + '</p>' +
            '<div class="v-row"><button class="ssb-btn" data-read-action="read">全部标为已读</button>' +
            '<button class="ssb-btn" data-read-action="unread">全部标为未读</button></div>');
        layer.find('[data-read-action]').on('click', async function () {
            const status = this.dataset.readAction;
            layer.find('button').prop('disabled', true);
            $('#ssb-batch-read').prop('disabled', true);
            let done = 0;
            try {
                for (const row of rows) {
                    if (!await setReadMark(row, status)) break;
                    done++;
                    layer.find('p').text('正在更新 ' + done + ' / ' + rows.length);
                }
            } finally {
                $('#ssb-batch-read').prop('disabled', false);
                if (layer[0].isConnected) vclose();
            }
            if (done < rows.length) for (const row of rows.slice(0, done)) state.batchSelectedIds.delete(row.id);
            tell('已标为' + readLabels[status] + ' ' + done + '/' + rows.length + ' 篇' +
                (done < rows.length ? '，未完成的仍保留勾选' : ''));
            if (!state.editingStory) renderStoriesPanel();
        });
    }

    function readFilterButtons() {
        const counts = { unread: 0, reading: 0, read: 0 };
        for (const row of state.stories) counts[statusFor(row)]++;
        const group = $('<div class="ssb-filter-chips ssb-read-filters" role="group" aria-label="按阅读状态筛选">');
        for (const [key, label] of [['', '全部进度'], ...Object.entries(readLabels)]) {
            const active = state.readFilter === key;
            $('<button type="button" class="ssb-filter-chip">').attr({ 'aria-pressed': String(active), 'data-read-filter': key })
                .text(label + (key ? ' ' + counts[key] : '')).toggleClass('selected', active).appendTo(group).on('click', e => {
                    e.stopPropagation();
                    state.readFilter = key;
                    vclose();
                    renderStoriesPanel();
                    $('#ssb-story-list').scrollTop(0);
                });
        }
        return group;
    }

    const scrollSaveTimers = new Map();
    function updateShelfProgress(card, ratio) {
        const label = card?.querySelector('.shelf-progress');
        const pct = Math.round(ratio * 100);
        if (!label || label.dataset.percent === String(pct)) return;
        label.dataset.percent = String(pct);
        label.textContent = pct + '%';
        label.setAttribute('aria-label', '阅读进度 ' + pct + '%');
        card.style.setProperty('--read-percent', pct + '%');
    }

    function flushProgress(id) {
        const pending = scrollSaveTimers.get(id);
        if (!pending) return;
        clearTimeout(pending.timer);
        scrollSaveTimers.delete(id);
        if (!sync.legacy && state.stories.some(item => item.id === id)) {
            return saveField(pending.story, 'progress', pending.progress);
        }
    }

    function flushAllProgress() {
        return Promise.all([...scrollSaveTimers.keys()].map(flushProgress));
    }

    function persistStoryProgressDebounced(story, progress, floating = false) {
        if (!story || !Number.isFinite(progress)) return;
        const clamped = Math.max(0, Math.min(1, Number(progress.toFixed(4))));
        if (story.scrollProgress === clamped) return;
        story.scrollProgress = clamped;
        const meta = state.stories.find(s => s.id === story.id);
        if (!meta) return;
        meta.scrollProgress = clamped;
        const card = document.querySelector('#ssb-story-list [data-book="' + CSS.escape(String(story.id)) + '"]');
        updateShelfProgress(card, clamped);
        readLabel(card, meta);
        if (sync.legacy) return;
        const generation = floating ? sync.floating : sync.render;
        completion.update(story, clamped, () => canAutoRead(story, floating, generation));
        const prior = scrollSaveTimers.get(story.id);
        clearTimeout(prior?.timer);
        const since = prior?.since || Date.now();
        const wait = Math.min(1200, Math.max(0, 12000 - (Date.now() - since)));
        const timer = setTimeout(() => flushProgress(story.id), wait);
        scrollSaveTimers.set(story.id, { story, progress: clamped, timer, since });
    }

    window.addEventListener('pagehide', flushAllProgress);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) { completion.cancel(); flushAllProgress(); }
        else if ($('#ssb-modal-overlay').hasClass('open') && !sync.busy && !state.editingStory && !sync.legacy &&
            state.activeTab === 'stories' && !state.hallReadingOpen && !$('#ssb-panel-stories').hasClass('mobile-reading')) {
            loadGlobalShelf().then(() => {
                if (!library.blocked && !state.editingStory && state.activeTab === 'stories' && !state.hallReadingOpen) renderStoriesPanel();
            });
        } else if (library.account && !library.blocked && !sync.loading &&
            ($('#ssb-modal-overlay').hasClass('open') || state.floatReader.open)) {
            library.identify().catch(error => { if (library.blocked) storageError(error); });
        }
    });

    function stopAutoScroll() {
        if (state.autoScroll.rafId) {
            cancelAnimationFrame(state.autoScroll.rafId);
            state.autoScroll.rafId = null;
        }
        state.autoScroll.active = false;
        state.autoScroll.lastTs = 0;
        state.autoScroll.carry = 0;
        $('#ssb-autoscroll-bar').hide();
        $('#ssb-btn-autoscroll, #ssb-float-btn-autoscroll')
            .removeClass('ssb-btn-primary')
            .html(`${iconSvg('play')}<span>自动阅读</span>`);
    }

    function startAutoScroll(target = 'main') {
        const app = getSettings().appearance;
        if (app.readingMode !== 'scroll') {
            app.readingMode = 'scroll';
            saveGlobalSettings();
            applyAppearance();
            if (target === 'float') renderFloatingReader();
            else renderStoriesPanel();
        }

        state.autoScroll.target = target;
        state.autoScroll.active = true;
        state.autoScroll.lastTs = 0;
        state.autoScroll.carry = 0;

        if (target === 'main') {
            $('#ssb-autoscroll-bar').css('display', 'flex');
            $('#ssb-btn-autoscroll').addClass('ssb-btn-primary').html(`${iconSvg('pause')}<span>滚屏中</span>`);
        } else {
            $('#ssb-float-btn-autoscroll').addClass('ssb-btn-primary').html(`${iconSvg('pause')}<span>暂停</span>`);
        }

        const step = (ts) => {
            if (!state.autoScroll.active) return;
            if (!state.autoScroll.lastTs) state.autoScroll.lastTs = ts;
            const dt = Math.min(64, ts - state.autoScroll.lastTs);
            state.autoScroll.lastTs = ts;

            const scrollEl =
                state.autoScroll.target === 'float'
                    ? document.querySelector('#ssb-float-reader .ssb-float-body')
                    : document.querySelector('#ssb-story-reader .ssb-scroll-view');

            if (!scrollEl) {
                stopAutoScroll();
                return;
            }

            // 基准速度 34 px/s * 倍率
            const pxPerSec = 34 * (state.autoScroll.speed || 1);
            state.autoScroll.carry += (pxPerSec * dt) / 1000;
            if (state.autoScroll.carry >= 1) {
                const whole = Math.floor(state.autoScroll.carry);
                state.autoScroll.carry -= whole;
                scrollEl.scrollTop += whole;

                if (scrollEl.scrollTop + scrollEl.clientHeight >= scrollEl.scrollHeight - 2) {
                    stopAutoScroll();
                    notify('info', '已自动阅读至本卷末尾');
                    return;
                }
            }
            state.autoScroll.rafId = requestAnimationFrame(step);
        };

        if (state.autoScroll.rafId) cancelAnimationFrame(state.autoScroll.rafId);
        state.autoScroll.rafId = requestAnimationFrame(step);
    }

    function bindScrollModeProgressAndResume($scrollView, story, isFirstOpenOfStory, isFloat = false) {
        const el = $scrollView[0];
        if (!el || !story) return;

        // 绑定用户上滑或触屏时自动暂停滚屏，以及实时记录进度
        $scrollView.on('wheel.ssbProgress', (e) => {
            if (state.autoScroll.active && e.originalEvent && e.originalEvent.deltaY < 0) {
                stopAutoScroll();
            }
        });
        $scrollView.on('touchstart.ssbProgress', () => {
            if (state.autoScroll.active) stopAutoScroll();
        });

        let restoring = true;
        $scrollView.on('scroll.ssbProgress', () => {
            const maxScroll = el.scrollHeight - el.clientHeight;
            const ratio = maxScroll > 4 ? Math.max(0, Math.min(1, el.scrollTop / maxScroll)) : 0;
            if (!restoring && maxScroll > 4) persistStoryProgressDebounced(story, ratio, isFloat);
            const pct = Math.round(ratio * 100);
            const pctText = `${pct}%`;
            if (isFloat) {
                $('#ssb-float-progress-label').text(`进度 ${pctText}`);
            } else {
                $('#ssb-reader-progress-label').text(pctText);
                $('#ssb-reader-progress-range').val(pct);
                $('#ssb-reader-top-progress').css('width', `${pct}%`);
            }
        });

        // A reused floating body can already belong to the next story by this frame.
        const rendering = isFloat ? sync.floating : sync.render;
        requestAnimationFrame(() => {
            if (!el.isConnected || rendering !== (isFloat ? sync.floating : sync.render)) return;
            const maxScroll = el.scrollHeight - el.clientHeight;
            requestAnimationFrame(() => { restoring = false; });
            if (!isFloat && typeof state.preserveScrollOnRerender === 'number') {
                el.scrollTop = state.preserveScrollOnRerender;
                state.preserveScrollOnRerender = null;
                return;
            }
            if (maxScroll > 20 && story.scrollProgress > 0.02) {
                el.scrollTop = Math.round(story.scrollProgress * maxScroll);
                const pct = Math.round(story.scrollProgress * 100);
                if (!isFloat) {
                    $('#ssb-reader-progress-label').text(`${pct}%`);
                    $('#ssb-reader-progress-range').val(pct);
                    $('#ssb-reader-top-progress').css('width', `${pct}%`);
                    if (isFirstOpenOfStory) {
                        showResumeToast(el, story, pct);
                    }
                } else {
                    $('#ssb-float-progress-label').text(`进度 ${pct}%`);
                }
            } else if (!isFloat) {
                $('#ssb-reader-progress-label').text('0%');
                $('#ssb-reader-progress-range').val(0);
                $('#ssb-reader-top-progress').css('width', '0%');
            }
        });
    }

    function showResumeToast(scrollEl, story, pct) {
        $('#ssb-resume-toast').remove();
        if (state.resumeToastTimer) clearTimeout(state.resumeToastTimer);

        const $toast = $(`
            <div class="ssb-resume-toast" id="ssb-resume-toast">
                <span style="display:inline-flex;align-items:center;gap:5px;">${iconSvg('book', 'ssb-icon-xs')}<span>已自动回滚至上次阅读位置（${pct}%）</span></span>
                <button type="button" class="ssb-btn ssb-btn-sm ssb-btn-soft" id="ssb-toast-backtop">${iconSvg('arrowUp', 'ssb-icon-xs')}<span>回到顶部</span></button>
            </div>
        `);
        $('#ssb-story-reader').append($toast);

        $toast.find('#ssb-toast-backtop').on('click', () => {
            scrollEl.scrollTo({ top: 0, behavior: 'smooth' });
            persistStoryProgressDebounced(story, 0);
            $toast.remove();
        });

        state.resumeToastTimer = setTimeout(() => {
            $toast.fadeOut(200, () => $toast.remove());
        }, 4200);
    }

    /** 初始化 CSS 多列左右平滑翻页引擎 */
    function toggleReaderHud(forceVisible) {
        state.hudVisible = typeof forceVisible === 'boolean' ? forceVisible : !state.hudVisible;
        const hide = !state.hudVisible;
        $('#ssb-story-reader .ssb-reader-hud-top, #ssb-story-reader .ssb-reader-hud-bottom').toggleClass('ssb-hud-hidden', hide);
        $('#ssb-para-bm-popover').remove();
        $('#ssb-modal').toggleClass('v-hidden', hide);
    }

    function ensureStoryBookmarks(story) {
        if (!story) return [];
        if (!Array.isArray(story.bookmarks)) story.bookmarks = [];
        return story.bookmarks;
    }

    async function toggleBookmarkAtPara(story, paraIdx, excerptText = '') {
        if (!story || !writable()) return;
        const list = [...ensureStoryBookmarks(story)];
        const idxNum = Math.max(0, Number(paraIdx) || 0);
        const existingIdx = list.findIndex((b) => Number(b.paraIdx) === idxNum);
        const $target = $(`#ssb-story-reader [data-para-idx="${idxNum}"]`);

        if (existingIdx >= 0) {
            list.splice(existingIdx, 1);

        } else {
            const rawExcerpt = (excerptText || $target.text() || '').replace(/\s+/g, ' ').trim().slice(0, 48);
            const pct = Number($('#ssb-reader-progress-range').val()) || Math.round((story.scrollProgress || 0) * 100);
            list.unshift({
                id: `bm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
                paraIdx: idxNum,
                excerpt: rawExcerpt || `第 ${idxNum + 1} 段`,
                progress: pct,
                createdAt: Date.now(),
            });
        }
        if (!await saveField(story, 'bookmarks', list)) return;
        story.bookmarks = list;
        $target.toggleClass('ssb-para-bookmarked', existingIdx < 0);
        notify('info', existingIdx < 0 ? '已添加段落书签' : '已移除该段落书签');
        const count = list.length;
        $('#ssb-hud-bm-count').text(count > 0 ? String(count) : '').toggle(count > 0);
        if ($('#ssb-toc-backdrop').hasClass('open')) {
            renderTocBookmarksSheet(story);
        }
    }

    function addCurrentVisibleBookmark(story) {
        if (!story) return;
        const $paras = $('#ssb-story-reader [data-para-idx]');
        if (!$paras.length) return toggleBookmarkAtPara(story, 0, story.title);
        const scrollView = document.getElementById('ssb-main-scroll-view') || document.getElementById('ssb-main-paged-stage');
        const topBound = scrollView ? scrollView.getBoundingClientRect().top + 70 : 120;
        let chosen = $paras[0];
        for (const el of $paras) {
            const r = el.getBoundingClientRect();
            if (r.width > 0 && r.height > 0 && r.bottom >= topBound && r.left >= -20 && r.left < window.innerWidth) {
                chosen = el;
                break;
            }
        }
        const paraIdx = Number(chosen.getAttribute('data-para-idx')) || 0;
        toggleBookmarkAtPara(story, paraIdx, (chosen.textContent || '').trim());
    }

    function jumpToStoryParagraph(story, paraIdx) {
        $('#ssb-toc-backdrop').removeClass('open');
        const app = getSettings().appearance;
        const el = document.querySelector(`#ssb-story-reader [data-para-idx="${paraIdx}"]`);
        if (!el) return;
        if (['paged', 'sim-paged'].includes(app.readingMode)) {
            const pState = state.pagedState;
            const colsEl = document.querySelector('#ssb-main-paged-stage .ssb-paged-columns');
            if (colsEl && pState.pageWidth > 0) {
                const step = pState.pageWidth + pState.gap;
                const targetPage = Math.max(0, Math.min(pState.total - 1, Math.floor(el.offsetLeft / step)));
                pState.page = targetPage;
                if (typeof pState.goDelta === 'function') pState.goDelta(0);
            }
        } else {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        el.classList.remove('ssb-para-flash');
        void el.offsetWidth;
        el.classList.add('ssb-para-flash');
        setTimeout(() => el.classList.remove('ssb-para-flash'), 1400);
    }

    function renderTocBookmarksSheet(story) {
        const $body = $('#ssb-toc-body').empty();
        $('.ssb-toc-tab-btn').removeClass('active');
        $(`.ssb-toc-tab-btn[data-toc-tab="${state.tocTab}"]`).addClass('active');

        if (state.tocTab === 'bookmarks') {
            const bms = ensureStoryBookmarks(story);
            $body.append(
                `<div class="ssb-toc-tip">双击或长按正文段落添加/取消书签，可点击编辑自定义书签索引</div>`
            );
            if (!bms.length) {
                $body.append(
                    `<div class="ssb-empty" style="padding:22px 12px;">本卷暂无书签<br/><span style="font-size:11px;opacity:0.75;">双击或长按正文段落添加/取消书签，可点击编辑自定义书签索引</span></div>`
                );
                return;
            }
            for (const bm of bms) {
                const para = Math.max(0, Math.trunc(Number(bm.paraIdx)) || 0);
                const progress = Math.max(0, Math.min(100, Number(bm.progress) || 0));
                const displayTitle = bm.label || bm.excerpt || `第 ${para + 1} 段`;
                const subNote = bm.label && bm.excerpt ? ` · ${String(bm.excerpt).slice(0, 20)}` : '';
                const $row = $(`
                    <div class="ssb-toc-item" data-jump-para="${para}">
                        <div class="ssb-toc-item-main">
                            <div class="ssb-toc-item-title">${escapeHtml(displayTitle)}</div>
                            <div class="ssb-toc-item-meta">第 ${para + 1} 段 · 进度 ${progress}% · ${formatTimestamp(bm.createdAt)}${escapeHtml(subNote)}</div>
                        </div>
                        <div style="display:inline-flex;align-items:center;gap:4px;flex-shrink:0;">
                            <button type="button" class="ssb-btn ssb-btn-sm ssb-bm-edit-btn" data-edit-bm="${escapeHtml(bm.id)}" title="编辑自定义书签索引">${iconSvg('edit', 'ssb-icon-xs')}</button>
                            <button type="button" class="ssb-btn ssb-btn-sm ssb-btn-danger ssb-bm-del-btn" data-del-bm="${escapeHtml(bm.id)}" title="删除书签">${iconSvg('trash', 'ssb-icon-xs')}</button>
                        </div>
                    </div>
                `);
                $body.append($row);
            }
            $body.off('click', '.ssb-toc-item').on('click', '.ssb-toc-item', function (e) {
                if ($(e.target).closest('.ssb-bm-del-btn, .ssb-bm-edit-btn').length) return;
                const pIdx = Number($(this).attr('data-jump-para'));
                jumpToStoryParagraph(story, pIdx);
            });
            $body.off('click', '.ssb-bm-edit-btn').on('click', '.ssb-bm-edit-btn', async function (e) {
                e.stopPropagation();
                const bid = $(this).attr('data-edit-bm');
                const targetBm = ensureStoryBookmarks(story).find((x) => x.id === bid);
                if (!targetBm) return;
                const nextLabel = prompt('编辑自定义书签索引名称（留空则恢复默认段落摘要）：', targetBm.label || targetBm.excerpt || '');
                if (nextLabel === null) return;
                const changed = story.bookmarks.map(b => b === targetBm ? { ...b, label: nextLabel.trim() } : b);
                if (!await saveField(story, 'bookmarks', changed)) return;
                story.bookmarks = changed;
                renderTocBookmarksSheet(story);
                notify('success', '书签索引已更新');
            });
            $body.off('click', '.ssb-bm-del-btn').on('click', '.ssb-bm-del-btn', async function (e) {
                e.stopPropagation();
                const bid = $(this).attr('data-del-bm');
                const bmsArr = ensureStoryBookmarks(story);
                const removed = bmsArr.find((x) => x.id === bid);
                const remaining = bmsArr.filter((x) => x.id !== bid);
                if (!await saveField(story, 'bookmarks', remaining)) return;
                story.bookmarks = remaining;
                if (removed) {
                    $(`#ssb-story-reader [data-para-idx="${removed.paraIdx}"]`).removeClass('ssb-para-bookmarked');
                }
                const count = story.bookmarks.length;
                $('#ssb-hud-bm-count').text(count > 0 ? String(count) : '').toggle(count > 0);
                renderTocBookmarksSheet(story);
            });
        } else {
            const list = readerList(story?.id);
            for (const item of list) {
                const isCur = story && item.id === story.id;
                const bmLen = item.bookmarkCount || 0;
                const $row = $(`
                    <div class="ssb-toc-item ${isCur ? 'active' : ''}" data-open-story="${escapeHtml(item.id)}">
                        <div class="ssb-toc-item-main">
                            <div class="ssb-toc-item-title">${escapeHtml(item.title)}</div>
                            <div class="ssb-toc-item-meta">${escapeHtml(item.character || '未命名角色')} · ${item.wordCount} 字${bmLen ? ` · ${bmLen} 书签` : ''}</div>
                        </div>
                        ${isCur ? '<span class="ssb-badge-soft">阅读中</span>' : ''}
                    </div>
                `);
                $body.append($row);
            }
            $body.off('click', '[data-open-story]').on('click', '[data-open-story]', function () {
                const sid = $(this).attr('data-open-story');
                if (!sid) return;
                $('#ssb-toc-backdrop').removeClass('open');
                stopAutoScroll();
                state.selectedStoryId = sid;
                state.hallReadingOpen = true;
                state.hudVisible = true;
                renderStoriesPanel();
            });
        }
    }

    function openTocBookmarksSheet(story, initialTab = 'bookmarks') {
        state.tocTab = initialTab;
        renderTocBookmarksSheet(story);
        $('#ssb-toc-backdrop').addClass('open');
    }

    function setupPagedReaderEngine($container, story, isFloat = false) {
        const pState = isFloat ? state.floatPagedState : state.pagedState;
        if (pState.resizeObs) {
            pState.resizeObs.disconnect();
            pState.resizeObs = null;
        }

        const viewportEl = $container.find('.ssb-paged-viewport')[0];
        const colsEl = $container.find('.ssb-paged-columns')[0];
        const shadowEl = $container.find('.ssb-page-turn-shadow')[0];
        if (!viewportEl || !colsEl) return;

        const gap = isFloat ? 32 : 44;
        pState.gap = gap;

        const recalcAndApply = () => {
            const vw = viewportEl.clientWidth, vh = viewportEl.clientHeight;
            if (!vw || !vh || !viewportEl.isConnected) return;
            pState.pageWidth = vw;
            colsEl.style.columnWidth = `${vw}px`;
            colsEl.style.columnGap = `${gap}px`;
            colsEl.style.height = `${vh}px`;

            const totalW = colsEl.scrollWidth;
            const totalPages = Math.max(1, Math.round((totalW + gap) / (vw + gap)));
            pState.total = totalPages;

            pState.page = Math.min(totalPages - 1, Math.max(0, Math.round((story.scrollProgress || 0) * (totalPages - 1))));
            applyPageTransform(false, 0);
        };

        const triggerSimPageShadow = (dir) => {
            if (!shadowEl || !dir) return;
            const isSimMode = getSettings().appearance.readingMode === 'sim-paged';
            if (!isSimMode) return;
            shadowEl.classList.remove('turn-next', 'turn-prev');
            void shadowEl.offsetWidth;
            shadowEl.classList.add(dir > 0 ? 'turn-next' : 'turn-prev');
            clearTimeout(shadowEl._tm);
            shadowEl._tm = setTimeout(() => {
                shadowEl.classList.remove('turn-next', 'turn-prev');
            }, 420);
        };

        const applyPageTransform = (saveProgress = true, dir = 0) => {
            const offset = pState.page * (pState.pageWidth + pState.gap);
            colsEl.style.transition = dir !== 0 ? 'transform 0.36s cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
            colsEl.style.transform = `translate3d(-${offset}px, 0, 0)`;
            if (dir !== 0) triggerSimPageShadow(dir);

            const ratio = pState.total > 1 ? pState.page / (pState.total - 1) : 0;
            const pct = Math.round(ratio * 100);
            const labelText = isFloat ? `第 ${pState.page + 1}/${pState.total} 页` : `${pState.page + 1}/${pState.total} · ${pct}%`;

            if (isFloat) {
                $('#ssb-float-progress-label').text(labelText);
                $('#ssb-float-page-prev').prop('disabled', pState.page <= 0);
                $('#ssb-float-page-next').prop('disabled', pState.page >= pState.total - 1);
            } else {
                $('#ssb-reader-progress-label').text(labelText);
                $('#ssb-reader-progress-range').val(pct);
                $('#ssb-reader-top-progress').css('width', `${pct}%`);
                $('#ssb-page-prev-btn').prop('disabled', pState.page <= 0);
                $('#ssb-page-next-btn').prop('disabled', pState.page >= pState.total - 1);
            }

            if (saveProgress) {
                persistStoryProgressDebounced(story, ratio, isFloat);
            }
        };

        const goDelta = (delta) => {
            if (delta === 0) {
                applyPageTransform(false, 0);
                return;
            }
            const next = pState.page + delta;
            if (next < 0) {
                notify('info', '已是本卷第一页');
                return;
            }
            if (next >= pState.total) {
                notify('info', '已达本卷末页，可在「目录·书签」切换下一篇');
                return;
            }
            pState.page = next;
            applyPageTransform(true, delta);
        };

        $container.find('.ssb-page-tap-zone.prev').on('click', (e) => {
            e.stopPropagation();
            goDelta(-1);
        });
        $container.find('.ssb-page-tap-zone.next').on('click', (e) => {
            e.stopPropagation();
            goDelta(1);
        });

        if (isFloat) {
            $('#ssb-float-page-prev').off('click').on('click', () => goDelta(-1));
            $('#ssb-float-page-next').off('click').on('click', () => goDelta(1));
        } else {
            $('#ssb-page-prev-btn').off('click').on('click', () => goDelta(-1));
            $('#ssb-page-next-btn').off('click').on('click', () => goDelta(1));
            $('#ssb-btn-backtop').off('click').on('click', () => {
                pState.page = 0;
                applyPageTransform(true, -1);
            });
        }

        // 手机端跟手仿真滑动翻页手势
        let touchStartX = 0;
        let touchStartY = 0;
        let draggingPage = false;
        viewportEl.addEventListener(
            'touchstart',
            (e) => {
                if (e.touches.length === 1) {
                    touchStartX = e.touches[0].clientX;
                    touchStartY = e.touches[0].clientY;
                    draggingPage = false;
                }
            },
            { passive: true }
        );
        viewportEl.addEventListener(
            'touchmove',
            (e) => {
                if (e.touches.length !== 1) return;
                const dx = e.touches[0].clientX - touchStartX;
                const dy = e.touches[0].clientY - touchStartY;
                if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
                    draggingPage = true;
                    const baseOffset = pState.page * (pState.pageWidth + pState.gap);
                    const damped = dx * 0.45;
                    colsEl.style.transition = 'none';
                    colsEl.style.transform = `translate3d(${-baseOffset + damped}px, 0, 0)`;
                }
            },
            { passive: true }
        );
        viewportEl.addEventListener(
            'touchend',
            (e) => {
                if (!e.changedTouches.length) return;
                const dx = e.changedTouches[0].clientX - touchStartX;
                const dy = e.changedTouches[0].clientY - touchStartY;
                if (Math.abs(dx) > 38 && Math.abs(dx) > Math.abs(dy) * 1.25) {
                    goDelta(dx < 0 ? 1 : -1);
                } else if (draggingPage) {
                    applyPageTransform(false, 1);
                }
                draggingPage = false;
            },
            { passive: true }
        );

        requestAnimationFrame(() => {
            recalcAndApply();
            setTimeout(recalcAndApply, 120);
        });

        if (typeof ResizeObserver !== 'undefined') {
            pState.resizeObs = new ResizeObserver(recalcAndApply);
            pState.resizeObs.observe(viewportEl);
        }

        pState.goDelta = goDelta;
        pState.jumpToRatio = (ratio) => {
            const targetPage = Math.min(pState.total - 1, Math.max(0, Math.round(ratio * (pState.total - 1))));
            const dir = targetPage >= pState.page ? 1 : -1;
            pState.page = targetPage;
            applyPageTransform(true, dir);
        };
    }

    // =========================================================================
    // 12. 界面渲染：多维筛选下拉、藏书阁书架、沉浸阅读器、抓取指令一键入库
    // =========================================================================
    function categoryTitle(cat) {
        // Hide only built-in decorations. The name, options and custom icons remain user data.
        const preset = DEFAULT_TAG_CATEGORIES.find(c => c.id === cat.id);
        const icon = cat.icon && cat.icon !== preset?.icon && cat.icon !== '🏷' ? cat.icon + ' ' : '';
        return icon + cat.name;
    }

    function openShelfFilters() {
        const layer = vbox('筛选藏书', `
            <div class="d-filter">
                <input type="search" class="ssb-input" placeholder="查找角色或标签" aria-label="查找角色或标签">
                <div class="d-seg"><button data-logic="OR">满足任一</button><button data-logic="AND">同时满足</button></div>
                <div class="d-scroll"></div>
                <div class="d-end">
                    <button class="ssb-btn" id="ssb-filter-manage-cats">管理分组</button>
                    <button class="ssb-btn" id="ssb-filter-clear-all">重置</button>
                    <button class="ssb-btn ssb-btn-primary" id="ssb-filter-apply"></button>
                </div>
            </div>`);
        const box = layer.find('.d-scroll'), field = layer.find('input');
        const picked = new Set(state.selectedFilters);
        let logic = state.filterLogic, status = state.readFilter;
        const current = getCtx().name2;
        const roles = [...getAllCharacterCounts().keys()].sort((a, b) => a.localeCompare(b, 'zh-CN'));
        const shortcuts = [['__FAV__', '收藏'], ...roles.map(name => ['role::' + name, name])];
        if (current) shortcuts.unshift(['__CURRENT__', '当前角色']);
        const readCounts = { unread: 0, reading: 0, read: 0 };
        const storyTags = new Set();
        for (const story of state.stories) {
            readCounts[statusFor(story)]++;
            for (const tag of story.tags || []) {
                if (typeof tag === 'string' && tag) storyTags.add(tag);
            }
        }

        function refresh() {
            layer.find('[data-logic]').each(function () {
                const on = this.dataset.logic === logic;
                $(this).toggleClass('on', on).attr('aria-pressed', String(on));
            });
            box.find('[data-fkey]').each(function () {
                const key = this.dataset.fkey;
                const on = this.hasAttribute('data-reading') ? key === status : picked.has(key);
                $(this).toggleClass('selected', on).attr('aria-pressed', String(on));
            });
            const count = matchingStories([...picked], logic, status).length;
            layer.find('#ssb-filter-apply').text('查看结果 · ' + count);
        }

        function draw() {
            const query = field.val().trim().toLowerCase();
            box.empty();
            function group(name, entries, cat, reading = false) {
                const results = entries.filter(([, label]) => !query || label.toLowerCase().includes(query) || name.toLowerCase().includes(query));
                if (query && !results.length) return;
                const head = $('<div class="d-head">').text(name).appendTo(box);
                if (cat) {
                    $('<button type="button">＋ 新增</button>').appendTo(head).on('click', () => {
                        const form = $('<form class="d-add"><input class="ssb-input" placeholder="新标签名称" aria-label="新标签名称"><button class="ssb-btn" type="submit">添加</button><button class="ssb-btn" type="button">取消</button></form>');
                        box.find('form').remove();
                        form.insertAfter(head);
                        form.find('input').trigger('focus');
                        form.find('[type=button]').click(() => form.remove());
                        form.on('submit', e => {
                            e.preventDefault();
                            const text = form.find('input').val().trim();
                            if (!text) return;
                            if (!cat.options.includes(text)) {
                                cat.options.push(text);
                                saveGlobalSettings();
                            }
                            picked.add(cat.id + '::' + text);
                            const pos = box.scrollTop();
                            field.val('');
                            draw();
                            box.scrollTop(pos);
                        });
                    });
                }
                const chips = $('<div class="d-choices">').appendTo(box);
                for (const [key, label] of results) {
                    const chip = $('<button class="ssb-filter-chip" type="button">').text(label).attr('data-fkey', key).appendTo(chips);
                    if (reading) chip.attr('data-reading', '');
                    chip.on('click', () => {
                        if (reading) status = key;
                        else if (picked.has(key)) picked.delete(key);
                        else picked.add(key);
                        refresh();
                    });
                }
            }
            group('阅读状态', [['', '全部'], ...Object.entries(readLabels).map(([k, name]) => [k, name + ' ' + readCounts[k]])], null, true);
            group('角色与收藏', shortcuts);
            // 导入的标签可能没有对应分组，仍允许按原键筛选。
            const extra = new Set(storyTags);
            for (const [key] of shortcuts) extra.delete(key);
            for (const cat of getSettings().tagCategories) {
                const entries = cat.options.map(label => [cat.id + '::' + label, label]);
                for (const [key] of entries) extra.delete(key);
                group(categoryTitle(cat), entries, cat);
            }
            if (extra.size) group('其他标签', [...extra].map(key => [key, formatTagDisplay(key)]));
            if (!box.children().length) box.text('暂无匹配的标签');
            refresh();
        }
        field.on('input', draw);
        layer.find('[data-logic]').click(function () { logic = this.dataset.logic; refresh(); });
        layer.find('#ssb-filter-manage-cats').click(() => { vclose(); openCategoryManagerModal(); });
        layer.find('#ssb-filter-clear-all').click(() => {
            picked.clear();
            status = '';
            logic = 'OR';
            field.val('');
            draw();
        });
        layer.find('#ssb-filter-apply').click(() => {
            state.selectedFilters = [...picked];
            state.readFilter = status;
            state.filterLogic = logic;
            vclose();
            renderStoriesPanel();
        });
        draw();
    }

    function renderMultiFilterUI() {
        const selCount = state.selectedFilters.length + (state.readFilter ? 1 : 0);
        $('#ssb-filter-trigger').attr('aria-label', '标签筛选，已选 ' + selCount + ' 项').toggleClass('ssb-btn-soft', selCount > 0);

        // 渲染已激活筛选胶囊栏
        const $activeBar = $('#ssb-active-filters').empty();
        const pills = state.selectedFilters.filter(key => key !== '__FAV__');
        if (pills.length) {
            pills.forEach((fk) => {
                const $pill = $(`<button type="button" class="ssb-active-tag" title="点击移除此筛选条件">${escapeHtml(describeFilterKey(fk))} ×</button>`);
                $pill.on('click', () => toggleFilterSelection(fk));
                $activeBar.append($pill);
            });
            $activeBar.show();
        } else {
            $activeBar.hide();
        }
    }

    /** 一键将阅读器中抓取到的指令入库 */
    function saveCapturedPromptToLibrary(story, targetType = 'prompt') {
        if (!story || !story.promptText || !story.promptText.trim()) {
            notify('warning', '该篇番外没有关联的抓取指令');
            return;
        }
        const cfg = getSettings();
        const content = story.promptText.trim();
        const defaultName =
            story.promptTitle && story.promptTitle !== '上一楼发送指令' && story.promptTitle !== '来自上一楼指令'
                ? story.promptTitle
                : `${story.title} · 指令`;

        const customName = prompt(
            targetType === 'template' ? '存入【番外通用模板】— 请确认模板标题：' : '存入【专项提示词指令库】— 请确认指令标题：',
            defaultName
        );
        if (customName === null) return;
        const finalTitle = customName.trim() || defaultName;

        if (targetType === 'template') {
            if (cfg.templates.some((t) => t.content.trim() === content)) {
                notify('info', '通用模板中已存在相同内容的模板');
                return;
            }
            cfg.templates.unshift({
                id: `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                title: finalTitle,
                content,
            });
            saveGlobalSettings();
            notify('success', `已入库至通用模板：「${finalTitle}」`);
        } else {
            if (cfg.prompts.some((p) => p.content.trim() === content)) {
                notify('info', '专项指令库中已存在相同内容的指令');
                return;
            }
            cfg.prompts.unshift({
                id: `pr_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                title: finalTitle,
                content,
            });
            saveGlobalSettings();
            notify('success', `已入库至专项指令库：「${finalTitle}」`);
        }
    }

    async function deleteOne(story) {
        if (!story || !writable()) return false;
        await flushProgress(story.id);
        if (!await saveField(story, 'deleted', true)) return false;
        state.stories = state.stories.filter(s => s.id !== story.id);
        details.delete(story.id);
        state.batchSelectedIds.delete(story.id);
        if (state.selectedStoryId === story.id) {
            state.selectedStoryId = null;
            state.hallReadingOpen = state.editingStory = false;
            $('#ssb-panel-stories').removeClass('mobile-reading hall-reading');
        }
        if (state.floatReader.storyId === story.id) closeFloatingReader();
        return true;
    }

    async function deleteStoryDirectly(story) {
        if (!story || !writable()) return;
        if (!confirm(`确定从各端藏书阁移除《${story.title}》吗？服务端保留历史版本。`)) return;
        if (!await deleteOne(story)) return;
        renderAll();
        banner('已删除 · ' + story.title, '撤销', async () => {
            if (!await saveField(story, 'deleted', false)) return;
            setCatalog(library.catalog());
            renderAll();
        });
    }

    function updateModalReadingClasses() {
        const app = getSettings().appearance;
        const isHallMode = (app.shelfViewMode || 'hall') === 'hall';
        const $panel = $('#ssb-panel-stories');
        const inMobileReading =
            state.activeTab === 'stories' && (isHallMode ? Boolean(state.hallReadingOpen) : $panel.hasClass('mobile-reading'));
        const inHallReading = state.activeTab === 'stories' && isHallMode && Boolean(state.hallReadingOpen);
        $('#ssb-modal').toggleClass('ssb-mobile-reading', inMobileReading);
        $('#ssb-modal').toggleClass('ssb-hall-reading', inHallReading);
    }

    async function renderStoriesPanel({ shelfOnly = false } = {}) {
        const generation = shelfOnly ? sync.render : ++sync.render;
        if (sync.legacy && state.editingStory) {
            state.editingStory = false;
            writable();
        }
        if (!shelfOnly) { previewExitEditor(); $('#ssb-story-reader').removeClass('ssb-preview-editor'); }
        const cfg = getSettings();
        const app = cfg.appearance;
        const isHallMode = (app.shelfViewMode || 'hall') === 'hall';

        const $panel = $('#ssb-panel-stories');
        $panel.toggleClass('hall-mode', isHallMode);
        $panel.toggleClass('hall-reading', isHallMode && state.hallReadingOpen);
        $panel.toggleClass('immersive-reader', !isHallMode && Boolean(app.immersiveSidebarHidden));
        $('#ssb-full-text').attr('aria-pressed', String(!!app.fullTextSearch)).toggleClass('ssb-btn-soft', !!app.fullTextSearch);
        $('#ssb-search-input').attr('placeholder', app.fullTextSearch ? '搜索正文与关联指令' : '标题、角色、摘要或标签');
        updateModalReadingClasses();

        renderMultiFilterUI();

        // 批量管理栏状态
        const $batchBar = $('#ssb-batch-bar');
        if (state.batchMode) {
            $batchBar.show();
        } else {
            $batchBar.hide();
        }

        const filtered = getFilteredStories();
        if (state.batchMode) {
            const selected = state.batchSelectedIds;
            const count = filtered.filter(s => selected.has(s.id)).length;
            const hidden = selected.size - count;
            $('#ssb-batch-count').text('已选 ' + selected.size + ' 篇' + (hidden ? '（含筛选外 ' + hidden + ' 篇）' : ''));
            $('#ssb-batch-all').text(filtered.length && count === filtered.length ? '取消全选结果' : '全选结果');
        }
        moreObserver?.disconnect();
        const $list = $('#ssb-story-list').empty();

        if (!state.stories.length && !sync.legacy && (sync.error || !state.dbReady || library.problems.length || sync.legacyCount)) {
            const message = sync.error ? '服务端目录读取失败，请到数据管理重试' :
                !state.dbReady ? '正在读取服务端目录…' :
                library.problems.length ? '服务端目录需要检查' : '本机有旧藏。请先备份，再手动合并至服务端';
            $('<div class="ssb-empty">').text(message).appendTo($list);
        } else if (!filtered.length) {
            $list.html(`
                <div class="ssb-empty">
                    <div>${iconSvg('book', 'ssb-icon-lg')}</div>
                    <div>${state.stories.length ? '没有匹配的番外' : '藏书阁暂无番外'}</div>
                    <div class="ssb-data-note">${state.stories.length ? '调整筛选条件，或启用全文搜索。' : '点击「补抓」收录末楼，或在更多菜单新建番外。'}</div>
                </div>
            `);
        } else {
            fillShelf($list[0], filtered, isHallMode);
        }
        home33();
        updateStorageStatus();
        if (search.busy || search.failed) {
            $('<div class="ssb-search-progress" role="status">').text(search.busy ? '正在检索正文与关联指令…' : '正文检索未完成，请稍后重试').insertAfter('#ssb-story-list .bar33');
        }
        $('#ssb-batch-all').prop('disabled', search.busy || search.failed);
        if (shelfOnly) return;
        if (!state.hallReadingOpen && !$panel.hasClass('mobile-reading') && (isHallMode || window.innerWidth < 900)) {
            $('#ssb-story-reader').empty();
            return;
        }

        const meta = state.stories.find(s => s.id === state.selectedStoryId) || filtered[0];
        const $reader = $('#ssb-story-reader').empty();
        if (!meta) {
            $reader.html('<div class="ssb-empty">选择篇目以展卷翻阅</div>');
            return;
        }
        state.selectedStoryId = meta.id;
        let current = details.get(meta.id);
        if (!current) {
            $reader.html('<div class="ssb-empty" role="status">正在读取正文…</div>');
            try {
                current = await readStory(meta, true);
            } catch (error) {
                if (generation === sync.render) showReadError($reader, error, renderStoriesPanel);
                return;
            }
            if (generation !== sync.render || state.activeTab !== 'stories' || state.selectedStoryId !== meta.id) return;
        }

        const isFirstOpenOfStory = state.lastRenderedStoryId !== current.id;
        state.lastRenderedStoryId = current.id;

        if (state.editingStory) {
            // Pin to the version actually read, even if a background refresh
            // updated the catalog while this editor was open.
            let editVersion = loadedVersions.get(current) || library.revision(current.id);
            const curTagText = Array.isArray(current.tags) && current.tags.length ? `${current.tags.length} 个标签` : '点击设置';
            $reader.html(`
                <div class="ssb-reader-bar ssb-edit-top-bar">
                    <div class="ssb-reader-left-nav">
                        <button type="button" class="ssb-btn" id="ssb-btn-cancel-edit">${iconSvg('arrowLeft')}<span>退出编辑</span></button>
                    </div>
                    <div class="ssb-reader-actions">
                        <button type="button" class="ssb-btn ssb-btn-primary" id="ssb-btn-save-edit">${iconSvg('save')}<span>保存修改</span></button>
                    </div>
                </div>
                <div class="ssb-scroll-view ssb-edit-scroll">
                    <div class="ssb-edit-form-wrap">
                        <div class="ssb-edit-field">
                            <label class="ssb-form-label" for="ssb-edit-title">番外标题</label>
                            <input class="ssb-input" id="ssb-edit-title" value="${escapeHtml(current.title)}" placeholder="输入番外标题..." />
                        </div>

                        <div class="ssb-edit-meta-grid">
                            <div class="ssb-edit-field">
                                <label class="ssb-form-label" for="ssb-edit-char">归属角色</label>
                                <input class="ssb-input" id="ssb-edit-char" value="${escapeHtml(current.character || '')}" placeholder="角色名" />
                            </div>
                            <div class="ssb-edit-field">
                                <label class="ssb-form-label">分类标签</label>
                                <button type="button" class="ssb-btn ssb-edit-tag-trigger" id="ssb-edit-open-tags">${iconSvg('tag', 'ssb-icon-xs')}<span>${escapeHtml(curTagText)}</span></button>
                            </div>
                            <div class="ssb-edit-field">
                                <label class="ssb-form-label" for="ssb-edit-model">执笔模型</label>
                                <input class="ssb-input" id="ssb-edit-model" placeholder="模型名称" value="${escapeHtml(current.model || '')}" />
                            </div>
                        </div>

                        <div class="ssb-edit-field">
                            <div class="ssb-edit-field-head">
                                <label class="ssb-form-label" for="ssb-edit-prompt">关联指令（可选）</label>
                                <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-edit-unlink">解除关联</button>
                                <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-edit-copy-prompt">${iconSvg('copy', 'ssb-icon-xs')}<span>复制</span></button>
                            </div>
                            <textarea class="ssb-textarea" id="ssb-edit-prompt" rows="3" placeholder="记录生成本篇番外的提示词指令...">${escapeHtml(current.promptText || '')}</textarea>
                        </div>

                        <div class="ssb-edit-field">
                            <div class="ssb-edit-field-head">
                                <label class="ssb-form-label" for="ssb-edit-content">番外正文</label>
                                <div class="ssb-edit-field-ops">
                                    <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-edit-fold-clean" title="按当前正则规则剔除折叠/隐藏块">${iconSvg('sparkles', 'ssb-icon-xs')}<span>按正则精简</span></button>
                                    <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-edit-copy-content">${iconSvg('copy', 'ssb-icon-xs')}<span>复制</span></button>
                                </div>
                            </div>
                            <textarea class="ssb-textarea" id="ssb-edit-content" rows="15">${escapeHtml(current.content || '')}</textarea>
                        </div>
                    </div>
                </div>
            `);

            $('#ssb-btn-cancel-edit').on('click', () => {
                state.editingStory = false;
                renderStoriesPanel();
            });
            $('#ssb-edit-open-tags').on('click', () => openStoryTaggingModal([current.id]));
            $('#ssb-edit-unlink').on('click', () => {
                const field = document.getElementById('ssb-edit-prompt');
                field.value = '';
                field.dispatchEvent(new Event('input', { bubbles: true }));
                tell('已清空本篇指令，保存修改后生效');
            });
            $('#ssb-edit-copy-prompt').on('click', async () => {
                const ok = await copyText($('#ssb-edit-prompt').val() || '');
                notify(ok ? 'success' : 'warning', ok ? '已复制关联指令' : '关联指令为空或复制失败');
            });
            $('#ssb-edit-copy-content').on('click', async () => {
                const ok = await copyText($('#ssb-edit-content').val() || '');
                notify(ok ? 'success' : 'error', ok ? '已复制番外正文' : '复制失败');
            });
            const formState = () => JSON.stringify($reader.find('.ssb-edit-form-wrap input, .ssb-edit-form-wrap textarea')
                .toArray().map(field => field.value));
            $('#ssb-btn-save-edit').on('click', async () => {
                const initial = formState();
                const promptText = $('#ssb-edit-prompt').val().trim();
                const content = $('#ssb-edit-content').val();
                const changes = {
                    title: $('#ssb-edit-title').val().trim() || '未命名番外',
                    character: $('#ssb-edit-char').val().trim() || '未命名角色',
                    model: $('#ssb-edit-model').val().trim(),
                    promptText, promptTitle: promptText ? current.promptTitle : '',
                    content, hash: computeContentHash(content),
                };
                if (!writable() || $('#ssb-btn-save-edit').prop('disabled')) return;
                if (!content.trim() && current.content.trim() && !confirm('将清空本篇正文，仍要保存？')) return;
                if (changes.title !== current.title || changes.character !== current.character) {
                    changes.title = nextStoryTitle(changes.title, changes.character, current.id);
                }
                $('#ssb-btn-save-edit').prop('disabled', true);
                const updated = { ...current, ...changes, updatedAt: Date.now() };
                if ('rawContent' in updated) updated.rawContent = content;
                if ('prompt' in updated) updated.prompt = promptText;
                if (!promptText && current.promptText) delete updated.promptId;
                try {
                    const card = await library.save(current.id, 'body', updated, editVersion);
                    Object.assign(meta, card);
                    Object.assign(current, updated);
                    if (!Object.hasOwn(updated, 'promptId')) delete current.promptId;
                    editVersion = library.revision(current.id);
                    loadedVersions.set(current, editVersion);
                    if (state.searchQuery) searchBodies();
                    updateStorageStatus();
                } catch (err) {
                    storageError(err);
                    if (generation === sync.render) $('#ssb-btn-save-edit').prop('disabled', false);
                    return;
                }
                if (generation !== sync.render || !state.editingStory) return;
                if (initial !== formState()) {
                    $('#ssb-btn-save-edit').prop('disabled', false);
                    return tell('已保存上一次提交，后续修改仍在编辑中，请再次保存');
                }
                previewDraftDrop(current.id);
                state.editingStory = false;
                notify('success', '已保存「' + escapeHtml(changes.title) + '」');
                renderStoriesPanel();
            });
            previewStoryEditor(current);
            return;
        }

        // 构建阅读器内快捷正则分组下拉菜单
        const rxSelectOptions = [
            `<option value="__ACTIVE__" ${readerOverride(current.id) === '__ACTIVE__' ? 'selected' : ''}>正则：按已启分组</option>`,
            `<option value="__OFF__" ${readerOverride(current.id) === '__OFF__' ? 'selected' : ''}>原文（关闭正则）</option>`,
            ...cfg.regexGroups.map(
                (g) =>
                    `<option value="${escapeHtml(g.id)}" ${readerOverride(current.id) === g.id ? 'selected' : ''}>仅：${escapeHtml(g.name)}</option>`
            ),
        ].join('');

        // 抓取到的指令块 + 统一为「快速入库」「编辑」「复制」三个按钮
        const promptFoldHtml = current.promptText
            ? `<details class="ssb-prompt-fold">
                    <summary>
                        <span class="ssb-fold-summary-left">
                            <span class="d-fold-label"></span>
                            <span>番外指令${current.promptTitle ? ` · ${escapeHtml(current.promptTitle)}` : ''}</span>
                        </span>
                        <span class="ssb-fold-ops">
                            <button type="button" class="ssb-btn ssb-btn-sm ssb-btn-soft" id="ssb-btn-ingest-prompt" title="快速存入专项指令库">${iconSvg('inbox', 'ssb-icon-xs')}<span>快速入库</span></button>
                            <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-btn-edit-prompt" title="快捷编辑关联指令">${iconSvg('edit', 'ssb-icon-xs')}<span>编辑</span></button>
                            <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-btn-copy-prompt">${iconSvg('copy', 'ssb-icon-xs')}<span>复制</span></button>
                        </span>
                    </summary>
                    <pre>${escapeHtml(current.promptText)}</pre>
               </details>`
            : '';

        const headerTagsHtml = '';

        // 文章尾部执笔模型印章铭牌
        const colophonHtml =
            app.showModelColophon !== false
                ? `<footer class="ssb-model-colophon">
                       <span class="ssb-model-seal">✦ 执笔模型：${escapeHtml(current.model || '未记录（可在编辑中补充）')}</span>
                       <span>${countWords(current.content)} 字 · 收录于 ${escapeHtml(current.createdAt || '')}</span>
                   </footer>`
                : '';

        const indentClass = app.paragraphIndent ? '' : 'no-indent';
        const isSimPaged = app.readingMode === 'sim-paged';
        const isPaged = app.readingMode === 'paged' || isSimPaged;
        const readModeLabel = isSimPaged ? '仿真翻页' : isPaged ? '左右翻页' : '上下滚动';
        const heading32 = title32(current);
        const renderedRawHtml = renderStoryContent(heading32.body, true, current.character, false, readerOverride(current.id));
        const renderedBodyHtml = decorateReaderParagraphsWithBookmarks(renderedRawHtml, ensureStoryBookmarks(current));
        const bmCount = ensureStoryBookmarks(current).length;
        const pctNow = Math.round((current.scrollProgress || 0) * 100);
        const hudHideClass = state.hudVisible ? '' : 'ssb-hud-hidden';

        const { previous: prevStory, next: nextStory } = adjacentStories(readerList(current.id), current.id);

        const mainArticleInner = `
            <header class="ssb-book-header">
                <h3 class="ssb-book-title">${escapeHtml(current.title)}</h3>
                <div class="ssb-book-sub">
                    <span>${escapeHtml(current.character || '未知角色')}</span>
                    <span>·</span>
                    <span>${escapeHtml(current.createdAt || '')}</span>
                    <span>·</span>
                    <span>${(current.content || '').length} 字</span>
                </div>
                ${headerTagsHtml}
            </header>
            ${promptFoldHtml}
            <div class="ssb-book-content mes_text ${indentClass}">${renderedBodyHtml}</div>
            ${colophonHtml}
            <div class="ssb-chapter-end-nav">
                <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-prev-story-btn" ${prevStory ? '' : 'disabled'}>${iconSvg('chevronLeft', 'ssb-icon-xs')}<span>上一篇</span></button>
                <span style="font-size:11px;opacity:0.6;">· 卷终 ·</span>
                <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-next-story-btn" ${nextStory ? '' : 'disabled'}><span>下一篇</span>${iconSvg('chevronRight', 'ssb-icon-xs')}</button>
            </div>
        `;

        $reader.html(`
            <div class="ssb-reader-top-progress-track"><div id="ssb-reader-top-progress" style="width:${pctNow}%;"></div></div>

            <!-- 顶部极简 HUD（左返回，右：标签 / 复制 / 编辑 / 全屏幕） -->
            <div class="ssb-reader-hud-top ${hudHideClass}">
                <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-btn-back-shelf" title="退出阅读返回书架">${iconSvg('arrowLeft')}</button>
                <span class="ssb-hud-title">${escapeHtml(current.title)}</span>
                <div style="display:flex;align-items:center;gap:4px;flex-shrink:0;">
                    <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-hud-top-tag" title="设置分类标签">${iconSvg('tag')}</button>
                    <button type="button" class="ssb-btn ssb-btn-sm" id="v-readfloat" data-v="float" title="悬浮窗">${iconSvg("float")}</button>
                    <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-hud-top-copy" title="复制正文">${iconSvg('copy')}</button>
                    <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-hud-top-edit" title="编辑本篇番外">${iconSvg('edit')}</button>
                    <button type="button" class="ssb-btn ssb-btn-sm ${state.desktopFsMode === 'native' ? 'ssb-btn-soft' : ''}" id="ssb-btn-native-fs" title="${state.desktopFsMode === 'native' ? '切回网页全屏' : '真全屏（占满显示器）'}" style="${state.desktopFullscreen && window.innerWidth > 768 ? '' : 'display:none;'}">${iconSvg('monitor')}</button>
                    <button type="button" class="ssb-btn ssb-btn-sm ${state.desktopFullscreen ? 'ssb-btn-soft' : ''}" id="ssb-btn-immersive-hide" title="${state.desktopFullscreen ? '退出全屏' : '网页全屏（占满浏览器）'}">${iconSvg(state.desktopFullscreen ? 'minimize' : 'maximize')}</button>
                </div>
            </div>

            <!-- 正文区域（支持上下滚动 & 左右仿真翻页） -->
            ${
                isPaged
                    ? `<div class="ssb-scroll-view is-paged-mode" id="ssb-reader-tap-area" style="padding:52px 0 92px;">
                           <div class="ssb-paged-stage ${isSimPaged ? 'is-sim-turn' : ''}" id="ssb-main-paged-stage">
                               <div class="ssb-page-turn-shadow"></div>
                               <div class="ssb-page-tap-zone prev" title="点击翻至上一页"><span class="ssb-page-tap-hint">‹</span></div>
                               <div class="ssb-page-tap-zone next" title="点击翻至下一页"><span class="ssb-page-tap-hint">›</span></div>
                               <div class="ssb-paged-viewport">
                                   <div class="ssb-paged-columns">${mainArticleInner}</div>
                               </div>
                           </div>
                       </div>`
                    : `<div class="ssb-scroll-view" id="ssb-main-scroll-view" style="padding:52px 14px 104px;">
                           <article class="ssb-book-sheet">${mainArticleInner}</article>
                       </div>`
            }

            <!-- 底部极简 HUD（参考 p3） -->
            <div class="ssb-reader-hud-bottom ${hudHideClass}">
                <div class="ssb-hud-progress-row">
                    <span id="ssb-reader-progress-label">${pctNow}%</span>
                    <input type="range" id="ssb-reader-progress-range" min="0" max="100" value="${pctNow}" />
                    <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-btn-backtop">回顶</button>
                </div>
                <div class="ssb-hud-nav-grid ssb-hud-nav-4">
                    <button type="button" class="ssb-hud-nav-btn" id="ssb-hud-prev-story" ${prevStory ? '' : 'disabled'}>${iconSvg('chevronLeft')}<span>上一篇</span></button>
                    <button type="button" class="ssb-hud-nav-btn" id="ssb-hud-toc-btn">${iconSvg('list')}<span>目录</span></button>
                    <button type="button" class="ssb-hud-nav-btn" id="ssb-hud-theme-btn">${iconSvg('sliders')}<span>排版/翻页</span></button>
                    <button type="button" class="ssb-hud-nav-btn" id="ssb-hud-next-story" ${nextStory ? '' : 'disabled'}>${iconSvg('chevronRight')}<span>下一篇</span></button>
                </div>
            </div>
        `);

        refreshCustomPickers();
        previewReader(current, rxSelectOptions, isPaged);
        hydrateShadowIslands($reader[0]);
        mount32(current, heading32);

        if (isPaged) {
            setupPagedReaderEngine($('#ssb-main-paged-stage'), current, false);
        } else {
            const $sv = $('#ssb-main-scroll-view');
            bindScrollModeProgressAndResume($sv, current, isFirstOpenOfStory, false);
            $('#ssb-btn-backtop').on('click', () => {
                stopAutoScroll();
                $sv[0]?.scrollTo({ top: 0, behavior: 'smooth' });
                persistStoryProgressDebounced(current, 0);
            });
        }

        // 点击正文中间区域隐藏/呼出上下边栏；双击或长按段落添加/取消书签
        const $tapArea = isPaged ? $('#ssb-main-paged-stage') : $('#ssb-main-scroll-view');
        let longPressTimer = null;
        let longPressTriggered = false;

        $tapArea.on('touchstart', '[data-para-idx]', function () {
            longPressTriggered = false;
            const $p = $(this);
            clearTimeout(longPressTimer);
            longPressTimer = setTimeout(() => {
                longPressTriggered = true;
                toggleBookmarkAtPara(current, Number($p.attr('data-para-idx')), $p.text());
            }, 460);
        });
        $tapArea.on('touchmove touchend touchcancel', () => {
            clearTimeout(longPressTimer);
        });

        $tapArea.on('click', (e) => {
            if (longPressTriggered) {
                longPressTriggered = false;
                return;
            }
            if ($(e.target).closest('button, a, summary, details, .ssb-page-tap-zone').length) return;
            const $para = $(e.target).closest('[data-para-idx]');
            if ($para.length && e.shiftKey) {
                toggleBookmarkAtPara(current, Number($para.attr('data-para-idx')), $para.text());
                return;
            }
            toggleReaderHud();
        });
        $tapArea.on('dblclick', '[data-para-idx]', function (e) {
            e.stopPropagation();
            toggleBookmarkAtPara(current, Number($(this).attr('data-para-idx')), $(this).text());
        });

        // 进度条拖动
        $('#ssb-reader-progress-range').on('input', function () {
            const ratio = Number($(this).val()) / 100;
            if (isPaged && typeof state.pagedState.jumpToRatio === 'function') {
                state.pagedState.jumpToRatio(ratio);
            } else {
                const sv = document.getElementById('ssb-main-scroll-view');
                if (sv) sv.scrollTop = ratio * Math.max(0, sv.scrollHeight - sv.clientHeight);
            }
        });

        // HUD 控制事件
        $('#ssb-btn-back-shelf').on('click', () => {
            if (state.desktopFullscreen) {
                setDesktopReaderFullscreen(false);
                return;
            }
            stopAutoScroll();
            state.hallReadingOpen = false;
            readerIds = null;
            state.hudVisible = true;
            $panel.removeClass('hall-reading mobile-reading');
            flushAllProgress();
            updateModalReadingClasses();
            renderStoriesPanel();
        });
        $('#ssb-hud-top-tag').on('click', (e) => {
            e.stopPropagation();
            openStoryTaggingModal([current.id]);
        });
        $('#ssb-hud-top-copy').on('click', async (e) => {
            e.stopPropagation();
            const ok = await copyText(getProcessedBody(current, Boolean(app.exportCleanFolded)));
            notify(ok ? 'success' : 'error', ok ? '已复制本篇正文' : '复制失败');
        });
        $('#ssb-hud-top-edit').on('click', (e) => {
            e.stopPropagation();
            stopAutoScroll();
            state.editingStory = true;
            renderStoriesPanel();
        });
        $('#ssb-btn-edit-prompt').on('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            stopAutoScroll();
            state.editingStory = true;
            renderStoriesPanel();
            setTimeout(() => document.getElementById('ssb-edit-prompt')?.focus(), 80);
            if ($('#ssb-edit-prompt').closest('.ssb-edit-field').hasClass('is-collapsed')) $('.ssb-preview-fold').click();
        });
        $('#ssb-hud-prev-story').on('click', (e) => {
            e.stopPropagation();
            if (!prevStory) return;
            stopAutoScroll();
            state.selectedStoryId = prevStory.id;
            renderStoriesPanel();
        });
        $('#ssb-hud-next-story').on('click', (e) => {
            e.stopPropagation();
            if (!nextStory) return;
            stopAutoScroll();
            state.selectedStoryId = nextStory.id;
            renderStoriesPanel();
        });
        $('#ssb-btn-native-fs').on('click', (e) => {
            e.stopPropagation();
            const nextMode = state.desktopFsMode === 'native' ? 'web' : 'native';
            setDesktopReaderFullscreen(nextMode);
        });
        $('#ssb-btn-immersive-hide').on('click', (e) => {
            e.stopPropagation();
            previewFullscreen(); return;
            if (window.innerWidth > 768) {
                setDesktopReaderFullscreen(state.desktopFullscreen ? 'none' : 'web');
            } else {
                toggleReaderHud(false);
            }
        });
        $('#ssb-hud-top-bm, #ssb-hud-bm-btn').on('click', (e) => {
            e.stopPropagation();
            addCurrentVisibleBookmark(current);
        });
        $('#ssb-hud-toc-btn').on('click', (e) => {
            e.stopPropagation();
            openTocBookmarksSheet(current, 'chapters');
        });
        $('#ssb-hud-theme-btn').on('click', (e) => {
            e.stopPropagation();
            applyAppearance();
            switchAppearanceTab('layout');
            $('#ssb-appearance-backdrop').addClass('open');
        });
        $('#ssb-hud-daynight-btn').on('click', (e) => {
            e.stopPropagation();
            toggleDayNight();
        });
        $('#ssb-btn-switch-readmode').on('click', (e) => {
            e.stopPropagation();
            stopAutoScroll();
            const order = ['scroll', 'paged', 'sim-paged'];
            const nextIdx = (order.indexOf(app.readingMode || 'scroll') + 1) % order.length;
            app.readingMode = order[nextIdx];
            saveGlobalSettings();
            applyAppearance();
            renderStoriesPanel();
        });
        $('#ssb-btn-open-float').on('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            openFloatingReader(current.id);
        });

        $('#ssb-btn-ingest-prompt').on('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            saveCapturedPromptToLibrary(current, 'prompt');
        });
        $('#ssb-btn-ingest-tpl').on('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            saveCapturedPromptToLibrary(current, 'template');
        });
        $('#ssb-btn-copy-prompt').on('click', async (e) => {
            e.preventDefault();
            e.stopPropagation();
            const ok = await copyText(current.promptText || '');
            notify(ok ? 'success' : 'error', ok ? '已复制该篇番外指令' : '复制失败');
        });

        $('#ssb-prev-story-btn').on('click', () => {
            if (!prevStory) return;
            stopAutoScroll();
            state.selectedStoryId = prevStory.id;
            renderStoriesPanel();
        });
        $('#ssb-next-story-btn').on('click', () => {
            if (!nextStory) return;
            stopAutoScroll();
            state.selectedStoryId = nextStory.id;
            renderStoriesPanel();
        });
    }

    // =========================================================================
    // 13. PIP 独立悬浮窗阅读器（边聊酒馆边读番外 / 可拖拽 / 可缩放 / 迷你浮球）
    // =========================================================================
    function clampFloatWindowBounds(winEl) {
        if (!winEl) return;
        const vw = window.innerWidth || document.documentElement.clientWidth || 390;
        const vh = window.innerHeight || document.documentElement.clientHeight || 800;
        if (vw <= 768 && winEl.dataset.userDragged !== '1') {
            Object.assign(winEl.style, {
                left: '4vw',
                right: 'auto',
                top: 'calc(56px + env(safe-area-inset-top, 0px))',
                bottom: 'auto',
                width: '92vw',
                height: '58vh',
            });
            return;
        }
        const rect = winEl.getBoundingClientRect();
        const maxW = Math.max(260, vw - 16);
        const maxH = Math.max(220, vh - 24);
        if (rect.width > maxW) winEl.style.width = `${maxW}px`;
        if (rect.height > maxH) winEl.style.height = `${maxH}px`;
        if (winEl.style.left || winEl.style.top) {
            const r2 = winEl.getBoundingClientRect();
            const safeLeft = Math.max(8, Math.min(r2.left, Math.max(8, vw - r2.width - 8)));
            const safeTop = Math.max(8, Math.min(r2.top, Math.max(8, vh - r2.height - 8)));
            winEl.style.left = `${safeLeft}px`;
            winEl.style.top = `${safeTop}px`;
            winEl.style.right = 'auto';
            winEl.style.bottom = 'auto';
        }
    }

    async function openFloatingReader(storyId) {
        if (library.blocked) return notify('warning', '登录账户已变化，请刷新酒馆页面');
        try {
            if (!state.stories.length) {
                await loadGlobalShelf();
            }
            const targetId = storyId || state.selectedStoryId || state.stories[0]?.id || null;
            if (!storyId) startSequence(getFilteredStories());
            if (!targetId) {
                notify('warning', '书架暂无可阅读的番外，请先收录一篇番外');
                return;
            }
            stopAutoScroll();
            state.floatReader.storyId = targetId;
            state.floatReader.open = true;
            state.floatReader.minimized = false;

            closeModal();
            $('#ssb-float-mini-pill').removeClass('open').css('display', 'none');
            const $fw = $('#ssb-float-reader');
            if (!$fw.length) return;
            const winEl = $fw[0];

            // 手机端网页 & ST-Ctrl 容器安全定位（不写内联 display，完全由 .open 控制显隐）
            winEl.style.display = '';
            if (window.innerWidth <= 768 && winEl.dataset.userDragged !== '1') {
                Object.assign(winEl.style, {
                    position: 'fixed',
                    left: '4vw',
                    right: 'auto',
                    top: 'calc(56px + env(safe-area-inset-top, 0px))',
                    bottom: 'auto',
                    width: '92vw',
                    height: '58vh',
                    zIndex: '2147483000',
                    visibility: 'visible',
                    pointerEvents: 'auto',
                });
            } else {
                Object.assign(winEl.style, {
                    position: 'fixed',
                    zIndex: '2147483000',
                    visibility: 'visible',
                    pointerEvents: 'auto',
                });
            }
            $fw.addClass('open');
            try {
                applyAppearance();
            } catch (e) {
                console.warn('[番外录] 悬浮窗主题同步降级:', e);
            }
            clampFloatWindowBounds(winEl);
            renderFloatingReader();
        } catch (err) {
            console.error('[番外录] 打开悬浮窗异常:', err);
            notify('error', `打开悬浮窗失败：${err?.message || '未知错误'}`);
        }
    }

    function minimizeFloatingReader() {
        stopAutoScroll();
        state.floatReader.minimized = true;
        $('#ssb-float-reader').removeClass('open').css('display', 'none');
        const cur = state.stories.find((s) => s.id === state.floatReader.storyId);
        $('#ssb-float-mini-text').html(`${iconSvg('book', 'ssb-icon-xs')}<span>${escapeHtml(cur ? cur.title.slice(0, 12) : '悬浮阅读')}</span>`);
        $('#ssb-float-mini-pill').css('display', '').addClass('open');
    }

    function detachFloatView() {
        $('#ssb-float-body').off('.ssbProgress');
        const page = state.floatPagedState;
        page.resizeObs?.disconnect();
        page.resizeObs = page.goDelta = page.jumpToRatio = null;
    }

    function closeFloatingReader() {
        detachFloatView();
        sync.floating++;
        flushAllProgress();
        stopAutoScroll();
        state.floatReader.open = false;
        state.floatReader.minimized = false;
        $('#ssb-float-reader').removeClass('open').css('display', 'none');
        $('#ssb-float-mini-pill').removeClass('open').css('display', 'none');
    }

    async function renderFloatingReader() {
        const generation = ++sync.floating;
        if (!state.floatReader.open || state.floatReader.minimized) return;
        const app = getSettings().appearance;
        let story = state.stories.find((s) => s.id === state.floatReader.storyId) || state.stories[0] || null;
        detachFloatView();
        const $body = $('#ssb-float-body').empty();

        if (!story) {
            $('#ssb-float-title').html(`${iconSvg('book')}<span>番外录 · 悬浮窗</span>`);
            $body.html('<div class="ssb-empty">书架暂无篇目</div>');
            return;
        }

        state.floatReader.storyId = story.id;
        $body.html('<div class="ssb-empty" role="status">正在读取正文…</div>');
        try {
            story = await readStory(story, true);
        } catch (error) {
            if (generation === sync.floating) showReadError($body, error, renderFloatingReader);
            return;
        }
        if (generation !== sync.floating || !state.floatReader.open || state.floatReader.minimized || state.floatReader.storyId !== story.id) return;
        $('#ssb-float-title').html(`${iconSvg('grip', 'ssb-icon-xs')}<span>${escapeHtml(story.title)}</span>`);
        const isSimPaged = app.readingMode === 'sim-paged';
        const isPaged = app.readingMode === 'paged' || isSimPaged;
        $('#ssb-float-mode-btn').html(
            isSimPaged
                ? `${iconSvg('book', 'ssb-icon-xs')}<span>仿真</span>`
                : isPaged
                ? `${iconSvg('book', 'ssb-icon-xs')}<span>翻页</span>`
                : `${iconSvg('scroll', 'ssb-icon-xs')}<span>滚动</span>`
        );
        const indentClass = app.paragraphIndent ? '' : 'no-indent';
        const htmlContent = renderStoryContent(story.content, true, story.character, false, readerOverride(story.id));
        const colophon =
            app.showModelColophon !== false && story.model
                ? `<div class="ssb-model-colophon"><span>✦ ${escapeHtml(story.model)}</span><span>${(story.content || '').length}字</span></div>`
                : '';

        const inner = `
            <div style="text-align:center;padding-bottom:10px;margin-bottom:12px;border-bottom:1px dashed var(--ssb-border-strong);">
                <div style="font-weight:700;font-size:15px;">${escapeHtml(story.title)}</div>
                <div style="font-size:11px;color:var(--ssb-text-muted);">${escapeHtml(story.character || '')} · ${(story.content || '').length}字</div>
            </div>
            <div class="ssb-book-content mes_text ${indentClass}">${htmlContent}</div>
            ${colophon}
        `;

        $body[0].scrollTop = 0;
        $body.toggleClass('is-paged-mode', isPaged);
        if (isPaged) {
            $body.html(`
                <div class="ssb-paged-viewport" style="position:relative;flex:1;min-height:0;">
                    <div class="ssb-page-tap-zone prev"><span class="ssb-page-tap-hint">‹</span></div>
                    <div class="ssb-page-tap-zone next"><span class="ssb-page-tap-hint">›</span></div>
                    <div class="ssb-paged-columns">${inner}</div>
                </div>
            `);
            $('#ssb-float-pager-btns').show();
            $('#ssb-float-btn-autoscroll').hide();
            hydrateShadowIslands($body[0]);
            setupPagedReaderEngine($body, story, true);
        } else {
            $body.html(inner);
            $('#ssb-float-pager-btns').hide();
            $('#ssb-float-btn-autoscroll').show();
            hydrateShadowIslands($body[0]);
            bindScrollModeProgressAndResume($body, story, false, true);
        }
    }

    function setupFloatingWindowInteractions($floatWin, $miniPill) {
        const winEl = $floatWin[0];
        const headEl = $floatWin.find('.ssb-float-header')[0];
        const resizerEl = $floatWin.find('.ssb-float-resizer')[0];

        // 1. 顶栏拖拽移动悬浮窗
        let dragging = false;
        let sx = 0;
        let sy = 0;
        let sl = 0;
        let st = 0;

        const startDrag = (cx, cy, target) => {
            if ($(target).closest('button, input, select').length) return;
            const rect = winEl.getBoundingClientRect();
            dragging = true;
            sx = cx;
            sy = cy;
            sl = rect.left;
            st = rect.top;
        };
        const moveDrag = (cx, cy) => {
            if (!dragging) return;
            winEl.dataset.userDragged = '1';
            const rect = winEl.getBoundingClientRect();
            const maxL = Math.max(8, window.innerWidth - rect.width - 8);
            const maxT = Math.max(8, window.innerHeight - rect.height - 8);
            const nl = Math.max(8, Math.min(maxL, sl + (cx - sx)));
            const nt = Math.max(8, Math.min(maxT, st + (cy - sy)));
            winEl.style.left = `${nl}px`;
            winEl.style.top = `${nt}px`;
            winEl.style.right = 'auto';
            winEl.style.bottom = 'auto';
        };
        const endDrag = () => {
            dragging = false;
        };

        headEl.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            startDrag(e.clientX, e.clientY, e.target);
            const mm = (ev) => moveDrag(ev.clientX, ev.clientY);
            const mu = () => {
                window.removeEventListener('mousemove', mm);
                window.removeEventListener('mouseup', mu);
                endDrag();
            };
            window.addEventListener('mousemove', mm);
            window.addEventListener('mouseup', mu);
        });
        headEl.addEventListener('touchstart', (e) => {
            if (e.touches.length === 1) startDrag(e.touches[0].clientX, e.touches[0].clientY, e.target);
        }, { passive: true });
        headEl.addEventListener('touchmove', (e) => {
            if (dragging && e.touches.length === 1) {
                moveDrag(e.touches[0].clientX, e.touches[0].clientY);
                e.preventDefault();
            }
        }, { passive: false });
        headEl.addEventListener('touchend', endDrag);

        // 2. 右下角自由缩放尺寸（桌面端 + 手机端丝滑跟手）
        let resizing = false;
        let rx = 0;
        let ry = 0;
        let rw = 0;
        let rh = 0;
        const startResize = (cx, cy) => {
            const rect = winEl.getBoundingClientRect();
            resizing = true;
            winEl.dataset.userDragged = '1';
            // 锁定当前位置为 px，避免缩放时发生跳动
            winEl.style.left = `${rect.left}px`;
            winEl.style.top = `${rect.top}px`;
            winEl.style.right = 'auto';
            winEl.style.bottom = 'auto';
            rx = cx;
            ry = cy;
            rw = rect.width;
            rh = rect.height;
        };
        const moveResize = (cx, cy) => {
            if (!resizing) return;
            const rect = winEl.getBoundingClientRect();
            const maxW = Math.max(220, window.innerWidth - rect.left - 6);
            const maxH = Math.max(180, window.innerHeight - rect.top - 8);
            const nw = Math.max(220, Math.min(maxW, rw + (cx - rx)));
            const nh = Math.max(180, Math.min(maxH, rh + (cy - ry)));
            winEl.style.width = `${Math.round(nw)}px`;
            winEl.style.height = `${Math.round(nh)}px`;
        };
        const endResize = () => {
            resizing = false;
        };

        resizerEl.addEventListener('mousedown', (e) => {
            e.preventDefault();
            e.stopPropagation();
            startResize(e.clientX, e.clientY);
            const mm = (ev) => moveResize(ev.clientX, ev.clientY);
            const mu = () => {
                window.removeEventListener('mousemove', mm);
                window.removeEventListener('mouseup', mu);
                endResize();
            };
            window.addEventListener('mousemove', mm);
            window.addEventListener('mouseup', mu);
        });
        resizerEl.addEventListener('touchstart', (e) => {
            if (e.touches.length === 1) {
                e.preventDefault();
                e.stopPropagation();
                startResize(e.touches[0].clientX, e.touches[0].clientY);
            }
        }, { passive: false });
        resizerEl.addEventListener('touchmove', (e) => {
            if (resizing && e.touches.length === 1) {
                e.preventDefault();
                e.stopPropagation();
                moveResize(e.touches[0].clientX, e.touches[0].clientY);
            }
        }, { passive: false });
        resizerEl.addEventListener('touchend', endResize);
        resizerEl.addEventListener('touchcancel', endResize);

        // 3. 迷你浮球可拖拽 + 点击恢复悬浮窗
        setupDraggableBadge($miniPill, () => {
            state.floatReader.minimized = false;
            $miniPill.removeClass('open').css('display', 'none');
            $floatWin.css('display', '').addClass('open');
            clampFloatWindowBounds(winEl);
            renderFloatingReader();
        });
    }

    // =========================================================================
    // 14. 分类与自定义分组管理浮层 & 文章多选打标浮层
    // =========================================================================
    function openCategoryManagerModal() {
        renderCategoryManagerModal();
        $('#ssb-catmgr-backdrop').addClass('open');
    }

    function renderCategoryManagerModal() {
        const cfg = getSettings();
        const $wrap = $('#ssb-catmgr-body').empty();

        cfg.tagCategories.forEach((cat) => {
            const chips = (cat.options || [])
                .map(
                    (opt) => `
                    <span class="ssb-slot-chip" data-cat="${escapeHtml(cat.id)}" data-opt="${escapeHtml(opt)}">
                        <span>${escapeHtml(opt)}</span>
                        <span class="ssb-slot-chip-del" title="移除此标签">×</span>
                    </span>`
                )
                .join('');

            const $card = $(`
                <div class="ssb-card">
                    <div class="ssb-card-head">
                        <div class="ssb-card-title">
                            <span>${escapeHtml(categoryTitle(cat))}</span>
                            ${cat.builtin ? '<span class="ssb-badge-soft">内置分组</span>' : '<span class="ssb-badge-inline">自定义分组</span>'}
                        </div>
                        <div class="ssb-card-actions">
                            <button type="button" class="ssb-btn ssb-btn-sm ssb-btn-soft" data-cact="add-opt">+ 新增类型</button>
                            ${!cat.builtin ? `<button type="button" class="ssb-btn ssb-btn-sm ssb-btn-danger" data-cact="del-cat">删除分组</button>` : ''}
                        </div>
                    </div>
                    <div class="ssb-filter-chips">${chips || '<span style="font-size:12px;opacity:0.65;">暂无类型选项</span>'}</div>
                </div>
            `);

            $card.on('click', '[data-cact="add-opt"]', () => {
                const raw = prompt(`在「${cat.name}」中添加自定义类型（可用逗号分隔一次添加多个）：`);
                if (!raw || !raw.trim()) return;
                raw.split(/[,，]+/)
                    .map((s) => s.trim())
                    .filter(Boolean)
                    .forEach((item) => {
                        if (!cat.options.includes(item)) cat.options.push(item);
                    });
                saveGlobalSettings();
                renderCategoryManagerModal();
                renderStoriesPanel();
            });

            $card.on('click', '[data-cact="del-cat"]', () => {
                if (!confirm(`确定删除自定义分组「${cat.name}」吗？`)) return;
                cfg.tagCategories = cfg.tagCategories.filter((c) => c.id !== cat.id);
                saveGlobalSettings();
                renderCategoryManagerModal();
                renderStoriesPanel();
            });

            $card.on('click', '.ssb-slot-chip-del', function () {
                const opt = $(this).closest('.ssb-slot-chip').attr('data-opt');
                cat.options = cat.options.filter((o) => o !== opt);
                saveGlobalSettings();
                renderCategoryManagerModal();
                renderStoriesPanel();
            });

            $wrap.append($card);
        });
    }

    function openStoryTaggingModal(storyIds) {
        if (!Array.isArray(storyIds) || !storyIds.length || !writable()) return;
        state.taggingTargetIds = storyIds;
        renderStoryTaggingModal();
        $('#ssb-tagging-backdrop').addClass('open');
    }

    function renderStoryTaggingModal() {
        const cfg = getSettings();
        const targets = state.stories.filter((s) => state.taggingTargetIds.includes(s.id));
        if (!targets.length) return;

        $('#ssb-tagging-title').text(
            targets.length === 1 ? `分类标签 · 《${targets[0].title.slice(0, 18)}》` : `批量设置分类标签（共 ${targets.length} 卷）`
        );

        const counts = new Map();
        for (const target of targets) {
            for (const tag of new Set(target.tags)) counts.set(tag, (counts.get(tag) || 0) + 1);
        }
        const $body = $('#ssb-tagging-body').empty();

        // 角色多关联支持 + 各维度分类标签多选
        for (const cat of cfg.tagCategories) {
            const chipsHtml = (cat.options || [])
                .map((opt) => {
                    const key = `${cat.id}::${opt}`;
                    const n = counts.get(key) || 0;
                    const on = n === targets.length ? 'selected' : '';
                    const partial = n > 0 && !on ? ' · ' + n + '/' + targets.length : '';
                    return `<button type="button" class="ssb-filter-chip ${on}" aria-pressed="${partial ? 'mixed' : !!on}" data-tkey="${escapeHtml(key)}">${escapeHtml(opt)}${partial}</button>`;
                })
                .join('');

            const $sec = $(`
                <div class="ssb-filter-group">
                    <div class="ssb-filter-group-head">
                        <span>${escapeHtml(categoryTitle(cat))}（点击多选）</span>
                        <button type="button" class="ssb-btn ssb-btn-sm" data-tadd="${escapeHtml(cat.id)}">+ 自定义类型</button>
                    </div>
                    <div class="ssb-filter-chips">${chipsHtml}</div>
                </div>
            `);
            $body.append($sec);
        }

        $body.off('click', '.ssb-filter-chip').on('click', '.ssb-filter-chip', async function () {
            const key = $(this).attr('data-tkey');
            if (!key) return;
            const willAdd = !$(this).hasClass('selected');
            $body.find('button').prop('disabled', true);
            let done = 0;
            for (const st of targets) {
                if (st.tags.includes(key) === willAdd) { done++; continue; }
                const tags = willAdd ? [...new Set([...st.tags, key])] : st.tags.filter(k => k !== key);
                if (!await saveField(st, 'tags', tags)) break;
                done++;
            }
            if (done < targets.length) notify('warning', '标签已更新 ' + done + '/' + targets.length + ' 篇，剩余未完成');
            renderStoryTaggingModal();
            if (state.editingStory) { $('#ssb-edit-open-tags').text((targets[0]?.tags?.length || 0) + ' 个标签'); } else renderStoriesPanel();
        });

        $body.off('click', '[data-tadd]').on('click', '[data-tadd]', async function () {
            const catId = $(this).attr('data-tadd');
            const cat = cfg.tagCategories.find((c) => c.id === catId);
            if (!cat) return;
            const val = prompt(`在「${cat.name}」下新增并勾选自定义类型：`);
            if (val && val.trim()) {
                const clean = val.trim();
                if (!cat.options.includes(clean)) cat.options.push(clean);
                const key = `${cat.id}::${clean}`;
                for (const st of targets) {
                    if (!st.tags.includes(key) && !await saveField(st, 'tags', [...st.tags, key])) break;
                }
                saveGlobalSettings();
                renderStoryTaggingModal();
                if (state.editingStory) { $('#ssb-edit-open-tags').text((targets[0]?.tags?.length || 0) + ' 个标签'); } else renderStoriesPanel();
            }
        });
    }

    // =========================================================================
    // 15. 导出浮层、三段式指令组合台、指令导出/导入、正则分组与一键清空
    // =========================================================================
    function syncExportSelectionCounters() {
        const ctx = state.exportCtx;
        if (!ctx || ctx.scope === 'single') return;
        const total = Array.isArray(ctx.pool) ? ctx.pool.length : 0;
        const chosen = ctx.selectedIds instanceof Set ? ctx.selectedIds.size : total;
        $('#ssb-export-sheet-title').text('导出阅读文件');
        $('#ssb-export-backdrop .ssb-export-actions button').prop('disabled', !chosen);
        $('#ssb-exp-selected-summary').text(`已选 ${chosen} / ${total} 篇`);
        $('#ssb-exp-btn-download').html(`${iconSvg('download')}<span>下载文件（${chosen} 篇）</span>`);
    }

    function openExportSheet(scope, story = null, batchStories = null) {
        if (scope === 'collection' && !getFilteredStories().length) {
            notify('warning', '当前筛选条件下没有可导出的番外');
            return;
        }
        if (scope === 'single' && !story) {
            notify('warning', '请先选择一篇番外');
            return;
        }
        const pool =
            scope === 'single'
                ? [story]
                : scope === 'batch' && Array.isArray(batchStories)
                ? [...batchStories]
                : readingOrder(getFilteredStories());
        const selectedIds = new Set(pool.map((s) => s.id));
        state.exportCtx = { scope, story, pool, selectedIds };
        $('#ssb-export-backdrop .ssb-export-actions button').prop('disabled', false);
        $('#ssb-exp-status').text('');
        $('#ssb-exp-story-list').empty();
        const app = getSettings().appearance;

        const $pickerSec = $('#ssb-exp-story-picker-sec');
        if (scope === 'single') {
            $pickerSec.hide();
            $('#ssb-export-sheet-title').text(`导出文档 · ${story.title}`);
            $('#ssb-exp-btn-download').html(`${iconSvg('download')}<span>下载文档到本地</span>`);
        } else {
            $pickerSec.show().find('details').prop('open', pool.length <= 6);
            const $list = $('#ssb-exp-story-list').empty();
            pool.forEach((item) => {
                $list.append(`
                    <label class="ssb-exp-story-item">
                        <input type="checkbox" class="ssb-exp-story-chk" value="${escapeHtml(item.id)}" checked />
                        <div class="ssb-exp-story-info">
                            <div class="ssb-exp-story-title">${escapeHtml(item.title)}</div>
                            <div class="ssb-exp-story-meta">${escapeHtml(item.character || '未知角色')} · ${item.wordCount} 字</div>
                        </div>
                    </label>
                `);
            });
            $list.off('change', '.ssb-exp-story-chk').on('change', '.ssb-exp-story-chk', function () {
                const sid = this.value;
                if (this.checked) state.exportCtx.selectedIds.add(sid);
                else state.exportCtx.selectedIds.delete(sid);
                syncExportSelectionCounters();
            });
            syncExportSelectionCounters();
        }

        $('#ssb-export-backdrop input,#ssb-export-backdrop button').prop('disabled', false);
        $('.ssb-format-opt').removeClass('active');
        $(`.ssb-format-opt[data-fmt="${app.exportFormat || 'html'}"]`).addClass('active');
        $('#ssb-exp-opt-prompt').prop('checked', Boolean(app.exportIncludePrompt));
        $('#ssb-exp-opt-clean').prop('checked', Boolean(app.exportCleanFolded));
        $('#ssb-exp-opt-keep-render').prop('checked', Boolean(app.exportKeepRegexRender));
        $('#ssb-exp-opt-palette').prop('checked', Boolean(app.exportKeepPalette));
        updateExportChoices();

        $('#ssb-exp-btn-share').toggle(typeof navigator.share === 'function');
        $('#ssb-export-backdrop').addClass('open');
    }

    function closeExportSheet() {
        state.exportCtx = null;
        $('#ssb-export-backdrop').removeClass('open');
        $('#ssb-exp-story-list').empty();
    }

    function updateExportChoices() {
        const html = (getSettings().appearance.exportFormat || 'html') === 'html';
        $('#ssb-exp-opt-keep-render,#ssb-exp-opt-palette').closest('label').toggle(html);
        $('#ssb-export-backdrop .ssb-format-opt').each(function () {
            this.setAttribute('aria-pressed', String(this.classList.contains('active')));
        });
        $('#ssb-exp-info').text(html
            ? '按收录时间从早到晚。用浏览器打开即可离线阅读。保留卡片文字和内嵌位图，滤除脚本与外部资源。'
            : '按收录时间从早到晚。需要可跳转目录请选择离线阅读 HTML。');
    }

    async function deliverReadingFile(action) {
        const ctx = state.exportCtx;
        if (!ctx?.selectedIds.size || ctx.busy) return;
        ctx.busy = true;
        const controls = $('#ssb-export-backdrop').find('input,button').not('#ssb-export-close');
        controls.prop('disabled', true);
        $('#ssb-exp-status').text('正在读取 ' + ctx.selectedIds.size + ' 篇…');
        try {
            const format = getSettings().appearance.exportFormat || 'html';
            const fmt = action === 'copy' && (format === 'doc' || format === 'html') ? 'txt' : format;
            const payload = await buildExportPayload(fmt);
            if (state.exportCtx !== ctx) return;
            if (!payload) return $('#ssb-exp-status').text('未能生成文件，请检查连接并重试');
            const { filename, content, mime, title } = payload;
            if (action === 'share') {
                const res = await shareFileNative(filename, content, mime, title);
                if (!res.ok) {
                    if (res.reason !== 'cancelled') $('#ssb-exp-status').text('当前环境无法分享，请使用下载或复制全文');
                    return;
                }
            } else if (action === 'copy') {
                if (!await copyText(content)) throw new Error('复制失败');
                tell('已复制全文');
            } else {
                if (action === 'dataurl') downloadViaDataUrl(filename, content, mime);
                else {
                    try { downloadViaBlob(filename, content, mime); }
                    catch { downloadViaDataUrl(filename, content, mime); }
                }
                tell('已发起下载 · ' + filename);
            }
            if (state.exportCtx === ctx) closeExportSheet();
        } catch (error) {
            $('#ssb-exp-status').text('导出失败 · ' + error.message);
        } finally {
            ctx.busy = false;
            if (!state.exportCtx || state.exportCtx === ctx) controls.prop('disabled', false);
        }
    }

    function openTemplateModal(tpl = null) {
        setTagInput('#ssb-tpl-tags', tpl?.tags);
        suggestTags(document.getElementById('ssb-tpl-tags'), getSettings());
        if (tpl) {
            state.editingTemplateId = tpl.id;
            $('#ssb-tpl-modal-title').text('编辑番外通用模板');
            $('#ssb-tpl-title-input').val(tpl.title);
            $('#ssb-tpl-content-input').val(tpl.content);
        } else {
            state.editingTemplateId = null;
            $('#ssb-tpl-modal-title').text('新建番外通用模板');
            $('#ssb-tpl-title-input').val('');
            $('#ssb-tpl-content-input').val('');
        }
        $('#ssb-tpl-backdrop').addClass('open');
    }

    function renderLimit(rows, prefix, limit, anchor) {
        if (rows.length <= limit || !anchor?.key) return limit;
        for (const target of [anchor.key, anchor.after, anchor.before]) {
            if (!target) continue;
            const i = rows.findIndex(item => prefix + item.id === target);
            if (i >= 0) return Math.max(limit, i + 20);
        }
        return limit;
    }

    let templateLimit = 48;
    function renderTemplateDeck(anchor) {
        const cfg = getSettings();
        const opts = cfg.templateOptions;

        $('.ssb-tpl-mode-btn').removeClass('active');
        $(`.ssb-tpl-mode-btn[data-mode="${opts.mode}"]`).addClass('active');
        $('#ssb-tpl-opt-autocap').prop('checked', Boolean(opts.autoCapture)).closest('.ssb-inline-check').toggleClass('is-checked', Boolean(opts.autoCapture));
        $('#ssb-tpl-opt-vars').prop('checked', Boolean(opts.replaceVars)).closest('.ssb-inline-check').toggleClass('is-checked', Boolean(opts.replaceVars));

        $('#ssb-tpl-opt-confirm').prop('checked', opts.confirmReplace !== false);
        const $container = $('#ssb-template-grid-wrap').empty();
        const matching = filterPrompts(cfg.templates, promptFilter);
        $('#ssb-toggle-tpl-deck').text('模板 ' + matching.length);
        if (!cfg.templates.length) {
            const $empty = $(`
                <div class="ssb-export-tip" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
                    <span>还没有通用模板。放置常用番外框架后，点一下即可自动输入到酒馆聊天框。</span>
                    <div style="display:flex;gap:6px;">
                        <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-tpl-load-samples">载入示例模板</button>
                    </div>
                </div>
            `);
            $empty.on('click', '#ssb-tpl-load-samples', () => {
                cfg.templates = SAMPLE_TEMPLATES.map((t) => ({
                    ...t,
                    id: `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                }));
                saveGlobalSettings();
                renderPromptsPanel();
                notify('success', '已载入 3 条示例通用模板');
            });
            $container.append($empty);
            return;
        }

        const $grid = $('<div class="ssb-template-grid"></div>');
        if (!matching.length) $grid.append('<div class="ssb-empty">没有匹配的模板</div>');
        templateLimit = renderLimit(matching, 't:', templateLimit, anchor);
        matching.slice(0, templateLimit).forEach((tpl) => {
            const $card = $(`
                <div class="ssb-tpl-chip-card" title="点击立即自动输入到酒馆聊天框">
                    <div class="ssb-tpl-head">
                        <button type="button" class="ssb-tpl-name" data-op="fill" title="填入酒馆输入框">${formatVarsPillHtml(tpl.title)}</button>
                        <span class="ssb-tpl-ops">
                            <button type="button" class="ssb-tpl-op-btn" data-op="tocomp" title="送入下方三段式指令拼装台">拼</button>
                            <button type="button" class="ssb-tpl-op-btn" data-op="edit" title="编辑模板">编</button>
                            <button type="button" class="ssb-tpl-op-btn" data-op="del" title="删除模板">删</button>
                        </span>
                    </div>
                    ${promptTagsHtml(tpl)}
                    <div class="ssb-tpl-preview">${formatVarsPillHtml(tpl.content.slice(0, 250))}</div>
                </div>
            `);

            $card.on('click', (e) => {
                if ($(e.target).closest('button').length) return;
                applyTemplateToChatInput(tpl);
            });
            $card.on('click', '[data-op="fill"]', () => applyTemplateToChatInput(tpl));
            $card.on('click', '[data-op="tocomp"]', (e) => {
                e.stopPropagation();
                sendToComposer(tpl);
            });
            $card.on('click', '[data-op="edit"]', (e) => {
                e.stopPropagation();
                openTemplateModal(tpl);
            });
            $card.on('click', '[data-op="del"]', (e) => {
                e.stopPropagation();
                if (!confirm(`确定删除通用模板「${tpl.title}」吗？`)) return;
                cfg.templates = cfg.templates.filter((item) => item.id !== tpl.id);
                promptLinks = promptLinks.filter(link => link.id !== tpl.id);
                saveGlobalSettings();
                renderPromptsPanel();
            });
            $grid.append($card.attr('data-ssb-entry', 't:' + tpl.id));
        });
        if (templateLimit < matching.length) {
            $('<button type="button" class="ssb-btn" id="ssb-templates-more">').appendTo($grid)
                .text('继续显示 · 剩余 ' + (matching.length - templateLimit) + ' 个模板')
                .on('click', () => { templateLimit += 48; renderPromptsPanel(); });
        }
        $container.append($grid);
    }

    function syncComposerCoreVarPreview() {
        const $pv = $('#ssb-comp-core-var-preview');
        if (!$pv.length) return;
        const val = $('#ssb-comp-core-text').val() || '';
        if (/\{\{\s*(char|user|cursor)\s*\}\}/i.test(val)) {
            $pv.html(`<span style="opacity:0.75;margin-right:4px;">变量预览：</span>${formatVarsPillHtml(val)}`).show();
        } else {
            $pv.hide().empty();
        }
    }

    /** 渲染三段式指令组合器：前段约束 + 核心番外内容 + 后段约束 */
    function renderComposerSection() {
        const cfg = getSettings();
        const comp = cfg.composer;

        $('#ssb-comp-chk-prefix').prop('checked', Boolean(comp.enablePrefix));
        $('#ssb-comp-chk-suffix').prop('checked', Boolean(comp.enableSuffix));
        $('#ssb-comp-prefix-text').val(comp.draftPrefix || '');
        $('#ssb-comp-core-text').val(comp.draftCore || '');
        $('#ssb-comp-suffix-text').val(comp.draftSuffix || '');
        syncComposerCoreVarPreview();

        // 前段约束：收口为点击式积木按钮（点击打开抽屉选择/编辑/新增/删除）
        const activePrefix = comp.prefixBlocks.find((b) => comp.draftPrefix.trim() === b.content.trim());
        const $pChips = $('#ssb-comp-prefix-chips').empty();
        const $pBtn = $(`
            <button type="button" class="ssb-btn ssb-btn-sm ssb-compact-picker-btn" id="ssb-open-prefix-sheet">
                ${iconSvg('tag', 'ssb-icon-xs')}
                <span class="ssb-compact-picker-text">${activePrefix ? `积木：${escapeHtml(activePrefix.title)}` : `选择或编辑前段积木（${comp.prefixBlocks.length}）`}</span>
            </button>
        `);
        $pBtn.on('click', () => openComposerBlocksSheet('prefix'));
        $pChips.append($pBtn);

        // 中段快速从模板/专项指令引入下拉框
        const $corePick = $('#ssb-comp-core-picker').empty();
        $corePick.append('<option value="">从已有模板/指令载入正文…</option>');
        cfg.templates.forEach((t) => $corePick.append(`<option value="tpl::${escapeHtml(t.id)}">[模板] ${escapeHtml(t.title)}</option>`));
        cfg.prompts.forEach((p) => $corePick.append(`<option value="pr::${escapeHtml(p.id)}">[专项] ${escapeHtml(p.title)}</option>`));

        // 后段约束：收口为点击式积木按钮
        const activeSuffix = comp.suffixBlocks.find((b) => comp.draftSuffix.trim() === b.content.trim());
        const $sChips = $('#ssb-comp-suffix-chips').empty();
        const $sBtn = $(`
            <button type="button" class="ssb-btn ssb-btn-sm ssb-compact-picker-btn" id="ssb-open-suffix-sheet">
                ${iconSvg('tag', 'ssb-icon-xs')}
                <span class="ssb-compact-picker-text">${activeSuffix ? `积木：${escapeHtml(activeSuffix.title)}` : `选择或编辑后段积木（${comp.suffixBlocks.length}）`}</span>
            </button>
        `);
        $sBtn.on('click', () => openComposerBlocksSheet('suffix'));
        $sChips.append($sBtn);

        refreshCustomPickers();
    }

    function openComposerBlocksSheet(slotType = 'prefix') {
        const cfg = getSettings();
        const comp = cfg.composer;
        const isPrefix = slotType === 'prefix';
        const blocksKey = isPrefix ? 'prefixBlocks' : 'suffixBlocks';
        const draftKey = isPrefix ? 'draftPrefix' : 'draftSuffix';
        const enableKey = isPrefix ? 'enablePrefix' : 'enableSuffix';

        $('#ssb-comp-blocks-title').text(isPrefix ? '前段约束积木管理' : '后段约束积木管理');
        const renderList = () => {
            const $body = $('#ssb-comp-blocks-body').empty();
            const list = comp[blocksKey] || [];
            if (!list.length) {
                $body.append('<div class="ssb-empty" style="padding:18px 8px;">暂无约束积木，可点击上方「+ 新增积木」创建</div>');
                return;
            }
            list.forEach((b) => {
                const isCur = (comp[draftKey] || '').trim() === (b.content || '').trim();
                const $item = $(`
                    <div class="ssb-comp-block-card ${isCur ? 'active' : ''}">
                        <div class="ssb-comp-block-head">
                            <span class="ssb-comp-block-name">${formatVarsPillHtml(b.title)}</span>
                            <div style="display:inline-flex;gap:4px;flex-shrink:0;">
                                <button type="button" class="ssb-btn ssb-btn-sm ${isCur ? 'ssb-btn-primary' : 'ssb-btn-soft'}" data-bact="use">${isCur ? '使用中' : '选用'}</button>
                                <button type="button" class="ssb-btn ssb-btn-sm" data-bact="edit" title="编辑名称与内容">${iconSvg('edit', 'ssb-icon-xs')}</button>
                                <button type="button" class="ssb-btn ssb-btn-sm ssb-btn-danger" data-bact="del" title="删除积木">${iconSvg('trash', 'ssb-icon-xs')}</button>
                            </div>
                        </div>
                        <div class="ssb-comp-block-preview">${escapeHtml((b.content || '').slice(0, 90))}${(b.content || '').length > 90 ? '…' : ''}</div>
                        <div class="ssb-comp-block-editor" style="display:none;">
                            <input class="ssb-input ssb-blk-edit-title" value="${escapeHtml(b.title)}" placeholder="积木名称" />
                            <textarea class="ssb-textarea ssb-blk-edit-content" rows="3" placeholder="积木内容">${escapeHtml(b.content || '')}</textarea>
                            <div class="ssb-tool-row">
                                <button type="button" class="ssb-btn ssb-btn-sm ssb-btn-primary ssb-blk-save-btn">保存</button>
                                <button type="button" class="ssb-btn ssb-btn-sm ssb-blk-cancel-btn">取消</button>
                            </div>
                        </div>
                    </div>
                `);
                $item.on('click', '[data-bact="use"]', () => {
                    comp[draftKey] = b.content;
                    comp[enableKey] = true;
                    saveGlobalSettings();
                    renderComposerSection();
                    $('#ssb-comp-blocks-backdrop').removeClass('open');
                });
                $item.on('click', '[data-bact="edit"]', () => {
                    $item.find('.ssb-comp-block-editor').slideToggle(140);
                });
                $item.on('click', '.ssb-blk-cancel-btn', () => {
                    $item.find('.ssb-comp-block-editor').slideUp(120);
                });
                $item.on('click', '.ssb-blk-save-btn', () => {
                    const nt = $item.find('.ssb-blk-edit-title').val().trim();
                    const nc = $item.find('.ssb-blk-edit-content').val();
                    if (!nt || !nc.trim()) return notify('warning', '积木名称与内容不能为空');
                    b.title = nt;
                    b.content = nc;
                    if (isCur) comp[draftKey] = nc;
                    saveGlobalSettings();
                    renderComposerSection();
                    renderList();
                    notify('success', '约束积木已更新');
                });
                $item.on('click', '[data-bact="del"]', () => {
                    comp[blocksKey] = comp[blocksKey].filter((x) => x.id !== b.id);
                    saveGlobalSettings();
                    renderComposerSection();
                    renderList();
                });
                $body.append($item);
            });
        };

        $('#ssb-comp-blocks-add').off('click').on('click', () => {
            const title = prompt(`新增${isPrefix ? '前段' : '后段'}约束积木 — 名称：`, isPrefix ? '新前段约束' : '新后段约束');
            if (!title || !title.trim()) return;
            const content = prompt('请输入该约束积木的正文内容：', comp[draftKey] || '');
            if (content === null || !content.trim()) return;
            comp[blocksKey].push({
                id: `${isPrefix ? 'pfx' : 'sfx'}_${Date.now().toString(36)}`,
                title: title.trim(),
                content: content.trim(),
            });
            saveGlobalSettings();
            renderComposerSection();
            renderList();
            notify('success', '已新增约束积木');
        });

        renderList();
        $('#ssb-comp-blocks-backdrop').addClass('open');
    }

    let promptFilter = normalizeFilter();
    let promptResults = [], promptLimit = 80;
    const promptView = createPromptView({
        account: () => library.blocked ? '' : library.account,
        load: () => readPref('promptView', null),
        save: view => writePref('promptView', view),
        filters: () => ({ ...promptFilter }),
        setFilters: f => { promptFilter = normalizeFilter(f); },
    });

    function ensurePromptIds(rows, prefix) {
        const used = new Set();
        for (const row of rows) {
            let id = String(row.id ?? '');
            if (!id || used.has(id)) {
                const base = prefix + fingerprint([row.title, row.content]);
                let n = 0;
                id = base;
                while (used.has(id)) id = base + '_' + (++n);
            }
            if (row.id !== id) row.id = id;
            used.add(id);
        }
    }

    function applyPromptFilter(next) {
        promptFilter = normalizeFilter(next);
        pChecked.clear();
        renderPromptsPanel(true);
    }

    function reconcilePromptTags() {
        const { prompts, templates } = getSettings();
        const pool = new Set(tagStats(prompts, templates).map(t => t.name));
        promptFilter.tags = promptFilter.tags.filter(name => pool.has(name));
        renderPromptsPanel();
    }

    function quickTags(item) {
        editPromptTags({ item, config: getSettings(), dialog: vbox, close: vclose, save() {
            saveGlobalSettings();
            reconcilePromptTags();
            tell('标签已更新');
        } });
    }

    function promptTagsHtml(item) {
        const names = tagsOf(item.tags);
        if (!names.length) return '';
        const pills = names.slice(0, 2).map(name => '<button class="ssb-btn ssb-btn-sm" type="button" data-ptag="' +
            escapeHtml(name) + '">' + escapeHtml(name) + '</button>').join('');
        const extra = names.length > 2 ? '<button type="button" class="ssb-btn ssb-btn-sm" data-all-tags="' +
            escapeHtml(names.join('、')) + '">+' + (names.length - 2) + '</button>' : '';
        return '<div class="ssb-tag-suggestions">' + pills + extra + '</div>';
    }

    function sendToComposer(item) {
        if (!item) return;
        const comp = getSettings().composer;
        if (comp.draftCore.trim() && comp.draftCore !== item.content && !confirm('将「' + item.title + '」替换组合台中段现有内容？')) {
            $('#ssb-comp-core-picker').val('');
            refreshCustomPickers();
            return;
        }
        comp.draftCore = item.content;
        saveGlobalSettings();
        renderComposerSection();
        $('#ssb-panel-prompts').removeClass('v-foldcomp');
        $('#v-compdrop').text('收起');
        $('#ssb-comp-core-text')[0]?.scrollIntoView({ block: 'nearest' });
        tell('已载入组合台中段');
    }

    function renderPromptsPanel(reset = false) {
        const anchor = promptView.beforeRender(reset === true);
        const cfg = getSettings();
        ensurePromptIds(cfg.prompts, 'legacy_p_');
        ensurePromptIds(cfg.templates, 'legacy_t_');
        promptResults = filterPrompts(cfg.prompts, promptFilter);
        const index = new Map(cfg.prompts.map((p, i) => [p, i]));
        const link = pendingPromptLink();
        const $cards = $('#ssb-prompt-cards').empty();
        if (reset === true) { promptLimit = 80; templateLimit = 48; }
        promptLimit = renderLimit(promptResults, 'p:', promptLimit, anchor);
        if ($('#ssb-prompt-query').val() !== promptFilter.query) $('#ssb-prompt-query').val(promptFilter.query);
        const active = promptFilter.untagged ? '无标签' : promptFilter.tags.length ? '标签 ' + promptFilter.tags.length : '标签';
        $('#ssb-prompt-filter').text(active).toggleClass('ssb-btn-soft', !!(promptFilter.tags.length || promptFilter.untagged));
        if (!$('#v-compdrop').length) {
            $('#ssb-comp-drag-handle').prepend('<button class="ssb-btn ssb-btn-sm" id="v-compdrop" data-v="foldcomp">展开</button>');
            $('.ssb-comp-actions').prepend(vb('preview','预览','book'), vb('copycombo','复制','copy'));
            $('#ssb-panel-prompts').addClass('v-foldcomp');
        }
        renderTemplateDeck(anchor?.deck);
        if (!reset) renderComposerSection();
        const bar = $('#v-pbar').empty();
        const heading = $('<div class="v-row">').appendTo(bar);
        $('<strong>').text('指令库').appendTo(heading);
        $('<span class="ssb-pcount">').text(promptResults.length + ' / ' + cfg.prompts.length).appendTo(heading);
        heading.append(vb('batch',pBatch ? '完成' : '批量'), vb('new','新建','plus','ssb-btn-primary'));
        if (link) {
            const line = $('<div id="ssb-pending-link" class="v-row"><span></span><button type="button" class="ssb-btn ssb-btn-sm">取消关联</button></div>').appendTo(bar);
            line.find('span').text('待抓取 · ' + link.title);
            line.find('button').on('click', () => { clearPromptLinks(); tell('已取消关联，聊天输入框内容已保留'); });
        }
        if (promptFilter.tags.length || promptFilter.untagged) {
            const badges = $('<div class="ssb-tag-suggestions">').appendTo(bar);
            for (const tag of promptFilter.untagged ? ['无标签'] : promptFilter.tags) {
                $('<button type="button" class="ssb-btn ssb-btn-sm">').text(tag + ' ×').appendTo(badges).on('click', () =>
                    applyPromptFilter({ ...promptFilter, untagged: false, tags: promptFilter.tags.filter(t => t !== tag) }));
            }
            if (promptFilter.tags.length > 1) $('<span>').text(promptFilter.match === 'all' ? '同时包含' : '任一标签').appendTo(badges);
        }
        if (pBatch) {
            $('<div class="v-row">').append(vb('checkall','全选结果'), vb('mass','替换正文'), vb('masstag','标签操作'),
                $('<span id="v-count">').text('已选 ' + pChecked.size)).appendTo(bar);
        }
        if (!promptResults.length) {
            $cards.append($('<div class="ssb-empty">').text(cfg.prompts.length ? '没有匹配指令' : '暂无指令，可点击「新建」或从阅读器入库。'));
            if (promptFilter.query || promptFilter.tags.length || promptFilter.untagged) {
                $('<button type="button" class="ssb-btn">清除筛选</button>').appendTo($cards).on('click', () => applyPromptFilter());
            }
        }
        const fragment = document.createDocumentFragment();
        for (const p of promptResults.slice(0, promptLimit)) {
            const isActive = link?.id != null && link.id === p.id;
            const card = $('<div class="ssb-card ssb-prompt-lib-card">').attr({
                'data-idx': index.get(p), 'data-ssb-entry': 'p:' + p.id,
            }).toggleClass('active-card', isActive);
            const head = $('<div class="ssb-card-head">').appendTo(card);
            if (pBatch) {
                $('<input type="checkbox" aria-label="选择此条">').prop('checked', pChecked.has(p.id)).on('change', function () {
                    if (this.checked) pChecked.add(p.id); else pChecked.delete(p.id);
                    $('#v-count').text('已选 ' + pChecked.size);
                }).appendTo(head);
            }
            $('<button type="button" class="ssb-card-title ssb-ptitle" data-v="edit">').html(formatVarsPillHtml(p.title)).appendTo(head);
            head.append(promptTagsHtml(p));
            if (!pBatch) {
                $('<button type="button" class="ssb-btn quick-tags">').text(tagsOf(p.tags).length ? '改标签' : '＋ 标签')
                    .attr('aria-label', '编辑标签 · ' + p.title).on('click', () => quickTags(p)).appendTo(head);
            }
            const expanded = anchor?.expanded?.includes('p:' + p.id);
            const text = !expanded && p.content.length > 380 ? p.content.slice(0, 380) + '…' : p.content;
            $('<div role="button" tabindex="0" class="ssb-card-code" data-v="details" title="展开或收起全文">')
                .html(formatVarsPillHtml(text)).attr('aria-expanded', String(!!expanded)).appendTo(card);
            const actions = $('<div class="ssb-prompt-card-toolbar">').appendTo(card);
            actions.append('<button type="button" class="ssb-btn ssb-btn-sm ssb-btn-primary" data-act="fill">填入</button>',
                vb('edit','编辑'), '<button type="button" class="ssb-btn ssb-btn-sm" data-act="tocomp">组合</button>',
                '<button type="button" class="ssb-btn ssb-btn-sm" data-act="copy">复制</button>', vb('pmore','更多'));
            fragment.append(card[0]);
        }
        $cards.append(fragment);
        if (promptResults.length > promptLimit) {
            $('<button type="button" id="ssb-prompts-more" class="ssb-btn">').text('继续显示 · 剩余 ' +
                (promptResults.length - promptLimit) + ' 条').appendTo($cards).on('click', () => {
                promptLimit += 80;
                renderPromptsPanel();
            });
        }
        promptView.afterRender();
    }

    function bindPromptControls() {
        $('#ssb-prompt-query').on('input compositionend', function (event) {
            if (event.originalEvent?.isComposing || this.value === promptFilter.query) return;
            applyPromptFilter({ ...promptFilter, query: this.value });
        });
        $('#ssb-prompt-filter').on('click', () => editPromptFilters({
            config: getSettings(), filter: promptFilter, dialog: vbox, close: vclose, notify: tell,
            save: saveGlobalSettings, apply: applyPromptFilter,
            bindMode: mode => syncCustomPicker($(mode).attr('data-picker-title', '标签匹配')),
        }));
        $('#ssb-panel-prompts').on('click', '[data-ptag],[data-all-tags]', function (e) {
            e.stopPropagation();
            if (this.dataset.allTags) {
                vbox('全部标签', '<div class="v-text">' + escapeHtml(this.dataset.allTags) + '</div>');
            } else applyPromptFilter({ ...promptFilter, tags: [this.dataset.ptag], untagged: false });
        });
        $('#ssb-prompt-cards').on('keydown', '[data-v=details]', function (e) {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.click(); }
        }).on('click', '[data-act]', async function () {
            const p = getSettings().prompts[this.closest('[data-idx]').dataset.idx];
            if (!p) return;
            if (this.dataset.act === 'fill') applyTemplateToChatInput(p);
            else if (this.dataset.act === 'tocomp') sendToComposer(p);
            else if (this.dataset.act === 'copy') tell(await copyText(p.content) ? '已复制指令' : '复制失败');
        });
        $('#ssb-prompt-options-btn').on('click', function () {
            const pane = document.getElementById('ssb-prompt-options');
            pane.hidden = !pane.hidden;
            this.setAttribute('aria-expanded', String(!pane.hidden));
        });
        $('#ssb-tpl-opt-confirm').on('change', function () {
            getSettings().templateOptions.confirmReplace = this.checked;
            saveGlobalSettings();
        });
    }

    function openRegexCleanSheet(onApply) {
        const cfg = getSettings();
        const rawTextForPreview = $('#ssb-edit-content').val() || '';
        const workingRules = (cfg.regexRules || []).map((r) => ({
            id: r.id,
            groupId: r.groupId || '__default__',
            name: r.name || '未命名规则',
            pattern: r.pattern || '',
            flags: r.flags || 'gi',
            mode: r.mode || 'fold',
            replaceString: r.replaceString || '',
            trimStrings: Array.isArray(r.trimStrings) ? [...r.trimStrings] : [],
            checked: r.enabled !== false && (r.mode === 'fold' || r.mode === 'hide'),
            isTemp: false,
            edited: false,
        }));

        const countRuleHits = (rule) => {
            if (!rule.pattern) return 0;
            try {
                const flags = rule.flags.includes('g') ? rule.flags : `${rule.flags}g`;
                const rx = buildSafeRegex(rule.pattern, flags);
                const m = rawTextForPreview.match(rx);
                return m ? m.length : 0;
            } catch {
                return -1;
            }
        };

        const renderCleanBody = () => {
            const $body = $('#ssb-rx-clean-body').empty();
            if (!workingRules.length) {
                $body.append('<div class="ssb-empty" style="padding:18px 8px;">暂无正则规则，可点击「+ 临时规则」直接添加</div>');
                return;
            }
            const groupMap = new Map((cfg.regexGroups || []).map((g) => [g.id, g]));
            const grouped = new Map();
            for (const r of workingRules) {
                const gid = r.isTemp ? '__temp__' : r.groupId || '__default__';
                if (!grouped.has(gid)) grouped.set(gid, []);
                grouped.get(gid).push(r);
            }

            for (const [gid, list] of grouped.entries()) {
                const grpName = gid === '__temp__' ? '临时自定义规则' : groupMap.get(gid)?.name || '默认分组';
                const $sec = $(`<div class="ssb-rx-clean-group"><div class="ssb-rx-clean-group-title">${escapeHtml(grpName)}（${list.length}）</div></div>`);
                for (const r of list) {
                    const hits = countRuleHits(r);
                    const hitBadge = hits < 0 ? '语法有误' : hits > 0 ? `命中 ${hits} 处` : '未命中';
                    const $row = $(`
                        <div class="ssb-rx-clean-card">
                            <div class="ssb-rx-clean-item">
                                <input type="checkbox" class="ssb-rx-clean-chk" ${r.checked ? 'checked' : ''} />
                                <div class="ssb-rx-clean-item-info">
                                    <div class="ssb-rx-clean-item-head">
                                        <span>${escapeHtml(r.name)}</span>
                                        <span class="ssb-badge-soft">${hitBadge}</span>
                                    </div>
                                    <div class="ssb-rx-clean-item-pat">${escapeHtml(r.pattern)}</div>
                                </div>
                                <button type="button" class="ssb-btn ssb-btn-sm ssb-rx-clean-edit-btn" title="编辑此条规则">${iconSvg('edit', 'ssb-icon-xs')}</button>
                            </div>
                            <div class="ssb-rx-clean-editor" style="display:none;">
                                <div class="ssb-tool-row">
                                    <input class="ssb-input ssb-flex-1 ssb-rxc-name" value="${escapeHtml(r.name)}" placeholder="规则名称" />
                                    <input class="ssb-input ssb-rxc-flags" value="${escapeHtml(r.flags)}" style="width:68px;" placeholder="gi" />
                                </div>
                                <textarea class="ssb-textarea ssb-rxc-pat" rows="2" placeholder="查找正则表达式">${escapeHtml(r.pattern)}</textarea>
                                <textarea class="ssb-textarea ssb-rxc-rep" rows="2" placeholder="替换为（留空即删除匹配内容）">${escapeHtml(r.replaceString)}</textarea>
                            </div>
                        </div>
                    `);
                    $row.find('.ssb-rx-clean-chk').on('change', function () {
                        r.checked = this.checked;
                    });
                    $row.find('.ssb-rx-clean-edit-btn').on('click', () => {
                        $row.find('.ssb-rx-clean-editor').slideToggle(130);
                    });
                    $row.find('.ssb-rxc-name, .ssb-rxc-flags, .ssb-rxc-pat, .ssb-rxc-rep').on('input', () => {
                        r.name = $row.find('.ssb-rxc-name').val().trim() || '自定义规则';
                        r.flags = $row.find('.ssb-rxc-flags').val().trim() || 'gi';
                        r.pattern = $row.find('.ssb-rxc-pat').val();
                        r.replaceString = $row.find('.ssb-rxc-rep').val();
                        r.edited = true;
                        const h = countRuleHits(r);
                        $row.find('.ssb-rx-clean-item-head .ssb-badge-soft').text(h < 0 ? '语法有误' : h > 0 ? `命中 ${h} 处` : '未命中');
                        $row.find('.ssb-rx-clean-item-head span:first').text(r.name);
                        $row.find('.ssb-rx-clean-item-pat').text(r.pattern);
                    });
                    $sec.append($row);
                }
                $body.append($sec);
            }
        };

        renderCleanBody();
        $('#ssb-rx-clean-sync-lib').prop('checked', false);
        $('#ssb-rx-clean-all').off('click').on('click', () => {
            workingRules.forEach((r) => (r.checked = true));
            renderCleanBody();
        });
        $('#ssb-rx-clean-none').off('click').on('click', () => {
            workingRules.forEach((r) => (r.checked = false));
            renderCleanBody();
        });
        $('#ssb-rx-clean-add-temp').off('click').on('click', () => {
            workingRules.unshift({
                id: `rx_tmp_${Date.now().toString(36)}`,
                groupId: cfg.regexGroups[0]?.id || 'grp_default',
                name: '临时去水规则',
                pattern: '',
                flags: 'gi',
                mode: 'hide',
                replaceString: '',
                trimStrings: [],
                checked: true,
                isTemp: true,
                edited: true,
            });
            renderCleanBody();
            $('#ssb-rx-clean-body .ssb-rx-clean-editor').first().show();
        });
        $('#ssb-rx-clean-apply').off('click').on('click', () => {
            const selected = workingRules.filter((r) => r.checked && r.pattern.trim());
            if (!selected.length) return notify('warning', '请至少勾选一条包含有效正则的规则');
            if ($('#ssb-rx-clean-sync-lib').is(':checked')) {
                for (const r of workingRules) {
                    if (!r.edited || !r.pattern.trim()) continue;
                    const exist = cfg.regexRules.find((x) => x.id === r.id);
                    if (exist) {
                        exist.name = r.name;
                        exist.pattern = r.pattern;
                        exist.flags = r.flags;
                        exist.replaceString = r.replaceString;
                    } else if (r.isTemp) {
                        cfg.regexRules.push({
                            id: `rx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                            groupId: cfg.regexGroups[0]?.id || 'grp_default',
                            name: r.name,
                            pattern: r.pattern,
                            flags: r.flags,
                            mode: r.replaceString ? 'render' : 'hide',
                            replaceString: r.replaceString,
                            trimStrings: [],
                            enabled: true,
                        });
                    }
                }
                saveGlobalSettings();
                renderRegexPanel();
            }
            $('#ssb-rx-clean-backdrop').removeClass('open');
            if (typeof onApply === 'function') onApply(selected);
        });
        $('#ssb-rx-clean-backdrop').addClass('open');
    }

    function syncRegexModeFields() {
        $('#ssb-rx-replace-group').css('display', 'flex');
    }

    const collapsedGroups = new Set();
    let editingRuleDirty = false;

    function renderRegexPanel() {
        syncRegexModeFields();
        const cfg = getSettings();
        $('#ssb-opt-st-native-render').prop('checked', cfg.appearance.useSTNativeRender !== false);

        // 填充左侧表单所属分组选择器
        const draftGroup = editingRuleDirty ? $('#ssb-rx-group-select').val() : null;
        const $grpSelect = $('#ssb-rx-group-select').empty();
        cfg.regexGroups.forEach((g) => {
            $grpSelect.append(`<option value="${escapeHtml(g.id)}">${escapeHtml(g.name)}</option>`);
        });
        if (draftGroup && cfg.regexGroups.some(group => group.id === draftGroup)) {
            $grpSelect.val(draftGroup);
        } else if (state.editingRegexId) {
            const editingRule = cfg.regexRules.find((r) => r.id === state.editingRegexId);
            if (editingRule && editingRule.groupId) {
                $grpSelect.val(editingRule.groupId);
            }
        } else if (state.viewingRegexGroupId !== '__ALL__') {
            $grpSelect.val(state.viewingRegexGroupId);
        }
        refreshCustomPickers();

        // 正则分组：收口为点击式分组管理按钮（点击弹出分组管理抽屉）
        const $groupTabs = $('#ssb-rx-group-tabs').empty();
        const viewingGrp = cfg.regexGroups.find((g) => g.id === state.viewingRegexGroupId) || null;
        const viewingCount = viewingGrp
            ? cfg.regexRules.filter((r) => r.groupId === viewingGrp.id).length
            : cfg.regexRules.length;
        const curGrpLabel = viewingGrp
            ? `${viewingGrp.name} (${viewingCount})`
            : `全部规则 (${viewingCount})`;
        const $grpPickerBtn = $(`
            <button type="button" class="ssb-btn ssb-btn-sm ssb-compact-picker-btn" id="ssb-open-rx-groups-sheet" aria-label="切换分组，当前为${escapeHtml(curGrpLabel)}" title="${escapeHtml(curGrpLabel)}">
                ${iconSvg('folder', 'ssb-icon-xs')}
                <span class="ssb-compact-picker-text">${escapeHtml(curGrpLabel)}</span>
            </button>
        `);
        $grpPickerBtn.on('click', openRegexGroupsSheet);
        $groupTabs.append($grpPickerBtn);

        const expanded = new Set($('#ssb-regex-cards .v-expanded').toArray().map(el => el.dataset.rule));
        const $cards = $('#ssb-regex-cards').empty();

        if (state.editingRegexId) {
            $('#ssb-rx-save-btn').text('保存规则修改');
            $('#ssb-rx-cancel-btn').show();
        } else {
            $('#ssb-rx-save-btn').text('添加正则规则');
            $('#ssb-rx-cancel-btn').hide();
        }

        const query = ($('#ssb-rx-query').val() || '').trim().normalize('NFKC').toLowerCase();
        const groups = new Map(cfg.regexGroups.map(group => [group.id, group]));
        const indexed = new Map();
        const buckets = new Map();
        cfg.regexRules.forEach((rule, i) => {
            if (viewingGrp && viewingGrp.id !== rule.groupId) return;
            if (query && ![rule.name, rule.pattern, groups.get(rule.groupId)?.name, ...tagsOf(rule.tags)]
                .some(value => String(value || '').normalize('NFKC').toLowerCase().includes(query))) return;
            if (!buckets.has(rule.groupId)) buckets.set(rule.groupId, []);
            buckets.get(rule.groupId).push(rule);
            indexed.set(rule, i);
        });
        if (!indexed.size) {
            $cards.append($('<div class="ssb-empty">').text(query ? '没有匹配的正则规则' : '此分组暂无规则，可新建或导入。'));
            return;
        }

        const renderSingleRuleCard = (rule, grp) => {
            const globalIdx = indexed.get(rule);
            const isEffectivelyOn = rule.enabled && grp?.enabled !== false;

            const modeBadge =
                rule.mode === 'render'
                    ? '<span class="ssb-badge-render">HTML 隔离渲染</span>'
                    : rule.mode === 'hide'
                    ? '<span class="ssb-badge-soft">隐藏</span>'
                    : '<span class="ssb-badge-soft">折叠</span>';

            const replacePreview = `<div class="ssb-rx-field-label">替换为</div><div class="ssb-card-code">${
                rule.replaceString ? escapeHtml(rule.replaceString) : '<span style="opacity:0.55;">（留空：匹配时移除）</span>'
            }</div>`;
            const trimPreview =
                Array.isArray(rule.trimStrings) && rule.trimStrings.length
                    ? `<div class="ssb-rx-field-label">修剪字符串</div><div class="ssb-card-code">${escapeHtml(rule.trimStrings.join(' | '))}</div>`
                    : '';

            const $card = $(`
                <div class="ssb-card ssb-rx-rule-item ${isEffectivelyOn ? '' : 'disabled-card'}">
                    <div class="ssb-card-head">
                        <div class="ssb-card-title">
                            <label class="ssb-rx-toggle-label">
                                <input type="checkbox" class="ssb-switch-input" data-act="toggle" ${rule.enabled ? 'checked' : ''} />
                                <span>${escapeHtml(rule.name)}</span>
                            </label>
                            <span class="rx-modes">${modeBadge}<span class="ssb-badge-soft">/${escapeHtml(rule.flags || 'gi')}</span></span>
                        </div>
                        <div class="ssb-card-actions">
                            <button type="button" class="ssb-btn ssb-btn-sm" data-act="edit">编辑</button>
                            <button type="button" class="ssb-btn ssb-btn-sm" data-act="expand" aria-expanded="false">详情</button>
                        </div>
                    </div>
                    <div class="ssb-rx-extra">
                        <span>执行顺序 ${globalIdx + 1} / ${cfg.regexRules.length}</span>
                        <button type="button" class="ssb-btn ssb-btn-sm" data-act="up" ${globalIdx <= 0 ? 'disabled' : ''}>提前</button>
                        <button type="button" class="ssb-btn ssb-btn-sm" data-act="down" ${globalIdx >= cfg.regexRules.length - 1 ? 'disabled' : ''}>推后</button>
                        <button type="button" class="ssb-btn ssb-btn-sm" data-act="clone">复制</button>
                        <button type="button" class="ssb-btn ssb-btn-sm ssb-btn-danger" data-act="delete">删除</button>
                    </div>
                    <div class="v-tags">${tagsOf(rule.tags).map((t) => `<i>${escapeHtml(t)}</i>`).join("")}</div>
                    <div class="ssb-rx-field-label">查找正则</div>
                    <div class="ssb-card-code">${escapeHtml(rule.pattern)}</div>
                    ${replacePreview}
                    ${trimPreview}
                </div>
            `);

            $card.attr('data-rule', rule.id);
            const expand = on => {
                $card.toggleClass('v-expanded', on);
                $card.find('[data-act=expand]').attr('aria-expanded', String(on)).text(on ? '收起' : '详情');
            };
            expand(expanded.has(String(rule.id)));
            $card.on('click', '.ssb-card-head', function (event) {
                if ($(event.target).closest('label,input,button:not([data-act=expand])').length) return;
                expand(!$card.hasClass('v-expanded'));
            });
            $card.on('change', '[data-act="toggle"]', function () {
                rule.enabled = $(this).is(':checked');
                saveGlobalSettings();
                renderRegexPanel();
            });
            $card.on('click', '[data-act="up"]', () => {
                if (globalIdx <= 0) return;
                [cfg.regexRules[globalIdx - 1], cfg.regexRules[globalIdx]] = [cfg.regexRules[globalIdx], cfg.regexRules[globalIdx - 1]];
                saveGlobalSettings();
                renderRegexPanel();
            });
            $card.on('click', '[data-act="down"]', () => {
                if (globalIdx >= cfg.regexRules.length - 1) return;
                [cfg.regexRules[globalIdx + 1], cfg.regexRules[globalIdx]] = [cfg.regexRules[globalIdx], cfg.regexRules[globalIdx + 1]];
                saveGlobalSettings();
                renderRegexPanel();
            });
            $card.on('click', '[data-act="clone"]', () => { cfg.regexRules.push({ ...rule, id: 'rx_' + Date.now(), name: rule.name + ' · 副本', enabled: false }); saveGlobalSettings(); renderRegexPanel(); tell('已复制为停用规则'); });
            $card.on('click', '[data-act="edit"]', () => {
                if (editingRuleDirty && !confirm('当前规则的修改还没有保存。放弃这些修改并重新载入？')) return;
                editingRuleDirty = false;
                state.editingRegexId = rule.id;
                $('#v-rxedit').text('收起编辑器').attr('aria-expanded', 'true');
                $('#ssb-rx-name').val(rule.name);
                setTagInput('#v-rxtags',rule.tags); $('#ssb-panel-regex').addClass('v-rxedit'); setTimeout(() => document.querySelector('#ssb-rx-name')?.scrollIntoView({ block: 'center' }), 30);
                $('#ssb-rx-group-select').val(rule.groupId);
                $('#ssb-rx-pattern').val(rule.pattern);
                $('#ssb-rx-flags').val(rule.flags || 'gi');
                $('#ssb-rx-mode').val(rule.mode || 'fold');
                $('#ssb-rx-replace').val(rule.replaceString || '');
                $('#ssb-rx-trim').val(Array.isArray(rule.trimStrings) ? rule.trimStrings.join('\n') : '');
                renderRegexPanel();
            });
            $card.on('click', '[data-act="delete"]', () => {
                if (!confirm(`确定删除正则规则「${rule.name}」吗？`)) return;
                cfg.regexRules = cfg.regexRules.filter((r) => r.id !== rule.id);
                if (state.editingRegexId === rule.id) {
                    state.editingRegexId = null;
                    resetRegexForm();
                }
                saveGlobalSettings();
                renderRegexPanel();
            });
            return $card;
        };

        // 按草图 10：将正则列表组织为「可折叠分组卡片」容器
        const groupsToShow =
            state.viewingRegexGroupId === '__ALL__'
                ? cfg.regexGroups
                : cfg.regexGroups.filter((g) => g.id === state.viewingRegexGroupId);

        groupsToShow.forEach((grp) => {
            const grpRules = buckets.get(grp.id) || [];
            if (!grpRules.length && state.viewingRegexGroupId === '__ALL__' && groupsToShow.length > 1) return;
            const $grpBox = $(`
                <details class="ssb-rx-group-card" open>
                    <summary class="ssb-rx-group-summary">
                        <div class="ssb-rx-group-summary-left">
                            <span class="d-fold-label"></span>
                            <span class="ssb-rx-group-name">${escapeHtml(grp.name)}</span>
                            <span class="ssb-badge-soft">${grpRules.length} 条</span>
                            ${grp.enabled === false ? '<span class="ssb-badge-soft">已暂停</span>' : ''}
                        </div>
                        <div class="ssb-rx-group-summary-ops">
                            <label class="ssb-rx-grp-switch-wrap" title="启停整组正则">
                                <input type="checkbox" class="ssb-switch-input" data-grp-toggle="${escapeHtml(grp.id)}" ${grp.enabled !== false ? 'checked' : ''} />
                            </label>
                        </div>
                    </summary>
                    <div class="ssb-rx-group-body"></div>
                </details>
            `);
            $grpBox.prop('open', !!query || !collapsedGroups.has(grp.id)).on('toggle', function () {
                if (!this.isConnected || query) return;
                if (this.open) collapsedGroups.delete(grp.id);
                else collapsedGroups.add(grp.id);
            });
            $grpBox.find('[data-grp-toggle]').on('click', (e) => e.stopPropagation()).on('change', function () {
                grp.enabled = $(this).is(':checked');
                saveGlobalSettings();
                renderRegexPanel();
                notify('info', `分组「${grp.name}」已${grp.enabled ? '开启' : '关闭'}`);
            });
            const $grpBody = $grpBox.find('.ssb-rx-group-body');
            if (!grpRules.length) {
                $grpBody.html('<div class="ssb-empty" style="padding:18px 8px;">此分组暂无规则</div>');
            } else {
                grpRules.forEach((rule) => $grpBody.append(renderSingleRuleCard(rule, grp)));
            }
            $cards.append($grpBox);
        });
    }

    function openRegexGroupsSheet() {
        const cfg = getSettings();
        const renderGroupsList = () => {
            const $body = $('#ssb-rx-groups-body').empty();
            const isAll = state.viewingRegexGroupId === '__ALL__';
            const $allRow = $(`
                <div class="ssb-comp-block-card ${isAll ? 'active' : ''}">
                    <div class="ssb-comp-block-head">
                        <span class="ssb-comp-block-name">全部规则（${cfg.regexRules.length} 条）</span>
                        <button type="button" class="ssb-btn ssb-btn-sm ${isAll ? 'ssb-btn-primary' : 'ssb-btn-soft'}" data-gview="__ALL__">${isAll ? '当前查看' : '查看全部'}</button>
                    </div>
                </div>
            `);
            $allRow.on('click', '[data-gview]', () => {
                state.viewingRegexGroupId = '__ALL__';
                renderRegexPanel();
                $('#ssb-rx-groups-backdrop').removeClass('open');
            });
            $body.append($allRow);

            cfg.regexGroups.forEach((grp) => {
                const count = cfg.regexRules.filter((r) => r.groupId === grp.id).length;
                const isViewing = state.viewingRegexGroupId === grp.id;
                const $row = $(`
                    <div class="ssb-comp-block-card ${isViewing ? 'active' : ''}">
                        <div class="ssb-comp-block-head">
                            <label style="display:inline-flex;align-items:center;gap:8px;cursor:pointer;min-width:0;">
                                <input type="checkbox" class="ssb-switch-input" data-gtoggle="${escapeHtml(grp.id)}" ${grp.enabled !== false ? 'checked' : ''} />
                                <span class="ssb-comp-block-name">${escapeHtml(grp.name)}（${count}）</span>
                            </label>
                            <div style="display:inline-flex;gap:4px;flex-shrink:0;">
                                <button type="button" class="ssb-btn ssb-btn-sm ${isViewing ? 'ssb-btn-primary' : 'ssb-btn-soft'}" data-gact="view">${isViewing ? '查看中' : '查看'}</button>
                                <button type="button" class="ssb-btn ssb-btn-sm" data-gact="solo" title="仅开启此分组">独享</button>
                                <button type="button" class="ssb-btn ssb-btn-sm" data-gact="rename" title="重命名">${iconSvg('edit', 'ssb-icon-xs')}</button>
                                ${cfg.regexGroups.length > 1 ? `<button type="button" class="ssb-btn ssb-btn-sm ssb-btn-danger" data-gact="del" title="删除分组">${iconSvg('trash', 'ssb-icon-xs')}</button>` : ''}
                            </div>
                        </div>
                    </div>
                `);
                $row.find('[data-gtoggle]').on('change', function () {
                    grp.enabled = this.checked;
                    saveGlobalSettings();
                    renderRegexPanel();
                });
                $row.on('click', '[data-gact="view"]', () => {
                    state.viewingRegexGroupId = grp.id;
                    renderRegexPanel();
                    $('#ssb-rx-groups-backdrop').removeClass('open');
                });
                $row.on('click', '[data-gact="solo"]', () => {
                    cfg.regexGroups.forEach((g) => (g.enabled = g.id === grp.id));
                    state.readerOverrides.clear();
                    saveGlobalSettings();
                    renderRegexPanel();
                    renderGroupsList();
                    notify('success', `已独享开启分组「${grp.name}」`);
                });
                $row.on('click', '[data-gact="rename"]', () => {
                    const nextName = prompt('重命名正则分组：', grp.name);
                    if (!nextName || !nextName.trim()) return;
                    grp.name = nextName.trim();
                    saveGlobalSettings();
                    renderRegexPanel();
                    renderGroupsList();
                });
                $row.on('click', '[data-gact="del"]', () => {
                    if (!confirm(`确定删除正则分组「${grp.name}」及其组内规则吗？`)) return;
                    cfg.regexRules = cfg.regexRules.filter((r) => r.groupId !== grp.id);
                    cfg.regexGroups = cfg.regexGroups.filter((g) => g.id !== grp.id);
                    if (state.viewingRegexGroupId === grp.id) state.viewingRegexGroupId = '__ALL__';
                    saveGlobalSettings();
                    renderRegexPanel();
                    renderGroupsList();
                });
                $body.append($row);
            });
        };

        $('#ssb-rx-groups-add').off('click').on('click', () => {
            const name = prompt('新建正则分组 — 请输入分组名称：');
            if (!name || !name.trim()) return;
            const created = { id: `grp_${Date.now().toString(36)}`, name: name.trim(), enabled: true };
            cfg.regexGroups.push(created);
            state.viewingRegexGroupId = created.id;
            saveGlobalSettings();
            renderRegexPanel();
            renderGroupsList();
            notify('success', `已新建分组「${created.name}」`);
        });

        renderGroupsList();
        $('#ssb-rx-groups-backdrop').addClass('open');
    }

    function resetRegexForm() {
        editingRuleDirty = false;
        $('#ssb-panel-regex').removeClass('v-rxedit');
        $('#v-rxedit').text('新建规则 / 测试').attr('aria-expanded', 'false');
        $('#ssb-rx-test-output').empty();
        $('#ssb-rx-test-preview').empty().hide();
        $('#ssb-rx-name').val('');
        setTagInput('#v-rxtags',[]);
        $('#ssb-rx-pattern').val('');
        $('#ssb-rx-flags').val('gi');
        $('#ssb-rx-mode').val('fold');
        $('#ssb-rx-replace').val('');
        $('#ssb-rx-trim').val('');
        syncRegexModeFields();
        refreshCustomPickers();
    }

    function renderAll() {
        if (library.blocked) return;
        syncCaptureUI();
        applyAppearance();

        $('.ssb-tab').removeClass('active');
        $(`.ssb-tab[data-tab="${state.activeTab}"]`).addClass('active');
        $('.ssb-panel').removeClass('active');
        $(`#ssb-panel-${state.activeTab}`).addClass('active');
        updateModalReadingClasses();

        if (state.activeTab === 'stories') {
            renderStoriesPanel();
        } else if (state.activeTab === 'prompts') {
            renderPromptsPanel();
        } else {
            renderRegexPanel();
        }
        refreshCustomPickers();
    }

    // 悬浮时沿用原 DOM，保留编辑内容、阅读位置和当前面板。
    const workspace = { active: false, width: null, height: null, left: null, top: null };

    function fitWorkspace() {
        if (!workspace.active) return;
        const viewport = window.visualViewport;
        const vw = viewport?.width || innerWidth, vh = viewport?.height || innerHeight;
        const w = Math.min(vw - 8, Math.max(300, workspace.width ?? Math.min(452, vw * .92)));
        const h = Math.min(vh - 8, Math.max(340, workspace.height ?? Math.min(585, vh * .68)));
        const x = Math.max(4, Math.min(workspace.left ?? vw - w - 18, vw - w - 4));
        const y = Math.max(4, Math.min(workspace.top ?? (vh - h) * .36, vh - h - 4));
        $('#ssb-modal-overlay').css({
            '--win-x': (x + (viewport?.offsetLeft || 0)) + 'px',
            '--win-y': (y + (viewport?.offsetTop || 0)) + 'px',
            '--win-w': w + 'px', '--win-h': h + 'px',
        });
    }

    function setWorkspace(active) {
        if (library.blocked) return;
        promptView.snapshot(true);
        if (active && state.desktopFullscreen) setDesktopReaderFullscreen(false);
        keepPosition();
        workspace.active = active;
        $('#ssb-work-restore').hide();
        $('#ssb-work-options').prop('hidden', true);
        $('#ssb-work-settings').attr('aria-expanded', 'false');
        $('#ssb-modal-overlay').toggleClass('ssb-window', active).addClass('open');
        $('body').toggleClass('ssb-lock-scroll', !active);
        fitWorkspace();
        revive();
        promptView.settle();
    }

    function setupWorkspace() {
        const modal = $('#ssb-modal');
        const overlay = $('#ssb-modal-overlay')[0];
        modal.prepend(`
            <div id="ssb-work-handle">
                <strong>${iconSvg('grip', 'ssb-icon-xs')} 番外录</strong>
                <button type="button" class="ssb-btn" id="ssb-work-settings" title="调整不透明度与尺寸" aria-controls="ssb-work-options" aria-expanded="false">${iconSvg('sliders')}<span>不透明度 <b>96%</b></span></button>
                <button type="button" class="ssb-btn" id="ssb-work-expand" title="恢复大窗">${iconSvg('maximize')}</button>
                <button type="button" class="ssb-btn" id="ssb-work-min" title="收起">${iconSvg('minus')}</button>
                <button type="button" class="ssb-btn" id="ssb-work-close" title="关闭">${iconSvg('close')}</button>
            </div>
            <div id="ssb-work-options" hidden>
                <label>不透明度 <input type="range" min="40" max="100" value="96"><output>96%</output></label><small></small>
                <button class="ssb-btn" type="button">小</button>
                <button class="ssb-btn" type="button">中</button>
                <button class="ssb-btn" type="button">大</button>
            </div>
            <div id="ssb-work-grip" title="拖动调整尺寸"></div>`);
        $('<button type="button" id="ssb-work-restore" title="恢复悬浮窗">番外录</button>')
            .hide().appendTo('body').on('click', () => setWorkspace(true));
        $('#ssb-work-close').on('click', closeModal);
        $('#ssb-work-min').on('click', () => {
            promptView.snapshot(true);
            stopAutoScroll();
            $('#ssb-modal-overlay').removeClass('open');
            $('#ssb-work-restore').show();
        });
        $('#ssb-work-expand').on('click', () => setWorkspace(false));
        const options = $('#ssb-work-options');
        const settings = $('#ssb-work-settings').on('click', () => {
            const open = options.prop('hidden');
            options.prop('hidden', !open);
            settings.attr('aria-expanded', String(open));
        });
        options.find('input').on('input', function () {
            const { level, alpha, filter } = floatSurface(this.valueAsNumber);
            modal.css('--win-opacity', alpha.toFixed(3));
            overlay.style.setProperty('--ssb-float-filter', filter);
            options.find('output').add(settings.find('b')).text(level + '%');
            options.find('small').text(level === 100 ? '完全不透明' : level > 80 ? '背景模糊 · 实际不透明度 ' + Number((alpha * 100).toFixed(1)) + '%' : '超过 80% 后增强遮挡和背景模糊');
        }).triggerHandler('input');
        options.find('button').each(function (i) {
            this.onclick = () => {
                [workspace.width, workspace.height] = [[340, 430], [452, 585], [680, 750]][i];
                fitWorkspace();
                options.prop('hidden', true);
                settings.attr('aria-expanded', 'false');
            };
        });
        for (const resize of [true, false]) {
            const handle = document.getElementById(resize ? 'ssb-work-grip' : 'ssb-work-handle');
            handle.onpointerdown = (e) => {
                if (e.button !== 0 || e.target.closest('button')) return;
                const r = overlay.getBoundingClientRect();
                const x = r.left - (window.visualViewport?.offsetLeft || 0);
                const y = r.top - (window.visualViewport?.offsetTop || 0);
                handle.setPointerCapture(e.pointerId);
                if (resize) keepPosition();
                handle.onpointermove = (ev) => {
                    if (ev.pointerId !== e.pointerId) return;
                    const dx = ev.clientX - e.clientX, dy = ev.clientY - e.clientY;
                    workspace.left = x + (resize ? 0 : dx);
                    workspace.top = y + (resize ? 0 : dy);
                    if (resize) {
                        workspace.width = Math.min(innerWidth - x - 4, r.width + dx);
                        workspace.height = Math.min(innerHeight - y - 4, r.height + dy);
                    }
                    fitWorkspace();
                };
                handle.onlostpointercapture = () => {
                    handle.onpointermove = null;
                    if (resize) revive();
                };
            };
        }
    }

    async function openModal(tab) {
        if (library.blocked) return notify('warning', '登录账户已变化，请刷新酒馆页面');
        if (state.floatReader.open) closeFloatingReader();
        if (workspace.active) {
            setWorkspace(false);
            if (!tab || tab === state.activeTab || state.editingStory) return;
        }
        if (tab && tab !== state.activeTab) promptView.leave();
        if (tab) state.activeTab = tab;
        const refresh = !sync.legacy && !state.editingStory && !sync.busy && state.activeTab === 'stories'
            ? loadGlobalShelf() : null;
        if (window.innerWidth < 900 && !state.selectedStoryId) {
            state.hallReadingOpen = false;
            $('#ssb-panel-stories').removeClass('mobile-reading hall-reading');
        }
        try {
            $('#extensionsMenu').hide();
        } catch {}
        $('body').addClass('ssb-lock-scroll');
        $('#ssb-modal-overlay').addClass('open');
        syncVisualViewportHeight();
        renderAll();
        if (refresh) {
            await refresh;
            if ($('#ssb-modal-overlay').hasClass('open') && state.activeTab === 'stories' && !state.editingStory) renderAll();
        }
    }

    function setDesktopReaderFullscreen(modeOrBool, { syncNative = true } = {}) {
        const mode =
            modeOrBool === true
                ? 'web'
                : modeOrBool === false || !modeOrBool
                  ? 'none'
                  : modeOrBool;
        const isFs = mode === 'web' || mode === 'native';
        if (isFs && workspace.active) setWorkspace(false);
        state.desktopFsMode = mode;
        state.desktopFullscreen = isFs;
        $('#ssb-modal-overlay, #ssb-modal').toggleClass('ssb-desktop-fullscreen', isFs);

        const $fsBtn = $('#ssb-btn-immersive-hide');
        if ($fsBtn.length) {
            $fsBtn
                .html(iconSvg(isFs ? 'minimize' : 'maximize'))
                .attr('title', isFs ? '退出全屏' : '网页全屏（占满浏览器）')
                .toggleClass('ssb-btn-soft', isFs);
        }
        const $nativeBtn = $('#ssb-btn-native-fs');
        if ($nativeBtn.length) {
            const showNative = isFs && window.innerWidth > 768;
            $nativeBtn
                .toggle(showNative)
                .toggleClass('ssb-btn-soft', mode === 'native')
                .attr('title', mode === 'native' ? '切回网页全屏' : '真全屏（占满显示器）');
        }

        if (isFs) {
            state.hudVisible = true;
            $('.ssb-reader-hud-top, .ssb-reader-hud-bottom').removeClass('ssb-hud-hidden');
        }
        if (!isFs) toggleReaderHud(true);

        if (syncNative) {
            try {
                if (mode === 'native' && !document.fullscreenElement) {
                    const targetEl = document.getElementById('ssb-modal-overlay') || document.documentElement;
                    if (targetEl?.requestFullscreen) {
                        const ret = targetEl.requestFullscreen();
                        if (ret && typeof ret.catch === 'function') ret.catch(() => { if (state.desktopFsMode === 'native') { state.desktopFsMode = 'web'; notify('info', '当前环境使用网页全屏'); } });
                    }
                } else if (mode !== 'native' && document.fullscreenElement && document.exitFullscreen) {
                    const ret = document.exitFullscreen();
                    if (ret && typeof ret.catch === 'function') ret.catch(() => {});
                }
            } catch {}
        }
    }

    function setComposerFloating(active) {
        const next = Boolean(active);
        state.composerFloating = next;
        const $comp = $('#ssb-panel-prompts .ssb-composer-section');
        const $bd = $('#ssb-comp-float-backdrop');
        $comp.toggleClass('ssb-composer-floating', next);
        $bd.toggleClass('open', next);
        if (!next) {
            $comp.css({ left: '', top: '', transform: '', width: '', height: '' });
        }
        const $btn = $('#ssb-comp-float-btn');
        if ($btn.length) {
            $btn
                .html(`${iconSvg(next ? 'minimize' : 'maximize', 'ssb-icon-xs')}<span>${next ? '收起悬浮' : '放大编辑'}</span>`)
                .attr('title', next ? '收起组合台悬浮窗' : '放大为悬浮窗舒适编辑')
                .toggleClass('ssb-btn-soft', next);
        }
    }

    let expandEditorTargetEl = null;
    let expandEnhanceScheduled = false;

    function inferTextareaTitle(ta) {
        if (!ta) return '放大编辑';
        const explicit = ta.getAttribute('data-expand-title');
        if (explicit && explicit.trim()) return explicit.trim();

        const $ta = $(ta);
        const $field = $ta.closest('.ssb-field');
        if ($field.length) {
            const lbl = $field.children('label, .ssb-form-label').first().text().trim();
            if (lbl) return lbl;
        }
        const $slot = $ta.closest('.ssb-composer-slot');
        if ($slot.length) {
            const headTxt = $slot.find('.ssb-slot-head span').first().text().trim();
            if (headTxt) return `组合台 · ${headTxt}`;
        }
        const $wrap = $ta.closest('.ssb-ta-wrap');
        const $prev = ($wrap.length ? $wrap : $ta).prev('.ssb-form-label, label');
        if ($prev.length && $prev.text().trim()) {
            return $prev.text().trim();
        }
        const ph = (ta.getAttribute('placeholder') || '').replace(/[.。…]+$/, '').trim();
        if (ph) return ph.length > 22 ? `${ph.slice(0, 22)}…` : ph;
        return '放大编辑';
    }

    function enhanceExpandableTextareas(rootEl) {
        const scope = rootEl || document.getElementById('ssb-modal');
        if (!scope) return;
        const nodes = scope.querySelectorAll('textarea.ssb-textarea');
        nodes.forEach((ta) => {
            if (ta.closest('#vbox')) return;
            if (ta.dataset.noExpand === '1') return;
            if (ta.parentElement && ta.parentElement.classList.contains('ssb-ta-wrap')) return;
            const wrap = document.createElement('div');
            wrap.className = 'ssb-ta-wrap';
            ta.parentNode.insertBefore(wrap, ta);
            wrap.appendChild(ta);

            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'ssb-ta-expand-btn';
            btn.title = '放大编辑';
            btn.setAttribute('aria-label', '放大编辑');
            btn.innerHTML = iconSvg('maximize', 'ssb-icon-xs');
            wrap.appendChild(btn);
        });
    }

    function scheduleEnhanceExpandableTextareas() {
        if (expandEnhanceScheduled) return;
        expandEnhanceScheduled = true;
        queueMicrotask(() => {
            expandEnhanceScheduled = false;
            enhanceExpandableTextareas();
        });
    }

    function openExpandEditor(taEl) {
        if (!taEl) return;
        expandEditorTargetEl = taEl;
        const title = inferTextareaTitle(taEl);
        const val = taEl.value || '';
        $('#ssb-exp-ed-title').text(title);
        $('#ssb-exp-ed-textarea').val(val);
        $('#ssb-exp-ed-count').text(`${val.length} 字`);
        $('#ssb-expand-editor-backdrop').addClass('open');
        setTimeout(() => {
            const ed = document.getElementById('ssb-exp-ed-textarea');
            if (ed && ed.offsetWidth && taEl === expandEditorTargetEl) {
                ed.focus();
                ed.setSelectionRange(ed.value.length, ed.value.length);
            }
        }, 40);
    }

    function closeExpandEditor(saveChanges) {
        if (saveChanges && expandEditorTargetEl) {
            const nextVal = $('#ssb-exp-ed-textarea').val() ?? '';
            $(expandEditorTargetEl).val(nextVal).trigger('input').trigger('change');
            expandEditorTargetEl.dispatchEvent(new Event('input', { bubbles: true }));
        }
        const target = expandEditorTargetEl;
        expandEditorTargetEl = null;
        $('#ssb-expand-editor-backdrop').removeClass('open');
        if (target?.isConnected) target.focus({ preventScroll: true });
    }

    function closeModal() {
        completion.cancel();
        promptView.leave();
        closeExportSheet();
        sync.render++;
        flushAllProgress();
        workspace.active = false;
        $('#ssb-work-restore').hide();
        $('#cap-note, #v-toast').remove();
        $('#ssb-modal-overlay').removeClass('ssb-window');
        vclose();
        previewExitEditor();
        if (state.composerFloating) {
            setComposerFloating(false);
        }
        if (state.desktopFullscreen) {
            setDesktopReaderFullscreen('none');
        }
        stopAutoScroll();
        clearBackupLink();
        $('.ssb-subsheet-backdrop').removeClass('open');
        $('#ssb-picker-backdrop').removeClass('open');
        $('#ssb-modal-overlay').removeClass('open');
        $('body').removeClass('ssb-lock-scroll');
    }

    // =========================================================================
    // 15.5 通用底部圆角抽屉选择器（替代全部 6 个原生 <select>）
    // =========================================================================
    const SSB_PICKER_SELECTORS = [
        '#ssb-comp-core-picker',
        '#ssb-reader-rx-select',
        '#ssb-pio-scope',
        '#ssb-pio-format',
        '#ssb-rx-group-select',
        '#ssb-rx-mode',
    ];
    let activePickerSelectEl = null;

    function syncCustomPicker($sel) {
        if (!$sel || !$sel.length || !$sel[0].isConnected) return;
        const selId = $sel.attr('id');
        if (!selId) return;

        $sel.addClass('ssb-select-native-hidden').attr({ tabindex: '-1', 'aria-hidden': 'true' });

        if (!$sel.data('ssbPickerBound')) {
            $sel.data('ssbPickerBound', true);
            $sel.on('change.ssbPicker input.ssbPicker', () => syncCustomPicker($sel));
        }

        let $trigger = $sel.next(`.ssb-picker-trigger[data-picker-for="${selId}"]`);
        if (!$trigger.length) {
            const isCompact = selId === 'ssb-reader-rx-select';
            const title = $sel.attr('title') || $sel.attr('data-picker-title') || '点击选择';
            $trigger = $(`
                <button type="button" class="ssb-picker-trigger ${isCompact ? 'ssb-picker-trigger-compact' : ''}" aria-haspopup="dialog" data-picker-for="${escapeHtml(selId)}" title="${escapeHtml(title)}">
                    <span class="ssb-picker-trigger-text"></span>
                </button>
            `);
            $sel.after($trigger);
        }

        const $selectedOpt = $sel.find('option:selected');
        const labelText =
            ($selectedOpt.length ? $selectedOpt.text() : $sel.find('option').first().text()) || '请选择';
        $trigger.find('.ssb-picker-trigger-text').text(labelText);
    }

    function refreshCustomPickers() {
        SSB_PICKER_SELECTORS.forEach((selector) => {
            const $el = $(selector);
            if ($el.length) syncCustomPicker($el);
        });
    }

    function openCustomPicker($sel) {
        if (!$sel || !$sel.length) return;
        activePickerSelectEl = $sel[0];
        const selId = $sel.attr('id') || '';
        const title = $sel.attr('data-picker-title') || $sel.attr('title') || '选择选项';
        const curVal = $sel.val();
        const cfg = getSettings();

        $('#ssb-picker-title').text(title);
        const $list = $('#ssb-picker-list').empty();

        $sel.find('option').each((_, optEl) => {
            const val = $(optEl).val();
            const rawText = $(optEl).text();
            const isSelected = String(val) === String(curVal);

            let badgeHtml = '';
            let mainLabel = rawText;
            let previewText = '';

            if (rawText.startsWith('[模板] ')) {
                badgeHtml = '<span class="ssb-picker-badge is-tpl">模板</span>';
                mainLabel = rawText.slice(5);
                if (selId === 'ssb-comp-core-picker' && String(val).startsWith('tpl::')) {
                    const tplObj = cfg.templates.find((t) => t.id === String(val).slice(5));
                    if (tplObj) previewText = tplObj.content;
                }
            } else if (rawText.startsWith('[专项] ')) {
                badgeHtml = '<span class="ssb-picker-badge is-pr">专项</span>';
                mainLabel = rawText.slice(5);
                if (selId === 'ssb-comp-core-picker' && String(val).startsWith('pr::')) {
                    const prObj = cfg.prompts.find((p) => p.id === String(val).slice(4));
                    if (prObj) previewText = prObj.content;
                }
            }

            const $optBtn = $(`
                <button type="button" class="ssb-picker-opt ${isSelected ? 'selected' : ''}">
                    <div class="ssb-picker-opt-main">
                        <div class="ssb-picker-opt-row">
                            ${badgeHtml}
                            <span class="ssb-picker-opt-label">${formatVarsPillHtml(mainLabel)}</span>
                        </div>
                        ${previewText ? `<div class="ssb-picker-opt-desc">${formatVarsPillHtml(previewText)}</div>` : ''}
                    </div>
                    ${isSelected ? `<span style="color:var(--ssb-accent);flex-shrink:0;">${iconSvg('check', 'ssb-icon-xs')}</span>` : ''}
                </button>
            `);

            $optBtn.on('click', () => {
                if (activePickerSelectEl) {
                    const $target = $(activePickerSelectEl);
                    $target.val(val).trigger('change');
                    syncCustomPicker($target);
                }
                closeCustomPicker();
            });

            $optBtn.attr('aria-pressed', String(isSelected)).prop('disabled', optEl.disabled);
            $list.append($optBtn);
        });

        $('#ssb-picker-backdrop').toggleClass('ssb-simple-picker', !SSB_PICKER_SELECTORS.includes('#' + selId)).addClass('open');
        ($list.find('.selected')[0] || $list.find('button')[0] || document.getElementById('ssb-picker-close')).focus({ preventScroll: true });
        $list.find('.selected')[0]?.scrollIntoView({block: 'nearest'});
    }

    function closeCustomPicker() {
        const trigger = activePickerSelectEl?.nextElementSibling;
        $('#ssb-picker-backdrop').removeClass('open');
        if (trigger?.isConnected) trigger.focus({ preventScroll: true });
        activePickerSelectEl = null;
    }

    // =========================================================================
    // 16. 可拖拽悬浮徽章与完整 DOM 挂载
    // =========================================================================
    function setupDraggableBadge($badge, onClickCallback) {
        const el = $badge[0];
        if (!el) return;
        let startX = 0;
        let startY = 0;
        let origLeft = 0;
        let origTop = 0;
        let moved = false;
        let dragging = false;

        const onStart = (clientX, clientY) => {
            const rect = el.getBoundingClientRect();
            startX = clientX;
            startY = clientY;
            origLeft = rect.left;
            origTop = rect.top;
            moved = false;
            dragging = true;
        };

        const onMove = (clientX, clientY) => {
            if (!dragging) return;
            const dx = clientX - startX;
            const dy = clientY - startY;
            if (!moved && Math.hypot(dx, dy) < 12) return;
            moved = true;
            $badge.addClass('dragging');
            const w = el.offsetWidth;
            const h = el.offsetHeight;
            const nextLeft = Math.max(6, Math.min(window.innerWidth - w - 6, origLeft + dx));
            const nextTop = Math.max(6, Math.min(window.innerHeight - h - 6, origTop + dy));
            el.style.left = `${nextLeft}px`;
            el.style.top = `${nextTop}px`;
            el.style.right = 'auto';
            el.style.bottom = 'auto';
        };

        const onEnd = () => {
            if (!dragging) return;
            dragging = false;
            $badge.removeClass('dragging');
            if (!moved && typeof onClickCallback === 'function') {
                onClickCallback();
            }
        };

        el.addEventListener('touchstart', (e) => {
            if (e.touches.length === 1) onStart(e.touches[0].clientX, e.touches[0].clientY);
        }, { passive: true });
        el.addEventListener('touchmove', (e) => {
            if (!dragging || e.touches.length !== 1) return;
            onMove(e.touches[0].clientX, e.touches[0].clientY);
            if (moved) e.preventDefault();
        }, { passive: false });
        el.addEventListener('touchend', onEnd);
        el.addEventListener('touchcancel', onEnd);

        el.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            onStart(e.clientX, e.clientY);
            const moveHandler = (ev) => onMove(ev.clientX, ev.clientY);
            const upHandler = () => {
                window.removeEventListener('mousemove', moveHandler);
                window.removeEventListener('mouseup', upHandler);
                onEnd();
            };
            window.addEventListener('mousemove', moveHandler);
            window.addEventListener('mouseup', upHandler);
        });
    }

    function mountEntranceButtons() {
        if (!$('#ssb-ext-drawer').length && $('#extensions_settings').length) {
            const $extDrawer = $(`
                <div class="inline-drawer" id="ssb-ext-drawer">
                    <div class="inline-drawer-toggle inline-drawer-header">
                        <b>番外录 (SideStory Box v${VERSION})</b>
                        <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
                    </div>
                    <div class="inline-drawer-content">
                        <div class="ssb-ext-box">
                            <label class="checkbox_label" for="ssb-ext-capture-toggle">
                                <input type="checkbox" id="ssb-ext-capture-toggle" />
                                <span>开启自动抓取（仅开启时自动收录 AI 回复与执笔模型到藏书阁）</span>
                            </label>
                            <div class="ssb-ext-row">
                                <button class="menu_button" id="ssb-ext-open-stories">全局藏书阁</button>
                                <button class="menu_button" id="ssb-ext-open-workspace">悬浮窗</button>
                                <button class="menu_button" id="ssb-ext-open-float">精简阅读窗</button>
                                <button class="menu_button" id="ssb-ext-open-prompts">指令拼装与模板</button>
                                <button class="menu_button" id="ssb-ext-open-regex">正则分组渲染</button>
                                <button class="menu_button" id="ssb-ext-open-data">数据管理</button>
                                <small id="ssb-ext-data-status"></small>
                            </div>
                        </div>
                    </div>
                </div>
            `);
            $('#extensions_settings').append($extDrawer);
            $('#ssb-ext-capture-toggle').on('change', function () {
                setCaptureEnabled($(this).is(':checked'));
            });
            $('#ssb-ext-open-stories').on('click', () => openModal('stories'));
            $('#ssb-ext-open-float').on('click', () => openFloatingReader(null));
            $('#ssb-ext-open-workspace').on('click', async () => {
                if (!workspace.active) await openModal();
                setWorkspace(true);
            });
            $('#ssb-ext-open-prompts').on('click', () => openModal('prompts'));
            $('#ssb-ext-open-regex').on('click', () => openModal('regex'));
            $('#ssb-ext-open-data').on('click', () => {
                openModal('stories');
                openDataManagement();
            });
            updateStorageStatus();
        }

        if (!$('#ssb-wand-menu-item').length && $('#extensionsMenu').length) {
            const $menuItem = $(`
                <div id="ssb-wand-menu-item" class="list-group-item flex-container flexGap5 interactable">
                    <i class="fa-solid fa-book-open"></i>
                    <span>番外录</span>
                </div>
            `).on('click', () => openModal('stories'));
            $('#extensionsMenu').append($menuItem);
        }
    }

    function injectMinimalOverridesCss() {
        if (document.getElementById('ssb-v31-minimal-css')) return;
        const style = document.createElement('style');
        style.id = 'ssb-v31-minimal-css';
        style.textContent = `
            /* 1. 顶部与主界面精简（参考 ui.html / p1） */
            #ssb-modal .ssb-header { padding: 10px 14px; min-height: 46px; }
            #ssb-modal .ssb-capture-bar { padding: 0 14px 10px; }
            #ssb-modal .ssb-sidebar-tools { padding: 10px 14px; gap: 8px; }
            #ssb-modal .ssb-shelf-search-row { display: flex; align-items: center; gap: 8px; width: 100%; }
            #ssb-modal .ssb-shelf-search-row .ssb-input { flex: 1; min-width: 0; border-radius: 10px; }

            /* 2. 沉浸阅读器 HUD 上下边栏（参考 p3） */
            #ssb-story-reader { position: relative; display: flex; flex-direction: column; overflow: hidden; }
            .ssb-reader-top-progress-track { position: absolute; top: 0; left: 0; right: 0; height: 2px; z-index: 30; background: transparent; pointer-events: none; box-shadow: none; }
            #ssb-reader-top-progress { height: 100%; width: 0%; background: var(--ssb-accent); box-shadow: none; transition: width 0.15s ease; }
            .ssb-reader-hud-top, .ssb-reader-hud-bottom {
                position: absolute; left: 0; right: 0; z-index: 25;
                background: var(--ssb-bg-header); border-color: var(--ssb-border);
                box-shadow: none;
                backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
                transition: transform 0.25s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.22s ease;
            }
            .ssb-reader-hud-top {
                top: 0; display: flex; align-items: center; justify-content: space-between; gap: 8px;
                padding: 10px 12px; border-bottom: 1px solid var(--ssb-border);
                box-shadow: none !important;
            }
            .ssb-reader-hud-top::before, .ssb-reader-hud-top::after {
                content: none !important; display: none !important;
            }
            .ssb-reader-hud-bottom {
                bottom: 0; padding: 10px 14px calc(10px + env(safe-area-inset-bottom, 0px));
                border-top: 1px solid var(--ssb-border); display: flex; flex-direction: column; gap: 10px;
            }
            .ssb-reader-hud-top.ssb-hud-hidden { transform: translateY(-115%); opacity: 0; pointer-events: none; }
            .ssb-reader-hud-bottom.ssb-hud-hidden { transform: translateY(115%); opacity: 0; pointer-events: none; }
            .ssb-hud-title { flex: 1; min-width: 0; font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
            .ssb-hud-progress-row { display: flex; align-items: center; gap: 10px; font-size: 11px; color: var(--ssb-text-muted); }
            .ssb-hud-progress-row input[type="range"] { flex: 1; accent-color: var(--ssb-accent); height: 3px; cursor: pointer; }
            .ssb-hud-nav-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; }
            .ssb-hud-nav-btn {
                display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px;
                padding: 4px 2px; border: none; background: transparent; color: var(--ssb-text-muted);
                font-size: 10.5px; cursor: pointer; border-radius: 8px;
            }
            .ssb-hud-nav-btn:hover, .ssb-hud-nav-btn.active { color: var(--ssb-accent); background: var(--ssb-accent-soft); }
            .ssb-chapter-end-nav { margin-top: 24px; padding-top: 14px; border-top: 1px solid var(--ssb-border); display: flex; align-items: center; justify-content: space-between; gap: 8px; }

            /* 3. 段落书签高亮与闪烁定位 */
            .ssb-bookmarkable { position: relative; transition: background-color 0.2s ease; border-radius: 6px; }
            .ssb-para-bookmarked { border-left: 2.5px solid var(--ssb-accent); padding-left: 8px; background: var(--ssb-accent-soft); }
            .ssb-para-flash { animation: ssbBmFlash 1.2s ease-out; }
            @keyframes ssbBmFlash { 0% { background: var(--ssb-accent-soft); } 100% { background: transparent; } }

            /* 4. 仿真翻页折页阴影 */
            .ssb-page-turn-shadow { position: absolute; inset: 0; pointer-events: none; z-index: 15; opacity: 0; }
            .ssb-page-turn-shadow.turn-next { background: linear-gradient(90deg, transparent 70%, rgba(0,0,0,0.28) 100%); animation: ssbPageTurnNext 0.36s ease-out; }
            .ssb-page-turn-shadow.turn-prev { background: linear-gradient(270deg, transparent 70%, rgba(0,0,0,0.28) 100%); animation: ssbPageTurnPrev 0.36s ease-out; }
            @keyframes ssbPageTurnNext { 0% { opacity: 0.85; transform: translateX(0); } 100% { opacity: 0; transform: translateX(-18%); } }
            @keyframes ssbPageTurnPrev { 0% { opacity: 0.85; transform: translateX(0); } 100% { opacity: 0; transform: translateX(18%); } }

            /* 5. 目录·书签抽屉条目 */
            .ssb-toc-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--ssb-border); background: var(--ssb-bg-card); cursor: pointer; }
            .ssb-toc-item.active { border-color: var(--ssb-accent); background: var(--ssb-accent-soft); }
            .ssb-toc-item-main { flex: 1; min-width: 0; }
            .ssb-toc-item-title { font-size: 12.5px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
            .ssb-toc-item-meta { font-size: 11px; color: var(--ssb-text-muted); margin-top: 2px; }
            .ssb-toc-story-ops { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; padding-top: 10px; margin-top: 10px; border-top: 1px solid var(--ssb-border); }

            /* 6. 悬浮窗显隐与移动端可拖拽缩放手柄 */
            #ssb-float-reader { display: none !important; }
            #ssb-float-reader.open {
                display: flex !important; flex-direction: column !important;
                position: fixed !important; z-index: 2147483000 !important;
                visibility: visible !important; pointer-events: auto !important;
            }
            #ssb-float-mini-pill { display: none !important; }
            #ssb-float-mini-pill.open {
                display: inline-flex !important; position: fixed !important; z-index: 2147483001 !important;
            }
            #ssb-float-reader .ssb-float-header { touch-action: none; }
            #ssb-float-reader .ssb-float-footer { padding-right: 34px !important; }
            #ssb-float-reader .ssb-float-resizer {
                display: block !important; position: absolute !important; right: 0; bottom: 0;
                width: 32px !important; height: 32px !important; z-index: 30 !important;
                cursor: nwse-resize; touch-action: none !important;
                background: linear-gradient(135deg, transparent 52%, var(--ssb-border-strong, rgba(255,255,255,0.35)) 52%, var(--ssb-border-strong, rgba(255,255,255,0.35)) 58%, transparent 58%, transparent 68%, var(--ssb-accent, #cdb39b) 68%, var(--ssb-accent, #cdb39b) 75%, transparent 75%);
                border-bottom-right-radius: inherit;
            }

            /* 7. 强制书架卡片双行错落排布（防缓存/主题覆盖导致角色名截断） */
            #ssb-modal .ssb-book-card .ssb-book-card-top {
                display: flex !important;
                flex-direction: column !important;
                align-items: stretch !important;
                justify-content: flex-start !important;
                gap: 6px !important;
            }
            #ssb-modal .ssb-book-card .ssb-book-card-char-wrap {
                width: 100% !important;
                max-width: 100% !important;
                flex: 0 0 auto !important;
                display: flex !important;
                align-items: center !important;
                justify-content: flex-start !important;
                min-width: 0 !important;
            }
            #ssb-modal .ssb-book-card .ssb-book-char-band {
                max-width: 100% !important;
                width: auto !important;
                flex: 0 1 auto !important;
                white-space: nowrap !important;
                overflow: hidden !important;
                text-overflow: ellipsis !important;
            }
            #ssb-modal .ssb-book-card .ssb-book-card-top .ssb-card-quick-ops {
                width: 100% !important;
                display: flex !important;
                flex-wrap: nowrap !important;
                justify-content: space-between !important;
                align-items: center !important;
                gap: 2px !important;
            }
            #ssb-modal .ssb-book-card .ssb-quick-icon-btn {
                width: 24px !important;
                height: 24px !important;
                min-width: 22px !important;
                padding: 0 !important;
                flex: 0 0 auto !important;
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
            }
        `;
        document.head.appendChild(style);
    }

    function mountUI() {
        injectMinimalOverridesCss();
        // 1. 抓取状态悬浮徽章
        const $badge = $(`
            <div id="ssb-capture-badge" title="点击打开番外录（可拖动调整位置）">
                <span class="ssb-dot"></span>
                <span>番外抓取中</span>
            </div>
        `);
        $('body').append($badge);
        setupDraggableBadge($badge, () => openModal('stories'));

        // 2. PIP 独立悬浮阅读小窗 & 迷你书签浮球
        const $floatWin = $(`
            <div id="ssb-float-reader" class="ssb-theme-scope" data-theme="liquid-dark" data-style="liquid" data-mode="dark">
                <div class="ssb-float-header" title="按住拖动悬浮窗位置">
                    <span class="ssb-float-title" id="ssb-float-title">${iconSvg('grip', 'ssb-icon-xs')}<span>番外录 · 悬浮阅读</span></span>
                    <div style="display:flex;gap:4px;align-items:center;flex-shrink:0;">
                        <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-float-expand-modal" title="切回完整藏书阁大窗">${iconSvg('maximize', 'ssb-icon-xs')}<span>大窗</span></button>
                        <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-float-min-btn" title="收起为迷你书签浮球">${iconSvg('minus', 'ssb-icon-xs')}</button>
                        <button type="button" class="ssb-btn ssb-btn-sm ssb-btn-danger" id="ssb-float-close-btn" title="关闭悬浮窗">${iconSvg('close', 'ssb-icon-xs')}</button>
                    </div>
                </div>
                <div class="ssb-float-toolbar">
                    <div style="display:flex;gap:4px;align-items:center;">
                        <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-float-mode-btn">${iconSvg('scroll', 'ssb-icon-xs')}<span>滚动</span></button>
                        <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-float-btn-autoscroll">${iconSvg('play', 'ssb-icon-xs')}<span>自动阅读</span></button>
                        <span id="ssb-float-pager-btns" style="display:none;gap:3px;">
                            <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-float-page-prev">${iconSvg('chevronLeft', 'ssb-icon-xs')}</button>
                            <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-float-page-next">${iconSvg('chevronRight', 'ssb-icon-xs')}</button>
                        </span>
                    </div>
                    <div style="display:flex;gap:5px;align-items:center;">
                        <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-float-size-cycle" title="快捷切换小/中/大尺寸（也可拖右下角自由缩放）">尺寸</button>
                        <span style="font-size:10.5px;color:var(--ssb-text-muted);" id="ssb-float-opacity-val">96%</span>
                        <input type="range" id="ssb-float-opacity" min="0.40" max="1" step="0.01" value="0.96" title="调节悬浮窗不透明度（最右为 100% 纯不透明）" style="width:54px;accent-color:var(--ssb-accent);" />
                    </div>
                </div>
                <div class="ssb-float-body" id="ssb-float-body"></div>
                <div class="ssb-float-footer">
                    <div style="display:flex;gap:4px;">
                        <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-float-prev-story">${iconSvg('chevronLeft', 'ssb-icon-xs')}<span>上一篇</span></button>
                        <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-float-next-story"><span>下一篇</span>${iconSvg('chevronRight', 'ssb-icon-xs')}</button>
                    </div>
                    <span id="ssb-float-progress-label">进度 0%</span>
                </div>
                <div class="ssb-float-resizer" title="拖拽缩放窗口大小"></div>
            </div>
        `);
        const $miniPill = $(`
            <div id="ssb-float-mini-pill" class="ssb-theme-scope" title="点击恢复悬浮阅读窗（可拖动）">
                <span id="ssb-float-mini-text" style="display:inline-flex;align-items:center;gap:5px;">${iconSvg('book', 'ssb-icon-xs')}<span>悬浮阅读</span></span>
            </div>
        `);
        $('body').append($floatWin, $miniPill);
        setupFloatingWindowInteractions($floatWin, $miniPill);

        // 3. 18 款材质日夜主题网格
        const lightThemesHtml = THEMES.filter((t) => t.mode === 'light')
            .map(
                (t) => `
                <div class="ssb-theme-swatch" data-theme-id="${t.id}" style="background:${t.bg};color:${t.fg};">
                    <span class="ssb-swatch-dot" style="background:${t.bg};box-shadow:inset 0 0 0 4px ${t.accent};"></span>
                    <div class="ssb-swatch-info">
                        <span>${t.name}</span>
                        <span class="ssb-swatch-tag">${t.sub}</span>
                    </div>
                </div>`
            )
            .join('');

        const darkThemesHtml = THEMES.filter((t) => t.mode === 'dark')
            .map(
                (t) => `
                <div class="ssb-theme-swatch" data-theme-id="${t.id}" style="background:${t.bg};color:${t.fg};">
                    <span class="ssb-swatch-dot" style="background:${t.bg};box-shadow:inset 0 0 0 4px ${t.accent};"></span>
                    <div class="ssb-swatch-info">
                        <span>${t.name}</span>
                        <span class="ssb-swatch-tag">${t.sub}</span>
                    </div>
                </div>`
            )
            .join('');

        const exportFormatsHtml = EXPORT_FORMATS.map(
            (f) => `
            <button type="button" class="ssb-format-opt" data-fmt="${f.id}">
                <div class="ssb-format-name">${f.name}</div>
                <div class="ssb-format-desc">${f.desc}</div>
            </button>`
        ).join('');

        // 4. 主模态窗口
        const $overlay = $(`
            <div id="ssb-modal-overlay">
                <div id="ssb-modal" class="ssb-theme-scope" data-theme="follow-st" data-style="follow-st" data-mode="dark">
                    <div class="ssb-header">
                        <div class="ssb-title-wrap">
                            <span class="ssb-brand-seal">藏</span>
                            <span class="ssb-brand">番外录</span>
                        </div>
                        <div class="ssb-header-actions">
                            <button type="button" class="ssb-btn ssb-header-cap-btn" id="ssb-modal-capture-switch" title="自动抓取：已关闭（点击开启）">
                                <span class="ssb-capture-dot"></span>
                                <span class="ssb-cap-short">抓取</span>
                            </button>
                            <button type="button" class="ssb-btn" id="ssb-appearance-btn" title="主题材质与排版设置">${iconSvg('palette')}</button>
                            <button type="button" class="ssb-btn" id="ssb-daynight-btn" title="切换日间/夜间模式">${iconSvg('sun')}</button>
                            <button type="button" class="ssb-btn" id="ssb-header-float-btn" title="切为悬浮小窗阅读">${iconSvg('float')}</button>
                            <button type="button" class="ssb-close-btn" id="ssb-close-modal" title="关闭">${iconSvg('close')}</button>
                        </div>
                    </div>

                    <!-- 浮层 1：主题材质 & 排版翻页分离抽屉 -->
                    <div class="ssb-subsheet-backdrop" id="ssb-appearance-backdrop">
                        <div class="ssb-subsheet-card ssb-appearance-card">
                            <div class="ssb-subsheet-head">
                                <div class="ssb-app-tab-bar" id="ssb-app-tab-bar">
                                    <button type="button" class="ssb-app-tab-btn active" data-app-tab="theme">主题材质</button>
                                    <button type="button" class="ssb-app-tab-btn" data-app-tab="layout">排版与翻页</button>
                                </div>
                                <button type="button" class="ssb-btn ssb-btn-sm ssb-btn-primary" id="ssb-pop-close-btn">完成</button>
                            </div>

                            <!-- 分区 A：主题（仅修改材质、背景颜色与强调色） -->
                            <div class="ssb-app-pane active" id="ssb-app-pane-theme">
                                <div class="ssb-pop-section">
                                    <div class="ssb-follow-st-card" id="ssb-follow-st-card">
                                        <div class="ssb-follow-st-left">
                                            <span class="ssb-swatch-dot" id="ssb-follow-st-dot" style="background:#211c17;box-shadow:inset 0 0 0 4px #cdb39b;"></span>
                                            <div>
                                                <div class="ssb-follow-st-title">跟随酒馆当前主题配色</div>
                                                <div class="ssb-follow-st-sub">实时采样同步酒馆明暗底色</div>
                                            </div>
                                        </div>
                                        <span class="ssb-badge-soft" id="ssb-follow-st-status">使用中</span>
                                    </div>
                                </div>

                                <div class="ssb-pop-section">
                                    <div class="ssb-pop-label"><span style="display:inline-flex;align-items:center;gap:5px;">${iconSvg('sun', 'ssb-icon-xs')} 日间材质（7 款）</span></div>
                                    <div class="ssb-theme-grid">${lightThemesHtml}</div>
                                </div>

                                <div class="ssb-pop-section">
                                    <div class="ssb-pop-label"><span style="display:inline-flex;align-items:center;gap:5px;">${iconSvg('moon', 'ssb-icon-xs')} 夜间材质（7 款）</span></div>
                                    <div class="ssb-theme-grid">${darkThemesHtml}</div>
                                </div>

                                <div class="ssb-pop-section">
                                    <div class="ssb-pop-label">
                                        <span>背景颜色</span>
                                        <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-reset-theme-bg">恢复默认</button>
                                    </div>
                                    <div class="ssb-preset-dots" id="ssb-bg-preset-row"></div>
                                </div>

                                <div class="ssb-pop-section">
                                    <div class="ssb-pop-label">
                                        <span>强调色（边框与文字自动协调）</span>
                                        <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-reset-accent">恢复默认</button>
                                    </div>
                                    <div class="ssb-preset-dots" id="ssb-accent-preset-row"></div>
                                </div>
                            </div>

                            <!-- 分区 B：排版与翻页（仅修改翻页、字体、行距、字号、间距、宽度、导出、防双倍空格、模型字数与自定义阅读配色） -->
                            <div class="ssb-app-pane" id="ssb-app-pane-layout">
                                <div class="ssb-pop-section">
                                    <div class="ssb-pop-label"><span>翻页模式</span></div>
                                    <div class="ssb-seg-group ssb-seg-3">
                                        <button type="button" class="ssb-seg-btn ssb-readmode-btn" data-rmode="scroll">上下滚动</button>
                                        <button type="button" class="ssb-seg-btn ssb-readmode-btn" data-rmode="paged">左右翻页</button>
                                        <button type="button" class="ssb-seg-btn ssb-readmode-btn" data-rmode="sim-paged">仿真翻页</button>
                                    </div>
                                </div>

                                <div class="ssb-pop-section">
                                    <div class="ssb-pop-label"><span>阅读字体</span></div>
                                    <div class="ssb-seg-group">
                                        <button type="button" class="ssb-seg-btn ssb-font-btn" data-font="follow">跟随酒馆</button>
                                        <button type="button" class="ssb-seg-btn ssb-font-btn" data-font="serif">宋体书卷</button>
                                        <button type="button" class="ssb-seg-btn ssb-font-btn" data-font="kaiti">楷体手书</button>
                                        <button type="button" class="ssb-seg-btn ssb-font-btn" data-font="sans">现代黑体</button>
                                    </div>
                                </div>

                                <div class="ssb-pop-section">
                                    <div class="ssb-pop-label"><span>字号大小</span><span id="ssb-val-fontsize">16px</span></div>
                                    <input class="ssb-range" type="range" id="ssb-opt-fontsize" min="13" max="24" step="1" value="16" />
                                </div>

                                <div class="ssb-pop-section">
                                    <div class="ssb-pop-label"><span>行距</span><span id="ssb-val-lineheight">1.90</span></div>
                                    <input class="ssb-range" type="range" id="ssb-opt-lineheight" min="1.4" max="2.4" step="0.05" value="1.9" />
                                </div>

                                <div class="ssb-pop-section">
                                    <div class="ssb-pop-label"><span>段落间距</span><span id="ssb-val-paragap">14px</span></div>
                                    <input class="ssb-range" type="range" id="ssb-opt-paragap" min="4" max="28" step="2" value="14" />
                                </div>

                                <div class="ssb-pop-section">
                                    <div class="ssb-pop-label"><span>段落宽度</span><span id="ssb-val-width">720px</span></div>
                                    <input class="ssb-range" type="range" id="ssb-opt-width" min="480" max="1200" step="20" value="720" />
                                </div>

                                <div class="ssb-pop-section">
                                    <label class="ssb-custom-color-row">
                                        <span>防双倍空格（段首自动两字符缩进）</span>
                                        <input type="checkbox" class="ssb-switch-input" id="ssb-opt-indent" checked />
                                    </label>
                                    <label class="ssb-custom-color-row">
                                        <span>显示执笔模型与字数铭牌</span>
                                        <input type="checkbox" class="ssb-switch-input" id="ssb-opt-colophon" checked />
                                    </label>
                                    <div class="ssb-custom-color-row">
                                        <label style="display:inline-flex;align-items:center;gap:8px;cursor:pointer;">
                                            <input type="checkbox" class="ssb-switch-input" id="ssb-opt-custom-color" />
                                            <span>自定义阅读纸色 / 字色</span>
                                        </label>
                                        <div class="ssb-color-pickers">
                                            <input type="color" id="ssb-opt-custom-bg" title="阅读纸张颜色" value="#1b1817" />
                                            <input type="color" id="ssb-opt-custom-text" title="阅读字体颜色" value="#e8e2da" />
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- 浮层 2：导出文档面板 -->
                    <div class="ssb-subsheet-backdrop" id="ssb-export-backdrop">
                        <div class="ssb-subsheet-card">
                            <div class="ssb-subsheet-head">
                                <span class="ssb-subsheet-title" id="ssb-export-sheet-title">导出文档</span>
                                <button type="button" class="ssb-close-btn" id="ssb-export-close">${iconSvg('close')}</button>
                            </div>
                            <div class="ssb-pop-section" id="ssb-exp-story-picker-sec" style="display:none;">
                                <details class="ssb-exp-picker-details" open>
                                    <summary class="ssb-exp-picker-summary">
                                        <span>选择篇目 · 从早到晚</span>
                                        <span class="ssb-badge-soft" id="ssb-exp-selected-summary">已选 0 / 0 卷</span>
                                    </summary>
                                    <div class="ssb-tool-row" style="margin:8px 0 6px;">
                                        <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-exp-sel-all">全选</button>
                                        <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-exp-sel-none">取消全选</button>
                                        <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-exp-sel-invert">反选</button>
                                    </div>
                                    <div class="ssb-exp-story-list" id="ssb-exp-story-list"></div>
                                </details>
                            </div>
                            <div class="ssb-pop-section">
                                <div class="ssb-pop-label"><span>选择文档格式</span></div>
                                <div class="ssb-export-grid">${exportFormatsHtml}</div>
                            </div>
                            <div class="ssb-pop-section">
                                <label class="ssb-custom-color-row">
                                    <span>包含番外提示词指令</span>
                                    <input type="checkbox" class="ssb-switch-input" id="ssb-exp-opt-prompt" checked />
                                </label>
                                <label class="ssb-custom-color-row">
                                    <span>剔除正则折叠 / 隐藏的内容</span>
                                    <input type="checkbox" class="ssb-switch-input" id="ssb-exp-opt-clean" />
                                </label>
                                <label class="ssb-custom-color-row">
                                    <span>保留正则卡片内容</span>
                                    <input type="checkbox" class="ssb-switch-input" id="ssb-exp-opt-keep-render" checked />
                                </label>
                            </div>
                            <div class="ssb-pop-section">
                                <label class="ssb-custom-color-row">
                                    <span>沿用当前阅读配色（关闭时跟随系统）</span>
                                    <input type="checkbox" class="ssb-switch-input" id="ssb-exp-opt-palette" />
                                </label>
                                <div class="ssb-data-note" id="ssb-exp-info"></div>
                                <div class="ssb-data-note" id="ssb-exp-status" role="status"></div>
                            </div>
                            <div class="ssb-export-actions">
                                <button type="button" class="ssb-btn ssb-btn-primary" id="ssb-exp-btn-download">${iconSvg('download')}<span>下载文档到本地</span></button>
                                <button type="button" class="ssb-btn" id="ssb-exp-btn-share">${iconSvg('upload')}<span>手机系统分享 / 存至文件</span></button>
                                <div class="ssb-tool-row">
                                    <button type="button" class="ssb-btn ssb-flex-1" id="ssb-exp-btn-dataurl">WebView 兼容下载</button>
                                    <button type="button" class="ssb-btn ssb-flex-1" id="ssb-exp-btn-copy">复制全文</button>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- 浮层 3：备份恢复 & 安卓/iOS 番外录双向互通面板 -->
                    <div class="ssb-subsheet-backdrop" id="ssb-restore-backdrop">
                        <div class="ssb-subsheet-card ssb-wide-subsheet">
                            <div class="ssb-subsheet-head">
                                <span class="ssb-subsheet-title">数据管理</span>
                                <button type="button" class="ssb-close-btn" id="ssb-restore-close">${iconSvg('close')}</button>
                            </div>

                            <div class="ssb-pop-section" id="ssb-sync-panel">
                                <div class="ssb-account-row">
                                    <strong id="ssb-sync-account"></strong>
                                    <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-refresh">刷新</button>
                                    <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-repair">检查并修复目录</button>
                                </div>
                                <div class="ssb-sync-counts">
                                    <div>服务端藏书<strong id="ssb-server-count">读取中</strong></div>
                                    <div>本机旧藏<strong id="ssb-legacy-count">读取中</strong></div>
                                </div>
                                <div id="ssb-sync-status" role="status"></div>
                                <div id="ssb-sync-message" role="status" aria-live="polite"></div>
                                <a id="ssb-previous-backup" style="display:none">下载恢复前的配置与草稿（关闭前保存）</a>
                                <a id="ssb-save-again" style="display:none">未弹出下载？点此保存刚生成的文件</a>
                                <div id="ssb-pending-zone" style="display:none">
                                    <div class="ssb-tool-row">
                                        <strong id="ssb-pending-count"></strong>
                                        <button type="button" class="ssb-btn ssb-btn-primary ssb-btn-sm" id="ssb-retry">重试待存</button>
                                        <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-pending-export">导出待存</button>
                                    </div>
                                    <div id="ssb-pending-list"></div>
                                </div>
                            </div>
                            <details class="ssb-pop-section d-old" id="ssb-data-locations">
                                <summary>数据保存位置 <span class="d-fold-label"></span></summary>
                                <div id="ssb-location-map"></div>
                                <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-copy-locations">复制位置清单</button>
                            </details>
                            <details class="ssb-pop-section d-old" id="ssb-legacy-section">
                                <summary>旧版迁移 <span class="d-fold-label"></span></summary>
                                <div class="ssb-data-note">在原 APK 和原酒馆地址操作。先导出旧藏，核对账户后再合并。中断可续迁，原件始终保留。</div>
                                <div class="ssb-tool-row">
                                    <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-old-preview">查看旧藏</button>
                                    <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-old-export">导出旧藏 JSON</button>
                                    <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-old-copy">复制旧藏</button>
                                    <button type="button" class="ssb-btn ssb-btn-sm ssb-btn-primary" id="ssb-migrate">合并 / 续迁</button>
                                </div>
                            </details>
                            <div class="ssb-pop-section">
                                <div class="ssb-pop-label"><span>备份位置</span><span>仅影响 JSON 备份</span></div>
                                <div class="ssb-bk-targets" role="group" aria-label="备份位置">
                                    <button type="button" class="ssb-btn" id="ssb-bk-local" aria-pressed="true">本机目录</button>
                                    <button type="button" class="ssb-btn" id="ssb-bk-account" aria-pressed="false">酒馆账户</button>
                                </div>
                                <div class="ssb-bk-path">
                                    <span id="ssb-bk-path"></span>
                                    <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-bk-dir">选择目录</button>
                                    <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-bk-forget">移除位置</button>
                                    <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-bk-manage" aria-expanded="false" aria-controls="ssb-bk-files">管理备份</button>
                                </div>
                                <div class="ssb-data-note" id="ssb-bk-info" role="status"></div>
                                <div id="ssb-bk-files" hidden></div>
                                <div class="ssb-data-note">完整 JSON 含正文、指令、阅读记录和本机草稿，请妥善保管。</div>
                                <div class="ssb-tool-row">
                                    <button type="button" class="ssb-btn ssb-btn-primary ssb-flex-1" id="ssb-bk-download">${iconSvg('download')}<span>下载完整 JSON</span></button>
                                    <button type="button" class="ssb-btn" id="ssb-bk-save-as">完整另存为</button>
                                    <button type="button" class="ssb-btn" id="ssb-bk-select">选择内容导出</button>
                                    <button type="button" class="ssb-btn ssb-flex-1" id="ssb-bk-copy-json">${iconSvg('copy')}<span>复制完整 JSON</span></button>
                                </div>
                            </div>

                            <div class="ssb-pop-section">
                                <div class="ssb-pop-label"><span>安卓 / iOS 独立版互通</span></div>
                                <div class="ssb-export-tip">
                                    自动转换全部番外、阅读进度、角色书架、通用/专项模板与正则规则为移动端 <code>FanwaiLu</code> 标准备份格式，手机 App 点击「恢复备份」即可直接导入。
                                </div>
                                <div class="ssb-tool-row">
                                    <button type="button" class="ssb-btn ssb-btn-soft ssb-flex-1" id="ssb-bk-export-mobile">${iconSvg('smartphone')}<span>导出互通包</span></button>
                                    <button type="button" class="ssb-btn ssb-flex-1" id="ssb-bk-copy-mobile">${iconSvg('copy')}<span>复制互通 JSON</span></button>
                                </div>
                            </div>

                            <div class="ssb-pop-section">
                                <div class="ssb-pop-label"><span>导入恢复 · 支持旧版及 FanwaiLu</span></div>
                                <label class="ssb-data-option"><input type="checkbox" id="ssb-restore-settings" checked />合并指令、模板、标签和正则</label>
                                <label class="ssb-data-option"><input type="checkbox" id="ssb-restore-options" />恢复偏好、本机历史并替换组合台草稿</label>
                                <label class="ssb-data-option"><input type="checkbox" id="ssb-restore-deleted" />恢复备份中匹配的已删除篇目</label>
                                <label class="ssb-data-option"><input type="checkbox" id="ssb-restore-skip" />跳过酒馆已有编号（包括已删除记录）</label>
                                <label class="ssb-data-option"><input type="checkbox" id="ssb-preflight" />仅校验并选择要导入的内容</label>
                                <button type="button" class="ssb-btn" id="ssb-bk-pick-file">${iconSvg('folder')}<span>选择备份文件 (.json) 导入合并</span></button>
                                <input type="file" id="ssb-backup-file-input" accept=".json,application/json,text/plain,*/*" style="display:none;" />
                                <textarea class="ssb-textarea" id="ssb-bk-paste-input" rows="4" placeholder="或直接在此粘贴来自酒馆版 / 安卓版 / iOS版的备份 JSON 文本…"></textarea>
                                <button type="button" class="ssb-btn ssb-btn-primary" id="ssb-bk-paste-import">预览并合并</button>
                            </div>
                            <fieldset class="ssb-pop-section" id="ssb-bk-choices" hidden></fieldset>
                        </div>
                    </div>

                    <!-- 浮层 4：自定义分类分组与标签管理 -->
                    <div class="ssb-subsheet-backdrop" id="ssb-catmgr-backdrop">
                        <div class="ssb-subsheet-card ssb-wide-subsheet">
                            <div class="ssb-subsheet-head">
                                <span class="ssb-subsheet-title">管理分类维度与自定义类型</span>
                                <button type="button" class="ssb-close-btn" id="ssb-catmgr-close">${iconSvg('close')}</button>
                            </div>
                            <div class="ssb-tool-row">
                                <input class="ssb-input ssb-flex-1" id="ssb-new-cat-name" placeholder="新建自定义维度分组名称（如：CP组合 / 时间线 / 设定集）" />
                                <button type="button" class="ssb-btn ssb-btn-primary" id="ssb-new-cat-btn">+ 新建分组维度</button>
                            </div>
                            <div id="ssb-catmgr-body" style="display:flex;flex-direction:column;gap:10px;"></div>
                        </div>
                    </div>

                    <!-- 浮层 5：为单篇或批量番外多选打标签 -->
                    <div class="ssb-subsheet-backdrop" id="ssb-tagging-backdrop">
                        <div class="ssb-subsheet-card">
                            <div class="ssb-subsheet-head">
                                <span class="ssb-subsheet-title" id="ssb-tagging-title">设置分类标签</span>
                                <div style="display:flex;align-items:center;gap:6px;">
                                    <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-tagging-open-catmgr">管理分类</button>
                                    <button type="button" class="ssb-btn ssb-btn-sm ssb-btn-primary" id="ssb-tagging-close">完成</button>
                                </div>
                            </div>
                            <div id="ssb-tagging-body" style="display:flex;flex-direction:column;gap:12px;"></div>
                        </div>
                    </div>

                    <!-- 浮层 6：新建/编辑通用模板 -->
                    <div class="ssb-subsheet-backdrop" id="ssb-tpl-backdrop">
                        <div class="ssb-subsheet-card">
                            <div class="ssb-subsheet-head">
                                <span class="ssb-subsheet-title" id="ssb-tpl-modal-title">新建番外通用模板</span>
                                <button type="button" class="ssb-close-btn" id="ssb-tpl-close">${iconSvg('close')}</button>
                            </div>
                            <div class="ssb-pop-section">
                                <label class="ssb-form-label">模板名称</label>
                                <input class="ssb-input" id="ssb-tpl-title-input" placeholder="例如：日常番外 / 古风信笺 / 角色独白" />
                            </div>
                            <div class="ssb-pop-section">
                                <div class="ssb-pop-label"><span>模板正文（点击快捷插入占位符）</span></div>
                                <div class="ssb-var-chips">
                                    <span class="ssb-var-chip" data-var="{{char}}">+ {{char}} 角色名</span>
                                    <span class="ssb-var-chip" data-var="{{user}}">+ {{user}} 用户名</span>
                                    <span class="ssb-var-chip" data-var="{{cursor}}">+ {{cursor}} 光标定位</span>
                                </div>
                                <input class="ssb-input" id="ssb-tpl-tags" placeholder="标签，用逗号分隔" aria-label="模板标签" />
                                <textarea class="ssb-textarea" id="ssb-tpl-content-input" rows="7" placeholder="输入通用番外指令框架..."></textarea>
                            </div>
                            <div class="ssb-tool-row">
                                <button type="button" class="ssb-btn ssb-btn-primary ssb-flex-1" id="ssb-tpl-save-btn">保存通用模板</button>
                                <button type="button" class="ssb-btn" id="ssb-tpl-cancel-btn">取消</button>
                            </div>
                        </div>
                    </div>

                    <!-- 浮层 7：指令集导出 / 导入面板 -->
                    <div class="ssb-subsheet-backdrop" id="ssb-prompts-io-backdrop">
                        <div class="ssb-subsheet-card">
                            <div class="ssb-subsheet-head">
                                <span class="ssb-subsheet-title">导出 / 导入番外指令集</span>
                                <button type="button" class="ssb-close-btn" id="ssb-prompts-io-close">${iconSvg('close')}</button>
                            </div>
                            <div class="ssb-pop-section">
                                <div class="ssb-pop-label"><span>导出范围与格式</span></div>
                                <div class="ssb-tool-row">
                                    <select class="ssb-select ssb-flex-1" id="ssb-pio-scope" data-picker-title="选择导出指令范围">
                                        <option value="all">全部（通用模板 + 专项指令 + 拼装积木）</option>
                                        <option value="templates">仅番外通用模板</option>
                                        <option value="prompts">仅专项提示词指令</option>
                                    </select>
                                    <select class="ssb-select ssb-flex-1" id="ssb-pio-format" data-picker-title="选择导出文件格式">
                                        <option value="json">互通 JSON (.json)</option>
                                        <option value="md">精美分享手册 (.md)</option>
                                        <option value="txt">纯文本 (.txt)</option>
                                    </select>
                                </div>
                                <div class="ssb-tool-row">
                                    <button type="button" class="ssb-btn ssb-btn-primary ssb-flex-1" id="ssb-pio-download">${iconSvg('download')}<span>导出指令文件</span></button>
                                    <button type="button" class="ssb-btn ssb-flex-1" id="ssb-pio-copy">${iconSvg('copy')}<span>复制导出内容</span></button>
                                </div>
                            </div>
                            <div class="ssb-pop-section">
                                <div class="ssb-pop-label"><span>导入指令集 JSON（支持他人分享或安卓/iOS版模板）</span></div>
                                <button type="button" class="ssb-btn" id="ssb-pio-pick-file">${iconSvg('folder')}<span>选择指令 .json 文件导入</span></button>
                                <input type="file" id="ssb-pio-file-input" accept=".json,application/json,text/plain,*/*" style="display:none;" />
                                <textarea class="ssb-textarea" id="ssb-pio-paste-input" rows="4" placeholder="或直接粘贴指令 JSON 文本…"></textarea>
                                <button type="button" class="ssb-btn ssb-btn-primary" id="ssb-pio-paste-btn">解析并导入指令</button>
                            </div>
                        </div>
                    </div>

                    <!-- 浮层 8：导入 / 导出正则 JSON -->
                    <div class="ssb-subsheet-backdrop" id="ssb-rx-import-backdrop">
                        <div class="ssb-subsheet-card">
                            <div class="ssb-subsheet-head">
                                <span class="ssb-subsheet-title">导入 / 导出正则 JSON</span>
                                <button type="button" class="ssb-close-btn" id="ssb-rx-import-close">${iconSvg('close')}</button>
                            </div>
                            <div class="ssb-export-tip">
                                兼容 <b>酒馆原生正则扩展</b> 与 <b>移动端番外录</b> 导出的 <code>.json</code>，可导入至当前所选分组或自动新建分组。
                            </div>
                            <div class="ssb-pop-section">
                                <label class="ssb-form-label">导入时放入新分组名称（留空则归入当前查看分组）</label>
                                <input class="ssb-input" id="ssb-rx-import-newgrp" placeholder="可选：例如 古风状态栏组" />
                            </div>
                            <div class="ssb-tool-row">
                                <button type="button" class="ssb-btn ssb-btn-primary ssb-flex-1" id="ssb-rx-pick-file">选择正则 .json 文件</button>
                                <button type="button" class="ssb-btn ssb-flex-1" id="ssb-rx-export-json">导出当前分组/全部正则</button>
                                <input type="file" id="ssb-rx-file-input" accept=".json,application/json,text/plain,*/*" style="display:none;" />
                            </div>
                            <div class="ssb-pop-section">
                                <textarea class="ssb-textarea" id="ssb-rx-paste-input" rows="5" placeholder='或直接粘贴酒馆正则 JSON 内容…'></textarea>
                                <button type="button" class="ssb-btn ssb-btn-primary" id="ssb-rx-paste-import-btn">解析并导入正则</button>
                            </div>
                        </div>
                    </div>

                    <!-- 浮层 9：通用底部圆角抽屉选择器 -->
                    <div class="ssb-picker-backdrop" id="ssb-picker-backdrop">
                        <div class="ssb-picker-card" role="dialog" aria-modal="true" aria-labelledby="ssb-picker-title">
                            <div class="ssb-picker-handle"></div>
                            <div class="ssb-picker-head">
                                <span class="ssb-picker-title" id="ssb-picker-title">选择选项</span>
                                <button type="button" class="ssb-close-btn" aria-label="关闭" id="ssb-picker-close">${iconSvg('close')}</button>
                            </div>
                            <div class="ssb-picker-list" id="ssb-picker-list"></div>
                        </div>
                    </div>

                    <!-- 浮层 10：编辑页可选可编辑正则去水/精简抽屉 -->
                    <div class="ssb-subsheet-backdrop" id="ssb-rx-clean-backdrop">
                        <div class="ssb-subsheet-card">
                            <div class="ssb-subsheet-head">
                                <span class="ssb-subsheet-title">按正则精简 / 去水（支持编辑）</span>
                                <button type="button" class="ssb-close-btn" id="ssb-rx-clean-close">${iconSvg('close')}</button>
                            </div>
                            <div class="ssb-tool-row" style="margin-bottom:8px;">
                                <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-rx-clean-all">全选</button>
                                <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-rx-clean-none">取消</button>
                                <button type="button" class="ssb-btn ssb-btn-sm ssb-btn-soft" id="ssb-rx-clean-add-temp">+ 临时规则</button>
                                <button type="button" class="ssb-btn ssb-btn-sm ssb-btn-primary" id="ssb-rx-clean-apply" style="margin-left:auto;">执行去水</button>
                            </div>
                            <div id="ssb-rx-clean-body" style="display:flex;flex-direction:column;gap:10px;max-height:50vh;overflow-y:auto;"></div>
                            <label class="ssb-custom-color-row" style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--ssb-border);">
                                <span style="font-size:12px;">将本次编辑或新增的规则同步保存回正则库</span>
                                <input type="checkbox" class="ssb-switch-input" id="ssb-rx-clean-sync-lib" />
                            </label>
                        </div>
                    </div>

                    <!-- 浮层 11：组合台前段/后段约束积木管理抽屉 -->
                    <div class="ssb-subsheet-backdrop" id="ssb-comp-blocks-backdrop">
                        <div class="ssb-subsheet-card">
                            <div class="ssb-subsheet-head">
                                <span class="ssb-subsheet-title" id="ssb-comp-blocks-title">约束积木管理</span>
                                <div style="display:inline-flex;gap:6px;">
                                    <button type="button" class="ssb-btn ssb-btn-sm ssb-btn-soft" id="ssb-comp-blocks-add">+ 新增积木</button>
                                    <button type="button" class="ssb-close-btn" id="ssb-comp-blocks-close">${iconSvg('close')}</button>
                                </div>
                            </div>
                            <div id="ssb-comp-blocks-body" style="display:flex;flex-direction:column;gap:8px;max-height:55vh;overflow-y:auto;"></div>
                        </div>
                    </div>

                    <!-- 浮层 12：正则分组管理抽屉 -->
                    <div class="ssb-subsheet-backdrop" id="ssb-rx-groups-backdrop">
                        <div class="ssb-subsheet-card">
                            <div class="ssb-subsheet-head">
                                <span class="ssb-subsheet-title">正则分组管理</span>
                                <div style="display:inline-flex;gap:6px;">
                                    <button type="button" class="ssb-btn ssb-btn-sm ssb-btn-soft" id="ssb-rx-groups-add">+ 新建分组</button>
                                    <button type="button" class="ssb-close-btn" id="ssb-rx-groups-close">${iconSvg('close')}</button>
                                </div>
                            </div>
                            <div id="ssb-rx-groups-body" style="display:flex;flex-direction:column;gap:8px;max-height:55vh;overflow-y:auto;"></div>
                        </div>
                    </div>

                    <!-- 浮层 10：目录与书签抽屉 -->
                    <div class="ssb-subsheet-backdrop" id="ssb-toc-backdrop">
                        <div class="ssb-subsheet-card">
                            <div class="ssb-subsheet-head">
                                <span class="ssb-subsheet-title">目录与书签</span>
                                <button type="button" class="ssb-close-btn" id="ssb-toc-close">${iconSvg('close')}</button>
                            </div>
                            <div class="ssb-seg-group" style="margin-bottom:10px;">
                                <button type="button" class="ssb-seg-btn ssb-toc-tab-btn" data-toc-tab="bookmarks">本卷书签</button>
                                <button type="button" class="ssb-seg-btn ssb-toc-tab-btn" data-toc-tab="chapters">全部目录</button>
                            </div>
                            <div id="ssb-toc-body" style="max-height:56vh;overflow-y:auto;display:flex;flex-direction:column;gap:8px;"></div>
                        </div>
                    </div>

                    <!-- 浮层 11：全局通用多行文本放大编辑浮层 -->
                    <div class="ssb-subsheet-backdrop" id="ssb-expand-editor-backdrop">
                        <div class="ssb-subsheet-card ssb-expand-editor-card">
                            <div class="ssb-subsheet-head">
                                <div class="ssb-exp-ed-title-wrap">
                                    <span class="ssb-subsheet-title" id="ssb-exp-ed-title">放大编辑</span>
                                    <span class="ssb-exp-ed-count" id="ssb-exp-ed-count">0 字</span>
                                </div>
                                <button type="button" class="ssb-close-btn" id="ssb-exp-ed-close">${iconSvg('close')}</button>
                            </div>
                            <textarea class="ssb-exp-ed-textarea" id="ssb-exp-ed-textarea" placeholder="在此宽敞输入内容..."></textarea>
                            <div class="ssb-exp-ed-foot">
                                <span class="ssb-exp-ed-hint">Ctrl / Cmd + Enter 快捷保存 · Esc 取消</span>
                                <div style="display:flex;align-items:center;gap:8px;">
                                    <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-exp-ed-cancel">取消</button>
                                    <button type="button" class="ssb-btn ssb-btn-sm ssb-btn-primary" id="ssb-exp-ed-save">${iconSvg('check', 'ssb-icon-xs')}<span>完成保存</span></button>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="ssb-body">
                        <!-- 模块一：藏书阁与阅读器 -->
                        <div class="ssb-panel active" id="ssb-panel-stories">
                            <aside class="ssb-sidebar">
                                <div class="ssb-sidebar-tools">
                                    <div class="ssb-shelf-search-row">
                                        <div class="ssb-multifilter-wrap" style="flex-shrink:0;">
                                            <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-filter-trigger" title="标签筛选与分类管理">${iconSvg('tag', 'ssb-icon-xs')}</button>
                                        </div>
                                        <input type="search" class="ssb-input" id="ssb-search-input" aria-label="搜索番外" />
                                        <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-full-text" title="也在正文和指令中查找，需要读取尚未匹配的篇目" aria-pressed="false">全文</button>
                                    </div>
                                    <div class="ssb-active-filters" id="ssb-active-filters" style="display:none;width:100%;"></div>
                                </div>

                                <div class="ssb-batch-bar" id="ssb-batch-bar" style="display:none;">
                                    <span id="ssb-batch-count">已选 0 卷</span>
                                    <div style="display:flex;gap:5px;flex-wrap:wrap;">
                                        <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-batch-all">全选</button>
                                        <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-batch-read">已读状态</button>
                                        <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-batch-tag">批量标签</button>
                                        <button type="button" class="ssb-btn ssb-btn-sm ssb-btn-primary" id="ssb-batch-export">批量导出</button>
                                        <button type="button" class="ssb-btn ssb-btn-sm ssb-btn-danger" id="ssb-batch-del">批量删除</button>
                                    </div>
                                </div>

                                <div class="ssb-sidebar-scroll">
                                    <div class="ssb-eink-ornament"><span>—</span><span>✦</span><span>藏书阁</span><span>✦</span><span>—</span></div>
                                    <button type="button" class="ssb-btn" id="ssb-storage-hint" style="display:none"></button>
                                    <div class="ssb-list" id="ssb-story-list"></div>
                                </div>
                            </aside>
                            <section class="ssb-reader" id="ssb-story-reader"></section>
                        </div>

                        <!-- 模块二：通用模板 + 三段式指令组合器 + 专项指令库 -->
                        <div class="ssb-panel" id="ssb-panel-prompts">
                            <div class="ssb-prompts-column">
                                <div class="ssb-prompts-top-bar">
                                    <input type="search" id="ssb-prompt-query" class="ssb-input" placeholder="搜索指令与模板" aria-label="搜索标题、正文和标签">
                                    <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-prompt-filter">标签</button>
                                    <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-toggle-tpl-deck" aria-expanded="false" aria-controls="ssb-tpl-deck-panel">模板</button>
                                    <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-prompt-options-btn" aria-expanded="false" aria-controls="ssb-prompt-options">选项</button>
                                </div>
                                <div id="ssb-prompt-options" hidden>
                                    <div class="ssb-tpl-opts-row">
                                        <div class="ssb-mini-seg" title="填入酒馆聊天框的方式">
                                            <button type="button" class="ssb-tpl-mode-btn active" data-mode="replace">覆盖</button>
                                            <button type="button" class="ssb-tpl-mode-btn" data-mode="append">追加</button>
                                        </div>
                                        <label class="ssb-inline-check is-checked">
                                            <input type="checkbox" id="ssb-tpl-opt-autocap" checked />
                                            <span>自动开抓取</span>
                                        </label>
                                        <label class="ssb-inline-check is-checked">
                                            <input type="checkbox" id="ssb-tpl-opt-vars" checked />
                                            <span>替换变量</span>
                                        </label>
                                        <label class="ssb-inline-check"><input type="checkbox" id="ssb-tpl-opt-confirm" />覆盖前确认</label>
                                        <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-open-prompts-io">导入导出指令集</button>
                                    </div>
                                </div>
                                <div class="ssb-template-deck ssb-deck-collapsible" id="ssb-tpl-deck-panel" style="display:none;">
                                    <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-tpl-add-btn">+ 新建模板</button>
                                    <div id="ssb-template-grid-wrap"></div>
                                </div>

                                <!-- 下方主体：移动端单列堆叠，桌面端左右双栏独立滚动 -->
                                <div class="ssb-comp-float-backdrop" id="ssb-comp-float-backdrop"></div>
                                <div class="ssb-prompts-workspace">
                                    <!-- 三段式指令组合拼装台（参考图 3 容器布局，支持放大悬浮窗） -->
                                    <div class="ssb-composer-section">
                                        <div class="ssb-deck-bar" id="ssb-comp-drag-handle">
                                            <div class="ssb-deck-title-group ssb-comp-title-group">
                                                <h3 class="ssb-deck-title">${iconSvg('layers')}<span>组合台</span></h3>
                                            </div>
                                            <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-comp-float-btn" title="放大为悬浮窗舒适编辑">${iconSvg('maximize', 'ssb-icon-xs')}<span>放大编辑</span></button>
                                        </div>
                                        <div class="ssb-composer-grid">
                                            <div class="ssb-composer-slot">
                                                <div class="ssb-slot-head">
                                                    <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
                                                        <input type="checkbox" class="ssb-switch-input" id="ssb-comp-chk-prefix" checked />
                                                        <span>前段约束</span>
                                                    </label>
                                                    <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-comp-save-prefix">存为新积木</button>
                                                </div>
                                                <div class="ssb-slot-chips" id="ssb-comp-prefix-chips"></div>
                                                <textarea class="ssb-textarea" id="ssb-comp-prefix-text" rows="3" placeholder="输入前段系统声明（如：不计入主线、禁状态栏、锁定视角）..."></textarea>
                                            </div>

                                            <div class="ssb-composer-slot">
                                                <div class="ssb-slot-head">
                                                    <span>内容</span>
                                                </div>
                                                <select class="ssb-select" id="ssb-comp-core-picker" data-picker-title="从已有模板 / 指令载入正文"></select>
                                                <textarea class="ssb-textarea" id="ssb-comp-core-text" rows="3" placeholder="输入本次番外具体情境设定（支持 {{char}}、{{user}}、{{cursor}}）..."></textarea>
                                                <div id="ssb-comp-core-var-preview" style="display:none;font-size:11px;color:var(--ssb-text-muted);line-height:1.5;"></div>
                                            </div>

                                            <div class="ssb-composer-slot">
                                                <div class="ssb-slot-head">
                                                    <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
                                                        <input type="checkbox" class="ssb-switch-input" id="ssb-comp-chk-suffix" checked />
                                                        <span>后段约束</span>
                                                    </label>
                                                    <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-comp-save-suffix">存为新积木</button>
                                                </div>
                                                <div class="ssb-slot-chips" id="ssb-comp-suffix-chips"></div>
                                                <textarea class="ssb-textarea" id="ssb-comp-suffix-text" rows="3" placeholder="输入后段要求（如：文风笔触、目标字数、结尾留白、禁OOC选项）..."></textarea>
                                            </div>
                                        </div>
                                        <div class="ssb-comp-actions">
                                            <button type="button" class="ssb-btn ssb-btn-soft" id="ssb-comp-save-prompt">${iconSvg('save')}<span>另存为指令</span></button>
                                            <button type="button" class="ssb-btn ssb-btn-primary" id="ssb-comp-fill-btn">${iconSvg('send')}<span>组合并填入</span></button>
                                        </div>
                                    </div>

                                    <div class="ssb-split-layout">
                                        <div id="v-pbar"></div>
                                        <div class="ssb-right-cards" id="ssb-prompt-cards"></div>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <!-- 模块三：正则分组与 HTML 隔离渲染 -->
                        <div class="ssb-panel" id="ssb-panel-regex">
                            <div class="ssb-split-layout">
                                <div class="ssb-left-form">
                                    <div class="ssb-sync-st-banner">
                                        <label for="ssb-opt-st-native-render">
                                            <span>联动酒馆原生正则与状态栏</span>
                                            <input type="checkbox" class="ssb-switch-input" id="ssb-opt-st-native-render" checked />
                                        </label>
                                        <div class="ssb-sync-st-desc">
                                            自动复用酒馆已启用的全局/预设/角色卡正则，并通过 <b>Shadow DOM 样式隔离</b> 渲染多行 HTML 状态卡与代码块。
                                        </div>
                                    </div>

                                    <div class="ssb-rx-top-actions">
                                        <button type="button" class="ssb-btn ssb-btn-sm ssb-btn-primary" id="v-rxedit" aria-expanded="false">新建规则 / 测试</button>
                                        <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-rx-open-import">导入导出</button>
                                        <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-rx-options" aria-expanded="false">管理</button>
                                    </div>
                                    <div class="ssb-tool-row" id="ssb-rx-admin" hidden>
                                        <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-rx-grp-add-btn">新建分组</button>
                                        <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-rx-restore-defaults">补齐默认</button>
                                        <button type="button" class="ssb-btn ssb-btn-sm ssb-btn-danger" id="ssb-rx-clear-all-btn">清空规则</button>
                                    </div>
                                    <div class="ssb-rx-new-card">
                                        <div class="ssb-form-label" style="font-weight:700;color:var(--ssb-text);">新建 / 编辑正则</div>
                                        <div class="ssb-tool-row">
                                            <div class="ssb-flex-1">
                                                <label class="ssb-form-label">名称</label>
                                                <input class="ssb-input" id="ssb-rx-name" placeholder="例如：古风信笺卡" />
                                            </div>
                                            <div class="ssb-flex-1">
                                                <label class="ssb-form-label">分组</label>
                                                <select class="ssb-select" id="ssb-rx-group-select" data-picker-title="选择归属正则分组"></select>
                                            </div>
                                        </div>

                                        <input class="ssb-input" id="v-rxtags" placeholder="规则标签，逗号分隔" aria-label="规则标签" />
                                        <label class="ssb-form-label">查找正则表达式（Find Regex）</label>
                                        <textarea class="ssb-textarea" id="ssb-rx-pattern" rows="2" placeholder="例如：<letter title=&quot;(.*?)&quot;>([\\s\\S]*?)</letter>"></textarea>

                                        <div id="ssb-rx-replace-group" style="display:flex;flex-direction:column;gap:6px;">
                                            <label class="ssb-form-label">替换为（Replace With，支持 $1、$& 与 {{match}}；留空在隐藏模式下即移除）</label>
                                            <textarea class="ssb-textarea" id="ssb-rx-replace" rows="3" placeholder="填写替换文本或 HTML 模板，留空则移除匹配内容..."></textarea>
                                        </div>

                                        <div class="ssb-tool-row">
                                            <div class="ssb-flex-1">
                                                <label class="ssb-form-label">修饰符（Flags）</label>
                                                <input class="ssb-input" id="ssb-rx-flags" value="gi" />
                                            </div>
                                            <div class="ssb-flex-1">
                                                <label class="ssb-form-label">处理方式</label>
                                                <select class="ssb-select" id="ssb-rx-mode" data-picker-title="选择正则处理方式">
                                                    <option value="fold">折叠显示（可展开）</option>
                                                    <option value="render">HTML 隔离渲染</option>
                                                    <option value="hide">隐藏 / 文本替换</option>
                                                </select>
                                            </div>
                                        </div>

                                        <details class="ssb-rx-test-fold">
                                            <summary>修剪掉的字符串（Trim Strings，可选）</summary>
                                            <textarea class="ssb-textarea" id="ssb-rx-trim" rows="2" style="margin-top:6px;" placeholder="每行填写一个在替换前从匹配结果中剔除的字符串（与酒馆原生 Trim Strings 一致）..."></textarea>
                                        </details>

                                        <div class="ssb-tool-row">
                                            <button type="button" class="ssb-btn ssb-btn-primary ssb-flex-1" id="ssb-rx-save-btn">保存规则</button>
                                            <button type="button" class="ssb-btn" id="ssb-rx-cancel-btn" style="display:none;">取消编辑</button>
                                        </div>

                                        <details class="ssb-rx-test-fold">
                                            <summary>即时测试预览</summary>
                                            <div class="ssb-regex-test-box">
                                                <textarea class="ssb-textarea" id="ssb-rx-test-input" rows="2" placeholder="粘贴测试文本…"></textarea>
                                                <button type="button" class="ssb-btn ssb-btn-sm" id="ssb-rx-test-btn">运行测试</button>
                                                <div class="ssb-test-result" id="ssb-rx-test-output">等待测试…</div>
                                                <div class="ssb-test-render-preview mes_text" id="ssb-rx-test-preview" style="display:none;"></div>
                                            </div>
                                        </details>
                                    </div>
                                </div>

                                <div class="ssb-right-cards">
                                    <input type="search" class="ssb-input" id="ssb-rx-query" placeholder="搜索正则规则" aria-label="搜索名称、标签、分组或表达式" title="搜索名称、标签、分组或表达式">
                                    <div class="ssb-rx-group-tabs" id="ssb-rx-group-tabs"></div>
                                    <div id="ssb-regex-cards" style="display:flex;flex-direction:column;gap:10px;"></div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- 底部居中悬浮导航舱 -->
                    <div class="ssb-tabs">
                        <div class="ssb-tabs-dock">
                            <div class="ssb-tab active" data-tab="stories">${iconSvg('book')}<span>藏书阁</span></div>
                            <div class="ssb-tab" data-tab="prompts">${iconSvg('layers')}<span>指令台</span></div>
                            <div class="ssb-tab" data-tab="regex">${iconSvg('sparkles')}<span>正则渲染</span></div>
                        </div>
                    </div>
                </div>
            </div>
        `);

        $('body').append($overlay);
        setupWorkspace();

        // =====================================================================
        // 事件绑定区
        // =====================================================================
        $('#ssb-close-modal').on('click', closeModal);
        $overlay.on('click', (e) => {
            if (e.target === $overlay[0]) closeModal();
        });

        // 同步浏览器硬件全屏退出事件
        $(document)
            .off('fullscreenchange.ssbFs')
            .on('fullscreenchange.ssbFs', () => {
                if (state.desktopFsMode === 'native' && !document.fullscreenElement) {
                    setDesktopReaderFullscreen('web', { syncNative: false });
                }
            });

        // 全局多行文本框放大编辑事件与自动挂载监听
        $('#ssb-modal').on('click', '.ssb-ta-expand-btn', function (e) {
            e.preventDefault();
            e.stopPropagation();
            const ta = $(this).siblings('textarea.ssb-textarea')[0];
            if (ta) openExpandEditor(ta);
        });
        $('#ssb-exp-ed-textarea')
            .on('input', function () {
                $('#ssb-exp-ed-count').text(`${($(this).val() || '').length} 字`);
            })
            .on('keydown', (e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault();
                    closeExpandEditor(true);
                } else if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    closeExpandEditor(false);
                }
            });
        $('#ssb-exp-ed-save').on('click', () => closeExpandEditor(true));
        $('#ssb-exp-ed-cancel, #ssb-exp-ed-close').on('click', () => closeExpandEditor(false));
        $('#ssb-expand-editor-backdrop').on('click', (e) => {
            if (e.target === e.currentTarget) closeExpandEditor(false);
        });

        const modalRootEl = document.getElementById('ssb-modal');
        if (modalRootEl && typeof MutationObserver === 'function') {
            const taObserver = new MutationObserver(() => scheduleEnhanceExpandableTextareas());
            taObserver.observe(modalRootEl, { childList: true, subtree: true });
        }
        enhanceExpandableTextareas(modalRootEl);

        // 组合台放大/悬浮窗切换与拖拽
        $('#ssb-comp-float-btn').on('click', (e) => {
            e.stopPropagation();
            setComposerFloating(!state.composerFloating);
        });
        $('#ssb-comp-float-backdrop').on('click', () => {
            if (state.composerFloating) setComposerFloating(false);
        });
        $('#ssb-comp-drag-handle').on('mousedown', (e) => {
            if (!state.composerFloating || workspace.active) return;
            if ($(e.target).closest('button, input, textarea, select').length) return;
            const compEl = document.querySelector('#ssb-panel-prompts .ssb-composer-section');
            if (!compEl) return;
            const rect = compEl.getBoundingClientRect();
            const startX = e.clientX;
            const startY = e.clientY;
            const origLeft = rect.left;
            const origTop = rect.top;
            compEl.style.left = `${origLeft}px`;
            compEl.style.top = `${origTop}px`;
            compEl.style.transform = 'none';
            const onMove = (mv) => {
                const nx = Math.max(8, Math.min(window.innerWidth - 120, origLeft + (mv.clientX - startX)));
                const ny = Math.max(8, Math.min(window.innerHeight - 80, origTop + (mv.clientY - startY)));
                compEl.style.left = `${nx}px`;
                compEl.style.top = `${ny}px`;
            };
            const onUp = () => {
                document.removeEventListener('mousemove', onMove);
                document.removeEventListener('mouseup', onUp);
            };
            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onUp);
        });

        // 键盘快捷键：Esc 优先退出子抽屉/组合台悬浮/桌面阅读全屏，其次关闭插件；左右方向键翻页
        $(document).on('keydown.ssbPager', (e) => {
            if (e.originalEvent?.isComposing || $('#ssb-modal dialog[open]').length || (workspace.active && !e.target.closest?.('#ssb-modal'))) return;
            if (e.key === 'Escape' && $('#ssb-modal-overlay').hasClass('open')) {
                if (state.composerFloating) {
                    e.preventDefault();
                    setComposerFloating(false);
                    return;
                }
                if (state.desktopFullscreen) {
                    e.preventDefault();
                    setDesktopReaderFullscreen('none');
                    return;
                }
                e.preventDefault();
                closeModal();
                return;
            }

            const tag = (e.target?.tagName || '').toUpperCase();
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
            const app = getSettings().appearance;
            if (app.readingMode !== 'paged' && app.readingMode !== 'sim-paged') return;

            const modalOpen = $('#ssb-modal-overlay').hasClass('open') && state.activeTab === 'stories';
            const floatOpen = state.floatReader.open && !state.floatReader.minimized;
            if ((!modalOpen && !floatOpen) || topPanel()) return;

            if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
                const p = modalOpen ? state.pagedState : state.floatPagedState;
                if (typeof p.goDelta === 'function') {
                    e.preventDefault();
                    p.goDelta(-1);
                }
            } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
                const p = modalOpen ? state.pagedState : state.floatPagedState;
                if (typeof p.goDelta === 'function') {
                    e.preventDefault();
                    p.goDelta(1);
                }
            }
        });

        // 顶栏按钮与悬浮窗交互（防冒泡，兼容手机端与 ST-Ctrl）
        $('#ssb-header-float-btn').on('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            setWorkspace(!workspace.active);
        });
        $('#ssb-toc-close').on('click', () => $('#ssb-toc-backdrop').removeClass('open'));
        $('#ssb-toc-backdrop').on('click', (e) => {
            if (e.target === e.currentTarget) $('#ssb-toc-backdrop').removeClass('open');
        });
        $('.ssb-toc-tab-btn').on('click', function () {
            state.tocTab = $(this).data('toc-tab');
            const cur = details.get(state.selectedStoryId);
            if (cur) renderTocBookmarksSheet(cur);
        });
        $('#ssb-toc-op-edit').on('click', () => {
            $('#ssb-toc-backdrop').removeClass('open');
            stopAutoScroll();
            state.editingStory = true;
            renderStoriesPanel();
        });
        $('#ssb-toc-op-copy').on('click', async () => {
            const cur = state.stories.find((s) => s.id === state.selectedStoryId);
            if (!cur) return;
            const full = details.get(cur.id);
            if (!full) return tell('正文尚未加载，请稍后重试');
            const ok = await copyText(getProcessedBody(full, Boolean(getSettings().appearance.exportCleanFolded)));
            notify(ok ? 'success' : 'error', ok ? '已复制正文到剪贴板' : '复制失败');
        });
        $('#ssb-toc-op-export').on('click', () => {
            const cur = state.stories.find((s) => s.id === state.selectedStoryId);
            if (!cur) return;
            $('#ssb-toc-backdrop').removeClass('open');
            openExportSheet('single', cur);
        });
        $('#ssb-toc-op-del').on('click', () => {
            const cur = state.stories.find((s) => s.id === state.selectedStoryId);
            if (!cur) return;
            $('#ssb-toc-backdrop').removeClass('open');
            deleteStoryDirectly(cur);
        });
        $('#ssb-float-expand-modal').on('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const sid = state.floatReader.storyId;
            closeFloatingReader();
            if (sid) {
                state.selectedStoryId = sid;
                state.hallReadingOpen = true;
            }
            openModal('stories');
        });
        $('#ssb-float-min-btn').on('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            minimizeFloatingReader();
        });
        $('#ssb-float-close-btn').on('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            closeFloatingReader();
        });
        let floatSizePresetIdx = 1;
        $('#ssb-float-size-cycle').on('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const winEl = document.getElementById('ssb-float-reader');
            if (!winEl) return;
            const presets = [
                { label: '小', w: Math.round(Math.min(300, window.innerWidth * 0.78)), h: Math.round(window.innerHeight * 0.36) },
                { label: '中', w: Math.round(Math.min(420, window.innerWidth * 0.92)), h: Math.round(window.innerHeight * 0.56) },
                { label: '大', w: Math.round(Math.min(540, window.innerWidth * 0.96)), h: Math.round(window.innerHeight * 0.78) },
            ];
            floatSizePresetIdx = (floatSizePresetIdx + 1) % presets.length;
            const p = presets[floatSizePresetIdx];
            winEl.dataset.userDragged = '1';
            winEl.style.width = `${p.w}px`;
            winEl.style.height = `${p.h}px`;
            clampFloatWindowBounds(winEl);
            notify('info', `悬浮窗尺寸：${p.label}`);
        });
        $('.ssb-app-tab-btn').on('click', function () {
            switchAppearanceTab($(this).data('app-tab'));
        });

        $('.ssb-export-clean-mode-btn').on('click', function () {
            const cleanFlag = String($(this).data('clean')) === '1';
            getSettings().appearance.exportCleanFolded = cleanFlag;
            saveGlobalSettings();
            applyAppearance();
        });

        $('#ssb-float-mode-btn').on('click', () => {
            stopAutoScroll();
            const app = getSettings().appearance;
            const order = ['scroll', 'paged', 'sim-paged'];
            app.readingMode = order[(order.indexOf(app.readingMode || 'scroll') + 1) % order.length];
            saveGlobalSettings();
            applyAppearance();
            renderFloatingReader();
        });
        $('#ssb-float-btn-autoscroll').on('click', () => {
            if (state.autoScroll.active) stopAutoScroll();
            else startAutoScroll('float');
        });
        $('#ssb-float-opacity').on('input', function () {
            const val = Number($(this).val());
            const app = getSettings().appearance;
            app.floatOpacity = val;
            applyFloatBackdropOpacity(document.getElementById('ssb-float-reader'), app);
            saveGlobalSettings();
        });
        $('#ssb-toggle-tpl-deck').on('click', function () {
            const $deck = $('#ssb-tpl-deck-panel');
            const open = !$deck.is(':visible');
            promptView.snapshot();
            $deck.css('display', open ? 'flex' : 'none');
            $(this).toggleClass('ssb-btn-soft', open).attr('aria-expanded', String(open));
        });
        $('#ssb-float-prev-story, #ssb-float-next-story').on('click', function () {
            const isNext = this.id === 'ssb-float-next-story';
            const id = state.floatReader.storyId;
            const neighbors = adjacentStories(readerList(id), id);
            const target = isNext ? neighbors.next : neighbors.previous;
            if (!target) return notify('info', isNext ? '已是最后一篇' : '已是第一篇');
            stopAutoScroll();
            state.floatReader.storyId = target.id;
            renderFloatingReader();
        });

        $('#ssb-daynight-btn').on('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleDayNight();
        });

        $('#ssb-appearance-btn, #ssb-shelf-theme-badge').on('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            applyAppearance();
            switchAppearanceTab('theme');
            $('#ssb-appearance-backdrop').addClass('open');
        });
        $('#ssb-pop-close-btn').on('click', () => $('#ssb-appearance-backdrop').removeClass('open'));
        $('#ssb-appearance-backdrop').on('click', (e) => {
            if (e.target === e.currentTarget) $('#ssb-appearance-backdrop').removeClass('open');
        });

        // 通用底部圆角抽屉选择器事件绑定
        $('#ssb-modal').on('click', '.ssb-picker-trigger', function (e) {
            e.preventDefault();
            e.stopPropagation();
            const forId = $(this).attr('data-picker-for');
            if (forId) openCustomPicker($(`#${forId}`));
        });
        $('#ssb-picker-close').on('click', closeCustomPicker);
        $('#ssb-picker-backdrop').on('keydown', e => {
            if (e.key !== 'Tab') return;
            const buttons = e.currentTarget.querySelectorAll('button:not(:disabled)');
            const first = buttons[0], last = buttons[buttons.length - 1];
            if (e.target === (e.shiftKey ? first : last)) {
                e.preventDefault();
                (e.shiftKey ? last : first).focus();
            }
        });
        $('#ssb-picker-backdrop').on('click', (e) => {
            if (e.target === e.currentTarget) closeCustomPicker();
        });

        $('#ssb-modal-capture-switch').on('click', () => setCaptureEnabled(!state.captureEnabled));

        // 书架视图模式切换（书封书架网格 / 分栏目录）
        // 外观调节事件
        $('#ssb-follow-st-card').on('click', () => {
            const cfg = getSettings();
            const stMesEl = document.querySelector('#chat .mes_text') || document.body;
            const stStyle = getComputedStyle(stMesEl);
            const stFontSize = Math.round(parseFloat(stStyle.fontSize) || 16);
            const stLineHeightRaw = parseFloat(stStyle.lineHeight);
            const stLineHeight =
                Number.isFinite(stLineHeightRaw) && stFontSize > 0
                    ? Math.max(1.4, Math.min(2.4, Number((stLineHeightRaw / stFontSize).toFixed(2))))
                    : 1.85;

            cfg.appearance.return34 = null;
            cfg.appearance.theme = 'follow-st';
            cfg.appearance.fontFamily = 'follow';
            cfg.appearance.fontSize = Math.max(13, Math.min(24, stFontSize));
            cfg.appearance.lineHeight = stLineHeight;
            cfg.appearance.useCustomColors = false;
            cfg.appearance.customThemeBg = '';
            cfg.appearance.customAccent = '';
            saveGlobalSettings();
            applyAppearance();
            notify('success', '已同步酒馆当前主题配色与排版格式');
        });

        $('.ssb-theme-swatch').on('click', function () {
            const cfg = getSettings();
            const themeId = $(this).data('theme-id');
            const meta = THEMES.find((t) => t.id === themeId);
            cfg.appearance.theme = themeId;
            if (meta?.mode === 'dark') cfg.appearance.lastDarkTheme = themeId;
            if (meta?.mode === 'light') cfg.appearance.lastLightTheme = themeId;
            cfg.appearance.useCustomColors = false;
            cfg.appearance.customThemeBg = '';
            cfg.appearance.customAccent = '';
            saveGlobalSettings();
            applyAppearance();
        });

        // 柔和背景预设色点 & 自定义强调色点 / 取色器
        $('#ssb-bg-preset-row').on('click', '[data-preset-bg]', function () {
            const cfg = getSettings();
            cfg.appearance.customThemeBg = $(this).attr('data-preset-bg') || '';
            saveGlobalSettings();
            applyAppearance();
        });
        $('#ssb-bg-preset-row').on('input', '#ssb-opt-theme-bg-picker', function () {
            const cfg = getSettings();
            cfg.appearance.customThemeBg = $(this).val();
            saveGlobalSettings();
            applyAppearance();
        });
        $('#ssb-reset-theme-bg').on('click', () => {
            const cfg = getSettings();
            cfg.appearance.customThemeBg = '';
            saveGlobalSettings();
            applyAppearance();
            notify('info', '已恢复主题默认背景色');
        });

        $('#ssb-accent-preset-row').on('click', '[data-preset-accent]', function () {
            const cfg = getSettings();
            cfg.appearance.customAccent = $(this).attr('data-preset-accent') || '';
            saveGlobalSettings();
            applyAppearance();
        });
        $('#ssb-accent-preset-row').on('input', '#ssb-opt-custom-accent', function () {
            const cfg = getSettings();
            cfg.appearance.customAccent = $(this).val();
            saveGlobalSettings();
            applyAppearance();
        });
        $('#ssb-reset-accent').on('click', () => {
            const cfg = getSettings();
            cfg.appearance.customAccent = '';
            saveGlobalSettings();
            applyAppearance();
            notify('info', '已恢复主题默认强调色');
        });

        $('.ssb-readmode-btn').on('click', function () {
            stopAutoScroll();
            const cfg = getSettings();
            cfg.appearance.readingMode = $(this).data('rmode');
            saveGlobalSettings();
            applyAppearance();
            if (state.activeTab === 'stories') renderStoriesPanel();
            if (state.floatReader.open) renderFloatingReader();
        });

        $('#ssb-opt-fontsize').on('input', function () {
            getSettings().appearance.fontSize = Number($(this).val());
            saveGlobalSettings();
            applyAppearance();
        });
        $('#ssb-opt-lineheight').on('input', function () {
            getSettings().appearance.lineHeight = Number($(this).val());
            saveGlobalSettings();
            applyAppearance();
        });
        $('#ssb-opt-paragap').on('input', function () {
            getSettings().appearance.paragraphGap = Number($(this).val());
            saveGlobalSettings();
            applyAppearance();
        });
        $('#ssb-opt-width').on('input', function () {
            const app = getSettings().appearance;
            app.sheetMaxWidth = Number($(this).val());
            saveGlobalSettings();
            applyAppearance();
            if (app.readingMode === 'paged' || app.readingMode === 'sim-paged') {
                requestAnimationFrame(() => {
                    if (typeof state.pagedState?.recalc === 'function') {
                        state.pagedState.recalc();
                    } else if (state.activeTab === 'stories') {
                        renderStoriesPanel();
                    }
                });
            }
        });
        $('.ssb-font-btn').on('click', function () {
            getSettings().appearance.fontFamily = $(this).data('font');
            saveGlobalSettings();
            applyAppearance();
        });
        $('#ssb-opt-indent').on('change', function () {
            getSettings().appearance.paragraphIndent = $(this).is(':checked');
            saveGlobalSettings();
            applyAppearance();
        });
        $('#ssb-opt-colophon').on('change', function () {
            getSettings().appearance.showModelColophon = $(this).is(':checked');
            saveGlobalSettings();
            if (state.activeTab === 'stories') renderStoriesPanel();
        });
        $('#ssb-opt-export-clean').on('change', function () {
            getSettings().appearance.exportCleanFolded = $(this).is(':checked');
            saveGlobalSettings();
        });
        $('#ssb-opt-custom-color').on('change', function () {
            getSettings().appearance.useCustomColors = $(this).is(':checked');
            saveGlobalSettings();
            applyAppearance();
        });
        $('#ssb-opt-custom-bg').on('input', function () {
            const app = getSettings().appearance;
            app.customBg = $(this).val();
            app.useCustomColors = true;
            saveGlobalSettings();
            applyAppearance();
        });
        $('#ssb-opt-custom-text').on('input', function () {
            const app = getSettings().appearance;
            app.customText = $(this).val();
            app.useCustomColors = true;
            saveGlobalSettings();
            applyAppearance();
        });

        // 书架筛选、批量操作与自定义分类管理
        $('#ssb-filter-trigger').on('click', openShelfFilters);
        $('#ssb-search-input').on('input compositionend', function (event) {
            if (event.originalEvent?.isComposing || state.searchQuery === this.value) return;
            state.searchQuery = this.value;
            searchBodies();
            renderStoriesPanel({ shelfOnly: true });
        });
        $('#ssb-full-text').on('click', () => {
            const app = getSettings().appearance;
            app.fullTextSearch = !app.fullTextSearch;
            saveGlobalSettings();
            searchBodies();
            renderStoriesPanel({ shelfOnly: true });
        });
        $('#ssb-batch-all').on('click', () => {
            const curList = getFilteredStories();
            if (curList.every(s => state.batchSelectedIds.has(s.id))) {
                curList.forEach(s => state.batchSelectedIds.delete(s.id));
            } else {
                curList.forEach((s) => state.batchSelectedIds.add(s.id));
            }
            renderStoriesPanel();
        });
        $('#ssb-batch-read').on('click', batchReadDialog);
        $('#ssb-batch-tag').on('click', () => {
            if (!state.batchSelectedIds.size) return notify('warning', '请先勾选番外');
            openStoryTaggingModal(Array.from(state.batchSelectedIds));
        });
        $('#ssb-batch-export').on('click', () => {
            const chosen = state.stories.filter((s) => state.batchSelectedIds.has(s.id));
            if (!chosen.length) return notify('warning', '请先勾选要导出的番外');
            openExportSheet('batch', null, readingOrder(chosen));
        });
        $('#ssb-batch-del').on('click', async () => {
            const count = state.batchSelectedIds.size;
            if (!count) return notify('warning', '请先勾选要删除的番外');
            if (!writable() || !confirm(`确定从各端移除选中的 ${count} 篇番外吗？服务端保留历史版本。`)) return;
            const selected = state.stories.filter(story => state.batchSelectedIds.has(story.id));
            let done = 0;
            for (const story of selected) {
                if (!await deleteOne(story)) break;
                done++;
            }
            state.batchMode = state.batchSelectedIds.size > 0;
            notify(done === count ? 'success' : 'warning', `已删除 ${done} / ${count} 篇，未完成的篇目仍保留勾选`);
            renderAll();
        });

        $('#ssb-tagging-open-catmgr').on('click', () => {
            $('#ssb-tagging-backdrop').removeClass('open');
            openCategoryManagerModal();
        });
        $('#ssb-open-catmgr').on('click', openCategoryManagerModal);
        $('#ssb-catmgr-close').on('click', () => $('#ssb-catmgr-backdrop').removeClass('open'));
        $('#ssb-catmgr-backdrop').on('click', (e) => {
            if (e.target === e.currentTarget) $('#ssb-catmgr-backdrop').removeClass('open');
        });
        $('#ssb-new-cat-btn').on('click', () => {
            const name = $('#ssb-new-cat-name').val().trim();
            if (!name) return notify('warning', '请输入新分组名称');
            const cfg = getSettings();
            if (cfg.tagCategories.some((c) => c.name === name)) {
                return notify('warning', '该分组名称已存在');
            }
            cfg.tagCategories.push({
                id: `custom_${Date.now().toString(36)}`,
                name,
                icon: '🏷',
                builtin: false,
                options: [],
            });
            $('#ssb-new-cat-name').val('');
            saveGlobalSettings();
            renderCategoryManagerModal();
            renderStoriesPanel();
            notify('success', `已新建自定义分类维度「${name}」`);
        });

        $('#ssb-tagging-close').on('click', () => $('#ssb-tagging-backdrop').removeClass('open'));
        $('#ssb-tagging-backdrop').on('click', (e) => {
            if (e.target === e.currentTarget) $('#ssb-tagging-backdrop').removeClass('open');
        });

        // 导出文档浮层事件
        $('#ssb-export-close').on('click', closeExportSheet);
        $('#ssb-export-backdrop').on('click', (e) => {
            if (e.target === e.currentTarget) closeExportSheet();
        });
        $('.ssb-format-opt').on('click', function () {
            getSettings().appearance.exportFormat = $(this).data('fmt');
            saveGlobalSettings();
            $('.ssb-format-opt').removeClass('active');
            $(this).addClass('active');
            updateExportChoices();
        });
        $('#ssb-exp-opt-palette').on('change', function () {
            getSettings().appearance.exportKeepPalette = this.checked;
            saveGlobalSettings();
        });
        $('#ssb-exp-opt-prompt').on('change', function () {
            getSettings().appearance.exportIncludePrompt = $(this).is(':checked');
            saveGlobalSettings();
        });
        $('#ssb-exp-opt-clean').on('change', function () {
            const val = $(this).is(':checked');
            getSettings().appearance.exportCleanFolded = val;
            $('#ssb-opt-export-clean').prop('checked', val);
            saveGlobalSettings();
        });
        $('#ssb-exp-opt-keep-render').on('change', function () {
            getSettings().appearance.exportKeepRegexRender = $(this).is(':checked');
            saveGlobalSettings();
        });
        for (const action of ['download', 'share', 'dataurl', 'copy']) {
            $('#ssb-exp-btn-' + action).on('click', () => deliverReadingFile(action));
        }

        // 备份恢复 & 安卓/iOS 番外录双向互通事件
        bindDataActions();
        $('#ssb-comp-blocks-close').on('click', () => $('#ssb-comp-blocks-backdrop').removeClass('open'));
        $('#ssb-comp-blocks-backdrop').on('click', (e) => {
            if (e.target === e.currentTarget) $('#ssb-comp-blocks-backdrop').removeClass('open');
        });
        $('#ssb-rx-groups-close').on('click', () => $('#ssb-rx-groups-backdrop').removeClass('open'));
        $('#ssb-rx-groups-backdrop').on('click', (e) => {
            if (e.target === e.currentTarget) $('#ssb-rx-groups-backdrop').removeClass('open');
        });
        $('#ssb-exp-sel-all').on('click', () => {
            if (!state.exportCtx || !Array.isArray(state.exportCtx.pool)) return;
            state.exportCtx.selectedIds = new Set(state.exportCtx.pool.map((s) => s.id));
            $('#ssb-exp-story-list .ssb-exp-story-chk').prop('checked', true);
            syncExportSelectionCounters();
        });
        $('#ssb-exp-sel-none').on('click', () => {
            if (!state.exportCtx) return;
            state.exportCtx.selectedIds = new Set();
            $('#ssb-exp-story-list .ssb-exp-story-chk').prop('checked', false);
            syncExportSelectionCounters();
        });
        $('#ssb-exp-sel-invert').on('click', () => {
            if (!state.exportCtx || !Array.isArray(state.exportCtx.pool)) return;
            const nextSet = new Set();
            $('#ssb-exp-story-list .ssb-exp-story-chk').each(function () {
                this.checked = !this.checked;
                if (this.checked) nextSet.add(this.value);
            });
            state.exportCtx.selectedIds = nextSet;
            syncExportSelectionCounters();
        });
        $('#ssb-restore-close').on('click', () => {
            clearBackupLink();
            $('#ssb-restore-backdrop').removeClass('open');
        });
        $('#ssb-restore-backdrop').on('click', (e) => {
            if (e.target === e.currentTarget) $('#ssb-restore-close').click();
        });

        // 通用模板 + 三段式指令组合台 + 指令导出/导入事件
        $('#ssb-tpl-add-btn').on('click', () => openTemplateModal(null));
        $('#ssb-tpl-close, #ssb-tpl-cancel-btn').on('click', () => $('#ssb-tpl-backdrop').removeClass('open'));
        $('#ssb-tpl-backdrop').on('click', (e) => {
            if (e.target === e.currentTarget) $('#ssb-tpl-backdrop').removeClass('open');
        });
        $('.ssb-var-chip').on('click', function () {
            insertTextAtTextareaCursor($('#ssb-tpl-content-input'), $(this).data('var'));
        });
        $('#ssb-tpl-save-btn').on('click', () => {
            const title = $('#ssb-tpl-title-input').val().trim();
            const content = $('#ssb-tpl-content-input').val().trim();
            const tags = editedTags('#ssb-tpl-tags');
            if (!content) return notify('warning', '请填写模板正文');
            const cfg = getSettings();
            if (state.editingTemplateId) {
                const target = cfg.templates.find((t) => t.id === state.editingTemplateId);
                if (target) {
                    target.title = title || '未命名模板';
                    target.tags = tags;
                    target.content = content;
                }
                state.editingTemplateId = null;
                notify('success', '通用模板已更新');
            } else {
                cfg.templates.unshift({
                    id: `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                    title: title || `通用模板 #${cfg.templates.length + 1}`,
                    tags,
                    content,
                });
                notify('success', '通用模板已添加');
            }
            saveGlobalSettings();
            $('#ssb-tpl-backdrop').removeClass('open');
            renderPromptsPanel();
        });

        $('.ssb-tpl-mode-btn').on('click', function () {
            getSettings().templateOptions.mode = $(this).data('mode');
            saveGlobalSettings();
            $('.ssb-tpl-mode-btn').removeClass('active');
            $(this).addClass('active');
        });
        $('#ssb-tpl-opt-autocap').on('change', function () {
            const checked = $(this).is(':checked');
            getSettings().templateOptions.autoCapture = checked;
            $(this).closest('.ssb-inline-check').toggleClass('is-checked', checked);
            saveGlobalSettings();
        });
        $('#ssb-tpl-opt-vars').on('change', function () {
            const checked = $(this).is(':checked');
            getSettings().templateOptions.replaceVars = checked;
            $(this).closest('.ssb-inline-check').toggleClass('is-checked', checked);
            saveGlobalSettings();
        });

        // 三段式指令组合器事件
        $('#ssb-comp-chk-prefix').on('change', function () {
            getSettings().composer.enablePrefix = $(this).is(':checked');
            saveGlobalSettings();
        });
        $('#ssb-comp-chk-suffix').on('change', function () {
            getSettings().composer.enableSuffix = $(this).is(':checked');
            saveGlobalSettings();
        });
        $('#ssb-comp-prefix-text').on('input', function () {
            getSettings().composer.draftPrefix = $(this).val();
            saveGlobalSettings();
        });
        $('#ssb-comp-core-text').on('input', function () {
            getSettings().composer.draftCore = $(this).val();
            syncComposerCoreVarPreview();
            saveGlobalSettings();
        });
        $('#ssb-comp-suffix-text').on('input', function () {
            getSettings().composer.draftSuffix = $(this).val();
            saveGlobalSettings();
        });
        $('#ssb-comp-core-picker').on('change', function () {
            const val = $(this).val();
            if (!val) return;
            const cfg = getSettings();
            const rows = val.startsWith('tpl::') ? cfg.templates : cfg.prompts;
            sendToComposer(rows.find(x => x.id === val.slice(val.indexOf('::') + 2)));
        });
        $('#ssb-comp-save-prefix').on('click', () => {
            const text = $('#ssb-comp-prefix-text').val().trim();
            if (!text) return notify('warning', '请先在框内输入前段约束内容');
            const title = prompt('保存为前段约束积木 — 请输入简短名称：', '自定义前段约束');
            if (!title) return;
            getSettings().composer.prefixBlocks.push({
                id: `pfx_${Date.now().toString(36)}`,
                title: title.trim(),
                content: text,
            });
            saveGlobalSettings();
            renderComposerSection();
            notify('success', '已保存前段约束积木');
        });
        $('#ssb-comp-save-suffix').on('click', () => {
            const text = $('#ssb-comp-suffix-text').val().trim();
            if (!text) return notify('warning', '请先在框内输入后段约束内容');
            const title = prompt('保存为后段约束积木 — 请输入简短名称：', '自定义后段收束');
            if (!title) return;
            getSettings().composer.suffixBlocks.push({
                id: `sfx_${Date.now().toString(36)}`,
                title: title.trim(),
                content: text,
            });
            saveGlobalSettings();
            renderComposerSection();
            notify('success', '已保存后段约束积木');
        });
        $('#ssb-comp-fill-btn').on('click', () => {
            const composed = buildComposedPromptText();
            if (!composed.trim()) return notify('warning', '组合内容为空，请先填写或勾选积木');
            sendPromptObjectToChatInput('三段式组合指令', composed, null);
        });
        $('#ssb-comp-copy-btn').on('click', async () => {
            const composed = buildComposedPromptText();
            if (!composed.trim()) return notify('warning', '组合内容为空');
            const ok = await copyText(composed);
            notify(ok ? 'success' : 'error', ok ? '已复制完整组合指令' : '复制失败');
        });
        $('#ssb-comp-save-prompt').on('click', () => {
            const composed = buildComposedPromptText();
            if (!composed.trim()) return notify('warning', '组合内容为空');
            const title = prompt('将组合结果存入【专项指令库】— 请输入指令标题：', titlesOf(composed)[0] || `组合番外指令 #${getSettings().prompts.length + 1}`);
            if (!title) return;
            const cfg = getSettings();
            cfg.prompts.unshift({
                id: `pr_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                title: title.trim(),
                content: composed,
            });
            saveGlobalSettings();
            renderPromptsPanel();
            notify('success', '已将组合指令存入专项指令库');
        });

        // 指令集导出与导入弹窗事件
        $('#ssb-open-prompts-io').on('click', () => {
            refreshCustomPickers();
            $('#ssb-prompts-io-backdrop').addClass('open');
        });
        $('#ssb-prompts-io-close').on('click', () => $('#ssb-prompts-io-backdrop').removeClass('open'));
        $('#ssb-prompts-io-backdrop').on('click', (e) => {
            if (e.target === e.currentTarget) $('#ssb-prompts-io-backdrop').removeClass('open');
        });
        $('#ssb-pio-download').on('click', () => {
            const payload = buildPromptsExportPayload($('#ssb-pio-scope').val(), $('#ssb-pio-format').val());
            if (!payload) return notify('warning', '当前所选范围没有可导出的指令');
            triggerSmartDownloadOrShare(payload.filename, payload.content, payload.mime, '番外录指令集');
        });
        $('#ssb-pio-copy').on('click', async () => {
            const payload = buildPromptsExportPayload($('#ssb-pio-scope').val(), $('#ssb-pio-format').val());
            if (!payload) return notify('warning', '当前所选范围没有可导出的指令');
            const ok = await copyText(payload.content);
            notify(ok ? 'success' : 'error', ok ? '已复制导出指令内容' : '复制失败');
        });
        $('#ssb-pio-pick-file').on('click', () => $('#ssb-pio-file-input').click());
        $('#ssb-pio-file-input').on('change', async function () {
            const file = this.files?.[0];
            if (file) {
                try {
                    const res = importPromptsJsonText(await file.text());
                    renderPromptsPanel();
                    $('#ssb-prompts-io-backdrop').removeClass('open');
                    notify('success', `导入完成：新增 ${res.addedTpl} 条模板、${res.addedPr} 条指令`);
                } catch (err) {
                    notify('error', `指令 JSON 解析失败：${err.message}`);
                }
            }
            $(this).val('');
        });
        $('#ssb-pio-paste-btn').on('click', () => {
            const raw = $('#ssb-pio-paste-input').val().trim();
            if (!raw) return notify('warning', '请先粘贴指令 JSON');
            try {
                const res = importPromptsJsonText(raw);
                $('#ssb-pio-paste-input').val('');
                $('#ssb-prompts-io-backdrop').removeClass('open');
                renderPromptsPanel();
                notify('success', `导入完成：新增 ${res.addedTpl} 条模板、${res.addedPr} 条指令`);
            } catch (err) {
                notify('error', `指令 JSON 解析失败：${err.message}`);
            }
        });

        bindPromptControls();

        // 正则分组切换、一键清空正则、恢复默认与导入导出
        $('#ssb-opt-st-native-render').on('change', function () {
            const cfg = getSettings();
            cfg.appearance.useSTNativeRender = $(this).is(':checked');
            saveGlobalSettings();
            notify('info', cfg.appearance.useSTNativeRender ? '已开启酒馆原生正则与状态栏联动' : '已关闭酒馆原生联动');
        });

        $('#ssb-rx-grp-add-btn').on('click', () => {
            const name = prompt('新建正则分组 — 请输入分组名称（如：古风卡片组 / 现代论坛体组）：');
            if (!name || !name.trim()) return;
            const cfg = getSettings();
            const newGrp = {
                id: `grp_${Date.now().toString(36)}`,
                name: name.trim(),
                enabled: true,
            };
            cfg.regexGroups.push(newGrp);
            state.viewingRegexGroupId = newGrp.id;
            saveGlobalSettings();
            renderRegexPanel();
            notify('success', `已创建正则分组「${newGrp.name}」`);
        });

        $('#ssb-rx-grp-solo-btn').on('click', () => {
            const cfg = getSettings();
            const target = cfg.regexGroups.find((g) => g.id === state.viewingRegexGroupId);
            if (!target) return;
            cfg.regexGroups.forEach((g) => {
                g.enabled = g.id === target.id;
            });
            state.readerOverrides.clear();
            saveGlobalSettings();
            renderRegexPanel();
            notify('success', `已一键切换为独享开启：「${target.name}」`);
        });

        $('#ssb-rx-grp-del-btn').on('click', () => {
            const cfg = getSettings();
            if (cfg.regexGroups.length <= 1) return notify('warning', '至少保留一个默认正则分组');
            const target = cfg.regexGroups.find((g) => g.id === state.viewingRegexGroupId);
            if (!target) return;
            if (!confirm(`确定删除正则分组「${target.name}」及其组内规则吗？`)) return;
            cfg.regexRules = cfg.regexRules.filter((r) => r.groupId !== target.id);
            cfg.regexGroups = cfg.regexGroups.filter((g) => g.id !== target.id);
            state.viewingRegexGroupId = '__ALL__';
            saveGlobalSettings();
            renderRegexPanel();
            notify('info', `已删除分组「${target.name}」`);
        });

        // 一键清空正则
        $('#ssb-rx-clear-all-btn').on('click', () => {
            const cfg = getSettings();
            if (!cfg.regexRules.length) return notify('info', '当前正则列表已经是空的');
            if (state.viewingRegexGroupId !== '__ALL__') {
                const grp = cfg.regexGroups.find((g) => g.id === state.viewingRegexGroupId);
                const grpCount = cfg.regexRules.filter((r) => r.groupId === state.viewingRegexGroupId).length;
                if (!grpCount) return notify('info', '当前分组内没有正则规则');
                if (!confirm(`确定一键清空分组「${grp?.name || ''}」下的全部 ${grpCount} 条正则规则吗？`)) return;
                cfg.regexRules = cfg.regexRules.filter((r) => r.groupId !== state.viewingRegexGroupId);
                notify('success', `已清空分组「${grp?.name || ''}」下的正则规则`);
            } else {
                if (!confirm(`确定一键清空全部 ${cfg.regexRules.length} 条番外录独立正则规则吗？（不会影响酒馆自身的全局正则，且可随时点“恢复默认”找回内置规则）`)) return;
                cfg.regexRules = [];
                notify('success', '已一键清空全部独立正则规则');
            }
            state.editingRegexId = null;
            resetRegexForm();
            saveGlobalSettings();
            renderRegexPanel();
        });

        $('#ssb-rx-restore-defaults').on('click', () => {
            const cfg = getSettings();
            for (const dg of DEFAULT_REGEX_GROUPS) {
                if (!cfg.regexGroups.some((g) => g.id === dg.id)) cfg.regexGroups.push({ ...dg });
            }
            let restored = 0;
            for (const dr of DEFAULT_REGEX_RULES) {
                if (!cfg.regexRules.some((r) => r.pattern === dr.pattern)) {
                    cfg.regexRules.push({ ...dr });
                    restored++;
                }
            }
            saveGlobalSettings();
            renderRegexPanel();
            notify('success', restored > 0 ? `已恢复 ${restored} 条默认内置规则` : '默认内置规则均已存在');
        });

        $('#ssb-rx-open-import').on('click', () => $('#ssb-rx-import-backdrop').addClass('open'));
        $('#ssb-rx-import-close').on('click', () => $('#ssb-rx-import-backdrop').removeClass('open'));
        $('#ssb-rx-import-backdrop').on('click', (e) => {
            if (e.target === e.currentTarget) $('#ssb-rx-import-backdrop').removeClass('open');
        });
        $('#ssb-rx-pick-file').on('click', () => $('#ssb-rx-file-input').click());

        const handleRegexJsonImport = (rawText) => {
            try {
                const cfg = getSettings();
                const newGrpName = $('#ssb-rx-import-newgrp').val().trim();
                const group = newGrpName ? cfg.regexGroups.find(g => g.name === newGrpName) ||
                    { id: 'grp_' + nonce(), name: newGrpName, enabled: true } : null;
                const fallback = group?.id || (state.viewingRegexGroupId !== '__ALL__' ?
                    state.viewingRegexGroupId : cfg.regexGroups[0].id);
                const rules = parseImportedRegexRules(rawText, fallback);
                if (!rules.length) {
                    notify('warning', '未识别到有效的正则规则');
                    return false;
                }
                for (const rule of rules) {
                    if (group || !cfg.regexGroups.some(g => g.id === rule.groupId)) rule.groupId = fallback;
                    buildSafeRegex(rule.pattern, rule.flags);
                }
                const plan = planSettings(cfg, { regexGroups: group ? [group] : [], regexRules: rules },
                    ['regex'], parseImportedRegexRules, titlesOf);
                const added = plan.counts.regex;
                if (added && !confirm('新增 ' + added + ' 条正则，重复跳过 ' + (rules.length - added) +
                    ' 条。请仅导入可信规则。确认继续？')) return false;
                cfg.regexRules = plan.settings.regexRules;
                cfg.regexGroups = plan.settings.regexGroups;
                if (group) state.viewingRegexGroupId = fallback;
                $('#ssb-rx-import-newgrp').val('');
                saveGlobalSettings();
                renderRegexPanel();
                notify('success', `成功导入 ${added} 条正则规则`);
                return true;
            } catch (err) {
                notify('error', `JSON 解析失败：${err.message}`);
                return false;
            }
        };

        $('#ssb-rx-file-input').on('change', async function () {
            const file = this.files?.[0];
            if (file) {
                const ok = handleRegexJsonImport(await file.text());
                if (ok) $('#ssb-rx-import-backdrop').removeClass('open');
            }
            $(this).val('');
        });
        $('#ssb-rx-paste-import-btn').on('click', () => {
            const raw = $('#ssb-rx-paste-input').val().trim();
            if (!raw) return notify('warning', '请先粘贴 JSON 内容');
            if (handleRegexJsonImport(raw)) {
                $('#ssb-rx-paste-input').val('');
                $('#ssb-rx-import-backdrop').removeClass('open');
            }
        });
        $('#ssb-rx-clean-close').on('click', () => $('#ssb-rx-clean-backdrop').removeClass('open'));
        $('#ssb-rx-clean-backdrop').on('click', (e) => {
            if (e.target === e.currentTarget) $('#ssb-rx-clean-backdrop').removeClass('open');
        });
        $('#ssb-rx-export-json').on('click', () => {
            const cfg = getSettings();
            const list =
                state.viewingRegexGroupId === '__ALL__'
                    ? cfg.regexRules
                    : cfg.regexRules.filter((r) => r.groupId === state.viewingRegexGroupId);
            const stCompat = list.map((r) => ({
                id: r.id,
                scriptName: r.name,
                tags: tagsOf(r.tags),
                name: r.name,
                groupId: r.groupId,
                findRegex: `/${r.pattern}/${r.flags || 'gi'}`,
                pattern: r.pattern,
                flags: r.flags || 'gi',
                replaceString: r.replaceString || '',
                trimStrings: Array.isArray(r.trimStrings) ? r.trimStrings : [],
                mode: r.mode || 'fold',
                placement: [2],
                disabled: r.enabled === false,
                enabled: r.enabled !== false,
            }));
            const filename = `番外录正则_${formatNow().replace(/[: ]/g, '-')}.json`;
            triggerSmartDownloadOrShare(filename, JSON.stringify(stCompat, null, 2), 'application/json;charset=utf-8', '番外录正则规则');
        });

        $('#ssb-rx-mode').on('change', syncRegexModeFields);
        $('#ssb-rx-save-btn').on('click', () => {
            const name = $('#ssb-rx-name').val().trim() || '自定义正则规则';
            const groupId = $('#ssb-rx-group-select').val() || getSettings().regexGroups[0].id;
            const rawPattern = $('#ssb-rx-pattern').val().trim();
            const rawFlags = $('#ssb-rx-flags').val().trim() || 'gi';
            const mode = $('#ssb-rx-mode').val() || 'fold';
            const replaceString = $('#ssb-rx-replace').val();
            const trimStrings = ($('#ssb-rx-trim').val() || '')
                .split('\n')
                .map((s) => s.trim())
                .filter(Boolean);

            if (!rawPattern) return notify('warning', '请填写正则表达式');
            const { pattern, flags } = parseRegexLiteral(rawPattern, rawFlags);
            try {
                buildSafeRegex(pattern, flags);
            } catch (err) {
                return notify('error', `正则表达式语法错误：${err.message}`);
            }

            const cfg = getSettings();
            if (state.editingRegexId) {
                const target = cfg.regexRules.find((r) => r.id === state.editingRegexId);
                if (target) {
                    target.name = name;
                    target.tags = editedTags('#v-rxtags');
                    target.groupId = groupId;
                    target.pattern = pattern;
                    target.flags = flags;
                    target.mode = mode;
                    target.replaceString = replaceString;
                    target.trimStrings = trimStrings;
                }
                state.editingRegexId = null;
                notify('success', '正则规则已更新');
            } else {
                cfg.regexRules.push({
                    id: `rx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                    groupId,
                    name,
                    tags: editedTags('#v-rxtags'),
                    pattern,
                    flags,
                    mode,
                    replaceString,
                    trimStrings,
                    enabled: true,
                });
                notify('success', '正则规则已添加');
            }
            resetRegexForm();
            saveGlobalSettings();
            renderRegexPanel();
        });
        $('#ssb-rx-cancel-btn').on('click', () => {
            state.editingRegexId = null;
            resetRegexForm();
            renderRegexPanel();
        });

        $('#ssb-rx-test-btn').on('click', () => {
            const rawPattern = $('#ssb-rx-pattern').val().trim();
            const rawFlags = $('#ssb-rx-flags').val().trim() || 'gi';
            const mode = $('#ssb-rx-mode').val() || 'fold';
            const replaceString = $('#ssb-rx-replace').val();
            const sample = $('#ssb-rx-test-input').val();
            const $out = $('#ssb-rx-test-output');
            const $preview = $('#ssb-rx-test-preview');

            if (!rawPattern) {
                if (sample.trim()) {
                    $out.text('已使用当前完整隔离渲染管线预览：');
                    $preview.html(renderStoryContent(sample, true, getCtx().name2 || '')).show();
                    hydrateShadowIslands($preview[0]);
                    return;
                }
                $out.text('请填写正则表达式，或直接粘贴含 HTML/状态栏的文本测试渲染效果。');
                $preview.hide();
                return;
            }
            try {
                const { pattern, flags } = parseRegexLiteral(rawPattern, rawFlags);
                const rx = buildSafeRegex(pattern, flags);
                const matches = [...sample.matchAll(rx)].map((m) => m[0]).filter(Boolean);
                if (!matches.length) {
                    $out.text('未匹配到任何内容。');
                    $preview.hide();
                    return;
                }
                const firstPreview = matches[0].slice(0, 60).replace(/\n/g, ' ');
                $out.text(`匹配成功：共命中 ${matches.length} 处（首处：“${firstPreview}${matches[0].length > 60 ? '...' : ''}”）`);

                if (mode === 'render') {
                    const trim = ($('#ssb-rx-trim').val() || '').split('\n').map(t => t.trim()).filter(Boolean);
                    const rendered = runSingleRegexRule(sample, pattern, flags, replaceString, trim);
                    if (/<style\b/i.test(rendered)) {
                        const sid = `ssb_sh_${++state.shadowSeq}`;
                        state.pendingShadowIslands.set(sid, sanitizeRenderedHtml(rendered, true));
                        $preview.html(`<div class="ssb-shadow-host" data-ssb-shadow-id="${sid}"></div>`).show();
                        hydrateShadowIslands($preview[0]);
                    } else {
                        $preview.html(`<div class="ssb-html-island">${sanitizeRenderedHtml(rendered, true)}</div>`).show();
                    }
                } else {
                    $preview.hide();
                }
            } catch (err) {
                $out.text(`语法错误：${err.message}`);
                $preview.hide();
            }
        });

        // 主 Tab 切换
        $('.ssb-tab').on('click', function () {
            $('#cap-note').remove();
            state.editingStory = false; previewExitEditor(); state.hudVisible = true;
            stopAutoScroll();
            completion.cancel();
            promptView.leave();
            state.activeTab = $(this).data('tab');
            renderAll();
        });

        mountEntranceButtons();
        [500, 1500, 3500, 6500].forEach((ms) => setTimeout(mountEntranceButtons, ms));
        try {
            let entranceTimer = null;
            const entranceObs = new MutationObserver(() => {
                if ($('#ssb-ext-drawer').length && $('#ssb-wand-menu-item').length) return;
                clearTimeout(entranceTimer);
                entranceTimer = setTimeout(mountEntranceButtons, 200);
            });
            if (document.body) entranceObs.observe(document.body, { childList: true, subtree: true });
        } catch {}
        refreshCustomPickers();

        const onViewportResize = () => {
            fitWorkspace();
            syncVisualViewportHeight();
            const fw = document.getElementById('ssb-float-reader');
            if (fw && fw.classList.contains('open')) {
                clampFloatWindowBounds(fw);
            }
        };
        if (window.visualViewport) {
            window.visualViewport.addEventListener('resize', onViewportResize);
            window.visualViewport.addEventListener('scroll', fitWorkspace);
        }
        window.addEventListener('resize', onViewportResize);
    }

    function bindEvents() {
        const ctx = getCtx();
        const { eventSource, eventTypes } = ctx;
        if (!eventSource || !eventTypes) return;

        const onGenerated = () => {
            if (!state.captureEnabled) return;
            clearTimeout(captureTimer);
            const chat = chatKey(getCtx());
            captureTimer = setTimeout(() => {
                if (state.captureEnabled && chat === chatKey(getCtx())) captureLatestAssistantMessage(false);
            }, 140);
        };

        if (eventTypes.GENERATION_ENDED) {
            eventSource.on(eventTypes.GENERATION_ENDED, onGenerated);
        } else if (eventTypes.MESSAGE_RECEIVED) {
            eventSource.on(eventTypes.MESSAGE_RECEIVED, onGenerated);
        }

        if (eventTypes.CHAT_CHANGED) {
            eventSource.on(eventTypes.CHAT_CHANGED, () => {
                clearTimeout(captureTimer);
                clearPromptLinks();
                if (!state.editingStory && $('#ssb-modal-overlay').hasClass('open')) {
                    renderAll();
                }
            });
        }
    }

const artColors=[['#f5ded5','#c36b61','#422a39','#fff1d5'],['#20364c','#577692','#0f1b33','#fae6bc'],['#f1e7cd','#809584','#213e36','#dd8e65'],['#e4d8ec','#9279aa','#302643','#fff0d3'],['#f0d3a2','#c37b46','#5c3327','#fff2ca'],['#cae1e5','#598699','#1d3642','#fff3db']]
let v34ArtUid=0
function art(n,wide=false,colored=false){
const id='sc'+ ++v34ArtUid, W=wide?380:90, H=wide?166:120
let v=299+n*43
const rnd=()=>((v=Math.imul(v,1664525)+1013904223>>>0)/4294967296)
let [sky,mid,base,sun]=wide&&!colored?['color-mix(in srgb,var(--paper) 90%,var(--tint))','color-mix(in srgb,var(--tint) 65%,var(--paper))','color-mix(in srgb,var(--ink) 72%,var(--tint))','var(--tint)']:artColors[n%6]
const nightScene=wide&&!colored
if(nightScene){base='var(--ridge34,'+base+')';mid='var(--hills34,'+mid+')';sky='var(--sky34,'+sky+')'}
let s=`<svg class="art" aria-hidden="true" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${sky}"/><stop offset=".64" stop-color="${mid}" stop-opacity=".42"/><stop offset="1" stop-color="${sky}"/></linearGradient></defs><path fill="${sky}" d="M0 0h${W}v${H}H0z"/><path fill="url(#${id})" d="M0 0h${W}v${H}H0z"/>`
const cx=wide?307:n%2?34:60,cy=wide?40:34
if(nightScene)s+='<g class="moon34"><path fill="var(--moon34)" d="M312 20a20 20 0 1 0 15 30 17 17 0 0 1-15-30Z"/><g fill="var(--moon34)" opacity=".64"><circle cx="283" cy="15" r="1"/><circle cx="338" cy="28" r="1.2"/><circle cx="230" cy="25" r=".9"/><circle cx="273" cy="46" r="1.1"/><path d="M265 14l1 4 4 1-4 1-1 4-1-4-4-1 4-1Z"/></g></g>'
s+=`<circle class="${nightScene?'sun34':''}" cx="${cx}" cy="${cy}" r="${wide?24:15}" fill="${sun}" opacity="${wide?.8:1}"/>`
if(!wide&&n%2) for(let i=0;i<39;i++)s+=`<circle cx="${rnd()*W}" cy="${rnd()*57}" r="${rnd()*.77}" fill="${sun}"/>`
function pine(x,y,h,col){
let d='M0 0'
for(let a=1;a<=11;a++)d+=`L${(a*.022+rnd()*.1)*h} ${a*h/12}l${-a*.013*h} -1`
return `<g fill="${col}" transform="translate(${x} ${y-h})"><path d="${d}L0 ${h}Z"/><path d="${d}L0 ${h}Z" transform="scale(-1 1)"/></g>`}
for(let j=0;j<4;j++){
let pts=[],b=0
for(let x=0;x<W+2;x++){
b=b*.85+(rnd()-.5)*2.9
let y=wide?77+j*13+10*Math.sin(x*.042+j*2)+4*Math.sin(x*.11+j)+b-(j===3?Math.max(0,x-295)*.52:Math.max(0,x-290)*.27):60+j*12+10*Math.sin(x*.06+j+v%2*.05+n)+b
pts.push([x,y.toFixed(1)])}
let col=j<2?mid:base
s+=`<g opacity="${[.35,.55,.36,.66][j]}"><path fill="${col}" d="M${pts.join(' ')}V${wide?125:120}H0Z"/>`
if(j>1)for(let x=0;x<W;x+=2)if(!wide||x>295||x<202)s+=pine(x,+pts[x][1]+2,3+rnd()*(wide?10:7),col)
s+='</g>'}
if(wide){
s+=`<path d="M0 120H380V166H0Z" fill="${sky}" opacity=".8"/>`
for(let i=0;i<98;i++)s+=`<path d="M${rnd()*W} ${120+rnd()*46}h${rnd()*38}" stroke="${mid}" opacity="${rnd()*.55}" stroke-width=".8"/>`
s+=`<path fill="${base}" d="M260 135q12 3 27-1l-5 4h-17zM269 134q4-8 10 0z"/><path fill="none" stroke="${base}" d="M283 131l-6 10M281 134v-5m-2 2h5"/><path d="M302 166l19-12 34-9 25-18v39z" fill="${base}"/>`
for(let x=318;x<390;x+=4)s+=pine(x,160-(x-318)*.42,(x-316)*(.36+rnd()*.68),base)
}else{
for(let x=0;x<100;x+=4)s+=pine(x,124,Math.pow(Math.abs(42-x)/45,2)*35+7+rnd()*29,base)
if(n===0||n===3)for(let i=0;i<13;i++){let x=rnd()*33,y=8+rnd()*68;s+=`<path d="M-3 95Q1 51 ${x} ${y}" stroke="${base}" stroke-width=".8" fill="none"/>`;for(let k=0;k<6;k++)s+=`<ellipse cx="${x}" cy="${y-3}" rx="2.4" ry="4" transform="rotate(${k*60} ${x} ${y})" fill="${i%2?sun:mid}" opacity=".94"/>`}}
for(let i=0;i<4;i++)s+=`<path d="M-4-1Q-1-1 0 1Q1-2 4-2" fill="none" stroke="${base}" transform="translate(${wide?233+i*10:43+i*7} ${wide?31+Math.sin(i)*6:46+Math.sin(i)*5}) scale(${.65+rnd()*.55})"/>`
return s+'</svg>'}
    // =========================================================================
    // V3.4 UI 增强与偏好底座（正式版，已剥离离线原型 Mock）
    // =========================================================================
    const storeKey = 'SideStoryBox.V34.';
    // Layout remains per browser. Titles, role portraits, history and drafts are
    // private to the authenticated user. Read old keys only after ownership is confirmed.
    function prefKey(k) {
        if (k === 'view') return storeKey + k;
        return library.account && !library.blocked ? storeKey + 'user:' + encodeURIComponent(library.account) + ':' + k : null;
    }
    function readPref(k, fallback) {
        try {
            const key = prefKey(k);
            if (!key) return fallback;
            let value = localStorage.getItem(key);
            if (value == null && sync.legacyOwner && sync.legacyOwner === library.account) value = localStorage.getItem(storeKey + k);
            return value == null ? fallback : JSON.parse(value) ?? fallback;
        } catch {
            return fallback;
        }
    }
    function writePref(k, value) {
        try {
            const key = prefKey(k);
            if (key) localStorage.setItem(key, JSON.stringify(k === 'view' ? preserveLegacyPin(value) : value));
        } catch { /* Layout preferences can still be used in this page. */ }
    }
    // Older versions stored a book ID in the browser-wide layout key. Leave
    // that raw value untouched for its owner and never copy it to a new account.
    const { pin: legacyPin, ...prefs } = readPref('view', { compact: false, decor: true, cover: 'minimal', rail: 394, composer: 390 });
    for (const key of ['words', 'model', 'excerpt', 'progress']) prefs[key] ??= true;
    function pinnedStory() {
        const claimed = sync.legacyOwner && sync.legacyOwner === library.account;
        return readPref('pin', claimed ? legacyPin || '' : '');
    }
    function preserveLegacyPin(view) {
        return legacyPin === undefined ? view : { ...view, pin: legacyPin };
    }
    let toastTimer, selectedMark, resumeTimer;
    let v34Initialized = false;

    function tell(msg) {
        if (!$('#ssb-modal-overlay').hasClass('open')) {
            notify('info', msg);
            return;
        }
        let toast = $('#v-toast');
        if (!toast.length) toast = $('<div id="v-toast" role="status">').appendTo('#ssb-modal');
        toast.text(msg).show();
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toast.hide(), 2100);
    }

    function applyPrefs() {
        const modal = $('#ssb-modal');
        modal.toggleClass('v-tight', !!prefs.compact).css({ '--v-rail': prefs.rail + 'px', '--v-comp': prefs.composer + 'px' });
    }

    function vb(id, label, icon = '', kind = '') {
        return `<button type="button" class="ssb-btn ssb-btn-sm ${kind}" data-v="${id}" title="${escapeHtml(label)}">${icon ? iconSvg(icon, 'ssb-icon-xs') : ''}<span>${escapeHtml(label)}</span></button>`;
    }

    function topPanel() {
        const layers = document.querySelectorAll('#ssb-modal :is(#vbox, .ssb-subsheet-backdrop.open, #ssb-picker-backdrop.open)');
        let top, level = -Infinity;
        for (const layer of layers) {
            const z = Number.parseInt(getComputedStyle(layer).zIndex, 10) || 0;
            if (layer.offsetWidth && z >= level) { level = z; top = layer; }
        }
        return top;
    }

    function vbox(title, content, big = false) {
        vclose();
        const layer = $('<div id="vbox"><div class="v-pane" role="dialog" aria-modal="true" aria-labelledby="ssb-dialog-title"><div class="v-top"><strong id="ssb-dialog-title"></strong><button type="button" class="ssb-close-btn" aria-label="关闭" title="关闭" data-v="close">×</button></div><div class="v-inner"></div></div></div>').appendTo('#ssb-modal');
        layer.toggleClass('v-large', big);
        layer.find('strong').first().text(title);
        layer.find('.v-inner').html(content);
        layer.data('returnFocus', document.activeElement);
        layer.on('click', (e) => { if (e.target === layer[0]) vclose(); });
        layer.on('keydown', e => {
            if (e.key !== 'Tab' || topPanel() !== layer[0]) return;
            const buttons = layer.find('button,select,input,textarea,a[href],[tabindex]')
                .filter((_, el) => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length);
            const first = buttons[0], last = buttons[buttons.length - 1];
            if (first && document.activeElement === (e.shiftKey ? first : last)) {
                e.preventDefault();
                (e.shiftKey ? last : first).focus();
            }
        });
        layer.find('.ssb-close-btn')[0].focus({ preventScroll: true });
        return layer;
    }

    function vclose() {
        const layer = $('#vbox');
        const target = layer.data('returnFocus');
        layer.remove();
        if (target?.isConnected && target.getClientRects().length) target.focus({ preventScroll: true });
    }

    function previewReader(s, options, paged) {
        const reader = $('#ssb-story-reader');
        $('#ssb-modal').toggleClass('v-hidden', !state.hudVisible);
        const dark = $('#ssb-modal').attr('data-mode') === 'dark';
        const dnLabel = dark ? '切换到日间' : '切换到夜间';
        $('#ssb-hud-top-edit').before($('<button type="button" id="ssb-hud-daynight-btn" class="ssb-btn ssb-btn-sm">').attr({ title: dnLabel, 'aria-label': dnLabel }).html(iconSvg(dark ? 'sun' : 'moon')));
        reader.find('.ssb-reader-top-progress-track').toggleClass('off35', !!prefs.noTrack35);
        const header = reader.find('.ssb-book-header');
        if (prefs.decor && !paged) header.prepend(art(2, true)).addClass('v-land');
        $('#ssb-hud-top-tag').before(`<button type="button" class="ssb-btn ssb-btn-sm" id="ssb-hud-top-bm" title="添加书签">${iconSvg('bookmark')}</button>`);
        $('#ssb-hud-top-edit').after('<button type="button" class="ssb-btn ssb-btn-sm" id="v-read-more" title="阅读工具">•••</button>');
        $('#ssb-btn-ingest-prompt').after('<button type="button" class="ssb-btn ssb-btn-sm" id="ssb-btn-ingest-tpl">转模板</button>');
        $('#ssb-hud-theme-btn span').text('排版');
        $('#ssb-hud-theme-btn').after(`<button type="button" class="ssb-hud-nav-btn" id="ssb-btn-autoscroll">${iconSvg('play')}<span>自动阅读</span></button>`);
        $('#ssb-btn-autoscroll').on('click', () => { if (state.autoScroll.active) stopAutoScroll(); else startAutoScroll(); });
        $('#v-read-more').on('click', () => {
            const view = getSettings().appearance;
            vbox('阅读工具', `<div class="v-label">阅读方式</div><div class="v-row">${['滚动', '翻页', '仿真翻页'].map((x, j) => vb('mode' + j, x, '', view.readingMode === ['scroll', 'paged', 'sim-paged'][j] ? 'ssb-btn-primary' : '')).join('')}</div><div class="v-label">滚动速度</div><div class="v-row">${[.5, 1, 1.5, 2, 3].map((x) => vb('speed' + x, x + '×', '', state.autoScroll.speed === x ? 'ssb-btn-primary' : '')).join('')}</div><div class="v-label">本篇正则</div><select class="ssb-select" id="v-rx">${options}</select><div class="v-label">文章</div><div class="v-row">${vb('tagging', '标签', 'tag')}${vb('raw', '复制原文', 'copy')}${vb('clean', '复制精简正文', 'copy')}${vb('export', '导出', 'download')}${vb('cover', '自定义封面', 'book')}${vb('theme', '主题', 'palette')}${vb('web', '网页全屏', 'maximize')}${vb('float', workspace.active ? '恢复大窗' : '悬浮窗', 'float')}${vb('pip', '精简阅读窗', 'book')}</div><input id="v-image" hidden type="file" accept="image/jpeg,image/png,image/webp">`);
            if (!sync.legacy) {
                const tools = $('<div class="v-row">').prependTo('#vbox .v-inner');
                tools.append(readButton(s), $('<span>').text('当前' + readLabels[statusFor(s)] + ' · 保留阅读进度'));
            }
            const track = $('<label class="check32">显示顶部阅读进度条<input type="checkbox"></label>');
            track.find('input').prop('checked', !prefs.noTrack35).on('change', function () {
                prefs.noTrack35 = !this.checked;
                writePref('view', prefs);
                reader.find('.ssb-reader-top-progress-track').toggleClass('off35', prefs.noTrack35);
            });
            $('#v-rx').prev().before(track);
            $('#v-rx').after(vb('titles', '标题美化'));
            $('#v-rx').on('change', function () { state.readerOverrides.set(s.id, this.value); vclose(); renderStoriesPanel(); });
            $('#v-image').on('change', async function () {
                const f = this.files[0];
                if (!f) return;
                try {
                    const img = await createImageBitmap(f);
                    const canvas = document.createElement('canvas');
                    canvas.width = 216;
                    canvas.height = 288;
                    const scale = Math.max(216 / img.width, 288 / img.height);
                    const w = img.width * scale;
                    const h = img.height * scale;
                    canvas.getContext('2d').drawImage(img, (216 - w) / 2, (288 - h) / 2, w, h);
                    img.close();
                    if (!await saveField(s, 'cover', canvas.toDataURL('image/jpeg', .85))) return;
                    prefs.cover = 'custom';
                    writePref('view', prefs);
                    vclose();
                    renderStoriesPanel();
                } catch {
                    tell('图片无法读取');
                }
            });
        });
    }

    function previewFullscreen() {
        if (state.desktopFullscreen) { setDesktopReaderFullscreen('none'); return; }
        setDesktopReaderFullscreen(document.fullscreenEnabled ? 'native' : 'web');
        toggleReaderHud(false);
    }

    function viewSettings() { settings33(); }

    function vact(act, el) {
        const s = state.stories.find((t) => t.id === state.selectedStoryId);
        if (act === 'close') return vclose();
        if (act === 'titles') return options32();
        if (act === 'settings') return viewSettings();
        if (act === 'tagging') { vclose(); if (s) openStoryTaggingModal([s.id]); return; }
        if (act === 'cover') return $('#v-image').click();
        if (act === 'raw' || act === 'clean') {
            const full = details.get(s?.id);
            if (full) copyText(act === 'raw' ? full.content : getProcessedBody(full, true)).then((ok) => tell(ok ? '已复制' : '复制失败'));
            return vclose();
        }
        if (act === 'export') { vclose(); return s ? openExportSheet('single', s) : undefined; }
        if (act === 'web') { vclose(); setDesktopReaderFullscreen('web'); toggleReaderHud(false); return; }
        if (act === 'float') { vclose(); return setWorkspace(!workspace.active); }
        if (act === 'pip') { vclose(); return openFloatingReader(s?.id); }
        if (act === 'theme') { vclose(); return $('#ssb-appearance-btn').click(); }
        if (act === 'bak') { vclose(); return openDataManagement(); }
        if (act === 'fav') { state.selectedFilters = state.selectedFilters.includes('__FAV__') ? [] : ['__FAV__']; vclose(); renderStoriesPanel(); return; }
        if (act.startsWith('speed')) { state.autoScroll.speed = +act.slice(5); vclose(); tell('自动阅读 ' + state.autoScroll.speed + '×'); return; }
        if (act.startsWith('mode')) { stopAutoScroll(); getSettings().appearance.readingMode = ['scroll', 'paged', 'sim-paged'][+act.slice(-1)]; saveGlobalSettings(); vclose(); applyAppearance(); renderStoriesPanel(); return; }
        if (act === 'reset') { prefs.rail = 348; prefs.composer = 390; }
        else if (act === 'art') prefs.decor = !prefs.decor;
        else if (act.startsWith('cover')) prefs.cover = ['type', 'avatar', 'art', 'custom'][+act.slice(-1)];
        else if (act === 'roomy' || act === 'tight') prefs.compact = act === 'tight';
        else return libraryAct(act, el);
        applyPrefs();
        writePref('view', prefs);
        if (state.activeTab === 'stories' && !state.editingStory) renderStoriesPanel();
        viewSettings();
    }

    function vDivider(node, key) {
        if (!node) return;
        const drag = $('<div class="v-divider" title="拖动调整分栏宽度" role="separator" aria-orientation="vertical"></div>').appendTo(node)[0];
        drag.onpointerdown = (e) => {
            e.preventDefault();
            drag.setPointerCapture(e.pointerId);
            const a = e.clientX;
            const w = node.getBoundingClientRect().width;
            drag.onpointermove = (ev) => { prefs[key] = Math.min(innerWidth * .56, Math.max(280, w + ev.clientX - a)); applyPrefs(); };
            drag.onlostpointercapture = () => { drag.onpointermove = null; writePref('view', prefs); };
        };
    }

    function keepPosition() {
        if (state.editingStory || state.activeTab !== 'stories' || !state.selectedStoryId) return;
        const box = document.querySelector('#ssb-main-scroll-view');
        if (!box || !box.clientHeight) return;
        const top = box.getBoundingClientRect().top + 60;
        const p = [...box.querySelectorAll('[data-para-idx]')].find((t) => t.getBoundingClientRect().bottom > top);
        if (p) selectedMark = { id: state.selectedStoryId, idx: p.dataset.paraIdx, delta: p.getBoundingClientRect().top - top, wasTop: box.scrollTop < 3 };
    }

    function revive() {
        clearTimeout(resumeTimer);
        resumeTimer = setTimeout(() => {
            const el = document.querySelector('#ssb-main-scroll-view');
            const m = selectedMark;
            if (!el || !m || m.id !== state.selectedStoryId) return;
            const p = el.querySelector('[data-para-idx="' + m.idx + '"]');
            if (m.wasTop) el.scrollTop = 0;
            else if (p) el.scrollTop += p.getBoundingClientRect().top - el.getBoundingClientRect().top - 60 - m.delta;
            selectedMark = null;
        }, 100);
    }

    function initV34UI() {
        if (v34Initialized) return;
        v34Initialized = true;
        $('#ssb-rx-options').on('click', function () {
            const row = document.getElementById('ssb-rx-admin');
            row.hidden = !row.hidden;
            this.setAttribute('aria-expanded', String(!row.hidden));
        });
        $('#ssb-rx-query').on('input', renderRegexPanel);
        $('#ssb-panel-regex .ssb-rx-new-card').on('input change', 'input,select,textarea', function () {
            if (this.id !== 'ssb-rx-test-input') editingRuleDirty = true;
        });
        const modal = $('#ssb-modal');
        setup33();
        syncBadge();
        $('#ssb-header-float-btn').attr('title', '切换悬浮窗');
        vDivider($('.ssb-sidebar')[0], 'rail');
        vDivider($('.ssb-composer-section')[0], 'composer');
        modal.on('click', '[data-v]', function (e) { e.preventDefault(); e.stopPropagation(); vact(this.dataset.v, this); });
        modal.on('click', '#v-rxedit', function () {
            const open = $('#ssb-panel-regex').toggleClass('v-rxedit').hasClass('v-rxedit');
            $(this).text(open ? '收起编辑器' : state.editingRegexId ? '继续编辑' : '新建规则 / 测试').attr('aria-expanded', String(open));
        });
        document.addEventListener('keydown', (e) => {
            if (!$('#ssb-modal-overlay').hasClass('open')) return;
            if ($('#ssb-modal dialog[open]').length || (workspace.active && !e.target.closest?.('#ssb-modal'))) return;
            if (e.isComposing) return;
            if (e.key === 'Escape') {
                const top = topPanel();
                if (!top && !state.editingStory) return;
                e.stopImmediatePropagation();
                e.preventDefault();
                if (!top) $('#ssb-btn-cancel-edit').click();
                else if (top.id === 'vbox') vclose();
                else {
                    const close = top.querySelector('.ssb-close-btn, #ssb-tagging-close');
                    if (close) close.click();
                    else top.classList.remove('open');
                }
            } else if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === 's') {
                const top = topPanel();
                if (top?.id === 'ssb-expand-editor-backdrop') { e.preventDefault(); closeExpandEditor(true); }
                else if (top?.querySelector('#v-edit-body')) { e.preventDefault(); $('#vbox [data-v="p-save"]').click(); }
                else if (top?.querySelector('#ssb-new-save')) { e.preventDefault(); $('#ssb-new-save').click(); }
                else if (!top && state.editingStory) { e.preventDefault(); $('#ssb-btn-save-edit').click(); }
            }
        }, true);
        window.addEventListener('resize', () => {
            if (!$('#ssb-modal-overlay').hasClass('open')) return;
            if (state.activeTab === 'stories' && !state.editingStory && innerWidth >= 900 && !$('#ssb-story-reader').children().length) renderStoriesPanel();
            if (selectedMark) revive();
        });
        document.addEventListener('pointerdown', (e) => {
            if (!$('#ssb-modal-overlay').hasClass('open')) return;
            if (e.target.closest('#ssb-header-float-btn,#ssb-btn-immersive-hide,[data-v="float"]')) keepPosition();
        }, true);
        applyPrefs();
    }
// Preview v3 story editor enhancement. Insert inside the existing module closure.
const previewDraftMemory = new Map();
let previewEditorHandlers = null;

function previewDraftKey(id) { return prefKey('draft:' + String(id)); }
function previewDraftStore(id, value) {
    const key = previewDraftKey(id);
    if (!key) return;
    previewDraftMemory.set(key, value);
    writePref('draft:' + String(id), value);
}
function previewDraftRead(id) {
    const key = previewDraftKey(id);
    return previewDraftMemory.get(key) || readPref('draft:' + String(id), null);
}
function previewDraftDrop(id) {
    const key = previewDraftKey(id);
    previewDraftMemory.delete(key);
    // Do not remove the v3 original, even after a successful v4 edit.
    writePref('draft:' + String(id), null);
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
    $reader.find('#ssb-edit-prompt').closest('.ssb-edit-field').addClass('ssb-preview-collapsible').prepend('<div class="d-fold-row"><strong>关联指令</strong><button type="button" class="ssb-preview-fold ssb-btn" aria-controls="ssb-edit-prompt" aria-expanded="true"><span>收起</span></button></div>');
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
        $reader.find('.draft35').text('草稿已暂存');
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
    jQuery('.ssb-preview-word-count').text((current.content || '').length+' 字');jQuery('.ssb-preview-fold').click();
    $reader.find('#ssb-edit-fold-clean').on('click.preview', function (e) {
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
    enhanceEditor35($reader);
}


function enhanceEditor35(reader) {
    const old = reader.find('#ssb-edit-title')
    const title = $('<textarea rows="1" id="ssb-edit-title" class="ssb-input" placeholder="番外标题">').val(old.val())
    old.replaceWith(title)
    title.on('input',function(){this.style.height='auto';this.style.height=this.scrollHeight+2+'px'})
    reader.find('.ssb-edit-top-bar #ssb-btn-save-edit').before('<small class="draft35"></small>')
    const meta=reader.find('.ssb-edit-meta-grid')
    meta.append($('<div class="ssb-edit-field count35"><span class="ssb-form-label">正文字数</span></div>').append(reader.find('.ssb-preview-word-count')))
    reader.find('.ssb-preview-title-row,label[for=ssb-edit-title]').remove()
    title.attr('aria-label', '番外标题')
    if (typeof HTMLDialogElement === 'undefined' || !HTMLDialogElement.prototype.showModal) return
    for(const role of [true,false]){
        const field=reader.find(role?'#ssb-edit-char':'#ssb-edit-model')
        const label=role?'归属角色':'执笔模型'
        const trigger=$('<button type="button" class="choose35" aria-haspopup="dialog">').insertAfter(field).attr('aria-label','选择'+label)
        field.hide()
        const refresh=()=>trigger.text(field.val()||'请选择')
        field.on('input change',refresh)
        reader.find('[data-draft-act=restore]').on('click',refresh)
        refresh()
        trigger.on('click',()=>chooseEntry35(trigger[0],role,field.val(),value=>{
            field.val(value)
            field[0].dispatchEvent(new Event('input',{bubbles:true}))
        }))
    }
}
function chooseEntry35(anchor,role,current,apply){
    const key=role?'character':'model',label=role?'归属角色':'执笔模型'
    const counts=new Map()
    for(const t of state.stories){
        const n=String(t[key]||'').trim()
        if(n)counts.set(n,1+(counts.get(n)||0))
    }
    const ctx=getCtx(),saved=readPref('recent35-'+key,[])
    const recent=Array.isArray(saved)?saved:[]
    const names=[...new Set([current,role?ctx.name2:'',...recent,...counts.keys(),...(role?Object.values(ctx.characters||{}).map(c=>c?.name):[])].filter(n=>typeof n==='string'&&n.trim()))]
    const dlg=$('<dialog class="picker35"><header><b></b><button type="button" aria-label="关闭">×</button></header><input class="ssb-input" type="search" autocomplete="off"><section></section></dialog>').appendTo('#ssb-modal')
    dlg.find('b').text('选择'+label)
    const input=dlg.find('input').attr('placeholder',role?'搜索角色或输入新名字':'搜索或输入模型名称').attr('aria-label',label)
    const list=dlg.find('section')
    function pick(n){
        if(n&&n!=='未归属')writePref('recent35-'+key,[n,...recent.filter(x=>x!==n)].slice(0,6))
        dlg[0].close()
        apply(n)
    }
    function row(name,detail,value=name){
        const b=$('<button type="button"><span></span><small></small></button>').appendTo(list).on('click',()=>pick(value))
        b.find('span').text(name)
        b.find('small').text(detail)
        if(value===current)b.addClass('active35')
    }
    function render(){
        const q=input.val().trim()
        list.empty()
        const hits=names.filter(n=>n.toLowerCase().includes(q.toLowerCase()))
        for(const n of hits)row(n,[n===current?'✓':role&&n===ctx.name2?'当前聊天':recent.includes(n)?'最近':'',counts.has(n)?counts.get(n)+' 篇':''].filter(Boolean).join(' · '))
        if(q&&!names.includes(q))row('使用「'+q+'」','自定义',q)
        if(!q&&(!role||!names.includes('未归属')))row(role?'未归属':'清空模型','',role?'未归属':'')
        list.scrollTop(0)
    }
    input.on('input',render)
    dlg.on('keydown',e=>{
        if(e.originalEvent.isComposing)return
        const buttons=list.find('button'),index=buttons.index(document.activeElement)
        if(e.key==='ArrowDown'||e.key==='ArrowUp'){
            e.preventDefault()
            const n=index+(e.key==='ArrowDown'?1:-1)
            if(n<0)input.focus()
            else buttons.eq(Math.min(n,buttons.length-1)).focus()
        }else if(e.key==='Enter'&&e.target===input[0]){
            e.preventDefault()
            const q=input.val().trim()
            if(q)pick(q)
        }
    })
    dlg.on('close',()=>dlg.remove()).on('click',e=>{if(e.target===dlg[0])dlg[0].close()})
    dlg.find('header button').click(()=>dlg[0].close())
    render()
    dlg[0].showModal()
    if(innerWidth>650){
        const r=anchor.getBoundingClientRect()
        dlg.css({margin:0,left:Math.max(8,Math.min(innerWidth-dlg.outerWidth()-10,r.left)),top:Math.max(8,Math.min(innerHeight-dlg.outerHeight()-10,r.bottom+6))})
        input.focus()
    }
}

let pIndex=-1,pBatch=false,pChecked=new Set(),splitSel,splitParts
function setTagInput(selector, tags) {
    const names = tagsOf(tags);
    $(selector).data('original-tags', names).val(names.join('，'));
}
function editedTags(selector) {
    const input = $(selector);
    const names = input.data('original-tags');
    return names && input.val() === names.join('，') ? [...names] : tagsOf(input.val());
}
function promptEdit(idx){
 const cfg=getSettings(),p=cfg.prompts[idx]||{title:'',content:'',tags:[]}
 pIndex=idx
 const key='draft-'+(p.id||'new'),saved=readPref(key,null)
 vbox(p.id?'编辑指令':'新建指令',`<div class="v-peditor">${saved?'<div class="v-row">有未保存草稿 '+vb('prestore','恢复')+vb('pdrop','丢弃')+'</div>':''}<label>指令标题<input id="v-edit-title" class="ssb-input" placeholder="未命名指令"></label><label>标签<input id="v-edit-tags" class="ssb-input" placeholder="多个标签用逗号分隔"></label><textarea class="ssb-textarea" id="v-edit-body" aria-label="指令正文" placeholder="输入指令内容"></textarea><div class="v-row"><span id="v-words"></span><span style="flex:1"></span>${vb('close','返回')}${vb('p-save','保存修改','save','ssb-btn-primary')}</div></div>`,true)
 const put=t=>{$('#v-edit-title').val(t.title);setTagInput('#v-edit-tags',t.tags);$('#v-edit-body').val(t.content);$('#v-words').text(t.content.length+' 字')}
 put(p);suggestTags(document.getElementById('v-edit-tags'),cfg);titleAssist()
 $('[data-v=prestore]').on('click',function(){put(saved);$(this).parent().remove()})
 $('[data-v=pdrop]').on('click',function(){writePref(key,null);$(this).parent().remove()})
 $('.v-peditor').on('input change','input,textarea',()=>{const t=getPromptEdit();writePref(key,t);$('#v-words').text(t.content.length+' 字')})
 document.getElementById('v-edit-body').focus()
}
function getPromptEdit(){return {title:$('#v-edit-title').val(),content:$('#v-edit-body').val(),tags:editedTags('#v-edit-tags')}}
function splitOpen(p,quick){
 splitParts=['','',''];splitSel=[0,0]
 vbox(quick?'快速拆分':'选区拆分',`<div class="v-label">${quick?'按分隔符拆分，留空按空行分段':'选中文字后，指定它在组合台中的位置'}</div>${quick?'<input class="ssb-input" id="v-sep" placeholder="例如 ---">':''}<textarea class="ssb-textarea" rows="7" id="v-src" aria-label="待拆分内容"></textarea><div class="v-row">${quick?vb('autosplit','拆分预览'):['前段','核心','后段'].map((n,i)=>vb('take'+i,'设为'+n)).join('')}</div>${['前段约束','核心剧情','后段约束'].map((s,i)=>`<label class="v-label">${s}<textarea rows="2" class="ssb-textarea" id="v-part${i}"></textarea></label>`).join('')}<div class="v-row">${vb('close','取消')}${vb('applysplit','送入组合台','layers','ssb-btn-primary')}</div>`,true)
 $('#v-src').val(p.content).on('select keyup mouseup touchend',function(){splitSel=[this.selectionStart,this.selectionEnd]})
 if(quick)libraryAct('autosplit')
}
function libraryAct(act,el){
 const cfg=getSettings(),idx=el?$(el).closest('[data-idx]').attr('data-idx'):undefined
 if(idx!==undefined)pIndex=Number(idx)
 const p=cfg.prompts[pIndex],selected=cfg.prompts.filter(t=>pChecked.has(t.id))
 const done=()=>{saveGlobalSettings();vclose();reconcilePromptTags()}
 const unfold=()=>{$('#ssb-panel-prompts').removeClass('v-foldcomp');$('#v-compdrop').text('收起');$('.ssb-composer-section')[0]?.scrollIntoView({block:'nearest'})}
 switch(act){
 case 'foldcomp':$('#ssb-panel-prompts').toggleClass('v-foldcomp');$('#v-compdrop').text($('#ssb-panel-prompts').hasClass('v-foldcomp')?'展开':'收起');break
 case 'preview':vbox('组合预览','<pre class="v-text">'+escapeHtml(buildComposedPromptText()||'组合台为空')+'</pre>'+vb('copycombo','复制组合','copy'));break
 case 'copycombo':copyText(buildComposedPromptText()).then(ok=>tell(ok?'已复制组合':'复制失败'));break
 case 'details':{
 const open=!$(el).hasClass('v-open')
 $(el).toggleClass('v-open',open).attr('aria-expanded',String(open))
 if(open)$(el).html(formatVarsPillHtml(p.content))
 break}
 case 'fasttags':quickTags(p);break
 case 'pmore':vbox(p.title,'<div class="v-row">'+vb('fasttags','编辑标签')+vb('split','选区拆分')+vb('fast','快速拆分')+vb('ptpl','存为模板')+vb('pout','导出')+vb('pdel','删除','','ssb-btn-danger')+'</div>');break
 case 'ptpl':cfg.templates.unshift({id:'tpl_'+Date.now(),title:p.title,content:p.content,tags:tagsOf(p.tags)});done();tell('已存入通用模板');break
 case 'pout':vclose();triggerSmartDownloadOrShare('指令_'+sanitizeFilename(p.title)+'.json',JSON.stringify({type:'SideStoryBox_Prompts',prompts:[p]},null,2),'application/json;charset=utf-8',p.title);break
 case 'pdel':if(confirm('删除指令「'+p.title+'」？')){pChecked.delete(p.id);promptLinks=promptLinks.filter(link=>link.id!==p.id);cfg.prompts.splice(pIndex,1);done()}break
 case 'edit':promptEdit(pIndex);break
 case 'new':promptEdit(-1);break
 case 'p-save':{const t=getPromptEdit();if(!t.content.trim())return tell('请先输入内容');if(!t.title.trim())t.title='未命名指令'
 if(p)Object.assign(p,t);else cfg.prompts.unshift({...t,id:'v3_'+Date.now()});writePref('draft-'+(p?.id||'new'),null);done();tell('指令已保存');break}
 case 'split':case 'fast':splitOpen(p,act==='fast');break
 case 'autosplit':{let sep=$('#v-sep').val(),text=$('#v-src').val(),parts=text.split(sep||/\n\s*\n/).map(t=>t.trim()).filter(Boolean)
 if(parts.length<3){$('#v-part1').val(text);$('#v-part0,#v-part2').val('');tell('不足三段，可调整分隔符或手动修改');break}
 $('#v-part0').val(parts.shift());$('#v-part2').val(parts.pop());$('#v-part1').val(parts.join('\n\n'));break}
 case 'take0':case 'take1':case 'take2':{let t=$('#v-src').val().slice(...splitSel);if(!t)return tell('请先选中文字');$('#v-part'+act.slice(-1)).val(t);break}
 case 'applysplit':{const arr=[0,1,2].map(j=>$('#v-part'+j).val());if(!arr[1].trim())return tell('请指定核心剧情')
 if(cfg.composer.draftCore.trim()&&!confirm('用这三段替换组合台草稿？原指令将保留。'))return
 Object.assign(cfg.composer,{draftPrefix:arr[0],draftCore:arr[1],draftSuffix:arr[2],enablePrefix:!!arr[0],enableSuffix:!!arr[2]});done();unfold();tell('已载入三段内容');break}
 case 'batch':pBatch=!pBatch;pChecked.clear();renderPromptsPanel();break
 case 'checkall':{
 const on=!promptResults.every(t=>pChecked.has(t.id))
 pChecked=on?new Set(promptResults.map(t=>t.id)):new Set()
 $('#ssb-prompt-cards input[type=checkbox]').prop('checked',on)
 $('#v-count').text('已选 '+pChecked.size)
 break}
 case 'mass':case 'masstag':{
 if(!selected.length)return tell('请先选择指令')
 const tag=act==='masstag'
 vbox((tag?'批量修改标签':'批量替换正文')+' · '+selected.length+' 条',`${tag?'<select id="v-tag-op" class="ssb-select" aria-label="批量操作"><option value="add">追加标签</option><option value="remove">移除标签</option><option value="replace">替换全部标签（留空清除）</option></select>':''}<input id="v-find" class="ssb-input" placeholder="${tag?'用逗号分隔多个标签':'查找文字'}">${tag?'':'<textarea id="v-to" rows="3" class="ssb-textarea" placeholder="替换内容，留空即删除匹配文字"></textarea>'}<div class="v-row">${vb('checkchanges','预览修改')}${vb('commit','确认修改','','ssb-btn-primary')}</div><pre class="v-text" id="v-summary"></pre>`)
 if(tag) syncCustomPicker($('#v-tag-op').attr('data-picker-title','批量操作'))
 const diff=()=>{
 const f=$('#v-find').val(),r=$('#v-to').val()||''
 if(tag)return changeTags(selected,{action:$('#v-tag-op').val(),tags:f}).map(({item,tags})=>({s:item,next:tags}))
 return f.trim()?selected.map(s=>({s,next:s.content.split(f).join(r)})).filter(x=>x.s.content!==x.next):[]
 }
 const commit=$('[data-v=commit]').prop('disabled',true)
 $('#vbox').on('input change',()=>commit.prop('disabled',true))
 $('[data-v=checkchanges]').on('click',()=>{let arr=diff();$('#v-summary').text(arr.map(({s,next})=>s.title+'\n'+(tag?(tagsOf(s.tags).join('、')||'无标签')+' → '+(next.join('、')||'无标签'):next)).join('\n\n')||'没有匹配内容');commit.prop('disabled',!arr.length)})
 commit.on('click',()=>{const arr=diff();if(arr.some(x=>!tag&&!x.next.trim()))return tell('修改后正文不能为空');arr.forEach(({s,next})=>s[tag?'tags':'content']=next);done();tell('已更新 '+arr.length+' 条指令')});break}
 }
}


function titlesOf(raw){
 const text=String(raw||'').trim(),hits=new Set()
 function add(s){
  const a=String(s||'').trim().replace(/^[《「“"']+|[》」”"']+$/g,'').trim()
  if(a&&a.length<=70&&!/^(标题|指令标题|主题|正文|内容|要求|注意事项|背景|角色|格式|指令|任务|设定|规则|剧情|约束)$|^(请生成|暂停当前|正文要求|注意事项|请写|请根据)/.test(a))hits.add(a)
 }
 try{const t=JSON.parse(text);if(typeof t?.title==='string')add(t.title)}catch{}
 for(const re of [/^\s*[$＄#*]*\s*【?(?:指令标题|番外标题|标题|名称|title)】?\s*[:：=]\s*(.+)$/gim,/^\s*【(?:指令标题|标题|名称)】\s*(.+)$/gm,/<title>\s*([^<\n]+)<\/title>/gi,/^\s*#{1,6}\s+(.+)$/gm,/^\s*[【《]([^】》\n]+)[】》]\s*$/gm])for(const m of text.matchAll(re))add(m[1])
 return [...hits]
}
function titleAssist(){
 const title=$('#v-edit-title'),body=$('#v-edit-body'),line=$('<div class="title-assist"><small role="status"></small><button type="button">重新识别</button></div>').insertAfter(title.parent())
 const status=line.find('small')
 let last=''
 function scan(force){
  line.find('select').remove()
  const opts=titlesOf(body.val()),locked=title.val()&&title.val()!==last
  if(!opts.length){
   if(!locked&&last){title.val('');last=''}
   status.text(locked?'保留原有标题':force?'未找到明确的标题字段':'粘贴含标题的指令可自动识别')
   return
  }
  if(!locked){last=opts[0];title.val(last);status.text('✓ 已从正文识别')}
  else status.text('保留手动标题')
  if(opts.length>1||locked&&force){
   const select=$('<select class="ssb-select" aria-label="选择识别结果"><option value="">选择标题</option></select>').insertAfter(status)
   for(const t of opts)select.append(new Option(t,t))
   select.on('change',()=>{if(select.val())title.val(select.val()).trigger('input')})
  }
 }
 title.on('input',()=>{last='';status.text(title.val()?'手动标题优先':'等待识别')})
 body.on('input',()=>scan(false))
 line.find('button').on('click',()=>{scan(true);if(last)title.trigger('change')})
 scan(false)
}
function syncBadge(){
 const b=$('#ssb-modal-capture-switch'),on=state.captureEnabled
 b.attr({'aria-pressed':String(on),'aria-label':'自动抓取'+(on?'已开启':'已关闭')}).find('.ssb-cap-short').text('自动抓取 '+(on?'开':'关'))
}
let noticeTimer
function banner(text,action,run){
 clearTimeout(noticeTimer)
 $('#cap-note').remove()
 const bar=$('<div id="cap-note" role="status"><strong></strong></div>').appendTo('#ssb-modal')
 bar.find('strong').text(text)
 if(action)$('<button>').text(action).appendTo(bar).on('click',()=>{bar.remove();run()})
 $('<button aria-label="关闭提示">×</button>').appendTo(bar).on('click',()=>bar.remove())
 noticeTimer=setTimeout(()=>bar.remove(),action?6500:2200)
}
function captureNotice(story,manual){writePref('log33',[(manual?'补抓':'自动')+' · '+new Date().toLocaleString()+' · '+story.title,...readPref('log33',[])].slice(0,30));
 if(!$('#ssb-modal-overlay').hasClass('open') || state.editingStory || state.activeTab!=='stories'){
  tell((manual?'补抓成功':'自动抓取成功')+' · '+story.title)
  return
 }
 banner('✓ '+(manual?'补抓成功':'自动抓取成功')+' · '+story.title,'查看',()=>{
  startSequence(state.stories);state.selectedStoryId=story.id;state.hallReadingOpen=true
  $('#ssb-modal .ssb-tab[data-tab=stories]').click();$('#ssb-panel-stories').addClass('mobile-reading hall-reading');renderStoriesPanel();updateModalReadingClasses()
 })
}
    let creatingStory = false;

    function newStoryDialog() {
        if (creatingStory) return tell('正在保存上一篇，请稍候');
        if (!writable() || !library.account || library.blocked) return tell('请先连接酒馆并确认账户');
        const id = '__ssb_manual_new__';
        const layer = vbox('新建番外', `<div class="v-peditor">
            <label>标题<input class="ssb-input" id="ssb-new-title" placeholder="未命名番外"></label>
            <label>角色<input class="ssb-input" id="ssb-new-character"></label>
            <textarea class="ssb-textarea" rows="10" id="ssb-new-content" aria-label="正文" placeholder="输入或粘贴正文"></textarea>
            <div class="ssb-data-note" id="ssb-new-note"></div>
            <div class="v-row"><button class="ssb-btn" id="ssb-new-discard">丢弃草稿</button>
            <button class="ssb-btn ssb-btn-primary" id="ssb-new-save">保存番外</button></div></div>`, true);
        const title = layer.find('#ssb-new-title'), who = layer.find('#ssb-new-character');
        const body = layer.find('#ssb-new-content'), note = layer.find('#ssb-new-note');
        const draft = previewDraftRead(id)?.values;
        who.val(draft?.['#ssb-edit-char'] ?? getCtx().name2 ?? '');
        title.val(draft?.['#ssb-edit-title'] ?? '');
        body.val(draft?.['#ssb-edit-content'] ?? '');
        const name = () => nextStoryTitle(title.val(), who.val().trim() || '未命名角色');
        const hint = () => note.text('将保存为「' + name() + '」' + (draft ? ' · 已恢复本机草稿' : ''));
        hint();
        layer.on('input', 'input,textarea', event => {
            previewDraftStore(id, { updatedAt: Date.now(), values: {
                '#ssb-edit-title': title.val(), '#ssb-edit-char': who.val(), '#ssb-edit-model': '',
                '#ssb-edit-prompt': '', '#ssb-edit-content': body.val(),
            } });
            if (event.target !== body[0]) hint();
        });
        layer.find('#ssb-new-discard').on('click', () => {
            if (body.val() && !confirm('丢弃这份未保存的新篇草稿？')) return;
            previewDraftDrop(id);
            vclose();
        });
        layer.find('#ssb-new-save').on('click', async function () {
            if (!body.val().trim()) return tell('请先填写正文');
            const next = normalizeStoryRecord({
                id: 'ss_' + nonce(), title: name(), character: who.val().trim(), content: body.val(), timestamp: Date.now(),
            });
            creatingStory = true;
            layer.find('button,textarea,input').prop('disabled', true);
            try {
                await library.save(next.id, 'body', next, { body: '', character: '', deleted: '' });
                previewDraftDrop(id);
                if (layer[0].isConnected) vclose();
                showServerCatalog();
                updateStorageStatus();
                tell('已保存「' + next.title + '」');
            } catch (error) {
                storageError(error);
                // Retry the journaled operation with its original ID. A new
                // submission would silently create a different book.
                if ([...library.pending.values()].some(op => op.id === next.id && op.kind === 'body')) {
                    if (!library.localError) previewDraftDrop(id);
                    if (layer[0].isConnected) vclose();
                    tell(library.localError || '本篇已加入待存，前往数据管理重试即可');
                } else layer.find('button,textarea,input').prop('disabled', false);
            } finally {
                creatingStory = false;
            }
        });
    }

    function toggleBatch() {
        $('#cap-note').remove();
        state.batchMode = !state.batchMode;
        state.batchSelectedIds.clear();
        renderStoriesPanel();
    }

    function openShelfEntry(story, edit = false) {
        if (edit && !writable()) return;
        if (state.batchMode) {
            const chosen = state.batchSelectedIds;
            if (chosen.has(story.id)) chosen.delete(story.id);
            else chosen.add(story.id);
            renderStoriesPanel({ shelfOnly: true });
            return;
        }
        if (state.editingStory && !confirm('离开当前编辑页？未保存的修改将保留为本机草稿。')) return;
        stopAutoScroll();
        startSequence(getFilteredStories());
        state.selectedStoryId = story.id;
        state.editingStory = edit;
        state.hallReadingOpen = edit || getSettings().appearance.shelfViewMode === 'hall';
        $('#ssb-panel-stories').addClass('mobile-reading').toggleClass('hall-reading', state.hallReadingOpen);
        if (!edit) record33(story.id);
        renderStoriesPanel();
    }

    function entryActions(story) {
        const layer = vbox(story.title, '<div class="v-row" id="ssb-entry-actions"></div>');
        const line = layer.find('#ssb-entry-actions');
        const action = (name, text, callback, cls = '') => $('<button type="button" class="ssb-btn">')
            .attr('data-qact', name).text(text).addClass(cls).appendTo(line).on('click', () => {
                vclose();
                callback();
            });
        if (!sync.legacy) {
            line.append(readButton(story));
            action('tag', '设置标签', () => openStoryTaggingModal([story.id]));
        }
        action('export', '导出本篇', () => openExportSheet('single', story));
        if (!sync.legacy) action('del', '移除', () => deleteStoryDirectly(story), 'ssb-btn-danger');
        if (story.readConflict) layer.find('.v-inner').append('<p>其他设备也更新了标记，可手动重新选择。两份记录均保留。</p>');
    }

    // One builder for all three shelf layouts. Rendering a card never reads
    // the body or creates the previous layout's hidden controls.
    function shelfCard(story, grid) {
        const el = $('<div tabindex="0">').addClass(grid ? 'ssb-book-card' : 'ssb-list-item')
            .addClass('item33').attr('data-book', story.id).toggleClass('selected', story.id === state.selectedStoryId);
        const excerpt = story.excerpt.length > 65 ? story.excerpt.slice(0, 65) + '…' : story.excerpt;
        book34(el, story, grid, prefs.compact && !grid, excerpt);
        if (state.batchMode) {
            $('<input type="checkbox" class="ssb-batch-chk">').attr('aria-label', '选择 ' + story.title)
                .prop('checked', state.batchSelectedIds.has(story.id)).appendTo(el);
        } else {
            const star = $('<div class="ssb-card-quick-ops fav33">').appendTo(el);
            const ops = $('<div class="ssb-card-quick-ops buttons33">').appendTo(el);
            const button = (parent, name, title, html) => $('<button type="button" class="ssb-quick-icon-btn">')
                .attr({ 'data-qact': name, 'aria-label': title, title }).html(html).appendTo(parent);
            button(star, 'fav', story.favorite ? '取消收藏' : '收藏', iconSvg(story.favorite ? 'starFilled' : 'star', 'ssb-icon-xs'))
                .toggleClass('is-fav', story.favorite).attr('aria-pressed', String(story.favorite)).prop('disabled', !!sync.legacy)
                .on('click', async function () {
                    this.disabled = true;
                    if (await saveField(story, 'favorite', !story.favorite)) renderStoriesPanel({ shelfOnly: true });
                    else this.disabled = false;
                });
            if (!sync.legacy) button(ops, 'edit', '编辑本篇', iconSvg('edit', 'ssb-icon-xs'))
                .on('click', () => openShelfEntry(story, true));
            if (!sync.legacy) button(ops, 'tag', '设置标签', iconSvg('tag', 'ssb-icon-xs'))
                .on('click', () => openStoryTaggingModal([story.id]));
            button(ops, 'more', '更多篇目操作', '•••').addClass('more-action').on('click', () => entryActions(story));
        }
        if (prefs.progress && !grid) el.append('<i class="line32"></i>');
        updateShelfProgress(el[0], story.scrollProgress || 0);
        readLabel(el[0], story);
        el.on('click keydown', e => {
            if (e.type === 'keydown' && (e.key !== 'Enter' || e.target !== el[0])) return;
            if ($(e.target).closest('.ssb-card-quick-ops').length) return;
            openShelfEntry(story);
        });
        return el[0];
    }

    let shelfSize = 60, shelfKey = '', moreObserver;
    function fillShelf(list, filtered, grid) {
        const key = JSON.stringify([state.searchQuery, state.selectedFilters, state.readFilter, state.filterLogic, prefs.order, grid]);
        if (key !== shelfKey) {
            shelfSize = 60;
            shelfKey = key;
            list.scrollTop = 0;
        }
        let count = 0;
        const more = $('<button type="button" id="ssb-more-stories" class="ssb-btn">').appendTo(list);
        const append = () => {
            if (!more[0].isConnected) return;
            const batch = document.createDocumentFragment();
            while (count < filtered.length && count < shelfSize) batch.append(shelfCard(filtered[count++], grid));
            list.insertBefore(batch, more[0]);
            if (count >= filtered.length) {
                moreObserver?.disconnect();
                more.remove();
            } else more.text('继续显示 · 剩余 ' + (filtered.length - count) + ' 篇');
        };
        const load = () => { shelfSize += 60; append(); };
        append();
        if (!more[0].isConnected) return;
        more.on('click', load);
        if (typeof IntersectionObserver === 'function') {
            moreObserver = new IntersectionObserver(entries => {
                if (more[0].isConnected && entries.some(entry => entry.isIntersecting)) load();
            }, { rootMargin: '150px' });
            moreObserver.observe(more[0]);
        }
    }

function order32(list){
 const logs=readPref('reads',{})
 if(prefs.order==='star')list.sort((a,b)=>Number(!!b.favorite)-Number(!!a.favorite))
 if(prefs.order==='words')list.sort((a,b)=>b.charCount-a.charCount)
 if(prefs.order==='recent')list.sort((a,b)=>Math.max(logs[b.id]||0,b.lastReadAt||0)-Math.max(logs[a.id]||0,a.lastReadAt||0))
 $('#look32').text(prefs.illustrated?'文艺书架':'简约书架').attr('title',prefs.illustrated?'切换为简约书架':'切换为文艺书架')
 $('#extra32').text(state.batchMode?'完成':'•••')
 $('#ssb-story-list').toggleClass('land32',!!prefs.illustrated)
 return list
}
function options32(){
 vbox('标题美化与阅读','<div class="v-label">篇首标题</div><select class="ssb-select" id="title-mode32"><option value="auto">优先匹配正则</option><option value="default">使用默认标题</option><option value="only">仅显示正则标题</option><option value="hide">隐藏篇首标题</option></select><p class="desc32">优先识别正文首行的标题标记，再匹配书名。按正则分组中的渲染顺序使用第一条有效结果。书架名称和原文保持不变。</p>'+[['noMeta','角色、日期和字数'],['noPrompt','番外指令'],['noSource','识别正文首行标题'],['noArt','默认标题插画']].map(([k,l])=>'<label class="check32"><input type="checkbox" data-opt32="'+k+'" '+(!(k==='noArt'?!prefs.decor:prefs[k])?'checked':'')+'>'+l+'</label>').join('')+'<div class="v-row"><button class="ssb-btn ssb-btn-primary" id="save32">应用</button></div>')
 $('#title-mode32').val(prefs.heading||'auto')
 $('#save32').click(()=>{
  prefs.heading=$('#title-mode32').val()
  $('[data-opt32]').each(function(){if(this.dataset.opt32==='noArt')prefs.decor=this.checked;else prefs[this.dataset.opt32]=!this.checked})
  writePref('view',prefs);vclose();if(!state.editingStory)renderStoriesPanel()
 })
}
function title32(s){
 const src=String(s.content||''),mode=prefs.heading||'auto'
 const first=src.match(/^\s*(<(标题|title|h1|h2)(?:\s+[^>\n]*)?>[^\n]*?<\/\2>|(?:#{1,2}[ \t]+|【标题】|[$＄]?标题[:：])[^\n]+|《[^》\n]+》)[ \t]*(?:\r?\n|$)/i)
 const match=!prefs.noSource&&first
 const plain=x=>String(x||'').replace(/<[^>]+>|^#+\s*|^【标题】|^[$＄]?标题[:：]|[《》\s]/g,'')
 const same=match&&plain(first[1])===plain(s.title)
 const after=match?src.slice(first[0].length):src
 let body=same?after:src
 if(mode==='hide')return {body,hide:true}
 if(mode!=='default'&&readerOverride(s.id)!=='__OFF__'){
 const subtitle=match&&after.match(/^(<(副标题|subtitle)>[^\n]*?<\/\2>)[ \t]*(?:\r?\n|$)/i)
 const sources=match?[first[1]]:[]
 if(subtitle)sources.unshift(first[1]+'\n'+subtitle[1])
 if(s.title&&!sources.includes(s.title))sources.push(s.title)
 const rules=getEffectiveRegexRules(readerOverride(s.id)).filter(r=>r.mode==='render'&&r.titleScope!=='body')
 const pairs=rules.map(r=>[r.pattern,r.flags,r.replaceString,r.trimStrings,r.name])
  if(getSettings().appearance.useSTNativeRender!==false){
   for(const r of collectSillyTavernRegexScripts(s.character,true)){
    if(r.disabled||!r.findRegex)continue
    const expand=v=>String(v||'').replace(/\{\{char\}\}/gi,()=>s.character||getCtx().name2||'').replace(/\{\{user\}\}/gi,()=>getCtx().name1||'')
    const p=parseRegexLiteral(+r.substituteRegex>0?expand(r.findRegex):r.findRegex)
    pairs.push([p.pattern,p.flags,expand(r.replaceString),r.trimStrings,r.scriptName])
   }
  }
 for(const [p,f,repl,trim,name] of pairs){
  try{
   if(!p||!repl)continue
   const headSlice=src.slice(0,2500)
   const headHit=buildSafeRegex(p,f).exec(headSlice)
   if(headHit&&headHit[0]&&headHit[0].length<1800&&headSlice.slice(0,headHit.index).trim()===''){
    const html=runSingleRegexRule(headHit[0],p,f,repl,trim)
    if(html.trim()&&html!==headHit[0]){
     const tpl=document.createElement('template')
     tpl.innerHTML=sanitizeRenderedHtml(html,true)
     const check=tpl.content.cloneNode(true)
     check.querySelectorAll('style,script,template').forEach(el=>el.remove())
     if(check.textContent.trim()){
      body=src.slice(headHit.index+headHit[0].length).replace(/^\s+/,'')
      return {body,markup:tpl.content,name}
     }
    }
   }
  }catch{}
 }
 for(const input of sources){
  for(const [p,f,repl,trim,name] of pairs){
   try{
    if(!p||!repl)continue
    const hit=buildSafeRegex(p,f).exec(input)
    if(!hit?.[0]||(subtitle&&input===sources[0]&&hit[0]!==input))continue
    const html=runSingleRegexRule(input,p,f,repl,trim)
    if(!html.trim()||html===input)continue
    const tpl=document.createElement('template')
    tpl.innerHTML=sanitizeRenderedHtml(html,true)
    const check=tpl.content.cloneNode(true)
    check.querySelectorAll('style,script,template').forEach(el=>el.remove())
    if(!check.textContent.trim())continue
    if(subtitle&&input===sources[0])body=after.slice(subtitle[0].length)
    else if(match&&input===first[1])body=after
    return {body,markup:tpl.content,name}
   }catch{}
  }
 }
 }
 return {body,hide:mode==='only'}
}
// 正则卡片继承酒馆正文的排版基准，内部样式留给规则自行控制。
function syncRegexTypography(host, style) {
    if (!host?.shadowRoot) return;
    const source = style || getComputedStyle(document.querySelector('#chat .mes_text') || document.querySelector('#chat') || document.body);
    for (const key of ['font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'word-spacing', 'text-align', 'text-transform', 'text-shadow']) {
        host.style.setProperty(key, source.getPropertyValue(key), 'important');
    }
}
function mount32(s,result){
 const reader=$('#ssb-story-reader'),head=reader.find('.ssb-book-header'),title=head.find('.ssb-book-title')
 if(result.markup&&title.length){
  head.addClass('matched32').find('.art').remove()
  try{
   const hostEl=title.empty()[0]
   const shadow=hostEl.shadowRoot||hostEl.attachShadow({mode:'open'})
   shadow.innerHTML=''
   shadow.append(result.markup)
   syncRegexTypography(hostEl)
   title.attr('title','标题美化 · '+(result.name||'渲染规则'))
  }catch{title.text(s.title||'未命名番外')}
 }else if(result.hide){title.remove();head.find('.art').remove()}
 if(prefs.noMeta)head.find('.ssb-book-sub').remove()
 if(!head.text().trim()&&!result.markup)head.remove()
 const fold=reader.find('.ssb-prompt-fold')
 if(prefs.noPrompt)fold.hide()
 else{
  fold.find('.ssb-fold-ops').appendTo(fold)
  if(prefs.openPrompt)fold.prop('open',true)
  fold.on('toggle',function(){if(this.isConnected){prefs.openPrompt=this.open;writePref('view',prefs)}})
 }
 const hud=reader.find('.ssb-hud-title')
 mount32.observer?.disconnect()
 if(!result.hide&&title.length){
  hud.text('藏书阁')
  if(typeof IntersectionObserver!=='undefined'){
   try{
    mount32.observer=new IntersectionObserver(([entry])=>{
     hud.text(entry.isIntersecting?'藏书阁':(s.title||'番外录'))
    },{root:reader.find('#ssb-main-scroll-view,#ssb-main-paged-stage')[0]||null,rootMargin:'-36px 0px 0px 0px'})
    mount32.observer.observe(title[0])
   }catch{hud.text(s.title||'番外录')}
  }else{hud.text(s.title||'番外录')}
 }
 if(state.hallReadingOpen||$('#ssb-panel-stories').hasClass('mobile-reading')){
  const logs=readPref('reads',{});logs[s.id]=Date.now();writePref('reads',logs)
 }
}


let coverSerial33=0
function cover33(t){
 const mode=prefs.cover
 if(mode==='custom'&&/^data:image\/(?:png|jpeg|webp);base64,[\w+/=]+$/.test(t.v3Cover||''))return '<img alt="" style="display:block;width:100%;height:100%;object-fit:cover" src="'+t.v3Cover+'">'
 const id=String(t.id||t.title||''),key='cv33'+(++coverSerial33)
 let seed=[...id].reduce((h,c)=>Math.imul(h^c.codePointAt(0),16777619)>>>0,2166136261)
 const i=/^v3story[0-5]$/.test(id)?Number(id.slice(-1)):seed%6
 const random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296)
 const [sky,glow,far,mid,base,sun]=[
 ['#f2dcd3','#e7a191','#c77d73','#854c56','#442b38','#fff2d5'],
 ['#182b42','#65829d','#385473','#243953','#122339','#ffe8bb'],
 ['#efe5c9','#a7b9a8','#80968a','#41665c','#203f38','#dc895b'],
 ['#eee1ef','#bea2ce','#967dab','#6a547c','#3d324e','#fff1d1'],
 ['#f5dab7','#dd9c6d','#be7256','#805451','#473541','#ffedc4'],
 ['#b8ced3','#dbdfce','#789599','#4d727c','#253d4a','#ffe8bd']][i]
 let scene=''
 function dot(x,y,r,c){return '<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'"/>'}
 function stroke(d,c,w){return '<path d="'+d+'" fill="none" stroke="'+c+'" stroke-linecap="round" stroke-width="'+w+'"/>'}
 const start='<svg aria-hidden="true" width="100%" height="100%" style="display:block" viewBox="0 0 120 160" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="'+key+'" x2="0" y2="1"><stop stop-color="'+sky+'"/><stop offset=".66" stop-color="'+glow+'"/><stop offset="1" stop-color="'+mid+'"/></linearGradient><linearGradient id="'+key+'b"><stop stop-opacity=".28"/><stop offset=".035" stop-color="#fff" stop-opacity=".25"/><stop offset=".068" stop-opacity=".16"/><stop offset=".09" stop-opacity="0"/></linearGradient></defs>'
 const end='<rect width="120" height="160" fill="url(#'+key+'b)"/></svg>'
 if(['solid','avatar','letter'].includes(mode)){
  const label=mode==='avatar'?[...String(t.character||'藏')][0]:mode==='solid'?'✦':[...String(t.title||'番外录')].slice(0,7).join('')
  const vertical=mode==='letter'
  return start+'<rect width="120" height="160" fill="'+base+'"/><rect x="16" y="11" width="94" height="138" fill="none" stroke="'+glow+'" opacity=".55"/><text x="63" y="80" text-anchor="middle" dominant-baseline="central" font-family="SimSun,serif" font-size="'+(vertical?16:mode==='solid'?20:49)+'" writing-mode="'+(vertical?'vertical-rl':'horizontal-tb')+'" fill="'+sun+'">'+escapeHtml(label)+'</text>'+end
 }
 scene='<rect width="120" height="160" fill="url(#'+key+')"/>'
 if(i===1)for(let a=0;a<82;a++)scene+=dot(~~(random()*120),~~(random()*84),(random()*.86+.2).toFixed(1),sun)
 if(i!==5)scene+=dot([78,45,67,74,49][i],[43,45,48,33,82][i],[18,21,15,18,24][i],sun)
 for(let n=0;n<3;n++){
  const color=[far,mid,base][n],horizon=81+n*28
  let d='M0 160'
  for(let x=0;x<=120;x+=2){
   let y=Math.round(horizon+Math.sin(x/17+i*1.7+n*2)*12+Math.cos(x/6+n)*4+random()*5)
   if(i===4&&n===0)y+=13
   d+='L'+x+' '+y
   if(n>0&&i!==5&&random()>.4){
    const h=~~(5+random()*n*12)
    d+='l-3 -2 2 -2 -1 -2 2 -'+h+' 2 '+h+' -1 2 2 2 -3 2'
   }
  }
  scene+='<path d="'+d+'L120 160Z" fill="'+color+'"/>'
 }
 if(i===0||i===3){
  scene+=stroke('M-5 110Q31 58 19 6M10 87Q20 72 51 65M20 55L43 27M20 61L4 37',base,2.3)
  for(const [a,b] of [[18,16],[35,33],[12,45],[23,52],[44,65],[17,79],[6,30]]){
   for(let j=0;j<6;j++){
    const x=Math.round(a+random()*17-8),y=Math.round(b+random()*15-8)
    const c=[sun,mid,i===0?'#f6c2b0':'#c6adde'][j%3]
    for(let p=0;p<5;p++)scene+=dot(Math.round(x+Math.cos(p*1.257)*3),Math.round(y+Math.sin(p*1.257)*3),2.3,c)
    scene+=dot(x,y,1.2,glow)
   }
  }
 }
 if(i===4){
  scene+='<path d="M0 114H120V160H0Z" fill="'+glow+'"/>'
  for(let a=0;a<29;a++)scene+=stroke('M'+~~(random()*119)+' '+~~(116+random()*44)+'h'+~~(4+random()*18),a%2?far:sun,.7)
  scene+='<path fill="'+base+'" d="M40 134L75 134L69 138H47ZM58 132V101L71 132ZM56 132V111L47 132Z"/>'
 }
 if(i===5){
  scene+=stroke('M70 148V65Q70 48 88 52',base,3)
  scene+='<path d="M80 57L88 48L96 57V74H80Z" fill="'+base+'"/><path d="M82 58H94V71H82Z" fill="'+sun+'"/>'
  for(let a=0;a<52;a++)scene+=stroke('M'+~~(random()*120)+' '+~~(random()*160)+'l-3 8','#ffffff66',.8)
 }
 if(i!==1&&i!==5)for(let a=0;a<3;a++)scene+=stroke('M'+(49+a*10)+' '+(62-Math.abs(1-a)*4)+'q3 -1 5 3q1 -4 5 -4',base,1)
 return start+scene+end
}

function setup33(){
 $('.ssb-shelf-search-row').append('<button id="end33" aria-label="收起搜索">×</button>')
 $('.ssb-header-actions').prepend('<button class="ssb-btn" id="find33" title="搜索与筛选"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg></button>')
 $('#find33,#end33').click(function(){
 const open=this.id==='find33'&&!$('#ssb-modal').hasClass('search33')
 $('#ssb-modal').toggleClass('search33',open)
 if(!open){
  $('#ssb-search-input').val('').trigger('input')
 }else $('#ssb-search-input').focus()
 $('#ssb-story-list').scrollTop(0)
 })
 $('#ssb-story-list').on('pointerdown','.item33',function(e){
 if(e.target.closest('button,input')||e.button!==0||state.batchMode)return
 const id=this.dataset.book
 const timer=setTimeout(()=>{
 state.batchMode=true;state.batchSelectedIds.add(id);renderStoriesPanel()
 },550)
 $(document).one('pointerup pointercancel pointermove',()=>clearTimeout(timer))
 })
 $('#ssb-header-float-btn').attr('title','悬浮窗')
 $('.ssb-header-actions').after('<button id="rail33" title="收起或展开目录">◧</button>')
 $('#rail33').click(()=>$('#ssb-modal').toggleClass('railoff33'))
}
function record33(id){
 const logs=readPref('reads',{});logs[id]=Date.now();writePref('reads',logs)
}
function day33(t){
 const now=new Date(),stamp=new Date(t.timestamp||t.createdAt)
 if(isNaN(+stamp))return ''
 const n=Math.round((now.setHours(0,0,0,0)-stamp.setHours(0,0,0,0))/86400000)
 return n===0?'今天':n===1?'昨天':(stamp.getMonth()+1)+'月'+stamp.getDate()+'日'
}
function layout33(mode){
 const a=getSettings().appearance
 a.shelfViewMode=mode==='grid'?'hall':'split'
 prefs.compact=mode==='compact';state.hallReadingOpen=false
 $('#ssb-panel-stories').removeClass('mobile-reading hall-reading')
 $('#ssb-modal').removeClass('railoff33');$('#ssb-story-list').scrollTop(0)
 applyPrefs();writePref('view',prefs);saveGlobalSettings();vclose();renderStoriesPanel()
}
function menu33() {
    const layer = vbox('藏书管理',
        '<div class="v-label">阅读状态</div><div id="ssb-read-filter-row"></div>' +
        '<div class="v-label">整理藏书</div><div class="v-row">' +
        '<button class="ssb-btn" id="new33">新建番外</button><button class="ssb-btn" id="filter33">标签筛选</button>' +
        '<button class="ssb-btn" id="batch33">批量管理</button><button class="ssb-btn" id="log33">抓取记录</button></div>' +
        '<div class="v-label">导出与备份</div><div class="v-row"><button class="ssb-btn" id="export33">导出阅读文件</button>' +
        vb('bak', '数据管理与迁移') + '</div>');
    layer.find('#ssb-read-filter-row').append(readFilterButtons());
    const header = layer.find('.v-top').addClass('manage-heading');
    const tools = $('<div class="manage-tools"><button type="button" class="ssb-btn" id="layout-toggle" aria-expanded="false" aria-controls="layout-choices">切换列表</button><button type="button" class="ssb-btn" data-v="settings">自定义</button></div>');
    tools.insertBefore(header.find('.ssb-close-btn'));
    const pick = $('<div class="v-row layout-choices" id="layout-choices"></div>').prependTo(layer.find('.v-inner')).hide();
    const current = getSettings().appearance.shelfViewMode === 'hall' ? 'grid' : prefs.compact ? 'compact' : 'list';
    for (const [mode, label] of [['list','典藏列表'], ['grid','封面书架'], ['compact','紧凑列表']]) {
        $('<button type="button" class="ssb-btn">').text(label)
            .attr({ 'aria-pressed': String(mode === current), 'data-layout': mode })
            .toggleClass('ssb-btn-primary', mode === current).appendTo(pick).click(() => layout33(mode));
    }
    tools.find('#layout-toggle').click(function () {
        const open = this.getAttribute('aria-expanded') !== 'true';
        this.setAttribute('aria-expanded', String(open));
        pick.toggle(open);
        layer.find('.v-inner').scrollTop(0);
    });
    $('#new33').toggle(!sync.legacy).on('click', newStoryDialog);
    $('#filter33').click(() => {
        vclose();
        $('#ssb-modal').addClass('search33');
        openShelfFilters();
    });
    $('#batch33').click(() => { vclose(); toggleBatch(); });
    $('#export33').prop('disabled', search.busy || search.failed).click(() => { vclose(); openExportSheet('collection'); });
    $('#log33').click(() => vbox('最近抓取', readPref('log33', []).map(t => '<p>' + escapeHtml(t) + '</p>').join('') || '还没有抓取记录'));
}
function home33(){
 const list=$('#ssb-story-list'),grid=getSettings().appearance.shelfViewMode==='hall'
 const fav=state.selectedFilters.includes('__FAV__')
 const logs=readPref('reads',{}),pool=state.stories.filter(t=>!fav||t.favorite).sort((a,b)=>Math.max(logs[b.id]||0,b.lastReadAt||0)-Math.max(logs[a.id]||0,a.lastReadAt||0))
 const pinned=pinnedStory()
 const s=pool.find(t=>String(t.id)===String(pinned))||pool[0]
 list.toggleClass('lines-on',!!prefs.progress).toggleClass('grid33',grid).toggleClass('compact33',!!prefs.compact&&!grid).toggleClass('batch33',state.batchMode)
 const bar=$('<div class="bar33"><button id="all33">全部藏书</button><button id="fav33">收藏</button><button id="ssb-manual-capture" title="收录当前聊天的最新 AI 回复">补抓</button><select id="sort33" aria-label="排序"><option value="time">最近收录</option><option value="recent">最近阅读</option><option value="star">收藏优先</option><option value="words">字数最多</option></select><button id="more33" aria-label="更多与布局">•••</button></div>').prependTo(list)
 bar.find(fav?'#fav33':'#all33').addClass('on')
 $('#all33,#fav33').on('click',function(){if(this.id==='all33')state.readFilter='';state.selectedFilters=this.id==='fav33'?['__FAV__']:[];renderStoriesPanel();list.scrollTop(0)})
 $('#ssb-manual-capture').click(()=>captureLatestAssistantMessage(true))
 $('#sort33').val(prefs.order||'time').change(function(){prefs.order=this.value;writePref('view',prefs);renderStoriesPanel()});syncCustomPicker($('#sort33').attr('data-picker-title','排序方式'))
 $('#more33').click(menu33)
 if(state.batchMode)$('#more33').text('完成').off().click(toggleBatch)
 if(state.readFilter){
  const row=$('<div class="ssb-current-status">').insertAfter(bar)
  $('<button type="button" class="ssb-btn ssb-btn-sm">').text(readLabels[state.readFilter]+' ×').appendTo(row).click(()=>{state.readFilter='';renderStoriesPanel()})
 }
 if(!s||state.readFilter||state.batchMode||prefs.noBanner||state.searchQuery||state.selectedFilters.some(key=>key!=='__FAV__'))return
 const hero=$('<div class="hero33" tabindex="0" role="button">'+art(2,true)+'<div class="kicker33">'+iconSvg('book')+(String(s.id)===String(pinned)?'已置顶':logs[s.id]?'正在读':'最近收录')+'</div><div class="title33">'+escapeHtml(s.title||'未命名番外')+'</div><div class="info33">'+escapeHtml([s.character,s.scrollProgress?Math.round(100*s.scrollProgress)+'%':''].filter(Boolean).join('  ·  '))+'</div><button class="go33">'+(logs[s.id]||s.scrollProgress?'继续阅读':'开始阅读')+'　→</button><button id="recent33" title="最近阅读与置顶">•••</button></div>').prependTo(list)
 function open(t){vclose();openShelfEntry(t)}
 hero.click(()=>open(s)).keydown(e=>{if(e.target===hero[0]&&e.key==='Enter')open(s)})
 $('#recent33').click(e=>{e.stopPropagation();vbox('最近阅读与置顶','<div id="history33"></div>')
 for(const t of pool.slice(0,12)){
 const line=$('<div class="v-row">').appendTo('#history33')
 $('<button style="flex:1;text-align:left">').text(t.title||'未命名番外').appendTo(line).click(()=>open(t))
 $('<button class="ssb-btn">').text(String(pinned)===String(t.id)?'取消置顶':'置顶').appendTo(line).click(()=>{writePref('pin',String(pinned)===String(t.id)?'':String(t.id));vclose();renderStoriesPanel()})
 }
 })
}
function settings33(){
 vbox('自定义','<div class="v-label">书封</div><select class="ssb-select" id="covers33">'+[['minimal','默认（典藏用插画）'],['solid','纯色书封'],['letter','文字书封'],['art','风景插画'],['avatar','角色字印'],['custom','自定义图片（在阅读工具中上传）'],['none','无封面']].map(([k,l])=>'<option value="'+k+'">'+l+'</option>').join('')+'</select>'+[['noBanner','显示续读横幅'],['noSpine','显示书脊（典藏列表）'],['words','显示字数'],['model','显示模型'],['excerpt','显示摘要'],['progress','显示阅读进度线']].map(([k,l])=>'<label class="check32"><input type="checkbox" data-p33="'+k+'" '+((k.startsWith('no')?!prefs[k]:prefs[k])?'checked':'')+'>'+l+'</label>').join('')+'<div class="v-row">'+vb('titles','标题美化')+vb('theme','主题与排版')+vb('bak','数据管理')+vb('reset','重置分栏宽度')+'</div>')
 options34()
 const auto=$('<label class="check32"><input type="checkbox" id="ssb-auto-read">在末尾 2% 停留两秒后标为已读（手动标记优先）</label>').insertBefore('#vbox .v-inner>.v-row:last')
 auto.find('input').prop('checked',!!getSettings().appearance.autoRead).on('change',function(){
  getSettings().appearance.autoRead=this.checked;completion.cancel();saveGlobalSettings()
 })
 const portraits=$('<div class="v-row"><select id="portrait33" class="ssb-select" aria-label="选择角色"></select><button class="ssb-btn">上传头像</button><input hidden type="file" accept="image/png,image/jpeg,image/webp"></div>').insertAfter('#covers33')
 for(const who of new Set(state.stories.map(t=>t.character)))portraits.find('select').append(new Option(who,who))
 portraits.find('button').click(()=>portraits.find('input')[0].click())
 portraits.find('input').change(async function(){
  const file=this.files[0],who=portraits.find('select').val()
  if(!who||!file)return
  try{
   const img=await createImageBitmap(file),c=document.createElement('canvas'),k=Math.max(180/img.width,240/img.height)
   c.width=180;c.height=240;c.getContext('2d').drawImage(img,(180-img.width*k)/2,(240-img.height*k)/2,img.width*k,img.height*k);img.close()
   const url=c.toDataURL('image/jpeg',.84)
   writePref('portrait-'+who,url)
   if(readPref('portrait-'+who,'')!==url)throw Error()
   if(!state.editingStory)renderStoriesPanel()
   tell('已更新 '+who+' 的本地头像')
  }catch{tell('无法保存这张图片，请检查文件和浏览器存储空间')}
 })
 $('#covers33 option[value=avatar]').text('角色头像（无图时显示字印）')
 $('#covers33').val(prefs.cover||'minimal').on('change',function(){portraits.toggle(this.value==='avatar')}).trigger('change')
 for (const [id, title] of Object.entries({covers33:'书封', shade34:'图案配色', lines34:'紧凑列表摘要', portrait33:'选择角色'})) {
    syncCustomPicker($('#'+id).attr('data-picker-title', title))
 }
 $('#covers33,[data-p33]').change(function(){
 const k=this.dataset.p33
 if(k)prefs[k]=k.startsWith('no')?!this.checked:this.checked
 else prefs.cover=this.value
 writePref('view',prefs);if(!state.editingStory)renderStoriesPanel()
 })
}

function motif34(t) {
 const id=String(t.id||t.title||'')
 const demo=/^v3story([0-5])$/.exec(id)
 let h=2166136261
 for(const c of id) h=Math.imul(h^c.codePointAt(0),16777619)
 const rot=(d,n,x=16,y=16)=>Array.from({length:n},(_,i)=>'<path transform="rotate('+i*360/n+' '+x+' '+y+')" d="'+d+'"/>').join('')
 const circle=(r,x=16,y=16)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'"/>'
 const petal=rot('M20 9C14 4 23 0 21 9',5,20,10)
 const motifs=[
 // Flowering branch, moon, bamboo, letter, sail, umbrella
 petal+'<path d="M18 14Q13 21 5 29M12 22Q14 13 6 10Q5 17 12 22M12 22Q18 17 26 21Q20 27 12 22"/>',
 'M16 3A13 13 0 1 0 29 18A11 11 0 0 1 16 3ZM24 5Q24 10 20 10Q24 10 24 15Q24 10 28 10Q24 10 24 5Z',
 'M9 29L15 4M9 20L13 21M11 11L15 12M13 15Q19 6 28 6Q23 13 13 15Q22 15 25 26Q18 23 13 15M10 23Q3 19 4 10Q9 13 10 23',
 'M3 7H29V25H3ZM3 7L16 17L29 7M3 25L12 14M29 25L20 14',
 'M4 22H28L23 27H9ZM15 4L5 19H15ZM18 8Q24 13 26 19H18Z',
 'M3 17A13 12 0 0 1 29 17Q25 13 21 17Q16 13 11 17Q7 13 3 17ZM16 3V5M11 17Q11 9 16 5Q21 9 21 17M16 16V26A3 3 0 0 1 10 26',
 // Constellation, sun, orbital
 circle(2,5,20)+circle(2,12,8)+circle(2,21,15)+circle(2,27,5)+'<path d="M6 18L11 10M14 9L19 14M22 13L26 7M22 21V29M18 25H26"/>',
 circle(7)+rot('M16 3V6',8),
 circle(9)+'<ellipse cx="16" cy="16" rx="15" ry="5" transform="rotate(-38 16 16)"/>',
 // Ginkgo, camellia, wheat
 'M16 29V22Q14 17 4 16Q2 6 13 4L16 10L19 4Q30 6 28 16Q18 17 16 22M16 22Q14 14 9 10M16 22Q18 14 23 10',
 rot('M14 12C8 1 24 1 18 12',6)+circle(3),
 'M16 29V11M16 11Q10 8 16 3Q22 8 16 11M16 18Q8 18 8 9Q16 10 16 18Q24 18 24 9Q16 10 16 18M16 25Q8 25 8 17Q16 18 16 25Q24 25 24 17Q16 18 16 25',
 // Mountain, clouds, water, snow
 circle(3,21,7)+'<path d="M3 25L12 8L21 25ZM18 19L23 13L29 25H21M9 14L12 16L15 14"/>',
 'M7 21A5 5 0 0 1 9 11A8 8 0 0 1 24 13A4 4 0 0 1 24 21H14A3 3 0 1 1 17 18M8 26H22',
 'M3 10Q9 5 16 10T29 10M3 17Q9 12 16 17T29 17M3 24Q9 19 16 24T29 24',
 rot('M16 3V16M12 6L16 10L20 6',6),
 // Bird, butterfly, fish, crane
 'M3 9Q14 9 17 17Q20 8 29 6Q23 11 21 19L13 26L15 20Q11 13 3 9Z',
 'M16 14C-4-8 4 20 11 17C-1 26 15 31 16 19C17 31 33 26 21 17C28 20 36-8 16 14V19M13 5L16 12L19 5',
 circle(1,10,15)+'<path d="M3 16Q11 4 22 16Q11 28 3 16ZM22 16L29 10L28 16L29 22ZM13 10L17 7L19 13"/>',
 'M3 20L12 15L10 4L19 14L28 9L24 17L18 21L13 28L14 21ZM12 15L18 21L19 14',
 // Quill, folding fan, lantern
 'M5 28L22 10M10 23Q7 7 27 4Q27 12 22 15H18L21 17Q17 23 10 23Z',
 'M3 13Q16 -2 29 13L19 24H13ZM8 9L15 24M16 6V24M24 9L17 24M14 28H18',
 'M11 5H21V8H11ZM11 8C1 8 1 22 11 22H21C31 22 31 8 21 8M13 8Q8 15 13 22M19 8Q24 15 19 22M11 22V25H21V22M16 25V29',
 // Ornament, diamond, rings, star
 rot('M16 16Q3 10 16 3Q29 10 16 16',4),
 'M16 3L27 16L16 29L5 16ZM16 10L21 16L16 22L11 16Z',
 circle(8,11,12)+circle(8,21,12)+circle(8,16,21),
 'M16 3Q17 15 29 16Q17 17 16 29Q15 17 3 16Q15 15 16 3Z'
 ]
 const item=motifs[demo?Number(demo[1]):(h>>>0)%motifs.length]
 return '<svg aria-hidden="true" width="100%" height="100%" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round">'+(item.startsWith('<')?item:'<path d="'+item+'"/>')+'</svg>'
}

function book34(el,t,grid,compact,excerpt){
 const key=String(t.id),n=/^v3story\d+$/.test(key)?+key.slice(7):[...key].reduce((v,k)=>(Math.imul(v,31)+k.codePointAt(0))>>>0,0)
 const base=['#a66b72','#526f8d','#51776b','#857197','#a27855','#547b83','#786d61','#455f58'][n%8]
 const hue=prefs.ink34==='custom'&&/^#[0-9a-f]{6}$/i.test(prefs.custom34)?prefs.custom34:base
 const shade=prefs.ink34==='auto'?base:prefs.ink34==='custom'?hue:'var(--tint)'
 el.css('--shade34',shade)
 const mode=prefs.cover||'minimal'
 const words=t.charCount.toLocaleString('en-US')+' 字'
 const info=[t.character,day33(t),prefs.words?words:'',prefs.model?t.model:''].filter(Boolean)
 const cover=$('<div class="cover33" aria-hidden="true">')
 if(!grid&&!compact&&mode==='minimal'){
    cover.addClass('illustrated').toggleClass('spine34',!prefs.noSpine).html(cover33(t))
 }else if(mode==='minimal'||mode==='solid'){
  cover.addClass('plain34').toggleClass('spine34',!prefs.noSpine)
  if(mode==='minimal')cover.html(motif34(t))
 }else if(mode==='avatar'&&/^data:image\/jpeg;base64,/.test(readPref('portrait-'+t.character,'')))cover.append($('<img alt="">').attr('src',readPref('portrait-'+t.character,'')))
 else if(mode!=='none')cover.html(cover33(t))
 const copy=$('<div class="copy33">')
 function text(cl,v){return $('<div>').addClass(cl).text(v)}
 const title=text('name33',(t.concurrent?'【并发副本】':'')+t.title).attr('title',t.title)
 const lines=Number(prefs.lines34??1)
 if(grid){
  const top=$('<div class="author34">')
  if(mode!=='none')top.append(cover)
  top.append(text('who34',t.character||'未知'))
  copy.append(top,title);if(prefs.excerpt)copy.append(text('blurb34',excerpt))
  copy.append($('<div class="facts34">').append(text('count34',prefs.words?words:''),text('model34',prefs.model?t.model||day33(t):'').attr('title',t.model||'')))
 }else if(compact){
  copy.append(title)
  if(lines&&prefs.excerpt)copy.append(text('blurb34',excerpt).css('-webkit-line-clamp',String(lines)))
  copy.append(text('meta34',[t.character,prefs.words?words:''].filter(Boolean).join('  ·  ')),text('small34',prefs.model?t.model||day33(t):day33(t)))
 }else{
  if(mode!=='none')el.append(cover)
  copy.append(title,text('sub33',info.join('  ·  ')))
  if(prefs.excerpt)copy.append(text('short33',excerpt))
 }
 const progress=state.batchMode || sync.legacy
    ? $('<span class="shelf-progress">')
    : $('<button type="button" class="shelf-progress" title="设置阅读状态">').on('click', e => {
        e.stopPropagation();
        openReadMark(t);
    });
 if(grid)copy.find('.facts34').before(progress)
 else copy.find(compact?'.meta34':'.sub33').prepend(progress)
 el.append(copy)
}
function options34(){
 const area=$('<div class="options34"><label>图案配色<select class="ssb-select" id="shade34"><option value="theme">跟随主题</option><option value="auto">自动配色</option><option value="custom">自定义</option></select><input type="color" id="swatch34" aria-label="选择书封颜色"></label><label>紧凑列表摘要<select class="ssb-select" id="lines34"><option value="0">关闭</option><option value="1">一行</option><option value="2">两行</option></select></label></div>').insertAfter('#covers33')
 const picker=area.find('#swatch34').val(prefs.custom34||'#567883')
 picker.toggle(prefs.ink34==='custom')
 $('#shade34').val(prefs.ink34||'theme')
 $('#lines34').val(String(prefs.lines34??1))
 area.on('change','select,input',()=>{
  prefs.ink34=$('#shade34').val();prefs.lines34=+$('#lines34').val();prefs.custom34=picker.val()
  picker.toggle(prefs.ink34==='custom')
  writePref('view',prefs)
  if(!state.editingStory)renderStoriesPanel()
 })
}

    // V3.5 theme registration must run before mountUI / getSettings.
    function registerThemes35() {
        for (const [style, name, darkName, sub, day, night] of [
            ['ink35', '宣纸墨韵', '墨夜朱印', '朱印 · 远山', ['#f6f2e8', '#2c322e', '#a34335'], ['#191f1f', '#ede4cf', '#df9c79']],
            ['forest35', '森林来信', '夜林来信', '松林 · 苔绿', ['#eef2e9', '#213c32', '#3d7054'], ['#15231e', '#dfebdf', '#9cc9a4']],
        ]) {
            for (const mode of ['light', 'dark']) {
                const light = mode === 'light';
                const [bg, fg, accent] = light ? day : night;
                const id = style + '-' + mode;
                if (!THEMES.some((theme) => theme.id === id)) {
                    THEMES.push({ id, style, name: light ? name : darkName, shortName: name, sub, mode, bg, fg, accent, pairId: style + (light ? '-dark' : '-light') });
                }
            }
        }
    }

    function syncDecor35(app = getSettings().appearance) {
        const strength = ['minimal', 'standard', 'rich'].includes(app.decor35) ? app.decor35 : 'standard';
        $('#ssb-modal,#ssb-float-reader,#ssb-float-mini-pill').attr('data-decor35', strength);
        $('#decor35 [data-strength]').each(function () {
            this.setAttribute('aria-pressed', String(strength === this.dataset.strength));
        });
    }

    function initThemes35() {
        const modal = $('#ssb-modal');
        if (modal.find('#decor35').length) return;
        const grids = modal.find('.ssb-theme-grid');
        grids.each(function () {
            const label = $(this).prev().find('span')[0];
            if (label) {
                for (const node of label.childNodes) {
                    if (node.nodeType === Node.TEXT_NODE) node.textContent = node.textContent.replace(/\d+\s*款/, this.children.length + ' 款');
                }
            }
        });
        const row = $('<div id="decor35" role="group" aria-label="装饰强度"><span>装饰强度</span><button type="button" data-strength="minimal">极简</button><button type="button" data-strength="standard">标准</button><button type="button" data-strength="rich">丰富</button></div>');
        grids.first().parent().before(row);
        row.on('click', '[data-strength]', function () {
            const app = getSettings().appearance;
            app.decor35 = this.dataset.strength;
            saveGlobalSettings();
            syncDecor35(app);
        });
        grids.find('.ssb-theme-swatch').each(function () {
            const theme = THEMES.find((item) => item.id === this.dataset.themeId);
            if (!theme) return;
            this.style.setProperty('--sample35', theme.accent);
            $(this).attr({ role: 'button', tabindex: 0, 'aria-label': theme.name })
                .on('keydown', function (event) {
                    if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        this.click();
                    }
                }).find('.ssb-swatch-dot').replaceWith('<span aria-hidden="true" class="sample35"><i></i><b></b><em></em></span>');
        });
        syncDecor35();
    }

    // Role changes and undo use conditional per-story updates.
    async function changeStoryRole35(id, from, to) {
        if (!writable() || library.metadata(id)?.character !== from) return false;
        const story = state.stories.find(item => item.id === id);
        if (!story) return false;
        if (!await saveField(story, 'character', to)) throw new Error('角色修改未保存');
        return true;
    }

    function initBatch35() {
        const bar = $('#ssb-batch-bar');
        if (!bar.length || bar.find('#batch-role35').length) return;
        const button = $('<button type="button" class="ssb-btn ssb-btn-sm" id="batch-role35">改角色</button>').insertBefore('#ssb-batch-tag');
        for (const id of ['tag', 'export', 'del']) bar.find('#ssb-batch-' + id).text((_, label) => label.replace('批量', ''));
        let busy = false;

        async function apply(changes, undo = false) {
            if (busy) return;
            busy = true;
            button.prop('disabled', true);
            const done = [];
            let failed = 0;
            let skipped = 0;
            try {
                for (const [id, from, to] of changes) {
                    try {
                        if (!await changeStoryRole35(id, from, to)) {
                            skipped++;
                            continue;
                        }
                        const story = state.stories.find((item) => item.id === id);
                        if (story) story.character = to;
                        done.push([id, to, from]);
                    } catch (error) {
                        failed++;
                        console.warn('[番外录] 修改角色归属失败', id, error);
                    }
                }
            } finally {
                busy = false;
                button.prop('disabled', false);
            }
            if (state.activeTab === 'stories' && !state.editingStory) renderStoriesPanel();
            const status = (undo ? '已撤销 ' : '已修改 ') + done.length + ' 篇归属'
                + (skipped ? ' · 跳过 ' + skipped + ' 篇' : '')
                + (failed ? ' · 保存失败 ' + failed + ' 篇' : '');
            if (!undo && done.length) banner(status, '撤销', () => apply(done, true));
            else tell(status);
        }

        button.on('click', () => {
            if (busy || !writable()) return;
            const picked = state.stories.filter((story) => state.batchSelectedIds.has(story.id))
                .map((story) => ({ id: story.id, character: story.character }));
            if (!picked.length) return tell('请先勾选番外');

            const names = new Map();
            for (const story of state.stories) {
                if (story.character) names.set(story.character, (names.get(story.character) || 0) + 1);
            }
            const ctx = getCtx();
            const addName = (name) => {
                if (typeof name === 'string' && name.trim() && !names.has(name.trim())) names.set(name.trim(), 0);
            };
            for (const character of Object.values(ctx.characters || {})) addName(character?.name);
            addName(ctx.name2);
            addName('未归属');

            function show(last = '') {
                const layer = vbox('修改归属 · ' + picked.length + ' 篇', '<section class="batch35"><input id="role-query35" class="ssb-input" placeholder="搜索或输入新角色名" aria-label="搜索或输入角色"><div class="choices35"></div></section>');
                const input = layer.find('input').val(last);
                const choices = layer.find('.choices35');

                function choose(name) {
                    const changes = picked.filter((item) => item.character !== name).map((item) => [item.id, item.character, name]);
                    if (!changes.length) return tell('选中的作品已属于该角色');
                    const box = vbox('确认修改 ' + changes.length + ' 篇', '<section class="batch35"><div class="orig35"></div><strong></strong><p>仅修改选中番外的角色归属。</p><div class="v-row"><button type="button" class="ssb-btn">返回</button><button type="button" class="ssb-btn ssb-btn-primary" id="confirm35">确认修改</button></div></section>');
                    const original = new Map();
                    for (const [, old] of changes) original.set(old, (original.get(old) || 0) + 1);
                    box.find('.orig35').text([...original].map(([name, count]) => (name || '未归属') + ' · ' + count + ' 篇').join('，'));
                    box.find('.batch35 strong').text('归入「' + name + '」');
                    box.find('.batch35 button').first().click(() => show(name));
                    box.find('#confirm35').click(() => { vclose(); apply(changes); });
                }
                function refresh() {
                    const query = input.val().trim();
                    choices.empty();
                    function row(name, label) {
                        $('<button type="button">').append($('<span>').text(name), $('<small>').text(label)).click(() => choose(name)).appendTo(choices);
                    }
                    for (const [name, count] of names) {
                        if (name.toLowerCase().includes(query.toLowerCase())) row(name, count + ' 篇');
                    }
                    if (query && !names.has(query)) row(query, '使用新名称');
                }
                input.on('input', refresh);
                refresh();
            }
            show();
        });
    }

    jQuery(async () => {
        registerThemes35();
        mountUI();
        bindEvents();
        initThemes35();
        initBatch35();
        syncCaptureUI();
        applyAppearance();
        initV34UI();
        console.log(`[SideStory Box v${VERSION}] 番外录插件已加载`);
        await loadGlobalShelf();
        if (state.activeTab === 'prompts' && $('#ssb-modal-overlay').hasClass('open')) renderPromptsPanel();
        syncCaptureUI();
    });
})();
