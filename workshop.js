// Persona Weaver's writing desk. Only the selected text travels with each assignment.
// No ST preset macros, extension scripts, chat presets or API credentials live here.
export const ROLES = {
    reader: '美波里 · 读稿',
    writer: '真寻 · 主笔',
    editor: '美夜 · 审稿',
    translator: '译者 · 中文定稿',
};

export const LESSONS = [
    {
        id: 'voice', title: '本人开口', detail: '留住他说话的习惯和详略',
        text: 'まひろ、本人が口を開いたら、あとはその人に任せよう。伝記を書く人なら何ページも費やすような出来事を、当人はひと言で済ませてしまうかもしれない。一方で、誰も気に留めなかったことを今も誰かに話したがっている。私はそっちも聞いてみたい。三人称で一人に寄り添うときも、地の文にはその人自身の言葉遣いを残してほしい。',
    },
    {
        id: 'canon', title: '开局与原作', detail: '分清当时、后来和改设', reader: true,
        text: 'みはり、今回の物語が始まるページに栞を挟んで、そこから前を読み返してみて。これから起こることは「まだ起こっていない」と予告する必要もないよ。作者が今回変えた設定はそのまま受け取ろう。以前からの好みや服装や付き合いには、以前からのいきさつがある。出典や年代に自信がなければ、確かなところまででいい。',
    },
    {
        id: 'limits', title: '各人知道的事', detail: '读者知道的未必是角色知道的', reader: true,
        text: '自分で見たこと、人から聞いたこと、自分でそう思ったこと。読者は事情を知っていても、今日会ったばかりの人は「疲れた」としか聞いていないかもしれない。本人の言葉にはその日までに知り得たことだけを。会話中の憶測も、繰り返すうちに事実にしないでおこう。',
    },
    {
        id: 'life', title: '自己的日子', detail: '保留个人喜好，关系按交情写',
        text: 'みよ、今日あの人たちに会わなかったら、この人は何をして過ごすつもりだったんだろう。古い友達には古いなりの親しさがある。周りの人にも学校や仕事があって、別の誰かを待たせているかもしれない。これから出会う人の席は今は要らない。好感を持ってもらおうと、世話や仲裁を何でも引き受けさせないで。面倒だと言った人が気を変えて手伝っても、いちいち照れ隠しだとからかうことはない。',
    },
    {
        id: 'weight', title: '念头的轻重', detail: '少替人物补原因、下结论', reader: true,
        text: '九年バイオリンを習ったと聞いても、弾くのが好きかどうかはまだ分からない。本人がそこまでしか話していなければ、それで一文になる。同じ人にたまたま起きた二つのことを、原因と結果でつなぐ必要はない。「たまにはそう思う」の「たまには」を大事に。「少し残念」を一生の悔いに変えず、明日のことは明日決めてもらおう。',
    },
    {
        id: 'past', title: '前世与今生', detail: '识别转生、性转和记忆归属', reader: true, auto: true,
        text: '「もう慣れた？」と聞かれるたびに、まず「何のこと？」と聞き返したくなる、とまひろは言う。二度の子供時代を覚えている人が「小さい頃」と言うとき、どちらの家を思い出しているんだろう。前世を語るときの一人称もやはり本人のものだ。創作を頼まれたら、今出会ったことに、以前は別の立場で出会っていなかったか、その人らしい思いがあれば拾ってほしい。\n手慣れていることと、居心地がいいことは別々に考えられる。年数で馴染み具合を決めたり、懐かしさを苦悩にしたりしないで。適応の総評も要らない。前世の性別から好みや自認、寿命、記憶が戻った時期は決まらない。体や記憶を共有する人がいても、誰の人生と感じるかはそれぞれ。設定に書かれた範囲を大事に。',
    },
    {
        id: 'prose', title: '叙述与对白', detail: '让原话和动作自己说明白',
        text: '読みやすい今の日本語で。家族に話す時と先生に話す時で、呼び方も文の長さも変わる。地の文に洒落っ気があっても、登場人物全員に気の利いたことを言わせなくていい。口論を要約するより、聞きたい台詞を何往復か。伝わった言葉をあとから解説しないで。間を秒で測ったり、話すたびに眼鏡を押し上げさせたりしなくていい。',
    },
    {
        id: 'trim', title: '删掉空话', detail: '一个意思写一回，写到实处就停',
        text: '「昔の習慣が今も残っている」と読むと、たとえば、と聞きたくなる。一つ挙げられるなら、それをそのまま書こう。材料にないならこの一文を省けばいい。長い前置きと結論を取ったら真ん中のひと言で足りることがある。本文は比喩、飾りの星印、ダッシュ、括弧の心理評を控えめに。書式に必要な記号は残す。',
    },
    {
        id: 'record', title: '只整理已有事实', detail: '不补写经历，适合从聊天或旧稿整理', reader: true, off: true,
        text: '資料と作者の指定にある事実、本人の言葉だけを整理する。空白は空白のままで。新しい生い立ちや好み、心情を付け足さない。',
    },
];

