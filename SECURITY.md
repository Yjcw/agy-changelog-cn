# 安全说明 · Security Policy

## 安全设计原则

`antigravity-changelog-cn` 面向本地桌面客户端构建，遵循最小权限与零侵入原则：

1. **零遥测 / 零数据上报**：插件仅向 Google 官方域名 `https://antigravity.google` 拉取公开更新日志与中文词典（仅在官网尚未同步中文包时回退翻译公开英文更新条目），不采集、不上传任何用户对话、代码、账号或系统信息。
2. **零远程代码执行**：解析官网 Vite `zh-CN` 词典模块时采用纯静态字符串扫描 + `JSON.parse()`，**完全不使用 `eval`、`new Function` 或 `node:vm`**。
3. **零对话侵入**：`scripts/session-start.mjs` 钩子永远向标准输出返回空对象 `{}`，绝不向任何用户对话注入提示词或上下文。
4. **严格外链与脚本白名单**：
   - 浮窗和侧边栏面板打开外部链接前严格校验 `^https://`，拒绝 `file://`、`javascript:` 等非 HTTPS 协议；
   - WPF 浮窗执行代理体检时固定调用插件自身目录下的 `scripts/changelog-core.mjs`，不信任缓存 JSON 中的任意外部脚本路径。
5. **凭据保护**：读取本地代理配置并记忆可用代理时，若代理 URL 含 `username:password@` 凭据信息，绝不持久化写入 `state.json`。
6. **无外部 npm 依赖**：纯 Node.js 标准库 + Windows 原生 WPF / PowerShell，杜绝第三方供应链投毒风险。

## 漏洞反馈

如发现任何安全隐患，请勿在公开 Issue 中直接披露可利用细节，建议通过 GitHub Security Advisories（Private Vulnerability Reporting）联系维护者。
