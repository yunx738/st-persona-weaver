export const DEFAULT_OUTPUT_LIMIT = 32768;

export function outputLimit(limits, role) {
    const value = Number(limits?.[role]);
    return Number.isSafeInteger(value) && value > 0 ? value : DEFAULT_OUTPUT_LIMIT;
}

// ============================================================================
// Persona Weaver - Unified API Client & Response Normalizer
// Pure ES module (no DOM/jQuery dependency) for easy offline unit testing.
// ============================================================================

/**
 * Detect whether the given endpoint URL targets Anthropic's native Messages API.
 * OpenAI-compatible relays serving Claude models do NOT match unless the URL
 * explicitly contains `anthropic.com` or ends with `/messages`.
 */
export function isAnthropicEndpoint(rawUrl) {
    const u = String(rawUrl || '').trim().toLowerCase().replace(/\/+$/, '');
    if (!u) return false;
    return u.includes('anthropic.com') || /\/v\d+\/messages$/.test(u) || /\/messages$/.test(u);
}

/**
 * Normalize an API base URL and build the target endpoint URL.
 * Supports:
 *  - https://api.openai.com
 *  - https://api.openai.com/
 *  - https://api.openai.com/v1
 *  - https://api.openai.com/v1/chat/completions
 *  - https://openrouter.ai/api/v1
 *  - https://generativelanguage.googleapis.com/v1beta/openai
 *  - https://generativelanguage.googleapis.com/v1beta/openai/chat/completions
 *  - https://api.anthropic.com / https://api.anthropic.com/v1 / https://api.anthropic.com/v1/messages
 *  - http://127.0.0.1:11434/v1
 */
export function normalizeEndpointUrl(rawUrl, kind = 'chat') {
    let url = String(rawUrl || '').trim();
    if (!url) {
        throw new Error('请先填写独立 API 地址（URL）');
    }
    if (!/^https?:\/\//i.test(url)) {
        throw new Error(`API 地址格式不正确（必须以 http:// 或 https:// 开头）：${url}`);
    }
    // Strip trailing slashes
    url = url.replace(/\/+$/, '');

    const anthropic = isAnthropicEndpoint(url);

    if (anthropic) {
        const base = url
            .replace(/\/v\d+\/messages$/i, '')
            .replace(/\/messages$/i, '')
            .replace(/\/v\d+$/i, '')
            .replace(/\/+$/, '');
        if (kind === 'models') {
            return { isAnthropic: true, url: `${base}/v1/models`, candidates: [`${base}/v1/models`, `${base}/models`] };
        }
        return { isAnthropic: true, url: `${base}/v1/messages`, candidates: [`${base}/v1/messages`] };
    }

    // OpenAI-compatible normalization
    // Strip known terminal endpoint suffixes if user pasted full endpoint URL
    const stripped = url
        .replace(/\/chat\/completions$/i, '')
        .replace(/\/completions$/i, '')
        .replace(/\/models$/i, '')
        .replace(/\/+$/, '');

    // Detect if URL already has a versioned or OpenAI-scoped path segment
    // e.g. /v1, /v2, /v1beta/openai, /api/v1, /openai/v1, /compatibility/v1
    const hasVersionOrOpenAiSuffix = /\/v\d+(?:[a-z0-9_-]*)?(?:\/openai)?$/i.test(stripped)
        || /\/openai$/i.test(stripped);

    if (kind === 'models') {
        const primary = hasVersionOrOpenAiSuffix ? `${stripped}/models` : `${stripped}/v1/models`;
        const secondary = hasVersionOrOpenAiSuffix ? `${stripped}/v1/models` : `${stripped}/models`;
        const candidates = [...new Set([primary, secondary])];
        return { isAnthropic: false, url: primary, candidates };
    }

    const chatUrl = hasVersionOrOpenAiSuffix
        ? `${stripped}/chat/completions`
        : `${stripped}/v1/chat/completions`;
    return { isAnthropic: false, url: chatUrl, candidates: [chatUrl] };
}

/**
 * Build safe HTTP headers. Trims key and NEVER sends empty `Authorization: Bearer `
 * or empty `x-api-key` headers (which break local Ollama/vLLM/llama.cpp servers).
 */
