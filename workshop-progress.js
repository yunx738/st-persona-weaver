// Only the unfinished job is kept for this character, chat and editing mode.
// Never serialize the provider catalog, API keys, reference images or entire chat.
const pending = new Map();
const prefix = 'pw_unfinished_v1:';

export function progressStore(identity, warn, storage = () => localStorage) {
    const key = prefix + identity;
    let warned = false;
    const fallback = () => {
        if (!warned) warn('浏览器无法保存进度，当前页面内仍可继续。请先复制稿件，再刷新或离开。');
        warned = true;
    };
    return {
        read() {
            if (pending.has(key)) return pending.get(key);
            try {
                const value = JSON.parse(storage().getItem(key));
                return value?.version === 1 && value.done && value.cmd ? value : null;
            } catch { fallback(); return null; }
        },
        save(value) {
            pending.set(key, value);
            try { storage().setItem(key, JSON.stringify(value)); }
            catch { fallback(); }
        },
        clear() {
            pending.delete(key);
            try { storage().removeItem(key); }
            catch { pending.set(key, null); fallback(); }
        },
    };
}

export function newProgress(kind, cmd, settings, info) {
    const { mode, format, autoTranslate, adoptEdits } = settings;
    const { chat, framework, schema, npc } = info;
    return {
        version: 1, id: Date.now(), kind, cmd, options: { mode, format, autoTranslate, adoptEdits },
        info: { chat, framework, schema, npc }, done: {}, stage: 'prepare', partial: '',
    };
}

export const SKIPS = { reader: '跳过读稿', search: '跳过查书', editor: '跳过审稿', translator: '仅保留日文' };

// v4.0.0 saved the raw writer reply in partial before enforcing the template.
// Reuse it on a normal resume. Only an explicit retry should pay for a rewrite.
export function hasWriterReply(progress) {
    return progress?.stage === 'writer' && !Object.hasOwn(progress.done, 'writer')
        && typeof progress.partial === 'string' && !!progress.partial.trim();
}

export function localReplyStage(progress, action) {
    if (action === 'repair' || (action === 'resume' && hasWriterReply(progress))) return progress.stage;
    return null;
}

export function skipStage(progress) {
    const { stage, done } = progress;
    if (stage === 'reader') done.reader = { notes: [], queries: [] };
    else if (stage === 'search') done.search = {};
    else if (stage === 'editor' && done.writer) done.editor = { edits: [] };
    else if (stage === 'translator' && done.writer) progress.options.autoTranslate = false;
    else throw new Error('这一步不能跳过。');
    progress.partial = '';
}

// A stage commits only after parsing and validation. A rejected request, abort or
// invalid document keeps its partial text apart from the last successful result.
export function journal(progress, save, signal) {
    let lastSave = 0;
    const persist = () => save(progress);
    function capture(value, force = false) {
        if (signal?.aborted) return;
        progress.partial = value;
        if (force || Date.now() - lastSave > 700) {
            lastSave = Date.now();
            persist();
        }
    }
    async function step(stage, work) {
        signal?.throwIfAborted();
        if (Object.hasOwn(progress.done, stage)) return progress.done[stage];
        progress.stage = stage;
        persist();
        const result = await work();
        signal?.throwIfAborted();
        progress.done[stage] = result;
        progress.partial = '';
        progress.stage = 'next';
        persist();
        return result;
    }
    return { capture, step, persist };
}
