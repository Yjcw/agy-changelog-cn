import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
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

function cleanOfficialHtml(raw) {
  if (!raw) return '';
  return String(raw)
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
    .replace(/<(?:strong|b)[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, '$1')
    .replace(/<a[^>]*>([\s\S]*?)<\/a>/gi, '$1')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+([，。、：；！？）】])/g, '$1')
    .trim();
}

let memoryOfficialZh = { chunk: '', releases: null, checkedAt: 0 };
const OFFICIAL_ZH_CHECK_TTL_MS = 10 * 60 * 1000;

// Pure static parser for Vite JSON.parse('...') / JSON.parse(`...`) data modules — zero eval/vm execution!
export function parseViteJsonModule(jsSource) {
  const src = String(jsSource || '');
  const marker = 'JSON.parse(';
  const idx = src.indexOf(marker);
  if (idx < 0) return null;
  let i = idx + marker.length;
  while (i < src.length && /\s/.test(src[i])) i++;
  const quote = src[i];
  if (quote !== "'" && quote !== '"' && quote !== '`') return null;
  i++;

  let decoded = '';
  while (i < src.length) {
    const ch = src[i];
    if (ch === quote) {
      return JSON.parse(decoded);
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
        const hex = src.slice(i + 1, i + 5);
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) return null;
        decoded += String.fromCharCode(Number.parseInt(hex, 16));
        i += 4;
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

export function fetchOfficialZhReleasesBundle(
  exePath = '',
  { forceRefresh = false } = {},
) {
  const now = Date.now();
  if (
    !forceRefresh &&
    memoryOfficialZh.releases &&
    now - memoryOfficialZh.checkedAt < OFFICIAL_ZH_CHECK_TTL_MS
  ) {
    return memoryOfficialZh.releases;
  }

  const disk = readOfficialZhDiskCache();

  try {
    // 1. Discover current Vite chunk hashes dynamically from official changelog HTML -> bootstrap -> runtime
    const page = fetchText(CHANGELOG_WEB_BASE, exePath, { timeoutSec: 10 });
    if (!page.ok) {
      return disk?.releases || memoryOfficialZh.releases || null;
    }
    const bootMatch = page.text.match(
      /\/_astro\/SharedHeadBootstrap[^"'\\\s]+\.js/,
    );
    if (!bootMatch) {
      return disk?.releases || memoryOfficialZh.releases || null;
    }

    const boot = fetchText(`${SITE_ORIGIN}${bootMatch[0]}`, exePath, {
      timeoutSec: 10,
    });
    if (!boot.ok) {
      return disk?.releases || memoryOfficialZh.releases || null;
    }
    const rtMatch = boot.text.match(/\.\/(runtime\.[A-Za-z0-9_-]+\.js)/);
    if (!rtMatch) {
      return disk?.releases || memoryOfficialZh.releases || null;
    }

    const rt = fetchText(`${SITE_ORIGIN}/_astro/${rtMatch[1]}`, exePath, {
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
    if (disk && disk.chunk === chunkName && disk.releases) {
      memoryOfficialZh = {
        chunk: chunkName,
        releases: disk.releases,
        checkedAt: now,
      };
      return disk.releases;
    }

    // Download the official Google zh-CN releases dictionary (compressed ~500 KB)
    const bundleRes = fetchText(`${SITE_ORIGIN}/_astro/${chunkName}`, exePath, {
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

    // Persist on disk keyed by Vite chunk hash
    try {
      const dir = getStateDir();
      fs.mkdirSync(dir, { recursive: true });
      const file = getOfficialZhBundlePath();
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(
        tmp,
        JSON.stringify({
          chunk: chunkName,
          fetchedAt: new Date().toISOString(),
          releases: releasesMap,
        }),
        'utf8',
      );
      fs.renameSync(tmp, file);
    } catch {
      // ignore cache write failure
    }

    memoryOfficialZh = {
      chunk: chunkName,
      releases: releasesMap,
      checkedAt: now,
    };
    return releasesMap;
  } catch {
    return disk?.releases || memoryOfficialZh.releases || null;
  }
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
    const dir = getStateDir();
    fs.mkdirSync(dir, { recursive: true });
    const file = getZhCachePath();
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(cache, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, file);
  } catch {
    // ignore cache write failures
  }
}

export function readState() {
  const file = getStateFilePath();
  try {
    if (!fs.existsSync(file)) return {};
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

export function writeState(state) {
  const dir = getStateDir();
  fs.mkdirSync(dir, { recursive: true });
  const file = getStateFilePath();
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
}

export function sanitizeSettings(raw = {}) {
  const mode = ['zh', 'bi', 'en'].includes(raw.defaultMode)
    ? raw.defaultMode
    : DEFAULT_SETTINGS.defaultMode;
  const rawSec = Number.parseInt(String(raw.autoCloseSeconds ?? DEFAULT_SETTINGS.autoCloseSeconds), 10);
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
  const dir = getStateDir();
  fs.mkdirSync(dir, { recursive: true });
  const file = getSettingsPath();
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(merged, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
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
    const dir = getStateDir();
    fs.mkdirSync(dir, { recursive: true });
    const file = getDocsCachePath();
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next), 'utf8');
    fs.renameSync(tmp, file);
  } catch {
    // ignore disk cache failures
  }
}

export function getScheduledTaskStatus(taskName = 'AntigravityChangelogPopup') {
  if (process.platform !== 'win32') {
    return { supported: false, exists: false, enabled: false, state: 'unsupported' };
  }
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(taskName || ''))) {
    return { supported: true, exists: false, enabled: false, state: 'Invalid' };
  }
  try {
    const out = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        '$t = Get-ScheduledTask -TaskName $env:AGY_TASK_NAME -ErrorAction SilentlyContinue; if ($t) { [string]$t.State } else { "Missing" }',
      ],
      {
        encoding: 'utf8',
        timeout: 4000,
        windowsHide: true,
        env: { ...process.env, AGY_TASK_NAME: String(taskName) },
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    ).trim();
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

export function setScheduledTaskEnabled(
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
    execFileSync(
      'schtasks.exe',
      ['/Change', '/TN', taskName, enabled ? '/ENABLE' : '/DISABLE'],
      {
        encoding: 'utf8',
        timeout: 4000,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    return { ok: true, task: getScheduledTaskStatus(taskName) };
  } catch (err) {
    return {
      ok: false,
      error: String(err?.stderr || err?.message || err).trim(),
      task: getScheduledTaskStatus(taskName),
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
  const candidates = [];
  if (process.env.ANTIGRAVITY_EXE_PATH) {
    candidates.push(process.env.ANTIGRAVITY_EXE_PATH);
  }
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

export function isAntigravityRunning() {
  if (process.platform !== 'win32') return true;
  try {
    const out = execFileSync(
      'tasklist.exe',
      ['/FI', 'IMAGENAME eq Antigravity.exe', '/NH'],
      {
        encoding: 'utf8',
        timeout: 3000,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    );
    return /Antigravity\.exe/i.test(out);
  } catch {
    return false;
  }
}

export function readLocalAppVersion(exePath) {
  if (!exePath) return '';
  if (process.platform === 'win32') {
    try {
      const ps =
        '$v = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($env:AGY_TARGET_EXE); if ($v.FileVersion) { $v.FileVersion } else { $v.ProductVersion }';
      const out = execFileSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', ps],
        {
          encoding: 'utf8',
          timeout: 6000,
          windowsHide: true,
          env: { ...process.env, AGY_TARGET_EXE: exePath },
          stdio: ['ignore', 'pipe', 'ignore'],
        },
      );
      return normalizeVersion(out);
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

function readWindowsProxyServer() {
  if (process.platform !== 'win32') return '';
  try {
    const out = execFileSync(
      'reg.exe',
      [
        'query',
        'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
        '/v',
        'ProxyServer',
      ],
      {
        encoding: 'utf8',
        timeout: 2500,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    );
    const m = out.match(/ProxyServer\s+REG_SZ\s+(.+)/i);
    if (!m) return '';
    let server = m[1].trim();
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
  } catch {
    return '';
  }
}

let cachedProxyCandidates = null;
let lastSavedWorkingProxy = '';

function getProxyCandidates(exePath = '') {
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
  const win = readWindowsProxyServer();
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

let preferredProxy = undefined;

export function fetchText(
  url,
  exePath = '',
  { postForm = null, preferDirect = false, timeoutSec = 8 } = {},
) {
  const curlBin = process.platform === 'win32' ? 'curl.exe' : 'curl';
  let candidates = [...getProxyCandidates(exePath)];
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
      const raw = execFileSync(curlBin, args, {
        input: stdinData,
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
        timeout: (timeoutSec + 2) * 1000,
        windowsHide: true,
        stdio: [postForm !== null ? 'pipe' : 'ignore', 'pipe', 'pipe'],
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
  const versionHeaderRe = /^###\s+\[v?(\d+\.\d+(?:\.\d+)?)\]\(([^)]*)\)/i;

  let current = null;
  for (const line of sectionLines) {
    const m = line.match(versionHeaderRe);
    if (m) {
      if (current) releases.push(finalizeRelease(current, spec));
      current = { version: normalizeVersion(m[1]), lines: [] };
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

  for (const line of raw.lines) {
    const trimmed = line.trim();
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
    if (!headline && /^###\s+/.test(trimmed)) {
      headline = trimmed.replace(/^###\s+/, '').trim();
      cleanedLines.push(line);
      continue;
    }

    cleanedLines.push(line);

    if (/^\*\*Improvements:?\*\*$/i.test(trimmed)) {
      bucket = 'improvements';
      continue;
    }
    if (/^\*\*Fixes:?\*\*$/i.test(trimmed)) {
      bucket = 'fixes';
      continue;
    }
    if (/^\*\*Patches:?\*\*$/i.test(trimmed)) {
      bucket = 'patches';
      continue;
    }

    if (/^[\*\-]\s+/.test(trimmed)) {
      const item = trimmed.replace(/^[\*\-]\s+/, '').trim();
      if (bucket === 'improvements') improvements.push(item);
      else if (bucket === 'fixes') fixes.push(item);
      else if (bucket === 'patches') patches.push(item);
      else summaryLines.push(item);
    } else if (trimmed && bucket === 'summary') {
      summaryLines.push(trimmed);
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

// Per-process circuit breakers so a rate-limited engine never stalls subsequent chunks
let googleTrippedUntil = 0;
let myMemoryTrippedUntil = 0;
const BREAKER_COOLDOWN_MS = 10 * 60 * 1000;
const MAX_TRANSLATE_BUDGET_MS = 22000;

function tryGoogleTranslateLines(lines, exePath) {
  if (Date.now() < googleTrippedUntil) return null;
  const payload = lines.join('\n');
  const res = fetchText(TRANSLATE_URL, exePath, {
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

function tryMyMemoryRaw(text, exePath) {
  if (Date.now() < myMemoryTrippedUntil) return null;
  const safe = String(text || '').trim();
  if (!safe) return '';
  if (safe.length > 460) {
    // Split long paragraph by sentences so each request stays well under MyMemory's 500-char limit
    const parts = safe.match(/[^.!?]+[.!?]*\s*/g) || [safe.slice(0, 450)];
    const outParts = [];
    let buf = '';
    for (const part of parts) {
      if ((buf + part).length > 420 && buf) {
        const tr = tryMyMemoryRaw(buf.trim(), exePath);
        if (!tr) return null;
        outParts.push(tr);
        buf = part;
      } else {
        buf += part;
      }
    }
    if (buf.trim()) {
      const tr = tryMyMemoryRaw(buf.trim().slice(0, 450), exePath);
      if (!tr) return null;
      outParts.push(tr);
    }
    return polishZhTerms(outParts.join(''));
  }

  const url = `${MYMEMORY_URL}?langpair=en|zh-CN&q=${encodeURIComponent(safe)}`;
  const res = fetchText(url, exePath, { preferDirect: true, timeoutSec: 6 });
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

function tryMyMemoryLines(lines, exePath) {
  if (Date.now() < myMemoryTrippedUntil) return null;
  if (lines.length === 1) {
    const tr = tryMyMemoryRaw(lines[0], exePath);
    return tr ? [tr] : null;
  }
  const payload = lines.join('\n');
  if (payload.length > 440) return null;
  const tr = tryMyMemoryRaw(payload, exePath);
  if (!tr) return null;
  const outLines = tr.split(/\r?\n/);
  if (outLines.length === lines.length) {
    return outLines.map((l) => polishZhTerms(l));
  }
  return null;
}

export function translateBatchToZh(strings, exePath = '') {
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
      const out = tryGoogleTranslateLines(chunk.lines, exePath);
      if (out) {
        for (let k = 0; k < chunk.indices.length; k++) {
          if (/[\u4e00-\u9fff]/.test(out[k])) results[chunk.indices[k]] = out[k];
        }
      }
    }
  }

  // Pass 2: MyMemory Neural MT fallback (380-char chunks, auto sentence-split for long items)
  if (Date.now() < deadline && Date.now() >= myMemoryTrippedUntil) {
    for (const chunk of buildChunks(380)) {
      if (Date.now() > deadline || Date.now() < myMemoryTrippedUntil) break;
      const out = tryMyMemoryLines(chunk.lines, exePath);
      if (out) {
        for (let k = 0; k < chunk.indices.length; k++) {
          if (/[\u4e00-\u9fff]/.test(out[k])) results[chunk.indices[k]] = out[k];
        }
      } else {
        for (let k = 0; k < chunk.indices.length; k++) {
          if (Date.now() > deadline || Date.now() < myMemoryTrippedUntil) break;
          const single = tryMyMemoryRaw(chunk.lines[k], exePath);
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

  // Token overlap fallback for rephrased Chinese feature names (e.g., "图片捏合缩放" vs "图片...触控板捏合缩放")
  const tokens = p
    .split(/\s+/)
    .flatMap((t) => {
      if (/^[a-z0-9._/-]{3,}$/i.test(t)) return [t];
      // Extract 2-char CJK chunks for Chinese compounds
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
  // Never leave an unclosed inline backtick or opening Chinese quote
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

  // 1. Explicit colon prefix (e.g. "优化了 /resume 性能：...")
  const colonIdx = raw.search(/[：:](?:\s|$|[^\d/])/);
  if (colonIdx >= 4 && colonIdx <= 26) {
    const lead = raw.slice(0, colonIdx).trim();
    const body = truncateClean(raw.slice(colonIdx + 1).trim(), 105);
    if (lead && body) return { lead, body };
  }

  // 2. If matched an official headline phrase (concise & authoritative), use it directly as bold lead!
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

  // 3. Clean clause split for fixes & regular items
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

  // 4. Short single sentence -> keep whole text clean without awkward artificial split
  if (raw.length <= 42) {
    return { lead: raw.replace(/[。.]$/, ''), body: '' };
  }

  return {
    lead: '',
    body: truncateClean(raw, 112),
  };
}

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
  const reBehaviorChange =
    /(?:默认改为|默认启用|默认行为|默认设置|取代|移除|不再|更改为|改为|强制执行|整合为|整合至|统一为|重命名)/;
  const reHighDomain =
    /(?:模型|Gemini|Claude|配额|额度|MCP|插件|浏览器|自动化|定时|分支|权限|沙箱|代理|登录|OAuth|快捷键|语音|搜索|压缩|缩放|性能|提速|内存|磁盘|API|Skill|子\s*Agent)/i;
  const reMinorPolish = /(?:微调|细微|文案|间距|图标颜色|拼写|错别字)/;
  const reEnterpriseOnly =
    /(?:企业级|企业用户|企业权限|管理员|组织策略|许可名单|允许列表|OIDC|ADC|遥测|OpenTelemetry)/i;
  const reWinPlatform =
    /(?:Windows|PowerShell|Win32|系统托盘|反斜杠|\.exe|\.lnk|快捷方式)/i;

  const reFixCrash =
    /(?:崩溃|卡死|死循环|冻结|无响应|panic|栈溢出|内存溢出|OOM|无限)/i;
  const reFixDataLoss =
    /(?:清空|丢失|丢弃|覆盖|损坏|被吞|误删|重复出现|消失|不生效)/;
  const reFixAuthNet =
    /(?:代理|超时|登出|退出登录|登录|OAuth|身份验证|凭据|断连|TLS|防火墙|刷新)/i;
  const reFixPluginMcp =
    /(?:插件|MCP|文件监视器|锁定.*文件夹|安装.*失败|卸载.*失败|钩子|hook|skill)/i;
  const reFixPerf = /(?:磁盘写入|CPU|泄漏|卡顿|延迟|性能|响应速度)/i;

  // Score improvements (track claimed anchor phrases so each headline feature stays distinct)
  const claimedAnchors = new Set();
  const scoredImps = enImps.map((en, idx) => {
    const zh = String(zhImps[idx] || en || '').trim();
    const normZh = normalizeMatchText(zh);
    const normEn = normalizeMatchText(en);
    let score = Math.max(0, 12 - idx * 1.4);

    // Official releases.json latest.highlights match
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

    const isChange = reBehaviorChange.test(zh);
    if (reMajorVerb.test(zh)) score += 4;
    if (isChange) score += 4.5;
    if (reHighDomain.test(zh)) score += 3;
    if (reMinorPolish.test(zh)) score -= 3.5;
    if (reEnterpriseOnly.test(zh) && headHits === 0 && sumHits === 0) {
      score -= 2.5;
    }
    const isWinHit = isWin && reWinPlatform.test(zh);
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

  // Score fixes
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
    const isWinHit = isWin && reWinPlatform.test(zh);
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

  // Quota selection: keep editorial reading order within each group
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

  // Clean TL;DR: drop redundant trailing count sentence if we already show badges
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

export function translateReleasesToZh(
  releases,
  exePath = '',
  surface = 'hub',
  { forceRefresh = false, officialHighlightsByVersion = null } = {},
) {
  const officialMap = fetchOfficialZhReleasesBundle(exePath, { forceRefresh });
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
    } else {
      toTranslate.push(r);
      toTranslateIdx.push(i);
    }
  }

  if (toTranslate.length > 0) {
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

    const translated = translateBatchToZh(flat, exePath);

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
  const root = path.join(localAppData, 'antigravity-proxy');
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

function probeTcpPortSync(host, port, timeoutMs = 450) {
  if (!host || !port) return null;
  try {
    const script =
      'const net=require("node:net");const s=net.createConnection({host:process.argv[1],port:Number(process.argv[2])});const t=setTimeout(()=>{s.destroy();process.exit(2);},Number(process.argv[3]));s.once("connect",()=>{clearTimeout(t);s.end();process.exit(0);});s.once("error",()=>{clearTimeout(t);process.exit(1);});';
    execFileSync(
      process.execPath,
      ['-e', script, String(host), String(port), String(timeoutMs)],
      {
        timeout: timeoutMs + 1500,
        windowsHide: true,
        stdio: 'ignore',
      },
    );
    return true;
  } catch {
    return false;
  }
}

export function checkProxyPatchHealth(exePath = '') {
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
  const doctorPath = findLatestProxyDoctor();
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
  if (dllPresent && configValid && proxyHost && proxyPort > 0) {
    proxyReachable = probeTcpPortSync(proxyHost, proxyPort, 450);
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
    summary = `补丁完整，但本地代理端口未监听（${proxyEndpoint}）`;
  } else {
    status = 'ok';
    summary = `代理补丁与端口均正常（${proxyEndpoint}）`;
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

export function repairProxyPatch(exePath = '') {
  const before = checkProxyPatchHealth(exePath);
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
    const out = execFileSync(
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
      {
        encoding: 'utf8',
        timeout: 30000,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    const after = checkProxyPatchHealth(exePath);
    const lines = String(out || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    return {
      ok: after.healthy,
      summary: after.healthy
        ? `代理补丁修复完成：${after.summary}（若客户端刚补回 DLL，重启后生效）`
        : `已执行修复，当前状态：${after.summary}`,
      health: after,
      outputTail: lines.slice(-6),
    };
  } catch (err) {
    const after = checkProxyPatchHealth(exePath);
    return {
      ok: after.healthy,
      error: String(err?.stderr || err?.message || err).slice(0, 400),
      summary: after.healthy
        ? `修复完成：${after.summary}`
        : `修复失败：${after.summary}`,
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

  // Deduplicate by id preserving newest-first order
  const seen = new Set();
  const deduped = [];
  for (const m of models) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    deduped.push(m);
  }
  return deduped;
}

export function translateModelLaunchesToZh(
  models,
  exePath = '',
  { forceRefresh = false } = {},
) {
  if (!Array.isArray(models) || models.length === 0) return [];
  const officialMap = fetchOfficialZhReleasesBundle(exePath, { forceRefresh });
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
    if (hit && hit.summary === m.summary && /[\u4e00-\u9fff]/.test(hit.zhSummary || '')) {
      out[i] = { ...m, zhSource: 'machine', zhSummary: hit.zhSummary };
    } else if (!m.summary) {
      out[i] = { ...m, zhSource: 'official', zhSummary: '' };
    } else {
      pending.push(m.summary);
      pendingIdx.push(i);
    }
  }

  if (pending.length > 0) {
    const zhList = translateBatchToZh(pending, exePath);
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

function runCli() {
  const { cmd, flags } = parseCliArgs(process.argv.slice(2));
  const exePath = findLocalAntigravityExe();
  const stat = getExeStat(exePath);
  const localVersion = readLocalAppVersion(exePath);

  if (cmd === 'init') {
    if (!localVersion || !stat) {
      console.error('Could not detect local Antigravity.exe version.');
      process.exit(1);
    }
    const nextState = {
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
    console.log(JSON.stringify(checkProxyPatchHealth(exePath), null, 2));
    return;
  }

  if (cmd === 'proxy-repair') {
    const res = repairProxyPatch(exePath);
    console.log(JSON.stringify(res, null, 2));
    if (!res.ok) process.exit(1);
    return;
  }

  if (cmd === 'models') {
    const relRes = fetchText(RELEASES_JSON_URL, exePath);
    if (!relRes.ok) {
      console.error(`Failed to fetch ${RELEASES_JSON_URL}: ${relRes.error}`);
      process.exit(1);
    }
    const parsed = JSON.parse(relRes.text);
    const models = translateModelLaunchesToZh(parseModelLaunches(parsed), exePath);
    console.log(JSON.stringify({ count: models.length, models }, null, 2));
    return;
  }

  if (cmd === 'status') {
    const state = readState();
    let officialLatest = null;
    let latestModel = null;
    const relRes = fetchText(RELEASES_JSON_URL, exePath);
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
          scheduledTask: getScheduledTaskStatus(),
          lastSeenVersion: state.lastSeenVersion || null,
          pendingVersion: state.pendingVersion || null,
          knownModels: state.knownModels || [],
          officialLatestHub: officialLatest,
          latestOfficialModel: latestModel,
          updateAvailable,
          proxyPatch: checkProxyPatchHealth(exePath),
        },
        null,
        2,
      ),
    );
    return;
  }

  if (cmd === 'latest' || cmd === 'fetch') {
    const surface = String(flags.surface || 'hub').toLowerCase();
    const fetched = fetchText(CHANGELOG_MD_URL, exePath);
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
  runCli();
}
