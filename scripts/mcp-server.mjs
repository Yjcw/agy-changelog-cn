import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import {
  CHANGELOG_MD_URL,
  RELEASES_JSON_URL,
  checkProxyPatchHealth,
  compareVersions,
  fetchText,
  findLocalAntigravityExe,
  getPopupDataPath,
  getScheduledTaskStatus,
  getStateDir,
  normalizeVersion,
  parseChangelogSection,
  parseModelLaunches,
  readDocsCache,
  readLocalAppVersion,
  readSettings,
  repairProxyPatch,
  setScheduledTaskEnabled,
  translateModelLaunchesToZh,
  translateReleasesToZh,
  writeDocsCache,
  writeSettings,
} from './changelog-core.mjs';
import { buildPanelHtml } from './panel-ui.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const CORE_SCRIPT_PATH = path.join(SCRIPT_DIR, 'changelog-core.mjs');
const APP_URI = 'ui://antigravity-changelog-cn/panel.html';
const APP_MIME = 'text/html;profile=mcp-app';
const SUPPORTED_PROTOCOLS = new Set([
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
]);

let cachedMd = { text: '', at: 0 };
let cachedReleasesJson = { data: null, at: 0 };
const CACHE_TTL_MS = 10 * 60 * 1000;

function getChangelogPayload({
  surface = 'hub',
  count = 5,
  refresh = false,
} = {}) {
  const safeSurface = ['hub', 'cli', 'ide', 'sdk', 'models'].includes(surface)
    ? surface
    : 'hub';
  const safeCount = Math.max(
    1,
    Math.min(15, Number.parseInt(String(count || 5), 10) || 5),
  );

  const exePath = findLocalAntigravityExe();
  const localVersion = readLocalAppVersion(exePath);
  const proxyHealth = checkProxyPatchHealth(exePath);
  const settings = readSettings();
  const scheduledTask = getScheduledTaskStatus();
  const now = Date.now();

  // Hydrate memory cache from disk snapshot once after server restart
  if (!cachedMd.text || !cachedReleasesJson.data) {
    const disk = readDocsCache();
    if (!cachedMd.text && disk.changelogMd) {
      cachedMd = { text: disk.changelogMd, at: disk.changelogAt || 0 };
    }
    if (!cachedReleasesJson.data && disk.releasesJson) {
      cachedReleasesJson = { data: disk.releasesJson, at: disk.releasesAt || 0 };
    }
  }

  let fetchError = '';
  let offlineFallback = false;
  if (
    refresh ||
    !cachedReleasesJson.data ||
    now - cachedReleasesJson.at > CACHE_TTL_MS
  ) {
    const r = fetchText(RELEASES_JSON_URL, exePath);
    if (r.ok) {
      try {
        const parsedJson = JSON.parse(r.text);
        cachedReleasesJson = { data: parsedJson, at: now };
        writeDocsCache({ releasesJson: parsedJson, releasesAt: now });
      } catch {
        // ignore
      }
    } else if (cachedReleasesJson.data) {
      offlineFallback = true;
      if (safeSurface === 'models') fetchError = r.error || '无法连接官网 releases.json';
    } else if (safeSurface === 'models') {
      fetchError = r.error || '无法连接官网 releases.json';
    }
  }

  let releases = [];
  let models = [];

  if (safeSurface === 'models') {
    const parsedModels = parseModelLaunches(cachedReleasesJson.data);
    models = translateModelLaunchesToZh(
      parsedModels.slice(0, safeCount),
      exePath,
      { forceRefresh: refresh },
    );
  } else {
    if (refresh || !cachedMd.text || now - cachedMd.at > CACHE_TTL_MS) {
      const m = fetchText(CHANGELOG_MD_URL, exePath);
      if (m.ok) {
        cachedMd = { text: m.text, at: now };
        writeDocsCache({ changelogMd: m.text, changelogAt: now });
      } else if (cachedMd.text) {
        offlineFallback = true;
        fetchError = m.error || '无法连接官网 changelog.md';
      } else {
        fetchError = m.error || '无法连接官网 changelog.md';
      }
    }
    const parsed = cachedMd.text
      ? parseChangelogSection(cachedMd.text, safeSurface)
      : [];
    const latestSurf = cachedReleasesJson.data?.latest?.[safeSurface];
    const officialHighlightsByVersion =
      latestSurf?.version && Array.isArray(latestSurf.highlights)
        ? { [normalizeVersion(latestSurf.version)]: latestSurf.highlights }
        : null;
    releases = translateReleasesToZh(
      parsed.slice(0, safeCount),
      exePath,
      safeSurface,
      { forceRefresh: refresh, officialHighlightsByVersion },
    );
  }

  const officialLatest = cachedReleasesJson.data?.latest?.[safeSurface] || null;
  const latestModel = parseModelLaunches(cachedReleasesJson.data)[0] || null;
  const updateAvailable =
    safeSurface === 'hub' && localVersion && officialLatest?.version
      ? compareVersions(officialLatest.version, localVersion) > 0
      : null;

  const ts = safeSurface === 'models' ? cachedReleasesJson.at : cachedMd.at;

  return {
    surface: safeSurface,
    localVersion: localVersion || null,
    officialLatest,
    latestModel,
    updateAvailable,
    proxyHealth,
    settings,
    scheduledTask,
    offlineFallback,
    releases,
    models,
    fetchedAt: ts
      ? new Date(ts).toLocaleString('zh-CN', {
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        })
      : '',
    error: fetchError || undefined,
  };
}

