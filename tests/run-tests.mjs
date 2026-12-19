import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, '..');

// Isolate all state/cache reads & writes in a fresh temp directory
const TMP_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-changelog-test-'));
process.env.AGY_CHANGELOG_STATE_DIR = TMP_STATE_DIR;

const core = await import(
  pathToFileURL(path.join(REPO_ROOT, 'scripts', 'changelog-core.mjs')).href
);
const { buildPanelHtml } = await import(
  pathToFileURL(path.join(REPO_ROOT, 'scripts', 'panel-ui.mjs')).href
);

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err?.stack || err}`);
  }
}

console.log('=== 1. Manifest, Portability & Static Security Audit ===');

test('plugin.json, hooks.json, mcp_config.json are valid and portable', () => {
  const plugin = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'plugin.json'), 'utf8'));
  const hooks = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'hooks.json'), 'utf8'));
  const mcp = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'mcp_config.json'), 'utf8'));

  assert.equal(plugin.name, 'antigravity-changelog-cn');
  assert.match(plugin.version, /^\d+\.\d+\.\d+$/);
  assert.ok(fs.existsSync(path.join(REPO_ROOT, plugin.logo)));
  assert.equal(hooks['antigravity-changelog-cn'].SessionStart[0].command, 'node scripts/session-start.mjs');
  assert.equal(mcp.mcpServers.changelog.args[0], '${PLUGIN_ROOT}/scripts/mcp-server.mjs');
});

test('Zero hardcoded personal paths or unsafe eval/vm across repository', () => {
  const filesToScan = [
    'plugin.json',
    'hooks.json',
    'mcp_config.json',
    'README.md',
    'SECURITY.md',
    'install.ps1',
    'uninstall.ps1',
    'skills/changelog-cn/SKILL.md',
    'scripts/changelog-core.mjs',
    'scripts/mcp-server.mjs',
    'scripts/panel-ui.mjs',
    'scripts/popup-worker.mjs',
    'scripts/session-start.mjs',
    'scripts/toast-popup.ps1',
    'scripts/run-hidden.vbs',
    'scripts/open-popup-hidden.vbs',
  ];
  const codeExtRe = /\.(?:mjs|js|ps1|vbs|json)$/i;
  for (const rel of filesToScan) {
    const content = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
    assert.ok(!/C:\\Users\\[A-Za-z0-9._-]+\\/i.test(content), `Hardcoded user path found in ${rel}`);
    if (codeExtRe.test(rel)) {
      assert.ok(!/\bnode:vm\b|vm\.runInNewContext|\beval\s*\(/i.test(content), `Dynamic code exec found in ${rel}`);
    }
  }
});

test('All JS modules pass node --check syntax verification', () => {
  for (const f of [
    'changelog-core.mjs',
    'mcp-server.mjs',
    'panel-ui.mjs',
    'popup-worker.mjs',
    'session-start.mjs',
  ]) {
    execFileSync(process.execPath, ['--check', path.join(REPO_ROOT, 'scripts', f)], {
      stdio: 'ignore',
    });
  }
});

if (process.platform === 'win32') {
  test('PowerShell 5.1 scripts have single UTF-8 BOM and 0 parse errors', () => {
    for (const rel of ['scripts/toast-popup.ps1', 'install.ps1', 'uninstall.ps1']) {
      const full = path.join(REPO_ROOT, rel);
      const buf = fs.readFileSync(full);
      assert.equal(buf[0], 0xef, `${rel} missing UTF-8 BOM`);
      assert.equal(buf[1], 0xbb, `${rel} missing UTF-8 BOM`);
      assert.equal(buf[2], 0xbf, `${rel} missing UTF-8 BOM`);
      assert.ok(!(buf[3] === 0xef && buf[4] === 0xbb && buf[5] === 0xbf), `${rel} has duplicate UTF-8 BOM`);
      const out = execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          '$errs=$null; [void][System.Management.Automation.Language.Parser]::ParseFile($env:TARGET_PS1,[ref]$null,[ref]$errs); Write-Output $errs.Count',
        ],
        {
          encoding: 'utf8',
          env: { ...process.env, TARGET_PS1: full },
          windowsHide: true,
        },
      ).trim();
      assert.equal(out, '0', `${rel} PowerShell parse errors: ${out}`);
    }
  });
}

console.log('\n=== 2. Core Engine, Static Parser & Digest Tests ===');

test('normalizeVersion & compareVersions handle 2/3/4-part semver accurately', () => {
  assert.equal(core.normalizeVersion('v2.42.0.0'), '2.42.0');
  assert.equal(core.normalizeVersion('2.41.3'), '2.41.3');
  assert.equal(core.compareVersions('2.42.0', '2.41.1'), 1);
  assert.equal(core.compareVersions('2.41.1', '2.42.0'), -1);
  assert.equal(core.compareVersions('2.42.0', 'v2.42.0.0'), 0);
});

test('parseViteJsonModule parses Vite JSON.parse modules statically without eval', () => {
  const sample = `var e=JSON.parse('{"hub/2.42.0":{"description":"分区设置","summary":"新增 <code>Add to Chat</code>。","improvements":["a\\\\nb"],"fixes":[]}}'),t=JSON.parse(\`{}\`);export{e as releases};`;
  const parsed = core.parseViteJsonModule(sample);
  assert.equal(parsed['hub/2.42.0'].description, '分区设置');
  assert.equal(parsed['hub/2.42.0'].improvements[0], 'a\nb');
  assert.equal(core.parseViteJsonModule('console.log(1)'), null);
});

