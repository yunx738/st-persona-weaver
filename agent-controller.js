import { mountWorkshop } from './agent-panel.js';
import { ROLES, resolveRoute } from './workshop.js';
import {
    runWorkshop, translateDraft, translationContext, interruptible, selectionResult, validateDraft,
} from './persona-agent.js';
import { formatApiError } from './api-client.js';
import { progressStore, newProgress, skipStage, journal, localReplyStage } from './workshop-progress.js';

export function attachWorkshop(root, host) {
    const el = id => root.querySelector('#pw-' + id);
    const text = el('result-text');
    let active, pending, previous;
    let disposed = false;
    const panel = mountWorkshop(root, { ...host, run, cancel: () => active?.abort() });
    const japanese = el('ws-japanese');
    const storage = () => progressStore(host.identity(), host.warn);
    el('ws-stop-diff').onclick = () => active?.abort();
    function restore() {
        if (!active && root.isConnected) panel.paused(storage().read());
    }
    // Hand corrections made while paused supersede the saved machine draft.
    // Completed reviews are never applied again to a newly edited source.
    japanese.addEventListener('input', () => {
        if (active) return;
        const store = storage();
        const progress = store.read();
        if (!progress) return;
        if (progress.kind === 'translate') {
            progress.manuscript.text = japanese.value;
        } else if (progress.done.writer && host.info().data.manuscript?.context?.runId === progress.id) {
            progress.done.writer = japanese.value;
            if (progress.done.editor) progress.done.editor = { edits: [] };
        } else return;
        delete progress.done.translator;
        progress.partial = '';
        store.save(progress);
        restore();
    });
    function present(target, value, check, retry = false, store = null) {
        if (target.value === value) {
            store?.clear();
            return;
        }
        if (target.value.trim()) {
            pending = { target, before: target.value, check, store, id: store?.read()?.id };
            host.diff(target.value, value, retry);
        } else {
            check?.(value);
            host.write(value);
            store?.clear();
        }
    }
    function closeDiff() {
        if (pending?.store && pending.store.read()?.id === pending.id) pending.store.clear();
        pending = null;
        restore();
    }
    function confirm(value) {
        if (!pending) return false;
        const { target, before, check } = pending;
        if (target.value !== before) throw new Error('原文已经改动，请放弃这次对比再试。');
        check?.(value);
        if (target === text) host.write(value);
        else {
            target.value = value;
            target.dispatchEvent(new Event('input', { bubbles: true }));
            el('ws-original').open = true;
        }
        closeDiff();
        return true;
    }

    async function run(action, change) {
        if (disposed || active || host.busy()) return;
        const store = storage();
        const saved = store.read();
        if (action === 'savePartial') {
            if (saved) store.save({ ...saved, partial: change.partial });
            return;
        }
        if (action === 'discard') {
            if (window.confirm('放弃这次未完成的进度？已保存的日文稿和编辑区内容会保留。')) {
                store.clear();
                panel.clearJob();
                restore();
            }
            return;
        }
        const resume = ['resume', 'skip', 'repair', 'retry'].includes(action);
        if (resume && !saved) { restore(); return host.warn('当前对话没有未完成的任务。'); }
        const reroll = action === 'reroll';
        if (reroll && !previous) return;
        const { settings, agreements, selected } = panel.current();
        const info = host.info();
        if (resume) Object.assign(settings, saved.options);
        const kind = resume ? saved.kind : action;
        const { npc, chat, framework, schema } = resume ? saved.info : info;
        const { data } = info;
        const old = text.value;
        const translating = kind === 'translate';
        const audit = kind === 'audit' || kind === 'auditJP';
        const refine = kind === 'refine';
        const cmd = resume ? saved.cmd : reroll ? previous : {
            request: el(refine || audit ? 'refine-input' : 'request').value.trim(),
            originalRequest: refine ? el('request').value : '',
            current: kind === 'auditJP' ? data.manuscript?.text : (refine || audit || (chat && !schema) ? old : ''),
            selection: refine && selected ? { start: selected.start, end: selected.end } : null,
            refine, audit, agreements,
        };
        if (!resume && refine && selected && selected.text !== old) {
            panel.clearSelection();
            return host.warn('原文变了，请重新选择要修改的段落。');
        }
        if (!translating && !audit && !cmd.request && !chat && !(schema && !cmd.refine)) return host.warn('请写下这次的要求。');
        if (translating && !data.manuscript?.text?.trim() && !resume) return host.warn('请先生成日文原稿。');
        if (!resume && saved && !reroll && !window.confirm('还有未完成的任务。开始新任务将替换这次进度，已保存的日文稿和编辑区内容会保留。要开始吗？')) return;
        if (!reroll) { panel.clearJob(); previous = null; }
        const progress = resume ? saved : newProgress(kind, cmd, settings, info);
        if (action === 'skip') {
            try { skipStage(progress); } catch (err) { return host.warn(err.message); }
            Object.assign(settings, progress.options);
        }
        if (translating && !resume) progress.manuscript = { ...data.manuscript };
        const repair = localReplyStage(progress, action);
        if (repair && !progress.partial?.trim()) return host.warn('请先填入要继续使用的内容。');
        const session = host.identity();
        const controller = new AbortController();
        const { signal } = controller;
        const book = journal(progress, store.save, signal);
        const { step } = book;
        active = controller;
        book.persist();
        signal.addEventListener('abort', book.persist, { once: true });
        window.addEventListener('pagehide', book.persist);
        host.lock(true);
        panel.setBusy(true);
        const valid = () => {
            if (signal.aborted || !root.isConnected) throw new DOMException('已停止', 'AbortError');
            if (session !== host.identity() || text.value !== old) throw new Error('当前角色或原稿已变化，请回到原对话继续。');
        };
        let calls = 0;
        const report = ({ stage, label, detail }) => {
            valid();
            if (stage in ROLES) return;
            if (stage === 'warning' || stage === 'invalid') el('ws-log').open = true;
            panel.report(label, detail);
            if (stage === 'search') panel.status(label);
        };
        const debug = [];
        const auto = settings.mode === 'agent' && settings.autoTranslate && !audit;
        try {
            panel.status('读取委托与选中的材料…');
            el('ws-live').scrollIntoView({ block: 'nearest' });
            const providers = host.catalog();
            const plan = (translating ? ['translator'] : audit ? ['editor']
                : settings.mode === 'direct' ? ['writer']
                : ['reader', 'writer', 'editor', ...(auto ? ['translator'] : [])])
                .filter(role => !Object.hasOwn(progress.done, role) && role !== repair);
            const timeoutSec = host.timeout();
            const streaming = host.stream();
            const yaml = await host.yaml().catch(() => null);
            const ask = async (role, messages) => {
                valid();
                if (repair === role) return progress.partial;
                const config = resolveRoute(role, settings, providers);
                const title = (++calls) + '/' + plan.length + ' · ' + ROLES[role] + ' · ' + config.label;
                panel.status(title);
                panel.report(title);
                debug.push(title + '\n' + messages.map(m => '[' + m.role + ']\n' + (Array.isArray(m.content)
                    ? m.content.map(b => b.text || '[图片]').join('\n') : m.content)).join('\n'));
                el('debug-preview').value = debug.join('\n\n');
                const child = new AbortController();
                const stop = () => child.abort();
                signal.addEventListener('abort', stop, { once: true });
                const timer = setTimeout(stop, timeoutSec * 1000);
                let buffer = '';
                const onDelta = piece => {
                    if (!child.signal.aborted) book.capture(buffer += piece);
                };
                try {
                    const value = await interruptible(
                        () => host.request(role, messages, config, child.signal, streaming, onDelta,
                            text => { if (!child.signal.aborted) book.capture(text); }), child.signal);
                    valid();
                    if (typeof value !== 'string' || !value.trim()) throw new Error('模型返回空内容。');
                    book.capture(value, true);
                    return value;
                } catch (error) {
                    if (error?.partialText) book.capture(error.partialText, true);
                    if (child.signal.aborted && !signal.aborted) throw new Error('请求超时（' + timeoutSec + ' 秒）。');
                    throw error;
                } finally {
                    clearTimeout(timer);
                    signal.removeEventListener('abort', stop);
                }
            };
            const finish = (value, check) => {
                valid();
                progress.stage = 'apply';
                book.persist();
                host.raw(value);
                present(text, value, check, !translating && !!cmd.refine, store);
            };
            const translate = async (source, context) => {
                const output = await translateDraft(source, context, settings, { ask, yaml, signal, step });
                finish(output.text, output.check);
                panel.status('中文译稿已完成 · 本次 ' + calls + ' 次模型请求');
            };
            if (translating) {
                await translate(progress.manuscript.text, progress.manuscript.context);
                return;
            }
            // Once the Japanese text has been reviewed, translation and reopening a
            // comparison require no access to world books, avatars, chat or old APIs.
            const hasDraft = (progress.done.writer || repair === 'writer') && (progress.done.editor || settings.mode === 'direct');
            let material = {};
            if (!hasDraft) {
                material = await interruptible(() => host.prepare({ ...progress.info, ...cmd, kind }, signal), signal);
                const { template, userName, charName } = material;
                progress.material ??= { template, userName, charName };
            }
            valid();
            const job = { ...material, ...progress.material, ...cmd, schema, npc, chat, framework, settings };
            if (repair === 'writer') {
                // The writer already received the original lookup. Reuse it for
                // review even if the current LoreCodex switch has changed.
                job.lookup = !!progress.done.search;
            }
            const context = { ...translationContext(job), runId: progress.id };
            let source = '';
            const keep = value => {
                panel.storeJapanese(value, context);
                source = value;
                panel.recover(() => {
                    try {
                        const value = selectionResult(context, japanese.value);
                        validateDraft(value, job, yaml);
                        present(text, value, v => validateDraft(v, job, yaml));
                    } catch (err) { host.warn(err.message); }
                });
            };
            if (progress.done.writer !== undefined) validateDraft(selectionResult(job, progress.done.writer), job, yaml);
            const result = await runWorkshop(job, {
                yaml, signal, ask, step, search: material.search,
                report(event) {
                    report(event);
                    if (event.stage === 'draft') keep(event.detail);
                },
            });
            valid();
            if (result.edits.length && (kind === 'auditJP' || !audit)) {
                const useChanges = !audit && settings.adoptEdits;
                if (useChanges) keep(result.text);
                const base = useChanges ? result.text : result.draft;
                const alternative = useChanges ? result.draft : result.text;
                panel.compare(() => {
                    if (japanese.value !== base) return host.warn('日文原稿已经修改，请重新审稿。');
                    present(japanese, alternative, value => result.check(selectionResult(job, value)));
                });
            }
            if (audit) {
                el('ws-log').open = true;
                panel.status('审稿完成 · ' + result.edits.length + ' 条可定位建议 · 原稿未改');
                store.clear();
                return;
            }
            previous = cmd;
            if (auto) await translate(source, context);
            else {
                finish(selectionResult(context, source), result.check);
                panel.status('日文稿已完成 · 本次 ' + calls + ' 次模型请求');
            }
            if (cmd.refine && !reroll) el('refine-input').value = '';
        } catch (error) {
            if (disposed) return;
            book.persist();
            if (!root.isConnected) return;
            if (signal.aborted) panel.status('已暂停，可从中断处继续。');
            else {
                const msg = (ROLES[progress.stage] ? ROLES[progress.stage] + ' · ' : '') + formatApiError(error);
                panel.status(msg);
                host.warn(msg);
            }
        } finally {
            signal.removeEventListener('abort', book.persist);
            window.removeEventListener('pagehide', book.persist);
            active = null;
            if (!disposed) host.lock(false);
            if (!disposed && root.isConnected) {
                panel.setBusy(false);
                restore();
                if (!el('ws-paused').hidden && !pending) el('ws-paused').scrollIntoView({ block: 'nearest' });
            }
        }
    }
    restore();
    return {
        ...panel, get active() { return panel.active; }, run, confirm,
        refresh() { panel.refresh(); restore(); },
        switchContext() { panel.switchContext(); restore(); },
        clear() { storage().clear(); panel.switchContext(); restore(); },
        cancelDiff: closeDiff,
        get diffOpen() { return !!pending; },
        dispose() {
            if (disposed) return;
            disposed = true;
            if (active) {
                active.abort();
                host.lock(false);
            }
        },
    };
}
