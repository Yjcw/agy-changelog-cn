# 更新记录 · Changelog

## v2.0.0 (2026-12-24)
- **全异步非阻塞架构与单飞去重**：`changelog-core.mjs` 与 `mcp-server.mjs` 全面重构为单一套 `async` 核心（原生 `net.createConnection` 异步 TCP 探活取代 `spawn node -e`），`mcp-server.mjs` 并发处理请求并支持同键单飞去重，耗时网络拉取绝不阻塞 `ping` 与 `resources/read`；剔除 `structuredContent` 中未使用的 `rawMarkdown`，动态读取 `plugin.json` 版本号并补齐 `resources/templates/list` 与 `_meta.ui.csp`。
- **版本跨度升级简报（Range Diff）**：新增纯函数 `buildRangeDiff(releases, fromVer, toVer)` 与面板顶部可展开「升级简报条」，默认聚合 `本机 → 最新` 或任意两版变更，按「核心功能 / 行为变更 / Windows 专属 / 关键修复」去重归类，支持一键复制 Markdown 与挂载对话。
- **跨全表面全局检索 + 安全 `<mark>` 高亮**：新增纯函数 `searchAcrossSurfaces`，支持跨缓存 `App / CLI / IDE / SDK / Models` 全历史多词 AND 检索与 `Windows / 行为变更 / MCP` 快捷标签筛选，纯文本分词逐段转义后再包 `<mark>` 杜绝 XSS。
- **结构化只读 MCP 工具集 & 挂载到对话**：新增模型可见只读工具 `query_changelog` 与 `check_antigravity_health`，`changelog_panel_action` 严格校验动作并对未知工具/未知 `action` 显式返回 `isError: true`；面板按 `hostCapabilities.updateModelContext` 门控提供「挂载到对话」胶囊能力。
- **P0 可靠性与解析边界全面加固**：
  - `readWindowsProxyServer()` 先校验 `ProxyEnable == 1`，代理修复/强制刷新/清缓存自动重置代理缓存；
  - 所有状态与缓存文件统一 `tmp + rename` 原子写入（带 Windows 重试）；`popup-worker.mjs` 锁写 `{ pid, startedAt }` 并校验 PID 存活；修复 `autoPopup=false` 吞版本并误触发 `pre_update` 的 Bug；
  - `state.json` 维护最近 50 条版本跃迁、代理缺失/修复、新模型捕获与清缓存事件账本，收敛于「⚙ 设置与诊断抽屉」；
  - `parseChangelogSection` 支持 4 段版本号、无链接版本头、加粗 `**...**` headline 与缩进子列表；`cleanOfficialHtml` 完整解码数字/十六进制及 `&mdash;`/`&ndash;` 实体；`parseViteJsonModule` 容错多处 `JSON.parse(`；`session-start.mjs` 修复 fallback 转义。
- **回环代理端口延迟测速与活跃端口提示**：`checkProxyPatchHealth` 新增纯本地 `127.0.0.1` TCP 延迟测速（`probeTcpPortTimed`），当配置端口未监听时并发探活常见本地代理端口（`7897`/`7890`/`7891`/`10808`/`10809`/`1080`/`2080`/`10801`）并在体检与诊断抽屉给出提示（零进程枚举、零越权，严格遵守 `SECURITY.md`）。
- **面板与 WPF 浮窗深度打磨**：补齐 SEP-1865 完整协议桥（`ResizeObserver`、`tool-input` 消除双拉竞态、`hostCapabilities` 门控、主题切换残留清理、WCAG >= 4.5:1 对比度、360px 窄屏减负与 ARIA/快捷键）；WPF 浮窗实现异步代理体检、单实例命名事件唤醒刷新、DPI 缩放采样，同时保持主窗口拖拽零卡边（主窗拖出屏幕边缘仍紧贴右下角）；重绘高对比 `assets/logo.svg`。

## v1.5.0 (2026-12-19)
- **核心变化摘要引擎**：内置纯本地「官方锚点 + 领域加权」摘要提炼引擎，结合官网标题、导读与 `releases.json` 官方亮点，自动筛选 3–5 条核心新功能/行为变更 + 最多 2 条关键修复，并打标 `核心功能 / 行为变更 / 关键修复 / Windows`。
- **信息层级优化**：右下角轻提示（Stage 1）展示前 2 条核心预览；详情卡片与侧边栏面板顶部置顶「⚡ 本版核心变化」高亮区，完整变更明细默认全折叠（搜索或分类过滤时自动展开）。
- **实时明暗主题同步**：WPF 浮窗全量迁移至 `{DynamicResource}` 动态画刷，每 150ms 检测主窗口安全区域亮暗像素与宿主快照，切主题瞬间同步且保持滚动位置。
- **拖拽无卡边**：移除浮窗屏幕边界夹紧限制，主窗口部分拖出屏幕外时浮窗依然紧贴右下角。
- **安全加固与开源打包**：彻底移除 `node:vm` 改为零执行静态 JSON 解析；修复 CP936/GBK 控制台下代理体检 JSON 乱码；严格 `https://` 外链白名单与脚本路径锁定；新增 `install.ps1`、`uninstall.ps1` 与自动化测试套件。

## v1.4.0 (2026-12-19)
- **代理补丁深度体检**：新增本地代理端口 TCP 探活，区分「补丁缺失」与「本地代理未监听」，更新后检测到 `version.dll` 缺失立即独立告警。
- **侧边栏设置抽屉（⚙）**：可视化管理自动弹窗、新模型提醒、官网新版预警、默认语言、自动收起时长与后台计划任务启停。
- **离线缓存与阅读增强**：新增 `docs-cache.json` 离线兜底、`官方中文 / 机翻兜底` 来源微标、分类筛选与一键复制 Markdown 摘要。

## v1.3.0 (2026-12-19)
- **官方简体中文词典直连**：动态解析 Google 官网 Vite `zh-CN/releases.json` 词典，实现 100% 官网中文对齐；仅在官网尚未发布中文包时降级双引擎机翻兜底。
- **新模型上线提醒 & 代理体检联动**：后台每 2 小时静默监测 `releases.json` 新模型发布，集成 `antigravity-proxy` `doctor.ps1` 一键修复。

## v1.2.0 (2026-12-19)
- **60Hz+ 原生跟手吸附**：采用 C# `SetWinEventHook(EVENT_OBJECT_LOCATIONCHANGE)` + `SetWindowPos` 绑定主窗口 `Owner`，彻底消除拖动掉帧。
- **双形态融合**：同时提供右下角原生无边框两段式 WPF 浮窗与 Antigravity 左侧栏原生 MCP App 面板。

## v1.0.0 (2026-12-19)
- 首个版本：零对话侵入 `SessionStart` 钩子 + Windows 计划任务后台版本检测。
