import { execFile } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CHANGELOG_MD_URL = 'https://antigravity.google/docs/changelog.md';
export const RELEASES_JSON_URL = 'https://antigravity.google/api/releases.json';
export const CHANGELOG_WEB_BASE = 'https://antigravity.google/docs/changelog';
export const SITE_ORIGIN = 'https://antigravity.google';
export const TRANSLATE_URL =
  'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t';
export const MYMEMORY_URL = 'https://api.mymemory.translated.net/get';

export const MAX_RELEASES_PER_PUSH = 5;
export const PENDING_DOC_COOLDOWN_MS = 30 * 60 * 1000;
export const NETWORK_RETRY_COOLDOWN_MS = 5 * 60 * 1000;
export const MODEL_CHECK_INTERVAL_MS = 2 * 60 * 60 * 1000;
export const MAX_PENDING_ATTEMPTS = 12;
export const MAX_STATE_EVENTS = 50;

export const SURFACE_LABELS = {
  hub: '桌面端 App',
  cli: 'CLI',
  ide: 'IDE',
  sdk: 'SDK',
  models: '新模型',
};

export function getStateDir() {
  if (process.env.AGY_CHANGELOG_STATE_DIR) {
    return process.env.AGY_CHANGELOG_STATE_DIR;
  }
  if (process.platform === 'win32') {
    const localAppData =
      process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, 'antigravity-changelog-cn');
  }
  return path.join(os.homedir(), '.cache', 'antigravity-changelog-cn');
}

export const DEFAULT_SETTINGS = {
  autoPopup: true,
  modelAlerts: true,
  defaultMode: 'zh',
  autoCloseSeconds: 60,
  preUpdateNotice: false,
};

export function getStateFilePath() {
  return path.join(getStateDir(), 'state.json');
}

export function getSettingsPath() {
  return path.join(getStateDir(), 'settings.json');
}

export function getDocsCachePath() {
  return path.join(getStateDir(), 'docs-cache.json');
}

export function getPopupDataPath() {
  return path.join(getStateDir(), 'latest-popup.json');
}

export function getZhCachePath() {
  return path.join(getStateDir(), 'zh-cache.json');
}

export function getOfficialZhBundlePath() {
  return path.join(getStateDir(), 'official-zh-releases.json');
}

export function getThemeSnapshotPath() {
  return path.join(getStateDir(), 'theme-snapshot.json');
}

function sleepSync(ms) {
  try {
    const sab = new SharedArrayBuffer(4);
    const view = new Int32Array(sab);
    Atomics.wait(view, 0, 0, ms);
  } catch {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      // spin fallback
    }
  }
}

export function writeFileAtomic(filePath, content) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const rand = Math.random().toString(36).slice(2, 8);
  const tmp = `${filePath}.${process.pid}.${Date.now()}.${rand}.tmp`;
  fs.writeFileSync(tmp, content, 'utf8');

  let lastErr = null;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      fs.renameSync(tmp, filePath);
      return;
    } catch (err) {
      lastErr = err;
      const code = err?.code;
      if (
        (code === 'EPERM' || code === 'EACCES' || code === 'EBUSY') &&
        attempt < 5
      ) {
        sleepSync(20 * (attempt + 1));
        continue;
      }
      break;
    }
  }

  try {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  } catch {
    // ignore cleanup failure
  }
  throw lastErr;
}

export function writeJsonAtomic(filePath, data, { indent = 2 } = {}) {
  const body =
    indent > 0 ? JSON.stringify(data, null, indent) + '\n' : JSON.stringify(data);
  writeFileAtomic(filePath, body);
}

function execFileAsync(bin, args, opts = {}) {
  const { input, timeout = 8000, maxBuffer = 16 * 1024 * 1024, env } = opts;
  return new Promise((resolve, reject) => {
    const child = execFile(
      bin,
      args,
      {
        encoding: 'utf8',
        maxBuffer,
        timeout,
        windowsHide: true,
        env: env || process.env,
      },
      (err, stdout, stderr) => {
        if (err) {
          err.stdout = stdout;
          err.stderr = stderr;
          reject(err);
          return;
        }
        resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
      },
    );
    if (input !== undefined && input !== null) {
      try {
        child.stdin?.end(String(input), 'utf8');
      } catch {
        // ignore stdin close errors
      }
    } else {
      try {
        child.stdin?.end();
      } catch {
        // ignore
      }
    }
  });
}

const NAMED_HTML_ENTITIES = {
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  bull: '•',
  copy: '©',
  reg: '®',
  trade: '™',
  times: '×',
  rarr: '→',
  larr: '←',
  middot: '·',
};

function isSafeDecodedCodePoint(cp) {
  if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10ffff) return false;
  if (cp >= 0xd800 && cp <= 0xdfff) return false;
  if (cp < 0x20 && cp !== 0x09 && cp !== 0x0a && cp !== 0x0d) return false;
  if (cp === 0x7f) return false;
  return true;
}

function decodeHtmlEntities(text) {
  return String(text || '')
    .replace(/&#x([0-9a-fA-F]+);/gi, (m, hex) => {
      const cp = Number.parseInt(hex, 16);
      if (!isSafeDecodedCodePoint(cp)) return '';
      try {
        return String.fromCodePoint(cp);
      } catch {
        return m;
      }
    })
    .replace(/&#(\d+);/g, (m, dec) => {
      const cp = Number.parseInt(dec, 10);
      if (!isSafeDecodedCodePoint(cp)) return '';
      try {
        return String.fromCodePoint(cp);
      } catch {
        return m;
      }
    })
    .replace(/&([a-zA-Z]+);/g, (m, name) => {
      const lower = name.toLowerCase();
      if (lower === 'amp') return m; // decode &amp; last to avoid double-unescaping
      return Object.prototype.hasOwnProperty.call(NAMED_HTML_ENTITIES, lower)
        ? NAMED_HTML_ENTITIES[lower]
        : m;
    })
    .replace(/&amp;/g, '&');
}

export function cleanOfficialHtml(raw) {
  if (!raw) return '';
  const stripped = String(raw)
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
    .replace(/<(?:strong|b)[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, '$1')
    .replace(/<a[^>]*>([\s\S]*?)<\/a>/gi, '$1')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return decodeHtmlEntities(stripped)
    .replace(/\s+([，。、：；！？）】])/g, '$1')
    .trim();
}

let memoryOfficialZh = { chunk: '', releases: null, checkedAt: 0, fetchedAt: '' };
let officialZhInFlight = null;
const OFFICIAL_ZH_CHECK_TTL_MS = 10 * 60 * 1000;

function extractJsStringLiteralAt(src, startIdx) {
  let i = startIdx;
  while (i < src.length && /\s/.test(src[i])) i++;
  const quote = src[i];
  if (quote !== "'" && quote !== '"' && quote !== '`') return null;
  i++;

  let decoded = '';
  while (i < src.length) {
    const ch = src[i];
    if (ch === quote) {
      return { value: decoded, endIdx: i + 1 };
    }
    if (ch === '\\') {
      i++;
      if (i >= src.length) return null;
      const esc = src[i];
      if (esc === 'n') decoded += '\n';
      else if (esc === 'r') decoded += '\r';
      else if (esc === 't') decoded += '\t';
      else if (esc === 'b') decoded += '\b';
      else if (esc === 'f') decoded += '\f';
      else if (esc === 'v') decoded += '\v';
      else if (esc === '0') decoded += '\0';
      else if (esc === 'u') {
        if (src[i + 1] === '{') {
          const close = src.indexOf('}', i + 2);
          if (close < 0) return null;
          const hex = src.slice(i + 2, close);
          if (!/^[0-9a-fA-F]{1,6}$/.test(hex)) return null;
          const cp = Number.parseInt(hex, 16);
          if (cp > 0x10ffff) return null;
          decoded += String.fromCodePoint(cp);
          i = close;
        } else {
          const hex = src.slice(i + 1, i + 5);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) return null;
          decoded += String.fromCharCode(Number.parseInt(hex, 16));
          i += 4;
        }
      } else if (esc === 'x') {
        const hex = src.slice(i + 1, i + 3);
        if (!/^[0-9a-fA-F]{2}$/.test(hex)) return null;
        decoded += String.fromCharCode(Number.parseInt(hex, 16));
        i += 2;
      } else {
        decoded += esc;
      }
      i++;
      continue;
    }
    decoded += ch;
    i++;
  }
  return null;
}

