import test from 'node:test';
import assert from 'node:assert/strict';
import { sendStProfileRequest } from '../api-client.js';
import { getLessons, normalizeWorkshop, resolveRoute, JP_LAYERS, ZH_LAYERS } from '../workshop.js';
import {
    applyEdits, readPassages, runWorkshop, selectionResult, translateDraft, translationContext,
    validateDraft, interruptible,
} from '../persona-agent.js';
import { journal, newProgress, progressStore, skipStage, localReplyStage } from '../workshop-progress.js';

// JSON is a subset of YAML. Exercise the same document boundary without installing
// a second copy of the host's parser in the extension.
const yaml = {
    parseAllDocuments(input) {
        return input.split('\n---\n').map(s => ({ errors: [], toJS: () => JSON.parse(s) }));
    },
};
const plan = JSON.stringify({ notes: ['入学前。'], queries: ['学校'] });
const jp = JSON.stringify({ 名前: 'あき', 性格: '物静か。' });
const review = JSON.stringify({ edits: [{ before: '物静か。', after: '口数が少ない。', note: '語調' }] });
const zh = JSON.stringify({ 姓名: '秋', 性格: '安静。' });
const makeJob = overrides => ({
    userName: '玩家', request: '原作开局，写一份简单人设', current: '', settings: normalizeWorkshop(),
    sources: { 卡片: 'PRIVATE_CARD', 会话: 'PRIVATE_CHAT' },
    ...overrides,
});

test('agent defaults, optional lessons and model routing do not store secrets', () => {
    const settings = normalizeWorkshop({ routes: {
        writer: { source: 'independent:1', key: 'secret' },
        reader: { source: 'writer', model: 'mini' },
        translator: { source: 'st:t' },
    } });
    const cfg = { st: [{ id: 't', name: '译笔' }], independent: [{ id: '1', model: 'writer', key: 'secret', url: 'https://example.test/v1' }] };
    assert.equal(settings.mode, 'agent');
    assert.equal(settings.format, 'brief');
    assert.equal(settings.autoTranslate, true);
    assert.equal(settings.adoptEdits, false);
    assert.doesNotMatch(JSON.stringify(settings), /secret/);
    assert.equal(resolveRoute('writer', settings, cfg).label, 'writer');
    assert.equal(resolveRoute('reader', settings, cfg).label, 'mini');
    assert.equal(resolveRoute('editor', settings, cfg).label, 'mini');
    assert.equal(resolveRoute('translator', settings, cfg).stProfileId, 't');
    cfg.st = [];
    assert.throws(() => resolveRoute('translator', settings, cfg), /不可用/);
    cfg.independent = [];
    assert.throws(() => resolveRoute('reader', settings, cfg), /已删除/);
});

test('reincarnation is conditional and can be disabled or replaced without changing the other prompts', () => {
    const job = makeJob();
    const past = () => getLessons(job).find(l => l.id === 'past');
    assert.equal(past(), undefined);
    job.agreements = '转生TS，前世男性，今世女性。';
    assert.equal(past().id, 'past');
    job.settings.flags.past = false;
    assert.equal(past(), undefined);
    assert.equal(getLessons(job).some(l => l.id === 'record'), false);
});

test('reader routes to selected passages and LoreCodex, writer alone sees images, translator gets only final Japanese', async () => {
    const job = makeJob({ lookup: true, images: ['data:image/png;base64,avatar'] });
    const calls = [];
    const ask = async (role, messages) => {
        calls.push(role);
        if (role !== 'translator') assert.match(messages[0].content, /日本語/);
        if (role === 'reader') {
            assert.doesNotMatch(JSON.stringify(messages), /avatar/);
            return plan;
        }
        if (role === 'writer') {
            assert.match(JSON.stringify(messages), /avatar/);
            assert.match(JSON.stringify(messages), /資料の証言/);
            assert.match(JSON.stringify(messages), /入学前/);
            return jp;
        }
        if (role === 'editor') {
            assert.doesNotMatch(JSON.stringify(messages), /avatar/);
            return review;
        }
        assert.equal(messages[1].content, jp);
        assert.doesNotMatch(JSON.stringify(messages), /PRIVATE|入学前|資料の証言|avatar/);
        return zh;
    };
    const result = await runWorkshop(job, {
        ask, yaml, search: async queries => {
            assert.deepEqual(queries, ['学校']);
            calls.push('search');
            return { evidence: '資料の証言', corpusName: '原著' };
        },
    });
    assert.equal(result.draft, jp);
    assert.match(result.text, /口数/);
    assert.equal(result.edits.length, 1);
    const output = await translateDraft(result.draft, translationContext(job), job.settings, { ask, yaml });
    assert.equal(output.text, zh);
    assert.deepEqual(calls, ['reader', 'search', 'writer', 'editor', 'translator']);
});

