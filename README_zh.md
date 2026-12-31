# Kolv · 用回归测试验证编程助手的记忆

**让 Claude Code、Codex 和 Cursor 共享经过测试的修复经验。** Kolv 把你审核过的经验保存在本地 Markdown 中。助手下次查询时，Kolv 会核对原测试文件和关联代码。验证依据有变化，就暂停推荐旧经验。

[English](README.md) · [运行演示](#快速开始) · [接入编程助手](#接入编程助手) · [查看源码地图](docs/code-map.md) · [MIT 许可](LICENSE)

![Kolv 演示。包邮条件少了一个等号，旧经验立即停用。修复后重新测试并审核，经验恢复。](assets/kolv-recall-zh.gif)

**刚好 50 美元，还包邮吗？** 有人把 `policy.js` 里的 `>=` 改成了 `>`。入口函数 `freeShipping` 一行没动，但 Kolv 记得它调用了 `qualifies`。**即使还没重跑测试，Kolv 也会在下次查询时暂停推荐这条规则。**

<a id="快速开始30-秒上手"></a>

## 快速开始

准备好 **Node.js 22.13 或更高版本** 和 **pnpm 9**。安装依赖后，演示可以离线运行，无需 API 密钥或 Docker。

```bash
git clone https://github.com/zhangguiping-xydt/kolv.git
cd kolv
pnpm install --frozen-lockfile
pnpm build
pnpm demo --zh
```

动图根据[实际运行的 CLI 输出](scripts/lesson-demo.mjs)和每次查询时的源码制作。脚本会运行一条 Node.js 回归测试，分别检查 49、50 和 51 美元的订单。两次人工批准都由脚本在临时知识库里模拟，演示结束后自动清理项目和知识库。

<details>
<summary><strong>核对演示结果</strong> · 包邮规则变化前后的六次查询</summary>

| 发生了什么 | `kolv recall` 返回的经验数 |
|---|---:|
| `learn` 运行测试，测试通过，提交待审经验 | 0 |
| `review` 批准这条经验 | 1 |
| 被调用的函数改为 `total > 50` | 0 |
| `recheck` 重跑测试，50 美元的订单未通过 | 0 |
| 改为 `50 <= total`，原测试通过，等待复审 | 0 |
| 审核者确认新的验证依据 | 1 |

</details>

## 接入编程助手

在构建好的 Kolv 仓库根目录运行以下命令。将示例路径替换为**你信任的项目的绝对路径**。接入后请保留 Kolv 目录，客户端需要从这里启动本地 MCP 服务。

```bash
project="/absolute/path/to/your/project"
node packages/cli/dist/index.js attach "$project" --provider local-heuristic
```

这会在目标项目中创建或更新 `.wiki/` 知识库，把 **Claude Code** 和 **Cursor** 的 MCP 配置分别写入 `.mcp.json` 和 `.cursor/mcp.json`，并更新 `CLAUDE.md` 中由 Kolv 管理的段落。加上 `--no-claude-md` 可跳过最后一项。提交前请检查项目变更。

使用 **Codex** 时，在同一个终端里运行以下命令，接入同一份知识库。

```bash
codex mcp add kolv -- node "$PWD/packages/cli/dist/index.js" mcp "$project/.wiki"
```

用助手打开目标项目，试着这样提问。把“发票重复入账”换成你项目里的实际问题。

> 请调用 `kolv_get_context_pack`，用 `mode=memory` 查找“发票重复入账”相关的已审核经验。如果没有，用 `mode=brief` 定位源码，告诉我你会先检查哪个文件的哪一行。

新知识库还没有已审核的经验。修复问题后，可以[从通过的回归测试生成一条经验](docs/memory-and-code-context.md#从通过的回归测试生成待审经验)。审核通过后，接入同一知识库的其他助手就能查到它。

## 旧经验什么时候还能用？

| 变化 | 处理方式 |
|---|---|
| 关联函数改了，即使只是换一种等价写法 | 用 `kolv recheck` 重跑原测试，再复审新的验证依据。 |
| 完全恢复了原来验证过的代码和其他依据 | 下次查询时，这条经验可以自动恢复。 |
| 修改了测试文件本身 | 重新运行 `kolv learn`，审核新的预期行为。 |

`learn` 和 `recheck` 会以你的权限执行测试，请只在可信项目中运行。查询和审核不会运行测试。Kolv 能跟踪已索引的 Python、JavaScript 和 TypeScript 中部分静态调用。动态分派、环境变量和外部服务的变化仍可能漏检。[了解验证范围](docs/lesson-revalidation.md)

## 在 Kolv Studio 中查看项目

```bash
node packages/cli/dist/index.js serve --vault "$project/.wiki"
```

打开 [本地工作台](http://127.0.0.1:4789)，从引用跳到源码行，逐条审核修改，或把当前任务的上下文复制给其他助手。也可以直接用 Obsidian 打开 Markdown 页面。

| 追溯源码 | 审核变更 |
|:---:|:---:|
| [![架构图和定位到行的源码引用](assets/screenshots/deepwiki-mermaid.png)](assets/screenshots/deepwiki-mermaid.png) | [![审核箱中的修改对比](assets/screenshots/diff-review-inbox.png)](assets/screenshots/diff-review-inbox.png) |

[工作台演示](assets/demo-tour.gif) · [中英文源码检索](docs/memory-and-code-context.md#离线定位源码实现) · [检查修改范围](docs/memory-and-code-context.md#检查修改范围) · [Wiki 同步](docs/wiki-sync.md#中文说明)

## 实测结果与局限

- **源码定位**。234 条开发评测查询中，153 条在首位同时命中文件、行号和符号，180 条在前三位命中。这些题参与过调优，其中较难的 50 条跨项目中文查询只有 9 条首位命中。
- **助手修复任务**。在标出待修改行的小规模配对实验中，启用和关闭 Kolv 的两组都完成了六项任务中的两项，且成功的是同两项。这次实验尚未显示修复率或 Token 用量上的收益。[复现实验](scripts/eval/README.md) · [查看逐对记录](scripts/eval/paired-results.jsonl)

<details>
<summary><strong>更多命令、模型与开发资料</strong></summary>

在 Kolv 仓库根目录运行 `node packages/cli/dist/index.js --help --all` 查看全部命令。以下示例沿用前面的项目路径。

```bash
node packages/cli/dist/index.js pack "上传失败后在哪里重试？" --mode brief --vault "$project/.wiki"
node packages/cli/dist/index.js drift "$project" --vault "$project/.wiki"
node packages/cli/dist/index.js review --vault "$project/.wiki"
```

- 通过[业务条件](docs/memory-and-code-context.md#按业务条件复用经验)限定经验的适用范围，也可以[添加业务别名](docs/memory-and-code-context.md#绑定代码并用业务别名查询)。
- 本地编译器使用 Markdown 和内置 SQLite。工作台还可导入文档与网页。可选模型服务包括 Ollama、OpenAI、Anthropic、Gemini 和兼容接口。向远程服务发送项目内容前，请检查模型设置。
- [8 个 MCP 工具](packages/mcp/src/index.ts)支持检索、读取页面、查看相邻节点、检查冲突、提交待审经验、获取上下文、分析修改热点和查看子系统。
- [系统架构](assets/architecture.svg) · [可选的本地跨语言检索](docs/memory-and-code-context.md#可选的本地跨语言检索) · [安全说明](SECURITY.md)

</details>

## 参与贡献

遇到过期经验仍被推荐，或有效经验突然消失？欢迎[提交最小复现示例](https://github.com/zhangguiping-xydt/kolv/issues/new)，附上测试、代码变更和预期查询结果。请先移除私人信息。

[贡献指南](CONTRIBUTING.md) · [持续集成](https://github.com/zhangguiping-xydt/kolv/actions/workflows/ci.yml) · [MIT 许可](LICENSE)
