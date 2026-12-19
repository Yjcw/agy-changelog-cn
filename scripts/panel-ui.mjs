export function buildPanelHtml() {
  return `<!doctype html>
<html lang="zh-CN" data-mode="zh" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Antigravity 中文更新日志</title>
<style>
  :root {
    --bg-1: var(--color-background-primary, #0f172a);
    --bg-2: var(--color-background-secondary, #162032);
    --bg-3: var(--color-background-tertiary, #1e293b);
    --fg-1: var(--color-text-primary, #f1f5f9);
    --fg-2: var(--color-text-secondary, #cbd5e1);
    --fg-3: var(--color-text-tertiary, #94a3b8);
    --bd-1: var(--color-border-primary, #293548);
    --accent: var(--color-text-info, #38bdf8);
    --accent-bg: var(--color-background-info, rgba(56, 189, 248, 0.14));
    --ok-fg: var(--color-text-success, #34d399);
    --ok-bg: var(--color-background-success, rgba(16, 185, 129, 0.14));
    --warn-fg: var(--color-text-warning, #fb923c);
    --warn-bg: var(--color-background-warning, rgba(251, 146, 60, 0.14));
    --font: var(--font-sans, "Segoe UI", "Microsoft YaHei UI", system-ui, -apple-system, sans-serif);
  }
  html[data-theme="light"] {
    --bg-1: var(--color-background-primary, #ffffff);
    --bg-2: var(--color-background-secondary, #f8fafc);
    --bg-3: var(--color-background-tertiary, #f1f5f9);
    --fg-1: var(--color-text-primary, #0f172a);
    --fg-2: var(--color-text-secondary, #334155);
    --fg-3: var(--color-text-tertiary, #64748b);
    --bd-1: var(--color-border-primary, #e2e8f0);
    --accent: var(--color-text-info, #2563eb);
    --accent-bg: var(--color-background-info, rgba(37, 99, 235, 0.10));
    --ok-fg: var(--color-text-success, #047857);
    --ok-bg: var(--color-background-success, #ecfdf5);
    --warn-fg: var(--color-text-warning, #c2410c);
    --warn-bg: var(--color-background-warning, #fff7ed);
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: var(--bg-1);
    color: var(--fg-1);
    font: 13.5px/1.6 var(--font);
    min-height: 100%;
  }
  .shell {
    max-width: 920px;
    margin: 0 auto;
    padding: 16px 18px 36px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .hero {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding: 14px 16px;
    border-radius: 12px;
    background: var(--bg-2);
    border: 1px solid var(--bd-1);
  }
  .hero-left { display: flex; flex-direction: column; gap: 4px; }
  .hero-title { font-size: 16px; font-weight: 700; display: flex; align-items: center; gap: 8px; }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--accent); display: inline-block; }
  .status-row { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; font-size: 12px; color: var(--fg-3); }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 11.5px;
    font-weight: 600;
  }
  .pill.ver { background: var(--bg-3); color: var(--fg-1); }
  .pill.ok { background: var(--ok-bg); color: var(--ok-fg); }
  .pill.new { background: var(--warn-bg); color: var(--warn-fg); }
  .hero-actions { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
  button {
    font: inherit;
    cursor: pointer;
    border: 1px solid var(--bd-1);
    background: var(--bg-3);
    color: var(--fg-1);
    border-radius: 8px;
    padding: 5px 11px;
    font-size: 12px;
    transition: opacity 0.12s ease, border-color 0.12s ease, background 0.12s ease;
  }
  button:hover { border-color: var(--accent); }
  button:disabled { opacity: 0.55; cursor: default; }
  button.primary { background: var(--accent); border-color: var(--accent); color: #fff; font-weight: 600; }
  button.icon-toggle { padding: 5px 9px; font-size: 13px; }
  button.icon-toggle.active { border-color: var(--accent); background: var(--accent-bg); color: var(--accent); }

  .settings-drawer {
    display: none;
    padding: 13px 16px;
    border-radius: 12px;
    background: var(--bg-2);
    border: 1px solid var(--bd-1);
    flex-direction: column;
    gap: 10px;
  }
  .settings-drawer.open { display: flex; }
  .settings-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 13px;
    font-weight: 700;
    color: var(--fg-1);
  }
  .settings-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
    gap: 10px 16px;
  }
  .set-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 12.5px;
    color: var(--fg-2);
    padding: 6px 10px;
    border-radius: 8px;
    background: var(--bg-1);
    border: 1px solid var(--bd-1);
  }
  .set-item label { cursor: pointer; display: flex; align-items: center; gap: 7px; flex: 1; }
  .set-item input[type="checkbox"] { accent-color: var(--accent); width: 15px; height: 15px; cursor: pointer; }
  .set-select {
    padding: 3px 7px;
    border-radius: 6px;
    border: 1px solid var(--bd-1);
    background: var(--bg-2);
    color: var(--fg-1);
    font: inherit;
    font-size: 12px;
  }

  .toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }
  .tabs, .seg {
    display: inline-flex;
    gap: 2px;
    padding: 3px;
    border-radius: 9px;
    background: var(--bg-2);
    border: 1px solid var(--bd-1);
  }
  .tabs button, .seg button {
    border: 0;
    background: transparent;
    color: var(--fg-2);
    padding: 4px 10px;
    border-radius: 6px;
  }
  .tabs button.active, .seg button.active {
    background: var(--accent);
    color: #fff;
    font-weight: 600;
  }
  .right-tools { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; flex: 1; justify-content: flex-end; }
  .search {
    min-width: 155px;
    max-width: 230px;
    flex: 1;
    padding: 6px 10px;
    border-radius: 8px;
    border: 1px solid var(--bd-1);
    background: var(--bg-2);
    color: var(--fg-1);
    font: inherit;
    font-size: 12.5px;
    outline: none;
  }
  .search:focus { border-color: var(--accent); }
  .count-sel {
    padding: 5px 8px;
    border-radius: 8px;
    border: 1px solid var(--bd-1);
    background: var(--bg-2);
    color: var(--fg-1);
    font: inherit;
    font-size: 12px;
  }
  .banner {
    padding: 9px 12px;
    border-radius: 10px;
    background: var(--accent-bg);
    border: 1px solid var(--bd-1);
    font-size: 12.5px;
    color: var(--fg-1);
    display: none;
  }
  .banner.show { display: block; }
  .list { display: flex; flex-direction: column; gap: 12px; }
  .card {
    background: var(--bg-2);
    border: 1px solid var(--bd-1);
    border-radius: 12px;
    padding: 15px 17px;
  }
  .card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 6px;
  }
  .ver-row { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
  .ver-num { font-size: 16px; font-weight: 700; color: var(--accent); }
  .date { font-size: 12px; color: var(--fg-3); }
  .src-tag {
    font-size: 10.5px;
    font-weight: 600;
    padding: 1px 6px;
    border-radius: 5px;
    letter-spacing: 0.01em;
  }
  .src-tag.official { background: var(--ok-bg); color: var(--ok-fg); }
  .src-tag.machine { background: var(--bg-3); color: var(--fg-3); }
  .badges { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
  .badge { font-size: 11.5px; font-weight: 600; padding: 2px 8px; border-radius: 999px; }
  .badge.imp { background: var(--ok-bg); color: var(--ok-fg); }
  .badge.fix { background: var(--warn-bg); color: var(--warn-fg); }
  .badge.patch { background: var(--bg-3); color: var(--fg-2); }
  .headline { margin: 4px 0 8px; font-size: 14.5px; font-weight: 700; line-height: 1.45; }
  .summary { margin: 0 0 10px; color: var(--fg-2); font-size: 13px; }
  .digest-box {
    margin: 8px 0 10px;
    padding: 12px 14px;
    border-radius: 10px;
    background: linear-gradient(135deg, var(--accent-bg), transparent 85%), var(--bg-1);
    border: 1px solid var(--bd-1);
    border-left: 3.5px solid var(--accent);
  }
  .digest-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 6px;
  }
  .digest-title {
    font-size: 12.5px;
    font-weight: 700;
    color: var(--accent);
    letter-spacing: 0.01em;
  }
  .digest-meta {
    font-size: 11px;
    color: var(--fg-3);
  }
  .digest-tldr {
    margin: 0 0 9px;
    font-size: 12.8px;
    color: var(--fg-2);
    line-height: 1.55;
  }
  .digest-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 7px;
  }
  .digest-item {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    font-size: 12.8px;
    line-height: 1.5;
    color: var(--fg-1);
  }
  .dtags {
    display: inline-flex;
    gap: 4px;
    flex-shrink: 0;
    margin-top: 2px;
  }
  .dtag {
    font-size: 10.5px;
    font-weight: 700;
    padding: 1px 6px;
    border-radius: 5px;
    white-space: nowrap;
  }
  .dtag.feature { background: var(--ok-bg); color: var(--ok-fg); }
  .dtag.change { background: var(--accent-bg); color: var(--accent); }
  .dtag.fix { background: var(--warn-bg); color: var(--warn-fg); }
  .dtag.win { background: var(--bg-3); color: var(--fg-2); border: 1px solid var(--bd-1); }
  .dtext { flex: 1; min-width: 0; }
  .dlead { font-weight: 700; color: var(--fg-1); }
  .dbody { color: var(--fg-2); }
  details.sec {
    margin-top: 8px;
    padding: 7px 10px;
    border-radius: 8px;
    background: var(--bg-1);
    border: 1px solid var(--bd-1);
  }
  details.sec summary {
    cursor: pointer;
    font-size: 12px;
    font-weight: 600;
    color: var(--fg-2);
    user-select: none;
    list-style: none;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  details.sec summary:hover { color: var(--accent); }
  details.sec summary::-webkit-details-marker { display: none; }
  details.sec summary::before { content: "▸"; display: inline-block; transition: transform 0.12s; }
  details.sec[open] summary::before { transform: rotate(90deg); }
  details.sec ul { margin: 8px 0 0; padding-left: 18px; display: flex; flex-direction: column; gap: 6px; }
  details.sec li { font-size: 13px; color: var(--fg-1); }
  code {
    font-family: Consolas, "Cascadia Code", monospace;
    font-size: 12px;
    background: var(--bg-3);
    padding: 1px 5px;
    border-radius: 4px;
  }
  .card-foot {
    margin-top: 12px;
    padding-top: 10px;
    border-top: 1px solid var(--bd-1);
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }
  .foot-links { display: flex; align-items: center; gap: 12px; }
  .link-btn {
    border: 0;
    background: transparent;
    color: var(--accent);
    font-weight: 600;
    font-size: 12px;
    padding: 2px 4px;
  }
  .link-btn:hover { text-decoration: underline; }
  .copy-btn {
    border: 1px solid var(--bd-1);
    background: var(--bg-3);
    color: var(--fg-2);
    font-size: 11.5px;
    padding: 3px 9px;
    border-radius: 6px;
  }
  .copy-btn:hover { border-color: var(--accent); color: var(--fg-1); }
  .empty {
    text-align: center;
    padding: 36px 16px;
    color: var(--fg-3);
    background: var(--bg-2);
    border: 1px solid var(--bd-1);
    border-radius: 12px;
  }
  html[data-mode="zh"] .t-en { display: none; }
  html[data-mode="en"] .t-zh { display: none; }
  html[data-mode="bi"] .t-zh { display: block; }
  html[data-mode="bi"] .t-en { display: block; margin-top: 2px; font-size: 12px; color: var(--fg-3); }
</style>
</head>
<body>
  <div class="shell">
    <section class="hero">
      <div class="hero-left">
        <div class="hero-title"><span class="dot"></span>Antigravity 中文更新日志</div>
        <div class="status-row" id="statusRow">
          <span>正在加载官网更新日志...</span>
        </div>
      </div>
      <div class="hero-actions">
        <button id="btnProxy" title="检查代理补丁与本地代理端口状态，补丁缺失时一键修复">代理体检</button>
        <button id="btnToast" title="用最新更新日志预览右下角无边框轻提示">预览轻提示</button>
        <button id="btnRefresh" class="primary">刷新官网数据</button>
        <button id="btnSettings" class="icon-toggle" title="插件偏好与后台检测设置">⚙ 设置</button>
      </div>
    </section>

    <section id="settingsDrawer" class="settings-drawer" aria-label="插件设置">
      <div class="settings-head">
        <span>插件偏好与后台检测</span>
        <span id="taskStatusText" style="font-size:12px;font-weight:500;color:var(--fg-3)">检测计划任务中...</span>
      </div>
      <div class="settings-grid">
        <div class="set-item">
          <label><input type="checkbox" id="optAutoPopup" checked />客户端更新后自动弹出轻提示</label>
        </div>
        <div class="set-item">
          <label><input type="checkbox" id="optModelAlerts" checked />官网发布新模型时自动提醒</label>
        </div>
        <div class="set-item">
          <label><input type="checkbox" id="optPreUpdate" />官网有新版时提前轻提示</label>
        </div>
        <div class="set-item">
          <span>默认显示语言</span>
          <select id="optDefaultMode" class="set-select">
            <option value="zh">中文（官方词典优先）</option>
            <option value="bi">中英双语</option>
            <option value="en">英文原文</option>
          </select>
        </div>
        <div class="set-item">
          <span>轻提示自动收起</span>
          <select id="optAutoClose" class="set-select">
            <option value="30">30 秒</option>
            <option value="60">60 秒</option>
            <option value="120">2 分钟</option>
            <option value="0">不自动收起</option>
          </select>
        </div>
        <div class="set-item">
          <span>后台 5 分钟静默检测</span>
          <button id="btnToggleTask" style="padding:3px 10px">切换状态</button>
        </div>
      </div>
    </section>

    <section class="toolbar">
      <div class="tabs" id="surfaceTabs" role="tablist">
        <button data-surface="hub" class="active">桌面端 App</button>
        <button data-surface="models">✨ 新模型</button>
        <button data-surface="cli">CLI</button>
        <button data-surface="ide">IDE</button>
        <button data-surface="sdk">SDK</button>
      </div>
      <div class="right-tools">
        <input id="searchInput" class="search" type="search" placeholder="筛选版本或关键词..." />
        <div class="seg" id="catSeg" role="group" aria-label="变更分类">
          <button data-cat="all" class="active">全部</button>
          <button data-cat="imp">仅改进</button>
          <button data-cat="fix">仅修复</button>
        </div>
        <select id="countSelect" class="count-sel" title="显示版本数量">
          <option value="3">最近 3 版</option>
          <option value="5" selected>最近 5 版</option>
          <option value="10">最近 10 版</option>
        </select>
        <div class="seg" id="langSeg" role="group" aria-label="显示语言">
          <button data-mode="zh" class="active">中文</button>
          <button data-mode="bi">双语</button>
          <button data-mode="en">原文</button>
        </div>
      </div>
    </section>

    <div id="banner" class="banner"></div>
    <div id="list" class="list"><div class="empty">正在连接官网并加载中文更新摘要...</div></div>
  </div>

<script>
(function () {
  "use strict";
  const PROTOCOL_VERSION = "2026-01-26";
  let nextId = 1;
  const pending = new Map();
  let currentSurface = "hub";
  let currentCount = 5;
  let currentCat = "all";
  let currentPayload = null;
  let currentSettings = {
    autoPopup: true,
    modelAlerts: true,
    defaultMode: "zh",
    autoCloseSeconds: 60,
    preUpdateNotice: false,
  };
  let currentTask = null;
  let initialLoaded = false;
  let modeUserOverridden = false;

  const $statusRow = document.getElementById("statusRow");
  const $list = document.getElementById("list");
  const $banner = document.getElementById("banner");
  const $search = document.getElementById("searchInput");
  const $count = document.getElementById("countSelect");
  const $catSeg = document.getElementById("catSeg");
  const $btnRefresh = document.getElementById("btnRefresh");
  const $btnToast = document.getElementById("btnToast");
  const $btnProxy = document.getElementById("btnProxy");
  const $btnSettings = document.getElementById("btnSettings");
  const $drawer = document.getElementById("settingsDrawer");
  const $optAutoPopup = document.getElementById("optAutoPopup");
  const $optModelAlerts = document.getElementById("optModelAlerts");
  const $optPreUpdate = document.getElementById("optPreUpdate");
  const $optDefaultMode = document.getElementById("optDefaultMode");
  const $optAutoClose = document.getElementById("optAutoClose");
  const $taskStatusText = document.getElementById("taskStatusText");
  const $btnToggleTask = document.getElementById("btnToggleTask");

  function send(msg) {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(msg, "*");
    }
  }

  function rpc(method, params) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      send({ jsonrpc: "2.0", id, method, params: params || {} });
      setTimeout(() => {
        if (!pending.has(id)) return;
        pending.delete(id);
        reject(new Error("RPC timeout: " + method));
      }, 30000);
    });
  }

  let lastThemeSig = "";
  function applyHostContext(ctx) {
    if (!ctx || typeof ctx !== "object") return;
    if (ctx.theme === "dark" || ctx.theme === "light") {
      document.documentElement.dataset.theme = ctx.theme;
    }
    const vars = ctx.styles && ctx.styles.variables;
    if (vars && typeof vars === "object") {
      for (const [k, v] of Object.entries(vars)) {
        if (typeof k === "string" && k.startsWith("--") && typeof v === "string") {
          document.documentElement.style.setProperty(k, v);
        }
      }
    }
    if (ctx.theme === "dark" || ctx.theme === "light") {
      const picked = {};
      if (vars && typeof vars === "object") {
        for (const k of [
          "--color-background-primary",
          "--color-background-secondary",
          "--color-background-tertiary",
          "--color-border-primary",
          "--color-text-primary",
          "--color-text-secondary",
          "--color-text-tertiary",
        ]) {
          if (typeof vars[k] === "string") picked[k] = vars[k];
        }
      }
      const sig = ctx.theme + JSON.stringify(picked);
      if (sig !== lastThemeSig) {
        lastThemeSig = sig;
        void rpc("tools/call", {
          name: "changelog_panel_action",
          arguments: { action: "save_theme", theme: ctx.theme, variables: picked },
        }).catch(() => {});
      }
    }
  }

  function showBanner(text, autoClearMs = 0) {
    if (!text) {
      $banner.classList.remove("show");
      $banner.textContent = "";
      return;
    }
    $banner.textContent = text;
    $banner.classList.add("show");
    if (autoClearMs > 0) {
      setTimeout(() => {
        if ($banner.textContent === text) showBanner("");
      }, autoClearMs);
    }
  }

  function esc(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmt(s) {
    return esc(s)
      .replace(/\`([^\`]+)\`/g, "<code>$1</code>")
      .replace(/\\*\\*([^*]+)\\*\\*/g, "<strong>$1</strong>");
  }

  function setLangMode(mode) {
    const safe = ["zh", "bi", "en"].includes(mode) ? mode : "zh";
    document.documentElement.dataset.mode = safe;
    document.querySelectorAll("#langSeg button").forEach((b) => {
      b.classList.toggle("active", b.dataset.mode === safe);
    });
  }

  function syncSettingsUi(settings, task) {
    if (settings && typeof settings === "object") {
      currentSettings = { ...currentSettings, ...settings };
      $optAutoPopup.checked = Boolean(currentSettings.autoPopup);
      $optModelAlerts.checked = Boolean(currentSettings.modelAlerts);
      $optPreUpdate.checked = Boolean(currentSettings.preUpdateNotice);
      $optDefaultMode.value = currentSettings.defaultMode || "zh";
      $optAutoClose.value = String(currentSettings.autoCloseSeconds ?? 60);
      if (!modeUserOverridden) {
        setLangMode(currentSettings.defaultMode || "zh");
      }
    }
    if (task && typeof task === "object") {
      currentTask = task;
      if (!task.supported) {
        $taskStatusText.textContent = "非 Windows 环境";
        $btnToggleTask.disabled = true;
      } else if (!task.exists) {
        $taskStatusText.textContent = "后台计划任务未注册";
        $btnToggleTask.textContent = "未注册";
        $btnToggleTask.disabled = true;
      } else if (task.enabled) {
        $taskStatusText.textContent = "计划任务：运行中（每 5 分钟静默检测）";
        $btnToggleTask.textContent = "暂停检测";
        $btnToggleTask.disabled = false;
      } else {
        $taskStatusText.textContent = "计划任务：已暂停";
        $btnToggleTask.textContent = "恢复启用";
        $btnToggleTask.disabled = false;
      }
    }
  }

  async function saveSettingsPatch(patch) {
    try {
      const res = await rpc("tools/call", {
        name: "changelog_panel_action",
        arguments: { action: "save_settings", settings: patch },
      });
      if (res?.structuredContent?.settings) {
        syncSettingsUi(res.structuredContent.settings, currentTask);
        showBanner("偏好设置已保存并立即生效", 2500);
      }
    } catch (e) {
      showBanner("保存设置失败：" + (e?.message || String(e)), 4000);
    }
  }

  async function copyText(text, btn) {
    let copied = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      // fallback below
    }
    if (!copied) {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }
    if (btn) {
      const prev = btn.textContent;
      btn.textContent = copied ? "已复制 ✓" : "复制失败";
      setTimeout(() => {
        btn.textContent = prev;
      }, 1800);
    }
  }

  function buildReleaseMarkdown(r) {
    const lines = [];
    const title = r.zhHeadline || r.headline || "版本更新";
    lines.push("## Antigravity v" + r.version + (r.date ? " (" + r.date + ")" : ""));
    lines.push("**" + title + "**");
    const dg = r.digest;
    if (dg && dg.tldr) {
      lines.push("", dg.tldr);
    } else if (r.zhSummary || r.summary) {
      lines.push("", r.zhSummary || r.summary);
    }
    if (dg && Array.isArray(dg.items) && dg.items.length > 0) {
      lines.push("", "### ⚡ 核心变化摘要");
      dg.items.forEach((it) => {
        const tagStr = "[" + it.tag + (it.platformTag ? "/" + it.platformTag : "") + "] ";
        const text = it.lead
          ? "**" + it.lead + "**" + (it.body ? " — " + it.body : "")
          : it.body;
        lines.push("- " + tagStr + text);
      });
    } else {
      const addSec = (label, enArr, zhArr) => {
        if (!enArr || !enArr.length) return;
        lines.push("", "### " + label + " (" + enArr.length + ")");
        enArr.forEach((en, i) => {
          lines.push("- " + ((zhArr && zhArr[i]) || en));
        });
      };
      addSec("新增与改进", r.improvements, r.zhImprovements);
      addSec("问题修复", r.fixes, r.zhFixes);
      addSec("补丁", r.patches, r.zhPatches);
    }
    if (r.url) lines.push("", "官网原文：" + r.url);
    return lines.join("\\n");
  }

  function buildModelMarkdown(m) {
    const lines = [];
    lines.push("## Antigravity 新模型上线：" + m.name + (m.date ? " (" + m.date + ")" : ""));
    if (m.surfaces && m.surfaces.length) lines.push("支持平台：" + m.surfaces.join(" / "));
    if (m.zhSummary || m.summary) lines.push("", m.zhSummary || m.summary);
    if (m.blogUrl) lines.push("", "官方博客：" + m.blogUrl);
    if (m.url) lines.push("更新日志：" + m.url);
    return lines.join("\\n");
  }

  async function openExternal(url) {
    if (!url || typeof url !== "string" || !url.toLowerCase().startsWith("https://")) return;
    try {
      await rpc("ui/open-link", { url });
    } catch {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  }

  function renderStatus(data) {
    const localVer = data.localVersion ? "v" + data.localVersion : "未检测到";
    const latestVer = data.officialLatest?.version ? "v" + data.officialLatest.version : "未知";
    const latestBadge =
      data.surface === "models" && data.latestModel?.name
        ? '<span class="pill ok">最新模型：' + esc(data.latestModel.name) + "</span>"
        : data.updateAvailable === true
          ? '<span class="pill new">官网有新版 ' + esc(latestVer) + "</span>"
          : data.officialLatest?.version
            ? '<span class="pill ok">已是官网最新 ' + esc(latestVer) + "</span>"
            : "";

    const ph = data.proxyHealth;
    let proxyBadge = "";
    if (ph && ph.supported) {
      if (ph.healthy) {
        proxyBadge = '<span class="pill ok" title="' + esc(ph.summary) + '">代理补丁与端口正常</span>';
        $btnProxy.textContent = "代理体检";
      } else if (ph.status === "proxy_down") {
        proxyBadge = '<span class="pill new" title="' + esc(ph.summary) + '">⚠ 代理端口未监听</span>';
        $btnProxy.textContent = "重新体检";
      } else if (ph.needsRepair) {
        proxyBadge = '<span class="pill new" title="' + esc(ph.summary) + '">⚠ 代理补丁缺失</span>';
        $btnProxy.textContent = "一键修复代理";
      } else {
        proxyBadge = '<span class="pill ver" title="' + esc(ph.summary) + '">未装代理补丁</span>';
        $btnProxy.textContent = "代理体检";
      }
    }

    const cachePill = data.offlineFallback
      ? '<span class="pill new">离线缓存</span>'
      : "";

    $statusRow.innerHTML =
      '<span class="pill ver">本机：' + esc(localVer) + "</span>" +
      latestBadge +
      proxyBadge +
      cachePill +
      (data.fetchedAt ? "<span>同步：" + esc(data.fetchedAt) + "</span>" : "");
  }

  function renderSrcTag(src) {
    if (src === "official") return '<span class="src-tag official" title="直接拉取自 Google 官网简体中文词典">官方中文</span>';
    if (src === "machine") return '<span class="src-tag machine" title="官网尚未发布该条目官方中文，当前为机翻兜底">机翻兜底</span>';
    return "";
  }

  function renderModelsList(kw) {
    const models = Array.isArray(currentPayload.models) ? currentPayload.models : [];
    const filtered = kw
      ? models.filter((m) =>
          [m.id, m.name, m.date, m.summary, m.zhSummary, ...(m.surfaces || [])]
            .join(" ")
            .toLowerCase()
            .includes(kw),
        )
      : models;

    if (filtered.length === 0) {
      $list.innerHTML = '<div class="empty">没有匹配的模型发布记录</div>';
      return;
    }

    const html = filtered
      .map((m, idx) => {
        const surfBadges = (m.surfaces || [])
          .map((s) => '<span class="badge patch">' + esc(s) + "</span>")
          .join("");
        return (
          '<article class="card">' +
          '<div class="card-head">' +
          '<div class="ver-row"><span class="ver-num">' +
          esc(m.name) +
          "</span>" +
          (idx === 0 ? '<span class="pill ok">最新上线</span>' : "") +
          renderSrcTag(m.zhSource) +
          (m.date ? '<span class="date">' + esc(m.date) + "</span>" : "") +
          '</div><div class="badges">' +
          surfBadges +
          "</div></div>" +
          (m.summary
            ? '<p class="summary"><span class="t-zh">' +
              fmt(m.zhSummary || m.summary) +
              '</span><span class="t-en">' +
              fmt(m.summary) +
              "</span></p>"
            : "") +
          '<div class="card-foot">' +
          '<button class="copy-btn" data-copy-model="' + idx + '">复制中文摘要</button>' +
          '<div class="foot-links">' +
          (m.blogUrl
            ? '<button class="link-btn" data-url="' + esc(m.blogUrl) + '">阅读官方博客 ↗</button>'
            : "") +
          '<button class="link-btn" data-url="' + esc(m.url) + '">查看更新日志条目 ↗</button>' +
          "</div></div></article>"
        );
      })
      .join("");

    $list.innerHTML = html;
    $list.querySelectorAll(".link-btn[data-url]").forEach((btn) => {
      btn.addEventListener("click", () => openExternal(btn.dataset.url));
    });
    $list.querySelectorAll("[data-copy-model]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const m = filtered[Number(btn.dataset.copyModel)];
        if (m) void copyText(buildModelMarkdown(m), btn);
      });
    });
  }

  function renderList() {
    if (!currentPayload) return;
    const isModels = currentPayload.surface === "models";
    $catSeg.style.display = isModels ? "none" : "inline-flex";
    const kw = ($search.value || "").trim().toLowerCase();
    if (isModels) {
      renderModelsList(kw);
      return;
    }
    const releases = Array.isArray(currentPayload.releases) ? currentPayload.releases : [];
    const filtered = releases.filter((r) => {
      if (currentCat === "imp" && !(r.improvements && r.improvements.length)) return false;
      if (currentCat === "fix" && !(r.fixes && r.fixes.length)) return false;
      if (!kw) return true;
      const hay = [
        r.version,
        r.date,
        r.headline,
        r.zhHeadline,
        r.summary,
        r.zhSummary,
        ...(r.improvements || []),
        ...(r.zhImprovements || []),
        ...(r.fixes || []),
        ...(r.zhFixes || []),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(kw);
    });

    if (filtered.length === 0) {
      $list.innerHTML = '<div class="empty">没有匹配的更新记录</div>';
      return;
    }

    const html = filtered
      .map((r, idx) => {
        const impCnt = (r.improvements || []).length;
        const fixCnt = (r.fixes || []).length;
        const patCnt = (r.patches || []).length;
        const isCurrent =
          currentPayload.surface === "hub" &&
          currentPayload.localVersion &&
          r.version === currentPayload.localVersion;

        const renderSec = (enArr, zhArr, title, openDefault) => {
          if (!enArr || !enArr.length) return "";
          const lis = enArr
            .map((en, i) => {
              const zh = (zhArr && zhArr[i]) || en;
              return (
                '<li><span class="t-zh">' +
                fmt(zh) +
                '</span><span class="t-en">' +
                fmt(en) +
                "</span></li>"
              );
            })
            .join("");
          return (
            '<details class="sec"' +
            (openDefault ? " open" : "") +
            "><summary>" +
            title +
            " (" +
            enArr.length +
            ")</summary><ul>" +
            lis +
            "</ul></details>"
          );
        };

        const badges = [
          isCurrent ? '<span class="pill ok">本机当前</span>' : "",
          impCnt ? '<span class="badge imp">+' + impCnt + " 改进</span>" : "",
          fixCnt ? '<span class="badge fix">' + fixCnt + " 修复</span>" : "",
          patCnt ? '<span class="badge patch">' + patCnt + " 补丁</span>" : "",
        ]
          .filter(Boolean)
          .join("");

        const showImp = currentCat === "all" || currentCat === "imp";
        const showFix = currentCat === "all" || currentCat === "fix";
        const showPat = currentCat === "all";
        const autoOpenDetails = Boolean(kw) || currentCat !== "all";

        const dg = r.digest;
        const totalAll = impCnt + fixCnt + patCnt;
        let digestHtml = "";
        if (dg && ((dg.items && dg.items.length > 0) || dg.tldr)) {
          const dItemsHtml = (dg.items || [])
            .map((it) => {
              const cls = it.kind === "fix" ? "fix" : it.kind === "change" ? "change" : "feature";
              const zhMain = it.lead
                ? '<span class="dlead">' + fmt(it.lead) + "</span>" + (it.body ? '<span class="dbody"> — ' + fmt(it.body) + "</span>" : "")
                : '<span class="dbody">' + fmt(it.body) + "</span>";
              return (
                '<li class="digest-item">' +
                '<span class="dtags"><span class="dtag ' + cls + '">' + esc(it.tag) + "</span>" +
                (it.platformTag ? '<span class="dtag win">' + esc(it.platformTag) + "</span>" : "") +
                "</span>" +
                '<span class="dtext"><span class="t-zh">' + zhMain + '</span><span class="t-en">' + fmt(it.en || it.body) + "</span></span>" +
                "</li>"
              );
            })
            .join("");
          digestHtml =
            '<div class="digest-box">' +
            '<div class="digest-head">' +
            '<span class="digest-title">⚡ 本版核心变化</span>' +
            (totalAll > 0
              ? '<span class="digest-meta">精选 ' + (dg.items ? dg.items.length : 0) + " 条核心改动 · 共 " + totalAll + " 项完整明细</span>"
              : "") +
            "</div>" +
            (dg.tldr
              ? '<p class="digest-tldr"><span class="t-zh">' + fmt(dg.tldr) + '</span><span class="t-en">' + fmt(dg.tldrEn || r.summary || r.headline || "") + "</span></p>"
              : "") +
            (dItemsHtml ? '<ul class="digest-list">' + dItemsHtml + "</ul>" : "") +
            "</div>";
        }

        return (
          '<article class="card">' +
          '<div class="card-head">' +
          '<div class="ver-row"><span class="ver-num">v' +
          esc(r.version) +
          '</span>' +
          renderSrcTag(r.zhSource) +
          (r.date ? '<span class="date">' + esc(r.date) + "</span>" : "") +
          '</div><div class="badges">' +
          badges +
          "</div></div>" +
          '<div class="headline"><span class="t-zh">' +
          fmt(r.zhHeadline || r.headline || "v" + r.version + " 更新") +
          '</span><span class="t-en">' +
          fmt(r.headline || "") +
          "</span></div>" +
          (digestHtml ||
            (r.summary
              ? '<p class="summary"><span class="t-zh">' +
                fmt(r.zhSummary || r.summary) +
                '</span><span class="t-en">' +
                fmt(r.summary) +
                "</span></p>"
              : "")) +
          (showImp ? renderSec(r.improvements, r.zhImprovements, "查看全部新增与改进 · Improvements", autoOpenDetails) : "") +
          (showFix ? renderSec(r.fixes, r.zhFixes, "查看全部问题修复 · Fixes", autoOpenDetails) : "") +
          (showPat ? renderSec(r.patches, r.zhPatches, "查看全部补丁 · Patches", autoOpenDetails) : "") +
          '<div class="card-foot">' +
          '<button class="copy-btn" data-copy-rel="' + idx + '">复制核心摘要</button>' +
          '<div class="foot-links"><button class="link-btn" data-url="' +
          esc(r.url) +
          '">查看官网 v' +
          esc(r.version) +
          " 原文 ↗</button></div></div>" +
          "</article>"
        );
      })
      .join("");

    $list.innerHTML = html;
    $list.querySelectorAll(".link-btn[data-url]").forEach((btn) => {
      btn.addEventListener("click", () => openExternal(btn.dataset.url));
    });
    $list.querySelectorAll("[data-copy-rel]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const r = filtered[Number(btn.dataset.copyRel)];
        if (r) void copyText(buildReleaseMarkdown(r), btn);
      });
    });
  }

  function applyPayload(payload) {
    if (!payload || typeof payload !== "object") return;
    initialLoaded = true;
    currentPayload = payload;
    if (payload.surface) {
      currentSurface = payload.surface;
      document.querySelectorAll("#surfaceTabs button").forEach((b) => {
        b.classList.toggle("active", b.dataset.surface === currentSurface);
      });
    }
    syncSettingsUi(payload.settings, payload.scheduledTask);
    if (payload.offlineFallback) {
      showBanner("当前无法连接官网（" + (payload.error || "网络异常") + "），已自动展示本地缓存数据。");
    } else if (payload.error) {
      showBanner("拉取官网失败：" + payload.error);
    } else {
      showBanner("");
    }
    renderStatus(payload);
    renderList();
  }

  async function loadSurface(surface, count, refresh) {
    $btnRefresh.disabled = true;
    $list.innerHTML = '<div class="empty">正在拉取官网官方中文更新日志...</div>';
    try {
      const res = await rpc("tools/call", {
        name: "changelog_panel_action",
        arguments: { action: "load", surface, count, refresh: Boolean(refresh) },
      });
      if (res && res.structuredContent) {
        applyPayload(res.structuredContent);
      }
    } catch (e) {
      showBanner("加载失败：" + (e && e.message ? e.message : String(e)));
    } finally {
      $btnRefresh.disabled = false;
    }
  }

  document.querySelectorAll("#surfaceTabs button").forEach((btn) => {
    btn.addEventListener("click", () => {
      currentSurface = btn.dataset.surface;
      document.querySelectorAll("#surfaceTabs button").forEach((b) => b.classList.toggle("active", b === btn));
      void loadSurface(currentSurface, currentCount, false);
    });
  });

  document.querySelectorAll("#langSeg button").forEach((btn) => {
    btn.addEventListener("click", () => {
      modeUserOverridden = true;
      setLangMode(btn.dataset.mode);
    });
  });

  document.querySelectorAll("#catSeg button").forEach((btn) => {
    btn.addEventListener("click", () => {
      currentCat = btn.dataset.cat;
      document.querySelectorAll("#catSeg button").forEach((b) => b.classList.toggle("active", b === btn));
      renderList();
    });
  });

  $btnSettings.addEventListener("click", () => {
    const open = $drawer.classList.toggle("open");
    $btnSettings.classList.toggle("active", open);
  });

  $optAutoPopup.addEventListener("change", () => void saveSettingsPatch({ autoPopup: $optAutoPopup.checked }));
  $optModelAlerts.addEventListener("change", () => void saveSettingsPatch({ modelAlerts: $optModelAlerts.checked }));
  $optPreUpdate.addEventListener("change", () => void saveSettingsPatch({ preUpdateNotice: $optPreUpdate.checked }));
  $optDefaultMode.addEventListener("change", () => {
    modeUserOverridden = false;
    void saveSettingsPatch({ defaultMode: $optDefaultMode.value });
  });
  $optAutoClose.addEventListener("change", () => {
    void saveSettingsPatch({ autoCloseSeconds: Number.parseInt($optAutoClose.value, 10) || 0 });
  });

  $btnToggleTask.addEventListener("click", async () => {
    if (!currentTask || !currentTask.exists) return;
    $btnToggleTask.disabled = true;
    const nextEnabled = !currentTask.enabled;
    try {
      const res = await rpc("tools/call", {
        name: "changelog_panel_action",
        arguments: { action: "toggle_task", enabled: nextEnabled },
      });
      const sc = res?.structuredContent;
      if (sc?.task) syncSettingsUi(null, sc.task);
      showBanner(sc?.ok ? (nextEnabled ? "已恢复后台 5 分钟静默检测" : "已暂停后台 5 分钟静默检测") : "切换失败：" + (sc?.error || ""), 3500);
    } catch (e) {
      showBanner("切换计划任务失败：" + (e?.message || String(e)), 4000);
    } finally {
      $btnToggleTask.disabled = false;
    }
  });

  $count.addEventListener("change", () => {
    currentCount = Number.parseInt($count.value, 10) || 5;
    void loadSurface(currentSurface, currentCount, false);
  });

  $search.addEventListener("input", () => renderList());
  $btnRefresh.addEventListener("click", () => void loadSurface(currentSurface, currentCount, true));
  $btnProxy.addEventListener("click", async () => {
    const ph = currentPayload && currentPayload.proxyHealth;
    const shouldRepair = Boolean(ph && ph.needsRepair);
    $btnProxy.disabled = true;
    showBanner(shouldRepair ? "正在调用 doctor.ps1 修复代理补丁..." : "正在检查代理补丁与本地端口连通性...");
    try {
      const res = await rpc("tools/call", {
        name: "changelog_panel_action",
        arguments: { action: shouldRepair ? "proxy_repair" : "proxy_check" },
      });
      const sc = res && res.structuredContent;
      if (sc && sc.health && currentPayload) {
        currentPayload.proxyHealth = sc.health;
        renderStatus(currentPayload);
      }
      showBanner((sc && (sc.summary || (sc.health && sc.health.summary) || sc.error)) || "检测完成", 5000);
    } catch (e) {
      showBanner("代理体检失败：" + (e && e.message ? e.message : String(e)), 5000);
    } finally {
      $btnProxy.disabled = false;
    }
  });

  $btnToast.addEventListener("click", async () => {
    $btnToast.disabled = true;
    try {
      const res = await rpc("tools/call", {
        name: "changelog_panel_action",
        arguments: { action: "trigger_toast" },
      });
      if (res?.structuredContent?.ok) {
        showBanner("已在窗口右下角弹出最新更新轻提示！", 3500);
      } else {
        showBanner("触发轻提示失败：" + (res?.structuredContent?.error || "未知错误"), 4000);
      }
    } catch (e) {
      showBanner("触发轻提示失败：" + (e && e.message ? e.message : String(e)), 4000);
    } finally {
      $btnToast.disabled = false;
    }
  });

  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (event.source !== window.parent || !msg || typeof msg !== "object" || msg.jsonrpc !== "2.0") {
      return;
    }
    if (msg.id !== undefined && pending.has(msg.id)) {
      const w = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) w.reject(new Error(msg.error.message || "RPC error"));
      else w.resolve(msg.result);
      return;
    }
    if (msg.method === "ui/notifications/host-context-changed") {
      applyHostContext(msg.params);
    } else if (msg.method === "ui/notifications/tool-result") {
      const sc = msg.params && msg.params.structuredContent;
      if (sc) applyPayload(sc);
    } else if (msg.method === "ping" && msg.id !== undefined) {
      send({ jsonrpc: "2.0", id: msg.id, result: {} });
    }
  });

  async function init() {
    try {
      const res = await rpc("ui/initialize", {
        protocolVersion: PROTOCOL_VERSION,
        appInfo: { name: "antigravity-changelog-cn", version: "1.5.0" },
        appCapabilities: {},
      });
      if (res && res.hostContext) applyHostContext(res.hostContext);
      send({ jsonrpc: "2.0", method: "ui/notifications/initialized", params: {} });
    } catch {
      // Ignore if opened standalone
    }
    setTimeout(() => {
      if (!initialLoaded) {
        void loadSurface(currentSurface, currentCount, false);
      }
    }, 180);
  }

  void init();
})();
</script>
</body>
</html>
`;
}