export function buildRequestHeaders(rawKey, isAnthropic, includeContentType = true) {
    const key = String(rawKey || '').trim();
    const headers = {};
    if (includeContentType) {
        headers['Content-Type'] = 'application/json';
    }
    if (isAnthropic) {
        headers['anthropic-version'] = '2023-06-01';
        headers['anthropic-dangerous-direct-browser-access'] = 'true';
        if (key) headers['x-api-key'] = key;
    } else {
        if (key) headers['Authorization'] = `Bearer ${key}`;
    }
    return headers;
}

/**
 * Remove reasoning / thinking tags (e.g. <think>...</think>, <thinking>...</thinking>)
 * that reasoning models (DeepSeek R1, Qwen3, Gemini Thinking, etc.) may emit in content.
 */
export function stripThinkingTags(text) {
    if (typeof text !== 'string') return '';
    let out = text
        .replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '')
        .replace(/<thinking\b[^>]*>[\s\S]*?<\/thinking>/gi, '');
    // If a response starts with an unclosed <think> and then never closed, don't wipe everything,
    // only strip if there is a closing tag somewhere or if nothing remains.
    return out.trim();
}

/**
 * Extract plain text from content that may be a string or an array of content blocks.
 */
export function extractContentBlocksText(content) {
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
        return content
            .map((block) => {
                if (typeof block === 'string') return block;
                if (!block || typeof block !== 'object') return '';
                // Skip Anthropic/OpenAI thinking/reasoning blocks
                if (block.type === 'thinking' || block.type === 'redacted_thinking' || block.type === 'reasoning') {
                    return '';
                }
                if (typeof block.text === 'string') return block.text;
                if (typeof block.content === 'string') return block.content;
                return '';
            })
            .join('');
    }
    return '';
}

/**
 * Extract assistant text from a non-streaming JSON API response.
 * Supports OpenAI Chat Completions, Anthropic Messages (including thinking blocks),
 * legacy completions, OpenAI Responses API, and detects HTTP-200 embedded error payloads.
 */
export function extractTextFromJsonResponse(json, isAnthropic = false) {
    let text;
    try { text = readCompletionText(json, isAnthropic); }
    catch (error) { checkOutputLimit(json, ''); throw error; }
    checkOutputLimit(json, text);
    return text;
}

function readCompletionText(json, isAnthropic) {
    if (!json || typeof json !== 'object') {
        throw new Error('接口返回的 JSON 数据为空或格式异常');
    }

    // Some relays return HTTP 200 with an error object inside JSON
    if (json.error) {
        const msg = typeof json.error === 'string'
            ? json.error
            : (json.error.message || json.error.msg || JSON.stringify(json.error));
        throw new Error(`接口返回错误：${msg}`);
    }

    if (isAnthropic && Array.isArray(json.content)) {
        const text = extractContentBlocksText(json.content);
        if (text) return text;
    }

    if (Array.isArray(json.choices) && json.choices[0]) {
        const c0 = json.choices[0];
        if (c0.message && c0.message.content !== undefined && c0.message.content !== null) {
            const text = extractContentBlocksText(c0.message.content);
            if (text) return text;
        }
        if (typeof c0.text === 'string' && c0.text) {
            return c0.text;
        }
        if (c0.delta && c0.delta.content !== undefined) {
            const text = extractContentBlocksText(c0.delta.content);
            if (text) return text;
        }
    }

    if (Array.isArray(json.content)) {
        const text = extractContentBlocksText(json.content);
        if (text) return text;
    }

    if (typeof json.output_text === 'string' && json.output_text) {
        return json.output_text;
    }

    if (Array.isArray(json.output)) {
        const parts = [];
        for (const item of json.output) {
            if (item && Array.isArray(item.content)) {
                parts.push(extractContentBlocksText(item.content));
            }
        }
        const joined = parts.join('');
        if (joined) return joined;
    }

    if (typeof json.completion === 'string' && json.completion) {
        return json.completion;
    }

    throw new Error('无法解析接口返回格式（未找到有效的文本内容）');
}

function checkOutputLimit(frame, partialText) {
    const reason = frame?.choices?.[0]?.finish_reason || frame?.finish_reason || frame?.stop_reason || frame?.delta?.stop_reason || frame?.incomplete_details?.reason;
    if (!['length', 'max_tokens', 'max_output_tokens'].includes(reason)) return;
    const error = new Error('输出达到上限。可在 API 页调高对应的输出上限，服务商也可能另有限制。');
    error.partialText = partialText;
    throw error;
}

/**
 * Parse an SSE stream response. Automatically falls back to JSON parsing if the
 * server ignored `stream: true` and returned `application/json`.
 */
