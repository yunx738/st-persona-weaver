import test from 'node:test';
import assert from 'node:assert/strict';

import {
    isAnthropicEndpoint,
    normalizeEndpointUrl,
    buildRequestHeaders,
    stripThinkingTags,
    extractTextFromJsonResponse,
    readSSEResponse,
    cleanYamlOutput,
    formatApiError,
    fetchModelList,
    sendIndependentRequest,
    sendStProfileRequest,
    sendMainApiRequest,
} from '../api-client.js';

import {
    LORECODEX_FRAMEWORK_SECTIONS,
    DEFAULT_LORECODEX_CONFIG,
    getLoreCodexApi,
    loadLoreCodexCorpora,
    buildLoreCodexFrameworkPrompt,
    cleanFrameworkOutput,
    retrieveLoreCodexContext,
} from '../lorecodex-bridge.js';

// Helper to build a mock SSE Response stream split into arbitrary chunks
function makeStreamResponse(chunks, contentType = 'text/event-stream') {
    const encoder = new TextEncoder();
    let idx = 0;
    const body = {
        getReader() {
            return {
                async read() {
                    if (idx >= chunks.length) return { done: true, value: undefined };
                    const value = encoder.encode(chunks[idx++]);
                    return { done: false, value };
                },
            };
        },
    };
    return {
        ok: true,
        status: 200,
        headers: { get: (k) => (k.toLowerCase() === 'content-type' ? contentType : null) },
        body,
        async text() { return chunks.join(''); },
    };
}

// ============================================================================
// 1. API Client Tests
// ============================================================================

