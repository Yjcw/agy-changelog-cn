import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import {
  CHANGELOG_MD_URL,
  RELEASES_JSON_URL,
  buildRangeDiff,
  checkProxyPatchHealth,
  clearAllCaches,
  compareVersions,
  fetchText,
  findLocalAntigravityExe,
  getActiveProxyInfo,
  getOfficialZhStatus,
  getPopupDataPath,
  getRecentEvents,
  getScheduledTaskStatus,
  getThemeSnapshotPath,
  normalizeVersion,
  parseChangelogSection,
  parseModelLaunches,
  readDocsCache,
  readLocalAppVersion,
  readSettings,
  repairProxyPatch,
  resetProxyCache,
  searchAcrossSurfaces,
  selectUpdatedReleases,
  setScheduledTaskEnabled,
  stripReleaseForMcp,
  translateModelLaunchesToZh,
  translateReleasesToZh,
  writeDocsCache,
  writeJsonAtomic,
  writeSettings,
} from './changelog-core.mjs';
import { buildPanelHtml } from './panel-ui.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const CORE_SCRIPT_PATH = path.join(SCRIPT_DIR, 'changelog-core.mjs');
const APP_URI = 'ui://antigravity-changelog-cn/panel.html';
const APP_MIME = 'text/html;profile=mcp-app';
const SUPPORTED_PROTOCOLS = new Set([
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
]);

function readPluginVersion() {
  try {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'plugin.json'), 'utf8'),
    );
    if (manifest?.version && typeof manifest.version === 'string') {
      return manifest.version;
    }
  } catch {
    // ignore
  }
  return '2.0.0';
}

const PLUGIN_VERSION = readPluginVersion();
const UI_META = {
  prefersBorder: false,
  csp: {
    connectDomains: [],
    resourceDomains: [],
    frameDomains: [],
  },
};

let cachedMd = { text: '', at: 0 };
let cachedReleasesJson = { data: null, at: 0 };
let cachedDiagCounts = {
  mdAt: -1,
  mdLen: -1,
  relAt: -1,
  counts: { hub: 0, cli: 0, ide: 0, sdk: 0, models: 0 },
};
const CACHE_TTL_MS = 10 * 60 * 1000;
const inFlight = new Map();

function dedupAsync(key, fn) {
  if (inFlight.has(key)) return inFlight.get(key);
  let p;
  try {
    p = Promise.resolve(fn());
  } catch (err) {
    p = Promise.reject(err);
  }
  const tracked = p.finally(() => {
    if (inFlight.get(key) === tracked) inFlight.delete(key);
  });
  inFlight.set(key, tracked);
  return tracked;
}

function hydrateMemoryCacheFromDisk() {
  if (!cachedMd.text || !cachedReleasesJson.data) {
    const disk = readDocsCache();
    if (!cachedMd.text && disk.changelogMd) {
      cachedMd = { text: disk.changelogMd, at: disk.changelogAt || 0 };
    }
    if (!cachedReleasesJson.data && disk.releasesJson) {
      cachedReleasesJson = { data: disk.releasesJson, at: disk.releasesAt || 0 };
    }
  }
}

async function ensureReleasesJson(exePath, { refresh = false } = {}) {
  hydrateMemoryCacheFromDisk();
  const now = Date.now();
  if (
    !refresh &&
    cachedReleasesJson.data &&
    now - cachedReleasesJson.at <= CACHE_TTL_MS
  ) {
    return { ok: true, data: cachedReleasesJson.data, offlineFallback: false, error: '' };
  }

  return dedupAsync(`fetch:releases:${refresh ? '1' : '0'}`, async () => {
    const r = await fetchText(RELEASES_JSON_URL, exePath, {
      forceResetProxy: refresh,
    });
    if (r.ok) {
      try {
        const parsedJson = JSON.parse(r.text);
        const ts = Date.now();
        cachedReleasesJson = { data: parsedJson, at: ts };
        writeDocsCache({ releasesJson: parsedJson, releasesAt: ts });
        return { ok: true, data: parsedJson, offlineFallback: false, error: '' };
      } catch {
        // fall through
      }
    }
    if (cachedReleasesJson.data) {
      return {
        ok: true,
        data: cachedReleasesJson.data,
        offlineFallback: true,
        error: r.error || '无法连接官网 releases.json',
      };
    }
    return {
      ok: false,
      data: null,
      offlineFallback: false,
      error: r.error || '无法连接官网 releases.json',
    };
  });
}