function scoreParsedReleasesCandidate(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return -1;
  const target =
    obj.releases && typeof obj.releases === 'object' && !Array.isArray(obj.releases)
      ? obj.releases
      : obj;
  const keys = Object.keys(target);
  if (keys.length === 0) return 0;
  let releaseKeyHits = 0;
  for (const k of keys) {
    if (/^(?:hub|cli|ide|sdk|models)\//i.test(k)) releaseKeyHits++;
  }
  return releaseKeyHits * 1000 + keys.length;
}

// Pure static parser for Vite JSON.parse('...') / JSON.parse(`...`) data modules — zero eval/vm execution!
// Tolerates multiple JSON.parse(...) occurrences and picks the best releases dictionary candidate.
export function parseViteJsonModule(jsSource) {
  const src = String(jsSource || '');
  const marker = 'JSON.parse(';
  let searchFrom = 0;
  let best = null;
  let bestScore = -1;

  while (searchFrom < src.length) {
    const idx = src.indexOf(marker, searchFrom);
    if (idx < 0) break;
    searchFrom = idx + marker.length;

    const extracted = extractJsStringLiteralAt(src, searchFrom);
    if (!extracted) continue;
    searchFrom = extracted.endIdx;

    try {
      const parsed = JSON.parse(extracted.value);
      const score = scoreParsedReleasesCandidate(parsed);
      if (score > bestScore) {
        bestScore = score;
        best = parsed;
      }
    } catch {
      // ignore invalid/non-JSON fragment and continue scanning
    }
  }
  return best;
}

function readOfficialZhDiskCache() {
  try {
    const file = getOfficialZhBundlePath();
    if (!fs.existsSync(file)) return null;
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (j && j.releases && typeof j.releases === 'object') return j;
  } catch {
    // ignore
  }
  return null;
}

export function getOfficialZhStatus() {
  if (memoryOfficialZh.chunk) {
    return {
      chunk: memoryOfficialZh.chunk,
      fetchedAt: memoryOfficialZh.fetchedAt || null,
    };
  }
  const disk = readOfficialZhDiskCache();
  return {
    chunk: disk?.chunk || null,
    fetchedAt: disk?.fetchedAt || null,
  };
}

export async function fetchOfficialZhReleasesBundle(
  exePath = '',
  { forceRefresh = false, skipNetwork = false } = {},
) {
  const now = Date.now();
  if (
    !forceRefresh &&
    memoryOfficialZh.releases &&
    (skipNetwork || now - memoryOfficialZh.checkedAt < OFFICIAL_ZH_CHECK_TTL_MS)
  ) {
    return memoryOfficialZh.releases;
  }

  const disk = readOfficialZhDiskCache();
  if (skipNetwork) {
    if (disk?.releases) {
      memoryOfficialZh = {
        chunk: disk.chunk || '',
        releases: disk.releases,
        checkedAt: now,
        fetchedAt: disk.fetchedAt || '',
      };
      return disk.releases;
    }
    return memoryOfficialZh.releases || null;
  }

  // Process-wide in-flight deduplication so concurrent surface translations share one bundle fetch
  if (!forceRefresh && officialZhInFlight) {
    return officialZhInFlight;
  }

  const runFetch = (async () => {
    try {
      // 1. Discover current Vite chunk hashes dynamically from official changelog HTML -> bootstrap -> runtime
      const page = await fetchText(CHANGELOG_WEB_BASE, exePath, {
        timeoutSec: 10,
        forceResetProxy: forceRefresh,
      });
      if (!page.ok) {
        return disk?.releases || memoryOfficialZh.releases || null;
      }
      const bootMatch = page.text.match(
        /\/_astro\/SharedHeadBootstrap[^"'\\\s]+\.js/,
      );
      if (!bootMatch) {
        return disk?.releases || memoryOfficialZh.releases || null;
      }

      const boot = await fetchText(`${SITE_ORIGIN}${bootMatch[0]}`, exePath, {
        timeoutSec: 10,
      });
      if (!boot.ok) {
        return disk?.releases || memoryOfficialZh.releases || null;
      }
      const rtMatch = boot.text.match(/\.\/(runtime\.[A-Za-z0-9_-]+\.js)/);
      if (!rtMatch) {
        return disk?.releases || memoryOfficialZh.releases || null;
      }

      const rt = await fetchText(`${SITE_ORIGIN}/_astro/${rtMatch[1]}`, exePath, {
        timeoutSec: 10,
      });
      if (!rt.ok) {
        return disk?.releases || memoryOfficialZh.releases || null;
      }
      const zhMatch = rt.text.match(
        /locales\/zh-CN\/releases\.json[^\n]{0,120}?\.\/(releases\.[A-Za-z0-9_-]+\.js)/,
      );
      if (!zhMatch) {
        return disk?.releases || memoryOfficialZh.releases || null;
      }

      const chunkName = zhMatch[1];
      // Chunk hash unchanged -> zero-download cache hit!
      if (!forceRefresh && disk && disk.chunk === chunkName && disk.releases) {
        memoryOfficialZh = {
          chunk: chunkName,
          releases: disk.releases,
          checkedAt: Date.now(),
          fetchedAt: disk.fetchedAt || '',
        };
        return disk.releases;
      }

      // Download the official Google zh-CN releases dictionary (compressed ~500 KB)
      const bundleRes = await fetchText(`${SITE_ORIGIN}/_astro/${chunkName}`, exePath, {
        timeoutSec: 20,
      });
      if (!bundleRes.ok) {
        return disk?.releases || memoryOfficialZh.releases || null;
      }

      // Parse the Vite JSON.parse('...') data module statically without vm/eval
      const parsedBundle = parseViteJsonModule(bundleRes.text);
      const releasesMap =
        parsedBundle && typeof parsedBundle === 'object'
          ? parsedBundle.releases && typeof parsedBundle.releases === 'object'
            ? parsedBundle.releases
            : parsedBundle
          : null;
      if (!releasesMap || typeof releasesMap !== 'object') {
        return disk?.releases || memoryOfficialZh.releases || null;
      }

      const fetchedAt = new Date().toISOString();
      // Persist on disk keyed by Vite chunk hash
      try {
        writeJsonAtomic(
          getOfficialZhBundlePath(),
          {
            chunk: chunkName,
            fetchedAt,
            releases: releasesMap,
          },
          { indent: 0 },
        );
      } catch {
        // ignore cache write failure
      }

      memoryOfficialZh = {
        chunk: chunkName,
        releases: releasesMap,
        checkedAt: Date.now(),
        fetchedAt,
      };
      return releasesMap;
    } catch {
      return disk?.releases || memoryOfficialZh.releases || null;
    }
  })();

  const tracked = runFetch.finally(() => {
    if (officialZhInFlight === tracked) officialZhInFlight = null;
  });
  officialZhInFlight = tracked;
  return tracked;
}

export function readZhCache() {
  try {
    const file = getZhCachePath();
    if (!fs.existsSync(file)) return {};
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

export function writeZhCache(cache) {
  try {
    writeJsonAtomic(getZhCachePath(), cache, { indent: 2 });
  } catch {
    // ignore cache write failures
  }
}

export function readState() {
  const file = getStateFilePath();
  try {
    if (!fs.existsSync(file)) return {};
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writeState(state) {
  writeJsonAtomic(getStateFilePath(), state, { indent: 2 });
}

export function appendStateEvent(state = {}, event = {}) {
  const prev = Array.isArray(state?.events) ? state.events : [];
  const entry = {
    at: event.at || new Date().toISOString(),
    type: String(event.type || 'info'),
    summary: String(event.summary || '').trim(),
  };
  if (event.fromVersion) entry.fromVersion = String(event.fromVersion);
  if (event.toVersion) entry.toVersion = String(event.toVersion);
  if (event.status) entry.status = String(event.status);
  if (Array.isArray(event.modelIds) && event.modelIds.length > 0) {
    entry.modelIds = event.modelIds.map(String);
  }
  const nextEvents = [entry, ...prev].slice(0, MAX_STATE_EVENTS);
  return {
    ...(state && typeof state === 'object' ? state : {}),
    events: nextEvents,
  };
}

export function recordStateEvent(event = {}) {
  try {
    const next = appendStateEvent(readState(), event);
    writeState(next);
    return next.events;
  } catch {
    return [];
  }
}

export function getRecentEvents(limit = 15) {
  const safeLimit = Math.max(1, Math.min(MAX_STATE_EVENTS, Number(limit) || 15));
  const events = readState()?.events;
  return Array.isArray(events) ? events.slice(0, safeLimit) : [];
}

export function sanitizeSettings(raw = {}) {
  const mode = ['zh', 'bi', 'en'].includes(raw.defaultMode)
    ? raw.defaultMode
    : DEFAULT_SETTINGS.defaultMode;
  const rawSec = Number.parseInt(
    String(raw.autoCloseSeconds ?? DEFAULT_SETTINGS.autoCloseSeconds),
    10,
  );
  const autoCloseSeconds = Number.isFinite(rawSec)
    ? Math.max(0, Math.min(300, rawSec))
    : DEFAULT_SETTINGS.autoCloseSeconds;
  return {
    autoPopup:
      typeof raw.autoPopup === 'boolean'
        ? raw.autoPopup
        : DEFAULT_SETTINGS.autoPopup,
    modelAlerts:
      typeof raw.modelAlerts === 'boolean'
        ? raw.modelAlerts
        : DEFAULT_SETTINGS.modelAlerts,
    defaultMode: mode,
    autoCloseSeconds,
    preUpdateNotice:
      typeof raw.preUpdateNotice === 'boolean'
        ? raw.preUpdateNotice
        : DEFAULT_SETTINGS.preUpdateNotice,
  };
}

export function readSettings() {
  const file = getSettingsPath();
  try {
    if (!fs.existsSync(file)) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return sanitizeSettings(parsed);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function writeSettings(patch = {}) {
  const merged = sanitizeSettings({ ...readSettings(), ...patch });
  writeJsonAtomic(getSettingsPath(), merged, { indent: 2 });
  return merged;
}

export function readDocsCache() {
  try {
    const file = getDocsCachePath();
    if (!fs.existsSync(file)) return {};
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writeDocsCache(patch = {}) {
  try {
    const next = { ...readDocsCache(), ...patch };
    writeJsonAtomic(getDocsCachePath(), next, { indent: 0 });
  } catch {
    // ignore disk cache failures
  }
}

let cachedProxyCandidates = null;
let lastSavedWorkingProxy = '';
let preferredProxy = undefined;
let googleTrippedUntil = 0;
let myMemoryTrippedUntil = 0;

export function resetProxyCache() {
  cachedProxyCandidates = null;
  preferredProxy = undefined;
}

export function getActiveProxyInfo() {
  if (preferredProxy === null) return 'direct/env';
  if (typeof preferredProxy === 'string' && preferredProxy) return preferredProxy;
  const envProxy =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    '';
  if (envProxy) return 'direct/env';
  const remembered = readState()?.lastWorkingProxy;
  if (typeof remembered === 'string' && remembered) return remembered;
  return null;
}

export function clearAllCaches() {
  resetProxyCache();
  lastSavedWorkingProxy = '';
  memoryOfficialZh = { chunk: '', releases: null, checkedAt: 0, fetchedAt: '' };
  officialZhInFlight = null;
  googleTrippedUntil = 0;
  myMemoryTrippedUntil = 0;

  const targets = [
    ['docs-cache.json', getDocsCachePath()],
    ['zh-cache.json', getZhCachePath()],
    ['official-zh-releases.json', getOfficialZhBundlePath()],
  ];
  const clearedFiles = [];
  for (const [label, full] of targets) {
    try {
      if (fs.existsSync(full)) {
        fs.unlinkSync(full);
        clearedFiles.push(label);
      }
    } catch {
      // ignore unlink error
    }
  }
  recordStateEvent({
    type: 'cache_clear',
    summary:
      clearedFiles.length > 0
        ? `已清理缓存并重置代理探测（${clearedFiles.join(', ')}）`
        : '已重置内存缓存与代理探测状态',
  });
  return { clearedFiles };
}

export async function getScheduledTaskStatus(
  taskName = 'AntigravityChangelogPopup',
) {
  if (process.platform !== 'win32') {
    return { supported: false, exists: false, enabled: false, state: 'unsupported' };
  }
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(taskName || ''))) {
    return { supported: true, exists: false, enabled: false, state: 'Invalid' };
  }
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        '$t = Get-ScheduledTask -TaskName $env:AGY_TASK_NAME -ErrorAction SilentlyContinue; if ($t) { [string]$t.State } else { "Missing" }',
      ],
      {
        timeout: 4000,
        env: { ...process.env, AGY_TASK_NAME: String(taskName) },
      },
    );
    const out = stdout.trim();
    if (!out || out === 'Missing') {
      return { supported: true, exists: false, enabled: false, state: 'Missing' };
    }
    return {
      supported: true,
      exists: true,
      enabled: out !== 'Disabled',
      state: out,
    };
  } catch {
    return { supported: true, exists: false, enabled: false, state: 'Unknown' };
  }
}

export async function setScheduledTaskEnabled(
  enabled,
  taskName = 'AntigravityChangelogPopup',
) {
  if (process.platform !== 'win32') {
    return { ok: false, error: '仅支持 Windows 计划任务' };
  }
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(taskName || ''))) {
    return { ok: false, error: '无效的计划任务名称' };
  }
  try {
    await execFileAsync(
      'schtasks.exe',
      ['/Change', '/TN', taskName, enabled ? '/ENABLE' : '/DISABLE'],
      { timeout: 4000 },
    );
    return { ok: true, task: await getScheduledTaskStatus(taskName) };
  } catch (err) {
    return {
      ok: false,
      error: String(err?.stderr || err?.message || err).trim(),
      task: await getScheduledTaskStatus(taskName),
    };
  }
}

export function normalizeVersion(raw) {
  if (!raw) return '';
  const cleaned = String(raw).trim().replace(/^v/i, '');
  const match = cleaned.match(/(\d+(?:\.\d+){1,3})/);
  if (!match) return '';
  const parts = match[1].split('.');
  if (parts.length === 4 && parts[3] === '0') {
    parts.pop();
  }
  return parts.join('.');
}

export function compareVersions(a, b) {
  const pa = normalizeVersion(a)
    .split('.')
    .filter(Boolean)
    .map((n) => Number.parseInt(n, 10) || 0);
  const pb = normalizeVersion(b)
    .split('.')
    .filter(Boolean)
    .map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va !== vb) return va > vb ? 1 : -1;
  }
  return 0;
}

export function findLocalAntigravityExe() {
  // When explicitly overridden via env var (e.g. custom install or test isolation),
  // strictly respect that path and never silently fall back to host default paths.
  if (process.env.ANTIGRAVITY_EXE_PATH) {
    try {
      return fs.existsSync(process.env.ANTIGRAVITY_EXE_PATH)
        ? process.env.ANTIGRAVITY_EXE_PATH
        : '';
    } catch {
      return '';
    }
  }
  const candidates = [];
  if (process.platform === 'win32') {
    const localAppData =
      process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
    candidates.push(
      path.join(localAppData, 'Programs', 'antigravity', 'Antigravity.exe'),
      path.join(localAppData, 'Programs', 'Antigravity', 'Antigravity.exe'),
      path.join(programFiles, 'Antigravity', 'Antigravity.exe'),
    );
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Antigravity.app/Contents/Info.plist');
  }

  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch {
      // ignore
    }
  }
  return '';
}

export function getExeStat(exePath) {
  if (!exePath) return null;
  try {
    const st = fs.statSync(exePath);
    return { mtimeMs: Math.trunc(st.mtimeMs), size: st.size };
  } catch {
    return null;
  }
}

export async function isAntigravityRunning() {
  if (process.platform !== 'win32') return true;
  try {
    const { stdout } = await execFileAsync(
      'tasklist.exe',
      ['/FI', 'IMAGENAME eq Antigravity.exe', '/NH'],
      { timeout: 3000 },
    );
    return /Antigravity\.exe/i.test(stdout);
  } catch {
    return false;
  }
}

