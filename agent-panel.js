import { SKIPS, hasWriterReply } from './workshop-progress.js';
import { FORMATS, LESSONS, ROLES, normalizeWorkshop, resolveRoute, TRANSLATION_STYLE } from './workshop.js';

const STORE = 'pw_workshop_v1';
const choices = (select, values, current) => {
    select.replaceChildren(...values.map(([value, name]) => new Option(name, value)));
    if (!values.some(([value]) => value === current)) select.add(new Option('原配置已删除，请重新选择', current));
    select.value = current;
};

export function mountWorkshop(root, { catalog, info, save, run, cancel }) {
    const $ = selector => root.querySelector(selector);
    const element = $('#pw-workshop');
    let original;
    try { original = JSON.parse(localStorage.getItem(STORE)); } catch { /* first run */ }
    const settings = normalizeWorkshop(original);
    if (!original && info().customTemplate) settings.format = 'template';
    const persist = () => save(STORE, JSON.stringify(settings));
    let busy = false;
    let selected = null;
    let showDraft = null, showReview = null;

    element.innerHTML = `
        <div class="pw-ws-bar">
            <select id="pw-ws-mode" aria-label="写作方式">
                <option value="agent">Agent 协作</option>
                <option value="direct">单次直出</option>
                <option value="legacy">旧版提示词</option>
            </select>
            <select id="pw-ws-format" aria-label="人设格式"></select>
            <button type="button" id="pw-ws-setup">分工与写法</button>
        </div>
        <div id="pw-ws-summary" class="pw-ws-muted"></div>
        <details id="pw-ws-agreement-box"><summary>开局与写作约定</summary>
            <textarea id="pw-ws-agreement" rows="3" placeholder="例如：写到初中毕业前。保留我写的家世。其余等故事发生时再说。"></textarea>
        </details>
        <div class="pw-ws-row" id="pw-ws-selection" hidden><span></span><button type="button">取消选区</button></div>
        <details id="pw-ws-original"><summary>日文原稿</summary>
            <textarea id="pw-ws-japanese" rows="9" lang="ja" spellcheck="false" aria-label="编辑日文原稿" placeholder="可直接粘贴写好的日文稿，单独审稿或翻译。"></textarea>
            <div class="pw-ws-row">
                <button type="button" id="pw-ws-translate">只译这份日文稿</button>
                <button type="button" id="pw-ws-review-jp">只审这份日文稿</button>
            </div>
        </details>
        <div id="pw-ws-live" class="pw-ws-row" hidden>
            <span role="status"></span><button type="button" class="pw-ws-stop">停止</button>
        </div>
        <section id="pw-ws-paused" hidden>
            <strong></strong><p></p>
            <details hidden><summary>查看或修正上一步的返回</summary>
                <textarea id="pw-ws-partial" spellcheck="false" rows="6"></textarea>
                <button type="button" id="pw-ws-repair">用修正稿继续</button>
            </details>
            <div class="pw-ws-row">
                <button type="button" id="pw-ws-resume">继续</button>
                <button type="button" id="pw-ws-retry" hidden>重新请求主笔</button>
                <button type="button" id="pw-ws-skip">跳过</button>
                <button type="button" id="pw-ws-discard">放弃进度</button>
            </div>
        </section>
        <details id="pw-ws-log" hidden><summary>读稿与批注</summary><div></div></details>
        <div class="pw-ws-row" id="pw-ws-tools">
            <button type="button" id="pw-ws-audit">只读审稿</button>
            <button type="button" id="pw-ws-compare" hidden>对比日文修改</button>
            <button type="button" id="pw-ws-recover" hidden>采用日文稿</button>
        </div>`;
    const page = $('#pw-view-workshop');
    page.innerHTML = `<div class="pw-scroll-area pw-ws-settings">
        <div class="pw-ws-row"><h3>真寻人设工坊</h3><button type="button" id="pw-ws-back">回到人设</button></div>
        <div class="pw-ws-muted">把最擅长写作的模型留给真寻。读稿和审稿可以共用一款便宜的模型。在「API」页保存连接后，就能在这里选择。</div>
        <section class="pw-ws-roles"></section>
        <div class="pw-ws-muted">独立 API 可单独填模型名，留空就沿用配置。选酒馆连接时，模型由连接决定。所选材料会交给参与本次工作的模型，头像只交给主笔。</div>
        <div class="pw-ws-checks">
            <label><input type="checkbox" id="pw-ws-auto">Agent 完稿后自动译成中文</label>
            <label><input type="checkbox" id="pw-ws-adopt">自动采用能逐字定位的审稿修改</label>
        </div>
        <details id="pw-ws-style"><summary>中文译笔</summary>
            <textarea id="pw-ws-trans-style" rows="5" aria-label="中文翻译要求"></textarea>
            <button type="button">恢复原文</button>
        </details>
        <h3>用哪几种写法</h3>
        <div class="pw-ws-muted">前三位用日语工作，点开可修改各段提示。勾选和改动保存在当前浏览器。旧版提示词模式保留原来的酒馆预设和系统提示词。</div>
        <section class="pw-ws-lessons"></section>
    </div>`;
    const mode = $('#pw-ws-mode'), format = $('#pw-ws-format');
    mode.value = settings.mode;
    choices(format, Object.entries(FORMATS), settings.format);
    for (const [id, key] of [['auto', 'autoTranslate'], ['adopt', 'adoptEdits']]) {
        const box = $('#pw-ws-' + id);
        box.checked = settings[key];
        box.onchange = () => { settings[key] = box.checked; persist(); refresh(); };
    }
    const style = $('#pw-ws-trans-style');
    style.value = settings.translationStyle || TRANSLATION_STYLE;
    style.oninput = () => { settings.translationStyle = style.value.trim(); persist(); };
    $('#pw-ws-style button').onclick = () => { style.value = TRANSLATION_STYLE; style.oninput(); };
    const routes = {};
    for (const role of ['writer', 'reader', 'editor', 'translator']) {
        const row = document.createElement('label');
        row.innerHTML = `<strong>${ROLES[role]}</strong><select aria-label="${ROLES[role]} 连接"></select>
            <input type="text" autocomplete="off" placeholder="可选，独立 API 模型名" aria-label="${ROLES[role]} 模型名">
            <small></small>`;
        $('.pw-ws-roles').append(row);
        const [source, model, hint] = [row.querySelector('select'), row.querySelector('input'), row.querySelector('small')];
        routes[role] = { source, model, hint };
        model.value = settings.routes[role].model;
        source.onchange = () => {
            settings.routes[role] = { source: source.value, model: '' };
            model.value = '';
            persist();
            refresh();
        };
        model.oninput = () => {
            settings.routes[role].model = model.value.trim();
            persist();
            refresh();
        };
    }
    for (const entry of LESSONS) {
        const row = document.createElement('div');
        row.className = 'pw-ws-lesson';
        row.innerHTML = `<select aria-label="${entry.title}"></select>
            <details><summary>${entry.title}<small>${entry.detail}</small></summary>
            <textarea rows="6" aria-label="${entry.title}的写法"></textarea>
            <button type="button">恢复原文</button></details>`;
        $('.pw-ws-lessons').append(row);
        const select = row.querySelector('select'), area = row.querySelector('textarea');
        choices(select, [...(entry.auto ? [['auto', '自动']] : []), ['true', '开启'], ['false', '关闭']], String(settings.flags[entry.id]));
        area.value = settings.edits[entry.id] || entry.text;
        select.onchange = () => {
            settings.flags[entry.id] = select.value === 'auto' ? 'auto' : select.value === 'true';
            persist();
        };
        area.oninput = () => {
            if (area.value.trim() && area.value !== entry.text) settings.edits[entry.id] = area.value;
            else delete settings.edits[entry.id];
            persist();
        };
        area.onblur = () => { if (!area.value.trim()) area.value = entry.text; };
        row.querySelector('button').onclick = () => { area.value = entry.text; area.oninput(); };
    }

    function refresh() {
        const cfg = catalog();
        const label = {};
        for (const [role, { source, model, hint }] of Object.entries(routes)) {
            const opts = [['current', '跟随 API 页'], ['main', '酒馆主 API']];
            if (role !== 'writer') opts.unshift(['writer', '与主笔相同']);
            if (role === 'editor' || role === 'translator') opts.unshift(['reader', '与读稿相同']);
            for (const item of cfg.st) opts.push(['st:' + (item.id || item.name), '连接 · ' + (item.name || item.id)]);
            for (const item of cfg.independent) opts.push(['independent:' + item.id, '独立 · ' + item.name]);
            choices(source, opts, settings.routes[role].source);
            try {
                const resolved = resolveRoute(role, settings, cfg);
                hint.textContent = label[role] = resolved.label;
                model.hidden = resolved.apiSource !== 'independent';
            } catch (err) {
                hint.textContent = err.message;
                label[role] = '需要配置';
                model.hidden = false;
            }
        }
        const { schema, framework, npc } = info();
        const legacy = settings.mode === 'legacy';
        element.classList.toggle('pw-ws-legacy', legacy);
        root.classList.toggle('pw-ws-brief', !legacy && !schema && (framework || settings.format !== 'template'));
        format.hidden = legacy || schema || framework;
        $('#pw-ws-audit').hidden = legacy || schema || !$('#pw-result-text').value.trim();
        const shape = schema ? '空模板 · ' : framework ? '同人框架 · ' : '';
        $('#pw-ws-summary').textContent = legacy ? '沿用系统页的提示词和预设。' : shape + (settings.mode === 'direct'
            ? '日文直出 1 次 · ' + label.writer + ' · 可另选翻译'
            : `${settings.autoTranslate ? 4 : 3} 次 · 读稿 ${label.reader} · 主笔 ${label.writer} · 审稿 ${label.editor}` + (settings.autoTranslate ? ' · 译中 ' + label.translator : ' · 仅日文'));
        if (!busy && !legacy) {
            $('#pw-btn-gen').textContent = (settings.mode === 'direct' ? '单次直出' : 'Agent 写作') +
                ' · ' + (schema ? '模板' : npc ? 'NPC' : 'User') + (info().chat && !schema ? ' · 聊天推断' : '');
        }
        if (!busy && legacy) $('#pw-btn-gen').textContent = schema ? '生成模板' : info().chat ? '聊天推断生成' : npc ? '生成 NPC 设定' : '生成 User 设定';
    }
    function clearSelection() {
        selected = null;
        $('#pw-ws-selection').hidden = true;
    }
    function setSelection(el) {
        if (el.selectionEnd <= el.selectionStart) return;
        selected = { start: el.selectionStart, end: el.selectionEnd, text: el.value };
        $('#pw-ws-selection').hidden = false;
        $('#pw-ws-selection span').textContent = '只改选中段落 · ' + el.value.slice(selected.start, selected.end).slice(0, 32);
    }
    $('#pw-btn-gen').addEventListener('click', () => { if (!busy) clearSelection(); });
    function clearJob() {
        clearSelection();
        showDraft = showReview = null;
        for (const id of ['compare','recover','log','live']) $('#pw-ws-' + id).hidden = true;
        $('#pw-ws-log div').replaceChildren();
        $('#pw-ws-log').open = false;
    }
    $('#pw-ws-selection button').onclick = clearSelection;
    $('#pw-ws-setup').onclick = () => $('.pw-tab[data-tab="workshop"]').click();
    $('#pw-ws-back').onclick = () => $('.pw-tab[data-tab="editor"]').click();
    $('#pw-ws-audit').onclick = () => run('audit');
    $('#pw-ws-compare').onclick = () => showReview?.();
    $('#pw-ws-recover').onclick = () => showDraft?.();
    $('.pw-ws-stop').onclick = cancel;
    $('#pw-ws-agreement').oninput = e => {
        info().data.agreements = e.target.value;
        save(info().key, JSON.stringify(info().data));
    };
    const originalBox = $('#pw-ws-original'), manuscript = $('#pw-ws-japanese');
    function updateOriginalLabel() {
        originalBox.querySelector('summary').textContent = manuscript.value.trim() ? '日文原稿' : '粘贴已有日文稿';
    }
    $('#pw-ws-translate').onclick = () => run('translate');
    $('#pw-ws-review-jp').onclick = () => run('auditJP');
    function storeJapanese(text, context) {
        const { data, key } = info();
        data.manuscript = { text, context };
        manuscript.value = text;
        updateOriginalLabel();
        save(key, JSON.stringify(data));
    }
    manuscript.oninput = () => {
        const { data, key, npc } = info();
        if (!data.manuscript) data.manuscript = { context: { format: 'prose', pasted: true, npc } };
        data.manuscript.text = manuscript.value;
        updateOriginalLabel();
        save(key, JSON.stringify(data));
    };
    mode.onchange = format.onchange = () => {
        settings.mode = mode.value;
        settings.format = format.value;
        clearJob();
        persist();
        refresh();
    };
    function switchContext() {
        clearJob();
        $('#pw-ws-agreement').value = info().data.agreements || '';
        manuscript.value = info().data.manuscript?.text || '';
        updateOriginalLabel();
        refresh();
    }
    function current() {
        return { settings: normalizeWorkshop(settings), agreements: $('#pw-ws-agreement').value, selected };
    }
    function status(label) {
        $('#pw-ws-live').hidden = false;
        $('#pw-ws-live span').textContent = label;
        $('#pw-ws-diff-status').textContent = label;
    }
    function report(label, text) {
        $('#pw-ws-log').hidden = false;
        const entry = document.createElement(text ? 'details' : 'p');
        if (!text) entry.textContent = label;
        else {
            const header = document.createElement('summary'), body = document.createElement('pre');
            header.textContent = label;
            body.textContent = text;
            entry.append(header, body);
        }
        $('#pw-ws-log div').append(entry);
    }
    function paused(job) {
        const box = $('#pw-ws-paused');
        box.hidden = !job || busy;
        if (!job || busy) return;
        const name = ROLES[job.stage] || ({ prepare: '读取材料', search: '查阅书库', apply: '确认对比' })[job.stage] || '整理稿件';
        const stages = Object.keys(job.done).map(k => ROLES[k]?.split(' · ')[1] || '查书');
        box.querySelector('strong').textContent = '待继续 · ' + name;
        box.querySelector('p').textContent = (job.cmd.request || '上次的委托').slice(0, 60) +
            (stages.length ? '　已处理 ' + stages.join('、') : '') + '。可先到工坊换模型。';
        const reusable = hasWriterReply(job);
        if (reusable) box.querySelector('p').textContent = '主笔已返回文字，请先看稿件是否完整。用现稿继续不会再次调用主笔。';
        $('#pw-ws-resume').textContent = reusable ? '用现稿继续' : job.stage === 'apply' ? '重新打开对比' : '从这里继续';
        $('#pw-ws-resume').disabled = false;
        $('#pw-ws-retry').hidden = !reusable;
        $('#pw-ws-repair').hidden = reusable;
        const skip = SKIPS[job.stage];
        $('#pw-ws-skip').hidden = !skip || (!!job.cmd.audit || job.kind === 'translate');
        $('#pw-ws-skip').textContent = skip || '';
        box.querySelector('details').hidden = !job.partial;
        box.querySelector('details').open = reusable;
        $('#pw-ws-partial').value = job.partial || '';
        $('#pw-ws-partial').oninput = e => {
            job.partial = e.target.value;
            $('#pw-ws-resume').disabled = reusable && !job.partial.trim();
            run('savePartial', job);
        };
    }
    for (const name of ['resume', 'retry', 'skip', 'repair', 'discard']) {
        $('#pw-ws-' + name).onclick = () => run(name);
    }
    function setBusy(value) {
        busy = value;
        root.classList.toggle('pw-ws-busy', busy);
        if (busy) paused(null);
        $('#pw-result-text').readOnly = busy;
        $('#pw-request').readOnly = busy;
        $('#pw-refine-input').readOnly = busy;
        for (const el of root.querySelectorAll('#pw-workshop select,#pw-workshop button:not(.pw-ws-stop),#pw-workshop textarea,#pw-view-workshop select,#pw-view-workshop input,#pw-view-workshop textarea,#pw-btn-gen,#pw-diff-confirm,#pw-diff-reroll,#pw-diff-cancel')) {
            el.disabled = busy;
        }
        for (const el of root.querySelectorAll('.pw-ws-stop,#pw-ws-diff-status')) el.hidden = !busy;
        if (!busy) refresh();
    }
    switchContext();
    return {
        root, paused, refresh, storeJapanese, switchContext, setBusy, clearJob, clearSelection, setSelection, current, report, status,
        get active() { return settings.mode !== 'legacy'; },
        recover(fn) { showDraft = fn; $('#pw-ws-recover').hidden = !fn; },
        compare(fn) { showReview = fn; $('#pw-ws-compare').hidden = !fn; },
    };
}