async function ensureChangelogMd(exePath, { refresh = false } = {}) {
  hydrateMemoryCacheFromDisk();
  const now = Date.now();
  if (!refresh && cachedMd.text && now - cachedMd.at <= CACHE_TTL_MS) {
    return { ok: true, text: cachedMd.text, offlineFallback: false, error: '' };
  }

  return dedupAsync(`fetch:changelog:${refresh ? '1' : '0'}`, async () => {
    const m = await fetchText(CHANGELOG_MD_URL, exePath, {
      forceResetProxy: refresh,
    });
    if (m.ok) {
      const ts = Date.now();
      cachedMd = { text: m.text, at: ts };
      writeDocsCache({ changelogMd: m.text, changelogAt: ts });
      return { ok: true, text: m.text, offlineFallback: false, error: '' };
    }
    if (cachedMd.text) {
      return {
        ok: true,
        text: cachedMd.text,
        offlineFallback: true,
        error: m.error || '无法连接官网 changelog.md',
      };
    }
    return {
      ok: false,
      text: '',
      offlineFallback: false,
      error: m.error || '无法连接官网 changelog.md',
    };
  });
}

function buildDiagnostics() {
  hydrateMemoryCacheFromDisk();
  const now = Date.now();
  const newestCacheAt = Math.max(cachedMd.at || 0, cachedReleasesJson.at || 0);
  const zhStatus = getOfficialZhStatus();
  const mdLen = cachedMd.text ? cachedMd.text.length : 0;
  if (
    cachedDiagCounts.mdAt !== cachedMd.at ||
    cachedDiagCounts.mdLen !== mdLen ||
    cachedDiagCounts.relAt !== cachedReleasesJson.at
  ) {
    cachedDiagCounts = {
      mdAt: cachedMd.at,
      mdLen,
      relAt: cachedReleasesJson.at,
      counts: {
        hub: cachedMd.text ? parseChangelogSection(cachedMd.text, 'hub').length : 0,
        cli: cachedMd.text ? parseChangelogSection(cachedMd.text, 'cli').length : 0,
        ide: cachedMd.text ? parseChangelogSection(cachedMd.text, 'ide').length : 0,
        sdk: cachedMd.text ? parseChangelogSection(cachedMd.text, 'sdk').length : 0,
        models: cachedReleasesJson.data
          ? parseModelLaunches(cachedReleasesJson.data).length
          : 0,
      },
    };
  }
  return {
    pluginVersion: PLUGIN_VERSION,
    cacheAgeMs: newestCacheAt > 0 ? Math.max(0, now - newestCacheAt) : null,
    changelogCacheAt: cachedMd.at || null,
    releasesCacheAt: cachedReleasesJson.at || null,
    activeProxy: getActiveProxyInfo(),
    officialZhChunk: zhStatus.chunk,
    officialZhFetchedAt: zhStatus.fetchedAt,
    cachedReleaseCounts: { ...cachedDiagCounts.counts },
  };
}