test('normalizeEndpointUrl handles OpenAI, proxies, Gemini OpenAI, and Anthropic URLs', () => {
    assert.equal(normalizeEndpointUrl('https://api.openai.com', 'chat').url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(normalizeEndpointUrl('https://api.openai.com///', 'chat').url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(normalizeEndpointUrl('https://api.openai.com/v1/', 'chat').url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(normalizeEndpointUrl('https://api.openai.com/v1/chat/completions', 'chat').url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(normalizeEndpointUrl('https://openrouter.ai/api/v1', 'chat').url, 'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(
        normalizeEndpointUrl('https://generativelanguage.googleapis.com/v1beta/openai', 'chat').url,
        'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'
    );
    assert.equal(
        normalizeEndpointUrl('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', 'chat').url,
        'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'
    );
    assert.equal(normalizeEndpointUrl('https://api.anthropic.com', 'chat').url, 'https://api.anthropic.com/v1/messages');
    assert.equal(normalizeEndpointUrl('https://api.anthropic.com/v1/messages/', 'chat').url, 'https://api.anthropic.com/v1/messages');
    assert.equal(isAnthropicEndpoint('https://my-proxy.com/v1'), false);
    assert.equal(isAnthropicEndpoint('https://api.anthropic.com/v1'), true);

    const modelsNorm = normalizeEndpointUrl('https://api.deepseek.com', 'models');
    assert.deepEqual(modelsNorm.candidates, ['https://api.deepseek.com/v1/models', 'https://api.deepseek.com/models']);

    assert.throws(() => normalizeEndpointUrl('', 'chat'), /请先填写独立 API 地址/);
    assert.throws(() => normalizeEndpointUrl('api.openai.com/v1', 'chat'), /http:\/\/ 或 https:\/\//);
});

test('buildRequestHeaders omits empty auth headers and trims whitespace', () => {
    const localHeaders = buildRequestHeaders('   ', false, true);
    assert.equal('Authorization' in localHeaders, false);
    assert.equal(localHeaders['Content-Type'], 'application/json');

    const openaiHeaders = buildRequestHeaders('  sk-test-123 \n', false, true);
    assert.equal(openaiHeaders.Authorization, 'Bearer sk-test-123');

    const anthEmpty = buildRequestHeaders('', true, true);
    assert.equal('x-api-key' in anthEmpty, false);
    assert.equal(anthEmpty['anthropic-version'], '2023-06-01');
    assert.equal(anthEmpty['anthropic-dangerous-direct-browser-access'], 'true');

    const anthKey = buildRequestHeaders(' sk-ant-1 ', true, true);
    assert.equal(anthKey['x-api-key'], 'sk-ant-1');
});

test('extractTextFromJsonResponse handles Anthropic thinking blocks, OpenAI array blocks, and HTTP-200 errors', () => {
    const anthRes = {
        content: [
            { type: 'thinking', thinking: 'internal thoughts...' },
            { type: 'text', text: '基本信息:\n  姓名: 林岚' },
        ],
    };
    assert.equal(extractTextFromJsonResponse(anthRes, true), '基本信息:\n  姓名: 林岚');

    const openaiArrayRes = {
        choices: [{ message: { content: [{ type: 'text', text: 'A' }, { type: 'reasoning', text: 'B' }, { type: 'text', text: 'C' }] } }],
    };
    assert.equal(extractTextFromJsonResponse(openaiArrayRes, false), 'AC');

    assert.throws(
        () => extractTextFromJsonResponse({ error: { message: 'quota exceeded' } }, false),
        /quota exceeded/
    );
});

test('readSSEResponse handles CRLF partial chunks, thinking_delta skip, and application/json fallback', async () => {
    // OpenAI SSE split mid-JSON with CRLF
    const sseRes = makeStreamResponse([
        'data: {"choices":[{"delta":{"reasoning_content":"hidden"}}]}\r\n\r\n',
        'data: {"choices":[{"delta":{"con',
        'tent":"基本信息:\\n"}}]}\r\n\r\ndata: {"choices":[{"delta":{"content":"  姓名: 苏青"}}]}\n\ndata: [DONE]\n\n',
    ]);
    const text = await readSSEResponse(sseRes, false);
    assert.equal(text, '基本信息:\n  姓名: 苏青');

    // Anthropic SSE skipping thinking_delta
    const anthSse = makeStreamResponse([
        'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"secret"}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"## 扮演速记\\n内容"}}\n\n',
    ]);
    const anthText = await readSSEResponse(anthSse, true);
    assert.equal(anthText, '## 扮演速记\n内容');

    // Server ignores stream:true and returns application/json
    const jsonFallback = makeStreamResponse(
        [JSON.stringify({ choices: [{ message: { content: '非流式回退成功' } }] })],
        'application/json; charset=utf-8'
    );
    assert.equal(await readSSEResponse(jsonFallback, false), '非流式回退成功');
});

test('cleanYamlOutput strips <think> tags and extracts YAML from prose + code fences', () => {
    const raw = '<think>让我先思考一下角色背景</think>\n好的，这是为你生成的设定：\n```yaml\n基本信息:\n  姓名: 沈知意\n```\n希望你喜欢！';
    assert.equal(cleanYamlOutput(raw, '```yaml\n基本信息:'), '基本信息:\n  姓名: 沈知意');
    assert.equal(stripThinkingTags('<thinking>abc</thinking>正文'), '正文');
});

test('sendIndependentRequest omits stream_options and sends normalized URL without empty auth', async () => {
    let captured = null;
    const mockFetch = async (url, init) => {
        captured = { url, headers: init.headers, body: JSON.parse(init.body) };
        return makeStreamResponse(['data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n']);
    };

    const out = await sendIndependentRequest({
        url: 'http://127.0.0.1:11434',
        apiKey: '',
        model: 'qwen2.5:14b',
        messages: [{ role: 'user', content: 'hi' }],
        useStream: true,
        fetchImpl: mockFetch,
    });

    assert.equal(out, 'ok');
    assert.equal(captured.url, 'http://127.0.0.1:11434/v1/chat/completions');
    assert.equal('Authorization' in captured.headers, false);
    assert.equal('stream_options' in captured.body, false);
    assert.equal(captured.body.stream, true);
});

test('fetchModelList falls back across candidate endpoints and sorts models', async () => {
    const called = [];
    const mockFetch = async (url) => {
        called.push(url);
        if (url.endsWith('/v1/models')) {
            return { ok: false, status: 404, statusText: 'Not Found', async text() { return 'not found'; } };
        }
        return {
            ok: true,
            status: 200,
            async json() { return { data: [{ id: 'model-b' }, { id: 'model-a' }] }; },
        };
    };

    const res = await fetchModelList({ url: 'https://proxy.example.com', apiKey: '', fetchImpl: mockFetch });
    assert.deepEqual(called, ['https://proxy.example.com/v1/models', 'https://proxy.example.com/models']);
    assert.deepEqual(res.models, ['model-a', 'model-b']);
});

test('sendMainApiRequest falls back from TavernHelper to ST native generateRaw and generateQuietPrompt', async () => {
    const nativeRaw = await sendMainApiRequest({
        messages: [
            { role: 'system', content: 'sys' },
            { role: 'user', content: 'usr' },
        ],
        tavernHelper: null,
        context: {
            async generateRaw(opts) {
                assert.equal(opts.systemPrompt, 'sys');
                assert.equal(opts.prompt, 'usr');
                return 'from-native-raw';
            },
        },
    });
    assert.equal(nativeRaw, 'from-native-raw');

    const nativeQuiet = await sendMainApiRequest({
        messages: [{ role: 'user', content: 'hello' }],
        tavernHelper: null,
        context: {
            async generateQuietPrompt(opts) {
                assert.equal(opts.quietPrompt, 'hello');
                return 'from-quiet';
            },
        },
    });
    assert.equal(nativeQuiet, 'from-quiet');
});

test('sendStProfileRequest delegates to ConnectionManagerRequestService', async () => {
    let calledWith = null;
    const out = await sendStProfileRequest({
        profileId: 'prof-1',
        messages: [{ role: 'user', content: 'test' }],
        useStream: true,
        context: {
            ConnectionManagerRequestService: {
                async sendRequest(pid, msgs, maxTok, opts) {
                    calledWith = { pid, msgs, maxTok, opts };
                    return { content: 'from-st-profile' };
                },
            },
        },
    });
    assert.equal(out, 'from-st-profile');
    assert.equal(calledWith.pid, 'prof-1');
    assert.equal(calledWith.opts.stream, true);
});

test('formatApiError returns clear Chinese messages and never [object Object]', () => {
    assert.match(formatApiError(new TypeError('Failed to fetch')), /跨域（CORS）/);
    assert.match(formatApiError({ name: 'AbortError', message: 'aborted' }, { timeoutSec: 120, timedOutBySelf: true }), /请求超时（120 秒）/);
    assert.equal(formatApiError({ error: { message: 'bad key' } }), 'bad key');
});

// ============================================================================
// 2. LoreCodex Bridge & Framework Tests
// ============================================================================

test('LoreCodex master switch OFF makes ZERO LoreCodexAPI calls', async () => {
    let apiCalls = 0;
    const mockWin = {
        LoreCodexAPI: {
            listCorpora: async () => { apiCalls++; return []; },
            getBindingState: () => { apiCalls++; return { activeCorpusId: 'book-1' }; },
            getPlanningMetadata: async () => { apiCalls++; return {}; },
            askLibrarian: async () => { apiCalls++; return { ok: true }; },
        },
    };

    assert.equal(DEFAULT_LORECODEX_CONFIG.enabled, false);
    assert.equal(DEFAULT_LORECODEX_CONFIG.useFramework, false);

    const res = await retrieveLoreCodexContext({
        config: { enabled: false, useFramework: true, mode: 'fanfic_user_oc', corpusId: 'book-1' },
        userRequest: '创建一个原创主角',
        win: mockWin,
    });

    assert.equal(res.used, false);
    assert.equal(res.promptBlock, '');
    assert.equal(apiCalls, 0);
});

test('LoreCodex framework prompt adopts exact 6 sections & disciplined rules without LoreCodex model', () => {
    const prompt = buildLoreCodexFrameworkPrompt({
        mode: 'fanfic_user_oc',
        userName: '陆明',
        charName: '角色A',
        charInfo: '时代背景：民国上海',
        userRequest: '一名在租界报社做校对的普通人',
    });

    for (const heading of LORECODEX_FRAMEWORK_SECTIONS) {
        assert.ok(prompt.includes(heading), `Missing required heading: ${heading}`);
    }
    assert.ok(prompt.includes('触发情境 → 具体行为/选择 → 反映出的底色与反差'));
    assert.ok(prompt.includes('不要推定好感阶段'));

    const cleaned = cleanFrameworkOutput('<think>思考中</think>\n这是档案：\n```markdown\n## 扮演速记\n测试内容\n```');
    assert.equal(cleaned, '## 扮演速记\n测试内容');
});

test('LoreCodex master switch ON retrieves canon metadata + 1 batched askLibrarian call', async () => {
    const calls = { meta: [], librarian: [] };
    const mockWin = {
        parent: {
            LoreCodexAPI: {
                getBindingState: () => ({ activeCorpusId: 'hp-book' }),
                listCorpora: async () => [{ id: 'hp-book', name: '霍格沃茨原著' }],
                getPlanningMetadata: async (opts) => {
                    calls.meta.push(opts);
                    return {
                        enabled: true,
                        corpusId: 'hp-book',
                        corpusName: '霍格沃茨原著',
                        bookOverviewText: '第一卷：入学与学院规则概览',
                        authorStyle: { proseDigestText: '注重生活细节与人物对话节奏' },
                    };
                },
                askLibrarian: async (opts) => {
                    calls.librarian.push(opts);
                    opts.onProgress?.({ summary: '正在翻阅原著资料' });
                    return {
                        ok: true,
                        role: opts.role,
                        corpusId: 'hp-book',
                        corpusName: '霍格沃茨原著',
                        engineUsed: '本地检索 (local-direct)',
                        formattedEvidenceText: '【原著资料】学院分院规则与日常课程',
                        authorStyle: { proseDigestText: '注重生活细节与人物对话节奏' },
                    };
                },
            },
        },
    };

    assert.ok(getLoreCodexApi(mockWin));
    const listRes = await loadLoreCodexCorpora(mockWin);
    assert.equal(listRes.available, true);
    assert.equal(listRes.activeCorpusId, 'hp-book');

    const progressMsgs = [];
    const res = await retrieveLoreCodexContext({
        config: { enabled: true, mode: 'fanfic_user_oc', corpusId: '', focusKeywords: '拉文克劳', currentOrder: '12' },
        userRequest: '做一个专注炼金术的拉文克劳学生',
        userName: '艾伦',
        charName: '赫敏',
        onProgress: (ev) => progressMsgs.push(ev.summary),
        win: mockWin,
    });

    assert.equal(res.used, true);
    assert.equal(res.corpusName, '霍格沃茨原著');
    assert.equal(calls.meta.length, 1);
    assert.equal(calls.meta[0].enableCanon, true);
    assert.equal(calls.meta[0].currentOrder, 12);
    assert.equal(calls.librarian.length, 1);
    assert.equal(calls.librarian[0].role, 'canon');
    assert.equal(calls.librarian[0].currentOrder, 12);
    assert.ok(res.promptBlock.includes('原著世界与章节概览'));
    assert.ok(res.promptBlock.includes('学院分院规则与日常课程'));
    assert.ok(progressMsgs.some((m) => m.includes('翻阅原著资料')));
});

test('LoreCodex inspiration_oc mode uses role=inspiration and omits spoiler currentOrder', async () => {
    const calls = { meta: [], librarian: [] };
    const mockWin = {
        LoreCodexAPI: {
            getPlanningMetadata: async (opts) => {
                calls.meta.push(opts);
                return {
                    enabled: false,
                    inspirationEnabled: true,
                    inspirations: [{
                        corpusId: 'classic-1',
                        corpusName: '名作范本',
                        overviewText: '卷章结构概览',
                        craftNotes: '写法特点笔记',
                    }],
                };
            },
            askLibrarian: async (opts) => {
                calls.librarian.push(opts);
                return {
                    ok: true,
                    role: 'inspiration',
                    corpusId: 'classic-1',
                    corpusName: '名作范本',
                    formattedEvidenceText: '【灵感参考】人物塑造手法',
                };
            },
        },
    };

    const res = await retrieveLoreCodexContext({
        config: { enabled: true, mode: 'inspiration_oc', corpusId: 'classic-1', currentOrder: '50' },
        userRequest: '写一个冷峻克制的原创侦探',
        win: mockWin,
    });

    assert.equal(res.used, true);
    assert.equal(calls.meta[0].enableCanon, false);
    assert.equal(calls.meta[0].enableInspiration, true);
    assert.deepEqual(calls.meta[0].inspirationCorpusIds, ['classic-1']);
    assert.equal(calls.librarian[0].role, 'inspiration');
    assert.equal(calls.librarian[0].currentOrder, undefined);
    assert.ok(res.promptBlock.includes('严禁照抄参考书目的人名'));
    assert.ok(res.promptBlock.includes('写法特点笔记'));
});