export async function readSSEResponse(res, isAnthropic = false, onDelta = null) {
    const contentType = String(res.headers?.get?.('content-type') || '').toLowerCase();
    if (contentType.includes('application/json') && !contentType.includes('event-stream')) {
        const rawText = await res.text();
        let json;
        try {
            json = JSON.parse(rawText);
        } catch {
            throw new Error(`接口返回了无法解析的 JSON 内容：${rawText.slice(0, 200)}`);
        }
        return extractTextFromJsonResponse(json, isAnthropic);
    }

    if (!res.body || typeof res.body.getReader !== 'function') {
        const text = await res.text();
        // Try parsing as JSON in case it's a non-streaming response
        try {
            const json = JSON.parse(text);
            return extractTextFromJsonResponse(json, isAnthropic);
        } catch (err) {
            if (err.partialText) throw err;
            throw new Error('当前环境不支持流式读取，请关闭「流式输出」后再试。原始返回前 200 字：' + text.slice(0, 200));
        }
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let fullText = '';
    let rawFallback = '';
    let sawAnyDelta = false;

    const processEvent = (event) => {
        const lines = event.split('\n');
        for (const rawLine of lines) {
            const line = rawLine.replace(/\r$/, '');
            if (!line.startsWith('data:')) continue;
            const dataStr = line.substring(5).trim();
            if (!dataStr || dataStr === '[DONE]') continue;

            let json;
            try {
                json = JSON.parse(dataStr);
            } catch {
                continue;
            }

            if (json.type === 'error' && json.error) {
                throw new Error(`流式接口返回错误：${json.error.message || JSON.stringify(json.error)}`);
            }
            if (json.error && (json.error.message || typeof json.error === 'string')) {
                throw new Error(`流式接口返回错误：${json.error.message || json.error}`);
            }

            let piece = '';
            if (isAnthropic) {
                if (json.type === 'content_block_delta' && json.delta) {
                    // Ignore thinking_delta; only collect text_delta / plain text
                    if (json.delta.type === 'text_delta' && typeof json.delta.text === 'string') {
                        piece = json.delta.text;
                    } else if (!json.delta.type && typeof json.delta.text === 'string') {
                        piece = json.delta.text;
                    }
                } else if (json.type === 'message_delta' && json.delta && typeof json.delta.text === 'string') {
                    piece = json.delta.text;
                } else if (typeof json.completion === 'string') {
                    piece = json.completion;
                }
            } else {
                const choices = json.choices;
                if (Array.isArray(choices) && choices[0]) {
                    const delta = choices[0].delta || choices[0].message || {};
                    if (delta.content !== undefined && delta.content !== null) {
                        piece = extractContentBlocksText(delta.content);
                    } else if (typeof choices[0].text === 'string') {
                        piece = choices[0].text;
                    }
                } else if (json.type === 'content_block_delta' && json.delta?.type === 'text_delta' && typeof json.delta.text === 'string') {
                    // Some proxies forward Anthropic SSE frames even on non-Anthropic URLs
                    piece = json.delta.text;
                }
            }

            if (piece) {
                fullText += piece;
                sawAnyDelta = true;
                if (typeof onDelta === 'function') {
                    try { onDelta(piece); } catch { /* ignore callback error */ }
                }
            }
            checkOutputLimit(json, fullText);
        }
    };

    while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        buffer += chunk;
        if (rawFallback.length < 65536) rawFallback += chunk;

        while (true) {
            const a = buffer.indexOf('\n\n');
            const b = buffer.indexOf('\r\n\r\n');
            if (a === -1 && b === -1) break;
            const idx = (a === -1) ? b : (b === -1 ? a : Math.min(a, b));
            const sep = (idx === b) ? 4 : 2;
            const event = buffer.substring(0, idx);
            buffer = buffer.substring(idx + sep);
            if (event.trim().length > 0) processEvent(event);
        }
    }

    const tail = decoder.decode();
    buffer += tail;
    if (rawFallback.length < 65536) rawFallback += tail;
    if (buffer.trim().length > 0) processEvent(buffer);

    // Fallback: some proxies ignore stream:true without setting application/json header
    if (!fullText && !sawAnyDelta && rawFallback.trim().startsWith('{')) {
        try {
            const json = JSON.parse(rawFallback.trim());
            return extractTextFromJsonResponse(json, isAnthropic);
        } catch (e) {
            if (e?.partialText || String(e?.message || '').startsWith('接口返回错误')) throw e;
        }
    }

    if (!fullText && !sawAnyDelta) {
        throw new Error('流式响应为空（可能被反代拦截或模型未返回正文）。可尝试关闭「流式输出」后重试。');
    }
    return fullText;
}