async function getChangelogPayload({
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

  const dedupKey = `load:${safeSurface}:${safeCount}:${refresh ? '1' : '0'}`;
  return dedupAsync(dedupKey, async () => {
    if (refresh) resetProxyCache();
    const exePath = findLocalAntigravityExe();
    const settings = readSettings();

    // Run local checks + remote fetches concurrently so nothing blocks!
    const [localVersion, proxyHealth, scheduledTask, relRes, mdRes] =
      await Promise.all([
        readLocalAppVersion(exePath),
        checkProxyPatchHealth(exePath),
        getScheduledTaskStatus(),
        ensureReleasesJson(exePath, { refresh }),
        safeSurface === 'models'
          ? Promise.resolve({ ok: true, text: cachedMd.text, offlineFallback: false, error: '' })
          : ensureChangelogMd(exePath, { refresh }),
      ]);

    let fetchError = '';
    let offlineFallback = false;
    let releases = [];
    let models = [];
    let availableVersions = [];

    if (safeSurface === 'models') {
      offlineFallback = Boolean(relRes.offlineFallback);
      if (relRes.error) fetchError = relRes.error;
      const parsedModels = parseModelLaunches(relRes.data);
      models = await translateModelLaunchesToZh(
        parsedModels.slice(0, safeCount),
        exePath,
        { forceRefresh: refresh },
      );
      availableVersions = parsedModels.map((m) => m.id).slice(0, 30);
    } else {
      offlineFallback = Boolean(mdRes.offlineFallback || relRes.offlineFallback);
      if (mdRes.error) fetchError = mdRes.error;
      const parsed = mdRes.text ? parseChangelogSection(mdRes.text, safeSurface) : [];
      availableVersions = parsed.map((r) => r.version).slice(0, 30);
      const latestSurf = relRes.data?.latest?.[safeSurface];
      const officialHighlightsByVersion =
        latestSurf?.version && Array.isArray(latestSurf.highlights)
          ? { [normalizeVersion(latestSurf.version)]: latestSurf.highlights }
          : null;
      const translated = await translateReleasesToZh(
        parsed.slice(0, safeCount),
        exePath,
        safeSurface,
        { forceRefresh: refresh, officialHighlightsByVersion },
      );
      releases = translated.map(stripReleaseForMcp);
    }

    const officialLatest = relRes.data?.latest?.[safeSurface] || null;
    const latestModel = parseModelLaunches(relRes.data)[0] || null;
    const updateAvailable =
      safeSurface === 'hub' && localVersion && officialLatest?.version
        ? compareVersions(officialLatest.version, localVersion) > 0
        : null;

    const ts = safeSurface === 'models' ? cachedReleasesJson.at : cachedMd.at;

    return {
      ok: true,
      pluginVersion: PLUGIN_VERSION,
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
      availableVersions,
      diagnostics: buildDiagnostics(),
      recentEvents: getRecentEvents(15),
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
  });
}

async function computeRangeDiffPayload({
  surface = 'hub',
  fromVersion = '',
  toVersion = '',
  refresh = false,
} = {}) {
  const safeSurface = ['hub', 'cli', 'ide', 'sdk'].includes(surface)
    ? surface
    : 'hub';
  const exePath = findLocalAntigravityExe();
  const [localVersion, mdRes] = await Promise.all([
    safeSurface === 'hub' ? readLocalAppVersion(exePath) : Promise.resolve(''),
    ensureChangelogMd(exePath, { refresh }),
  ]);

  const parsed = mdRes.text ? parseChangelogSection(mdRes.text, safeSurface) : [];
  const latestVer = parsed[0]?.version || '';
  const effectiveTo = normalizeVersion(toVersion) || latestVer;
  let effectiveFrom = normalizeVersion(fromVersion);

  if (!effectiveFrom && parsed.length > 0) {
    if (
      safeSurface === 'hub' &&
      localVersion &&
      effectiveTo &&
      compareVersions(effectiveTo, localVersion) > 0
    ) {
      effectiveFrom = localVersion;
    } else if (parsed.length >= 2) {
      effectiveFrom = parsed[1].version;
    }
  }

  // Only translate releases in the selected span; allow official zh-CN dictionary fetch
  // (in-flight deduplicated) even on cold cache, while skipping slow batch machine translation unless refresh is requested.
  const matchedRaw =
    effectiveTo && (!effectiveFrom || compareVersions(effectiveTo, effectiveFrom) > 0)
      ? selectUpdatedReleases(parsed, effectiveFrom, effectiveTo).slice(0, 20)
      : [];
  const translated =
    matchedRaw.length > 0
      ? await translateReleasesToZh(matchedRaw, exePath, safeSurface, {
          forceRefresh: refresh,
          skipOfficialFetch: false,
          skipMachineTranslate: !refresh,
        })
      : [];

  const diff = buildRangeDiff(translated, effectiveFrom, effectiveTo, {
    surface: safeSurface,
  });
  // Ensure availableVersions always reflects the full surface version list (up to 30)
  diff.availableVersions = parsed.map((r) => r.version).slice(0, 30);
  if (!diff.fromVersion) diff.fromVersion = effectiveFrom;
  if (!diff.toVersion) diff.toVersion = effectiveTo;
  return diff;
}

async function computeSearchAllPayload({
  query = '',
  tag = 'all',
  surfaces = null,
  limit = 40,
} = {}) {
  const exePath = findLocalAntigravityExe();
  hydrateMemoryCacheFromDisk();

  const targetSurfaces =
    Array.isArray(surfaces) && surfaces.length > 0
      ? surfaces.filter((s) => ['hub', 'cli', 'ide', 'sdk', 'models'].includes(s))
      : ['hub', 'cli', 'ide', 'sdk', 'models'];

  const needsMd = targetSurfaces.some((s) => s !== 'models') && !cachedMd.text;
  const needsRel = targetSurfaces.includes('models') && !cachedReleasesJson.data;
  if (needsMd || needsRel) {
    await Promise.all([
      needsMd ? ensureChangelogMd(exePath, { refresh: false }) : Promise.resolve(),
      needsRel ? ensureReleasesJson(exePath, { refresh: false }) : Promise.resolve(),
    ]);
  }

  const cacheBySurface = {};
  await Promise.all(
    targetSurfaces.map(async (surf) => {
      if (surf === 'models') {
        const parsedModels = parseModelLaunches(cachedReleasesJson.data);
        cacheBySurface.models = await translateModelLaunchesToZh(
          parsedModels,
          exePath,
          { skipOfficialFetch: false, skipMachineTranslate: true },
        );
      } else {
        const parsed = cachedMd.text
          ? parseChangelogSection(cachedMd.text, surf)
          : [];
        const translated = await translateReleasesToZh(parsed, exePath, surf, {
          skipOfficialFetch: false,
          skipMachineTranslate: true,
        });
        cacheBySurface[surf] = translated.map(stripReleaseForMcp);
      }
    }),
  );

  return searchAcrossSurfaces(cacheBySurface, query, {
    tag,
    surfaces: targetSurfaces,
    limit,
  });
}

function runScheduledTaskAsync(taskName) {
  return new Promise((resolve, reject) => {
    execFile(
      'schtasks.exe',
      ['/Run', '/TN', taskName],
      { timeout: 4000, windowsHide: true },
      (err) => {
        if (err) reject(err);
        else resolve();
      },
    );
  });
}

async function triggerPreviewToast() {
  const dataPath = getPopupDataPath();
  const payload = await getChangelogPayload({
    surface: 'hub',
    count: 2,
    refresh: false,
  });
  const latest =
    payload.releases[0]?.version || payload.localVersion || 'latest';
  const prev = payload.releases[1]?.version || latest;
  writeJsonAtomic(
    dataPath,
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
      proxyHealth: payload.proxyHealth,
      settings: payload.settings,
      coreScriptPath: CORE_SCRIPT_PATH,
      nodeExePath: process.execPath,
    },
    { indent: 2 },
  );
  if (process.platform === 'win32') {
    try {
      await runScheduledTaskAsync('AntigravityChangelogOpen');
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
      '打开 Antigravity 应用内原生中文更新日志面板，查看本机版本、新模型上线动态、版本跨度升级简报、跨表面检索与代理补丁状态。',
    annotations: { readOnlyHint: true },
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
    name: 'query_changelog',
    title: '查询中文更新日志',
    description:
      '只读结构化查询 Antigravity 官方中文更新日志：支持按表面拉取最近版本、跨全表面关键词/标签检索，或指定 fromVersion/toVersion 生成版本跨度升级简报。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        surface: {
          type: 'string',
          enum: ['hub', 'cli', 'ide', 'sdk', 'models', 'all'],
        },
        query: { type: 'string' },
        tag: {
          type: 'string',
          enum: ['all', 'windows', 'change', 'mcp', 'fix', 'feature'],
        },
        fromVersion: { type: 'string' },
        toVersion: { type: 'string' },
        count: { type: 'integer', minimum: 1, maximum: 15 },
        refresh: { type: 'boolean' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'check_antigravity_health',
    title: '本机版本与代理健康体检',
    description:
      '只读检查本机 Antigravity 客户端版本 vs 官网最新版本、最新模型动态、代理补丁与本地端口健康状态、后台计划任务状态及最近更新/代理事件账本。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        refresh: { type: 'boolean' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'changelog_panel_action',
    title: 'Changelog Panel Action',
    description:
      'App-only tool for the Antigravity changelog panel: load releases/models, compute range diff, search across surfaces, check/repair proxy patch, save settings/theme, toggle scheduled task, preview toast, or clear cache.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'load',
            'range_diff',
            'search_all',
            'proxy_check',
            'proxy_repair',
            'save_settings',
            'save_theme',
            'toggle_task',
            'trigger_toast',
            'clear_cache',
          ],
        },
        surface: {
          type: 'string',
          enum: ['hub', 'cli', 'ide', 'sdk', 'models'],
        },
        surfaces: {
          type: 'array',
          items: { type: 'string', enum: ['hub', 'cli', 'ide', 'sdk', 'models'] },
        },
        count: { type: 'integer', minimum: 1, maximum: 15 },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
        refresh: { type: 'boolean' },
        reload: { type: 'boolean' },
        fromVersion: { type: 'string' },
        toVersion: { type: 'string' },
        query: { type: 'string' },
        tag: {
          type: 'string',
          enum: ['all', 'windows', 'change', 'mcp', 'fix', 'feature'],
        },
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
    description: '自包含中文更新日志、跨版对比与代理体检面板，实时对齐官网。',
    mimeType: APP_MIME,
    _meta: { ui: UI_META },
  },
];