test('one-shot only calls the writer, and a read-only review only calls the editor', async () => {
    const calls = [];
    const job = makeJob({ settings: normalizeWorkshop({ mode: 'direct', edits: { prose: '特別な文体' } }) });
    const deps = {
        yaml, search: () => assert.fail('lookup disabled'),
        ask: async (role, messages) => {
            calls.push(role);
            assert.match(messages[0].content, /特別な文体/);
            return role === 'writer' ? jp : review;
        },
    };
    assert.equal((await runWorkshop(job, deps)).text, jp);
    assert.deepEqual(calls, ['writer']);
    const audit = await runWorkshop({ ...job, audit: true, current: jp }, deps);
    assert.equal(audit.draft, jp);
    assert.deepEqual(calls, ['writer', 'editor']);
});

test('passage budget can select a late match and edits must be unique and disjoint', () => {
    const [p] = readPassages({ a: '古い'.repeat(5100) + '学校' }, ['学校'], 2400);
    assert.equal(p.truncated, true);
    assert.match(p.text, /学校/);
    const patch = applyEdits('同じ同じ唯一の語', [
        { before: '同じ', after: 'x' }, { before: '唯一', after: '別' },
        { before: '一の語', after: 'y' }, { before: '無い', after: 'z' },
    ]);
    assert.equal(patch.text, '同じ同じ別の語');
    assert.equal(patch.skipped.length, 3);
});

test('local edits and translation keep the unselected prefix and suffix exactly', async () => {
    const job = makeJob({ refine: true, current: '第一行\n  旧内容  \n末行', selection: { start: 4, end: 11 } });
    const text = selectionResult(job, '新しい文');
    assert.equal(text, '第一行\n  新しい文  \n末行');
    const output = await translateDraft('新しい文', translationContext(job), job.settings, { yaml, ask: async (_, messages) => {
        assert.equal(messages[1].content, '新しい文');
        return '新内容';
    } });
    assert.equal(output.text, '第一行\n  新内容  \n末行');
});

test('template, multicharacter, empty schema and four-layer validation', () => {
    const job = makeJob({ template: '{"姓名":null,"经历":{"学校":null}}', settings: normalizeWorkshop({ format: 'template' }) });
    const text = '{"姓名":"あき","经历":{"学校":"高校"}}';
    validateDraft(text, job, yaml);
    assert.doesNotThrow(() => validateDraft(jp, job, yaml));
    assert.throws(() => validateDraft(text + '\n---\n' + text, job, yaml), /一份/);
    validateDraft(text + '\n---\n' + text, { ...job, npc: true }, yaml);
    assert.throws(() => validateDraft(text, { ...job, schema: true }, yaml), /空模板/);
    validateDraft(job.template, { ...job, schema: true }, yaml);
    job.settings.format = 'layers';
    validateDraft(JP_LAYERS.join('\n'), job);
    validateDraft(ZH_LAYERS.join('\n'), job, null, true);
    assert.throws(() => validateDraft(JP_LAYERS.slice(1).join('\n'), job), /缺少/);
});

test('template differences are advisory while the actual manuscript anchors review and translation', async () => {
    const template = '{"基本资料":{"姓名":null,"性别":null},"经历":null}';
    const job = makeJob({ settings: normalizeWorkshop({ format: 'template' }), template });
    const cases = [
        '{"姓名":"あき","性别":"女","经历":"学生"}',
        '{"经历":"学生","基本资料":{"姓名":"あき","性别":"女"}}',
        '{"基本资料":{"姓名":"あき","性别":"女"},"前世性别":"男","经历":"学生"}',
        '{"基本资料":{"姓名":"あき","性别":"女"}}',
    ];
    for (const draft of cases) {
        const calls = [];
        const translated = draft.replace('あき', '秋');
        const ask = async (role, messages) => {
            calls.push(role);
            if (role === 'translator') assert.equal(messages[1].content, draft);
            return { reader: plan, writer: draft, editor: '{"edits":[]}', translator: translated }[role];
        };
        const result = await runWorkshop(job, { yaml, ask });
        assert.equal(result.draft, draft);
        assert.equal(result.events.filter(e => e.stage === 'warning').length, 1);
        const context = translationContext(job);
        const output = await translateDraft(draft, context, job.settings, { yaml, ask });
        assert.equal(output.text, translated);
        assert.deepEqual(calls, ['reader', 'writer', 'editor', 'translator']);
        assert.throws(() => output.check('{"姓名":"秋"}'), /结构/);
        assert.throws(() => output.check(translated.replace('姓名', '名字')), /结构/);
    }
});

test('an unreadable source template cannot block a valid direct draft but invalid output still needs repair', async () => {
    const job = makeJob({ settings: normalizeWorkshop({ mode: 'direct', format: 'template' }), template: '{' });
    const result = await runWorkshop(job, { yaml, ask: async () => jp });
    assert.equal(result.draft, jp);
    assert.match(result.events.find(e => e.stage === 'warning').detail, /模板无法解析/);
    await assert.rejects(runWorkshop(job, { yaml, ask: async () => '{' }));
});

