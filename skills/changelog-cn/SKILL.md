---
name: changelog-cn
description: >-
  Use this skill whenever the user asks to view Antigravity's latest changelog,
  open the standalone Chinese changelog popup window, summarize recent
  Antigravity App / CLI / IDE updates in Chinese, compare changes across
  versions, or check whether a newer official version is available.
---

# Antigravity 中文更新日志查询与弹窗技能

本技能配套 `antigravity-changelog-cn` 插件，脚本位于 `%USERPROFILE%\.gemini\config\plugins\antigravity-changelog-cn\scripts\`（macOS/Linux 为 `~/.gemini/config/plugins/antigravity-changelog-cn/scripts/`）。

## 常用操作命令

1. **查看本机版本、官方最新动态、代理补丁体检与偏好设置**：
   ```powershell
   node "$env:USERPROFILE\.gemini\config\plugins\antigravity-changelog-cn\scripts\changelog-core.mjs" status
   ```
2. **仅执行代理补丁与本地端口深度体检**：
   ```powershell
   node "$env:USERPROFILE\.gemini\config\plugins\antigravity-changelog-cn\scripts\changelog-core.mjs" proxy-check
   ```
3. **弹出独立轻量中文更新小窗**：
   ```powershell
   # 重新打开最近一次生成的更新小窗
   node "$env:USERPROFILE\.gemini\config\plugins\antigravity-changelog-cn\scripts\popup-worker.mjs" --open

   # 临时预览从某个旧版本升级到当前版本的弹窗（不修改状态）
   node "$env:USERPROFILE\.gemini\config\plugins\antigravity-changelog-cn\scripts\popup-worker.mjs" --simulate 2.41.1
   ```
4. **拉取官网更新日志与新模型动态（用于对话内深度问答/对比）**：
   ```powershell
   node "$env:USERPROFILE\.gemini\config\plugins\antigravity-changelog-cn\scripts\changelog-core.mjs" latest --count 3
   node "$env:USERPROFILE\.gemini\config\plugins\antigravity-changelog-cn\scripts\changelog-core.mjs" latest --version 2.42.0
   node "$env:USERPROFILE\.gemini\config\plugins\antigravity-changelog-cn\scripts\changelog-core.mjs" models
   ```

## 对齐规范

在对话内回答更新日志问题时，必须严格基于脚本返回的官网原文与官方简体中文词典结果总结，不编造任何官网未提及的功能或修复，并附上官网锚点链接（`url`）。