export const FORMATS = {
    brief: '简版 YAML',
    template: '我的模板',
    layers: '四层人设',
    prose: '单段或自定',
};

export function normalizeWorkshop(raw = {}) {
    const { mode, format, routes = {}, edits = {}, flags = {} } = raw || {};
    const settings = {
        mode: ['agent', 'direct', 'legacy'].includes(mode) ? mode : 'agent',
        format: Object.hasOwn(FORMATS, format) ? format : 'brief',
        flags: {}, edits: {}, routes: {},
        autoTranslate: raw?.autoTranslate !== false,
        translationStyle: typeof raw?.translationStyle === 'string' ? raw.translationStyle : '',
        adoptEdits: raw?.adoptEdits === true,
    };
    for (const { id, off, auto } of LESSONS) {
        const v = flags?.[id];
        settings.flags[id] = typeof v === 'boolean' ? v : auto ? 'auto' : !off;
        if (typeof edits?.[id] === 'string' && edits[id].trim()) settings.edits[id] = edits[id].trim();
    }
    for (const role of Object.keys(ROLES)) {
        const { source, model } = routes?.[role] || {};
        const inherit = role === 'editor' ? 'reader' : role === 'reader' ? 'writer' : 'current';
        const choice = typeof source === 'string' && (
            ['current', 'main'].includes(source) || /^(?:st|independent):.+$/.test(source)
            || (role !== 'writer' && source === 'writer') || (['editor', 'translator'].includes(role) && source === 'reader')
        );
        settings.routes[role] = {
            source: choice ? source : inherit,
            model: choice && typeof model === 'string' ? model.trim() : '',
        };
    }
    return settings;
}

// Resolve only roles the job really needs. Missing or deleted profiles are never
// silently replaced with a more expensive or unrelated connection.
export function resolveRoute(role, settings, catalog) {
    const route = settings.routes[role];
    const choice = route.source;
    let config;
    if (choice === 'writer' || choice === 'reader') {
        config = resolveRoute(choice, settings, catalog);
    } else if (choice === 'current') {
        config = { ...catalog.current };
    } else if (choice === 'main') {
        config = { apiSource: 'main' };
    } else if (choice.startsWith('st:')) {
        config = { apiSource: 'st_profile', stProfileId: choice.slice(3) };
    } else {
        const item = catalog.independent.find(p => String(p.id) === choice.slice(12));
        if (!item) throw new Error(ROLES[role] + '的独立配置已删除，请重新选择。');
        config = { apiSource: 'independent', indepApiUrl: item.url, indepApiKey: item.key, indepApiModel: item.model };
    }
    if (config.apiSource === 'independent') {
        if (route.model) config.indepApiModel = route.model;
        if (!config.indepApiUrl?.trim() || !config.indepApiModel?.trim()) throw new Error(ROLES[role] + '缺少地址或模型名。');
        config.label = config.indepApiModel;
    } else {
        if (route.model) throw new Error(ROLES[role] + '的模型名覆盖只适用于独立 API，请清空或改选独立配置。');
        if (config.apiSource === 'st_profile') {
            const item = catalog.st.find(p => String(p.id || p.name) === config.stProfileId);
            if (!item) throw new Error(ROLES[role] + '的酒馆连接不可用，请重新选择。');
            config.label = '连接 · ' + (item.name || item.id);
        } else if (config.apiSource === 'main') {
            config.label = '酒馆主 API';
        } else throw new Error('未知的 API 来源');
    }
    return config;
}