export async function readLocalAppVersion(exePath) {
  if (!exePath) return '';
  if (process.platform === 'win32') {
    try {
      const ps =
        '$v = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($env:AGY_TARGET_EXE); if ($v.FileVersion) { $v.FileVersion } else { $v.ProductVersion }';
      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', ps],
        {
          timeout: 6000,
          env: { ...process.env, AGY_TARGET_EXE: exePath },
        },
      );
      return normalizeVersion(stdout);
    } catch {
      return '';
    }
  }
  if (process.platform === 'darwin' && exePath.endsWith('Info.plist')) {
    try {
      const xml = fs.readFileSync(exePath, 'utf8');
      const m = xml.match(
        /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/,
      );
      return m ? normalizeVersion(m[1]) : '';
    } catch {
      return '';
    }
  }
  return '';
}

function readAntigravityProxyConfig(exePath) {
  if (!exePath || process.platform !== 'win32') return '';
  try {
    const cfgPath = path.join(path.dirname(exePath), 'config.json');
    if (!fs.existsSync(cfgPath)) return '';
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    const p = cfg?.proxy;
    if (!p?.host || !p?.port) return '';
    const rawType = String(p.type || 'http').toLowerCase();
    const scheme = rawType.startsWith('socks5')
      ? 'socks5h'
      : rawType.startsWith('socks')
        ? 'socks4a'
        : 'http';
    const auth =
      p.username && p.password
        ? `${encodeURIComponent(p.username)}:${encodeURIComponent(p.password)}@`
        : '';
    return `${scheme}://${auth}${p.host}:${p.port}`;
  } catch {
    return '';
  }
}

export function parseWindowsProxyRegistryOutput(regText) {
  const src = String(regText || '');
  const enableMatch = src.match(/ProxyEnable\s+REG_DWORD\s+(0x[0-9a-f]+|\d+)/i);
  if (!enableMatch) return '';
  const enabledVal = enableMatch[1].toLowerCase().startsWith('0x')
    ? Number.parseInt(enableMatch[1], 16)
    : Number.parseInt(enableMatch[1], 10);
  if (enabledVal !== 1) return '';

  const serverMatch = src.match(/ProxyServer\s+REG_SZ\s+([^\r\n]+)/i);
  if (!serverMatch) return '';
  let server = serverMatch[1].trim();
  if (!server) return '';
  if (server.includes('=')) {
    const pairs = Object.fromEntries(
      server
        .split(';')
        .map((s) => s.trim().split('='))
        .filter((kv) => kv.length === 2)
        .map(([k, v]) => [k.toLowerCase(), v.trim()]),
    );
    server = pairs.https || pairs.http || '';
  }
  if (!server) return '';
  return /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(server)
    ? server
    : `http://${server}`;
}

export async function readWindowsProxyServer({ queryRegistry } = {}) {
  if (!queryRegistry && process.platform !== 'win32') return '';
  try {
    const regKey =
      'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
    if (typeof queryRegistry === 'function') {
      const out = await queryRegistry(regKey);
      return parseWindowsProxyRegistryOutput(out);
    }
    const { stdout } = await execFileAsync('reg.exe', ['query', regKey], {
      timeout: 2500,
    });
    return parseWindowsProxyRegistryOutput(stdout);
  } catch {
    return '';
  }
}

async function getProxyCandidates(exePath = '') {
  if (cachedProxyCandidates) return cachedProxyCandidates;
  const list = [];
  // Prefer configured local proxy FIRST (avoids 5s direct-connection timeouts in Task Scheduler!)
  const envProxy =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    '';
  if (envProxy) list.push(null); // curl natively reads env proxy
  const agp = readAntigravityProxyConfig(exePath);
  if (agp && !list.includes(agp)) list.push(agp);
  const win = await readWindowsProxyServer();
  if (win && !list.includes(win)) list.push(win);
  // Fallback memory: last working proxy survives even if an update wipes config.json
  const remembered = readState()?.lastWorkingProxy;
  if (typeof remembered === 'string' && remembered && !list.includes(remembered)) {
    list.push(remembered);
  }
  if (!list.includes(null)) list.push(null); // direct fallback last
  cachedProxyCandidates = list;
  return list;
}

function rememberWorkingProxy(proxy) {
  // Never persist proxy URLs containing embedded credentials (user:pass@host)
  if (!proxy || proxy.includes('@') || proxy === lastSavedWorkingProxy) return;
  try {
    const st = readState();
    if (st.lastWorkingProxy === proxy) {
      lastSavedWorkingProxy = proxy;
      return;
    }
    writeState({ ...st, lastWorkingProxy: proxy });
    lastSavedWorkingProxy = proxy;
  } catch {
    // ignore
  }
}

export async function fetchText(
  url,
  exePath = '',
  {
    postForm = null,
    preferDirect = false,
    timeoutSec = 8,
    forceResetProxy = false,
  } = {},
) {
  if (forceResetProxy) {
    resetProxyCache();
  }
  const curlBin = process.platform === 'win32' ? 'curl.exe' : 'curl';
  let candidates = [...(await getProxyCandidates(exePath))];
  if (preferDirect) {
    candidates = [null, ...candidates.filter((c) => c !== null)];
  } else if (preferredProxy !== undefined) {
    candidates = [
      preferredProxy,
      ...candidates.filter((c) => c !== preferredProxy),
    ];
  }

  let lastError = null;
  let lastHttpCode = 0;
  for (const proxy of candidates) {
    const args = [
      '-sSL',
      '--connect-timeout',
      '3',
      '--max-time',
      String(timeoutSec),
      '--compressed',
      '-w',
      '\n__AGY_HTTP_STATUS__:%{http_code}',
    ];
    if (proxy) args.push('--proxy', proxy);
    let stdinData = undefined;
    if (postForm !== null) {
      args.push('-X', 'POST', '--data-urlencode', 'q@-');
      stdinData = postForm;
    }
    args.push(url);
    try {
      const { stdout: raw } = await execFileAsync(curlBin, args, {
        input: stdinData,
        maxBuffer: 16 * 1024 * 1024,
        timeout: (timeoutSec + 2) * 1000,
      });
      const markerIdx = raw.lastIndexOf('\n__AGY_HTTP_STATUS__:');
      const httpCode =
        markerIdx >= 0
          ? Number.parseInt(raw.slice(markerIdx + 21).trim(), 10) || 0
          : 200;
      const text = markerIdx >= 0 ? raw.slice(0, markerIdx) : raw;
      lastHttpCode = httpCode;

      if (httpCode >= 200 && httpCode < 300 && text.length > 0) {
        if (!preferDirect) {
          preferredProxy = proxy;
          if (proxy) rememberWorkingProxy(proxy);
        }
        return { ok: true, status: httpCode, text, proxy: proxy || 'direct/env' };
      }
      // HTTP 429 / 4xx came from the remote server through a working network route — don't waste retries on same egress IP!
      if (httpCode === 429 || (httpCode >= 400 && httpCode < 500)) {
        return {
          ok: false,
          status: httpCode,
          error: `HTTP ${httpCode}`,
        };
      }
      lastError = new Error(`HTTP ${httpCode}`);
    } catch (err) {
      lastError = err;
    }
  }
  return {
    ok: false,
    status: lastHttpCode,
    error: lastError ? String(lastError.message || lastError) : 'fetch failed',
  };
}

const SECTION_HEADINGS = {
  hub: { heading: 'Antigravity App', tab: 'hub', anchorPrefix: 'rel-hub-' },
  app: { heading: 'Antigravity App', tab: 'hub', anchorPrefix: 'rel-hub-' },
  cli: { heading: 'Antigravity CLI', tab: 'cli', anchorPrefix: 'rel-cli-' },
  ide: { heading: 'Antigravity IDE', tab: 'ide', anchorPrefix: 'rel-ide-' },
  sdk: { heading: 'Antigravity SDK', tab: 'sdk', anchorPrefix: 'rel-sdk-' },
};

export function parseChangelogSection(markdown, surface = 'hub') {
  const spec = SECTION_HEADINGS[surface] || SECTION_HEADINGS.hub;
  const lines = String(markdown || '').split(/\r?\n/);

  let startIdx = -1;
  let endIdx = lines.length;
  const targetHeader = `## ${spec.heading}`.toLowerCase();

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (startIdx === -1) {
      if (trimmed.toLowerCase() === targetHeader) startIdx = i + 1;
    } else if (/^##\s+/.test(trimmed)) {
      endIdx = i;
      break;
    }
  }

  if (startIdx === -1) return [];

  const sectionLines = lines.slice(startIdx, endIdx);
  const releases = [];
  // Supports 2/3/4-part versions, both linked ([v2.42.0.1](#...)) and unlinked (v2.42.0.1 / 2.42.0.1)
  const versionHeaderRe =
    /^###\s+(?:\[(?:v|version\s+)?(\d+(?:\.\d+){1,3})\]\([^)]*\)|(?:v|version\s+)?(\d+(?:\.\d+){1,3})(?:\s*(?:[-–—:(].*)?)?)\s*$/i;

  let current = null;
  for (const line of sectionLines) {
    const m = line.match(versionHeaderRe);
    if (m) {
      if (current) releases.push(finalizeRelease(current, spec));
      current = { version: normalizeVersion(m[1] || m[2]), lines: [] };
      continue;
    }
    if (current) current.lines.push(line);
  }
  if (current) releases.push(finalizeRelease(current, spec));
  return releases;
}

