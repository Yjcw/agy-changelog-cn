<div align="center">
  <img src="assets/logo.svg" alt="Antigravity 中文更新日志" width="84" height="84" />
  <h1>Antigravity 中文更新日志 (<code>antigravity-changelog-cn</code>)</h1>
  <p><strong>双形态、全异步非阻塞、零对话侵入、100% 对齐 Google 官网简体中文词典</strong>的 Antigravity 更新日志、版本跨度简报与代理守护插件</p>
  <p>
    <a href="https://github.com/Yjcw/agy-changelog-cn/actions/workflows/test.yml"><img alt="CI" src="https://github.com/Yjcw/agy-changelog-cn/actions/workflows/test.yml/badge.svg" /></a>
    <img alt="Version" src="https://img.shields.io/badge/version-2.0.0-2563EB?style=flat-square" />
    <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%2010%2F11-0EA5E9?style=flat-square" />
    <img alt="Node" src="https://img.shields.io/badge/node-%3E%3D18-10B981?style=flat-square" />
    <img alt="Dependencies" src="https://img.shields.io/badge/dependencies-0-34D399?style=flat-square" />
    <img alt="License" src="https://img.shields.io/badge/license-MIT-64748B?style=flat-square" />
  </p>
</div>

---

## ✨ 为什么做这个插件？

Google Antigravity 桌面客户端每次静默更新后，应用内不会自动弹出中文更新说明；而去官网翻看动辄三四十条的英文更新日志又费时费力。

`antigravity-changelog-cn` v2.0 以**零外部依赖、零对话侵入、全异步架构**解决四大痛点：
1. **直连 Google 官网简体中文词典**（100% 官方中文，而非生硬机翻），离线自动回退本地缓存；
2. **版本跨度升级简报（Range Diff）+ 跨全表面全局检索**：3 秒看懂「本机 → 最新」跨版本的核心功能、行为变更、Windows 专属改动与关键修复，支持一键复制 Markdown 或直接「挂载到对话」问 AI；
3. **只读结构化 MCP 工具集**：对话中问版本差异、排查代理状态或查某项特性何时上线时，AI 直接调用 `query_changelog` / `check_antigravity_health` 拿官方结构化数据，无需拼 Shell 命令；
4. **双形态融合与可靠性加固**：更新或新模型上线时在主窗口右下角弹出**原生无边框 60Hz+ 跟手轻提示**（支持异步代理体检与单实例唤醒刷新），同时在左侧栏内置 **SEP-1865 合规原生 MCP App 面板**。

---

## 🎯 核心特性

### 1. 应用内原生侧边栏面板（MCP App · SEP-1865）
- 直接注册到 Antigravity **左侧栏「更新日志」** 与 **右侧辅助面板 `+` 菜单**，完整支持 `ResizeObserver` 自适应高度、宿主题变量实时响应与 `color-scheme` 同步、WCAG >= 4.5:1 对比度与 360px 窄屏减负；
- **升级简报条（Range Diff）**：位于列表顶部可一键展开，默认聚合 `本机 → 最新`（或任意两版）变更并按「核心功能 / 行为变更 / Windows 专属 / 关键修复」去重归类，支持复制 Markdown 与挂载对话；
- **跨全表面全局检索**：基于本地缓存毫秒级同时搜索 `App / CLI / IDE / SDK / Models` 全历史，支持多词 AND、`Windows / 行为变更 / MCP` 快捷标签、纯文本安全 `<mark>` 高亮与一键清空筛选；
- **挂载到对话（`updateModelContext`）**：在支持会话能力的视图中，每张版本卡与升级简报都可一键将结构化中文摘要作为上下文胶囊挂载到当前对话；
- **⚙ 设置与诊断抽屉**：集中管理自动弹窗、新模型提醒、官网新版提前预警、默认语言、自动收起时长、后台计划任务启停，以及缓存年龄 / 当前生效代理 / 词典状态 / 一键清空重建缓存与最近更新/代理事件账本。