function triggerPreviewToast() {
  const dataPath = getPopupDataPath();
  const exePath = findLocalAntigravityExe();
  const proxyHealth = checkProxyPatchHealth(exePath);
  const settings = readSettings();

  // Always refresh preview payload with real latest releases + live proxy health
  const payload = getChangelogPayload({
    surface: 'hub',
    count: 2,
    refresh: false,
  });
  const latest =
    payload.releases[0]?.version || payload.localVersion || 'latest';
  const prev = payload.releases[1]?.version || latest;
  fs.mkdirSync(path.dirname(dataPath), { recursive: true });
  fs.writeFileSync(
    dataPath,
    JSON.stringify(
      {
        kind: 'app_update',
        fromVersion: prev,
        toVersion: latest,
        totalMatched: payload.releases.length,
        exactVersionPublished: true,
        latestSiteVersion: latest,
        generatedAt: new Date().toLocaleString('zh-CN', { hour12: false }),
        releases: payload.releases,
        newModels: [],
        proxyHealth,
        settings,
        coreScriptPath: CORE_SCRIPT_PATH,
        nodeExePath: process.execPath,
      },
      null,
      2,
    ) + '\n',
    'utf8',
  );
  if (process.platform === 'win32') {
    try {
      execFileSync(
        'schtasks.exe',
        ['/Run', '/TN', 'AntigravityChangelogOpen'],
        { timeout: 4000, windowsHide: true, stdio: 'ignore' },
      );
      return { ok: true, mode: 'task-scheduler' };
    } catch (e) {
      return { ok: false, error: String(e?.message || e) };
    }
  }
  return { ok: false, error: '仅支持 Windows 原生浮窗' };
}

const TOOLS = [
  {
    name: 'open_changelog_panel',
    title: '更新日志',
    description:
      '打开 Antigravity 应用内原生中文更新日志面板，查看本机版本、新模型上线动态、代理补丁状态与 App/CLI/IDE/SDK 历史中文更新记录。',
    inputSchema: {
      type: 'object',
      properties: {
        surface: {
          type: 'string',
          enum: ['hub', 'cli', 'ide', 'sdk', 'models'],
        },
        count: { type: 'integer', minimum: 1, maximum: 15 },
      },
      additionalProperties: false,
    },
    _meta: {
      ui: { resourceUri: APP_URI },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'global', title: '更新日志' },
          { type: 'aux_pane', title: '更新日志' },
        ],
      },
    },
  },
  {
    name: 'changelog_panel_action',
    title: 'Changelog Panel Action',
    description:
      'App-only tool for the Antigravity changelog panel: load/refresh releases or models, check/repair proxy patch, save host theme, or preview the borderless update toast.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'load',
            'trigger_toast',
            'save_theme',
            'proxy_check',
            'proxy_repair',
            'save_settings',
            'toggle_task',
          ],
        },
        surface: {
          type: 'string',
          enum: ['hub', 'cli', 'ide', 'sdk', 'models'],
        },
        count: { type: 'integer', minimum: 1, maximum: 15 },
        refresh: { type: 'boolean' },
        theme: { type: 'string', enum: ['dark', 'light'] },
        variables: { type: 'object' },
        settings: { type: 'object' },
        enabled: { type: 'boolean' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    _meta: { ui: { visibility: ['app'] } },
  },
];