function finalizeRelease(raw, spec) {
  const cleanedLines = [];
  let date = '';
  let headline = '';
  const summaryLines = [];
  const improvements = [];
  const fixes = [];
  const patches = [];
  let bucket = 'summary';

  const getActiveList = () => {
    if (bucket === 'improvements') return improvements;
    if (bucket === 'fixes') return fixes;
    if (bucket === 'patches') return patches;
    return null;
  };

  for (const line of raw.lines) {
    const trimmed = line.trim();
    const isIndented = /^(?:\s{2,}|\t)/.test(line);
    if (trimmed === '---') continue;
    if (trimmed === 'Latest' && !date && !headline) continue;

    if (
      !date &&
      /^(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4}$/i.test(
        trimmed,
      )
    ) {
      date = trimmed;
      cleanedLines.push(line);
      continue;
    }

    if (/^(?:\*\*|####\s+)Improvements:?(?:\*\*)?$/i.test(trimmed)) {
      cleanedLines.push(line);
      bucket = 'improvements';
      continue;
    }
    if (/^(?:\*\*|####\s+)Fixes:?(?:\*\*)?$/i.test(trimmed)) {
      cleanedLines.push(line);
      bucket = 'fixes';
      continue;
    }
    if (/^(?:\*\*|####\s+)Patches:?(?:\*\*)?$/i.test(trimmed)) {
      cleanedLines.push(line);
      bucket = 'patches';
      continue;
    }

    if (!headline && bucket === 'summary' && /^#{3,4}\s+/.test(trimmed)) {
      headline = trimmed.replace(/^#{3,4}\s+/, '').trim();
      cleanedLines.push(line);
      continue;
    }

    if (
      !headline &&
      bucket === 'summary' &&
      /^\*\*[^*\r\n]+\*\*$/.test(trimmed)
    ) {
      headline = trimmed.slice(2, -2).trim();
      cleanedLines.push(line);
      continue;
    }

    cleanedLines.push(line);

    if (/^[\*\-]\s+/.test(trimmed)) {
      const item = trimmed.replace(/^[\*\-]\s+/, '').trim();
      const activeList = getActiveList();
      if (activeList) {
        if (isIndented && activeList.length > 0) {
          activeList[activeList.length - 1] = `${activeList[activeList.length - 1]}; ${item}`;
        } else {
          activeList.push(item);
        }
      } else {
        summaryLines.push(item);
      }
    } else if (trimmed) {
      const activeList = getActiveList();
      if (activeList && isIndented && activeList.length > 0) {
        activeList[activeList.length - 1] = `${activeList[activeList.length - 1]} ${trimmed}`;
      } else if (bucket === 'summary') {
        summaryLines.push(trimmed);
      }
    }
  }

  return {
    version: raw.version,
    date,
    headline,
    summary: summaryLines.join(' ').trim(),
    improvements,
    fixes,
    patches,
    url: `${CHANGELOG_WEB_BASE}?tab=${spec.tab}#${spec.anchorPrefix}${raw.version}`,
    rawMarkdown: cleanedLines.join('\n').trim(),
  };
}

export function stripReleaseForMcp(release) {
  if (!release || typeof release !== 'object') return release;
  const { rawMarkdown: _dropped, ...rest } = release;
  return rest;
}

export function selectUpdatedReleases(releases, fromVersion, toVersion) {
  const matched = [];
  for (const rel of releases) {
    const gtFrom = fromVersion
      ? compareVersions(rel.version, fromVersion) > 0
      : true;
    const lteTo = toVersion ? compareVersions(rel.version, toVersion) <= 0 : true;
    if (gtFrom && lteTo) matched.push(rel);
  }
  matched.sort((a, b) => compareVersions(b.version, a.version));
  return matched;
}

function polishZhTerms(text) {
  return String(text || '')
    .replace(/反重力/g, 'Antigravity')
    .replace(/MCP\s*应用程序/g, 'MCP Apps')
    .replace(/MCP\s*商店/g, 'MCP Store')
    .replace(/群体窗格/g, 'Swarm 窗格')
    .replace(/群体工作器/g, 'Swarm Worker')
    .replace(/审查窗格/g, 'Review 窗格')
    .replace(/客服代表/g, 'Agent')
    .replace(/\s+([，。、：；！？）】])/g, '$1')
    .trim();
}

const BREAKER_COOLDOWN_MS = 10 * 60 * 1000;
const MAX_TRANSLATE_BUDGET_MS = 22000;

async function tryGoogleTranslateLines(lines, exePath) {
  if (Date.now() < googleTrippedUntil) return null;
  const payload = lines.join('\n');
  const res = await fetchText(TRANSLATE_URL, exePath, {
    postForm: payload,
    timeoutSec: 5,
  });
  if (!res.ok) {
    if (res.status === 429 || res.status === 403 || !res.status) {
      googleTrippedUntil = Date.now() + BREAKER_COOLDOWN_MS;
    }
    return null;
  }
  try {
    const json = JSON.parse(res.text);
    const full = (json?.[0] || []).map((seg) => seg?.[0] || '').join('');
    const outLines = full.split(/\r?\n/);
    if (outLines.length !== lines.length) return null;
    return outLines.map((l) => polishZhTerms(l));
  } catch {
    googleTrippedUntil = Date.now() + BREAKER_COOLDOWN_MS;
    return null;
  }
}

async function tryMyMemoryRaw(text, exePath) {
  if (Date.now() < myMemoryTrippedUntil) return null;
  const safe = String(text || '').trim();
  if (!safe) return '';
  if (safe.length > 460) {
    const parts = safe.match(/[^.!?]+[.!?]*\s*/g) || [safe.slice(0, 450)];
    const outParts = [];
    let buf = '';
    for (const part of parts) {
      if ((buf + part).length > 420 && buf) {
        const tr = await tryMyMemoryRaw(buf.trim(), exePath);
        if (!tr) return null;
        outParts.push(tr);
        buf = part;
      } else {
        buf += part;
      }
    }
    if (buf.trim()) {
      const tr = await tryMyMemoryRaw(buf.trim().slice(0, 450), exePath);
      if (!tr) return null;
      outParts.push(tr);
    }
    return polishZhTerms(outParts.join(''));
  }

  const url = `${MYMEMORY_URL}?langpair=en|zh-CN&q=${encodeURIComponent(safe)}`;
  const res = await fetchText(url, exePath, { preferDirect: true, timeoutSec: 6 });
  if (!res.ok) {
    if (res.status === 429) {
      myMemoryTrippedUntil = Date.now() + BREAKER_COOLDOWN_MS;
    }
    return null;
  }
  try {
    const json = JSON.parse(res.text.replace(/^\uFEFF/, ''));
    if (json?.quotaFinished || Number(json?.responseStatus) === 429) {
      myMemoryTrippedUntil = Date.now() + BREAKER_COOLDOWN_MS;
      return null;
    }
    if (Number(json?.responseStatus) !== 200) return null;
    const out = String(json?.responseData?.translatedText || '').trim();
    return out && /[\u4e00-\u9fff]/.test(out) ? polishZhTerms(out) : null;
  } catch {
    return null;
  }
}

async function tryMyMemoryLines(lines, exePath) {
  if (Date.now() < myMemoryTrippedUntil) return null;
  if (lines.length === 1) {
    const tr = await tryMyMemoryRaw(lines[0], exePath);
    return tr ? [tr] : null;
  }
  const payload = lines.join('\n');
  if (payload.length > 440) return null;
  const tr = await tryMyMemoryRaw(payload, exePath);
  if (!tr) return null;
  const outLines = tr.split(/\r?\n/);
  if (outLines.length === lines.length) {
    return outLines.map((l) => polishZhTerms(l));
  }
  return null;
}

export async function translateBatchToZh(strings, exePath = '') {
  if (!Array.isArray(strings) || strings.length === 0) return [];
  const results = strings.map((s) => String(s || '').trim());
  const deadline = Date.now() + MAX_TRANSLATE_BUDGET_MS;

  const buildChunks = (maxChars) => {
    const chunks = [];
    let cur = { indices: [], lines: [], len: 0 };
    for (let i = 0; i < strings.length; i++) {
      const raw = String(strings[i] || '').replace(/\s+/g, ' ').trim();
      if (!raw || /[\u4e00-\u9fff]/.test(results[i])) continue;
      if (cur.len + raw.length > maxChars && cur.lines.length > 0) {
        chunks.push(cur);
        cur = { indices: [], lines: [], len: 0 };
      }
      cur.indices.push(i);
      cur.lines.push(raw);
      cur.len += raw.length + 1;
    }
    if (cur.lines.length > 0) chunks.push(cur);
    return chunks;
  };

  // Pass 1: Google Translate (if circuit breaker open)
  if (Date.now() >= googleTrippedUntil) {
    for (const chunk of buildChunks(1500)) {
      if (Date.now() > deadline || Date.now() < googleTrippedUntil) break;
      const out = await tryGoogleTranslateLines(chunk.lines, exePath);
      if (out) {
        for (let k = 0; k < chunk.indices.length; k++) {
          if (/[\u4e00-\u9fff]/.test(out[k])) results[chunk.indices[k]] = out[k];
        }
      }
    }
  }

  // Pass 2: MyMemory Neural MT fallback
  if (Date.now() < deadline && Date.now() >= myMemoryTrippedUntil) {
    for (const chunk of buildChunks(380)) {
      if (Date.now() > deadline || Date.now() < myMemoryTrippedUntil) break;
      const out = await tryMyMemoryLines(chunk.lines, exePath);
      if (out) {
        for (let k = 0; k < chunk.indices.length; k++) {
          if (/[\u4e00-\u9fff]/.test(out[k])) results[chunk.indices[k]] = out[k];
        }
      } else {
        for (let k = 0; k < chunk.indices.length; k++) {
          if (Date.now() > deadline || Date.now() < myMemoryTrippedUntil) break;
          const single = await tryMyMemoryRaw(chunk.lines[k], exePath);
          if (single && /[\u4e00-\u9fff]/.test(single)) {
            results[chunk.indices[k]] = single;
          }
        }
      }
    }
  }

  return results;
}

const DIGEST_STOP_PHRASES = new Set([
  '本次发布',
  '本版本',
  '此版本',
  '此次发布',
  '新增了',
  '引入了',
  '支持了',
  '推出了',
  '此外',
  '同时',
  '以及',
  '改进',
  '修复',
  '功能',
  '问题',
  '版本',
  '更新',
  '包含',
  '共计',
  '多项',
  '体验',
]);

function normalizeMatchText(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[`'"“”‘’「」『』（）()[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanPhrase(raw) {
  return String(raw || '')
    .replace(
      /^(?:本次发布|本版本|此版本|此次发布|该版本)?(?:现已)?(?:新增了?|引入了?|推出了?|启用了?|支持了?|带来了?|包含了?|提供了?|整合了?(?![后的])|还|并|同时还?|此外[，,]?\s*还?)*/g,
      '',
    )
    .replace(/(?:的功能|功能|支持|选项|界面|体验)$/g, (m) =>
      m === '功能' || m === '的功能' ? '' : m,
    )
    .replace(/^[，,、。；;\s]+|[，,、。；;\s]+$/g, '')
    .trim();
}

function extractAnchorPhrases(zhHeadline = '', zhSummary = '') {
  const headlinePhrases = [];
  const summaryPhrases = [];
  const quotedTerms = [];

  const collectQuoted = (txt) => {
    const re = /[“「`']([^”」`']{2,26})[”」`']/g;
    let m;
    while ((m = re.exec(String(txt || ''))) !== null) {
      const term = m[1].trim();
      if (term.length >= 2 && !DIGEST_STOP_PHRASES.has(term)) {
        quotedTerms.push(term);
      }
    }
  };
  collectQuoted(zhHeadline);
  collectQuoted(zhSummary);

  const splitClauses = (txt) =>
    String(txt || '')
      .replace(/（[^）]*）|\([^)]*\)/g, '')
      .split(/[、，,。；;]|以及|与|和|并且|并/)
      .map((s) => cleanPhrase(s))
      .filter(
        (s) =>
          s.length >= 2 &&
          s.length <= 28 &&
          !DIGEST_STOP_PHRASES.has(s) &&
          !/^\d+\s*项/.test(s),
      );

  for (const p of splitClauses(zhHeadline)) {
    if (!headlinePhrases.includes(p)) headlinePhrases.push(p);
  }
  for (const p of splitClauses(zhSummary)) {
    if (!headlinePhrases.includes(p) && !summaryPhrases.includes(p)) {
      summaryPhrases.push(p);
    }
  }

  return {
    headlinePhrases,
    summaryPhrases,
    quotedTerms: Array.from(new Set(quotedTerms)),
  };
}

function phraseMatchesItem(phrase, normItem) {
  const p = normalizeMatchText(phrase);
  if (!p || p.length < 2) return false;
  if (normItem.includes(p)) return true;

  const tokens = p
    .split(/\s+/)
    .flatMap((t) => {
      if (/^[a-z0-9._/-]{3,}$/i.test(t)) return [t];
      const cjk = t.replace(/[^\u4e00-\u9fff]/g, '');
      if (cjk.length <= 2) return cjk.length === 2 ? [cjk] : [];
      const grams = [];
      for (let i = 0; i <= cjk.length - 2; i += 2) {
        grams.push(cjk.slice(i, i + 2));
      }
      if (cjk.length % 2 === 1) grams.push(cjk.slice(-2));
      return grams;
    })
    .filter((t) => t.length >= 2 && !DIGEST_STOP_PHRASES.has(t));

  if (tokens.length < 2) return false;
  let hits = 0;
  for (const tk of tokens) {
    if (normItem.includes(tk)) hits++;
  }
  return hits >= Math.ceil(tokens.length * 0.65);
}

function truncateClean(text, maxLen = 110) {
  const s = String(text || '').trim();
  if (s.length <= maxLen) return s;
  let cut = s.slice(0, maxLen);
  const lastPunc = Math.max(
    cut.lastIndexOf('。'),
    cut.lastIndexOf('；'),
    cut.lastIndexOf('，'),
    cut.lastIndexOf('. '),
  );
  if (lastPunc >= Math.floor(maxLen * 0.55)) {
    cut = cut.slice(0, lastPunc + 1);
  }
  if ((cut.match(/`/g) || []).length % 2 === 1) {
    const idx = cut.lastIndexOf('`');
    if (idx > 12) cut = cut.slice(0, idx);
  }
  const openCnQuotes = (cut.match(/“/g) || []).length;
  const closeCnQuotes = (cut.match(/”/g) || []).length;
  if (openCnQuotes > closeCnQuotes) {
    const idx = cut.lastIndexOf('“');
    if (idx > 12) cut = cut.slice(0, idx);
  }
  return cut.replace(/[，,、；;：:\s]+$/, '') + '…';
}

function splitLeadAndBody(zhText, matchedPhrase = '', kind = 'feature') {
  const raw = String(zhText || '').trim();
  if (!raw) return { lead: '', body: '' };

  const colonIdx = raw.search(/[：:](?:\s|$|[^\d/])/);
  if (colonIdx >= 4 && colonIdx <= 26) {
    const lead = raw.slice(0, colonIdx).trim();
    const body = truncateClean(raw.slice(colonIdx + 1).trim(), 105);
    if (lead && body) return { lead, body };
  }

  if (
    kind !== 'fix' &&
    matchedPhrase &&
    matchedPhrase.length >= 3 &&
    matchedPhrase.length <= 22
  ) {
    return {
      lead: matchedPhrase,
      body: truncateClean(raw, 108),
    };
  }

  const cleaned =
    kind === 'fix'
      ? raw
          .replace(/^(?:通过[^，,]{2,26}[，,]\s*)?(?:修复了?|解决了?)/, '')
          .replace(/(?:的问题|的缺陷|缺陷|问题)[。.]?$/, '')
          .trim()
      : raw;

  const firstComma = cleaned.search(/[，,；;。]/);
  if (firstComma >= 6 && firstComma <= 34) {
    const first = cleaned.slice(0, firstComma).trim();
    const rest = cleaned.slice(firstComma + 1).trim();
    const isCondition = /(?:时|期间|后|前|中|下)$/.test(first);
    if (!isCondition && rest.length >= 6) {
      const fixPrefix = /^[A-Za-z0-9`/_-]/.test(first) ? '修复 ' : '修复';
      return {
        lead: kind === 'fix' ? `${fixPrefix}${first}` : first,
        body: truncateClean(rest, 100),
      };
    }
  }

  if (raw.length <= 42) {
    return { lead: raw.replace(/[。.]$/, ''), body: '' };
  }

  return {
    lead: '',
    body: truncateClean(raw, 112),
  };
}

const RE_WIN_PLATFORM =
  /(?:Windows|PowerShell|Win32|系统托盘|反斜杠|\.exe|\.lnk|快捷方式)/i;
const RE_BEHAVIOR_CHANGE =
  /(?:默认改为|默认启用|默认行为|默认设置|取代|移除|不再|更改为|改为|强制执行|整合为|整合至|统一为|重命名|breaking|deprecated|now defaults to|replaced by|removed)/i;
const RE_MCP_TAG = /(?:\bmcp\b|model context protocol|mcp app|mcp server|mcp store)/i;

export function extractReleaseDigest(
  release,
  { officialHighlights = [], platform = process.platform } = {},
) {
  if (!release || typeof release !== 'object') {
    return {
      tldr: '',
      tldrEn: '',
      items: [],
      totalImprovements: 0,
      totalFixes: 0,
      totalPatches: 0,
    };
  }

  const zhHeadline = String(release.zhHeadline || release.headline || '').trim();
  const zhSummary = String(release.zhSummary || release.summary || '').trim();
  const enSummary = String(release.summary || release.headline || '').trim();

  const enImps = Array.isArray(release.improvements) ? release.improvements : [];
  const zhImps = Array.isArray(release.zhImprovements) ? release.zhImprovements : [];
  const enFixes = Array.isArray(release.fixes) ? release.fixes : [];
  const zhFixes = Array.isArray(release.zhFixes) ? release.zhFixes : [];
  const enPatches = Array.isArray(release.patches) ? release.patches : [];

  const anchors = extractAnchorPhrases(zhHeadline, zhSummary);
  const normHighlights = (Array.isArray(officialHighlights) ? officialHighlights : [])
    .map((h) => normalizeMatchText(cleanOfficialHtml(h)).slice(0, 70))
    .filter((h) => h.length >= 20);

  const isWin = platform === 'win32';
  const reMajorVerb =
    /(?:新增|引入|推出|全新设计|重构|首次|正式|现支持|现已支持|启用了|允许|集成|支持通过)/;
  const reHighDomain =
    /(?:模型|Gemini|Claude|配额|额度|MCP|插件|浏览器|自动化|定时|分支|权限|沙箱|代理|登录|OAuth|快捷键|语音|搜索|压缩|缩放|性能|提速|内存|磁盘|API|Skill|子\s*Agent)/i;
  const reMinorPolish = /(?:微调|细微|文案|间距|图标颜色|拼写|错别字)/;
  const reEnterpriseOnly =
    /(?:企业级|企业用户|企业权限|管理员|组织策略|许可名单|允许列表|OIDC|ADC|遥测|OpenTelemetry)/i;

  const reFixCrash =
    /(?:崩溃|卡死|死循环|冻结|无响应|panic|栈溢出|内存溢出|OOM|无限)/i;
  const reFixDataLoss =
    /(?:清空|丢失|丢弃|覆盖|损坏|被吞|误删|重复出现|消失|不生效)/;
  const reFixAuthNet =
    /(?:代理|超时|登出|退出登录|登录|OAuth|身份验证|凭据|断连|TLS|防火墙|刷新)/i;
  const reFixPluginMcp =
    /(?:插件|MCP|文件监视器|锁定.*文件夹|安装.*失败|卸载.*失败|钩子|hook|skill)/i;
  const reFixPerf = /(?:磁盘写入|CPU|泄漏|卡顿|延迟|性能|响应速度)/i;

  const claimedAnchors = new Set();
  const scoredImps = enImps.map((en, idx) => {
    const zh = String(zhImps[idx] || en || '').trim();
    const normZh = normalizeMatchText(zh);
    const normEn = normalizeMatchText(en);
    let score = Math.max(0, 12 - idx * 1.4);

    const enPrefix = normEn.slice(0, 70);
    if (
      enPrefix.length >= 20 &&
      normHighlights.some((h) => normEn.includes(h) || h.includes(enPrefix))
    ) {
      score += 14;
    }

    let bestAnchor = '';
    let headHits = 0;
    for (const p of anchors.headlinePhrases) {
      if (phraseMatchesItem(p, normZh)) {
        const already = claimedAnchors.has(p);
        headHits++;
        if (!already && !bestAnchor) {
          bestAnchor = p;
          claimedAnchors.add(p);
          score += 11;
        } else {
          score += already ? 3 : 8;
        }
      }
    }

    let sumHits = 0;
    for (const p of anchors.summaryPhrases) {
      if (phraseMatchesItem(p, normZh)) {
        const already = claimedAnchors.has(p);
        sumHits++;
        if (!already && !bestAnchor) {
          bestAnchor = p;
          claimedAnchors.add(p);
          score += 7;
        } else {
          score += already ? 2 : 5;
        }
      }
    }

    for (const q of anchors.quotedTerms) {
      if (normZh.includes(normalizeMatchText(q))) {
        score += 4;
        break;
      }
    }

    const isChange = RE_BEHAVIOR_CHANGE.test(zh) || RE_BEHAVIOR_CHANGE.test(en);
    if (reMajorVerb.test(zh)) score += 4;
    if (isChange) score += 4.5;
    if (reHighDomain.test(zh)) score += 3;
    if (reMinorPolish.test(zh)) score -= 3.5;
    if (reEnterpriseOnly.test(zh) && headHits === 0 && sumHits === 0) {
      score -= 2.5;
    }
    const isWinHit = isWin && (RE_WIN_PLATFORM.test(zh) || RE_WIN_PLATFORM.test(en));
    if (isWinHit) score += 2;

    const kind = isChange && headHits === 0 ? 'change' : 'feature';
    const { lead, body } = splitLeadAndBody(zh, bestAnchor, kind);
    return {
      idx,
      score,
      kind,
      tag: kind === 'change' ? '行为变更' : '核心功能',
      platformTag: isWinHit ? 'Windows' : '',
      lead,
      body,
      en: truncateClean(en, 130),
    };
  });

  const scoredFixes = enFixes.map((en, idx) => {
    const zh = String(zhFixes[idx] || en || '').trim();
    const normZh = normalizeMatchText(zh);
    let score = Math.max(0, 3.5 - idx * 0.35);

    for (const p of anchors.headlinePhrases) {
      if (phraseMatchesItem(p, normZh)) score += 10;
    }
    for (const p of anchors.summaryPhrases) {
      if (phraseMatchesItem(p, normZh)) score += 6;
    }

    if (reFixCrash.test(zh)) score += 9;
    if (reFixDataLoss.test(zh)) score += 8.5;
    if (reFixAuthNet.test(zh)) score += 8;
    if (reFixPluginMcp.test(zh)) score += 6.5;
    if (reFixPerf.test(zh)) score += 6;
    const isWinHit = isWin && (RE_WIN_PLATFORM.test(zh) || RE_WIN_PLATFORM.test(en));
    if (isWinHit) score += 6.5;
    if (reEnterpriseOnly.test(zh) && score < 20) score -= 4;

    const { lead, body } = splitLeadAndBody(zh, '', 'fix');
    return {
      idx,
      score,
      kind: 'fix',
      tag: '关键修复',
      platformTag: isWinHit ? 'Windows' : '',
      lead,
      body,
      en: truncateClean(en, 130),
    };
  });

  const maxImps = enImps.length >= 4 ? 4 : enImps.length;
  const pickedImps = scoredImps
    .slice()
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .slice(0, maxImps)
    .sort((a, b) => a.idx - b.idx);

  const isHotfix = enImps.length === 0;
  const fixThreshold = isHotfix ? 0 : 10.5;
  const maxFixes = isHotfix ? Math.min(3, enFixes.length) : 2;
  const pickedFixes = scoredFixes
    .filter((f) => f.score >= fixThreshold)
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .slice(0, maxFixes)
    .sort((a, b) => a.idx - b.idx);

  const items = [...pickedImps, ...pickedFixes].map(
    ({ kind, tag, platformTag, lead, body, en }) => ({
      kind,
      tag,
      platformTag,
      lead,
      body,
      en,
    }),
  );

  const tldr = zhSummary
    ? zhSummary
        .replace(/[，,。]?\s*(?:共计)?包含\s*\d+\s*项改进[和与及]\s*\d+\s*项修复[。.]?$/, '。')
        .trim()
    : zhHeadline;

  return {
    tldr,
    tldrEn: enSummary,
    items,
    totalImprovements: enImps.length,
    totalFixes: enFixes.length,
    totalPatches: enPatches.length,
  };
}

// Pure function: aggregate changes across a version span (fromVer < v <= toVer)
export function buildRangeDiff(
  releases,
  fromVer = '',
  toVer = '',
  { platform = process.platform, surface = 'hub' } = {},
) {
  const list = Array.isArray(releases) ? releases.filter((r) => r && r.version) : [];
  const sortedAll = list
    .slice()
    .sort((a, b) => compareVersions(b.version, a.version));
  const availableVersions = sortedAll.map((r) => r.version).slice(0, 30);

  const toNorm = normalizeVersion(toVer) || sortedAll[0]?.version || '';
  const fromNorm = normalizeVersion(fromVer) || '';

  const emptyResult = (reason) => ({
    ok: true,
    surface,
    fromVersion: fromNorm,
    toVersion: toNorm,
    releaseCount: 0,
    versions: [],
    availableVersions,
    totalImprovements: 0,
    totalFixes: 0,
    totalPatches: 0,
    groups: { features: [], changes: [], windows: [], fixes: [] },
    markdown: '',
    emptyReason: reason,
  });

  if (sortedAll.length === 0 || !toNorm) {
    return emptyResult('暂无可对比的版本数据。');
  }

  if (fromNorm && compareVersions(toNorm, fromNorm) <= 0) {
    return emptyResult(
      `当前版本（v${fromNorm}）已是或高于目标版本（v${toNorm}），无增量变更。`,
    );
  }

  const matched = selectUpdatedReleases(sortedAll, fromNorm, toNorm);
  if (matched.length === 0) {
    return emptyResult(
      `区间 v${fromNorm || '初始'} → v${toNorm} 内暂无匹配的更新记录。`,
    );
  }

  const groups = {
    features: [],
    changes: [],
    windows: [],
    fixes: [],
  };
  const seenKeys = new Set();

  let totalImprovements = 0;
  let totalFixes = 0;
  let totalPatches = 0;

  const pushDedup = (groupKey, item, maxLen) => {
    if (groups[groupKey].length >= maxLen) return;
    const rawKey = normalizeMatchText(
      `${item.lead || ''} ${item.body || item.en || ''}`,
    ).slice(0, 64);
    if (!rawKey || seenKeys.has(rawKey)) return;
    seenKeys.add(rawKey);
    groups[groupKey].push(item);
  };

  for (const rel of matched) {
    const imps = Array.isArray(rel.improvements) ? rel.improvements : [];
    const fixes = Array.isArray(rel.fixes) ? rel.fixes : [];
    const patches = Array.isArray(rel.patches) ? rel.patches : [];
    totalImprovements += imps.length;
    totalFixes += fixes.length;
    totalPatches += patches.length;

    const dg =
      rel.digest && Array.isArray(rel.digest.items)
        ? rel.digest
        : extractReleaseDigest(rel, { platform });

    for (const it of dg.items || []) {
      const entry = {
        version: rel.version,
        kind: it.kind || 'feature',
        tag: it.tag || '核心功能',
        platformTag: it.platformTag || '',
        lead: it.lead || '',
        body: it.body || '',
        en: it.en || '',
      };
      const isWinItem =
        entry.platformTag === 'Windows' ||
        RE_WIN_PLATFORM.test(entry.lead) ||
        RE_WIN_PLATFORM.test(entry.body) ||
        RE_WIN_PLATFORM.test(entry.en);

      if (isWinItem) {
        entry.platformTag = 'Windows';
        pushDedup('windows', entry, 8);
      } else if (entry.kind === 'change') {
        pushDedup('changes', entry, 8);
      } else if (entry.kind === 'fix') {
        pushDedup('fixes', entry, 8);
      } else {
        pushDedup('features', entry, 10);
      }
    }
  }

  // Fallback for summary-only / bulletless releases so range diff never returns 4 empty groups
  if (
    groups.features.length === 0 &&
    groups.changes.length === 0 &&
    groups.windows.length === 0 &&
    groups.fixes.length === 0
  ) {
    for (const rel of matched) {
      const lead = String(rel.zhHeadline || rel.headline || '').trim();
      const body = String(rel.zhSummary || rel.summary || '').trim();
      if (!lead && !body) continue;
      pushDedup(
        'features',
        {
          version: rel.version,
          kind: 'feature',
          tag: '版本摘要',
          platformTag: '',
          lead: lead || `v${rel.version} 更新`,
          body: body && body !== lead ? truncateClean(body, 110) : '',
          en: truncateClean(rel.headline || rel.summary || '', 130),
        },
        10,
      );
    }
  }

  const versions = matched.map((r) => r.version);
  const surfaceTitle = SURFACE_LABELS[surface] || surface;
  const spanLabel = fromNorm ? `v${fromNorm} → v${toNorm}` : `至 v${toNorm}`;
  const mdLines = [
    `## Antigravity ${surfaceTitle} 升级简报 (${spanLabel}，共 ${matched.length} 个版本)`,
    `> 汇总范围：${versions.map((v) => `v${v}`).join('、')} · 共 +${totalImprovements} 项改进、${totalFixes} 项修复${totalPatches ? `、${totalPatches} 项补丁` : ''}`,
  ];

  const appendSection = (heading, arr) => {
    if (!arr.length) return;
    mdLines.push('', `### ${heading} (${arr.length})`);
    for (const it of arr) {
      const text = it.lead
        ? `**${it.lead}**${it.body ? ` — ${it.body}` : ''}`
        : it.body || it.en;
      mdLines.push(`- [v${it.version}] ${text}`);
    }
  };

  appendSection('核心功能', groups.features);
  appendSection('行为变更', groups.changes);
  appendSection('Windows 专属', groups.windows);
  appendSection('关键修复', groups.fixes);

  return {
    ok: true,
    surface,
    fromVersion: fromNorm,
    toVersion: toNorm,
    releaseCount: matched.length,
    versions,
    availableVersions,
    totalImprovements,
    totalFixes,
    totalPatches,
    groups,
    markdown: mdLines.join('\n'),
    emptyReason: '',
  };
}

function computeItemTags(zh, en, field, kind) {
  const combined = `${zh || ''} ${en || ''}`;
  const tags = [];
  if (RE_WIN_PLATFORM.test(combined)) tags.push('Windows');
  if (kind === 'change' || RE_BEHAVIOR_CHANGE.test(combined)) tags.push('行为变更');
  if (RE_MCP_TAG.test(combined)) tags.push('MCP');
  if (field === 'fix' || field === 'patch' || kind === 'fix') tags.push('修复');
  if (field === 'improvement' || field === 'model' || kind === 'feature') {
    tags.push('功能');
  }
  return tags;
}

function matchesTagFilter(tag, itemTags) {
  if (!tag || tag === 'all') return true;
  if (tag === 'windows') return itemTags.includes('Windows');
  if (tag === 'change') return itemTags.includes('行为变更');
  if (tag === 'mcp') return itemTags.includes('MCP');
  if (tag === 'fix') return itemTags.includes('修复');
  if (tag === 'feature') return itemTags.includes('功能');
  return true;
}

// Pure function: cross-surface search across hub/cli/ide/sdk/models with multi-word AND + quick tags
export function searchAcrossSurfaces(cacheBySurface, query = '', opts = {}) {
  const safeCache =
    cacheBySurface && typeof cacheBySurface === 'object' ? cacheBySurface : {};
  const rawQuery = String(query || '').trim();
  const tokens = rawQuery
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const tag = ['all', 'windows', 'change', 'mcp', 'fix', 'feature'].includes(
    opts.tag,
  )
    ? opts.tag
    : 'all';
  const surfaces =
    Array.isArray(opts.surfaces) && opts.surfaces.length > 0
      ? opts.surfaces.filter((s) =>
          ['hub', 'cli', 'ide', 'sdk', 'models'].includes(s),
        )
      : ['hub', 'cli', 'ide', 'sdk', 'models'];
  const limit = Math.max(1, Math.min(100, Number(opts.limit) || 40));

  const results = [];
  let totalMatches = 0;

  if (tokens.length === 0 && tag === 'all') {
    return {
      ok: true,
      query: rawQuery,
      tokens,
      tag,
      totalMatches: 0,
      results: [],
    };
  }

  for (const surface of surfaces) {
    const surfaceLabel = SURFACE_LABELS[surface] || surface;
    const entries = Array.isArray(safeCache[surface]) ? safeCache[surface] : [];

    if (surface === 'models') {
      for (const m of entries) {
        if (!m || !m.id) continue;
        const zh = String(m.zhSummary || m.summary || '').trim();
        const en = String(m.summary || '').trim();
        const haystack = [m.id, m.name, m.date, zh, en, ...(m.surfaces || [])]
          .join(' ')
          .toLowerCase();
        const itemTags = computeItemTags(
          `${m.name} ${zh}`,
          `${m.id} ${en}`,
          'model',
          'feature',
        );
        if (!matchesTagFilter(tag, itemTags)) continue;
        if (tokens.length > 0 && !tokens.every((t) => haystack.includes(t))) {
          continue;
        }
        totalMatches++;
        if (results.length < limit) {
          results.push({
            surface: 'models',
            surfaceLabel,
            version: m.id,
            title: m.name || m.id,
            titleEn: m.name || m.id,
            date: m.date || '',
            url: m.url || CHANGELOG_WEB_BASE,
            zhSource: m.zhSource || 'official',
            matches: [
              {
                field: 'model',
                fieldLabel: '模型动态',
                zh: zh || m.name,
                en: en || m.name,
                tags: itemTags.filter((t) => t !== '功能'),
              },
            ],
          });
        }
      }
      continue;
    }

    for (const r of entries) {
      if (!r || !r.version) continue;
      const metaText = `${surface} ${surfaceLabel} v${r.version} ${r.version} ${r.date || ''}`.toLowerCase();
      const candidates = [];

      if (r.zhHeadline || r.headline) {
        candidates.push({
          field: 'headline',
          fieldLabel: '标题',
          zh: r.zhHeadline || r.headline || '',
          en: r.headline || '',
          kind: 'feature',
        });
      }
      if (r.zhSummary || r.summary) {
        candidates.push({
          field: 'summary',
          fieldLabel: '简介',
          zh: r.zhSummary || r.summary || '',
          en: r.summary || '',
          kind: 'feature',
        });
      }
      if (r.digest && Array.isArray(r.digest.items)) {
        for (const it of r.digest.items) {
          const zhText = it.lead
            ? `${it.lead}${it.body ? ` — ${it.body}` : ''}`
            : it.body || '';
          candidates.push({
            field: 'digest',
            fieldLabel: '核心摘要',
            zh: zhText,
            en: it.en || '',
            kind: it.kind || 'feature',
          });
        }
      }
      const addList = (enArr, zhArr, field, fieldLabel, kind) => {
        const len = Math.max(
          Array.isArray(enArr) ? enArr.length : 0,
          Array.isArray(zhArr) ? zhArr.length : 0,
        );
        for (let i = 0; i < len; i++) {
          const en = (enArr && enArr[i]) || '';
          const zh = (zhArr && zhArr[i]) || en;
          if (!zh && !en) continue;
          candidates.push({ field, fieldLabel, zh, en, kind });
        }
      };
      addList(r.improvements, r.zhImprovements, 'improvement', '改进', 'feature');
      addList(r.fixes, r.zhFixes, 'fix', '修复', 'fix');
      addList(r.patches, r.zhPatches, 'patch', '补丁', 'fix');

      const matchedItems = [];
      const seenItemNorm = new Set();

      for (const c of candidates) {
        const itemTags = computeItemTags(c.zh, c.en, c.field, c.kind);
        if (!matchesTagFilter(tag, itemTags)) continue;

        const ownText = `${c.zh} ${c.en}`.toLowerCase();
        const combinedWithMeta = `${metaText} ${ownText}`;
        if (tokens.length > 0) {
          if (!tokens.every((t) => combinedWithMeta.includes(t))) continue;
          // Avoid duplicating every bullet when only the version number matched
          const allMatchedInMetaOnly = tokens.every((t) => metaText.includes(t));
          if (allMatchedInMetaOnly && c.field !== 'headline' && c.field !== 'digest') {
            continue;
          }
        }

        const dedupKey = normalizeMatchText(c.zh || c.en).slice(0, 64);
        if (seenItemNorm.has(dedupKey)) continue;
        seenItemNorm.add(dedupKey);

        matchedItems.push({
          field: c.field,
          fieldLabel: c.fieldLabel,
          zh: c.zh,
          en: c.en,
          tags: itemTags.filter((t) => ['Windows', '行为变更', 'MCP'].includes(t)),
        });
        if (matchedItems.length >= 6) break;
      }

      if (matchedItems.length > 0) {
        totalMatches++;
        if (results.length < limit) {
          results.push({
            surface,
            surfaceLabel,
            version: r.version,
            title: r.zhHeadline || r.headline || `v${r.version} 更新`,
            titleEn: r.headline || `v${r.version}`,
            date: r.date || '',
            url: r.url || CHANGELOG_WEB_BASE,
            zhSource: r.zhSource || 'official',
            matches: matchedItems,
          });
        }
      }
    }
  }

  return {
    ok: true,
    query: rawQuery,
    tokens,
    tag,
    totalMatches,
    results,
  };
}

export async function translateReleasesToZh(
  releases,
  exePath = '',
  surface = 'hub',
  {
    forceRefresh = false,
    officialHighlightsByVersion = null,
    skipNetwork = false,
    skipOfficialFetch = skipNetwork,
    skipMachineTranslate = skipNetwork,
  } = {},
) {
  const officialMap = await fetchOfficialZhReleasesBundle(exePath, {
    forceRefresh,
    skipNetwork: skipOfficialFetch,
  });
  const cache = readZhCache();
  let cacheDirty = false;

  const toTranslate = [];
  const toTranslateIdx = [];
  const out = new Array(releases.length);

  for (let i = 0; i < releases.length; i++) {
    const r = releases[i];

    // Priority 1: Google's official zh-CN releases dictionary (100% official Chinese!)
    const officialKey = `${surface === 'app' ? 'hub' : surface}/${r.version}`;
    const off = officialMap?.[officialKey];
    if (off && typeof off === 'object') {
      const offImps = Array.isArray(off.improvements)
        ? off.improvements.map(cleanOfficialHtml)
        : [];
      const offFixes = Array.isArray(off.fixes)
        ? off.fixes.map(cleanOfficialHtml)
        : [];
      const offPatches = Array.isArray(off.patches)
        ? off.patches.map(cleanOfficialHtml)
        : [];
      const align = (enArr, zhArr) =>
        (enArr || []).map((en, idx) => zhArr[idx] || en);

      out[i] = {
        ...r,
        zhSource: 'official',
        zhHeadline: cleanOfficialHtml(off.description) || r.headline,
        zhSummary: cleanOfficialHtml(off.summary) || r.summary,
        zhImprovements: align(r.improvements, offImps),
        zhFixes: align(r.fixes, offFixes),
        zhPatches: align(r.patches, offPatches),
      };
      continue;
    }

    // Priority 2: Local translation cache (for brand-new versions not yet in zh-CN bundle)
    const cacheKey = `${surface}:${r.version}`;
    const hit = cache[cacheKey];
    const hitHasZh =
      hit &&
      (/[\u4e00-\u9fff]/.test(hit.zhHeadline || '') ||
        /[\u4e00-\u9fff]/.test(hit.zhSummary || '') ||
        (Array.isArray(hit.zhImprovements) &&
          hit.zhImprovements.some((s) => /[\u4e00-\u9fff]/.test(s))) ||
        (Array.isArray(hit.zhFixes) &&
          hit.zhFixes.some((s) => /[\u4e00-\u9fff]/.test(s))));
    const sameCounts =
      hitHasZh &&
      hit.headline === r.headline &&
      hit.summary === r.summary &&
      Array.isArray(hit.zhImprovements) &&
      hit.zhImprovements.length === (r.improvements || []).length &&
      Array.isArray(hit.zhFixes) &&
      hit.zhFixes.length === (r.fixes || []).length &&
      Array.isArray(hit.zhPatches) &&
      hit.zhPatches.length === (r.patches || []).length;

    if (sameCounts) {
      out[i] = {
        ...r,
        zhSource: 'machine',
        zhHeadline: hit.zhHeadline || '',
        zhSummary: hit.zhSummary || '',
        zhImprovements: hit.zhImprovements,
        zhFixes: hit.zhFixes,
        zhPatches: hit.zhPatches,
      };
    } else if (skipMachineTranslate) {
      out[i] = {
        ...r,
        zhSource: 'machine',
        zhHeadline: r.headline || '',
        zhSummary: r.summary || '',
        zhImprovements: [...(r.improvements || [])],
        zhFixes: [...(r.fixes || [])],
        zhPatches: [...(r.patches || [])],
      };
    } else {
      toTranslate.push(r);
      toTranslateIdx.push(i);
    }
  }

  if (toTranslate.length > 0 && !skipMachineTranslate) {
    const flat = [];
    const meta = [];

    for (const r of toTranslate) {
      const entry = {
        headlineIdx: -1,
        summaryIdx: -1,
        impIndices: [],
        fixIndices: [],
        patchIndices: [],
      };
      if (r.headline) {
        entry.headlineIdx = flat.length;
        flat.push(r.headline);
      }
      if (r.summary) {
        entry.summaryIdx = flat.length;
        flat.push(r.summary);
      }
      for (const s of r.improvements || []) {
        entry.impIndices.push(flat.length);
        flat.push(s);
      }
      for (const s of r.fixes || []) {
        entry.fixIndices.push(flat.length);
        flat.push(s);
      }
      for (const s of r.patches || []) {
        entry.patchIndices.push(flat.length);
        flat.push(s);
      }
      meta.push(entry);
    }

    const translated = await translateBatchToZh(flat, exePath);

    for (let k = 0; k < toTranslate.length; k++) {
      const r = toTranslate[k];
      const m = meta[k];
      const item = {
        ...r,
        zhSource: 'machine',
        zhHeadline: m.headlineIdx >= 0 ? translated[m.headlineIdx] : '',
        zhSummary: m.summaryIdx >= 0 ? translated[m.summaryIdx] : '',
        zhImprovements: m.impIndices.map((idx) => translated[idx]),
        zhFixes: m.fixIndices.map((idx) => translated[idx]),
        zhPatches: m.patchIndices.map((idx) => translated[idx]),
      };
      out[toTranslateIdx[k]] = item;
      const hasZh =
        /[\u4e00-\u9fff]/.test(item.zhHeadline || '') ||
        /[\u4e00-\u9fff]/.test(item.zhSummary || '') ||
        item.zhImprovements.some((s) => /[\u4e00-\u9fff]/.test(s)) ||
        item.zhFixes.some((s) => /[\u4e00-\u9fff]/.test(s));
      if (hasZh) {
        cache[`${surface}:${r.version}`] = {
          headline: r.headline,
          summary: r.summary,
          zhHeadline: item.zhHeadline,
          zhSummary: item.zhSummary,
          zhImprovements: item.zhImprovements,
          zhFixes: item.zhFixes,
          zhPatches: item.zhPatches,
          cachedAt: new Date().toISOString(),
        };
        cacheDirty = true;
      }
    }
  }

  if (cacheDirty) writeZhCache(cache);
  return out.map((r) => {
    const hl =
      officialHighlightsByVersion && r?.version
        ? officialHighlightsByVersion[r.version] || []
        : [];
    return {
      ...r,
      digest: extractReleaseDigest(r, { officialHighlights: hl }),
    };
  });
}

export function findLatestProxyDoctor() {
  if (process.platform !== 'win32') return '';
  const localAppData =
    process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const root =
    process.env.AGY_PROXY_ROOT || path.join(localAppData, 'antigravity-proxy');
  if (!fs.existsSync(root)) return '';

  const candidates = [];
  try {
    for (const verEntry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!verEntry.isDirectory()) continue;
      const verDir = path.join(root, verEntry.name);
      for (const sub of fs.readdirSync(verDir, { withFileTypes: true })) {
        if (!sub.isDirectory()) continue;
        if (!/^ide-win-/i.test(sub.name)) continue;
        const doc = path.join(verDir, sub.name, 'doctor.ps1');
        if (fs.existsSync(doc)) {
          candidates.push({
            version: normalizeVersion(verEntry.name),
            path: doc,
            mtimeMs: fs.statSync(doc).mtimeMs,
          });
        }
      }
    }
  } catch {
    return '';
  }
  candidates.sort((a, b) => {
    const cmp = compareVersions(b.version, a.version);
    return cmp !== 0 ? cmp : b.mtimeMs - a.mtimeMs;
  });
  return candidates[0]?.path || '';
}

// Native async TCP port probe with latency measurement (replaces spawning child node -e process)
export function probeTcpPortTimed(host, port, timeoutMs = 450) {
  if (!host || !port || Number(port) <= 0 || Number(port) > 65535) {
    return Promise.resolve({ reachable: null, latencyMs: null });
  }
  const startedAt = Date.now();
  return new Promise((resolve) => {
    let settled = false;
    const socket = net.createConnection({
      host: String(host),
      port: Number(port),
    });
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const latencyMs = ok ? Math.max(0, Date.now() - startedAt) : null;
      try {
        socket.destroy();
      } catch {
        // ignore
      }
      resolve({ reachable: ok, latencyMs });
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

export async function probeTcpPort(host, port, timeoutMs = 450) {
  const res = await probeTcpPortTimed(host, port, timeoutMs);
  return res.reachable;
}

const COMMON_LOCAL_PROXY_PORTS = [
  { port: 7897, hint: 'Clash Verge / Mihomo' },
  { port: 7890, hint: 'Clash / Mihomo' },
  { port: 7891, hint: 'Clash SOCKS' },
  { port: 10808, hint: 'v2rayN / Xray SOCKS' },
  { port: 10809, hint: 'v2rayN / Xray HTTP' },
  { port: 1080, hint: 'Local SOCKS' },
  { port: 2080, hint: 'Sing-box / NekoBox' },
  { port: 10801, hint: 'Local Proxy' },
];

// Strictly loopback-only (127.0.0.1) concurrent TCP probe of common local proxy ports.
// Zero process enumeration, zero command-line inspection, zero external network access.
export async function scanLocalProxyPorts({
  extraPorts = [],
  excludePort = 0,
  timeoutMs = 220,
  probeFn = null,
} = {}) {
  const seen = new Set();
  const targets = [];
  for (const item of COMMON_LOCAL_PROXY_PORTS) {
    if (item.port === excludePort || seen.has(item.port)) continue;
    seen.add(item.port);
    targets.push(item);
  }
  for (const rawPort of extraPorts || []) {
    const p = Number(rawPort);
    if (!Number.isInteger(p) || p <= 0 || p > 65535 || p === excludePort || seen.has(p)) {
      continue;
    }
    seen.add(p);
    targets.push({ port: p, hint: 'Configured Proxy' });
  }

  const results = await Promise.all(
    targets.map(async ({ port, hint }) => {
      if (typeof probeFn === 'function') {
        const started = Date.now();
        const r = await probeFn('127.0.0.1', port, timeoutMs);
        const reachable = typeof r === 'object' && r !== null ? Boolean(r.reachable) : Boolean(r);
        const latencyMs =
          typeof r === 'object' && r !== null && Number.isFinite(r.latencyMs)
            ? r.latencyMs
            : reachable
              ? Math.max(0, Date.now() - started)
              : null;
        return reachable ? { host: '127.0.0.1', port, hint, latencyMs } : null;
      }
      const res = await probeTcpPortTimed('127.0.0.1', port, timeoutMs);
      return res.reachable
        ? { host: '127.0.0.1', port, hint, latencyMs: res.latencyMs }
        : null;
    }),
  );
  return results.filter(Boolean);
}

export async function checkProxyPatchHealth(
  exePath = '',
  { probeFn = undefined, doctorPathOverride = undefined, scanAlternatives = true } = {},
) {
  const targetExe = exePath || findLocalAntigravityExe();
  if (!targetExe || process.platform !== 'win32') {
    return {
      supported: false,
      status: 'unsupported',
      summary: '非 Windows 环境或未检测到桌面客户端',
    };
  }
  const installDir = path.dirname(targetExe);
  const dllPath = path.join(installDir, 'version.dll');
  const configPath = path.join(installDir, 'config.json');
  const doctorPath =
    doctorPathOverride !== undefined
      ? String(doctorPathOverride || '')
      : findLatestProxyDoctor();
  const monitorPluginPath = path.join(
    os.homedir(),
    '.gemini',
    'config',
    'plugins',
    'antigravity-proxy-monitor',
    'plugin.json',
  );

  const dllPresent = fs.existsSync(dllPath);
  const configPresent = fs.existsSync(configPath);
  const monitorInstalled = fs.existsSync(monitorPluginPath);

  let proxyEndpoint = '';
  let proxyHost = '';
  let proxyPort = 0;
  let configValid = false;
  if (configPresent) {
    try {
      const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      const p = cfg?.proxy;
      if (p?.host && Number(p.port) > 0) {
        proxyHost = String(p.host);
        proxyPort = Number(p.port);
        proxyEndpoint = `${String(p.type || 'http').toLowerCase()}://${proxyHost}:${proxyPort}`;
        configValid = true;
      }
    } catch {
      configValid = false;
    }
  }

  let proxyReachable = null;
  let proxyLatencyMs = null;
  if (dllPresent && configValid && proxyHost && proxyPort > 0) {
    if (typeof probeFn === 'function') {
      const started = Date.now();
      const raw = await probeFn(proxyHost, proxyPort, 450);
      if (typeof raw === 'object' && raw !== null && 'reachable' in raw) {
        proxyReachable = raw.reachable;
        proxyLatencyMs = Number.isFinite(raw.latencyMs) ? raw.latencyMs : null;
      } else {
        proxyReachable = raw;
        proxyLatencyMs = raw === true ? Math.max(0, Date.now() - started) : null;
      }
    } else {
      const timed = await probeTcpPortTimed(proxyHost, proxyPort, 450);
      proxyReachable = timed.reachable;
      proxyLatencyMs = timed.latencyMs;
    }
  }

  let detectedProxyPorts = [];
  if (dllPresent && configValid && proxyReachable === false && scanAlternatives) {
    detectedProxyPorts = await scanLocalProxyPorts({
      excludePort: proxyPort,
      timeoutMs: 220,
      probeFn: typeof probeFn === 'function' ? probeFn : null,
    });
  }

  let status = 'ok';
  let summary = '';
  if (!dllPresent && !doctorPath) {
    status = 'not_installed';
    summary = '未安装 antigravity-proxy 补丁';
  } else if (!dllPresent) {
    status = 'missing_dll';
    summary = 'version.dll 缺失（可能被客户端更新覆盖），可一键修复';
  } else if (!configPresent || !configValid) {
    status = 'invalid_config';
    summary = 'config.json 缺失或代理配置无效，可一键修复';
  } else if (proxyReachable === false) {
    status = 'proxy_down';
    const altHint =
      detectedProxyPorts.length > 0
        ? `；检测到本机活跃代理端口：${detectedProxyPorts
            .slice(0, 3)
            .map((p) => `${p.host}:${p.port}${Number.isFinite(p.latencyMs) ? ` (${p.latencyMs}ms)` : ''}`)
            .join('、')}`
        : '';
    summary = `补丁完整，但本地代理端口未监听（${proxyEndpoint}）${altHint}`;
  } else {
    status = 'ok';
    const latStr = Number.isFinite(proxyLatencyMs) ? ` · ${proxyLatencyMs}ms` : '';
    summary = `代理补丁与端口均正常（${proxyEndpoint}${latStr}）`;
  }

  const needsRepair =
    (status === 'missing_dll' || status === 'invalid_config') &&
    Boolean(doctorPath);

  return {
    supported: true,
    status,
    healthy: status === 'ok',
    needsRepair,
    proxyReachable,
    proxyLatencyMs,
    detectedProxyPorts,
    summary,
    installDir,
    dllPresent,
    configPresent,
    configValid,
    proxyEndpoint,
    doctorPath: doctorPath || null,
    canRepair: Boolean(doctorPath),
    monitorInstalled,
  };
}

export async function repairProxyPatch(exePath = '') {
  resetProxyCache();
  const before = await checkProxyPatchHealth(exePath);
  if (!before.supported) {
    return { ok: false, error: before.summary, health: before };
  }
  if (!before.doctorPath) {
    return {
      ok: false,
      error: '未在 %LOCALAPPDATA%\\antigravity-proxy 下找到 doctor.ps1 修复脚本',
      health: before,
    };
  }
  try {
    const { stdout: out } = await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        before.doctorPath,
        '-Action',
        'Repair',
        '-InstallDir',
        before.installDir,
        '-Yes',
      ],
      { timeout: 30000 },
    );
    resetProxyCache();
    const after = await checkProxyPatchHealth(exePath);
    const lines = String(out || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const summary = after.healthy
      ? `代理补丁修复完成：${after.summary}（若客户端刚补回 DLL，重启后生效）`
      : `已执行修复，当前状态：${after.summary}`;
    recordStateEvent({
      type: 'proxy_repair',
      status: after.status,
      summary,
    });
    return {
      ok: after.healthy,
      summary,
      health: after,
      outputTail: lines.slice(-6),
    };
  } catch (err) {
    resetProxyCache();
    const after = await checkProxyPatchHealth(exePath);
    const summary = after.healthy
      ? `修复完成：${after.summary}`
      : `修复失败：${after.summary}`;
    recordStateEvent({
      type: 'proxy_repair',
      status: after.status,
      summary,
    });
    return {
      ok: after.healthy,
      error: String(err?.stderr || err?.message || err).slice(0, 400),
      summary,
      health: after,
    };
  }
}

export function parseModelLaunches(releasesJsonData) {
  const arr = Array.isArray(releasesJsonData?.releases)
    ? releasesJsonData.releases
    : [];
  const models = arr
    .filter((r) => r && (r.product === 'models' || r.isModelLaunch === true))
    .map((r) => {
      const url = r.url
        ? r.url.startsWith('http')
          ? r.url
          : `${SITE_ORIGIN}${r.url}`
        : CHANGELOG_WEB_BASE;
      const blogUrl = r.link
        ? r.link.startsWith('http')
          ? r.link
          : `${SITE_ORIGIN}${r.link}`
        : '';
      return {
        id: String(r.version || '').trim(),
        name: String(r.description || r.version || '').trim(),
        date: String(r.date || '').trim(),
        summary: String(r.summary || '').trim(),
        surfaces: Array.isArray(r.surfaces) ? r.surfaces.map(String) : [],
        url,
        blogUrl,
      };
    })
    .filter((m) => m.id);

  const seen = new Set();
  const deduped = [];
  for (const m of models) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    deduped.push(m);
  }
  return deduped;
}

export async function translateModelLaunchesToZh(
  models,
  exePath = '',
  {
    forceRefresh = false,
    skipNetwork = false,
    skipOfficialFetch = skipNetwork,
    skipMachineTranslate = skipNetwork,
  } = {},
) {
  if (!Array.isArray(models) || models.length === 0) return [];
  const officialMap = await fetchOfficialZhReleasesBundle(exePath, {
    forceRefresh,
    skipNetwork: skipOfficialFetch,
  });
  const cache = readZhCache();
  let dirty = false;
  const pending = [];
  const pendingIdx = [];
  const out = new Array(models.length);

  for (let i = 0; i < models.length; i++) {
    const m = models[i];
    const off = officialMap?.[`models/${m.id}`];
    if (off && typeof off.summary === 'string' && off.summary.trim()) {
      out[i] = {
        ...m,
        zhSource: 'official',
        zhSummary: cleanOfficialHtml(off.summary),
      };
      continue;
    }
    const key = `model:${m.id}`;
    const hit = cache[key];
    if (
      hit &&
      hit.summary === m.summary &&
      /[\u4e00-\u9fff]/.test(hit.zhSummary || '')
    ) {
      out[i] = { ...m, zhSource: 'machine', zhSummary: hit.zhSummary };
    } else if (!m.summary) {
      out[i] = { ...m, zhSource: 'official', zhSummary: '' };
    } else if (skipMachineTranslate) {
      out[i] = { ...m, zhSource: 'machine', zhSummary: m.summary };
    } else {
      pending.push(m.summary);
      pendingIdx.push(i);
    }
  }

  if (pending.length > 0 && !skipMachineTranslate) {
    const zhList = await translateBatchToZh(pending, exePath);
    for (let k = 0; k < pendingIdx.length; k++) {
      const idx = pendingIdx[k];
      const m = models[idx];
      const zhSummary = zhList[k] || m.summary;
      out[idx] = { ...m, zhSource: 'machine', zhSummary };
      if (/[\u4e00-\u9fff]/.test(zhSummary)) {
        cache[`model:${m.id}`] = {
          summary: m.summary,
          zhSummary,
          cachedAt: new Date().toISOString(),
        };
        dirty = true;
      }
    }
  }

  if (dirty) writeZhCache(cache);
  return out;
}

function parseCliArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i++;
      }
    } else {
      positional.push(arg);
    }
  }
  return { cmd: positional[0] || 'status', positional, flags };
}

