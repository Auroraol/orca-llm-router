# Orca LLM Router（简体中文版）

> 本仓库是基于 [addisflava/orca-llm-router](https://github.com/addisflava/orca-llm-router) v1.3.56 的简体中文本地化版本。

[![Version: 1.3.56](https://img.shields.io/badge/Version-1.3.56-blue?style=for-the-badge)](package.json)
[![Providers: 34+](https://img.shields.io/badge/Providers-34%2B%20Presets-success?style=for-the-badge)](#支持的供应商)
[![Agents: 45+](https://img.shields.io/badge/Agents-45%2B%20Supported-purple?style=for-the-badge)](#支持的编程智能体)
[![Free Web Chat](https://img.shields.io/badge/Free%20Web%20Chat-DeepSeek%20%7C%20Qwen-emerald?style=for-the-badge)](#免费网页聊天传输-)
[![Privacy](https://img.shields.io/badge/Privacy-100%25%20Localhost-green?style=for-the-badge)](#隐私与安全)

### 安装（Orca）

```bash
orca plugin install Auroraol/orca-llm-router-zh@zh-cn
```

![Orca 的 LLM Router — 为 Orca 中每个编程智能体提供统一本地端点](assets/screenshot-zh-overview.png)

### 中文界面效果

![Orca LLM Router 简体中文面板效果图](assets/screenshot-zh-overview.png)

**Orca LLM Router** 提供一个统一的本地端点（`1.3.56.1:18080`），把 Orca 中的每个编程智能体连接到你的全部 AI 订阅、API 密钥、免费网页模型和本地服务器。它会实时转换协议、在多个密钥池之间均衡流量，并在上游限流或故障时自动故障转移到备用供应商。

---

## 核心特性与优势

### 🔄 跨供应商弹性故障转移
定义友好的模型别名（如 `smart`、`fast` 或 `coding`），背后由有序列表或“最快健康优先”排序的备用供应商支持。如果 DeepSeek 过载，流量会立即改道到 OpenRouter、Claude 或 Gemini，而不会中断当前对话。

### ⚡ 免费网页聊天传输（DeepSeek 和 Qwen）
把免费网页订阅变成高速编程后端。只需一次 Chrome 登录，Orca LLM Router 就能捕获已认证的浏览器会话，并自动处理对话链、反爬 Cookie 轮换和错误恢复。

### 🔑 多密钥凭据池与智能调度
为每个供应商添加多个 API 密钥。通过加权轮询调度分配请求，设置优先级层级让备用密钥保持空闲，并在密钥触发限流时自动冷却。

### 🌐 通用协议与推理转换
零配置即可让 Claude Code 使用 DeepSeek、Codex 使用 Claude 或 OpenCode 使用 Gemini。Orca LLM Router 可在 Anthropic Messages、OpenAI Chat Completions、OpenAI Responses 和 Google Gemini API 之间无缝转换 — 包括实时流式输出和扩展思考预算。

### 📊 实时遥测与故障转移记录
实时查看网关运行指标：活动请求、Token 吞吐量、平均延迟、节省费用，以及可搜索的请求日志，可用于证明备用供应商何时接手并挽救了失败请求。

### 🔒 100% 本地与私密
完全在本地机器运行（`1.3.56.1:18080`）。所有密钥保存在 Orca 的加密密钥库中。零外部遥测、零跟踪、零密钥泄露。

### 📥 配置迁移
从 Claude Code Router 或 OmniRoute 迁移？可直接导入供应商、密钥、模型别名、路由规则和智能体配置，无需手动重建。旧版回退链会在规范化时转换为原生路由，迁移摘要会准确列出所有变更。

---

## 为什么需要 Orca LLM Router

| 痛点 | Orca LLM Router 如何解决 |
|---|---|
| **供应商触发 429 限流时智能体中途崩溃** | **零停机自动故障转移**：路由会立即在其他供应商或模型上重试，智能体会话无缝继续。 |
| **付费订阅闲置，而昂贵的 API 额度不断消耗** | **多供应商池化**：把订阅、编程套餐和按量付费密钥组合在一个端点之后，按权重轮换。 |
| **免费网页聊天订阅（DeepSeek、Qwen）无法用于终端智能体** | **原生网页聊天传输**：一次 Chrome 登录即可让免费的 DeepSeek Web 和 Qwen Web 账号像标准 API 模型一样工作。 |
| **API 密钥散落在 bash 配置、dotfiles 和 git 仓库中** | **加密密钥库存储**：所有凭据安全保存在 Orca 的加密密钥存储中，配置和日志只显示密钥名称。 |
| **每种编程工具都要求互相冲突的配置和 Base URL** | **零配置智能体注入**：一键开关即可自动接入 Claude Code、Codex、OpenCode、Cursor 及其他 40 多种工具。 |
| **密钥轮换会清空上游提示词缓存** | **提示词缓存亲和**：会话固定使用同一凭据，保持 Anthropic 和 Gemini 提示词缓存命中且低成本（最高节省 90%）。 |
| **重复请求和冗余上下文推高推理成本** | **智能 Token 优化**：去除空白/ANSI 杂质，在故障转移时压缩旧轮次，并从本地缓存重放相同响应。 |

---

## 四层智能回退架构

受企业级 AI 网关启发，Orca LLM Router 允许你构建分层回退链，在保证智能体 100% 可用的同时大幅降低 Token 费用：

```text
┌─────────────────────────────────────────────────────────────┐
│  第 1 层：免费网页账号（DeepSeek Web、Qwen Web）             │ ──► $0 成本
└──────────────────────────────┬──────────────────────────────┘
                               │（限流或故障时）
┌──────────────────────────────▼──────────────────────────────┐
│  第 2 层：固定费率订阅与编程套餐                             │ ──► 零增量费用
│  （OpenCode Go、小米 MiMo、Kimi 编程套餐）                  │
└──────────────────────────────┬──────────────────────────────┘
                               │（配额耗尽时）
┌──────────────────────────────▼──────────────────────────────┐
│  第 3 层：按量付费高速模型（API 密钥）                       │ ──► 最高速度
│  （DeepSeek API、Gemini 2.5 Flash、Claude 3.5 Sonnet）      │
└──────────────────────────────┬──────────────────────────────┘
                               │（网络故障 / 离线时）
┌──────────────────────────────▼──────────────────────────────┐
│  第 4 层：本地与自托管回退（Ollama、LM Studio）              │ ──► 100% 离线私密
└─────────────────────────────────────────────────────────────┘
```

当上游返回 `429 Too Many Requests`、`503 Service Unavailable` 或意外超时时，编程智能体不会停止或丢失上下文。路由器会自动降级或横向切换到下一个健康的供应商！

---

## 界面一览

### 1. 实时网关仪表盘与遥测
一目了然地监控实时 Token 吞吐量（输入/输出）、平均延迟、活动请求、费用统计，以及可直接复制的智能体端点地址：
[![网关概览](assets/screenshot-overview.png)](assets/screenshot-overview.png)

### 2. 智能跨供应商路由
把智能体发送的模型名称映射到多供应商回退链。可按**最快健康优先**或严格顺序排序，并实时查看故障转移计数：
[![智能路由](assets/screenshot-routing.png)](assets/screenshot-routing.png)

### 3. 自动故障转移实战
故障转移挽救工作流的证据：观看一条 10 次重试链如何自动绕过上游 503/429 错误，顺利落到健康密钥并返回 `200 OK`：
[![实时请求日志](assets/screenshot-logs.png)](assets/screenshot-logs.png)

### 4. 可视化路由目标构建器
在已连接供应商发现的 360+ 个模型中搜索，多选备用模型并通过拖拽或箭头调整回退优先级：
[![可视化路由构建器](assets/screenshot-targets.png)](assets/screenshot-targets.png)

### 5. 多密钥凭据池与配额采集
为每个供应商添加多个 API 密钥，支持加权轮换、优先级层级、单密钥开关及滚动 24 小时请求/Token 统计：
[![供应商与密钥](assets/screenshot-providers.png)](assets/screenshot-providers.png)

### 6. 开箱支持 45+ 编程智能体
为每个智能体一键开启路由。Claude Code、Codex、OpenCode、Cursor、Cline、Pi、Kimi 等数十种工具自动接入，无需手动配置终端参数：
[![编程智能体](assets/screenshot-agents.png)](assets/screenshot-agents.png)

### 7. 可选 Token 优化
通过提示词空白/ANSI 压缩、故障转移时的单行交接摘要，以及本地精确/语义响应缓存，减少上下文冗余并加快响应：
[![请求优化](assets/screenshot-optimization.png)](assets/screenshot-optimization.png)

---

## 快速上手

### 第 1 步：打开路由器面板
点击 Orca 侧栏中的 **Orca LLM Router** 图标。网关会在 `1.3.56.1:18080` 自动启动。

### 第 2 步：添加供应商
- **API 密钥**：进入 **供应商 → 添加供应商**，选择内置的 **34 种预设**之一（OpenAI、Anthropic、Gemini、OpenRouter 等），粘贴 API 密钥。
- **免费网页聊天**：在 **添加供应商** 中选择 **网页聊天**，为 DeepSeek Web 或 Qwen Web 点击 **添加为供应商**。通过打开的浏览器窗口登录一次，凭据会自动加密保存。
- **本地模型**：将 Ollama、LM Studio 或 vLLM 添加为自定义端点。

### 第 3 步：创建智能路由（可选）
在 **路由** 页点击 **新建路由**：
1. 为路由命名（例如 `coding` 或 `smart`）。
2. 搜索并勾选任意供应商下的首选主模型和备用模型。
3. 选择顺序：**优先最快的可用目标**（推荐）或 **按选择顺序**。
4. 保存路由。现在智能体就可以直接使用这个路由名称了！

### 第 4 步：运行任意智能体
在 Orca 中启动你常用的编程智能体（`claude`、`codex`、`opencode` 等）。它会自动连接到网关 — 无需额外设置。

---

## 免费网页聊天传输 ⚡

既然已有不限量的网页订阅，为什么还要为 API Token 付费？

Orca LLM Router 内置 **DeepSeek Web**（`chat.deepseek.com`）和 **Qwen Web**（`chat.qwen.ai`）的**原生网页聊天传输**：
- **直接驱动**：路由器直接与网页平台交互 — 无需外部服务器或第三方代理。
- **一键浏览器认证**：打开 Chrome，将会话 Token 和反爬 Cookie 直接捕获到 Orca 加密密钥库，也支持手动粘贴 JSON。
- **完整对话管理**：支持多轮会话链、自动处理上下文溢出重置和空回复重试。
- **标准 API 输出**：编程智能体发送标准请求并收到干净的流式响应，与付费 API 体验一致。

---

## 支持的供应商

**34 种内置预设**，外加无限自定义端点和本地服务器：

| 供应商 | 支持协议 | 类型 |
|---|---|---|
| **OpenAI** | `openai`, `responses` | API 密钥 / 订阅 |
| **Anthropic** | `anthropic` | API 密钥 / 订阅 |
| **Google Gemini (AI Studio)** | `gemini` | API 密钥 |
| **OpenRouter** | `openai`, `responses` | 聚合平台 |
| **NVIDIA NIM** | `openai` | API 密钥 |
| **OpenCode Go** | `openai`, `responses`, `anthropic` | 编程套餐 |
| **DeepSeek** | `openai` | API 密钥 |
| <img src="assets/deepseek-web.png" width="16" height="16" alt="DeepSeek" /> **DeepSeek Web** ⚡ | `openai` | **免费网页订阅** |
| <img src="assets/qwen-web.png" width="16" height="16" alt="Qwen" /> **Qwen Web** ⚡ | `openai` | **免费网页订阅** |
| **小米 MiMo 及区域套餐** | `openai`, `responses` | 中国、新加坡、欧洲套餐 |
| **Kimi Code（Moonshot）** | `openai` | 编程套餐 / API 密钥 |
| **智谱 AI 与 Z.AI** | `openai` | 通用与编程套餐 |
| **MiniMax** | `openai` | 全球与中国端点 |
| **Mistral AI** | `openai` | API 密钥 |
| **SiliconFlow** | `openai` | 聚合平台 |
| **阿里百炼** | `openai` | DashScope 兼容 |
| **七牛、Fenno、Infistar、RunAPI** | `openai`, `anthropic` | 专用端点 |
| **本地模型（Ollama、LM Studio、vLLM）** | `openai`, `anthropic`, `gemini` | 自托管 / 本地 |

---

## 支持的编程智能体

Orca LLM Router 开箱支持 **45+ AI 智能体**，可在 **智能体** 页单独开关：

- **终端与自主智能体**：Claude Code、Claude Agent Teams、OpenAI Codex、OpenCode、OpenCode 2、Pi、Devin、CodeBuddy、Aider、Goose、Amp、Charm、Hermes、Freebuff。
- **编辑器与 IDE 扩展**：Cursor、Cline、Kilocode、Kiro、GitHub Copilot、Continue。
- **专用助手**：Gemini CLI、Antigravity、Qwen Code、Kimi、Grok、Mistral Vibe、MiMo Code、Muse。

---

## 可选请求优化

在 **设置 → 请求优化** 中启用三项可选优化，节省 Token、降低成本并提升推理速度：

1. **提示词压缩**：安全裁剪旧工具输出中的尾部空白、重复空行和 ANSI 终端控制码，不改动代码块、JSON 负载或最近轮次。
2. **故障转移上下文传递**：会话中途切换到备用供应商时，将较早轮次压缩为确定性的单行交接摘要，让新供应商获得清晰上下文且不增加摘要延迟。
3. **响应缓存**：对相同查询在本地重放精确或语义相似的已成功响应 — 节省 100% Token 费用。

---

## 配置迁移

已经在使用 Claude Code Router 或 OmniRoute？无需重新录入，直接迁移现有配置。

- **Claude Code Router** — 一键或单独导入 `~/.claude-code-router` JSON/SQLite：供应商、端点与能力映射、API 密钥、额外凭据、模型列表、描述与定价、账号用量连接器、路由规则、别名、智能体配置、客户端密钥和设置。
- **OmniRoute** — 从 SQLite 存储或 JSON 导出导入：供应商节点与连接、组合、自定义模型、别名、客户端密钥、优先级、启用状态和限流覆盖。加密的 `enc:v1:...` 凭据会使用 `STORAGE_ENCRYPTION_KEY` 或你提供的密钥解密。
- **转换无损** — 旧版自定义链会在规范化时变成原生路由，别名变为单目标路由，可关闭的面板卡片和 worker 日志摘要会列出每个转换条目。

在面板的 **设置 → 配置** 中导入或导出，或运行 `tools/import-legacy-config.mjs` 独立转换工具。路由器只保存密钥*名称* — 密钥值始终保存在 Orca 的加密密钥库中。

---

## 模型上下文窗口

智能体需要每个模型的上下文和输出限制，才能正确报告用量并避免过早压缩长上下文模型。供应商 API 对这些元数据没有统一规范，因此路由器分四层处理：

1. **自动发现** — `获取模型` 会保留供应商暴露的限制。支持常见字段名：`context_length`（OpenRouter）、`top_provider.max_completion_tokens`、`inputTokenLimit` / `outputTokenLimit`（Gemini）、`max_model_len`（vLLM）、`max_input_tokens` / `max_output_tokens` 以及 `context_window` 变体。
2. **models.dev 目录** — 大多数 OpenAI 兼容端点只返回模型 id。路由器会拉取与 OpenCode 相同的公开目录（`https://models.dev/api.json`，缓存 24 小时），并按 Base URL 匹配供应商。模型 id 先精确匹配，再去除尾部日期后缀匹配（`deepseek-v4.1-flash-1017` → `deepseek-v4.1-flash`）。不依赖任何第三方工具或本地缓存。
3. **手动覆盖** — 在供应商的 **模型** 框中可添加两个可选列：
   ```
   deepseek-v4.1-flash | 1000000 | 384000
   kimi-k3 | 262144
   ```
   格式为 `model-id | context window | max output`，任一列都可省略。
4. **回退** — 未知窗口的模型沿用旧行为（Codex 目录使用 128k；OpenCode 不写 `limit` 条目）。

优先级按字段生效：模型条目上的显式值优先，其次是发现缓存（按供应商和 Base URL 区分），再次是 models.dev，最后是回退值。路由和别名会继承其目标中最小的已知窗口，避免故障转移时静默超出较小备用模型的限制。

生效位置：

- OpenCode 配置：`provider["orca-router"].models[id].limit = { context, output }`
- Codex 目录：每个模型的 `context_window` / `max_context_window`
- 网关 `GET /v1/models`：`context_length` 和 `max_output_tokens`

修改窗口后请重启智能体会话 — 目录在启动时生成。

## 隐私与安全

- **仅绑定本地**：网关监听 `1.3.56.1:18080`，不暴露到外部网络。
- **加密密钥存储**：所有 API 密钥和浏览器会话 Cookie 保存在 Orca 的加密 `secrets:own` 密钥库中。
- **Orca 智能体默认走路由**：在 Orca 中启动的智能体会通过单次启动覆盖指向网关。**智能体** 页的 Codex 和 OpenCode 开关还会把路由供应商发布到对应工具的全局配置，使 Orca 智能体会话和普通终端会话看到相同模型。**同时路由 Orca 外的 Codex 和 OpenCode** 设置会强制两者开启；路由器停止或关闭相应开关时，添加的条目会被移除。
- **无遥测**：没有跟踪或分析。除你配置的供应商外，唯一的外部请求是用于解析模型上下文窗口的公开 models.dev 目录查询（每 24 小时一次）。

---

## 许可证

MIT © [Orca Community](LICENSE)
