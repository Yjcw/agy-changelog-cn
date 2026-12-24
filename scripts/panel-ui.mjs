/**
 * Escape HTML special characters (& < > " ') for safe DOM injection.
 * @param {unknown} value
 * @returns {string}
 */
export function escHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Strictly validate external HTTPS URLs before rendering or opening links.
 * @param {unknown} url
 * @returns {boolean}
 */
export function isSafeHttpsUrl(url) {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!/^https:\/\/[^\s"'<>]+$/i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

/**
 * Tokenize a query string into deduplicated, longest-first search terms.
 * @param {string | string[]} queryOrTokens
 * @returns {string[]}
 */
export function normalizeHighlightTokens(queryOrTokens) {
  const rawList = Array.isArray(queryOrTokens)
    ? queryOrTokens
    : String(queryOrTokens || '').split(/\s+/);
  const seen = new Set();
  const out = [];
  for (const item of rawList) {
    const t = String(item || '').trim();
    if (!t) continue;
    const lower = t.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    out.push(t);
  }
  out.sort((a, b) => b.length - a.length);
  return out.slice(0, 12);
}

/**
 * Highlight plain text safely: splits raw plain text by tokens, escapes every
 * segment with escHtml(), and wraps matched segments in <mark>. Never runs
 * regex replacements on already-constructed HTML strings.
 * @param {unknown} rawText
 * @param {string | string[]} tokens
 * @returns {string}
 */
export function highlightTokens(rawText, tokens = []) {
  const text = String(rawText ?? '');
  if (!text) return '';
  const list = normalizeHighlightTokens(tokens);
  if (list.length === 0) return escHtml(text);

  const escapedRe = list.map((t) =>
    t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
  );
  const re = new RegExp(`(${escapedRe.join('|')})`, 'gi');
  const parts = text.split(re);
  let out = '';
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    if (i % 2 === 1) {
      out += '<mark>' + escHtml(part) + '</mark>';
    } else {
      out += escHtml(part);
    }
  }
  return out;
}

/**
 * Safely format inline Markdown (`code`, **bold**, and HTTPS [label](url)) with
 * optional search-token <mark> highlighting. Protects `code` spans BEFORE
 * handling **bold** so `a **b** c` never breaks, and escapes every plain text
 * segment before wrapping tags.
 * @param {unknown} rawText
 * @param {string | string[]} tokens
 * @returns {string}
 */
export function formatRichText(rawText, tokens = []) {
  const text = String(rawText ?? '');
  if (!text) return '';
  const normTokens = normalizeHighlightTokens(tokens);

  const renderBoldAndLinks = (plain) => {
    // Handle inline [label](https://...) safely first on plain text
    const linkRe = /\[([^\]\n]+)\]\((https:\/\/[^\s)]+)\)/g;
    let out = '';
    let lastIdx = 0;
    let match;
    while ((match = linkRe.exec(plain)) !== null) {
      if (match.index > lastIdx) {
        out += renderBoldOnly(plain.slice(lastIdx, match.index));
      }
      const label = match[1];
      const href = match[2];
      if (isSafeHttpsUrl(href)) {
        out +=
          '<button type="button" class="inline-link" data-url="' +
          escHtml(href) +
          '">' +
          highlightTokens(label, normTokens) +
          '</button>';
      } else {
        out += renderBoldOnly(match[0]);
      }
      lastIdx = match.index + match[0].length;
    }
    if (lastIdx < plain.length) {
      out += renderBoldOnly(plain.slice(lastIdx));
    }
    return out;
  };

  const renderBoldOnly = (segment) => {
    const parts = segment.split(/\*\*([^*\n]+)\*\*/g);
    let out = '';
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (!part) continue;
      if (i % 2 === 1) {
        out += '<strong>' + highlightTokens(part, normTokens) + '</strong>';
      } else {
        out += highlightTokens(part, normTokens);
      }
    }
    return out;
  };

  // Protect `code` spans before processing **bold** or links
  const codeParts = text.split(/`([^`\n]+)`/g);
  let html = '';
  for (let i = 0; i < codeParts.length; i++) {
    const part = codeParts[i];
    if (!part) continue;
    if (i % 2 === 1) {
      html += '<code>' + highlightTokens(part, normTokens) + '</code>';
    } else {
      html += renderBoldAndLinks(part);
    }
  }
  return html;
}

export function buildPanelHtml({ version = '2.0.0' } = {}) {
  const safeVersion = String(version || '2.0.0').replace(/[^0-9A-Za-z._-]/g, '') || '2.0.0';
  const safeVersionJson = JSON.stringify(safeVersion);

  return `<!doctype html>
