# 🧙‍♂️ Persona Weaver (User人设生成器)

[中文] | [English](#english)

SillyTavern 原生扩展插件。旨在利用 AI 智能生成、深度润色和管理您的 User Persona（用户人设），支持智能对比编辑与世界书自动联动。

## 真寻人设工坊 · v4.0

默认用 **Agent 协作**。可以直接用中文提要求，读稿、主笔和审稿用日语工作，最后由你选的译者交中文稿。写作过程和批注留在工坊里。你确认后，再把稿件写进人设或世界书。

### 先选模型

在 **API → 输出上限** 中可分别调整读稿、主笔、审稿、翻译和旧版，每项默认 32768 tokens。若模型拒绝这个值，请按它支持的范围修改。主 API 的纯文字请求优先使用酒馆原生接口，图片或仅支持酒馆助手时沿用酒馆设置。服务端没有返回的文字无法恢复。

在 **API** 页保存独立连接，或用酒馆里已有的连接配置。点人设页的 **分工与写法** 或直接打开 **工坊**，分别指定四个角色。使用同一个独立 API 时，各自填模型名就能分工。使用酒馆连接时，模型由对应的连接决定。

| 角色 | 负责什么 | 初次使用 |
| --- | --- | --- |
| 美波里 · 读稿 | 读要求和材料，摘录开局事实，给出原文检索词 | 跟随主笔，建议改选便宜的模型 |
| 真寻 · 主笔 | 结合原文与读稿摘记写日文稿 | 跟随 API 页，适合你最擅长日文写作的模型 |
| 美夜 · 审稿 | 核对原句和材料，提出局部修改 | 跟随读稿 |
| 译者 · 中文定稿 | 只读定稿和翻译要求，译成简体中文 | 跟随 API 页，可以独立指定模型和中文译笔 |

页面会列出即将使用的连接或模型。首次使用请先看一眼，四个角色可能共用同一模型。插件不会按名称猜测模型价格。已指定的连接失效时，工坊会在该步暂停，等你重新指定。开启 LoreCodex 查书后，书库自身的检索另计。

| 写作方式 | 工坊正常请求次数 | 交稿 |
| --- | ---: | --- |
| Agent 协作 | 4 | 读稿、写作、审稿、翻译各一次 |
| 关闭自动翻译的 Agent | 3 | 日文原稿 |
| 单次直出 | 1 | 主笔直接用日文写 |
| 只读审稿、只审日文、只译日文 | 每项 1 | 分别核对编辑区、核对原稿、重译原稿 |

**旧版提示词**保留原系统页的生成方式，语言由旧提示词决定。工坊的分工和断点只用于 Agent 和单次直出。

### 写人设和改稿

- **开局与写作约定**可以写时间点、改设和想保留的原句。工坊页的写法可逐段开关、编辑和恢复。前世与今生默认按委托和来稿自动启用。只整理事实时可单独开启「只整理已有事实」。
- **简版 YAML** 只留少数常用栏目。还有「我的模板」「四层人设」「单段或自定」。开启同人框架时使用专用六段格式。YAML 校验使用酒馆自带的 YAML 解析器。
- **参考**沿用角色卡、选择的世界书、开场白和聊天范围。长材料按读稿检索词选段。勾选的头像只供主笔参考。译者收不到单独的角色卡、书库、聊天记录、读稿摘记或头像。
- **审稿**默认只给建议。可点「对比日文修改」逐处决定，或提前开启自动采用。重复、定位不到、相互重叠或破坏格式的建议会被跳过。编辑完「日文原稿」后可单独重译。在「工坊 → 中文译笔」里写译文偏好。
- **局部润色**时选中编辑区的文字，点浮动的修改按钮，再输入要求。主笔只交选中的片段，译者只译该片段。其余内容由插件原样拼回。编辑区已有内容时先展示差异。手动保存记录会一起保存日文原稿和写作约定。

### 中断后继续

**从 v4.0.0 恢复被模板拦下的日文稿**　更新后在原浏览器、原对话和原模式打开人设页，检查保留的文字，点 **用现稿继续**。已完成的读稿和查书会复用，主笔不会重写。栏目名、顺序或层级不同只在批注里提示。审稿和翻译按实际日文稿核对。没有找到旧进度时，也可以展开 **粘贴已有日文稿**，贴入备份后点 **只译这份日文稿**。

每个角色、聊天、User 或 NPC 模式以及模板编辑状态各自保留一份未完成进度。可按「停止」暂停，回到同一浏览器的原对话和模式后点 **从这里继续**。可先在工坊换模型。已完成的步骤会复用，失败的步骤才重试。继续时，未完成的读稿、写作或审稿仍会读取当前选中的参考材料。

- 读稿、查书或审稿失败，可以跳过。自动翻译失败，可以仅保留日文稿，稍后另译。
- 返回内容不完整或格式有误时，可展开「查看或修正上一步的返回」。修好主笔的内容后点 **用现稿继续**，其他步骤点 **用修正稿继续**。这一步只在本地重新校验，后续需要的模型仍会照常调用。点 **重新请求主笔** 才会再次调用写作模型。
- 尚未确认对比就关了页面，可重新打开对比，不会再次生成。对比中临时勾选的取舍请先确认再关闭。
- 进度存在当前浏览器，包含本次委托、必要的旧稿、已取得的书库摘录和各步输出。不会另存连接密钥。清空网页数据会清掉进度。空间不足时会提示，请在离开前复制稿件。中止请求后，服务商可能仍会对已生成的部分计费。

离线测试可在仓库根目录运行 `node --test tests/*.mjs`。


## ✨ 核心功能

*   **AI 智能生成**：根据简单的自然语言描述（或内置 YAML 模版），自动生成结构化、高质量的用户人设。
*   **深度润色 & 智能对比**：
    *   对现有设定不满意？输入修改意见，AI 智能重写。
    *   提供 **Diff (差异对比)** 视图，直观展示修改前后的变化，支持选择性保留或直接编辑。
*   **草稿箱系统**：手动保存稿件，随时回填。
*   **世界书联动**：自动检测当前绑定的世界书，将设定作为条目一键写入，实现剧情深度绑定。
*   **独立 API 支持**：支持配置独立的 API（如 OpenAI、DeepSeek 等）进行后台生成，不占用主对话的上下文和模型配置。
*   **移动端适配**：优化的 UI 设计，支持手机端触摸滑动与悬浮操作。

## 📦 安装方法

1.  **前置需求**：建议安装并启用 [TavernHelper (JS-Slash-Runner)](https://github.com/n0vi028/JS-Slash-Runner) 插件以获得最佳的世界书操作体验（非强制，但推荐）。
2.  打开 SillyTavern 的 **Extensions (扩展)** 页面。
3.  点击 **Install Extension**。
4.  在 URL 栏输入本仓库地址：`https://github.com/yunx738/st-persona-weaver`
5.  点击 **Save** 并刷新页面。

## 📖 使用简述

1.  安装后，输入框上方会出现 **魔棒图标** (<i class="fa-solid fa-wand-magic-sparkles"></i>)，点击即可打开面板。
2.  **生成**：在编辑页输入您的要求，点击生成。
3.  **润色**：选中生成结果中的某段文字，点击浮现的“修改”按钮，或直接在下方输入意见进行润色。
4.  **保存**：点击“保存”将结果存入草稿，或点击“覆盖当前人设”直接应用。

---

<a name="english"></a>
## English

**Persona Weaver** is a native extension for SillyTavern that uses AI to help create, refine, and manage User Personas, with automatic World Info synchronization.

### Workshop v4

Agent mode is the default. The reader, writer and reviewer work in Japanese. The final translator renders the Japanese manuscript in Simplified Chinese. Use the workshop tab to assign models and customize the writing modules or translation style. By default all four roles can use the same connection. Choose a low-cost reader profile for both reading and reviewing, a strong writer, and a translator you like.

Agent mode normally makes four model requests, or three with automatic translation disabled. Direct mode makes a single writing request. The original remains editable and can be translated separately. Optional LoreCodex retrieval is billed separately if applicable. The legacy mode retains the old prompts.

An interrupted job can be resumed from the same browser, chat and mode. You can change the failed model, skip optional steps or fix a partial response locally. The current job, including relevant reference excerpts, is checkpointed in browser storage. Keep a copy of important work before clearing site data.

### ✨ Features

*   **AI Generation**: Automatically generate detailed, structured User Personas (YAML) based on simple prompts or templates.
*   **Smart Refinement & Diff View**: 
    *   Refine your persona with natural language instructions.
    *   **Smart Contrast**: Visually compare the original vs. refined text side-by-side, allowing you to selectively apply changes or edit directly.
*   **Drafts System**: Auto-save your generation history to the Drafts tab. Never lose an idea again.
*   **World Info Sync**: Automatically detects bound World Info books and allows one-click saving of your persona as an entry.
*   **Independent API**: Supports configuring a separate API (e.g., OpenAI, DeepSeek) for generation tasks, keeping your main chat context free.
*   **Mobile Friendly**: Optimized UI for touch screens and mobile devices.

### 📦 Installation

1.  **Prerequisite**: [TavernHelper (JS-Slash-Runner)](https://github.com/n0vi028/JS-Slash-Runner) is recommended for full World Info features.
2.  Open **Extensions** in SillyTavern.
3.  Click **Install Extension**.
4.  Paste the repo URL: `https://github.com/yunx738/st-persona-weaver`
5.  Click **Save** and reload.

## 📄 License

MIT License
