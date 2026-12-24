import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, '..');

// Isolate all state/cache reads & writes in a fresh temp directory
const TMP_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-changelog-test-'));
process.env.AGY_CHANGELOG_STATE_DIR = TMP_STATE_DIR;

const core = await import(
  pathToFileURL(path.join(REPO_ROOT, 'scripts', 'changelog-core.mjs')).href
);
const worker = await import(
  pathToFileURL(path.join(REPO_ROOT, 'scripts', 'popup-worker.mjs')).href
);
const panelUiMod = await import(
  pathToFileURL(path.join(REPO_ROOT, 'scripts', 'panel-ui.mjs')).href
);
const { buildPanelHtml } = panelUiMod;

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err?.stack || err}`);
  }
}

console.log('=== 1. Manifest, Portability & Static Security Audit ===');

await test('plugin.json (v2.0.0), hooks.json, mcp_config.json are valid and portable', () => {
  const plugin = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'plugin.json'), 'utf8'));
  const hooks = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'hooks.json'), 'utf8'));
  const mcp = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'mcp_config.json'), 'utf8'));

  assert.equal(plugin.name, 'antigravity-changelog-cn');
  assert.equal(plugin.version, '2.0.0');
  assert.ok(fs.existsSync(path.join(REPO_ROOT, plugin.logo)));
  assert.ok(Array.isArray(plugin.suggestedPrompts) && plugin.suggestedPrompts.length === 3);
  const allowedKeys = new Set(['name', 'displayName', 'version', 'description', 'logo', 'suggestedPrompts']);
  for (const k of Object.keys(plugin)) {
    assert.ok(allowedKeys.has(k), `Unexpected plugin.json field: ${k}`);
  }
  assert.equal(hooks['antigravity-changelog-cn'].SessionStart[0].command, 'node scripts/session-start.mjs');
  assert.equal(mcp.mcpServers.changelog.args[0], '${PLUGIN_ROOT}/scripts/mcp-server.mjs');
});

await test('Zero hardcoded personal paths or unsafe eval/vm across repository', () => {
  const filesToScan = [
    'plugin.json',
    'hooks.json',
    'mcp_config.json',
    'README.md',
    'CHANGELOG.md',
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

await test('All JS modules pass node --check syntax verification', () => {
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

await test('session-start.mjs uses safe env var ($env:AGY_VBS_PATH) for fallback ShellExecute', () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, 'scripts', 'session-start.mjs'), 'utf8');
  assert.ok(src.includes('AGY_VBS_PATH'), 'session-start.mjs must pass VBS path via env var');
  assert.ok(!src.includes('ShellExecute(\'wscript.exe\', \'//B //Nologo "${esc(vbs)}"\''), 'unsafe interpolation found');
});

if (process.platform === 'win32') {
  await test('PowerShell 5.1 scripts have single UTF-8 BOM and 0 parse errors', () => {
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

console.log('\n=== 2. Core Engine, Parsing Boundaries, Entities & Digest Tests ===');

await test('normalizeVersion & compareVersions handle 2/3/4-part semver accurately', () => {
  assert.equal(core.normalizeVersion('v2.42.0.0'), '2.42.0');
  assert.equal(core.normalizeVersion('v2.42.0.1'), '2.42.0.1');
  assert.equal(core.normalizeVersion('2.41.3'), '2.41.3');
  assert.equal(core.compareVersions('2.42.0.1', '2.42.0'), 1);
  assert.equal(core.compareVersions('2.42.0', '2.41.1'), 1);
  assert.equal(core.compareVersions('2.41.1', '2.42.0'), -1);
  assert.equal(core.compareVersions('2.42.0', 'v2.42.0.0'), 0);
});

await test('parseViteJsonModule tolerates multiple JSON.parse(...) and selects releases dictionary', () => {
  const sample = [
    `const meta = JSON.parse('{"version":1}');`,
    `const broken = JSON.parse('not-json');`,
    `var e=JSON.parse('{"hub/2.42.0":{"description":"分区设置","summary":"新增 <code>Add to Chat</code>。","improvements":["a\\\\nb"],"fixes":[]}}'),t=JSON.parse(\`{"empty":true}\`);export{e as releases};`,
  ].join('\n');
  const parsed = core.parseViteJsonModule(sample);
  assert.equal(parsed['hub/2.42.0'].description, '分区设置');
  assert.equal(parsed['hub/2.42.0'].improvements[0], 'a\nb');
  assert.equal(core.parseViteJsonModule('console.log(1)'), null);
});

await test('cleanOfficialHtml decodes decimal, hex, named (&mdash;/&ndash;) entities, blocks NUL/control chars, and decodes &amp; last', () => {
  const html =
    '<p>Google&#x27;s <strong>Antigravity</strong> &mdash; v2.0 &ndash; <code>mcp</code>&#8217;s &amp;lt;tag&amp;gt; &hellip; &nbsp;ok A&#0;&#x07;B</p>';
  const cleaned = core.cleanOfficialHtml(html);
  assert.ok(cleaned.includes("Google's Antigravity — v2.0 – `mcp`’s &lt;tag&gt; …  ok AB"));
  assert.ok(!cleaned.includes('\u0000'), 'NUL char must never be injected by &#0;');
  assert.ok(!cleaned.includes('\u0007'), 'Control char must never be injected by &#x07;');
});