<html lang="zh-CN" data-mode="zh" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Antigravity 中文更新日志</title>
<style>
  :root {
    color-scheme: dark;
    --bg-1: var(--color-background-primary, #0f172a);
    --bg-2: var(--color-background-secondary, #162032);
    --bg-3: var(--color-background-tertiary, #1e293b);
    --fg-1: var(--color-text-primary, #f1f5f9);
    --fg-2: var(--color-text-secondary, #cbd5e1);
    --fg-3: var(--color-text-tertiary, #94a3b8);
    --bd-1: var(--color-border-primary, #293548);
    --accent: var(--color-text-info, #38bdf8);
    --accent-bg: var(--color-background-info, rgba(56, 189, 248, 0.14));
    /* WCAG >= 6.7:1 solid primary button/tab pairing in dark theme */
    --btn-primary-bg: #1d4ed8;
    --btn-primary-hover: #1e40af;
    --btn-primary-fg: #ffffff;
    --ring: var(--color-ring-primary, #38bdf8);
    --ok-fg: var(--color-text-success, #34d399);
    --ok-bg: var(--color-background-success, rgba(16, 185, 129, 0.16));
    --warn-fg: var(--color-text-warning, #fbbf24);
    --warn-bg: var(--color-background-warning, rgba(245, 158, 11, 0.16));
    --err-fg: var(--color-text-danger, #f87171);
    --err-bg: var(--color-background-danger, rgba(239, 68, 68, 0.16));
    --mark-bg: rgba(250, 204, 21, 0.28);
    --mark-fg: #fef08a;
    --font: var(--font-sans, "Segoe UI", "Microsoft YaHei UI", system-ui, -apple-system, sans-serif);
  }
  html[data-theme="light"] {
    color-scheme: light;
    --bg-1: var(--color-background-primary, #ffffff);
    --bg-2: var(--color-background-secondary, #f8fafc);
    --bg-3: var(--color-background-tertiary, #f1f5f9);
    --fg-1: var(--color-text-primary, #0f172a);
    --fg-2: var(--color-text-secondary, #334155);
    --fg-3: var(--color-text-tertiary, #64748b);
    --bd-1: var(--color-border-primary, #e2e8f0);
    --accent: var(--color-text-info, #1d4ed8);
    --accent-bg: var(--color-background-info, rgba(29, 78, 216, 0.10));
    /* WCAG >= 6.7:1 solid primary button/tab pairing in light theme */
    --btn-primary-bg: #1d4ed8;
    --btn-primary-hover: #1e40af;
    --btn-primary-fg: #ffffff;
    --ring: var(--color-ring-primary, #2563eb);
    --ok-fg: var(--color-text-success, #047857);
    --ok-bg: var(--color-background-success, #ecfdf5);
    --warn-fg: var(--color-text-warning, #b45309);
    --warn-bg: var(--color-background-warning, #fffbeb);
    --err-fg: var(--color-text-danger, #b91c1c);
    --err-bg: var(--color-background-danger, #fef2f2);
    --mark-bg: #fef08a;
    --mark-fg: #713f12;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: var(--bg-1);
    color: var(--fg-1);
    font: 13.5px/1.58 var(--font);
    min-height: 100%;
    overflow-x: hidden;
  }
  :focus-visible {
    outline: 2px solid var(--ring);
    outline-offset: 2px;
  }
  .shell {
    max-width: 920px;
    margin: 0 auto;
    padding: 12px 14px 32px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .hero {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding: 11px 14px;
    border-radius: 12px;
    background: var(--bg-2);
    border: 1px solid var(--bd-1);
  }
  .hero-left { display: flex; flex-direction: column; gap: 5px; min-width: 0; flex: 1; }
  .hero-title {
    font-size: 15px;
    font-weight: 700;
    display: flex;
    align-items: center;
    gap: 7px;
    flex-wrap: wrap;
  }
  .ver-chip {
    font-size: 10.5px;
    font-weight: 600;
    color: var(--fg-3);
    background: var(--bg-3);
    padding: 1px 6px;
    border-radius: 5px;
  }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--accent); display: inline-block; flex-shrink: 0; }
  .status-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 11.5px; color: var(--fg-3); }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 7px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
  }
  .pill.ver { background: var(--bg-3); color: var(--fg-1); }
  .pill.ok { background: var(--ok-bg); color: var(--ok-fg); }
  .pill.new { background: var(--warn-bg); color: var(--warn-fg); }
  .pill.err { background: var(--err-bg); color: var(--err-fg); }
  .hero-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }

  button {
    font: inherit;
    cursor: pointer;
    border: 1px solid var(--bd-1);
    background: var(--bg-3);
    color: var(--fg-1);
    border-radius: 8px;
    padding: 5px 10px;
    font-size: 12px;
    line-height: 1.35;
    transition: opacity 0.12s ease, border-color 0.12s ease, background 0.12s ease;
  }
  button:hover:not(:disabled) { border-color: var(--accent); }
  button:disabled { opacity: 0.55; cursor: not-allowed; }
  button.primary {
    background: var(--btn-primary-bg);
    border-color: var(--btn-primary-bg);
    color: var(--btn-primary-fg);
    font-weight: 600;
  }
  button.primary:hover:not(:disabled) {
    background: var(--btn-primary-hover);
    border-color: var(--btn-primary-hover);
  }
  button.icon-toggle { padding: 5px 9px; font-size: 12px; }
  button.icon-toggle.active {
    border-color: var(--btn-primary-bg);
    background: var(--btn-primary-bg);
    color: var(--btn-primary-fg);
    font-weight: 600;
  }
  button.danger-btn {
    border-color: var(--err-fg);
    color: var(--err-fg);
    background: var(--err-bg);
    font-weight: 600;
  }

  .settings-drawer {
    display: none;
    padding: 12px 14px;
    border-radius: 12px;
    background: var(--bg-2);
    border: 1px solid var(--bd-1);
    flex-direction: column;
    gap: 11px;
  }
  .settings-drawer.open { display: flex; }
  .settings-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    font-size: 13px;
    font-weight: 700;
    color: var(--fg-1);
  }
  .settings-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 8px 12px;
  }
  .set-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 12px;
    color: var(--fg-2);
    padding: 6px 9px;
    border-radius: 8px;
    background: var(--bg-1);
    border: 1px solid var(--bd-1);
  }
  .set-item label { cursor: pointer; display: flex; align-items: center; gap: 7px; flex: 1; }
  .set-item input[type="checkbox"] { accent-color: var(--btn-primary-bg); width: 15px; height: 15px; cursor: pointer; }
  .set-select {
    padding: 3px 7px;
    border-radius: 6px;
    border: 1px solid var(--bd-1);
    background: var(--bg-2);
    color: var(--fg-1);
    font: inherit;
    font-size: 12px;
  }
  .diag-panel {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 11px;
    border-radius: 9px;
    background: var(--bg-1);
    border: 1px solid var(--bd-1);
  }
  .diag-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    font-size: 12px;
    font-weight: 700;
    color: var(--fg-1);
  }
  .diag-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .diag-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
    gap: 6px 12px;
    font-size: 11.5px;
    color: var(--fg-2);
  }
  .diag-kv { display: flex; gap: 5px; align-items: baseline; min-width: 0; }
  .diag-k { color: var(--fg-3); flex-shrink: 0; }
  .diag-v { color: var(--fg-1); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .events-list {
    list-style: none;
    margin: 4px 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .event-row {
    display: flex;
    align-items: baseline;
    gap: 6px;
    font-size: 11.5px;
    color: var(--fg-2);
    line-height: 1.45;
  }
  .event-time { color: var(--fg-3); font-family: Consolas, monospace; font-size: 10.5px; flex-shrink: 0; }
  .event-type {
    font-size: 10px;
    font-weight: 700;
    padding: 0 5px;
    border-radius: 4px;
    background: var(--bg-3);
    color: var(--fg-2);
    flex-shrink: 0;
  }
  .event-type.ok { background: var(--ok-bg); color: var(--ok-fg); }
  .event-type.warn { background: var(--warn-bg); color: var(--warn-fg); }

  .toolbar {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .toolbar-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 7px;
    flex-wrap: wrap;
  }
  .tabs, .seg {
    display: inline-flex;
    gap: 2px;
    padding: 3px;
    border-radius: 9px;
    background: var(--bg-2);
    border: 1px solid var(--bd-1);
    max-width: 100%;
    flex-wrap: wrap;
  }
  .tabs button, .seg button {
    border: 0;
    background: transparent;
    color: var(--fg-2);
    padding: 4px 9px;
    border-radius: 6px;
    font-size: 12px;
  }
  .tabs button:hover:not(.active), .seg button:hover:not(.active) {
    color: var(--fg-1);
    background: var(--bg-3);
  }
  .tabs button.active, .seg button.active {
    background: var(--btn-primary-bg);
    color: var(--btn-primary-fg);
    font-weight: 600;
  }
  .search-row {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .search-wrap {
    position: relative;
    flex: 1;
    min-width: 165px;
    display: flex;
    align-items: center;
  }
  .search {
    width: 100%;
    padding: 6px 28px 6px 10px;
    border-radius: 8px;
    border: 1px solid var(--bd-1);
    background: var(--bg-2);
    color: var(--fg-1);
    font: inherit;
    font-size: 12.5px;
  }
  .search:focus { border-color: var(--ring); }
  .kbd-hint {
    position: absolute;
    right: 8px;
    font-size: 10px;
    color: var(--fg-3);
    border: 1px solid var(--bd-1);
    border-radius: 4px;
    padding: 0 4px;
    pointer-events: none;
    line-height: 1.4;
  }
  .quick-tags {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-wrap: wrap;
  }
  .chip {
    padding: 3px 8px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    background: var(--bg-2);
    color: var(--fg-2);
    border: 1px solid var(--bd-1);
  }
  .chip.active {
    background: var(--btn-primary-bg);
    border-color: var(--btn-primary-bg);
    color: var(--btn-primary-fg);
  }
  .count-sel {
    padding: 5px 7px;
    border-radius: 8px;
    border: 1px solid var(--bd-1);
    background: var(--bg-2);
    color: var(--fg-1);
    font: inherit;
    font-size: 12px;
  }

  .banner {
    padding: 8px 12px;
    border-radius: 10px;
    background: var(--accent-bg);
    border: 1px solid var(--bd-1);
    font-size: 12px;
    color: var(--fg-1);
    display: none;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }
  .banner.show { display: flex; }
  .banner.tone-success { background: var(--ok-bg); color: var(--ok-fg); border-color: var(--ok-fg); }
  .banner.tone-warning { background: var(--warn-bg); color: var(--warn-fg); border-color: var(--warn-fg); }
  .banner.tone-danger  { background: var(--err-bg); color: var(--err-fg); border-color: var(--err-fg); }

  /* Upgrade Brief / Range Diff Collapsible Bar */
  .diff-bar {
    border-radius: 11px;
    background: var(--bg-2);
    border: 1px solid var(--bd-1);
    overflow: hidden;
  }
  .diff-bar.hidden { display: none; }
  .diff-bar-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
    flex-wrap: wrap;
  }
  .diff-bar-title {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 12.5px;
    font-weight: 700;
    color: var(--fg-1);
  }
  .diff-bar-sub { font-size: 11.5px; font-weight: 500; color: var(--fg-3); }
  .diff-bar-body {
    display: none;
    padding: 10px 12px 12px;
    border-top: 1px solid var(--bd-1);
    background: var(--bg-1);
    flex-direction: column;
    gap: 10px;
  }
  .diff-bar-body.open { display: flex; }
  .diff-controls {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    font-size: 12px;
    color: var(--fg-2);
  }
  .diff-group {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .diff-group-title {
    font-size: 12px;
    font-weight: 700;
    color: var(--accent);
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .diff-items {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .diff-item {
    display: flex;
    align-items: baseline;
    gap: 6px;
    font-size: 12.5px;
    color: var(--fg-1);
    line-height: 1.48;
  }
  .diff-ver-tag {
    font-size: 10px;
    font-weight: 700;
    padding: 1px 5px;
    border-radius: 4px;
    background: var(--bg-3);
    color: var(--fg-2);
    flex-shrink: 0;
  }
  .diff-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    padding-top: 8px;
    border-top: 1px solid var(--bd-1);
  }

  .list { display: flex; flex-direction: column; gap: 11px; }
  .card {
    background: var(--bg-2);
    border: 1px solid var(--bd-1);
    border-radius: 12px;
    padding: 13px 15px;
  }
  .card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 5px;
  }
  .ver-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .ver-num { font-size: 15.5px; font-weight: 700; color: var(--accent); }
  .date { font-size: 11.5px; color: var(--fg-3); }
  .src-tag {
    font-size: 10px;
    font-weight: 600;
    padding: 1px 6px;
    border-radius: 5px;
  }
  .src-tag.official { background: var(--ok-bg); color: var(--ok-fg); }
  .src-tag.machine { background: var(--bg-3); color: var(--fg-3); }
  .badges { display: flex; gap: 5px; flex-wrap: wrap; align-items: center; }
  .badge { font-size: 11px; font-weight: 600; padding: 2px 7px; border-radius: 999px; }
  .badge.imp { background: var(--ok-bg); color: var(--ok-fg); }
  .badge.fix { background: var(--warn-bg); color: var(--warn-fg); }
  .badge.patch { background: var(--bg-3); color: var(--fg-2); }
  .badge.surf { background: var(--accent-bg); color: var(--accent); }
  .headline { margin: 4px 0 7px; font-size: 14px; font-weight: 700; line-height: 1.45; }
  .summary { margin: 0 0 9px; color: var(--fg-2); font-size: 12.8px; }
  .digest-box {
    margin: 7px 0 9px;
    padding: 10px 12px;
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
    margin-bottom: 5px;
  }
  .digest-title { font-size: 12px; font-weight: 700; color: var(--accent); }
  .digest-meta { font-size: 11px; color: var(--fg-3); }
  .digest-tldr { margin: 0 0 8px; font-size: 12.5px; color: var(--fg-2); line-height: 1.5; }
  .digest-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .digest-item {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    font-size: 12.5px;
    line-height: 1.48;
    color: var(--fg-1);
  }
  .dtags { display: inline-flex; gap: 4px; flex-shrink: 0; margin-top: 2px; }
  .dtag { font-size: 10px; font-weight: 700; padding: 1px 5px; border-radius: 5px; white-space: nowrap; }
  .dtag.feature { background: var(--ok-bg); color: var(--ok-fg); }
  .dtag.change { background: var(--accent-bg); color: var(--accent); }
  .dtag.fix { background: var(--warn-bg); color: var(--warn-fg); }
  .dtag.win { background: var(--bg-3); color: var(--fg-2); border: 1px solid var(--bd-1); }
  .dtext { flex: 1; min-width: 0; word-break: break-word; }
  .dlead { font-weight: 700; color: var(--fg-1); }
  .dbody { color: var(--fg-2); }
  details.sec {
    margin-top: 7px;
    padding: 6px 10px;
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
  details.sec ul { margin: 7px 0 0; padding-left: 17px; display: flex; flex-direction: column; gap: 5px; }
  details.sec li { font-size: 12.5px; color: var(--fg-1); word-break: break-word; }
  code {
    font-family: Consolas, "Cascadia Code", monospace;
    font-size: 11.8px;
    background: var(--bg-3);
    padding: 1px 4px;
    border-radius: 4px;
  }
  mark {
    background: var(--mark-bg);
    color: var(--mark-fg);
    padding: 0 2px;
    border-radius: 3px;
    font-weight: 600;
  }
  .inline-link {
    border: 0;
    background: transparent;
    color: var(--accent);
    padding: 0;
    font-size: inherit;
    font-weight: 600;
    text-decoration: underline;
    border-radius: 3px;
  }
  .card-foot {
    margin-top: 10px;
    padding-top: 9px;
    border-top: 1px solid var(--bd-1);
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .foot-actions, .foot-links { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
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
  .copy-btn:hover:not(:disabled) { border-color: var(--accent); color: var(--fg-1); }
  .match-list {
    list-style: none;
    margin: 7px 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .match-item {
    padding: 7px 9px;
    border-radius: 8px;
    background: var(--bg-1);
    border: 1px solid var(--bd-1);
    font-size: 12.5px;
    line-height: 1.5;
  }
  .match-field {
    font-size: 10.5px;
    font-weight: 700;
    color: var(--fg-3);
    margin-right: 6px;
  }
  .empty {
    text-align: center;
    padding: 28px 14px;
    color: var(--fg-3);
    background: var(--bg-2);
    border: 1px solid var(--bd-1);
    border-radius: 12px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
  }
  .empty.error-box {
    border-color: var(--err-fg);
    background: var(--err-bg);
    color: var(--err-fg);
  }
  html[data-mode="zh"] .t-en { display: none; }
  html[data-mode="en"] .t-zh { display: none; }
  html[data-mode="bi"] .t-zh { display: block; }
  html[data-mode="bi"] .t-en { display: block; margin-top: 2px; font-size: 11.8px; color: var(--fg-3); }
  html[data-mode="bi"] .t-en.same-as-zh { display: none; }

  /* 360px narrow aux_pane optimization: first screen shows first card digest cleanly */
  @media (max-width: 480px) {
    .shell { padding: 6px 8px 20px; gap: 6px; }
    .hero { padding: 7px 9px; gap: 5px; }
    .hero-title { font-size: 13.5px; }
    .status-row { gap: 4px; font-size: 11px; }
    .hero-actions { width: 100%; justify-content: flex-start; gap: 5px; }
    .hero-actions button { padding: 3px 8px; font-size: 11.5px; }
    .toolbar { gap: 5px; }
    .toolbar-row { gap: 5px; }
    .tabs { width: 100%; padding: 2px; }
    .tabs button { flex: 1 1 auto; text-align: center; padding: 3px 5px; font-size: 11.5px; }
    .search-row { gap: 5px; }
    .search { padding: 4px 8px; font-size: 12px; }
    .count-sel { padding: 4px 6px; font-size: 11.5px; }
    .quick-tags { gap: 4px; }
    .chip { padding: 2px 7px; font-size: 10.5px; }
    .diff-bar-head { padding: 6px 9px; }
    .card { padding: 10px 11px; }
    .digest-box { padding: 8px 10px; }
    .kbd-hint { display: none; }
  }
</style>
</head>
<body>
  <div class="shell" id="appShell">
    <section class="hero" aria-label="状态与快捷操作">
      <div class="hero-left">
        <div class="hero-title">
          <span class="dot" aria-hidden="true"></span>
          <span>Antigravity 中文更新日志</span>
          <span class="ver-chip" id="pluginVerChip">v${escHtml(safeVersion)}</span>
        </div>
        <div class="status-row" id="statusRow">
          <span>正在加载官网更新日志...</span>
        </div>
      </div>
      <div class="hero-actions">
        <button type="button" id="btnProxy" title="检查代理补丁与本地代理端口状态，补丁缺失时一键修复">代理体检</button>
        <button type="button" id="btnRefresh" class="primary">刷新</button>
        <button type="button" id="btnSettings" class="icon-toggle" aria-expanded="false" aria-controls="settingsDrawer" title="插件偏好、预览浮窗与诊断信息">⚙ 设置</button>
      </div>
    </section>

    <section id="settingsDrawer" class="settings-drawer" aria-label="插件设置与诊断">
      <div class="settings-head">
        <span>插件偏好与后台检测</span>
        <span id="taskStatusText" style="font-size:11.5px;font-weight:500;color:var(--fg-3)">检测计划任务中...</span>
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
          <label for="optDefaultMode">默认显示语言</label>
          <select id="optDefaultMode" class="set-select" aria-label="默认显示语言">
            <option value="zh">中文（官方词典优先）</option>
            <option value="bi">中英双语</option>
            <option value="en">英文原文</option>
          </select>
        </div>
        <div class="set-item">
          <label for="optAutoClose">轻提示自动收起</label>
          <select id="optAutoClose" class="set-select" aria-label="轻提示自动收起">
            <option value="30">30 秒</option>
            <option value="60">60 秒</option>
            <option value="120">2 分钟</option>
            <option value="0">不自动收起</option>
          </select>
        </div>
        <div class="set-item">
          <span>后台 5 分钟静默检测</span>
          <button type="button" id="btnToggleTask" style="padding:3px 10px">切换状态</button>
        </div>
      </div>

      <div class="diag-panel" aria-label="运行诊断与事件记录">
        <div class="diag-head">
          <span>运行诊断与缓存管理</span>
          <div class="diag-actions">
            <button type="button" id="btnToast" title="用最新更新日志预览右下角 Windows 无边框轻提示">预览轻提示</button>
            <button type="button" id="btnClearCache" class="danger-btn" title="清空本地文档与词典缓存并重新拉取官网">清空重建缓存</button>
          </div>
        </div>
        <div class="diag-grid" id="diagGrid">
          <div class="diag-kv"><span class="diag-k">缓存年龄：</span><span class="diag-v" id="diagCacheAge">-</span></div>
          <div class="diag-kv"><span class="diag-k">当前代理：</span><span class="diag-v" id="diagProxy">-</span></div>
          <div class="diag-kv"><span class="diag-k">中文词典：</span><span class="diag-v" id="diagZhDict">-</span></div>
          <div class="diag-kv"><span class="diag-k">缓存版本：</span><span class="diag-v" id="diagCounts">-</span></div>
        </div>
        <details class="sec" id="eventsDetails">
          <summary>最近更新与代理事件 (<span id="eventsCount">0</span>)</summary>
          <ul class="events-list" id="eventsList"><li class="event-row">暂无记录</li></ul>
        </details>
      </div>
    </section>

    <section class="toolbar" aria-label="表面切换与筛选">
      <div class="toolbar-row">
        <div class="tabs" id="surfaceTabs" role="tablist" aria-label="产品表面">
          <button type="button" role="tab" aria-selected="true" tabindex="0" data-surface="hub" class="active">桌面端 App</button>
          <button type="button" role="tab" aria-selected="false" tabindex="-1" data-surface="models">✨ 新模型</button>
          <button type="button" role="tab" aria-selected="false" tabindex="-1" data-surface="cli">CLI</button>
          <button type="button" role="tab" aria-selected="false" tabindex="-1" data-surface="ide">IDE</button>
          <button type="button" role="tab" aria-selected="false" tabindex="-1" data-surface="sdk">SDK</button>
        </div>
        <div class="seg" id="langSeg" role="group" aria-label="显示语言">
          <button type="button" data-mode="zh" aria-pressed="true" class="active">中文</button>
          <button type="button" data-mode="bi" aria-pressed="false">双语</button>
          <button type="button" data-mode="en" aria-pressed="false">原文</button>
        </div>
      </div>

      <div class="search-row">
        <div class="search-wrap">
          <input id="searchInput" class="search" type="search" placeholder="筛选版本或关键词..." aria-label="筛选版本或关键词" />
          <span class="kbd-hint" aria-hidden="true">/</span>
        </div>
        <button type="button" id="btnGlobalSearch" class="icon-toggle" aria-pressed="false" title="在所有表面（App/CLI/IDE/SDK/新模型）中全局检索">跨表面检索</button>
        <div class="seg" id="catSeg" role="group" aria-label="变更分类">
          <button type="button" data-cat="all" aria-pressed="true" class="active">全部</button>
          <button type="button" data-cat="imp" aria-pressed="false">改进</button>
          <button type="button" data-cat="fix" aria-pressed="false">修复</button>
        </div>
        <select id="countSelect" class="count-sel" title="显示版本数量" aria-label="显示版本数量">
          <option value="3">最近 3 版</option>
          <option value="5" selected>最近 5 版</option>
          <option value="10">最近 10 版</option>
          <option value="15">最近 15 版</option>
        </select>
      </div>

      <div class="quick-tags" id="quickTags" role="group" aria-label="快捷标签筛选">
        <button type="button" class="chip" data-tag="windows" aria-pressed="false">Windows</button>
        <button type="button" class="chip" data-tag="change" aria-pressed="false">行为变更</button>
        <button type="button" class="chip" data-tag="mcp" aria-pressed="false">MCP</button>
        <button type="button" class="chip" id="btnClearFilters" style="display:none">✕ 清空筛选</button>
      </div>
    </section>

    <div id="banner" class="banner" role="status" aria-live="polite"></div>

    <section id="rangeDiffBar" class="diff-bar hidden" aria-label="版本跨度升级简报">
      <div class="diff-bar-head">
        <div class="diff-bar-title">
          <span>🔀 升级简报</span>
          <span class="diff-bar-sub" id="diffSummaryHint">对比任意两版核心变化</span>
        </div>
        <button type="button" id="btnDiffToggle" aria-expanded="false" aria-controls="rangeDiffBody">展开对比</button>
      </div>
      <div id="rangeDiffBody" class="diff-bar-body">
        <div class="diff-controls">
          <span>从</span>
          <select id="diffFromSel" class="set-select" aria-label="起始版本"></select>
          <span>→</span>
          <select id="diffToSel" class="set-select" aria-label="目标版本"></select>
          <button type="button" id="btnRunDiff" class="primary">对比</button>
        </div>
        <div id="diffContent"><div class="diff-bar-sub">点击「对比」生成版本跨度归类简报</div></div>
      </div>
    </section>

    <main id="list" class="list" aria-live="polite"><div class="empty">正在连接官网并加载中文更新摘要...</div></main>
  </div>

<script>
(function () {
  "use strict";
  const PROTOCOL_VERSION = "2026-01-26";
  const APP_VERSION = ${safeVersionJson};

  let nextId = 1;
  const pending = new Map();
  const copyTimers = new WeakMap();
  const appliedHostVars = new Set();

  let hostContext = {};
  let hostCapabilities = {};
  let hostInitialized = false;
  let currentSurface = "hub";
  let currentCount = 5;
  let currentCat = "all";
  let currentTag = "all";
  let globalSearchMode = false;
  let globalSearchData = null;
  let currentPayload = null;
  let currentDiffData = null;
  let lastDiffSurface = "";
  let currentSettings = {
    autoPopup: true,
    modelAlerts: true,
    defaultMode: "zh",
    autoCloseSeconds: 60,
    preUpdateNotice: false,
  };
  let currentTask = null;
  let initialLoaded = false;
  let toolInputReceived = false;
  let fallbackTimer = null;
  let modeUserOverridden = false;
  let loadSeq = 0;
  let diffSeq = 0;
  let searchSeq = 0;
  let searchDebounceTimer = null;

  const $shell = document.getElementById("appShell");
  const $statusRow = document.getElementById("statusRow");
  const $list = document.getElementById("list");
  const $banner = document.getElementById("banner");
  const $search = document.getElementById("searchInput");
  const $count = document.getElementById("countSelect");
  const $catSeg = document.getElementById("catSeg");
  const $btnGlobalSearch = document.getElementById("btnGlobalSearch");
  const $btnClearFilters = document.getElementById("btnClearFilters");
  const $btnRefresh = document.getElementById("btnRefresh");
  const $btnToast = document.getElementById("btnToast");
  const $btnClearCache = document.getElementById("btnClearCache");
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
  const $diagCacheAge = document.getElementById("diagCacheAge");
  const $diagProxy = document.getElementById("diagProxy");
  const $diagZhDict = document.getElementById("diagZhDict");
  const $diagCounts = document.getElementById("diagCounts");
  const $eventsCount = document.getElementById("eventsCount");
  const $eventsList = document.getElementById("eventsList");
  const $rangeDiffBar = document.getElementById("rangeDiffBar");
  const $diffSummaryHint = document.getElementById("diffSummaryHint");
  const $btnDiffToggle = document.getElementById("btnDiffToggle");
  const $rangeDiffBody = document.getElementById("rangeDiffBody");
  const $diffFromSel = document.getElementById("diffFromSel");
  const $diffToSel = document.getElementById("diffToSel");
  const $btnRunDiff = document.getElementById("btnRunDiff");
  const $diffContent = document.getElementById("diffContent");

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

  async function callPanelAction(args) {
    const res = await rpc("tools/call", {
      name: "changelog_panel_action",
      arguments: args,
    });
    const sc = res && res.structuredContent;
    if (res && res.isError) {
      const msg = (sc && sc.error) || (res.content && res.content[0] && res.content[0].text) || "操作失败";
      throw new Error(msg);
    }
    return res;
  }

  function renderBiPair(zhText, enText, tokens) {
    const zh = zhText || enText || "";
    const en = enText || zhText || "";
    const same = String(zh).trim() === String(en).trim();
    return (
      '<span class="t-zh">' +
      formatRichText(zh, tokens) +
      '</span><span class="t-en' +
      (same ? " same-as-zh" : "") +
      '">' +
      formatRichText(en, tokens) +
      "</span>"
    );
  }

  function canUpdateModelContext() {
    return Boolean(hostCapabilities && hostCapabilities.updateModelContext);
  }

  function canOpenHostLinks() {
    return Boolean(hostCapabilities && hostCapabilities.openLinks);
  }

  function escHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function isSafeHttpsUrl(url) {
    if (typeof url !== "string") return false;
    const trimmed = url.trim();
    if (!/^https:\\/\\/[^\\s"'<>]+$/i.test(trimmed)) return false;
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === "https:" && Boolean(parsed.hostname);
    } catch {
      return false;
    }
  }

  function normalizeHighlightTokens(queryOrTokens) {
    const rawList = Array.isArray(queryOrTokens)
      ? queryOrTokens
      : String(queryOrTokens || "").split(/\\s+/);
    const seen = new Set();
    const out = [];
    for (const item of rawList) {
      const t = String(item || "").trim();
      if (!t) continue;
      const lower = t.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      out.push(t);
    }
    out.sort((a, b) => b.length - a.length);
    return out.slice(0, 12);
  }

  function highlightTokens(rawText, tokens) {
    const text = String(rawText ?? "");
    if (!text) return "";
    const list = normalizeHighlightTokens(tokens);
    if (list.length === 0) return escHtml(text);
    const escapedRe = list.map((t) => t.replace(/[.*+?^\${}()|[\\]\\\\]/g, "\\\\$&"));
    const re = new RegExp("(" + escapedRe.join("|") + ")", "gi");
    const parts = text.split(re);
    let out = "";
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (!part) continue;
      out += i % 2 === 1 ? "<mark>" + escHtml(part) + "</mark>" : escHtml(part);
    }
    return out;
  }

  function formatRichText(rawText, tokens) {
    const text = String(rawText ?? "");
    if (!text) return "";
    const normTokens = normalizeHighlightTokens(tokens);

    const renderBoldOnly = (segment) => {
      const parts = segment.split(/\\*\\*([^*\\n]+)\\*\\*/g);
      let out = "";
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        if (!part) continue;
        out += i % 2 === 1
          ? "<strong>" + highlightTokens(part, normTokens) + "</strong>"
          : highlightTokens(part, normTokens);
      }
      return out;
    };

    const renderBoldAndLinks = (plain) => {
      const linkRe = /\\[([^\\]\\n]+)\\]\\((https:\\/\\/[^\\s)]+)\\)/g;
      let out = "";
      let lastIdx = 0;
      let match;
      while ((match = linkRe.exec(plain)) !== null) {
        if (match.index > lastIdx) {
          out += renderBoldOnly(plain.slice(lastIdx, match.index));
        }
        const label = match[1];
        const href = match[2];
        if (isSafeHttpsUrl(href)) {
          out += '<button type="button" class="inline-link" data-url="' + escHtml(href) + '">' + highlightTokens(label, normTokens) + "</button>";
        } else {
          out += renderBoldOnly(match[0]);
        }
        lastIdx = match.index + match[0].length;
      }
      if (lastIdx < plain.length) {
        out += renderBoldOnly(plain.slice(lastIdx));
      }
      return out;
    };

    const codeParts = text.split(/\`([^\`\\n]+)\`/g);
    let html = "";
    for (let i = 0; i < codeParts.length; i++) {
      const part = codeParts[i];
      if (!part) continue;
      html += i % 2 === 1
        ? "<code>" + highlightTokens(part, normTokens) + "</code>"
        : renderBoldAndLinks(part);
    }
    return html;
  }

  let lastThemeSig = "";
  function applyHostContext(ctx) {
    if (!ctx || typeof ctx !== "object") return;
    hostContext = { ...hostContext, ...ctx };
    if (ctx.theme === "dark" || ctx.theme === "light") {
      document.documentElement.dataset.theme = ctx.theme;
      document.documentElement.style.colorScheme = ctx.theme;
    }
    const vars = ctx.styles && ctx.styles.variables;
    if (vars && typeof vars === "object") {
      const nextKeys = new Set();
      for (const [k, v] of Object.entries(vars)) {
        if (typeof k === "string" && k.startsWith("--") && typeof v === "string") {
          nextKeys.add(k);
          document.documentElement.style.setProperty(k, v);
          appliedHostVars.add(k);
        }
      }
      // Remove stale host CSS variables not present in the new theme context
      for (const oldKey of Array.from(appliedHostVars)) {
        if (!nextKeys.has(oldKey)) {
          document.documentElement.style.removeProperty(oldKey);
          appliedHostVars.delete(oldKey);
        }
      }
    } else if (ctx.theme === "dark" || ctx.theme === "light") {
      // Theme flipped without explicit variable map: clear old host overrides
      for (const oldKey of Array.from(appliedHostVars)) {
        document.documentElement.style.removeProperty(oldKey);
        appliedHostVars.delete(oldKey);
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
        void callPanelAction({ action: "save_theme", theme: ctx.theme, variables: picked }).catch(() => {});
      }
    }
  }

  let bannerTimer = null;
  function showBanner(text, opts = {}) {
    if (typeof opts === "number") opts = { autoClearMs: opts };
    const { tone = "info", autoClearMs = 0, retryLabel = "", onRetry = null } = opts || {};
    if (bannerTimer) {
      clearTimeout(bannerTimer);
      bannerTimer = null;
    }
    $banner.className = "banner";
    $banner.innerHTML = "";
    if (!text) return;

    $banner.classList.add("show", "tone-" + tone);
    const span = document.createElement("span");
    span.textContent = text;
    $banner.appendChild(span);

    if (typeof onRetry === "function") {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = retryLabel || "重试";
      btn.style.padding = "2px 8px";
      btn.addEventListener("click", () => onRetry());
      $banner.appendChild(btn);
    }

    if (autoClearMs > 0) {
      bannerTimer = setTimeout(() => {
        showBanner("");
      }, autoClearMs);
    }
  }

  function flashButtonLabel(btn, tempText, durationMs = 1800) {
    if (!btn) return;
    if (!btn.dataset.origLabel) {
      btn.dataset.origLabel = btn.textContent;
    }
    const prevTimer = copyTimers.get(btn);
    if (prevTimer) clearTimeout(prevTimer);
    btn.textContent = tempText;
    const t = setTimeout(() => {
      btn.textContent = btn.dataset.origLabel || btn.textContent;
      copyTimers.delete(btn);
    }, durationMs);
    copyTimers.set(btn, t);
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
    flashButtonLabel(btn, copied ? "已复制 ✓" : "复制失败", 1800);
  }

  async function mountToChat(label, markdown, btn) {
    if (!canUpdateModelContext()) {
      showBanner("当前视图不支持挂载到对话上下文", { tone: "warning", autoClearMs: 3000 });
      return;
    }
    try {
      await rpc("ui/update-model-context", {
        content: [
          {
            type: "text",
            text: markdown,
            _meta: { "com.google.antigravity/ui": { label } },
          },
        ],
      });
      flashButtonLabel(btn, "已挂载 ✓", 2200);
      showBanner("已将「" + label + "」挂载到当前对话上下文", { tone: "success", autoClearMs: 3000 });
    } catch (e) {
      showBanner("挂载上下文失败：" + (e?.message || String(e)), { tone: "danger", autoClearMs: 4000 });
    }
  }

  async function openExternal(url) {
    if (!isSafeHttpsUrl(url)) return;
    if (canOpenHostLinks() || !hostInitialized) {
      try {
        await rpc("ui/open-link", { url });
        return;
      } catch {
        // fallback below
      }
    }
    window.open(url, "_blank", "noopener,noreferrer");
  }

  function setLangMode(mode) {
    const safe = ["zh", "bi", "en"].includes(mode) ? mode : "zh";
    document.documentElement.dataset.mode = safe;
    document.querySelectorAll("#langSeg button").forEach((b) => {
      const active = b.dataset.mode === safe;
      b.classList.toggle("active", active);
      b.setAttribute("aria-pressed", String(active));
    });
  }

  function setActiveTabUi(surface) {
    document.querySelectorAll("#surfaceTabs button").forEach((b) => {
      const active = b.dataset.surface === surface;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", String(active));
      b.tabIndex = active ? 0 : -1;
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

  function formatAge(ms) {
    if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return "未缓存";
    const sec = Math.floor(ms / 1000);
    if (sec < 60) return "刚刚 (" + sec + "s)";
    const min = Math.floor(sec / 60);
    if (min < 60) return min + " 分钟前";
    const hr = Math.floor(min / 60);
    return hr + " 小时前";
  }

  function renderDiagnostics(diagnostics, recentEvents, proxyHealth) {
    if (diagnostics && typeof diagnostics === "object") {
      $diagCacheAge.textContent = formatAge(diagnostics.cacheAgeMs);
      let proxyText = diagnostics.activeProxy || "直连 / 未检测到";
      const ph = proxyHealth || (currentPayload && currentPayload.proxyHealth) || null;
      if (ph && Number.isFinite(ph.proxyLatencyMs) && ph.proxyReachable === true) {
        proxyText += " (" + ph.proxyLatencyMs + "ms)";
      } else if (ph && Array.isArray(ph.detectedProxyPorts) && ph.detectedProxyPorts.length > 0) {
        proxyText += " · 本机活跃端口: " + ph.detectedProxyPorts.slice(0, 2).map((p) => p.port).join("/");
      }
      $diagProxy.textContent = proxyText;
      $diagProxy.title = (ph && ph.summary) || diagnostics.activeProxy || "";
      $diagZhDict.textContent = diagnostics.officialZhChunk
        ? diagnostics.officialZhChunk
        : "未加载（等待联网）";
      $diagZhDict.title = diagnostics.officialZhFetchedAt
        ? "同步于 " + diagnostics.officialZhFetchedAt
        : "";
      const c = diagnostics.cachedReleaseCounts || {};
      $diagCounts.textContent =
        "App " + (c.hub || 0) + " · CLI " + (c.cli || 0) + " · IDE " + (c.ide || 0) + " · SDK " + (c.sdk || 0) + " · 模型 " + (c.models || 0);
    }
    if (Array.isArray(recentEvents)) {
      $eventsCount.textContent = String(recentEvents.length);
      if (recentEvents.length === 0) {
        $eventsList.innerHTML = '<li class="event-row">暂无更新或代理事件记录</li>';
      } else {
        const typeLabels = {
          app_update: ["更新", "ok"],
          model_launch: ["新模型", "ok"],
          proxy_alert: ["代理异常", "warn"],
          proxy_repair: ["代理修复", "ok"],
          cache_clear: ["清缓存", ""],
        };
        $eventsList.innerHTML = recentEvents
          .slice(0, 15)
          .map((ev) => {
            const pair = typeLabels[ev.type] || [ev.type || "事件", ""];
            const ts = ev.at ? String(ev.at).replace("T", " ").slice(5, 16) : "";
            return (
              '<li class="event-row">' +
              '<span class="event-time">' + escHtml(ts) + "</span>" +
              '<span class="event-type ' + pair[1] + '">' + escHtml(pair[0]) + "</span>" +
              "<span>" + escHtml(ev.summary || "") + "</span>" +
              "</li>"
            );
          })
          .join("");
      }
    }
  }

  async function saveSettingsPatch(patch) {
    try {
      const res = await callPanelAction({ action: "save_settings", settings: patch });
      if (res?.structuredContent?.ok === false) {
        throw new Error(res.structuredContent.error || "保存失败");
      }
      if (res?.structuredContent?.settings) {
        syncSettingsUi(res.structuredContent.settings, currentTask);
        showBanner("偏好设置已保存并立即生效", { tone: "success", autoClearMs: 2500 });
      }
    } catch (e) {
      showBanner("保存设置失败：" + (e?.message || String(e)), { tone: "danger", autoClearMs: 4000 });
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
    if (isSafeHttpsUrl(r.url)) lines.push("", "官网原文：" + r.url);
    return lines.join("\\n");
  }

  function buildModelMarkdown(m) {
    const lines = [];
    lines.push("## Antigravity 新模型上线：" + m.name + (m.date ? " (" + m.date + ")" : ""));
    if (m.surfaces && m.surfaces.length) lines.push("支持平台：" + m.surfaces.join(" / "));
    if (m.zhSummary || m.summary) lines.push("", m.zhSummary || m.summary);
    if (isSafeHttpsUrl(m.blogUrl)) lines.push("", "官方博客：" + m.blogUrl);
    if (isSafeHttpsUrl(m.url)) lines.push("更新日志：" + m.url);
    return lines.join("\\n");
  }

  function renderStatus(data) {
    const localVer = data.localVersion ? "v" + data.localVersion : "未检测到";
    const latestVer = data.officialLatest?.version ? "v" + data.officialLatest.version : "未知";
    const latestBadge =
      data.surface === "models" && data.latestModel?.name
        ? '<span class="pill ok">最新模型：' + escHtml(data.latestModel.name) + "</span>"
        : data.updateAvailable === true
          ? '<span class="pill new">官网有新版 ' + escHtml(latestVer) + "</span>"
          : data.officialLatest?.version
            ? '<span class="pill ok">官网最新 ' + escHtml(latestVer) + "</span>"
            : "";

    const ph = data.proxyHealth;
    let proxyBadge = "";
    if (ph && ph.supported) {
      if (ph.healthy) {
        proxyBadge = '<span class="pill ok" title="' + escHtml(ph.summary) + '">代理正常</span>';
        $btnProxy.textContent = "代理体检";
      } else if (ph.status === "proxy_down") {
        proxyBadge = '<span class="pill new" title="' + escHtml(ph.summary) + '">⚠ 代理未监听</span>';
        $btnProxy.textContent = "重新体检";
      } else if (ph.needsRepair) {
        proxyBadge = '<span class="pill err" title="' + escHtml(ph.summary) + '">⚠ 代理补丁缺失</span>';
        $btnProxy.textContent = "一键修复代理";
      } else {
        proxyBadge = '<span class="pill ver" title="' + escHtml(ph.summary) + '">未装代理补丁</span>';
        $btnProxy.textContent = "代理体检";
      }
    }

    const cachePill = data.offlineFallback ? '<span class="pill new">离线缓存</span>' : "";
    $statusRow.innerHTML =
      '<span class="pill ver">本机：' + escHtml(localVer) + "</span>" +
      latestBadge +
      proxyBadge +
      cachePill +
      (data.fetchedAt ? "<span>同步：" + escHtml(data.fetchedAt) + "</span>" : "");
  }

  function renderSrcTag(src) {
    if (src === "official") return '<span class="src-tag official" title="直接拉取自 Google 官网简体中文词典">官方中文</span>';
    if (src === "machine") return '<span class="src-tag machine" title="官网尚未发布该条目官方中文，当前为机翻兜底">机翻兜底</span>';
    return "";
  }

  function updateClearFiltersBtn() {
    const hasFilter = Boolean(($search.value || "").trim()) || currentTag !== "all" || currentCat !== "all" || globalSearchMode;
    $btnClearFilters.style.display = hasFilter ? "inline-flex" : "none";
  }

  function resetAllFilters() {
    $search.value = "";
    currentTag = "all";
    currentCat = "all";
    globalSearchMode = false;
    globalSearchData = null;
    $btnGlobalSearch.classList.remove("active");
    $btnGlobalSearch.setAttribute("aria-pressed", "false");
    document.querySelectorAll("#quickTags .chip[data-tag]").forEach((c) => {
      c.classList.remove("active");
      c.setAttribute("aria-pressed", "false");
    });
    document.querySelectorAll("#catSeg button").forEach((b) => {
      const active = b.dataset.cat === "all";
      b.classList.toggle("active", active);
      b.setAttribute("aria-pressed", String(active));
    });
    updateClearFiltersBtn();
    renderList();
  }

  function matchesQuickTag(release, tag) {
    if (!tag || tag === "all") return true;
    const hay = [
      release.headline,
      release.zhHeadline,
      release.summary,
      release.zhSummary,
      ...(release.improvements || []),
      ...(release.zhImprovements || []),
      ...(release.fixes || []),
      ...(release.zhFixes || []),
      ...(release.patches || []),
      ...(release.zhPatches || []),
      ...((release.digest && release.digest.items) || []).map((it) => [it.tag, it.platformTag, it.lead, it.body, it.en].join(" ")),
    ].join(" ");
    if (tag === "windows") return /windows|win32|wsl|powershell|\\.exe|msi|系统托盘|反斜杠|\\.lnk|快捷方式/i.test(hay);
    if (tag === "mcp") return /\\bmcp\\b|model context protocol/i.test(hay);
    if (tag === "change") {
      if (release.digest && Array.isArray(release.digest.items) && release.digest.items.some((it) => it.kind === "change")) return true;
      return /行为变更|默认|弃用|移除|变更|breaking|deprecat|default|migrat/i.test(hay);
    }
    return true;
  }

  function bindListInteractions(container, copyResolver, mountResolver) {
    container.querySelectorAll("[data-url]").forEach((btn) => {
      btn.addEventListener("click", () => openExternal(btn.dataset.url));
    });
    if (copyResolver) {
      container.querySelectorAll("[data-copy-idx]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const md = copyResolver(Number(btn.dataset.copyIdx));
          if (md) void copyText(md, btn);
        });
      });
    }
    if (mountResolver) {
      container.querySelectorAll("[data-mount-idx]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const payload = mountResolver(Number(btn.dataset.mountIdx));
          if (payload) void mountToChat(payload.label, payload.markdown, btn);
        });
      });
    }
    container.querySelectorAll("[data-clear-filters]").forEach((btn) => {
      btn.addEventListener("click", () => resetAllFilters());
    });
    container.querySelectorAll("[data-retry-load]").forEach((btn) => {
      btn.addEventListener("click", () => void loadSurface(currentSurface, currentCount, true));
    });
  }

  function renderGlobalSearchResults() {
    $catSeg.style.display = "none";
    $rangeDiffBar.classList.add("hidden");
    const data = globalSearchData;
    if (!data) {
      $list.innerHTML = '<div class="empty">输入关键词或选择快捷标签，跨桌面端 / CLI / IDE / SDK / 新模型全表面检索。</div>';
      return;
    }
    const results = Array.isArray(data.results) ? data.results : [];
    const tokens = Array.isArray(data.tokens) ? data.tokens : normalizeHighlightTokens($search.value);
    if (results.length === 0) {
      $list.innerHTML =
        '<div class="empty"><span>跨表面未找到匹配的更新记录</span><button type="button" data-clear-filters="1">清空筛选</button></div>';
      bindListInteractions($list);
      return;
    }

    const html = results
      .map((item, idx) => {
        const matchesHtml = (item.matches || [])
          .map(
            (m) =>
              '<li class="match-item">' +
              '<span class="match-field">' + escHtml(m.fieldLabel || m.field || "命中") + "</span>" +
              renderBiPair(m.zh || m.en, m.en || m.zh, tokens) +
              "</li>",
          )
          .join("");
        const safeLink = isSafeHttpsUrl(item.url)
          ? '<button type="button" class="link-btn" data-url="' + escHtml(item.url) + '">官网原文 ↗</button>'
          : "";
        const mountBtn = canUpdateModelContext()
          ? '<button type="button" class="copy-btn" data-mount-idx="' + idx + '">挂载到对话</button>'
          : "";
        return (
          '<article class="card">' +
          '<div class="card-head">' +
          '<div class="ver-row">' +
          '<span class="badge surf">' + escHtml(item.surfaceLabel || item.surface) + "</span>" +
          '<span class="ver-num">' + escHtml(item.surface === "models" ? item.title : "v" + item.version) + "</span>" +
          renderSrcTag(item.zhSource) +
          (item.date ? '<span class="date">' + escHtml(item.date) + "</span>" : "") +
          "</div></div>" +
          (item.surface !== "models" && (item.title || item.titleEn)
            ? '<div class="headline">' + renderBiPair(item.title || item.titleEn, item.titleEn || item.title, tokens) + "</div>"
            : "") +
          '<ul class="match-list">' + matchesHtml + "</ul>" +
          '<div class="card-foot"><div class="foot-actions">' +
          '<button type="button" class="copy-btn" data-copy-idx="' + idx + '">复制命中摘要</button>' +
          mountBtn +
          '</div><div class="foot-links">' + safeLink + "</div></div></article>"
        );
      })
      .join("");

    $list.innerHTML = html;
    bindListInteractions(
      $list,
      (idx) => {
        const it = results[idx];
        if (!it) return "";
        const lines = [
          "## [" + (it.surfaceLabel || it.surface) + "] " + (it.surface === "models" ? it.title : "v" + it.version) + (it.date ? " (" + it.date + ")" : ""),
          ...(it.matches || []).map((m) => "- [" + (m.fieldLabel || m.field) + "] " + (m.zh || m.en)),
        ];
        if (isSafeHttpsUrl(it.url)) lines.push("", "官网原文：" + it.url);
        return lines.join("\\n");
      },
      (idx) => {
        const it = results[idx];
        if (!it) return null;
        const lines = [
          "## [" + (it.surfaceLabel || it.surface) + "] " + (it.surface === "models" ? it.title : "v" + it.version),
          ...(it.matches || []).map((m) => "- " + (m.zh || m.en)),
        ];
        return {
          label: "检索 " + (it.surface === "models" ? it.title : "v" + it.version),
          markdown: lines.join("\\n"),
        };
      },
    );
  }

  async function runGlobalSearch() {
    const q = ($search.value || "").trim();
    if (!q && currentTag === "all") {
      globalSearchData = null;
      renderGlobalSearchResults();
      return;
    }
    const mySeq = ++searchSeq;
    $list.innerHTML = '<div class="empty">正在跨全表面检索匹配记录...</div>';
    try {
      const res = await callPanelAction({
        action: "search_all",
        query: q,
        tag: currentTag,
        limit: 30,
      });
      if (mySeq !== searchSeq || !globalSearchMode) return;
      if (res?.structuredContent?.ok === false) {
        throw new Error(res.structuredContent.error || "检索失败");
      }
      globalSearchData = res?.structuredContent || { results: [], tokens: normalizeHighlightTokens(q) };
      renderGlobalSearchResults();
    } catch (e) {
      if (mySeq !== searchSeq) return;
      $list.innerHTML =
        '<div class="empty error-box"><span>跨表面检索失败：' +
        escHtml(e?.message || String(e)) +
        '</span><button type="button" id="btnRetrySearch">重试检索</button></div>';
      const btn = document.getElementById("btnRetrySearch");
      if (btn) btn.addEventListener("click", () => void runGlobalSearch());
    }
  }

  function renderModelsList(kw, tokens) {
    const models = Array.isArray(currentPayload.models) ? currentPayload.models : [];
    const latestId = (currentPayload.latestModel && currentPayload.latestModel.id) || (models[0] && models[0].id) || "";
    const filtered = models.filter((m) => {
      if (currentTag !== "all") {
        const hayTag = [m.name, m.summary, m.zhSummary, ...(m.surfaces || [])].join(" ");
        if (currentTag === "windows" && !/windows|win32|wsl|powershell|\\.exe|msi|系统托盘|反斜杠|\\.lnk|快捷方式/i.test(hayTag)) return false;
        if (currentTag === "mcp" && !/\\bmcp\\b/i.test(hayTag)) return false;
        if (currentTag === "change" && !/行为变更|默认|弃用|移除|变更|breaking|deprecat/i.test(hayTag)) return false;
      }
      if (!kw) return true;
      const hay = [m.id, m.name, m.date, m.summary, m.zhSummary, ...(m.surfaces || [])]
        .join(" ")
        .toLowerCase();
      return tokens.every((t) => hay.includes(t.toLowerCase()));
    });

    if (filtered.length === 0) {
      $list.innerHTML =
        '<div class="empty"><span>没有匹配的模型发布记录</span><button type="button" data-clear-filters="1">清空筛选</button></div>';
      bindListInteractions($list);
      return;
    }

    const html = filtered
      .map((m, idx) => {
        const isLatest = Boolean(latestId && m.id && m.id === latestId);
        const surfBadges = (m.surfaces || [])
          .map((s) => '<span class="badge patch">' + escHtml(s) + "</span>")
          .join("");
        const blogBtn = isSafeHttpsUrl(m.blogUrl)
          ? '<button type="button" class="link-btn" data-url="' + escHtml(m.blogUrl) + '">官方博客 ↗</button>'
          : "";
        const logBtn = isSafeHttpsUrl(m.url)
          ? '<button type="button" class="link-btn" data-url="' + escHtml(m.url) + '">更新日志 ↗</button>'
          : "";
        const mountBtn = canUpdateModelContext()
          ? '<button type="button" class="copy-btn" data-mount-idx="' + idx + '">挂载到对话</button>'
          : "";
        return (
          '<article class="card">' +
          '<div class="card-head">' +
          '<div class="ver-row"><span class="ver-num">' +
          highlightTokens(m.name, tokens) +
          "</span>" +
          (isLatest ? '<span class="pill ok">最新上线</span>' : "") +
          renderSrcTag(m.zhSource) +
          (m.date ? '<span class="date">' + escHtml(m.date) + "</span>" : "") +
          '</div><div class="badges">' +
          surfBadges +
          "</div></div>" +
          (m.summary
            ? '<p class="summary">' + renderBiPair(m.zhSummary || m.summary, m.summary, tokens) + "</p>"
            : "") +
          '<div class="card-foot"><div class="foot-actions">' +
          '<button type="button" class="copy-btn" data-copy-idx="' + idx + '">复制中文摘要</button>' +
          mountBtn +
          '</div><div class="foot-links">' +
          blogBtn +
          logBtn +
          "</div></div></article>"
        );
      })
      .join("");

    $list.innerHTML = html;
    bindListInteractions(
      $list,
      (idx) => (filtered[idx] ? buildModelMarkdown(filtered[idx]) : ""),
      (idx) =>
        filtered[idx]
          ? { label: "新模型 " + filtered[idx].name, markdown: buildModelMarkdown(filtered[idx]) }
          : null,
    );
  }

  function renderList() {
    updateClearFiltersBtn();
    if (globalSearchMode) {
      renderGlobalSearchResults();
      return;
    }
    if (!currentPayload) return;
    const isModels = currentPayload.surface === "models";
    $catSeg.style.display = isModels ? "none" : "inline-flex";
    $rangeDiffBar.classList.toggle("hidden", isModels || !(currentPayload.availableVersions && currentPayload.availableVersions.length >= 2));

    const rawKw = ($search.value || "").trim();
    const kw = rawKw.toLowerCase();
    const tokens = normalizeHighlightTokens(rawKw);

    if (isModels) {
      renderModelsList(kw, tokens);
      return;
    }

    const releases = Array.isArray(currentPayload.releases) ? currentPayload.releases : [];
    const filtered = releases.filter((r) => {
      if (currentCat === "imp" && !(r.improvements && r.improvements.length)) return false;
      if (currentCat === "fix" && !(r.fixes && r.fixes.length)) return false;
      if (!matchesQuickTag(r, currentTag)) return false;
      if (!kw) return true;
      const digestTexts = [];
      if (r.digest) {
        if (r.digest.tldr) digestTexts.push(r.digest.tldr);
        if (r.digest.tldrEn) digestTexts.push(r.digest.tldrEn);
        for (const it of r.digest.items || []) {
          digestTexts.push(it.tag || "", it.platformTag || "", it.lead || "", it.body || "", it.en || "");
        }
      }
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
        ...(r.patches || []),
        ...(r.zhPatches || []),
        ...digestTexts,
      ]
        .join(" ")
        .toLowerCase();
      return tokens.every((t) => hay.includes(t.toLowerCase()));
    });

    if (filtered.length === 0) {
      const hasAnyFilter = Boolean(kw) || currentCat !== "all" || currentTag !== "all";
      $list.innerHTML =
        '<div class="empty"><span>' +
        (hasAnyFilter ? "当前筛选条件下没有匹配的更新记录" : "暂无可展示的更新记录") +
        "</span>" +
        (hasAnyFilter
          ? '<button type="button" data-clear-filters="1">清空筛选</button>'
          : '<button type="button" data-retry-load="1">重新拉取</button>') +
        "</div>";
      bindListInteractions($list);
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
              return "<li>" + renderBiPair(zh, en, tokens) + "</li>";
            })
            .join("");
          return (
            '<details class="sec"' +
            (openDefault ? " open" : "") +
            "><summary>" +
            escHtml(title) +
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
        const autoOpenDetails = Boolean(kw) || currentCat !== "all" || currentTag !== "all";

        const dg = r.digest;
        const totalAll = impCnt + fixCnt + patCnt;
        let digestHtml = "";
        if (dg && ((dg.items && dg.items.length > 0) || dg.tldr)) {
          const dItemsHtml = (dg.items || [])
            .map((it) => {
              const cls = it.kind === "fix" ? "fix" : it.kind === "change" ? "change" : "feature";
              const zhMain = it.lead
                ? '<span class="dlead">' +
                  formatRichText(it.lead, tokens) +
                  "</span>" +
                  (it.body ? '<span class="dbody"> — ' + formatRichText(it.body, tokens) + "</span>" : "")
                : '<span class="dbody">' + formatRichText(it.body, tokens) + "</span>";
              return (
                '<li class="digest-item">' +
                '<span class="dtags"><span class="dtag ' + cls + '">' + escHtml(it.tag) + "</span>" +
                (it.platformTag ? '<span class="dtag win">' + escHtml(it.platformTag) + "</span>" : "") +
                "</span>" +
                '<span class="dtext"><span class="t-zh">' +
                zhMain +
                '</span><span class="t-en">' +
                formatRichText(it.en || it.body, tokens) +
                "</span></span></li>"
              );
            })
            .join("");
          digestHtml =
            '<div class="digest-box">' +
            '<div class="digest-head">' +
            '<span class="digest-title">⚡ 本版核心变化</span>' +
            (totalAll > 0
              ? '<span class="digest-meta">精选 ' + (dg.items ? dg.items.length : 0) + " 条 · 共 " + totalAll + " 项</span>"
              : "") +
            "</div>" +
            (dg.tldr
              ? '<p class="digest-tldr">' + renderBiPair(dg.tldr, dg.tldrEn || r.summary || r.headline || "", tokens) + "</p>"
              : "") +
            (dItemsHtml ? '<ul class="digest-list">' + dItemsHtml + "</ul>" : "") +
            "</div>";
        }

        const safeUrlBtn = isSafeHttpsUrl(r.url)
          ? '<button type="button" class="link-btn" data-url="' + escHtml(r.url) + '">官网 v' + escHtml(r.version) + " 原文 ↗</button>"
          : "";
        const mountBtn = canUpdateModelContext()
          ? '<button type="button" class="copy-btn" data-mount-idx="' + idx + '">挂载到对话</button>'
          : "";

        return (
          '<article class="card">' +
          '<div class="card-head">' +
          '<div class="ver-row"><span class="ver-num">v' +
          highlightTokens(r.version, tokens) +
          "</span>" +
          renderSrcTag(r.zhSource) +
          (r.date ? '<span class="date">' + escHtml(r.date) + "</span>" : "") +
          '</div><div class="badges">' +
          badges +
          "</div></div>" +
          '<div class="headline">' +
          renderBiPair(r.zhHeadline || r.headline || "v" + r.version + " 更新", r.headline || "", tokens) +
          "</div>" +
          (digestHtml ||
            (r.summary
              ? '<p class="summary">' + renderBiPair(r.zhSummary || r.summary, r.summary, tokens) + "</p>"
              : "")) +
          (showImp ? renderSec(r.improvements, r.zhImprovements, "查看全部新增与改进 · Improvements", autoOpenDetails) : "") +
          (showFix ? renderSec(r.fixes, r.zhFixes, "查看全部问题修复 · Fixes", autoOpenDetails) : "") +
          (showPat ? renderSec(r.patches, r.zhPatches, "查看全部补丁 · Patches", autoOpenDetails) : "") +
          '<div class="card-foot"><div class="foot-actions">' +
          '<button type="button" class="copy-btn" data-copy-idx="' + idx + '">复制核心摘要</button>' +
          mountBtn +
          '</div><div class="foot-links">' +
          safeUrlBtn +
          "</div></div></article>"
        );
      })
      .join("");

    $list.innerHTML = html;
    bindListInteractions(
      $list,
      (idx) => (filtered[idx] ? buildReleaseMarkdown(filtered[idx]) : ""),
      (idx) =>
        filtered[idx]
          ? { label: "更新日志 v" + filtered[idx].version, markdown: buildReleaseMarkdown(filtered[idx]) }
          : null,
    );
  }

  function populateRangeDiffSelectors(payload) {
    const versions = Array.isArray(payload.availableVersions) ? payload.availableVersions : [];
    if (payload.surface === "models" || versions.length < 2) {
      $rangeDiffBar.classList.add("hidden");
      return;
    }
    $rangeDiffBar.classList.remove("hidden");
    const prevFrom = $diffFromSel.value;
    const prevTo = $diffToSel.value;
    const defaultTo = versions[0];
    const defaultFrom =
      payload.surface === "hub" && payload.localVersion && versions.includes(payload.localVersion) && payload.localVersion !== defaultTo
        ? payload.localVersion
        : versions[1];

    const keepPrev = lastDiffSurface === payload.surface && prevFrom && prevTo && versions.includes(prevFrom) && versions.includes(prevTo);
    const chosenFrom = keepPrev ? prevFrom : defaultFrom;
    const chosenTo = keepPrev ? prevTo : defaultTo;
    lastDiffSurface = payload.surface || "";

    $diffSummaryHint.textContent = "v" + chosenFrom + " → v" + chosenTo + "（可自选任意两版）";
    const optsHtml = versions.map((v) => '<option value="' + escHtml(v) + '">v' + escHtml(v) + "</option>").join("");
    $diffFromSel.innerHTML = optsHtml;
    $diffToSel.innerHTML = optsHtml;
    $diffFromSel.value = chosenFrom;
    $diffToSel.value = chosenTo;
  }

  function renderRangeDiffResult(diff) {
    currentDiffData = diff;
    if (!diff || diff.emptyReason) {
      $diffContent.innerHTML = '<div class="diff-bar-sub">' + escHtml(diff?.emptyReason || "所选版本区间暂无可汇总的变化") + "</div>";
      return;
    }
    const g = diff.groups || {};
    const sections = [
      ["✨ 核心功能", g.features || []],
      ["🔄 行为变更", g.changes || []],
      ["🪟 Windows 专属", g.windows || []],
      ["🛠 关键修复", g.fixes || []],
    ].filter((pair) => pair[1].length > 0);

    const metaLine =
      '<div class="status-row">' +
      '<span class="pill ver">v' + escHtml(diff.fromVersion) + " → v" + escHtml(diff.toVersion) + "</span>" +
      '<span class="pill ok">跨 ' + (diff.releaseCount || 0) + " 版</span>" +
      (diff.totalImprovements ? '<span class="badge imp">+' + diff.totalImprovements + " 改进</span>" : "") +
      (diff.totalFixes ? '<span class="badge fix">' + diff.totalFixes + " 修复</span>" : "") +
      (diff.totalPatches ? '<span class="badge patch">' + diff.totalPatches + " 补丁</span>" : "") +
      "</div>";

    const groupsHtml = sections
      .map(([title, items]) => {
        const lis = items
          .map((it) => {
            const zh = it.lead
              ? '<span class="dlead">' + formatRichText(it.lead) + "</span>" + (it.body ? '<span class="dbody"> — ' + formatRichText(it.body) + "</span>" : "")
              : '<span class="dbody">' + formatRichText(it.body || it.en) + "</span>";
            return (
              '<li class="diff-item">' +
              (it.version ? '<span class="diff-ver-tag">v' + escHtml(it.version) + "</span>" : "") +
              '<span class="dtext"><span class="t-zh">' + zh + '</span><span class="t-en">' + formatRichText(it.en || it.body) + "</span></span>" +
              "</li>"
            );
          })
          .join("");
        return '<div class="diff-group"><div class="diff-group-title">' + title + " (" + items.length + ')</div><ul class="diff-items">' + lis + "</ul></div>";
      })
      .join("");

    const mountBtn = canUpdateModelContext()
      ? '<button type="button" class="copy-btn" id="btnMountDiff">挂载简报到对话</button>'
      : "";

    $diffContent.innerHTML =
      metaLine +
      (groupsHtml || '<div class="diff-bar-sub">区间内无显著摘要条目</div>') +
      '<div class="diff-foot"><div class="foot-actions">' +
      '<button type="button" class="copy-btn" id="btnCopyDiff">复制简报 Markdown</button>' +
      mountBtn +
      "</div></div>";

    const btnCopy = document.getElementById("btnCopyDiff");
    if (btnCopy) btnCopy.addEventListener("click", () => void copyText(diff.markdown || "", btnCopy));
    const btnMount = document.getElementById("btnMountDiff");
    if (btnMount) {
      btnMount.addEventListener("click", () => {
        const lbl = "升级简报 v" + diff.fromVersion + "→v" + diff.toVersion;
        void mountToChat(lbl, diff.markdown || "", btnMount);
      });
    }
  }

  async function runRangeDiff() {
    const mySeq = ++diffSeq;
    const fromVersion = $diffFromSel.value;
    const toVersion = $diffToSel.value;
    $btnRunDiff.disabled = true;
    $diffContent.innerHTML = '<div class="diff-bar-sub">正在聚合版本跨度变化...</div>';
    try {
      const res = await callPanelAction({
        action: "range_diff",
        surface: currentSurface,
        fromVersion,
        toVersion,
      });
      if (mySeq !== diffSeq) return;
      if (!res?.structuredContent || res.structuredContent.ok === false) {
        throw new Error(res?.structuredContent?.error || "生成对比失败");
      }
      renderRangeDiffResult(res.structuredContent);
    } catch (e) {
      if (mySeq !== diffSeq) return;
      $diffContent.innerHTML = '<div class="diff-bar-sub" style="color:var(--err-fg)">生成对比失败：' + escHtml(e?.message || String(e)) + "</div>";
    } finally {
      $btnRunDiff.disabled = false;
    }
  }

  function applyPayload(payload) {
    if (!payload || typeof payload !== "object") return;
    initialLoaded = true;
    if (fallbackTimer) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    currentPayload = payload;
    if (payload.pluginVersion) {
      const chip = document.getElementById("pluginVerChip");
      if (chip) chip.textContent = "v" + payload.pluginVersion;
    }
    if (payload.surface) {
      currentSurface = payload.surface;
      setActiveTabUi(currentSurface);
    }
    syncSettingsUi(payload.settings, payload.scheduledTask);
    renderDiagnostics(payload.diagnostics, payload.recentEvents, payload.proxyHealth);
    populateRangeDiffSelectors(payload);
    if ($rangeDiffBody.classList.contains("open") && payload.surface !== "models") {
      void runRangeDiff();
    }

    if (payload.offlineFallback) {
      showBanner("当前无法连接官网（" + (payload.error || "网络异常") + "），已自动展示本地缓存数据。", {
        tone: "warning",
        retryLabel: "重试联网",
        onRetry: () => void loadSurface(currentSurface, currentCount, true),
      });
    } else if (payload.error) {
      showBanner("拉取官网失败：" + payload.error, {
        tone: "danger",
        retryLabel: "一键重试",
        onRetry: () => void loadSurface(currentSurface, currentCount, true),
      });
    } else {
      showBanner("");
    }
    renderStatus(payload);
    renderList();
  }

  async function loadSurface(surface, count, refresh) {
    const mySeq = ++loadSeq;
    $btnRefresh.disabled = true;
    if (!currentPayload || currentPayload.surface !== surface) {
      $list.innerHTML = '<div class="empty">正在拉取官网官方中文更新日志...</div>';
    }
    try {
      const res = await callPanelAction({ action: "load", surface, count, refresh: Boolean(refresh) });
      if (mySeq !== loadSeq) return;
      if (res && res.structuredContent && res.structuredContent.ok !== false) {
        applyPayload(res.structuredContent);
      } else {
        throw new Error(res?.structuredContent?.error || "服务端未返回有效数据");
      }
    } catch (e) {
      if (mySeq !== loadSeq) return;
      const errMsg = e && e.message ? e.message : String(e);
      showBanner("加载失败：" + errMsg, {
        tone: "danger",
        retryLabel: "一键重试",
        onRetry: () => void loadSurface(surface, count, true),
      });
      if (!currentPayload || currentPayload.surface !== surface) {
        $list.innerHTML =
          '<div class="empty error-box"><span>加载失败：' +
          escHtml(errMsg) +
          '</span><button type="button" data-retry-load="1">一键重试</button></div>';
        bindListInteractions($list);
      }
    } finally {
      if (mySeq === loadSeq) {
        $btnRefresh.disabled = false;
      }
    }
  }

  // Surface tabs click + ARIA keyboard navigation (ArrowLeft / ArrowRight / Home / End)
  const tabBtns = Array.from(document.querySelectorAll("#surfaceTabs button"));
  tabBtns.forEach((btn, idx) => {
    btn.addEventListener("click", () => {
      if (globalSearchMode) {
        globalSearchMode = false;
        $btnGlobalSearch.classList.remove("active");
        $btnGlobalSearch.setAttribute("aria-pressed", "false");
      }
      currentSurface = btn.dataset.surface;
      setActiveTabUi(currentSurface);
      void loadSurface(currentSurface, currentCount, false);
    });
    btn.addEventListener("keydown", (e) => {
      let targetIdx = -1;
      if (e.key === "ArrowRight") targetIdx = (idx + 1) % tabBtns.length;
      else if (e.key === "ArrowLeft") targetIdx = (idx - 1 + tabBtns.length) % tabBtns.length;
      else if (e.key === "Home") targetIdx = 0;
      else if (e.key === "End") targetIdx = tabBtns.length - 1;
      if (targetIdx >= 0) {
        e.preventDefault();
        tabBtns[targetIdx].focus();
        tabBtns[targetIdx].click();
      }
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
      document.querySelectorAll("#catSeg button").forEach((b) => {
        const active = b === btn;
        b.classList.toggle("active", active);
        b.setAttribute("aria-pressed", String(active));
      });
      renderList();
    });
  });

  document.querySelectorAll("#quickTags .chip[data-tag]").forEach((chip) => {
    chip.addEventListener("click", () => {
      const tag = chip.dataset.tag;
      currentTag = currentTag === tag ? "all" : tag;
      document.querySelectorAll("#quickTags .chip[data-tag]").forEach((c) => {
        const active = c.dataset.tag === currentTag;
        c.classList.toggle("active", active);
        c.setAttribute("aria-pressed", String(active));
      });
      updateClearFiltersBtn();
      if (globalSearchMode) {
        void runGlobalSearch();
      } else {
        renderList();
      }
    });
  });

  $btnClearFilters.addEventListener("click", () => resetAllFilters());

  $btnGlobalSearch.addEventListener("click", () => {
    globalSearchMode = !globalSearchMode;
    $btnGlobalSearch.classList.toggle("active", globalSearchMode);
    $btnGlobalSearch.setAttribute("aria-pressed", String(globalSearchMode));
    updateClearFiltersBtn();
    if (globalSearchMode) {
      void runGlobalSearch();
    } else {
      renderList();
    }
  });

  $btnSettings.addEventListener("click", () => {
    const open = $drawer.classList.toggle("open");
    $btnSettings.classList.toggle("active", open);
    $btnSettings.setAttribute("aria-expanded", String(open));
  });

  $btnDiffToggle.addEventListener("click", () => {
    const open = $rangeDiffBody.classList.toggle("open");
    $btnDiffToggle.setAttribute("aria-expanded", String(open));
    $btnDiffToggle.textContent = open ? "收起对比" : "展开对比";
    if (open) void runRangeDiff();
  });

  $btnRunDiff.addEventListener("click", () => void runRangeDiff());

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
      const res = await callPanelAction({ action: "toggle_task", enabled: nextEnabled });
      const sc = res?.structuredContent;
      if (sc?.task) syncSettingsUi(null, sc.task);
      showBanner(
        sc?.ok ? (nextEnabled ? "已恢复后台 5 分钟静默检测" : "已暂停后台 5 分钟静默检测") : "切换失败：" + (sc?.error || ""),
        { tone: sc?.ok ? "success" : "danger", autoClearMs: 3500 },
      );
    } catch (e) {
      showBanner("切换计划任务失败：" + (e?.message || String(e)), { tone: "danger", autoClearMs: 4000 });
    } finally {
      $btnToggleTask.disabled = false;
    }
  });

  $count.addEventListener("change", () => {
    currentCount = Number.parseInt($count.value, 10) || 5;
    if (!globalSearchMode) void loadSurface(currentSurface, currentCount, false);
  });

  $search.addEventListener("input", () => {
    updateClearFiltersBtn();
    if (globalSearchMode) {
      if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
      searchDebounceTimer = setTimeout(() => void runGlobalSearch(), 220);
    } else {
      renderList();
    }
  });

  $btnRefresh.addEventListener("click", () => {
    if (globalSearchMode) void runGlobalSearch();
    else void loadSurface(currentSurface, currentCount, true);
  });

  $btnProxy.addEventListener("click", async () => {
    const ph = currentPayload && currentPayload.proxyHealth;
    const shouldRepair = Boolean(ph && ph.needsRepair);
    $btnProxy.disabled = true;
    showBanner(shouldRepair ? "正在调用修复脚本恢复代理补丁..." : "正在检查代理补丁与本地端口连通性...", { tone: "info" });
    try {
      const res = await callPanelAction({ action: shouldRepair ? "proxy_repair" : "proxy_check" });
      const sc = res && res.structuredContent;
      if (sc && sc.health && currentPayload) {
        currentPayload.proxyHealth = sc.health;
        renderStatus(currentPayload);
      }
      if (sc && (sc.diagnostics || sc.recentEvents || sc.health)) {
        renderDiagnostics(sc.diagnostics, sc.recentEvents, sc.health);
      }
      const ok = Boolean(sc && (sc.health ? sc.health.healthy : sc.ok));
      showBanner((sc && (sc.summary || (sc.health && sc.health.summary) || sc.error)) || "检测完成", {
        tone: ok ? "success" : "warning",
        autoClearMs: 5000,
      });
    } catch (e) {
      showBanner("代理体检失败：" + (e && e.message ? e.message : String(e)), { tone: "danger", autoClearMs: 5000 });
    } finally {
      $btnProxy.disabled = false;
    }
  });

  $btnToast.addEventListener("click", async () => {
    $btnToast.disabled = true;
    try {
      const res = await callPanelAction({ action: "trigger_toast" });
      if (res?.structuredContent?.ok) {
        showBanner("已触发窗口右下角最新更新轻提示！", { tone: "success", autoClearMs: 3500 });
      } else {
        showBanner("触发轻提示失败：" + (res?.structuredContent?.error || "未知错误"), { tone: "warning", autoClearMs: 4000 });
      }
    } catch (e) {
      showBanner("触发轻提示失败：" + (e && e.message ? e.message : String(e)), { tone: "danger", autoClearMs: 4000 });
    } finally {
      $btnToast.disabled = false;
    }
  });

  $btnClearCache.addEventListener("click", async () => {
    $btnClearCache.disabled = true;
    showBanner("正在清空本地缓存并重新拉取官网...", { tone: "info" });
    try {
      const res = await callPanelAction({ action: "clear_cache", reload: true, surface: currentSurface, count: currentCount });
      const sc = res?.structuredContent;
      if (sc && sc.ok === false) {
        throw new Error(sc.error || "清空缓存失败");
      }
      globalSearchData = null;
      if (sc?.payload) {
        applyPayload(sc.payload);
      } else if (sc?.diagnostics || sc?.recentEvents) {
        renderDiagnostics(sc.diagnostics, sc.recentEvents);
      }
      if (globalSearchMode) {
        void runGlobalSearch();
      }
      showBanner("缓存已清空并重建完成", { tone: "success", autoClearMs: 3500 });
    } catch (e) {
      showBanner("清空缓存失败：" + (e?.message || String(e)), { tone: "danger", autoClearMs: 4000 });
    } finally {
      $btnClearCache.disabled = false;
    }
  });

  // Global keyboard shortcuts: '/' focuses search; 'Esc' closes drawers or clears active filters
  document.addEventListener("keydown", (e) => {
    const tag = (e.target && e.target.tagName) || "";
    const inEditable = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || Boolean(e.target && e.target.isContentEditable);
    if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !inEditable) {
      e.preventDefault();
      $search.focus();
      $search.select();
      return;
    }
    if (e.key === "Escape") {
      if ($drawer.classList.contains("open")) {
        $drawer.classList.remove("open");
        $btnSettings.classList.remove("active");
        $btnSettings.setAttribute("aria-expanded", "false");
        $btnSettings.focus();
      } else if ($rangeDiffBody.classList.contains("open")) {
        $rangeDiffBody.classList.remove("open");
        $btnDiffToggle.setAttribute("aria-expanded", "false");
        $btnDiffToggle.textContent = "展开对比";
        $btnDiffToggle.focus();
      } else if (($search.value || "").trim() || currentTag !== "all" || currentCat !== "all" || globalSearchMode) {
        resetAllFilters();
      }
    }
  });

  // SEP-1865 ResizeObserver -> ui/notifications/size-changed
  let lastSizeW = 0;
  let lastSizeH = 0;
  let resizeRaf = 0;
  function emitSizeChanged() {
    resizeRaf = 0;
    const rect = $shell ? $shell.getBoundingClientRect() : { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight };
    const w = Math.ceil(Math.max(rect.width, document.documentElement.scrollWidth || 0));
    const h = Math.ceil(Math.max(rect.height, document.documentElement.scrollHeight || 0));
    if (w > 0 && h > 0 && (w !== lastSizeW || h !== lastSizeH)) {
      lastSizeW = w;
      lastSizeH = h;
      send({
        jsonrpc: "2.0",
        method: "ui/notifications/size-changed",
        params: { width: w, height: h },
      });
    }
  }
  if (typeof ResizeObserver === "function" && $shell) {
    const ro = new ResizeObserver(() => {
      if (!resizeRaf) resizeRaf = requestAnimationFrame(emitSizeChanged);
    });
    ro.observe($shell);
  }

  // Full SEP-1865 host message handler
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
    } else if (msg.method === "ui/notifications/tool-input" || msg.method === "ui/notifications/tool-input-partial") {
      toolInputReceived = true;
      if (fallbackTimer) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      const args = msg.params && msg.params.arguments;
      if (args && typeof args === "object") {
        if (args.surface) {
          currentSurface = args.surface;
          setActiveTabUi(currentSurface);
        }
        if (args.count) {
          currentCount = Number.parseInt(args.count, 10) || currentCount;
          $count.value = String(currentCount);
        }
      }
    } else if (msg.method === "ui/notifications/tool-result") {
      if (fallbackTimer) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      const sc = msg.params && msg.params.structuredContent;
      if (sc) applyPayload(sc);
    } else if (msg.method === "ui/notifications/tool-cancelled") {
      if (fallbackTimer) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      if (!initialLoaded) {
        const reason = (msg.params && msg.params.reason) || "工具调用已取消";
        showBanner(reason, {
          tone: "warning",
          retryLabel: "重新加载",
          onRetry: () => void loadSurface(currentSurface, currentCount, false),
        });
        $list.innerHTML =
          '<div class="empty"><span>' +
          escHtml(reason) +
          '</span><button type="button" data-retry-load="1">重新加载</button></div>';
        bindListInteractions($list);
      }
    } else if (msg.method === "ping" && msg.id !== undefined) {
      send({ jsonrpc: "2.0", id: msg.id, result: {} });
    }
  });

  async function init() {
    try {
      const res = await rpc("ui/initialize", {
        protocolVersion: PROTOCOL_VERSION,
        appInfo: { name: "antigravity-changelog-cn", version: APP_VERSION },
        appCapabilities: {},
      });
      hostInitialized = true;
      if (res && res.hostCapabilities && typeof res.hostCapabilities === "object") {
        hostCapabilities = res.hostCapabilities;
      }
      if (res && res.hostContext) {
        applyHostContext(res.hostContext);
      }
      send({ jsonrpc: "2.0", method: "ui/notifications/initialized", params: {} });
      emitSizeChanged();
      if (currentPayload) renderList();
      if (currentDiffData && $rangeDiffBody.classList.contains("open")) {
        renderRangeDiffResult(currentDiffData);
      }
    } catch {
      // Ignore if opened standalone
    }
    // Suppress duplicate 180ms load if host already sent tool-input or tool-result
    if (!initialLoaded && !toolInputReceived) {
      fallbackTimer = setTimeout(() => {
        fallbackTimer = null;
        if (!initialLoaded && !toolInputReceived) {
          void loadSurface(currentSurface, currentCount, false);
        }
      }, 180);
    }
  }

  void init();
})();
</script>
</body>
</html>
`;
}