test('a v4.0.0 checkpoint uses the existing writer reply and book evidence without retrying the paid stages', async () => {
    const job = makeJob({ settings: normalizeWorkshop({ format: 'template' }), lookup: true,
        template: '{"基本资料":{"姓名":null},"经历":null}' });
    const draft = '{"姓名":"あき","前世性别":"男"}';
    const old = {
        version: 1, stage: 'writer', kind: 'generate', cmd: { request: job.request },
        options: { mode: 'agent', format: 'template', autoTranslate: true, adoptEdits: false },
        partial: '```yaml\n' + draft + '\n```',
        done: { reader: JSON.parse(plan), search: { corpusName: '本', evidence: '既存の資料' } },
    };
    const state = progressStore('old', assert.fail, () => ({ getItem: () => JSON.stringify(old) })).read();
    const local = localReplyStage(state, 'resume');
    assert.equal(local, 'writer');
    assert.equal(localReplyStage(state, 'retry'), null);
    assert.equal(localReplyStage({ ...state, partial: '' }, 'resume'), null);
    const calls = [];
    const deps = {
        yaml, ...journal(state, () => {}), search: () => assert.fail('already retrieved'),
        ask(role, messages) {
            if (role === local) return state.partial;
            calls.push(role);
            if (role === 'editor') {
                assert.match(messages[1].content, /既存の資料/);
                return '{"edits":[]}';
            }
            return draft.replace('あき', '秋');
        },
    };
    const result = await runWorkshop(job, deps);
    assert.equal(state.done.writer, draft);
    assert.equal(state.partial, '');
    await translateDraft(result.text, translationContext(job), job.settings, deps);
    assert.deepEqual(calls, ['editor', 'translator']);
});

test('pasted Japanese drafts can be translated without a model or template for writing', async () => {
    const calls = [];
    const output = await translateDraft('今朝は雨。', { format: 'prose', pasted: true }, normalizeWorkshop(), {
        ask: async (role, messages) => {
            calls.push(role);
            assert.equal(messages[1].content, '今朝は雨。');
            return '今天早上有雨。';
        },
    });
    assert.deepEqual(calls, ['translator']);
    assert.equal(output.text, '今天早上有雨。');
});

test('translator cannot lose macros, fields or array elements', async () => {
    const job = makeJob();
    const translate = (original, reply) => translateDraft(original, translationContext(job), job.settings, { yaml, ask: async () => reply });
    await assert.rejects(translate('{"氏名":"{{user}}"}', '{"姓名":"A"}'), /占位符/);
    await assert.rejects(translate(jp, '{"姓名":"秋"}'), /结构/);
    await assert.rejects(translate('{"兄弟":["一","二"]}', '{"兄弟":["一"]}'), /结构/);
    await assert.rejects(translate('{"年":1995}', '{"年":1996}'), /结构/);
});

test('after a failed review and failed translation only the outstanding stage is billed on resume', async () => {
    const job = makeJob({ lookup: true });
    let saved;
    const seen = [];
    const replies = [plan, jp, 'broken', review, 'bad-translation', zh];
    const attempt = async () => {
        const state = saved ? JSON.parse(saved) : newProgress('generate', { request: 'brief' }, job.settings, job);
        const { step } = journal(state, s => { saved = JSON.stringify(s); });
        const deps = {
            yaml, step,
            ask: async role => { seen.push(role); return replies.shift(); },
            search: async () => { seen.push('search'); return { corpusName: '原作', evidence: '本文', meta: 'OMIT' }; },
        };
        const result = await runWorkshop(job, deps);
        return translateDraft(result.draft, translationContext(job), job.settings, deps);
    };
    await assert.rejects(attempt(), /JSON/);
    assert.equal(JSON.parse(saved).stage, 'editor');
    assert.equal(JSON.parse(saved).done.writer, jp);
    assert.doesNotMatch(saved, /OMIT|PRIVATE/);
    await assert.rejects(attempt());
    assert.equal(JSON.parse(saved).stage, 'translator');
    assert.equal((await attempt()).text, zh);
    assert.equal((await attempt()).text, zh);
    assert.deepEqual(seen, ['reader', 'search', 'writer', 'editor', 'editor', 'translator', 'translator']);
});