await test('parseChangelogSection handles 4-part versions, unlinked headers, bold headlines, and indented sub-lists', () => {
  const md = [
    '## Antigravity App',
    '### [v2.42.0.1](#rel-hub-2.42.0.1)',
    'December 20, 2026',
    '**Sectioned settings and pinch zoom**',
    'Summary paragraph here.',
    '**Improvements**',
    '- Settings are now organized into sections.',
    '  - Added dedicated Voice section.',
    '  - Added Permissions presets.',
    '  Continuation line for settings.',
    '- Images now support pinch zoom.',
    '**Fixes**',
    '- Fixed Windows plugin folder lock.',
    '  - Especially during MCP reinstall.',
    '**Patches**',
    '- Hotfix patch for startup crash.',
    '### v2.41.5',
    'December 15, 2026',
    '### Unlinked header title',
    '**Fixes**',
    '- Fixed OAuth refresh timeout.',
    '### 2.41.4',
    'December 10, 2026',
    '**Older release**',
    '**Fixes**',
    '- Minor bug fix.',
  ].join('\n');

  const rels = core.parseChangelogSection(md, 'hub');
  assert.equal(rels.length, 3);
  assert.equal(rels[0].version, '2.42.0.1');
  assert.equal(rels[0].headline, 'Sectioned settings and pinch zoom');
  assert.equal(rels[0].improvements.length, 2);
  assert.ok(rels[0].improvements[0].includes('Added dedicated Voice section.'));
  assert.ok(rels[0].improvements[0].includes('Added Permissions presets.'));
  assert.ok(rels[0].improvements[0].includes('Continuation line for settings.'));
  assert.equal(rels[0].fixes.length, 1);
  assert.ok(rels[0].fixes[0].includes('Especially during MCP reinstall.'));
  assert.equal(rels[0].patches.length, 1);

  assert.equal(rels[1].version, '2.41.5');
  assert.equal(rels[1].headline, 'Unlinked header title');
  assert.equal(rels[2].version, '2.41.4');
  assert.equal(rels[2].headline, 'Older release');

  // Regression test (QA P0): inline bold segments must NOT be misparsed as a bold headline
  const multiBoldMd = [
    '## Antigravity App',
    '### v2.43.0',
    'December 22, 2026',
    '**Note** this paragraph ends with **bold**',
    '**Fixes**',
    '- Fixed something.',
  ].join('\n');
  const multiBoldRels = core.parseChangelogSection(multiBoldMd, 'hub');
  assert.equal(multiBoldRels[0].headline, '');
  assert.equal(multiBoldRels[0].summary, '**Note** this paragraph ends with **bold**');

  const updated = core.selectUpdatedReleases(rels, '2.41.4', '2.42.0.1');
  assert.equal(updated.length, 2);
  assert.equal(updated[0].version, '2.42.0.1');
  assert.equal(updated[1].version, '2.41.5');
});

