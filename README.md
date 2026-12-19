<div align="center">
  <img src="assets/logo.svg" alt="Antigravity 中文更新日志" width="84" height="84" />
  <h1>Antigravity 中文更新日志 (<code>antigravity-changelog-cn</code>)</h1>
  <p><strong>双形态、零对话侵入、100% 对齐 Google 官网简体中文词典</strong>的 Antigravity 更新日志、核心摘要与代理守护插件</p>
  <p>
    <a href="https://github.com/Yjcw/agy-changelog-cn/actions/workflows/test.yml"><img alt="CI" src="https://github.com/Yjcw/agy-changelog-cn/actions/workflows/test.yml/badge.svg" /></a>
    <img alt="Version" src="https://img.shields.io/badge/version-1.5.0-2563EB?style=flat-square" />
    <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%2010%2F11-0EA5E9?style=flat-square" />
    <img alt="Node" src="https://img.shields.io/badge/node-%3E%3D18-10B981?style=flat-square" />
    <img alt="Dependencies" src="https://img.shields.io/badge/dependencies-0-34D399?style=flat-square" />
    <img alt="License" src="https://img.shields.io/badge/license-MIT-64748B?style=flat-square" />
  </p>
</div>

---

## ✨ 为什么做这个插件？

Google Antigravity 桌面客户端每次静默更新后，应用内不会自动弹出中文更新说明；而去官网翻看动辄三四十条的英文更新日志又费时费力。

`antigravity-changelog-cn` 以**零外部依赖、零对话侵入**的方式解决三个痛点：
1. **直连 Google 官网简体中文词典**（100% 官方中文，而非生硬机翻），离线自动回退本地缓存；
2. **本地「官方锚点 + 领域加权」核心变化摘要引擎**：从几十条冗长更新里自动提炼 3–5 条主打新功能 + 1–2 条高危/Windows 关键修复，醒目置顶，明细默认全折叠；
3. **双形态融合**：更新或新模型上线时在 Antigravity 主窗口右下角弹出**原生无边框 60Hz+ 跟手轻提示**，同时在左侧栏内置**原生 MCP App 更新日志面板**，并可选联动 `antigravity-proxy` 一键体检与修复代理补丁。

---

## 🎯 核心特性

### 1. 右下角原生无边框两段式浮窗（Windows WPF）
- **零对话侵入**：`SessionStart` 钩子永远返回 `{}`，不污染任何对话上下文；
- **60Hz+ 原生跟手吸附**：绑定 Antigravity 主窗口 `Owner` + Win32 `SetWinEventHook(EVENT_OBJECT_LOCATIONCHANGE)`，拖动窗口（哪怕部分拖出屏幕外）、最小化、Alt+Tab 均与主窗口一体化联动；
- **实时明暗主题同步**：全量 WPF `{DynamicResource}` 动态画刷，每 `150ms` 监听主窗口明暗变化，切换主题瞬间同步变色；
- **两段式轻交互**：
  - **Stage 1（轻提示）**：展示版本号、改进/修复计数以及前 2 条核心变化预览；
  - **Stage 2（展开详情）**：顶部高亮 **「⚡ 本版核心变化」** 卡片，完整列表默认折叠按需展开，支持 **中文 / 双语 / 原文** 切换与底部实时代理体检。

### 2. 应用内原生侧边栏面板（MCP App）
- 直接注册到 Antigravity **左侧栏「更新日志」** 与 **右侧辅助面板 `+` 菜单**；
- 支持 **桌面端 App / ✨ 新模型 / CLI / IDE / SDK** 切换、关键词搜索、**全部 / 仅改进 / 仅修复** 分类筛选、`官方中文 / 机翻兜底` 来源微标、**一键复制核心摘要（Markdown）**；
- 内置 **⚙ 设置抽屉**：可视化配置自动弹窗、新模型提醒、官网新版提前预警、默认语言、自动收起时长，以及一键暂停/恢复后台 5 分钟计划任务；
- 自动将拉取数据落盘至 `docs-cache.json`，断网或代理未开时依然秒开。

### 3. 代理补丁深度体检 & 新模型上线提醒
- 后台每 2 小时静默监测官网 `releases.json` 新模型发布动态；
- 可选联动 `antigravity-proxy`：检测 `version.dll`、`config.json` 并对本地代理端口做 **TCP 探活**，清晰区分「补丁缺失（一键调用 `doctor.ps1` 修复）」与「本地代理未启动」；
- 自动记忆上次可用代理（不含凭据），即使大版本覆盖清空 `config.json` 仍能拉取日志并弹出修复提示。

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

# 查看本机版本、官方最新版、偏好设置、计划任务与代理体检状态
node "%USERPROFILE%\.gemini\config\plugins\antigravity-changelog-cn\scripts\changelog-core.mjs" status

# 仅执行代理补丁与本地端口体检
node "%USERPROFILE%\.gemini\config\plugins\antigravity-changelog-cn\scripts\changelog-core.mjs" proxy-check

# 查看官网最新模型发布列表
node "%USERPROFILE%\.gemini\config\plugins\antigravity-changelog-cn\scripts\changelog-core.mjs" models

# 模拟从旧版本升级到当前版本的完整弹窗预览（不修改本地状态）
node "%USERPROFILE%\.gemini\config\plugins\antigravity-changelog-cn\scripts\popup-worker.mjs" --simulate 2.41.1
```

---

## 🧪 运行自动化测试

本项目自带零依赖测试套件，涵盖核心摘要引擎、无 `eval` 静态词典解析、MCP 协议、钩子零侵入契约、安全防护与 PowerShell 语法/BOM 校验：

```powershell
node tests/run-tests.mjs
```

---

## 🏗️ 项目结构

```text
antigravity-changelog-cn/
├── plugin.json                   # Antigravity 插件清单
├── hooks.json                    # 零侵入 SessionStart 钩子配置
├── mcp_config.json               # Stdio MCP App 服务配置
├── install.ps1 / uninstall.ps1   # Windows 一键安装与卸载脚本
├── assets/logo.svg               # 128×128 矢量图标
├── scripts/
│   ├── changelog-core.mjs        # 核心引擎（官方中文词典、核心摘要、代理体检、离线缓存）
│   ├── mcp-server.mjs            # 零依赖 Stdio MCP App 服务端
│   ├── panel-ui.mjs              # 应用内侧边栏面板 UI
│   ├── popup-worker.mjs          # 后台更新/新模型/代理告警守护进程
│   ├── session-start.mjs         # 零对话侵入钩子入口（恒返回 {}）
│   ├── toast-popup.ps1           # 原生 WPF 无边框两段式浮窗（实时主题同步 + 60Hz+ 跟手）
│   ├── run-hidden.vbs            # 无黑框启动后台检测包装脚本
│   └── open-popup-hidden.vbs     # 无黑框启动手动预览包装脚本
├── skills/changelog-cn/SKILL.md  # 按需对话查询技能说明
└── tests/run-tests.mjs           # 自动化完整性与安全测试套件
```

---

## 🔒 隐私与安全

详见 [SECURITY.md](SECURITY.md)。核心承诺：**零遥测、零对话注入、零 `eval`/`vm` 远程代码执行、零第三方 npm 依赖、严格 `https://` 外链校验、代理凭据不落盘**。

---

## 📄 开源协议

基于 [MIT License](LICENSE) 开源。欢迎提交 Issue 与 Pull Request！