test('an invalid expensive draft can be corrected locally, with optional steps skipped', async () => {
    const job = makeJob({ lookup: true });
    const saved = newProgress('generate', {}, job.settings, job);
    const { step, capture } = journal(saved, () => {});
    const fail = async () => { throw new Error('offline'); };
    await assert.rejects(runWorkshop(job, { step, ask: fail }));
    skipStage(saved);
    await assert.rejects(runWorkshop(job, { step, ask: fail, search: fail }));
    skipStage(saved);
    await assert.rejects(runWorkshop(job, { step, search: fail, yaml, ask: async () => { capture('partial'); return 'partial'; } }));
    assert.equal(saved.partial, 'partial');
    assert.throws(() => skipStage(saved), /不能跳过/);
    await assert.rejects(runWorkshop(job, { step, search: fail, yaml, ask: role => role === 'writer' ? jp : fail() }));
    assert.equal(saved.stage, 'editor');
    skipStage(saved);
    assert.equal((await runWorkshop(job, { step, search: fail, yaml, ask: fail })).draft, jp);
    assert.equal(saved.partial, '');
});

test('pause preserves partial text, rejects a late completion, and never commits it', async () => {
    const signal = new AbortController();
    const state = newProgress('generate', {}, {}, {});
    const { step, capture } = journal(state, () => {}, signal.signal);
    let finish;
    const job = step('writer', () => interruptible(() => new Promise(r => { finish = r; }), signal.signal));
    capture('半分');
    signal.abort();
    finish('late');
    capture('late');
    await assert.rejects(job, { name: 'AbortError' });
    assert.equal(state.done.writer, undefined);
    assert.equal(state.partial, '半分');
});

test('storage isolates conversations, avoids storing API configs and survives quota failure in memory', () => {
    const warn = [];
    const unavailable = () => { throw new Error('no storage'); };
    const a = progressStore('test-a', s => warn.push(s), unavailable);
    const b = progressStore('test-b', () => {}, unavailable);
    const data = newProgress('generate', {}, { routes: { key: 'secret' } }, { images: ['private'] });
    a.save(data);
    assert.deepEqual(a.read(), data);
    assert.equal(b.read(), null);
    assert.doesNotMatch(JSON.stringify(data), /secret|private/);
    assert.equal(warn.length, 1);
    a.clear();
    assert.equal(a.read(), null);
});

test('ST Connection Manager streaming reports full snapshots without duplicating text', async () => {
    const frames = [];
    const context = { ConnectionManagerRequestService: { sendRequest: async () => async function* () {
        yield { text: '最初' };
        yield { text: '最初の文。' };
    } } };
    const text = await sendStProfileRequest({ profileId: 'one', context, useStream: true, onText: value => frames.push(value) });
    assert.equal(text, '最初の文。');
    assert.deepEqual(frames, ['最初', '最初の文。']);
});


test('length-limited JSON and streaming replies expose a correctable partial draft', async () => {
    const { extractTextFromJsonResponse, readSSEResponse } = await import('../api-client.js');
    const check = err => err.partialText === '名前: 秋';
    assert.throws(() => extractTextFromJsonResponse({
        choices: [{ message: { content: '名前: 秋' }, finish_reason: 'length' }],
    }), check);
    const reply = new Response('data: {"choices":[{"delta":{"content":"名前: 秋"}}]}\n\ndata: {"choices":[{"finish_reason":"length"}]}\n\n');
    await assert.rejects(readSSEResponse(reply), check);
});

test('each role and legacy generation default to 32K and support independent overrides', async () => {
    const { outputLimit, sendIndependentRequest, sendMainApiRequest } = await import('../api-client.js');
    for (const role of ['reader','writer','editor','translator','legacy']) {
        assert.equal(outputLimit({}, role), 32768);
        assert.equal(outputLimit({ [role]: 64000 }, role), 64000);
        assert.equal(outputLimit({ [role]: -1 }, role), 32768);
    }
    const messages = [{ role: 'user', content: '原稿' }];
    for (const maxTokens of [undefined, 64000]) {
        const expected = maxTokens ?? 32768;
        await sendIndependentRequest({ url: 'https://example.test/v1', model: 'test', messages, maxTokens,
            fetchImpl: async (_, req) => {
                assert.equal(JSON.parse(req.body).max_tokens, expected);
                return Response.json({ choices: [{ message: { content: 'ok' } }] });
            } });
        const context = {
            generateRaw: async opts => { assert.equal(opts.responseLength, expected); return 'ok'; },
            ConnectionManagerRequestService: { sendRequest: async (_, __, limit) => {
                assert.equal(limit, expected);
                return 'ok';
            } },
        };
        await sendStProfileRequest({ profileId: 'profile', messages, maxTokens, context });
        await sendMainApiRequest({ messages, maxTokens, context, tavernHelper: { generateRaw: assert.fail } });
    }
});

test('truncated ST responses retain any visible text', async () => {
    const context = { ConnectionManagerRequestService: { sendRequest: async () => ({
        content: '未完成', finish_reason: 'length',
    }) } };
    await assert.rejects(sendStProfileRequest({ profileId: 'test', context }), err => err.partialText === '未完成');
});