await test('extractReleaseDigest anchors headline features, tags Windows/critical fixes, avoids duplicate leads', () => {
  const release = {
    version: '2.42.0',
    headline: 'Sectioned settings and pinch zoom',
    zhHeadline: '分区设置、全新设计的侧边栏以及整合后的权限预设',
    summary: 'Adds sectioned settings and redesigned sidebar.',
    zhSummary:
      '本次发布新增了分区设置、全新设计的侧边栏以及整合后的“请求审核”权限预设，共计包含 5 项改进和 3 项修复。',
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

await test('parseModelLaunches deduplicates and normalizes model URLs', () => {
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
  assert.equal(
    models[0].url,
    'https://antigravity.google/docs/changelog/?tab=hub#rel-models-gemini-helium',
  );
  assert.equal(models[0].blogUrl, 'https://antigravity.google/blog/gemini-helium');
});

console.log('\n=== 3. v2.0 Pure Functions: buildRangeDiff & searchAcrossSurfaces ===');

const SAMPLE_RELEASES = [
  {
    version: '2.42.0',
    date: 'December 17, 2026',
    headline: 'Sectioned settings and MCP improvements',
    zhHeadline: '分区设置与 MCP 工具增强',
    summary: 'Adds sectioned settings.',
    zhSummary: '本次发布新增了分区设置与 MCP 工具增强。',
    improvements: [
      'Settings are now organized into sections.',
      'Default permission preset changed to Request Review.',
    ],
    zhImprovements: [
      '设置现已按分区组织。',
      '默认行为改为统一使用“请求审核”权限预设。',
    ],
    fixes: [
      'Fixed Windows file watcher locking plugin folder.',
      'Fixed OAuth crash on token refresh.',
    ],
    zhFixes: [
      '修复 Windows 文件监视器锁定插件文件夹导致安装失败的问题。',
      '修复令牌刷新时发生崩溃的问题。',
    ],
    patches: ['Patched MCP schema validation edge case.'],
    zhPatches: ['补丁修复 MCP 架构校验边界问题。'],
    url: 'https://antigravity.google/docs/changelog?tab=hub#rel-hub-2.42.0',
    zhSource: 'official',
  },
  {
    version: '2.41.1',
    date: 'December 12, 2026',
    headline: 'Pinch zoom and proxy fixes',
    zhHeadline: '图片捏合缩放与代理修复',
    summary: 'Supports pinch zoom.',
    zhSummary: '新增图片捏合缩放支持。',
    improvements: ['Images now support pinch zoom on trackpad.'],
    zhImprovements: ['新增图片触控板捏合缩放支持。'],
    fixes: ['Fixed proxy timeout on slow TLS handshake.'],
    zhFixes: ['修复慢速 TLS 握手时代理超时的问题。'],
    patches: [],
    zhPatches: [],
    url: 'https://antigravity.google/docs/changelog?tab=hub#rel-hub-2.41.1',
    zhSource: 'official',
  },
  {
    version: '2.40.0',
    date: 'December 01, 2026',
    headline: 'Baseline version',
    zhHeadline: '基线版本',
    summary: 'Initial baseline.',
    zhSummary: '基线版本。',
    improvements: ['Baseline feature.'],
    zhImprovements: ['基线特性。'],
    fixes: [],
    zhFixes: [],
    patches: [],
    zhPatches: [],
    url: 'https://antigravity.google/docs/changelog?tab=hub#rel-hub-2.40.0',
    zhSource: 'official',
  },
];

await test('buildRangeDiff aggregates multi-version span into 4 groups + Markdown and handles empty/equal spans', () => {
  const diff = core.buildRangeDiff(SAMPLE_RELEASES, '2.40.0', '2.42.0', {
    platform: 'win32',
    surface: 'hub',
  });
  assert.equal(diff.ok, true);
  assert.equal(diff.releaseCount, 2);
  assert.deepEqual(diff.versions, ['2.42.0', '2.41.1']);
  assert.equal(diff.totalImprovements, 3);
  assert.equal(diff.totalFixes, 3);
  assert.equal(diff.totalPatches, 1);
  assert.ok(diff.groups.features.length >= 1);
  assert.ok(diff.groups.changes.length >= 1);
  assert.ok(diff.groups.windows.length >= 1);
  assert.ok(diff.groups.fixes.length >= 1);
  assert.ok(diff.markdown.includes('v2.40.0 → v2.42.0'));
  assert.ok(diff.markdown.includes('### Windows 专属'));

  const equalDiff = core.buildRangeDiff(SAMPLE_RELEASES, '2.42.0', '2.42.0');
  assert.equal(equalDiff.releaseCount, 0);
  assert.ok(equalDiff.emptyReason.length > 0);

  // Regression test (QA P1): summary-only/bulletless releases fall back to release headline/summary in features
  const summaryOnlyDiff = core.buildRangeDiff(
    [
      {
        version: '2.45.0',
        headline: 'Holiday stability release',
        zhHeadline: '假期稳定性更新',
        summary: 'General polish.',
        zhSummary: '常规稳定性打磨。',
        improvements: [],
        fixes: [],
        patches: [],
      },
    ],
    '2.44.0',
    '2.45.0',
  );
  assert.equal(summaryOnlyDiff.releaseCount, 1);
  assert.equal(summaryOnlyDiff.groups.features.length, 1);
  assert.equal(summaryOnlyDiff.groups.features[0].lead, '假期稳定性更新');
  assert.ok(summaryOnlyDiff.markdown.includes('假期稳定性更新'));
});

await test('searchAcrossSurfaces supports multi-word AND, patches/digest, and quick tags across all surfaces', () => {
  const cacheBySurface = {
    hub: SAMPLE_RELEASES,
    cli: [
      {
        version: '0.9.0',
        date: 'December 18, 2026',
        headline: 'CLI MCP stdio support',
        zhHeadline: 'CLI 新增 MCP stdio 支持',
        summary: 'Supports MCP servers in CLI.',
        zhSummary: 'CLI 现已支持 MCP 服务器。',
        improvements: ['Added MCP server runner on Windows and macOS.'],
        zhImprovements: ['新增在 Windows 与 macOS 上运行 MCP 服务器的能力。'],
        fixes: [],
        zhFixes: [],
        patches: [],
        zhPatches: [],
        url: 'https://antigravity.google/docs/changelog?tab=cli#rel-cli-0.9.0',
        zhSource: 'official',
      },
    ],
    models: [
      {
        id: 'gemini-3',
        name: 'Gemini 3 Pro',
        date: '2026-12-19',
        summary: 'Native MCP tool calling',
        zhSummary: '原生支持 MCP 工具调用与超长上下文。',
        surfaces: ['hub', 'cli'],
        url: 'https://antigravity.google/docs/changelog?tab=hub#rel-models-gemini-3',
        zhSource: 'official',
      },
    ],
  };

  // Multi-word AND across hub + cli
  const r1 = core.searchAcrossSurfaces(cacheBySurface, 'windows mcp');
  assert.ok(r1.results.some((x) => x.surface === 'cli' && x.version === '0.9.0'));

  // Patch item searchable
  const rPatch = core.searchAcrossSurfaces(cacheBySurface, '架构校验');
  assert.equal(rPatch.totalMatches, 1);
  assert.equal(rPatch.results[0].matches[0].field, 'patch');

  // Tag-only filtering (empty query + tag='mcp') hits hub, cli, and models
  const rMcp = core.searchAcrossSurfaces(cacheBySurface, '', { tag: 'mcp' });
  const hitSurfaces = new Set(rMcp.results.map((x) => x.surface));
  assert.ok(hitSurfaces.has('hub'));
  assert.ok(hitSurfaces.has('cli'));
  assert.ok(hitSurfaces.has('models'));

  // Behavior change tag
  const rChange = core.searchAcrossSurfaces(cacheBySurface, '', { tag: 'change' });
  assert.ok(rChange.results.some((x) => x.version === '2.42.0'));
});

console.log('\n=== 4. Proxy Reliability, Native TCP Probe, Atomic Writes, Lock & State Machine ===');

await test('readWindowsProxyServer skips stale ProxyServer when ProxyEnable == 0 and parses ProxyEnable == 1', async () => {
  const regDisabled = [
    'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
    '    ProxyEnable    REG_DWORD    0x0',
    '    ProxyServer    REG_SZ    127.0.0.1:7890',
  ].join('\r\n');
  assert.equal(
    await core.readWindowsProxyServer({ queryRegistry: async () => regDisabled }),
    '',
  );

  const regEnabled = [
    'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
    '    ProxyEnable    REG_DWORD    0x1',
    '    ProxyServer    REG_SZ    127.0.0.1:7890',
  ].join('\r\n');
  assert.equal(
    await core.readWindowsProxyServer({ queryRegistry: async () => regEnabled }),
    'http://127.0.0.1:7890',
  );

  const regPerProto = [
    '    ProxyEnable    REG_DWORD    0x1',
    '    ProxyServer    REG_SZ    http=127.0.0.1:8080;https=127.0.0.1:8443',
  ].join('\r\n');
  assert.equal(
    await core.readWindowsProxyServer({ queryRegistry: async () => regPerProto }),
    'http://127.0.0.1:8443',
  );
});

await test('probeTcpPort uses native net.createConnection asynchronously (live port true, closed port false)', async () => {
  const srv = net.createServer((sock) => sock.end());
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const { port } = srv.address();
  try {
    assert.equal(await core.probeTcpPort('127.0.0.1', port, 500), true);
  } finally {
    await new Promise((resolve) => srv.close(resolve));
  }
  assert.equal(await core.probeTcpPort('127.0.0.1', port, 250), false);
});

if (process.platform === 'win32') {
  await test('checkProxyPatchHealth accurately detects all 5 proxy states', async () => {
    const fakeDir = fs.mkdtempSync(path.join(TMP_STATE_DIR, 'fake-agy-'));
    const fakeExe = path.join(fakeDir, 'Antigravity.exe');
    fs.writeFileSync(fakeExe, 'stub', 'utf8');

    // 1. not_installed
    const s1 = await core.checkProxyPatchHealth(fakeExe, {
      doctorPathOverride: '',
      probeFn: async () => false,
    });
    assert.equal(s1.status, 'not_installed');
    assert.equal(s1.needsRepair, false);

    // 2. missing_dll
    const s2 = await core.checkProxyPatchHealth(fakeExe, {
      doctorPathOverride: path.join(fakeDir, 'doctor.ps1'),
      probeFn: async () => false,
    });
    assert.equal(s2.status, 'missing_dll');
    assert.equal(s2.needsRepair, true);

    // 3. invalid_config (dll present, no config.json)
    fs.writeFileSync(path.join(fakeDir, 'version.dll'), 'dll', 'utf8');
    const s3 = await core.checkProxyPatchHealth(fakeExe, {
      doctorPathOverride: path.join(fakeDir, 'doctor.ps1'),
      probeFn: async () => true,
    });
    assert.equal(s3.status, 'invalid_config');
    assert.equal(s3.needsRepair, true);

    // 4. proxy_down (dll + valid config, port closed) + loopback alternative proxy detection
    fs.writeFileSync(
      path.join(fakeDir, 'config.json'),
      JSON.stringify({ proxy: { type: 'http', host: '127.0.0.1', port: 7890 } }),
      'utf8',
    );
    const s4 = await core.checkProxyPatchHealth(fakeExe, {
      doctorPathOverride: path.join(fakeDir, 'doctor.ps1'),
      probeFn: async (_h, port) => (port === 7897 ? { reachable: true, latencyMs: 3 } : false),
    });
    assert.equal(s4.status, 'proxy_down');
    assert.equal(s4.healthy, false);
    assert.equal(s4.needsRepair, false);
    assert.equal(s4.detectedProxyPorts.length, 1);
    assert.equal(s4.detectedProxyPorts[0].port, 7897);
    assert.ok(s4.summary.includes('127.0.0.1:7897'), 'proxy_down summary should mention detected alternative port');

    // 5. ok (dll + valid config + reachable port with latency)
    const s5 = await core.checkProxyPatchHealth(fakeExe, {
      doctorPathOverride: path.join(fakeDir, 'doctor.ps1'),
      probeFn: async () => ({ reachable: true, latencyMs: 2 }),
    });
    assert.equal(s5.status, 'ok');
    assert.equal(s5.healthy, true);
    assert.equal(s5.proxyLatencyMs, 2);
    assert.ok(s5.summary.includes('2ms'), 'healthy proxy summary should include latency');
  });

  await test('toast-popup.ps1 preserves off-edge owner drag (no WorkArea clamping on owner-anchored SyncNow)', () => {
    const ps1 = fs.readFileSync(path.join(REPO_ROOT, 'scripts', 'toast-popup.ps1'), 'utf8');
    const syncStart = ps1.indexOf('public void SyncNow()');
    const syncEnd = ps1.indexOf('private void OnLocationChanged(');
    assert.ok(syncStart > 0 && syncEnd > syncStart, 'SyncNow method bounds must exist');
    const syncBody = ps1.slice(syncStart, syncEnd);
    assert.ok(
      !syncBody.includes('GetMonitorWorkArea(monitorAnchor'),
      'SyncNow must NOT clamp owner-anchored position to WorkArea during main-window drag',
    );
    assert.ok(
      syncBody.includes('ar.Right - insetRightPx - mw') && syncBody.includes('ar.Bottom - insetBottomPx - mh'),
      'SyncNow must anchor freely to Antigravity bottom-right corner',
    );
  });
}

await test('Atomic writes, settings sanitizer, event ledger cap (50), and clearAllCaches work cleanly', () => {
  const saved = core.writeSettings({
    autoPopup: false,
    defaultMode: 'bi',
    autoCloseSeconds: 9999,
    preUpdateNotice: true,
  });
  assert.equal(saved.autoPopup, false);
  assert.equal(saved.defaultMode, 'bi');
  assert.equal(saved.autoCloseSeconds, 300);
  assert.equal(saved.preUpdateNotice, true);

  const bad = core.writeSettings({ defaultMode: 'xss', autoCloseSeconds: -5 });
  assert.equal(bad.defaultMode, 'zh');
  assert.equal(bad.autoCloseSeconds, 0);

  core.writeDocsCache({ changelogMd: '# test', changelogAt: 12345 });
  const cache = core.readDocsCache();
  assert.equal(cache.changelogMd, '# test');
  assert.equal(cache.changelogAt, 12345);

  // Event ledger cap at 50
  let st = {};
  for (let i = 1; i <= 60; i++) {
    st = core.appendStateEvent(st, { type: 'app_update', summary: `event-${i}` });
  }
  assert.equal(st.events.length, 50);
  assert.equal(st.events[0].summary, 'event-60');
  assert.equal(st.events[49].summary, 'event-11');

  // clearAllCaches deletes cache files and records event
  const cleared = core.clearAllCaches();
  assert.ok(cleared.clearedFiles.includes('docs-cache.json'));
  assert.equal(fs.existsSync(core.getDocsCachePath()), false);
  assert.ok(core.getRecentEvents(5).some((e) => e.type === 'cache_clear'));

  // Zero leftover .tmp files
  const leftovers = fs.readdirSync(TMP_STATE_DIR).filter((f) => f.endsWith('.tmp'));
  assert.equal(leftovers.length, 0);
});

await test('popup-worker lock writes {pid, startedAt}, blocks live PID, and breaks dead PID lock', () => {
  const lockDir = fs.mkdtempSync(path.join(TMP_STATE_DIR, 'lock-test-'));
  const lockPath = worker.acquireLock({ stateDir: lockDir });
  assert.ok(lockPath && fs.existsSync(lockPath));
  const payload = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  assert.equal(payload.pid, process.pid);
  assert.ok(typeof payload.startedAt === 'number' && payload.startedAt > 0);

  // Second acquire while current live PID holds it must fail
  assert.equal(worker.acquireLock({ stateDir: lockDir }), null);

  // Dead PID lock must be broken and re-acquired cleanly
  fs.writeFileSync(
    lockPath,
    JSON.stringify({ pid: 999999, startedAt: Date.now() }),
    'utf8',
  );
  const reacquired = worker.acquireLock({
    stateDir: lockDir,
    pidAliveFn: () => false,
  });
  assert.ok(reacquired);
  worker.releaseLock(reacquired);
  assert.equal(fs.existsSync(lockPath), false);
});

await test('popup-worker autoPopup=false state machine suppresses popup AND blocks erroneous pre_update', () => {
  const suppressed = worker.evaluateAutoPopupGuard({
    appUpdateDetected: true,
    simulateFrom: '',
    settings: { autoPopup: false, preUpdateNotice: true },
    preUpdateVersion: '2.43.0',
  });
  assert.equal(suppressed.shouldPopupAppUpdate, false);
  assert.equal(suppressed.shouldTriggerPreUpdate, false);
  assert.equal(suppressed.suppressedByAutoPopup, true);

  const simulated = worker.evaluateAutoPopupGuard({
    appUpdateDetected: true,
    simulateFrom: '2.41.0',
    settings: { autoPopup: false, preUpdateNotice: true },
    preUpdateVersion: '2.43.0',
  });
  assert.equal(simulated.shouldPopupAppUpdate, true);
  assert.equal(simulated.shouldTriggerPreUpdate, false);

  const normalPreUpdate = worker.evaluateAutoPopupGuard({
    appUpdateDetected: false,
    simulateFrom: '',
    settings: { autoPopup: true, preUpdateNotice: true },
    preUpdateVersion: '2.43.0',
  });
  assert.equal(normalPreUpdate.shouldPopupAppUpdate, false);
  assert.equal(normalPreUpdate.shouldTriggerPreUpdate, true);
});

await test('findLocalAntigravityExe strictly respects explicit ANTIGRAVITY_EXE_PATH without host fallback', () => {
  const prev = process.env.ANTIGRAVITY_EXE_PATH;
  try {
    process.env.ANTIGRAVITY_EXE_PATH = path.join(TMP_STATE_DIR, 'does-not-exist.exe');
    assert.equal(core.findLocalAntigravityExe(), '');
    const stubExe = path.join(TMP_STATE_DIR, 'stub-antigravity.exe');
    fs.writeFileSync(stubExe, 'stub', 'utf8');
    process.env.ANTIGRAVITY_EXE_PATH = stubExe;
    assert.equal(core.findLocalAntigravityExe(), stubExe);
  } finally {
    if (prev === undefined) delete process.env.ANTIGRAVITY_EXE_PATH;
    else process.env.ANTIGRAVITY_EXE_PATH = prev;
  }
});

await test('Scheduled task validator rejects shell injection task names (async)', async () => {
  const status = await core.getScheduledTaskStatus('bad; calc.exe');
  assert.equal(status.state, 'Invalid');
  const toggle = await core.setScheduledTaskEnabled(true, 'bad & calc');
  assert.equal(toggle.ok, false);
});

console.log('\n=== 5. Hook Zero-Injection, Panel UI & Full MCP Stdio Concurrency Tests ===');

await test('session-start.mjs hook ALWAYS outputs strictly {} (zero conversation injection)', () => {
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

await test('panel-ui.mjs renders v2.0 HTML with valid inline JS, XSS-safe helpers, contrast, and full SEP-1865 bridge', () => {
  const html = buildPanelHtml({ version: '2.0.0' });
  assert.ok(html.includes('<!doctype html>'));
  assert.ok(html.includes('v2.0.0'));
  assert.ok(html.includes('settingsDrawer'));
  assert.ok(html.includes('rangeDiffBar'));
  assert.ok(html.includes('digest-box'));
  assert.ok(html.includes('color-scheme: dark'));
  assert.ok(html.includes('color-scheme: light'));
  assert.ok(html.includes('ResizeObserver'));
  assert.ok(html.includes('ui/notifications/size-changed'));
  assert.ok(html.includes('ui/notifications/tool-input'));
  assert.ok(html.includes('ui/notifications/tool-cancelled'));
  assert.ok(html.includes('ui/update-model-context'));
  assert.ok(html.includes('hostCapabilities'));
  assert.ok(html.includes('isSafeHttpsUrl'));
  assert.ok(html.includes(':focus-visible'));

  const m = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(m && m[1].length > 1000, 'Inline <script> block missing');
  const tmpJs = path.join(TMP_STATE_DIR, 'panel-inline.js');
  fs.writeFileSync(tmpJs, m[1], 'utf8');
  execFileSync(process.execPath, ['--check', tmpJs], { stdio: 'ignore' });

  // Direct pure-function XSS, URL, and formatting verification
  assert.equal(typeof panelUiMod.escHtml, 'function');
  assert.equal(typeof panelUiMod.isSafeHttpsUrl, 'function');
  assert.equal(typeof panelUiMod.highlightTokens, 'function');
  assert.equal(typeof panelUiMod.formatRichText, 'function');

  const escaped = panelUiMod.escHtml(`<img src=x onerror="alert('xss')">&`);
  assert.ok(!escaped.includes('<') && !escaped.includes('>') && !escaped.includes('"') && !escaped.includes("'"));
  assert.ok(escaped.includes('&#39;') && escaped.includes('&quot;') && escaped.includes('&amp;'));

  assert.equal(panelUiMod.isSafeHttpsUrl('https://antigravity.google/docs/changelog'), true);
  assert.equal(panelUiMod.isSafeHttpsUrl('http://antigravity.google'), false);
  assert.equal(panelUiMod.isSafeHttpsUrl('javascript:alert(1)'), false);

  const hl = panelUiMod.highlightTokens('<script>alert(1)</script> Windows MCP', ['windows', 'script']);
  assert.ok(!hl.includes('<script>'), 'XSS payload leaked into highlight output');
  assert.ok(hl.includes('<mark>Windows</mark>'));
  assert.ok(hl.includes('&lt;<mark>script</mark>&gt;'));

  // Protect `code` spans before **bold**
  const rich = panelUiMod.formatRichText('Use `a **b** c` and **MCP** on Windows', ['mcp']);
  assert.ok(rich.includes('<code>a **b** c</code>'), '`code` span must be protected from **bold**');
  assert.ok(rich.includes('<strong><mark>MCP</mark></strong>'));
});

await test('mcp-server.mjs handles v2.0 protocol, 3 read-only + 1 app-only tools, no rawMarkdown, and isError: true on unknown tool/action', async () => {
  const mcpStateDir = fs.mkdtempSync(path.join(TMP_STATE_DIR, 'mcp-full-'));
  const sampleMd = [
    '## Antigravity App',
    '### [v2.42.0](#rel-hub-2.42.0)',
    'December 17, 2026',
    '**Sectioned settings and MCP upgrades**',
    'Adds sectioned settings.',
    '**Improvements**',
    '- Settings are now organized into sections.',
    '- Default behavior changed for MCP review.',
    '**Fixes**',
    '- Fixed Windows plugin lock crash.',
    '### [v2.41.0](#rel-hub-2.41.0)',
    'December 10, 2026',
    '**Pinch zoom**',
    '**Improvements**',
    '- Added pinch zoom.',
  ].join('\n');
  const sampleRelJson = {
    latest: {
      hub: { version: '2.42.0', date: '2026-12-17', highlights: ['Settings are now organized into sections.'] },
    },
    releases: [
      {
        product: 'models',
        version: 'gemini-3-flash',
        description: 'Gemini 3 Flash',
        date: '2026-12-18',
        summary: 'Ultra-fast model with MCP support.',
        surfaces: ['hub', 'cli'],
        url: '/docs/changelog?tab=hub#rel-models-gemini-3-flash',
      },
    ],
  };
  const now = Date.now();
  fs.writeFileSync(
    path.join(mcpStateDir, 'docs-cache.json'),
    JSON.stringify({
      changelogMd: sampleMd,
      changelogAt: now,
      releasesJson: sampleRelJson,
      releasesAt: now,
    }),
    'utf8',
  );
  fs.writeFileSync(
    path.join(mcpStateDir, 'official-zh-releases.json'),
    JSON.stringify({
      chunk: 'releases.test123.js',
      fetchedAt: new Date(now).toISOString(),
      releases: {
        'hub/2.42.0': {
          description: '分区设置与 MCP 升级',
          summary: '新增分区设置。',
          improvements: ['设置现已分区组织。', '默认行为改为统一审核。'],
          fixes: ['修复 Windows 插件锁崩溃问题。'],
        },
        'hub/2.41.0': {
          description: '捏合缩放',
          summary: '支持捏合缩放。',
          improvements: ['新增捏合缩放。'],
          fixes: [],
        },
        'models/gemini-3-flash': {
          summary: '超高速模型，原生支持 MCP。',
        },
      },
    }),
    'utf8',
  );

  const reqs = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
    { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
    { jsonrpc: '2.0', id: 3, method: 'resources/templates/list', params: {} },
    { jsonrpc: '2.0', id: 4, method: 'resources/read', params: { uri: 'ui://antigravity-changelog-cn/panel.html' } },
    { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'open_changelog_panel', arguments: { surface: 'hub', count: 5 } } },
    { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'query_changelog', arguments: { surface: 'hub', fromVersion: '2.41.0', toVersion: '2.42.0' } } },
    { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'query_changelog', arguments: { surface: 'all', query: '分区', tag: 'all' } } },
    { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'check_antigravity_health', arguments: {} } },
    { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'changelog_panel_action', arguments: { action: 'save_settings', settings: { autoCloseSeconds: 30, defaultMode: 'zh' } } } },
    { jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'changelog_panel_action', arguments: { action: 'save_theme', theme: 'light', variables: { '--color-background-primary': '#ffffff' } } } },
    { jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'changelog_panel_action', arguments: { action: 'range_diff', surface: 'hub', fromVersion: '2.41.0', toVersion: '2.42.0' } } },
    { jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'changelog_panel_action', arguments: { action: 'search_all', query: 'mcp' } } },
    { jsonrpc: '2.0', id: 13, method: 'tools/call', params: { name: 'changelog_panel_action', arguments: { action: 'proxy_check' } } },
    { jsonrpc: '2.0', id: 14, method: 'tools/call', params: { name: 'changelog_panel_action', arguments: { action: 'unknown_action_xyz' } } },
    { jsonrpc: '2.0', id: 15, method: 'tools/call', params: { name: 'nonexistent_tool_xyz', arguments: {} } },
  ]
    .map((r) => JSON.stringify(r))
    .join('\n') + '\n';

  const out = execFileSync(
    process.execPath,
    [path.join(REPO_ROOT, 'scripts', 'mcp-server.mjs')],
    {
      input: reqs,
      encoding: 'utf8',
      env: {
        ...process.env,
        AGY_CHANGELOG_STATE_DIR: mcpStateDir,
        ANTIGRAVITY_EXE_PATH: path.join(mcpStateDir, 'none.exe'),
      },
      windowsHide: true,
    },
  );

  const byId = new Map(
    out
      .split(/\r?\n/)
      .filter((l) => l.trim())
      .map((l) => JSON.parse(l))
      .map((r) => [r.id, r]),
  );

  assert.equal(byId.size, 15);
  assert.equal(byId.get(1).result.serverInfo.version, '2.0.0');

  const tools = byId.get(2).result.tools;
  assert.equal(tools.length, 4);
  const toolNames = tools.map((t) => t.name);
  assert.deepEqual(toolNames, [
    'open_changelog_panel',
    'query_changelog',
    'check_antigravity_health',
    'changelog_panel_action',
  ]);
  const appOnly = tools.find((t) => t.name === 'changelog_panel_action');
  assert.deepEqual(appOnly._meta.ui.visibility, ['app']);

  assert.deepEqual(byId.get(3).result.resourceTemplates, []);

  const resRead = byId.get(4).result.contents[0];
  assert.equal(resRead.mimeType, 'text/html;profile=mcp-app');
  assert.ok(resRead._meta.ui.csp && Array.isArray(resRead._meta.ui.csp.connectDomains));

  const openData = byId.get(5).result.structuredContent;
  assert.equal(openData.pluginVersion, '2.0.0');
  assert.equal(openData.releases.length, 2);
  assert.equal(openData.releases[0].rawMarkdown, undefined, 'rawMarkdown must be stripped from structuredContent');
  assert.equal(openData.releases[0].zhSource, 'official');
  assert.ok(Array.isArray(openData.availableVersions) && openData.availableVersions.includes('2.42.0'));
  assert.ok(openData.diagnostics && openData.diagnostics.pluginVersion === '2.0.0');

  const qDiff = byId.get(6).result.structuredContent;
  assert.equal(qDiff.releaseCount, 1);
  assert.ok(qDiff.markdown.includes('v2.41.0 → v2.42.0'));
  assert.ok(qDiff.markdown.includes('分区') || qDiff.markdown.includes('Windows'), 'range_diff must use official zh-CN dictionary');

  const qSearch = byId.get(7).result.structuredContent;
  assert.ok(qSearch.totalMatches >= 1, 'Chinese search_all must match official zh-CN dictionary entries');
  assert.ok(qSearch.results.some((r) => r.surface === 'hub' && r.version === '2.42.0'));

  const health = byId.get(8).result.structuredContent;
  assert.equal(health.ok, true);
  assert.ok(health.officialLatest && health.officialLatest.version === '2.42.0');

  assert.equal(byId.get(9).result.structuredContent.settings.autoCloseSeconds, 30);
  assert.equal(byId.get(10).result.structuredContent.ok, true);
  assert.ok(fs.existsSync(path.join(mcpStateDir, 'theme-snapshot.json')));

  assert.equal(byId.get(11).result.structuredContent.releaseCount, 1);
  assert.ok(byId.get(12).result.structuredContent.totalMatches >= 2);
  assert.equal(byId.get(13).result.structuredContent.ok, true);

  // Unknown action & unknown tool MUST explicitly return isError: true
  assert.equal(byId.get(14).result.isError, true);
  assert.equal(byId.get(14).result.structuredContent.ok, false);
  assert.equal(byId.get(15).result.isError, true);
  assert.equal(byId.get(15).result.structuredContent.ok, false);

  // Sequentially test clear_cache after read calls complete
  const clearOut = execFileSync(
    process.execPath,
    [path.join(REPO_ROOT, 'scripts', 'mcp-server.mjs')],
    {
      input:
        JSON.stringify({
          jsonrpc: '2.0',
          id: 16,
          method: 'tools/call',
          params: { name: 'changelog_panel_action', arguments: { action: 'clear_cache', reload: false } },
        }) + '\n',
      encoding: 'utf8',
      env: {
        ...process.env,
        AGY_CHANGELOG_STATE_DIR: mcpStateDir,
        ANTIGRAVITY_EXE_PATH: path.join(mcpStateDir, 'none.exe'),
      },
      windowsHide: true,
    },
  );
  const clearResp = JSON.parse(clearOut.trim());
  assert.equal(clearResp.result.structuredContent.ok, true);
  assert.ok(clearResp.result.structuredContent.clearedFiles.includes('docs-cache.json'));
});