const RESOURCES = [
  {
    uri: APP_URI,
    name: 'Antigravity 更新日志面板',
    description: '自包含中文更新日志与代理体检面板，实时对齐官网。',
    mimeType: APP_MIME,
    _meta: { ui: { prefersBorder: false } },
  },
];

function handleRequest(msg) {
  if (!msg || typeof msg !== 'object') return null;
  const { id, method, params } = msg;
  if (id === undefined) return null;

  try {
    if (method === 'initialize') {
      const requested = params?.protocolVersion;
      const protocolVersion = SUPPORTED_PROTOCOLS.has(requested)
        ? requested
        : '2025-03-26';
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
          },
          serverInfo: {
            name: 'antigravity-changelog-cn',
            version: '1.5.0',
          },
        },
      };
    }

    if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
    if (method === 'tools/list') {
      return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
    }
    if (method === 'resources/list') {
      return { jsonrpc: '2.0', id, result: { resources: RESOURCES } };
    }

    if (method === 'resources/read') {
      if (params?.uri !== APP_URI) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: `Unknown resource: ${params?.uri}` },
        };
      }
      return {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri: APP_URI,
              mimeType: APP_MIME,
              text: buildPanelHtml(),
              _meta: { ui: { prefersBorder: false } },
            },
          ],
        },
      };
    }

    if (method === 'tools/call') {
      const name = params?.name;
      const args = params?.arguments || {};

      if (name === 'open_changelog_panel') {
        const data = getChangelogPayload({
          surface: args.surface || 'hub',
          count: args.count || 5,
          refresh: false,
        });
        const top = data.releases[0];
        const summaryLine = top
          ? `Antigravity 更新日志面板已打开：本机 v${data.localVersion || '?'}，最新展示 v${top.version}（${top.zhHeadline || top.headline || ''}），代理状态：${data.proxyHealth?.summary || '未知'}。`
          : 'Antigravity 更新日志面板已打开。';
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: summaryLine }],
            structuredContent: data,
          },
        };
      }

      if (name === 'changelog_panel_action') {
        if (args.action === 'save_theme') {
          try {
            const dir = getStateDir();
            fs.mkdirSync(dir, { recursive: true });
            const snap = {
              theme: args.theme === 'light' ? 'light' : 'dark',
              variables:
                args.variables && typeof args.variables === 'object'
                  ? args.variables
                  : {},
              savedAt: new Date().toISOString(),
            };
            fs.writeFileSync(
              path.join(dir, 'theme-snapshot.json'),
              JSON.stringify(snap, null, 2) + '\n',
              'utf8',
            );
          } catch {
            // ignore
          }
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: 'ok' }],
              structuredContent: { ok: true },
            },
          };
        }

        if (args.action === 'proxy_check') {
          const health = checkProxyPatchHealth(findLocalAntigravityExe());
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: health.summary }],
              structuredContent: { ok: true, health },
            },
          };
        }

        if (args.action === 'proxy_repair') {
          const res = repairProxyPatch(findLocalAntigravityExe());
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: res.summary || res.error || '' }],
              structuredContent: res,
            },
          };
        }

        if (args.action === 'save_settings') {
          const updated = writeSettings(args.settings || {});
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: 'settings saved' }],
              structuredContent: { ok: true, settings: updated },
            },
          };
        }

        if (args.action === 'toggle_task') {
          const res = setScheduledTaskEnabled(Boolean(args.enabled));
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [
                { type: 'text', text: res.ok ? 'task updated' : res.error || 'failed' },
              ],
              structuredContent: res,
            },
          };
        }

        if (args.action === 'trigger_toast') {
          const r = triggerPreviewToast();
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: r.ok ? 'ok' : r.error || 'failed' }],
              structuredContent: r,
            },
          };
        }

        const data = getChangelogPayload({
          surface: args.surface || 'hub',
          count: args.count || 5,
          refresh: Boolean(args.refresh),
        });
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: `loaded ${data.releases.length} releases / ${data.models.length} models`,
              },
            ],
            structuredContent: data,
          },
        };
      }

      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Unknown tool: ${name}` },
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  } catch (err) {
    return {
      jsonrpc: '2.0',
      id,
      error: {
        code: -32603,
        message: `Internal error: ${String(err?.message || err)}`,
      },
    };
  }
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    return;
  }
  const resp = handleRequest(msg);
  if (resp) {
    process.stdout.write(JSON.stringify(resp) + '\n');
  }
});