export function getLessons(job) {
    const { flags } = job.settings;
    const material = [job.request, job.originalRequest, job.current, job.agreements].join('\n');
    const hasPast = /前世|上辈子|上輩子|转[世生]|轉[世生]|胎穿|性[转轉]|(?:^|[^a-z])ts(?:[^a-z]|$)|previous life|reincarnat/i.test(material);
    return LESSONS.filter(({ id }) => flags[id] === true || (id === 'past' && flags[id] === 'auto' && hasPast));
}

export const JP_LAYERS = ['【基本情報】', '【人物と来歴】', '【作例】', '日常の一場面', '仮の場面', '複合場面'];
export const ZH_LAYERS = ['【信息区】', '【人设与背景故事区】', '【示例区】', '日常短场景', '虚拟场景', '复合场景'];
export const JP_LORE = ['## 演じるための覚書', '## 身分と生活', '## 性格と話し方', '## 人間関係と知識の範囲', '## 登場のきっかけの候補', '## 出典と未確定事項'];

export const TRANSLATION_STYLE = '请用干净、自然、富有表现力的现代汉语。读来能听见这个人亲口说话。把日语敬体、称呼和省略的主语放回人物关系里处理，按中文习惯安排语序和拟声词。保留原文的「」和对话节奏。人物只说有一点可惜，就只写那一点。动作写到意思清楚为止，少用过细的身体部位和精确到秒的停顿。笑话留给说这话的人，别替他解释。';

export function formatInstruction(job) {
    if (job.selection) return '選択部分を置き換える日本語だけを返す。全体は参照用。前後を繰り返さず、段落や字下げを保つ。';
    if (job.schema) return '空の YAML テンプレートだけを書く。' + (job.current ? '元のキーは残し、指定箇所だけ変更する。' : '長く使える項目を少しだけ。キーは短い日本語で、値は空に。毎日変わる状態、細かい動作、体の各部や年齢ごとの欄は要らない。');
    if (job.refine) return '元の体裁、項目名、順序、人称を保つ。直すのは依頼の箇所だけ。本文全体を日本語で返す。複数人の区切りも保つ。';
    if (job.framework) return '指定の六つの Markdown 見出しを順に使う。登場案は候補のまま。設定と新しい提案を分ける。';
    if (job.settings.format === 'prose') return '依頼に書かれた体裁で、その部分の本文だけを。指定がなければ見出しを立てず、一段落で。';
    if (job.settings.format === 'layers') return [
        '冒頭一行には' + (job.npc ? '氏名と身分' : '人物名 ＝ ' + job.userName) + '。その人の日常をひと言添える。',
        '【基本情報】すぐに引ける資料を数点、ハイフンで。本人が本当に言い添えたいことだけひと言。',
        '【人物と来歴】本人の一人称で三、四段落。小見出しは不要。話したいところから。資料を読み上げない。',
        '【作例】話し方をひと言、「日常の一場面」「仮の場面」「複合場面」の順にそれぞれ違う会話例。普段の話し方を聞く。次はいつもと違うところで。最後は二つの用事がかち合ったらどうするか。動作の主語は名前、内心は一人称。例は過去の事実に含めない。',
    ].join('\n');
    const common = 'YAML だけ。同じ階層の字下げを揃え、特殊文字を含む値は引用符かブロックスカラーで。' + (job.npc ? '複数人は一人ずつ、独立行の --- で区切る。' : '');
    return common + (job.settings.format === 'template'
        ? '指定テンプレートのキーの原文、順序、階層を変えずに日本語で値を埋める。根拠も創作の許可もなければ空でよい。'
        : '簡潔に。基本情報、性格、来歴、交友など必要な欄だけを短い日本語のキーで。中にさらに小見出しを設けない。日々変わる状態や体の各部、細かな仕草の一覧は要らない。');
}
