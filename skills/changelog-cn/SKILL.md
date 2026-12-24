---
name: changelog-cn
description: >-
  Use this skill whenever the user asks to view Antigravity's latest changelog,
  open the standalone Chinese changelog popup window, summarize recent
  Antigravity App / CLI / IDE / SDK updates in Chinese, compare changes across
  versions, search changelog history across surfaces, or check local version and
  proxy patch health.
---

# Antigravity 中文更新日志查询与诊断技能（v2.0）

本技能配套 `antigravity-changelog-cn` 插件，优先使用内置只读 MCP 工具直接获取结构化官方中文结果（免拼装 Shell 命令），也支持在需要时调用本地脚本。

## 优先使用结构化 MCP 工具（只读）

1. **`open_changelog_panel`**：打开应用内原生侧边栏中文更新日志面板（支持 `surface`: `hub`/`cli`/`ide`/`sdk`/`models`，`count`: `1..15`）。
2. **`query_changelog`**：
   - 查询最近版本：`{ "surface": "hub", "count": 5 }` 或 `{ "surface": "models", "count": 5 }`
   - 跨版本升级简报（Range Diff）：`{ "surface": "hub", "fromVersion": "2.41.0", "toVersion": "2.42.0" }`
   - 跨全表面关键词与标签检索：`{ "surface": "all", "query": "mcp windows", "tag": "windows" }`（`tag` 支持 `all`/`windows`/`change`/`mcp`/`fix`/`feature`）
3. **`check_antigravity_health`**：一次性获取本机版本 vs 官网最新版本、最新模型动态、代理补丁与本地端口健康状态、后台计划任务状态与最近 15 条更新/代理事件账本。

## 常用本地 CLI 命令（备用）

脚本位于 `%USERPROFILE%\.gemini\config\plugins\antigravity-changelog-cn\scripts\`（macOS/Linux 为 `~/.gemini/config/plugins/antigravity-changelog-cn/scripts/`）：

```powershell
# 查看本机版本、官方最新动态、代理补丁体检、最近事件与偏好设置
node "$env:USERPROFILE\.gemini\config\plugins\antigravity-changelog-cn\scripts\changelog-core.mjs" status

# 仅执行代理补丁与本地端口异步 TCP 深度体检
node "$env:USERPROFILE\.gemini\config\plugins\antigravity-changelog-cn\scripts\changelog-core.mjs" proxy-check

# 清理本地缓存并重置代理探测缓存
node "$env:USERPROFILE\.gemini\config\plugins\antigravity-changelog-cn\scripts\changelog-core.mjs" clear-cache

# 重新打开最近一次生成的右下角轻提示，或模拟升级预览
node "$env:USERPROFILE\.gemini\config\plugins\antigravity-changelog-cn\scripts\popup-worker.mjs" --open
node "$env:USERPROFILE\.gemini\config\plugins\antigravity-changelog-cn\scripts\popup-worker.mjs" --simulate 2.41.1
```

## 对齐规范

在对话内回答更新日志问题时，必须严格基于 MCP 工具或脚本返回的官网原文与官方简体中文词典结果总结，不编造任何官网未提及的功能或修复，并附上官网锚点链接（`url`）。