function toolError(id, message) {
  return {
    jsonrpc: '2.0',
    id,
    result: {
      isError: true,
      content: [{ type: 'text', text: message }],
      structuredContent: { ok: false, error: message },
    },
  };
}

async function handleRequest(msg) {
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
            version: PLUGIN_VERSION,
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
    if (method === 'resources/templates/list') {
      return { jsonrpc: '2.0', id, result: { resourceTemplates: [] } };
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
              text: buildPanelHtml({ version: PLUGIN_VERSION }),
              _meta: { ui: UI_META },
            },
          ],
        },
      };
    }

    if (method === 'tools/call') {
      const name = params?.name;
      const args = params?.arguments && typeof params.arguments === 'object'
        ? params.arguments
        : {};

      if (name === 'open_changelog_panel') {
        const data = await getChangelogPayload({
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

      if (name === 'query_changelog') {
        const surface = args.surface || 'hub';
        if (args.fromVersion || args.toVersion) {
          const diff = await computeRangeDiffPayload({
            surface: surface === 'all' || surface === 'models' ? 'hub' : surface,
            fromVersion: args.fromVersion || '',
            toVersion: args.toVersion || '',
            refresh: Boolean(args.refresh),
          });
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [
                {
                  type: 'text',
                  text:
                    diff.markdown ||
                    diff.emptyReason ||
                    `区间对比完成（共 ${diff.releaseCount} 个版本）`,
                },
              ],
              structuredContent: diff,
            },
          };
        }

        if ((args.query && String(args.query).trim()) || (args.tag && args.tag !== 'all')) {
          const surfaces =
            surface && surface !== 'all' ? [surface] : ['hub', 'cli', 'ide', 'sdk', 'models'];
          const searchRes = await computeSearchAllPayload({
            query: args.query || '',
            tag: args.tag || 'all',
            surfaces,
            limit: args.count ? Math.max(10, Number(args.count) * 4) : 40,
          });
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [
                {
                  type: 'text',
                  text: `跨表面检索完成：命中 ${searchRes.totalMatches} 条记录（返回 ${searchRes.results.length} 条）。`,
                },
              ],
              structuredContent: searchRes,
            },
          };
        }

        const data = await getChangelogPayload({
          surface: surface === 'all' ? 'hub' : surface,
          count: args.count || 5,
          refresh: Boolean(args.refresh),
        });
        const textSummary =
          data.surface === 'models'
            ? `共获取 ${data.models.length} 条新模型动态，最新模型：${data.models[0]?.name || '无'}。`
            : `共获取 ${data.surface} 最近 ${data.releases.length} 个版本更新，最新 v${data.releases[0]?.version || '?'}。`;
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: textSummary }],
            structuredContent: data,
          },
        };
      }

      if (name === 'check_antigravity_health') {
        const refresh = Boolean(args.refresh);
        if (refresh) resetProxyCache();
        const exePath = findLocalAntigravityExe();
        const [localVersion, proxyHealth, scheduledTask, relRes] = await Promise.all([
          readLocalAppVersion(exePath),
          checkProxyPatchHealth(exePath),
          getScheduledTaskStatus(),
          ensureReleasesJson(exePath, { refresh }),
        ]);
        const officialLatest = relRes.data?.latest?.hub || null;
        const latestModel = parseModelLaunches(relRes.data)[0] || null;
        const updateAvailable =
          localVersion && officialLatest?.version
            ? compareVersions(officialLatest.version, localVersion) > 0
            : null;
        const payload = {
          ok: true,
          pluginVersion: PLUGIN_VERSION,
          localVersion: localVersion || null,
          officialLatest,
          latestModel,
          updateAvailable,
          proxyHealth,
          scheduledTask,
          settings: readSettings(),
          diagnostics: buildDiagnostics(),
          recentEvents: getRecentEvents(15),
          offlineFallback: Boolean(relRes.offlineFallback),
          error: relRes.error || undefined,
        };
        const textSummary = `本机 Antigravity v${payload.localVersion || '未检测'}，官网最新 v${officialLatest?.version || '未知'}，代理体检：${proxyHealth.summary}，计划任务：${scheduledTask.state}。`;
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: textSummary }],
            structuredContent: payload,
          },
        };
      }

      if (name === 'changelog_panel_action') {
        const action = typeof args.action === 'string' ? args.action : '';

        if (action === 'save_theme') {
          try {
            const snap = {
              theme: args.theme === 'light' ? 'light' : 'dark',
              variables:
                args.variables && typeof args.variables === 'object'
                  ? args.variables
                  : {},
              savedAt: new Date().toISOString(),
            };
            writeJsonAtomic(getThemeSnapshotPath(), snap, { indent: 2 });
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

        if (action === 'proxy_check') {
          const health = await checkProxyPatchHealth(findLocalAntigravityExe());
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: health.summary }],
              structuredContent: {
                ok: true,
                health,
                diagnostics: buildDiagnostics(),
                recentEvents: getRecentEvents(15),
              },
            },
          };
        }

        if (action === 'proxy_repair') {
          const res = await repairProxyPatch(findLocalAntigravityExe());
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: res.summary || res.error || '' }],
              structuredContent: {
                ...res,
                diagnostics: buildDiagnostics(),
                recentEvents: getRecentEvents(15),
              },
            },
          };
        }

        if (action === 'save_settings') {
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

        if (action === 'toggle_task') {
          const res = await setScheduledTaskEnabled(Boolean(args.enabled));
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [
                {
                  type: 'text',
                  text: res.ok ? 'task updated' : res.error || 'failed',
                },
              ],
              structuredContent: res,
            },
          };
        }

        if (action === 'trigger_toast') {
          const r = await triggerPreviewToast();
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: r.ok ? 'ok' : r.error || 'failed' }],
              structuredContent: r,
            },
          };
        }

        if (action === 'range_diff') {
          const diff = await computeRangeDiffPayload({
            surface: args.surface || 'hub',
            fromVersion: args.fromVersion || '',
            toVersion: args.toVersion || '',
            refresh: Boolean(args.refresh),
          });
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [
                {
                  type: 'text',
                  text:
                    diff.markdown ||
                    diff.emptyReason ||
                    `对比 ${diff.fromVersion} -> ${diff.toVersion}`,
                },
              ],
              structuredContent: diff,
            },
          };
        }

        if (action === 'search_all') {
          const res = await computeSearchAllPayload({
            query: args.query || '',
            tag: args.tag || 'all',
            surfaces: args.surfaces || null,
            limit: args.limit || 40,
          });
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [
                {
                  type: 'text',
                  text: `search matched ${res.totalMatches} entries`,
                },
              ],
              structuredContent: res,
            },
          };
        }

        if (action === 'clear_cache') {
          const cleared = clearAllCaches();
          cachedMd = { text: '', at: 0 };
          cachedReleasesJson = { data: null, at: 0 };
          const shouldReload = args.reload !== false;
          const payload = shouldReload
            ? await getChangelogPayload({
                surface: args.surface || 'hub',
                count: args.count || 5,
                refresh: true,
              })
            : undefined;
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [
                {
                  type: 'text',
                  text: `已清理缓存（${cleared.clearedFiles.length} 个文件）`,
                },
              ],
              structuredContent: {
                ok: true,
                clearedFiles: cleared.clearedFiles,
                diagnostics: payload?.diagnostics || buildDiagnostics(),
                recentEvents: payload?.recentEvents || getRecentEvents(15),
                ...(payload ? { payload } : {}),
              },
            },
          };
        }

        if (action === 'load') {
          const data = await getChangelogPayload({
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

        return toolError(id, `Unknown action: ${action || '(empty)'}`);
      }

      return toolError(id, `Unknown tool: ${name || '(empty)'}`);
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

let pendingOps = 0;
let stdinClosed = false;

function maybeExit() {
  if (stdinClosed && pendingOps === 0) {
    process.exit(0);
  }
}

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    return;
  }
  pendingOps++;
  Promise.resolve()
    .then(() => handleRequest(msg))
    .then((resp) => {
      if (resp) {
        process.stdout.write(JSON.stringify(resp) + '\n');
      }
    })
    .catch((err) => {
      if (msg?.id !== undefined) {
        process.stdout.write(
          JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            error: {
              code: -32603,
              message: `Internal error: ${String(err?.message || err)}`,
            },
          }) + '\n',
        );
      }
    })
    .finally(() => {
      pendingOps--;
      maybeExit();
    });
});

rl.on('close', () => {
  stdinClosed = true;
  maybeExit();
});