### 2. 结构化只读 MCP 工具集
- `open_changelog_panel`：打开应用内更新日志面板（`global` + `aux_pane`）。
- `query_changelog`：只读查询指定表面更新记录、跨表面关键词/标签检索，或生成 `fromVersion → toVersion` 跨版本升级简报。
- `check_antigravity_health`：只读体检本机版本 vs 官网最新、代理补丁与本地端口状态、后台计划任务与最近事件账本。
- `changelog_panel_action`（`visibility: ["app"]`）：面板专属动作通道，未知 `action` 显式返回 `isError: true`。

### 3. 右下角原生无边框两段式浮窗（Windows WPF）
- **零对话侵入**：`SessionStart` 钩子永远返回 `{}`，不污染任何对话上下文；
- **60Hz+ 原生跟手吸附 & 拖拽零卡边**：绑定 Antigravity 主窗口 `Owner` + Win32 `SetWinEventHook`，主窗口拖出屏幕边缘时浮窗依然紧贴右下角不卡边（仅在无主窗独立回退时按显示器工作区定位，展开详情自适应低分辨率屏最大宽高）；
- **全异步代理交互与单实例唤醒**：代理体检/修复全部后台异步执行零假死；重复触发通过命名事件 `Local\AntigravityChangelogToastRefresh` 唤醒已有浮窗即时刷新并重置倒计时；
- **实时明暗主题同步**：全量 WPF `{DynamicResource}` 动态画刷，按 DPI 缩放采样坐标（`>= 800ms` 低开销轮询），切换主题瞬间同步并保持折叠区状态。

### 4. 全异步内核与工程可靠性（v2.0 加固）
- **非阻塞异步引擎 + 单飞去重**：网络请求、PowerShell/schtasks 与原生 `net.createConnection` TCP 探活全面异步化，并发加载绝不阻塞 `ping` 与 `resources/read`；
- **代理探测防死循环 & 回环端口延迟诊断**：读取 Windows 系统代理前严格校验 `ProxyEnable == 1`；代理修复、强制刷新或清缓存时自动重置内存代理缓存；本地代理体检新增纯回环（`127.0.0.1`）TCP 延迟测速，当配置端口未监听时自动提示本机其他活跃代理端口（如 `7897`/`7890`/`10808`），零进程读取、零越权；
- **原子写入 & PID 存活锁**：所有状态与缓存 JSON 统一采用 `tmp + rename`（带 Windows 重试容错）原子写入；后台守护锁写入 `{ pid, startedAt }` 并通过 `process.kill(pid, 0)` 校验进程存活；
- **轻量事件账本**：`state.json` 自动维护最近 50 条版本跃迁、代理缺失/修复与新模型捕获事件。

---

## 📦 环境要求

- **操作系统**：Windows 10 / 11（内置 PowerShell 5.1 与 .NET WPF；侧边栏面板和 CLI 也兼容 macOS / Linux）
- **Node.js**：`>= 18.0.0`（零 npm 依赖，无需 `npm install`）
- **客户端**：Google Antigravity Desktop

---

## 🚀 快速安装（Windows）

```powershell
# 1. 克隆仓库
git clone https://github.com/Yjcw/agy-changelog-cn.git
cd agy-changelog-cn

# 2. 运行一键安装脚本（复制插件、初始化基线版本、注册后台静默检测任务）
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

> 如只需使用应用内侧边栏面板、不想注册后台 5 分钟静默检测计划任务，可加上 `-SkipTasks`：
> ```powershell
> powershell -ExecutionPolicy Bypass -File .\install.ps1 -SkipTasks
> ```

安装完成后，**重启 Antigravity**（或在 Antigravity 插件管理器中启用 `Antigravity 中文更新日志`），即可在左侧栏看到 **「更新日志」** 入口。

### 卸载

```powershell
# 卸载插件并移除计划任务（保留本地缓存与偏好设置）
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1