/**
 * Clean model output into usable YAML text:
 *  - Strips <think>...</think> blocks
 *  - Extracts ```yaml ... ``` or generic ``` ... ``` code blocks even if surrounded by prose
 *  - Re-attaches prefill prefix only when model continued from prefill
 */
export function cleanYamlOutput(rawText, prefillContent = '') {
    let text = stripThinkingTags(String(rawText || ''));
    if (!text) return '';

    // 1. Prefer explicit ```yaml ... ``` fence
    const yamlFence = text.match(/```(?:ya?ml)\s*\r?\n([\s\S]*?)```/i);
    if (yamlFence && yamlFence[1] && yamlFence[1].trim()) {
        return yamlFence[1].trim();
    }

    // 2. Fallback to any fenced code block if present
    const anyFence = text.match(/```[a-z0-9_-]*\s*\r?\n([\s\S]*?)```/i);
    if (anyFence && anyFence[1] && anyFence[1].trim()) {
        return anyFence[1].trim();
    }

    // 3. Handle continuation after prefill (e.g. prefill was "```yaml\n基本信息:")
    if (prefillContent && !text.startsWith(prefillContent) && !text.startsWith('```yaml')) {
        const trimmed = text.trim();
        const prefillTail = prefillContent.replace(/^```[a-z]*\s*/i, '').trim();
        if (prefillTail && !trimmed.startsWith(prefillTail) && (trimmed.startsWith('姓名') || trimmed.startsWith('  姓名'))) {
            text = `${prefillTail}\n  ${trimmed.replace(/^\s*/, '')}`;
        }
    }

    // 4. Strip dangling leading/trailing code fences
    text = text.replace(/^```[a-z0-9_-]*\s*/i, '').replace(/\s*```$/, '').trim();
    return text;
}

/**
 * Convert any thrown error (Error, string, plain object, network/CORS/timeout)
 * into a clear, actionable plain-Chinese error message.
 */
export function formatApiError(err, { timeoutSec = 300, timedOutBySelf = false } = {}) {
    let raw = '';
    if (typeof err === 'string') {
        raw = err;
    } else if (err && typeof err === 'object') {
        if (typeof err.message === 'string' && err.message) raw = err.message;
        else if (err.error && typeof err.error.message === 'string') raw = err.error.message;
        else {
            try { raw = JSON.stringify(err); } catch { raw = String(err); }
        }
    } else {
        raw = String(err || '未知错误');
    }

    if (raw === '[object Object]' || !raw.trim()) {
        raw = '接口返回了未知错误对象';
    }

    const lower = raw.toLowerCase();
    const isAbort = (err && err.name === 'AbortError') || lower.includes('abort');
    const isNetwork = (err && err.name === 'TypeError')
        || lower.includes('failed to fetch')
        || lower.includes('networkerror')
        || lower.includes('load failed');

    if (timedOutBySelf) {
        return `请求超时（${timeoutSec} 秒）：接口响应过慢。可在「API → 请求超时」中调大等待时间，或切换为流式输出。`;
    }
    if (isAbort) {
        return '请求已取消。';
    }
    if (isNetwork) {
        return `网络请求失败（${raw}）。常见原因：1) 浏览器跨域（CORS）限制，建议改用「酒馆连接配置（免跨域）」或「主 API」；2) 接口地址填写有误或服务未启动；3) 网络代理拦截。`;
    }
    return raw;
}

/**
 * Convert OpenAI-style messages array into Anthropic Messages API payload fields.
 */
export function convertMessagesToAnthropic(messages) {
    const systemParts = [];
    const nonSystem = [];

    for (const m of messages) {
        if (!m) continue;
        if (m.role === 'system') {
            systemParts.push(extractContentBlocksText(m.content));
            continue;
        }
        if (Array.isArray(m.content)) {
            const anthropicContent = m.content.map((block) => {
                if (block?.type === 'image_url' && block.image_url?.url) {
                    const match = String(block.image_url.url).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
                    if (match) {
                        return { type: 'image', source: { type: 'base64', media_type: match[1], data: match[2] } };
                    }
                }
                if (block?.type === 'text') return { type: 'text', text: block.text };
                return block;
            });
            nonSystem.push({ role: m.role, content: anthropicContent });
        } else {
            nonSystem.push({ role: m.role, content: String(m.content ?? '') });
        }
    }

    return {
        system: systemParts.filter(Boolean).join('\n\n'),
        messages: nonSystem,
    };
}

/**
 * Read a concise error message from a failed HTTP Response.
 */
async function readHttpErrorMessage(res) {
    let errText = '';
    try {
        errText = await res.text();
    } catch {
        errText = res.statusText || '';
    }
    try {
        const errJson = JSON.parse(errText);
        if (errJson?.error?.message) errText = errJson.error.message;
        else if (typeof errJson?.error === 'string') errText = errJson.error;
        else if (typeof errJson?.message === 'string') errText = errJson.message;
        else if (typeof errJson?.detail === 'string') errText = errJson.detail;
    } catch { /* plain text or HTML */ }

    errText = String(errText || res.statusText || '未知错误').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    if (errText.length > 220) errText = `${errText.slice(0, 220)}...`;
    return `接口报错 (HTTP ${res.status})：${errText}`;
}

/**
 * Fetch available model IDs from an independent OpenAI-compatible or Anthropic API.
 */
export async function fetchModelList({ url, apiKey = '', timeoutMs = 15000, fetchImpl = globalThis.fetch } = {}) {
    const normalized = normalizeEndpointUrl(url, 'models');
    const headers = buildRequestHeaders(apiKey, normalized.isAnthropic, false);
    const controller = new AbortController();
    const timer = setTimeout(() => { try { controller.abort(); } catch { /* ignore */ } }, timeoutMs);

    let lastError = null;
    try {
        for (const ep of normalized.candidates) {
            try {
                const res = await fetchImpl(ep, { method: 'GET', headers, signal: controller.signal });
                if (!res.ok) {
                    lastError = new Error(await readHttpErrorMessage(res));
                    continue;
                }
                const data = await res.json();
                const rawList = Array.isArray(data?.data)
                    ? data.data
                    : (Array.isArray(data?.models) ? data.models : (Array.isArray(data) ? data : null));
                if (!rawList) {
                    lastError = new Error('接口返回的模型列表格式无法识别');
                    continue;
                }
                const models = [...new Set(
                    rawList
                        .map((m) => (typeof m === 'string' ? m : (m?.id || m?.name || '')))
                        .map((s) => String(s || '').trim())
                        .filter(Boolean)
                )].sort();
                return { models, endpointUsed: ep };
            } catch (e) {
                lastError = e;
            }
        }
        throw lastError || new Error('无法获取模型列表，请检查接口地址、Key 或跨域限制');
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Send a chat completion request to an independent OpenAI-compatible or Anthropic API.
 */
export async function sendIndependentRequest({
    url,
    apiKey = '',
    model = '',
    messages = [],
    useStream = true,
    maxTokens = DEFAULT_OUTPUT_LIMIT,
    temperature = 1.0,
    signal = undefined,
    onDelta = null,
    fetchImpl = globalThis.fetch,
} = {}) {
    const modelName = String(model || '').trim();
    if (!modelName) {
        throw new Error('请先选择或填写模型名称（Model）');
    }

    const normalized = normalizeEndpointUrl(url, 'chat');
    const headers = buildRequestHeaders(apiKey, normalized.isAnthropic, true);

    let bodyObj;
    if (normalized.isAnthropic) {
        const { system, messages: nonSystem } = convertMessagesToAnthropic(messages);
        bodyObj = {
            model: modelName,
            messages: nonSystem,
            max_tokens: maxTokens > 0 ? maxTokens : DEFAULT_OUTPUT_LIMIT,
            temperature,
        };
        if (system) bodyObj.system = system;
        if (useStream) bodyObj.stream = true;
    } else {
        bodyObj = {
            model: modelName,
            messages,
            temperature,
        };
        if (maxTokens > 0) bodyObj.max_tokens = maxTokens;
        if (useStream) bodyObj.stream = true;
        // NOTE: Intentionally omit `stream_options` — many OpenAI-compatible relays,
        // Gemini endpoints, and local servers reject `stream_options` with HTTP 400.
    }

    const res = await fetchImpl(normalized.url, {
        method: 'POST',
        headers,
        body: JSON.stringify(bodyObj),
        signal,
    });

    if (!res.ok) {
        throw new Error(await readHttpErrorMessage(res));
    }

    if (useStream) {
        return await readSSEResponse(res, normalized.isAnthropic, onDelta);
    }

    const rawText = await res.text();
    let json;
    try {
        json = JSON.parse(rawText);
    } catch {
        throw new Error(`接口返回了非 JSON 内容：${rawText.slice(0, 200)}`);
    }
    return extractTextFromJsonResponse(json, normalized.isAnthropic);
}

/**
 * Send a request through SillyTavern's built-in Connection Manager (bypasses browser CORS).
 */
export async function sendStProfileRequest({
    profileId,
    messages = [],
    maxTokens = DEFAULT_OUTPUT_LIMIT,
    useStream = true,
    signal = undefined,
    context = null,
    onText = null,
} = {}) {
    const pid = String(profileId || '').trim();
    if (!pid) {
        throw new Error('请先在「API」页选择一个酒馆连接配置');
    }
    const svc = context?.ConnectionManagerRequestService;
    if (!svc || typeof svc.sendRequest !== 'function') {
        throw new Error('当前 SillyTavern 版本不支持连接配置服务（ConnectionManagerRequestService），请改用「主 API」或「独立 API」');
    }

    const result = await svc.sendRequest(pid, messages, maxTokens, {
        stream: Boolean(useStream),
        signal,
        extractData: true,
    });

    // ST / Luker return a stream factory when streaming is enabled. Each
    // frame contains the entire visible text to date, not a delta.
    const stream = typeof result === 'function' ? await result() : result;
    if (stream?.[Symbol.asyncIterator]) {
        let text = '';
        for await (const frame of stream) {
            signal?.throwIfAborted();
            if (typeof frame?.text === 'string') {
                text = frame.text;
                onText?.(text);
            }
            checkOutputLimit(frame, text);
        }
        if (!text.trim()) throw new Error('酒馆连接配置没有返回流式正文。');
        return text;
    }
    if (typeof result === 'string') return result;
    if (result && typeof result.content === 'string') {
        checkOutputLimit(result, result.content);
        return result.content;
    }
    if (result && typeof result === 'object') {
        return extractTextFromJsonResponse(result, false);
    }
    throw new Error('酒馆连接配置返回了空内容');
}

/**
 * Send a request using SillyTavern's Main API.
 * Native raw text requests accept a per-request responseLength. Keep the
 * helper for image prompts and hosts without the native raw API.
 */
export async function sendMainApiRequest({
    messages = [],
    useStream = true,
    prefillContent = '',
    maxTokens = DEFAULT_OUTPUT_LIMIT,
    tavernHelper = null,
    context = null,
} = {}) {
    const images = messages.some(m => Array.isArray(m.content) && m.content.some(b => b.type === 'image_url'));
    if ((images || typeof context?.generateRaw !== 'function') && typeof tavernHelper?.generateRaw === 'function') {
        return await tavernHelper.generateRaw({
            user_input: '',
            ordered_prompts: messages,
            overrides: {
                world_info_before: '', world_info_after: '', persona_description: '',
                char_description: '', char_personality: '', scenario: '', dialogue_examples: '',
                chat_history: { prompts: [], with_depth_entries: false, author_note: '' },
            },
            injects: [],
            max_chat_history: 0,
            should_stream: Boolean(useStream),
        });
    }

    const systemPrompt = messages
        .filter((m) => m.role === 'system')
        .map((m) => extractContentBlocksText(m.content))
        .filter(Boolean)
        .join('\n\n');
    const userPrompt = messages
        .filter((m) => m.role === 'user')
        .map((m) => extractContentBlocksText(m.content))
        .filter(Boolean)
        .join('\n\n');
    const assistantPrefill = prefillContent
        || messages.filter((m) => m.role === 'assistant').map((m) => extractContentBlocksText(m.content)).join('\n');

    if (context && typeof context.generateRaw === 'function') {
        return await context.generateRaw({
            prompt: userPrompt,
            systemPrompt,
            prefill: assistantPrefill || undefined,
            quietToLoud: false,
            responseLength: maxTokens,
            skipWIAN: true,
        });
    }

    if (context && typeof context.generateQuietPrompt === 'function') {
        const combined = systemPrompt ? `${systemPrompt}\n\n${userPrompt}` : userPrompt;
        return await context.generateQuietPrompt({
            quietPrompt: combined,
            responseLength: maxTokens,
            skipWIAN: true,
        });
    }

    throw new Error('当前 SillyTavern 未提供主 API 生成接口（也未检测到 TavernHelper），请升级 SillyTavern 或切换为「独立 API」/「酒馆连接配置」');
}