async function runCli() {
  const { cmd, flags } = parseCliArgs(process.argv.slice(2));
  const exePath = findLocalAntigravityExe();
  const stat = getExeStat(exePath);
  const localVersion = await readLocalAppVersion(exePath);

  if (cmd === 'init') {
    if (!localVersion || !stat) {
      console.error('Could not detect local Antigravity.exe version.');
      process.exit(1);
    }
    const prev = readState();
    const nextState = {
      ...prev,
      lastSeenVersion: localVersion,
      exePath,
      exeMtimeMs: stat.mtimeMs,
      exeSize: stat.size,
      pendingVersion: '',
      pendingReason: '',
      pendingAttempts: 0,
      updatedAt: new Date().toISOString(),
    };
    writeState(nextState);
    console.log(
      JSON.stringify(
        { ok: true, stateFile: getStateFilePath(), state: nextState },
        null,
        2,
      ),
    );
    return;
  }

  if (cmd === 'reset') {
    const to = normalizeVersion(flags.to || '');
    if (!to) {
      console.error('Usage: node changelog-core.mjs reset --to <version>');
      process.exit(1);
    }
    const state = readState();
    const nextState = {
      ...state,
      lastSeenVersion: to,
      exePath,
      exeMtimeMs: 0,
      exeSize: 0,
      pendingVersion: '',
      pendingReason: '',
      pendingAttempts: 0,
      updatedAt: new Date().toISOString(),
    };
    writeState(nextState);
    console.log(
      JSON.stringify(
        { ok: true, stateFile: getStateFilePath(), state: nextState },
        null,
        2,
      ),
    );
    return;
  }

  if (cmd === 'proxy-check') {
    console.log(JSON.stringify(await checkProxyPatchHealth(exePath), null, 2));
    return;
  }

  if (cmd === 'proxy-repair') {
    const res = await repairProxyPatch(exePath);
    console.log(JSON.stringify(res, null, 2));
    if (!res.ok) process.exit(1);
    return;
  }

  if (cmd === 'clear-cache') {
    console.log(JSON.stringify({ ok: true, ...clearAllCaches() }, null, 2));
    return;
  }

  if (cmd === 'models') {
    const relRes = await fetchText(RELEASES_JSON_URL, exePath);
    if (!relRes.ok) {
      console.error(`Failed to fetch ${RELEASES_JSON_URL}: ${relRes.error}`);
      process.exit(1);
    }
    const parsed = JSON.parse(relRes.text);
    const models = await translateModelLaunchesToZh(
      parseModelLaunches(parsed),
      exePath,
    );
    console.log(JSON.stringify({ count: models.length, models }, null, 2));
    return;
  }

  if (cmd === 'status') {
    const state = readState();
    const [relRes, scheduledTask, proxyPatch] = await Promise.all([
      fetchText(RELEASES_JSON_URL, exePath),
      getScheduledTaskStatus(),
      checkProxyPatchHealth(exePath),
    ]);
    let officialLatest = null;
    let latestModel = null;
    if (relRes.ok) {
      try {
        const parsed = JSON.parse(relRes.text);
        officialLatest = parsed?.latest?.hub || null;
        latestModel = parseModelLaunches(parsed)[0] || null;
      } catch {
        // ignore
      }
    }
    const updateAvailable =
      localVersion && officialLatest?.version
        ? compareVersions(officialLatest.version, localVersion) > 0
        : null;
    console.log(
      JSON.stringify(
        {
          exePath,
          localVersion,
          stateFile: getStateFilePath(),
          settingsFile: getSettingsPath(),
          settings: readSettings(),
          scheduledTask,
          lastSeenVersion: state.lastSeenVersion || null,
          pendingVersion: state.pendingVersion || null,
          knownModels: state.knownModels || [],
          officialLatestHub: officialLatest,
          latestOfficialModel: latestModel,
          updateAvailable,
          proxyPatch,
          recentEvents: getRecentEvents(10),
        },
        null,
        2,
      ),
    );
    return;
  }

  if (cmd === 'latest' || cmd === 'fetch') {
    const surface = String(flags.surface || 'hub').toLowerCase();
    const fetched = await fetchText(CHANGELOG_MD_URL, exePath);
    if (!fetched.ok) {
      console.error(`Failed to fetch ${CHANGELOG_MD_URL}: ${fetched.error}`);
      process.exit(1);
    }
    const releases = parseChangelogSection(fetched.text, surface);
    let selected = [];
    if (flags.version) {
      const target = normalizeVersion(flags.version);
      selected = releases.filter((r) => compareVersions(r.version, target) === 0);
    } else if (flags.from || flags.to) {
      selected = selectUpdatedReleases(
        releases,
        flags.from || '',
        flags.to || localVersion || '',
      );
    } else {
      const count = Math.max(
        1,
        Math.min(10, Number.parseInt(flags.count || '1', 10) || 1),
      );
      selected = releases.slice(0, count);
    }
    console.log(
      JSON.stringify(
        {
          source: CHANGELOG_MD_URL,
          surface,
          localVersion,
          count: selected.length,
          releases: selected,
        },
        null,
        2,
      ),
    );
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  process.exit(1);
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]);

if (isDirectRun) {
  runCli().catch((err) => {
    console.error(String(err?.stack || err));
    process.exit(1);
  });
}