# 彻底卸载并清空本地缓存目录 (%LOCALAPPDATA%\antigravity-changelog-cn)
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1 -PurgeData
```

---

## 🛠️ 常用手动命令

```powershell
# 手动预览最新右下角轻提示
schtasks /Run /TN "AntigravityChangelogOpen"

# 查看本机版本、官方最新版、偏好设置、计划任务、代理体检与最近事件
node "%USERPROFILE%\.gemini\config\plugins\antigravity-changelog-cn\scripts\changelog-core.mjs" status

# 仅执行代理补丁与本地端口体检
node "%USERPROFILE%\.gemini\config\plugins\antigravity-changelog-cn\scripts\changelog-core.mjs" proxy-check

# 清空缓存并重置代理探测状态
node "%USERPROFILE%\.gemini\config\plugins\antigravity-changelog-cn\scripts\changelog-core.mjs" clear-cache

# 查看官网最新模型发布列表
node "%USERPROFILE%\.gemini\config\plugins\antigravity-changelog-cn\scripts\changelog-core.mjs" models

# 模拟从旧版本升级到当前版本的完整弹窗预览（不修改本地状态）
node "%USERPROFILE%\.gemini\config\plugins\antigravity-changelog-cn\scripts\popup-worker.mjs" --simulate 2.41.1
```

---

## 🧪 运行自动化测试

本项目自带零依赖离线 + MCP stdio 集成测试套件，覆盖解析边界、版本跨度对比、跨表面检索与 XSS 安全高亮、`ProxyEnable=0`、代理五态、PID 锁与原子写、`autoPopup=false` 状态机、MCP stdio 并发不阻塞 `ping` 与 `isError: true`、面板 HTML/对比度/桥协议及 PowerShell AST 校验：

```powershell
node tests/run-tests.mjs
```

---

## 🏗️ 项目结构

```text
antigravity-changelog-cn/
├── plugin.json                   # Antigravity 插件清单（版本单一真相源）
├── hooks.json                    # 零侵入 SessionStart 钩子配置
├── mcp_config.json               # Stdio MCP App 服务配置
├── install.ps1 / uninstall.ps1   # Windows 一键安装与卸载脚本
├── assets/logo.svg               # 128×128 高对比矢量图标
├── scripts/
│   ├── changelog-core.mjs        # 全异步核心引擎（词典、摘要、Range Diff、全局检索、代理体检、事件账本）
│   ├── mcp-server.mjs            # 全异步单飞去重 Stdio MCP App 服务端（3 只读工具 + 1 app-only 工具）
│   ├── panel-ui.mjs              # SEP-1865 自包含应用内侧边栏面板 UI
│   ├── popup-worker.mjs          # 异步后台更新/新模型/代理告警守护进程（PID 锁 + 原子写）
│   ├── session-start.mjs         # 零对话侵入钩子入口（恒返回 {}）
│   ├── toast-popup.ps1           # 原生 WPF 无边框两段式浮窗（异步代理操作 + 单实例唤醒 + DPI 钳制）
│   ├── run-hidden.vbs            # 无黑框启动后台检测包装脚本
│   └── open-popup-hidden.vbs     # 无黑框启动手动预览包装脚本
├── skills/changelog-cn/SKILL.md  # 按需对话查询与诊断技能说明
└── tests/run-tests.mjs           # 全套离线单测 + MCP stdio 并发集成测试套件
```

---

## 🔒 隐私与安全

详见 [SECURITY.md](SECURITY.md)。核心承诺：**零遥测、零对话注入、零 `eval`/`vm` 远程代码执行、零第三方 npm 依赖、严格 `https://` 外链校验、代理凭据不落盘**。

---

## 📄 开源协议

基于 [MIT License](LICENSE) 开源。欢迎提交 Issue 与 Pull Request！