test('parseChangelogSection & selectUpdatedReleases extract versions cleanly', () => {
  const md = [
    '## Antigravity App',
    '### [v2.42.0](#rel-hub-2.42.0)',
    'December 17, 2026',
    '**Sectioned settings and pinch zoom**',
    'Summary paragraph here.',
    '**Improvements**',
    '- Settings are now organized into sections.',
    '- Images now support pinch zoom.',
    '**Fixes**',
    '- Fixed Windows plugin folder lock.',
    '### [v2.41.0](#rel-hub-2.41.0)',
    'December 10, 2026',
    '**Older release**',
    '**Fixes**',
    '- Minor bug fix.',
  ].join('\n');

  const rels = core.parseChangelogSection(md, 'hub');
  assert.equal(rels.length, 2);
  assert.equal(rels[0].version, '2.42.0');
  assert.equal(rels[0].improvements.length, 2);
  assert.equal(rels[0].fixes.length, 1);

  const updated = core.selectUpdatedReleases(rels, '2.41.0', '2.42.0');
  assert.equal(updated.length, 1);
  assert.equal(updated[0].version, '2.42.0');
});

test('extractReleaseDigest anchors headline features, tags Windows/critical fixes, avoids duplicate leads', () => {
  const release = {
    version: '2.42.0',
    headline: 'Sectioned settings and pinch zoom',
    zhHeadline: '分区设置、全新设计的侧边栏以及整合后的权限预设',
    summary: 'Adds sectioned settings and redesigned sidebar.',
    zhSummary: '本次发布新增了分区设置、全新设计的侧边栏以及整合后的“请求审核”权限预设，共计包含 5 项改进和 3 项修复。',
    improvements: [
      'Settings are now organized into Preferences, Agent, and System sections.',
      'Enabled redesigned sidebar with pinned groups.',
      'Moved plugins into collapsible section in redesigned sidebar.',
      'Consolidated Default and Request Review presets into Request Review.',
      'Minor spacing tweak in footer.',
    ],
    zhImprovements: [
      '设置现已按“偏好设置”、“Agent”和“系统”分区组织，新增专属的“语音”和“权限”界面。',
      '启用了全新设计的侧边栏，默认按状态对对话分组并新增“已固定”分区。',
      '将全新设计的侧边栏中的插件入口移至可折叠分区。',
      '将“默认”与“请求审核”权限预设整合为单一的默认“请求审核”预设。',
      '微调页脚图标间距文案。',
    ],
    fixes: [
      'Fixed minor button border color.',
      'Fixed active file watcher locking plugin folder on Windows causing install failure.',
      'Fixed adding MCP server overwriting unreadable config and clearing entries.',
    ],
    zhFixes: [
      '修复了一个细微按钮边框颜色显示问题。',
      '修复了 Windows 上活跃的文件监视器可能锁定插件文件夹，导致插件安装、更新或卸载失败的问题。',
      '修复了添加 MCP 服务器时可能覆盖无法读取的 MCP 配置文件，导致现有服务器条目被清空的问题。',
    ],
    patches: [],
    zhPatches: [],
  };

  const dg = core.extractReleaseDigest(release, {
    officialHighlights: [release.improvements[0]],
    platform: 'win32',
  });
  assert.ok(dg.tldr && !dg.tldr.includes('共计包含 5 项改进'));
  assert.ok(dg.items.length >= 4 && dg.items.length <= 6);

  const leads = dg.items.map((i) => i.lead).filter(Boolean);
  assert.equal(new Set(leads).size, leads.length, 'Digest leads must be distinct');
  assert.ok(dg.items.some((i) => i.lead === '分区设置'));
  assert.ok(dg.items.some((i) => i.kind === 'fix' && i.platformTag === 'Windows'));
  assert.ok(!dg.items.some((i) => i.body.includes('细微按钮边框')));
});