await test('mcp-server.mjs is truly async: ping & resources/read respond while slow load is in flight', async () => {
  const slowStateDir = fs.mkdtempSync(path.join(TMP_STATE_DIR, 'mcp-async-'));
  // Local blackhole TCP proxy: accepts connection and holds 450ms before closing
  const blackhole = net.createServer((sock) => {
    const t = setTimeout(() => {
      try {
        sock.destroy();
      } catch {
        // ignore
      }
    }, 450);
    sock.once('close', () => clearTimeout(t));
  });
  await new Promise((resolve) => blackhole.listen(0, '127.0.0.1', resolve));
  const { port } = blackhole.address();

  fs.writeFileSync(
    path.join(slowStateDir, 'state.json'),
    JSON.stringify({ lastWorkingProxy: `http://127.0.0.1:${port}` }),
    'utf8',
  );

  const child = spawn(process.execPath, [path.join(REPO_ROOT, 'scripts', 'mcp-server.mjs')], {
    env: {
      ...process.env,
      AGY_CHANGELOG_STATE_DIR: slowStateDir,
      ANTIGRAVITY_EXE_PATH: path.join(slowStateDir, 'none.exe'),
    },
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
  });

  const arrivalOrder = [];
  const rl = readline.createInterface({ input: child.stdout });
  const donePromise = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      child.kill();
      reject(new Error('MCP concurrency test timed out'));
    }, 15000);
    rl.on('line', (line) => {
      const msg = JSON.parse(line);
      arrivalOrder.push(msg.id);
      if (arrivalOrder.length === 3) {
        clearTimeout(timeout);
        resolve();
      }
    });
  });

  try {
    // Fire slow load (id 100) followed immediately by ping (101) and resources/read (102)
    child.stdin.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 100,
        method: 'tools/call',
        params: { name: 'changelog_panel_action', arguments: { action: 'load', surface: 'hub', refresh: true } },
      }) + '\n',
    );
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 101, method: 'ping', params: {} }) + '\n');
    child.stdin.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 102,
        method: 'resources/read',
        params: { uri: 'ui://antigravity-changelog-cn/panel.html' },
      }) + '\n',
    );
    child.stdin.end();
    await donePromise;
  } finally {
    rl.close();
    await new Promise((resolve) => blackhole.close(resolve));
  }

  // ping (101) and resources/read (102) MUST return BEFORE slow load (100) finishes!
  assert.ok(
    arrivalOrder.indexOf(101) < arrivalOrder.indexOf(100),
    `Expected ping (101) before slow load (100), got order: ${JSON.stringify(arrivalOrder)}`,
  );
  assert.ok(
    arrivalOrder.indexOf(102) < arrivalOrder.indexOf(100),
    `Expected resources/read (102) before slow load (100), got order: ${JSON.stringify(arrivalOrder)}`,
  );
});

// Cleanup isolated temp directory
try {
  fs.rmSync(TMP_STATE_DIR, { recursive: true, force: true });
} catch {
  // ignore
}

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
