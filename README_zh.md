<div align="center">

<a href="#快速开始30-秒上手">
  <img src="./assets/hero-banner.svg" alt="Kolv — 本地优先 AI 知识编译器与全场景共享外脑" width="100%" />
</a>

<br />

[![License: MIT](https://img.shields.io/badge/License-MIT-34d399?style=flat-square)](./LICENSE)
[![Node.js >=22.13](https://img.shields.io/badge/Node-%3E%3D22.13-818cf8?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![MCP 原生支持](https://img.shields.io/badge/MCP-8%20工具%20%7C%20Claude%20%C2%B7%20Cursor%20%C2%B7%20Codex-c084fc?style=flat-square)](./packages/mcp)
[![Obsidian 100% 兼容](https://img.shields.io/badge/Obsidian-100%25%20纯%20Markdown-a78bfa?style=flat-square)](./packages/core)
[![零 Docker](https://img.shields.io/badge/零%20Docker-内置%20node%3Asqlite-38bdf8?style=flat-square)](#系统架构)

[English](./README.md) · **简体中文** · [查看 Kolv 生成的源码地图](docs/code-map.md) · [Wiki 同步与审核](docs/wiki-sync.md#中文说明)

### 本地优先 AI 知识编译器 · 私有版 DeepWiki · 给所有 AI 用的共享外脑

把散乱的 PDF、网页、Obsidian 笔记、私有代码库与本机 AI 对话记录**持续编译成 100% 兼容 Obsidian 的纯 Markdown 活百科**——内置**原地生长知识图谱**、**Git 风格矛盾 Diff 审核门禁**、**行号级原文溯源直读**，并支持**一键带给任意 AI 使用**（ChatGPT / Claude / 豆包 / Gemini 上下文打包 + Claude Code / Cursor / Codex 自动接入 MCP）。默认本地推理，无需 Docker 和外置数据库。

</div>

---

<p align="center">
  <img src="./assets/demo-tour.gif" alt="Kolv 15 秒实机演示 — 知识图谱、DeepWiki 行号级溯源、矛盾 Diff 审核、溯源问答、使用与连接 AI" width="100%" />
</p>

---

## 为什么做 Kolv？

> **私有代码不敢传云端 DeepWiki；`CLAUDE.md` 代码一改就过期；传统切块 RAG 把新旧冲突文档混在一起胡说；建完却喂不给 AI 的笔记库终究沦为“电子松鼠仓”。**

- **100% 本地的私有版 DeepWiki 与多源编译器**：支持 PDF、文件夹、网页、GitHub PR、B站/YouTube 视频、本地 Git 仓库与本机 Claude Code / Codex 历史对话（自动脱敏 API Key、中英文密码与服务器 IP），生成按 PageRank 排序的架构百科与 Mermaid 依赖图。
- **Git 风格矛盾 Diff 门禁与防腐烂检测**：无冲突更新自动合入，遇到新旧观点/架构冲突自动拦截进 **Diff 审核箱**，红绿对比人工拍板并提交 Git 快照；`kolv drift` 将 `git diff` 精准映射到受影响的过时词条。
- **交互式行号级原文溯源（Citation Pinning）**：正文悬浮 `[^1]` 即看原文摘要，点击高亮对应溯源卡片，点 **`查看原文上下文`** 直接在卡片内展开带行号的真实本地源码片段并可一键在访达/资源管理器定位。
- **全场景「使用与连接 AI」出口**：
  - **写方案 / 做研究 / 网页版 AI 用户**：按当前任务与 Token 预算一键生成高密度 **Context Pack**（比全库直塞节省 85%–99% 上下文），一键复制粘给 ChatGPT / Claude / 豆包 / Gemini 直接用；
  - **编程 AI 用户**：弹窗内选项目文件夹一键自动写入 `.mcp.json` / `.cursor/mcp.json` 与托管规则块（`CLAUDE.md` / `.cursor/rules/kolv-memory.mdc` / `AGENTS.md`），绝不覆盖你手写的已有规则。
- **零锁定、零外置数据库**：纯 Markdown 为唯一事实源 + Node 22 内置 `node:sqlite`（FTS5 + 384 维本地/神经向量 RRF + 1-hop 图谱）；`@kolv/core` 运行时仅 **1 个依赖（`unpdf`）**。

---

## 快速开始（30 秒上手）

> 环境要求：**Node.js >= 22.13**（原生免 Flag 内置 `node:sqlite`，无需 Docker，无需 C++ 编译）。
> 如果当前 Node 构建未包含 SQLite FTS5，Kolv 会以子串匹配替代 BM25，并保留向量检索。

### 从源码构建并体验内置演示库

```bash
git clone https://github.com/zhangguiping-xydt/kolv.git
cd kolv
pnpm install --frozen-lockfile  # 使用 pnpm 9
pnpm build
pnpm serve
# ➜ 浏览器打开 http://127.0.0.1:4789（内置 2 套中英双语交互演示库，无需任何 API Key）
```

### 核对知识变化并把经验交给下一个助手

在构建好的项目根目录运行。以下例子使用临时目录、本地编译器和两份独立的 Markdown 文件。

```bash
lab=$(mktemp -d)
mkdir "$lab/notes"
printf '当前 订单存储：MySQL\n' > "$lab/notes/runbook.md"
printf '订单存储计划迁移至PostgreSQL。\n' > "$lab/notes/plan.md"
kolv_demo() { node packages/cli/dist/index.js "$@" --vault "$lab/wiki"; }
kolv_demo init "$lab/wiki" --no-git
kolv_demo compile "$lab/notes" --provider local-heuristic --auto-accept
kolv_demo recall 订单存储
kolv_demo remember 订单存储 --solution '切换前核对复制延迟' --verification '预演的八次查询结果一致' --evidence runbook --agent assistant-A
kolv_demo review
# 核对经验后，用上一步显示的提案编号替换 ID
kolv_demo review --accept ID
kolv_demo pack 订单存储 --mode brief --lang zh
```

- **变化与冲突**。在另一终端运行 `node packages/cli/dist/index.js watch <笔记目录> --vault <知识库>`，或修改文件后再次编译。计划不改变当前值。改变或移除当前值会触发审核。同一来源的新编译提案取代旧编译提案，独立助手提案保留。若已接受的材料仍互相矛盾，提示里暂不采用任何一个值。
- **跨会话交接**。助手连接同一个知识库。MCP 的 `kolv_propose_knowledge` 可提交 `slug`、`title`、`reason`、`agentName` 和 `lesson: { solution, verification, evidence }`，此时省略 `body`。附上已入库的依据页标识或已索引的代码路径，共 1 至 8 项。验证记录由提交者提供，Kolv 不执行验证命令。审核通过后可用 `kolv_get_context_pack` 的 `mode=memory` 加 `task` 核对。依据变化、被质疑或已知本地文件丢失时暂停推荐。重新核实后用原经验页标识再次提交。
- **证据**。在「使用与连接 AI」输入主题，展开「核对依据、历史与已审核经验」。也可用 `POST /api/memory/recall` 传入 `{"task":"订单存储"}`。状态记录指向编译输入行或手写页面正文行。历史来自已接受提案，直接在磁盘编辑不生成历史。手动读取旧页仍可查阅档案。
- **边界**。离线规则仅处理明确的中英文短句，例如 `已停用 订单存储：MySQL`、`Current Orders database: MySQL`。不同环境请写不同主题名。同义词、模糊时间和任意长文不保证识别。代码仓库按代码快照编译，需要逐行核对的业务说明可单独编译文件。每次编译或监听同步后更新，远程材料需要重新导入。

构建后运行 `pnpm bench:memory --check` 回放 30 个模拟检查点。另见[评测说明](scripts/ab/memory.md)及基于 Kolv 自身提交的历史回放。

### 观察记忆在实际使用中的变化

本地编译器可从部分中英文短句提取会议地点、特定环境的服务、运行环境版本下限和配置默认值。`cache.limit defaults to 32` 表示文档默认值。即使另一个文件明确写了当前使用 64，两个值也会分别展示。带有条件、歧义或未生效的描述可能被跳过。已导入的本地文件需重新编译一次。

在指定知识库选择启用 30 天的本地使用记录。以下命令使用上方示例里的 `kolv_demo`。

```bash
kolv_demo study start
kolv_demo recall 订单存储
# 使用返回的 observationId 替换 ID，选择 useful、wrong、stale 或 miss
kolv_demo study rate ID useful
kolv_demo study report
kolv_demo study stop
```

统计主动发起的 recall、Web 核对面板、MCP memory 查询和直接调用 recallKnowledge 的请求。记录期内可在 Web 或 CLI 对每次查询评价一次。未评价的记录单列。普通打包和模型计费不在统计范围内。自动回放应使用单独的知识库。报告列出有查询的日期、跨天重复问题及结果变化次数。中止后保留数据，使用记录到期自动停写。独立记录位于 `.kolv/usage-study/`，包含时间、调用入口、随机标识、本地加密散列和评价，未保存查询、解法或路径原文。已有的打包遥测保持原行为。详见[数据范围和测量方法](scripts/ab/memory.md)。

### 绑定代码并用业务别名查询

在已经编译并审核过代码库的知识库里运行。将示例中的文件替换为源码定位结果里的相对路径，按实际验证结果填写经验。以下命令使用已安装的 CLI。直接运行源码构建时，将 kolv 换成 node packages/cli/dist/index.js。

~~~bash
kolv remember "Invoice redelivery" --aliases "重复入账,double charge" --code "src/ledger.py" \
  --solution "对比收据编号，核对幂等记录" --verification "重复投递回归用例通过" --vault "$vault"
kolv review --vault "$vault"
# 审核后用实际提案号替换 ID
kolv review --accept ID --vault "$vault"
kolv recall "怎么排查重复入账" --vault "$vault"
~~~

- 可混合使用 `--code` 和 `--evidence`。MCP 的 lesson 使用字符串数组 `code`、`evidence` 和 `aliases`。别名最多 6 个，每个 3 至 80 个字符。用完整别名查询，匹配多个经验别名时会提示改用正式主题。原有经验需要重新提案才能增加绑定。
- 文件必须有已入库的声明，在知识库里路径唯一，且不超过 1 MiB。使用纯文件路径时，提案绑定当时磁盘上的整份文件，审核和每次计算知识状态时读取文件核对 SHA-256。同一轮只读每个文件一次。文件变化、丢失、路径有歧义或无法读取时暂停推荐，无需等到下次编译。即使只改注释也要复核。文件完整恢复时可重新匹配。
- 手工经验只核对明确列出的依据。通过测试生成的经验还会检查下文介绍的依赖。外部文档仍需通过监听或重新编译刷新。经验正文、别名、相对路径和摘要会进入知识页，允许自动 Git 提交或接入助手前请确认这些内容可以共享。

### 按业务条件复用经验

默认查询只返回匹配经验的结论和源码位置或依据页。使用 `--details` 查看验证记录、代理、条件、业务别名及历史。网页里填写已确认的条件，可按需展开验证记录。已审核的文档状态与冲突警告继续单独显示。下例需要先索引源码，核实提案后将 ID 换成实际编号。

~~~bash
kolv remember "Invoice redelivery" --code 'src/ledger.py#Ledger.post' \
  --when '{"region":"EU","channel":"online"}' \
  --solution "Check the original receipt" --verification "Replay test passed" --vault "$vault"
kolv review --accept ID --vault "$vault"
kolv recall "Invoice redelivery" --when '{"channel":"online","region":"EU"}' --vault "$vault"
kolv recall "Invoice redelivery" --when '{"region":"EU","channel":"online"}' --details --vault "$vault"
~~~

可以直接用需求查找经验。例如 `kolv recall "Ledger.post region=EU channel=online" --vault "$vault"`。也可以写完整的 `src/ledger.py#Ledger.post`。仅写函数名时，支持已审核索引中唯一、至少五个字符的下划线或驼峰标识符。仅凭源码符号复用结论还需要匹配已验证的条件。调用表达式按参数原文核对。长需求可在末尾另起一行写 `条件：region=EU channel=online`。含空格的值请用 `--when`，请勿输入敏感信息。

如果条件缺失或不符，只有在候选经验都指向同一个仍有效的函数时，`sourceHint` 才会给出文件、当前声明行和函数名，供读源码时定位。有歧义或依据过期时暂停提示。若声明已移动，请在使用索引预览、调用链前重新编译。未索引的代码、未声明的业务前提和未绑定的依赖不在校验范围内。

- `remember`、`learn`、`recall`、`pack` 均接受 `--when`。条件是 1 至 8 个非敏感字符串字段，键顺序无关，大小写和值必须精确匹配。缺少或多出字段、参数不符、存在歧义时暂停复用。条件会随经验写入本地 Markdown，请勿填入个人信息或密钥。每种条件使用独立的经验页，指定页名时也要分开。
- MCP 提交时传 `lesson.when`。查询工具 `kolv_get_context_pack` 的 `mode=memory`、HTTP `POST /api/memory/recall` 和上下文打包可传 `when` 和 `details`。例如 `{"task":"Invoice redelivery","when":{"region":"EU","channel":"online"},"details":true}`。核心 API 用 `recallKnowledge(vault, task, "api", { when, details: true })`。依赖旧版 `verification`、`learnedAliases`、`past` 的代码应显式请求详情。普通搜索与问答回退不会绕过经验匹配。
- 形如 `fee("EU") returns 10` 的单次结果会自动绑定精确调用。查询 `fee("EU")` 可命中，只查 `fee` 或换参数不会返回这条记录。匹配按文本比较，不执行表达式。其他业务语义需明确提供条件，系统无法推断未声明的约束。使用已授权的本地测试时，请先核对测试本身是否覆盖所声明的范围。
- [原生助手对照](scripts/ab/history/README.md)保留脱敏的逐题验收、缓存读写、输出用量和耗时。总 Token 变化不代表账单变化。

### 从通过的回归测试生成待审经验

在已编译、已接受源码定位页的项目根目录运行。只在可信项目中运行测试。下面是两种独立用法。

~~~bash
# 只有一份已跟踪源码相对 HEAD 改变时，尝试自动定位
kolv learn tests/test_ledger.py::test_duplicate_is_ignored --vault "$vault"

# 跨文件修复可列出多个函数或文件，并补充修复原因
kolv learn ledger.test.cjs --code 'src/ledger.js#settle,src/receipts.js#Receipt.save' \
  --topic 'Invoice redelivery' --solution '先按收据编号去重，再写入账本' --vault "$vault"
kolv review --vault "$vault"
~~~

- **绑定范围**。手工提交的 `remember` 和 MCP 的 `lesson.code` 也接受 `文件#函数`，例如 `src/ledger.py#Ledger.post`。Python、JS/TS、Go、Rust 中可被索引和解析的唯一声明支持此写法。函数校验包含签名、装饰器、字面量和函数体。移动行号、普通独立注释和同文件其他函数的改动通常不触发复核。目标消失、重名、语法无法可靠解析或摘要改变时暂停。普通文件路径沿用整文件校验。同文件辅助函数、调用方等额外的已索引依赖需要单独列出。
- **术语**。用 `kolv compile terms.md --provider local-heuristic --vault "$vault"` 编译术语资料并审核。例如单独一行写 `Invoice redelivery（重复入账）`、`post_receipt 又称 票据二投` 或 `Invoice redelivery also known as double charge`。也可导入名为 `glossary.json`、`glossary.zh-CN.json` 或 `术语表.json` 的数组，每项仅含 `source` 与 `target` 字符串。术语在本地编译的来源页中列出。已接受页面里的定义按正式主题或函数名匹配，旧经验也能使用。用 `kolv recall 重复入账 --details` 核对出处和行号。更新外部资料后重新编译。别名冲突会暂停推荐。
- **审核**。只支持一个 pytest 用例或一个只有一条具名用例的 Node 测试文件。需要相应的本地测试环境。最多运行 120 秒，输出上限 2 MiB。失败、跳过、空用例、测试前后绑定文件或测试文件字节不同均不生成经验。自动定位只看 Git 已跟踪的变化，无法隔离到单个函数时绑定整份文件。默认以测试名概括预期行为，可以用 `--topic` 和 `--solution` 补充。单项测试不能证明完整修复或覆盖范围。Kolv 不保存测试日志。提案包含测试标识、完整测试文件的校验摘要和已解析的跨文件调用。
- **跨助手使用**。可选 `kolv attach . --learn-tests --vault "$vault"` 会按常规接入项目，并更新 CLAUDE.md 和 AGENTS.md 的 Kolv 指引，建议助手在授权的修复结束时运行 `kolv learn`。这依赖助手遵循指引，不会监听会话或安装全局钩子。MCP 不执行测试。相同结果命中已存在的待审、通过或拒绝记录，批量审核跳过自动生成的经验。人工核实后用 `kolv review --accept ID --vault "$vault"` 单独通过。

### 依赖变化后复核经验

对新学到的测试经验，Kolv 会核对原测试文件，并跟踪已索引的 Python、JS 和 TS 函数之间可以静态解析的跨文件调用。测试文件、已记录的调用关系或被调函数发生变化时，先暂停推荐。用 `recall --details` 可以查看当前有效经验的调用依据。查询不会运行测试。

如果普通订单的积分规则从 `10` 改为 `5 + 5`，原结论仍可能成立。请在可信项目根目录，用 `stale` 返回的经验标识和原测试名显式复核。通过后查看提案，核实新依据，再将 ID 换成实际提案号单独批准。

~~~bash
kolv recheck "$lesson_slug" tests/test_ledger.py::test_duplicate_is_ignored --vault "$vault"
kolv review --vault "$vault"
kolv review --accept ID --vault "$vault"
~~~

如果测试文件改过，或旧版自动生成的经验缺少完整校验记录，需要用 `learn` 重新提交审核。动态调用、未索引依赖和运行配置仍可能漏检。[技术路线、研究出处与复现方法](docs/lesson-revalidation.md)列出了当前支持范围及后续实验。

### 接入本地代码库

在完成构建的 Kolv 目录中执行以下命令。MCP 直接使用本地 CLI，不需要从 npm 下载，请保留该目录。

```bash
# 1. 自动探测本地 Ollama（也可离线编译），写入 MCP 与 CLAUDE.md
node packages/cli/dist/index.js attach /path/to/project

# 2. 启动可视化知识图谱、百科文档、Diff 审核箱与「使用与连接 AI」工作台
node packages/cli/dist/index.js serve --vault /path/to/project/.wiki

# 3. 改完代码后，一键检测哪些已编译文档可能过时
node packages/cli/dist/index.js drift /path/to/project
```

即使环境中存在云端 API Key，`attach` 也只会自动选择本机 Ollama 或离线编译器。使用 `--provider local-heuristic` 可跳过模型探测。显式指定远程模型会向该服务发送源材料片段和上下文。

`compile --auto-accept` 和 `watch` 会将冲突和手动编辑过的页面留在审核箱。编译页的元数据中包含 `kolvHash` 指纹；旧页面缺少指纹时，首次替换也需要人工审核。

### 离线定位源码实现

在构建好的 Kolv 目录中指定本地项目和独立知识库。不需要模型、API Key、`attach` 或预先指定子系统。

```bash
cli="$PWD/packages/cli/dist/index.js"
vault="$HOME/kolv-project-notes"
node "$cli" init "$vault" --schema codebase --no-git
node "$cli" compile /path/to/project --vault "$vault" --provider local-heuristic --auto-accept
node "$cli" pack "上传文件超时后在哪里重试？" --vault "$vault" --mode brief --budget 400 --lang zh
```

有源码索引时，代码问题默认使用简短模式。可用中英文描述行为，也可直接给出符号名。Kolv 最多返回三个候选声明及相关标识符，置信度低时提示直接搜索。300～500 Token 是按本地估算的预算上限，内容短时无需补齐。

将下面的示例位置换成实际返回的声明位置。普通定位使用快照，预览会读取当前源码，每次最多返回 16 行。询问项目架构、入门方式时默认加载完整上下文。未指定模式且显式预算达到 600 时也会使用完整模式。

```bash
node "$cli" excerpt src/upload.ts:42 --vault "$vault"
node "$cli" pack "项目架构" --mode full --budget 3000 --vault "$vault" --lang zh
```

网页端点击**源码定位**，再点击**查看源码**。通过 MCP 调用 `kolv_get_context_pack` 时，设置 `mode=source` 并把返回的 `路径:行号` 传给 `task` 即可预览。需要架构背景时用 `mode=full`。升级或修改代码后请重新编译。可在已接受的 `wiki/*-source-locations.md` 快照中核对索引。定位页通过启发式规则提取 JS/TS、Python、Go 和 Rust 的常见声明，每个文件最多读前 256 KiB、收录 256 个声明，每个项目最多 2,048 个。分享前请检查路径、标识符和源码片段。

只描述行为时，Kolv 还会匹配函数说明里的中英文概念。源码定位页每条声明最多保留 12 个固定词表中的主题词，不写入说明原文。对于文件密集的项目，定位器会优先从根目录额外扫描最多 512 个 JS/TS 文件，每个最多读前 16 KiB，用于补充声明和静态调用索引。

### 检查修改范围

找到入口后运行 `node "$cli" impact "src/ledger.py#Ledger.post" --vault "$vault"`，也可以传需求或索引中的 `路径:行号`。在网页的**使用与连接 AI** 中展开**检查修改范围**，点击声明才加载源码。MCP 调用 `kolv_get_context_pack` 时传 `mode=impact`，HTTP 可向 `POST /api/memory/impact` 发送 `{"task":"src/ledger.py#Ledger.post"}`。

Kolv 用当前源码核对入口，并列出最多三处建议检查的位置和理由。类型推断和同类接口可能误判，请核实实际影响后再改。只有主动查询才会返回这些结果，默认短提示保持不变。运行 `learn-history` 后可加 `--history`，参考过去一起改过的文件。详见[排序规则与限制](scripts/ab/chain/README.md#check-change-impact)和[源码预览示例](assets/screenshots/change-impact.png)。

在 [7 道公开历史需求的对照实验](scripts/ab/history/results/README.md)中，加入关联位置后，提示覆盖的上游修改文件从 7/13 增至 12/13。两个客户端各组均通过 12/14 次，耗时和 Token 变化因客户端而异。

### 跟踪跨文件调用和业务变更

用已审核快照返回的函数声明位置替换示例位置。Python、JS、TS 支持部分静态导入。结果包含调用方、调用行号和被调用方。MCP 使用 `kolv_get_context_pack`，传入 `mode=trace`、`task=路径:行号` 和 `depth=2`。

```bash
node "$cli" trace src/upload.ts:42 --depth 2 --vault "$vault"
node "$cli" learn-history /path/to/project --vault "$vault"
node "$cli" related "退款复核" --vault "$vault"
node "$cli" pack "退款复核" --history --lang zh --vault "$vault"
node "$cli" trace src/upload.ts:42 --history --vault "$vault"
```

历史学习需主动开启，每个知识库仅支持一个已审核的 Git 项目。默认用最近 500 条非合并主线提交更新本地关联。变更后重新运行 `learn-history`。用 `forget-history /path/to/project --vault "$vault"` 清理。`coChanges` 仅表示曾一起修改，请结合调用行号核实。

编译时会按文件内容复用声明和调用记录。安装下方可选模型后，`index-semantic` 只编码新的描述。给 `mcp`、`serve` 或 `pack-stream` 添加 `--warm` 可在启动时预热并常驻 MiniLM。首次启动仍需加载模型。详见[工作流程、隐私和回放方法](scripts/ab/chain/README.md)。

### 可选的本地跨语言检索

在源码工作区使用 Python 3.11 安装 CPU 模型，指定已编译并接受源码定位页的知识库。模型不会自动下载。索引存放在知识库之外，升级或重新编译后需更新。

```bash
python3 scripts/setup-semantic.py --rerank
node "$cli" index-semantic --vault "$vault"
node "$cli" pack "如何按条件批量撤销待处理记录" --vault "$vault" --lang zh --retrieval rerank
```

默认 `auto` 保留已有词法结果，缺少候选或收到英文改写时再使用本地向量。`semantic` 会优先使用向量，可能拒答。`rerank` 会读取最多 20 个候选的当前文档说明，并在本机重新排序。MCP 和 HTTP 可接收 `intent.description` 及最多 3 个 `intent.symbols`。这些字段由调用方提供，Kolv 不会自行请求其他助手。详见[安装、隐私和评测说明](scripts/ab/semantic/README.md)。

[100 道修复题与 30 道定位题的评测](scripts/ab/README.md) 分开统计源码命中率、提示长度和客户端用量。另有 10 个项目的 50 道跨语言定位题及[7 个历史 Issue 的成对修复实验](scripts/ab/history/README.md)。仅凭知识库压缩率无法推出模型节省了多少 Token。

---

## 真实界面实拍

| DeepWiki 活架构 + Mermaid + 行号级原文溯源 | Git 风格矛盾冲突检测与 Diff 审核箱 |
| :---: | :---: |
| ![DeepWiki Mermaid & Citation Pinning](./assets/screenshots/deepwiki-mermaid.png) | ![Diff Review Inbox](./assets/screenshots/diff-review-inbox.png) |

| 溯源问答 + 一键复制（含原文出处） | 使用与连接 AI（上下文打包 + 一键自动接入 MCP） |
| :---: | :---: |
| ![Compile & Ask Q&A](./assets/screenshots/compile-ask-qa.png) | ![Use & Connect AI](./assets/screenshots/use-connect-ai.png) |

---

## 真实代码库基准实测（Benchmark）

以下数据在 Apple Silicon + Node 24 环境下使用零 Key 静态编译与内置 `node:sqlite` 实测得出，可在任意本地仓库运行 `node scripts/benchmark.mjs <仓库路径>` 一键复现：

| 测试仓库 | 索引文件数 | 源码行数 (LOC) | 跨模块依赖边 | 全量编译耗时 | 上下文压缩比 | 混合检索平均延迟 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **`kolv`**（本仓库） | 32 | 14,276 | 3 | **49 ms** | **29.5×** (`530 KB → 18 KB`) | **0.22 ms** |
| **`openclaw`**（大型生产仓库） | 2,500 | 433,675 | 328 | **558 ms** | **489.5×** (`16.1 MB → 33 KB`) | **0.21 ms** |

---

## 常用 CLI 命令

```bash
kolv serve [--port 4789] [--vault <dir>]               # 启动本地 Web Studio（仅监听 127.0.0.1）
kolv attach [dir] [--vault <dir>] [--no-claude-md]     # 编译仓库并自动写入 MCP 配置与 CLAUDE.md
kolv pack <task> [--vault <dir>] [--mode brief|full] [--budget N]
kolv excerpt <path:line> [--vault <dir>]             # 预览已索引的声明
kolv distill [dir] [--vault <dir>] [--commits 200] [--sessions] # 挖掘 Git 故障热点/共现耦合或本机 AI 对话（自动脱敏）
kolv deep <dir> <subsystem> [--vault <dir>] [--auto-accept]     # 深度编译指定子系统（不变量、高危文件与 file:line 边界）
kolv drift [dir] [--vault <dir>] [--base <git-ref>]    # 基于 git diff 检测受影响的过时百科词条
kolv watch [dir] [--vault <dir>]                       # 后台静默监听变更并自动合入无冲突更新
kolv init [dir] [--schema personal|codebase] [--no-git]# 初始化本地 Markdown 知识库
kolv compile <path|url|repo> [--vault <dir>] [--provider <p>] [--auto-accept] [--ci-report <file>]
kolv review [--accept <id> [--force] | --reject <id>]  # 终端审核暂存 Diff 提案
kolv search <query> [--vault <dir>]                    # SQLite FTS5 + 384 维向量 RRF 混合检索
kolv mcp [vaultDir | --vault <dir>]                    # 启动标准 Stdio MCP Server（8 个工具，原生兼容 Codex / Claude）
```

### 内置 8 个 MCP 工具（`@kolv/mcp`，声明 `readOnlyHint` 注解）

可在界面左下角点 **`使用与连接 AI`** 自动写入项目配置、运行本地 `attach` 命令，或在构建后的 Kolv 目录中手动接入：

```bash
# Claude Code
claude mcp add kolv -- node "$PWD/packages/cli/dist/index.js" mcp "/path/to/your/vault"

# OpenAI Codex CLI（7 个只读工具已声明 readOnlyHint: true，只读沙箱免审批丝滑调用）
codex mcp add kolv -- node "$PWD/packages/cli/dist/index.js" mcp "/path/to/your/vault"
```

内置工具（跨语言支持 TS/JS、Python、Go、Rust、Java/Kotlin、C/C++、Swift、Ruby、PHP）：`kolv_search`、`kolv_read_page`、`kolv_graph_neighbors`、`kolv_list_contradictions`、`kolv_propose_knowledge`、`kolv_get_context_pack`、`kolv_mine_hotspots`（热力榜 + 共现耦合）、`kolv_inspect_subsystem`（按需子系统深潜与测试发现）。

### 支持的模型与本机凭证存储

开箱即用 **零 Key 离线编译器 + 内置本地语义检索**；在右上角「系统设置」配置模型后，会自动以 **`0600` 仅当前用户可读权限** 保存至 `~/.kolv/credentials.json`（不进 Git、明文绝不回传前端，重启浏览器不丢失）：
- **OpenAI / DeepSeek / OpenRouter**（`OPENAI_API_KEY` + 自定义 Base URL）
- **Anthropic Claude**（`ANTHROPIC_API_KEY`） / **Google Gemini**（`GEMINI_API_KEY`）
- **本地 Ollama**（自动探测 `127.0.0.1:11434`，100% 离线内网安全）

---

## 系统架构

<p align="center">
  <img src="./assets/architecture.svg" alt="Kolv 系统架构图" width="100%" />
</p>

---

## 安全与质量保障

- **严格本地优先安全设计**：仅监听 `127.0.0.1` 并做 `Host`/`Origin`/`Sec-Fetch-Site` 跨站防护、全跳转链路 DNS 级 SSRF 拦截、`0600` 本机凭证持久化与服务端密钥注入、按库 FIFO 异步写锁、中英文密码与服务器 IP 自动脱敏、严格工作区白名单源码预览。详见 [SECURITY.md](./SECURITY.md)。
- **持续集成与自动化回归**：构建后运行 `pnpm test`，覆盖 `@kolv/core`、`@kolv/mcp`、`kolv` CLI/HTTP（Node 22 和 24）。

---

## 路线图

- [x] **v0.1**：多语言知识编译与 DeepWiki 内核、数据驱动 Git 故障雷达/共现耦合、子系统按需深潜（`kolv deep`）、SQLite FTS5 + 384 维/神经向量 RRF、智能自动合入 + 矛盾 Diff 审核箱、行号级原文溯源直读、本机 AI 对话脱敏提炼、「使用与连接 AI」（全场景 Context Pack + 一键自动接入 Claude/Cursor/Codex）、8 工具原生 MCP Server（`readOnlyHint` 注解）、`0600` 本机凭证存储、按库写锁、中英双语暗黑旗舰 UI
- [ ] **v0.2**：Tree-sitter WASM 完整 AST 调用图、快/强模型分级调度、官方 GitHub Action PR 审阅机器人
- [ ] **v0.3**：Tauri v2 签名桌面端安装包（macOS / Windows / Linux）与浏览器一键剪藏插件
- [ ] **v1.0**：团队私有化自托管模式、飞书 / Confluence / Notion / Slack 企业级连接器

---

## 欢迎贡献 & License

欢迎提交 PR 贡献更多解析器、AST 语言支持与领域模板，详见 [CONTRIBUTING.md](./CONTRIBUTING.md)。

MIT © [Kolv Contributors](./LICENSE)