test('Settings & offline docs cache persist atomically and sanitize invalid inputs', () => {
  const saved = core.writeSettings({
    autoPopup: false,
    defaultMode: 'bi',
    autoCloseSeconds: 9999,
    preUpdateNotice: true,
  });
  assert.equal(saved.autoPopup, false);
  assert.equal(saved.defaultMode, 'bi');
  assert.equal(saved.autoCloseSeconds, 300); // clamped
  assert.equal(saved.preUpdateNotice, true);

  const bad = core.writeSettings({ defaultMode: 'xss', autoCloseSeconds: -5 });
  assert.equal(bad.defaultMode, 'zh');
  assert.equal(bad.autoCloseSeconds, 0);

  core.writeDocsCache({ changelogMd: '# test', changelogAt: 12345 });
  const cache = core.readDocsCache();
  assert.equal(cache.changelogMd, '# test');
  assert.equal(cache.changelogAt, 12345);
});

test('parseModelLaunches deduplicates and normalizes model URLs', () => {
  const models = core.parseModelLaunches({
    releases: [
      {
        product: 'models',
        version: 'gemini-helium',
        description: 'Gemini Helium',
        date: '2026-12-18',
        summary: 'Fast execution',
        surfaces: ['hub', 'cli'],
        url: '/docs/changelog/?tab=hub#rel-models-gemini-helium',
        link: '/blog/gemini-helium',
      },
      {
        product: 'models',
        version: 'gemini-helium',
        description: 'Duplicate',
        date: '2026-12-18',
      },
    ],
  });
  assert.equal(models.length, 1);
  assert.equal(models[0].url, 'https://antigravity.google/docs/changelog/?tab=hub#rel-models-gemini-helium');
  assert.equal(models[0].blogUrl, 'https://antigravity.google/blog/gemini-helium');
});

test('Scheduled task validator rejects shell injection task names', () => {
  const status = core.getScheduledTaskStatus('bad; calc.exe');
  assert.equal(status.state, 'Invalid');
  const toggle = core.setScheduledTaskEnabled(true, 'bad & calc');
  assert.equal(toggle.ok, false);
});

console.log('\n=== 3. UI HTML, Hook Zero-Injection & MCP Protocol Tests ===');

test('panel-ui.mjs renders complete HTML with valid inline JS, digest box, settings drawer, and https-only link guard', () => {
  const html = buildPanelHtml();
  assert.ok(html.includes('<!doctype html>'));
  assert.ok(html.includes('settingsDrawer'));
  assert.ok(html.includes('digest-box'));
  assert.ok(html.includes('data-cat="imp"'));
  assert.ok(html.includes('startsWith("https://")'));
  const m = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(m && m[1].length > 1000, 'Inline <script> block missing');
  const tmpJs = path.join(TMP_STATE_DIR, 'panel-inline.js');
  fs.writeFileSync(tmpJs, m[1], 'utf8');
  execFileSync(process.execPath, ['--check', tmpJs], { stdio: 'ignore' });
});

test('session-start.mjs hook ALWAYS outputs strictly {} (zero conversation injection)', () => {
  const out = execFileSync(
    process.execPath,
    [path.join(REPO_ROOT, 'scripts', 'session-start.mjs')],
    {
      input: '{"session_id":"test"}\n',
      encoding: 'utf8',
      env: {
        ...process.env,
        AGY_CHANGELOG_STATE_DIR: TMP_STATE_DIR,
        ANTIGRAVITY_EXE_PATH: path.join(TMP_STATE_DIR, 'nonexistent.exe'),
      },
      windowsHide: true,
    },
  );
  assert.equal(out.trim(), '{}');
});

test('mcp-server.mjs handles initialize, tools/list, resources/read, save_settings, proxy_check', () => {
  const reqs = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
    { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
    { jsonrpc: '2.0', id: 3, method: 'resources/read', params: { uri: 'ui://antigravity-changelog-cn/panel.html' } },
    {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'changelog_panel_action',
        arguments: { action: 'save_settings', settings: { autoCloseSeconds: 30, defaultMode: 'zh' } },
      },
    },
    {
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'changelog_panel_action', arguments: { action: 'proxy_check' } },
    },
  ]
    .map((r) => JSON.stringify(r))
    .join('\n') + '\n';

  const out = execFileSync(
    process.execPath,
    [path.join(REPO_ROOT, 'scripts', 'mcp-server.mjs')],
    {
      input: reqs,
      encoding: 'utf8',
      env: { ...process.env, AGY_CHANGELOG_STATE_DIR: TMP_STATE_DIR },
      windowsHide: true,
    },
  );

  const resps = out
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
  assert.equal(resps.length, 5);
  assert.equal(resps[0].result.serverInfo.version, '1.5.0');
  assert.equal(resps[1].result.tools.length, 2);
  assert.ok(resps[2].result.contents[0].text.includes('Antigravity 中文更新日志'));
  assert.equal(resps[3].result.structuredContent.settings.autoCloseSeconds, 30);
  assert.equal(resps[4].result.structuredContent.ok, true);
});

// Cleanup isolated temp directory
try {
  fs.rmSync(TMP_STATE_DIR, { recursive: true, force: true });
} catch {
  // ignore
}

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
