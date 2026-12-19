import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CHANGELOG_MD_URL,
  MAX_PENDING_ATTEMPTS,
  MAX_RELEASES_PER_PUSH,
  MODEL_CHECK_INTERVAL_MS,
  NETWORK_RETRY_COOLDOWN_MS,
  PENDING_DOC_COOLDOWN_MS,
  RELEASES_JSON_URL,
  checkProxyPatchHealth,
  compareVersions,
  extractReleaseDigest,
  fetchText,
  findLocalAntigravityExe,
  getExeStat,
  getPopupDataPath,
  getStateDir,
  isAntigravityRunning,
  normalizeVersion,
  parseChangelogSection,
  parseModelLaunches,
  readDocsCache,
  readLocalAppVersion,
  readSettings,
  readState,
  selectUpdatedReleases,
  translateModelLaunchesToZh,
  translateReleasesToZh,
  writeDocsCache,
  writeState,
} from './changelog-core.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const CORE_SCRIPT_PATH = path.join(SCRIPT_DIR, 'changelog-core.mjs');

function openNativeToastPopup(dataPath) {
  if (process.platform !== 'win32') return 'unsupported-os';
  const ps1 = path.join(SCRIPT_DIR, 'toast-popup.ps1');
  if (!fs.existsSync(ps1)) return 'missing-ps1';

  spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-STA',
      '-WindowStyle',
      'Hidden',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      ps1,
      '-DataPath',
      dataPath,
    ],
    {
      stdio: 'ignore',
      windowsHide: true,
    },
  );
  return 'wpf-toast';
}

function triggerDetachedOpenTask() {
  if (process.platform !== 'win32') return false;
  try {
    execFileSync(
      'schtasks.exe',
      ['/Run', '/TN', 'AntigravityChangelogOpen'],
      { timeout: 4000, windowsHide: true, stdio: 'ignore' },
    );
    return true;
  } catch {
    return false;
  }
}

function acquireLock() {
  const dir = getStateDir();
  fs.mkdirSync(dir, { recursive: true });
  const lockPath = path.join(dir, 'popup.lock');
  try {
    if (fs.existsSync(lockPath)) {
      const st = fs.statSync(lockPath);
      if (Date.now() - st.mtimeMs < 60_000) return null;
      fs.unlinkSync(lockPath);
    }
    const fd = fs.openSync(lockPath, 'wx');
    fs.writeSync(fd, String(process.pid));
    fs.closeSync(fd);
    return lockPath;
  } catch {
    return null;
  }
}

function releaseLock(lockPath) {
  if (!lockPath) return;
  try {
    fs.unlinkSync(lockPath);
  } catch {
    // ignore
  }
}

function parseArgs(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        flags[k] = true;
      } else {
        flags[k] = next;
        i++;
      }
    }
  }
  return flags;
}

function checkRemoteMeta({
  exePath,
  state,
  settings,
  localVersion,
  dryRun,
  simulateModel,
  now,
}) {
  const relRes = fetchText(RELEASES_JSON_URL, exePath);
  if (!relRes.ok) {
    return { newModels: [], preUpdateVersion: '', statePatch: {} };
  }
  let parsed = null;
  try {
    parsed = JSON.parse(relRes.text);
    writeDocsCache({ releasesJson: parsed, releasesAt: now });
  } catch {
    return { newModels: [], preUpdateVersion: '', statePatch: {} };
  }

  let newModels = [];
  const statePatch = { lastModelCheckAt: now };

  const allModels = parseModelLaunches(parsed);
  if (allModels.length > 0 && (simulateModel || settings.modelAlerts)) {
    if (simulateModel) {
      newModels = translateModelLaunchesToZh(allModels.slice(0, 1), exePath);
    } else {
      const known = Array.isArray(state.knownModels) ? state.knownModels : [];
      const allIds = allModels.map((m) => m.id);
      if (known.length === 0) {
        statePatch.knownModels = allIds;
      } else {
        const knownSet = new Set(known);
        const fresh = allModels.filter((m) => !knownSet.has(m.id)).slice(0, 3);
        if (fresh.length > 0) {
          newModels = translateModelLaunchesToZh(fresh, exePath);
          if (!dryRun) {
            statePatch.knownModels = Array.from(new Set([...allIds, ...known]));
          }
        }
      }
    }
  }

  let preUpdateVersion = '';
  const latestHubVer = normalizeVersion(parsed?.latest?.hub?.version || '');
  if (
    settings.preUpdateNotice &&
    localVersion &&
    latestHubVer &&
    compareVersions(latestHubVer, localVersion) > 0 &&
    state.lastPreUpdateNotified !== latestHubVer
  ) {
    preUpdateVersion = latestHubVer;
    if (!dryRun) {
      statePatch.lastPreUpdateNotified = latestHubVer;
    }
  }

  return { newModels, preUpdateVersion, statePatch };
}

function run() {
  const flags = parseArgs(process.argv.slice(2));
  const simulateFrom = flags.simulate ? normalizeVersion(flags.simulate) : '';
  const simulateModel = Boolean(flags['simulate-model']);
  const dryRun = Boolean(flags['dry-run'] || simulateFrom || simulateModel);
  const ifRunning = Boolean(flags['if-running']);
  const openOnly = Boolean(flags.open);
  const viaTask = Boolean(flags['via-task']);

  if (openOnly) {
    const dataPath = getPopupDataPath();
    if (!fs.existsSync(dataPath)) {
      console.error(`No cached popup JSON found at ${dataPath}`);
      process.exit(1);
    }
    // Refresh live proxy health, user settings, and ensure digest exists on cached releases
    try {
      const existing = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
      existing.proxyHealth = checkProxyPatchHealth(findLocalAntigravityExe());
      existing.settings = readSettings();
      existing.coreScriptPath = CORE_SCRIPT_PATH;
      existing.nodeExePath = process.execPath;
      if (Array.isArray(existing.releases)) {
        const disk = readDocsCache();
        const latestHub = disk?.releasesJson?.latest?.hub;
        const latestVer = normalizeVersion(latestHub?.version || '');
        const latestHl = Array.isArray(latestHub?.highlights) ? latestHub.highlights : [];
        existing.releases = existing.releases.map((r) =>
          r && !r.digest
            ? {
                ...r,
                digest: extractReleaseDigest(r, {
                  officialHighlights:
                    r.version && r.version === latestVer ? latestHl : [],
                }),
              }
            : r,
        );
      }
      fs.writeFileSync(dataPath, JSON.stringify(existing, null, 2) + '\n', 'utf8');
    } catch {
      // ignore
    }
    const mode =
      viaTask && triggerDetachedOpenTask()
        ? 'wpf-toast-task'
        : openNativeToastPopup(dataPath);
    console.log(JSON.stringify({ ok: true, mode, dataPath }));
    return;
  }

  const exePath = findLocalAntigravityExe();
  if (!exePath) return;
  const stat = getExeStat(exePath);
  if (!stat) return;

  const state = readState();
  const settings = readSettings();
  const now = Date.now();

  const exeUnchanged =
    Boolean(state.lastSeenVersion) &&
    !state.pendingVersion &&
    state.exeMtimeMs === stat.mtimeMs &&
    state.exeSize === stat.size;

  const needsRemoteMetaCheck =
    simulateModel ||
    ((settings.modelAlerts || settings.preUpdateNotice) &&
      (!Array.isArray(state.knownModels) ||
        state.knownModels.length === 0 ||
        !state.lastModelCheckAt ||
        now - state.lastModelCheckAt >= MODEL_CHECK_INTERVAL_MS));

  // Ultra-fast skip when neither exe changed nor remote check interval elapsed
  if (!simulateFrom && exeUnchanged && !needsRemoteMetaCheck) {
    return;
  }

  // Background watcher only pops up while user is actually running Antigravity
  if (ifRunning && !simulateFrom && !simulateModel && !isAntigravityRunning()) {
    return;
  }

  const lockPath = acquireLock();
  if (!lockPath) return;

  let lockReleased = false;
  try {
    let nextState = { ...state };
    let stateDirty = false;

    let appUpdated = false;
    let preUpdateTriggered = false;
    let proxyAlert = false;
    let fromVersion = '';
    let toVersion = '';
    let currentLocalVersion = state.lastSeenVersion || '';
    let selectedReleases = [];
    let totalMatched = 0;
    let exactVersionPublished = true;
    let latestSiteVersion = '';

    // 1. Check App binary update if exe changed or simulated
    if (simulateFrom || !exeUnchanged) {
      const currentVersion = readLocalAppVersion(exePath);
      if (currentVersion) {
        currentLocalVersion = currentVersion;
        fromVersion = simulateFrom || normalizeVersion(state.lastSeenVersion);
        toVersion = currentVersion;

        if (!fromVersion && !simulateFrom) {
          nextState = {
            ...nextState,
            lastSeenVersion: currentVersion,
            exePath,
            exeMtimeMs: stat.mtimeMs,
            exeSize: stat.size,
            pendingVersion: '',
            pendingReason: '',
            pendingAttempts: 0,
            updatedAt: new Date().toISOString(),
          };
          stateDirty = true;
        } else if (compareVersions(currentVersion, fromVersion) <= 0) {
          nextState = {
            ...nextState,
            lastSeenVersion: fromVersion,
            exePath,
            exeMtimeMs: stat.mtimeMs,
            exeSize: stat.size,
            pendingVersion: '',
            pendingReason: '',
            pendingAttempts: 0,
            updatedAt: new Date().toISOString(),
          };
          stateDirty = true;
        } else {
          const inCooldown =
            !simulateFrom &&
            !dryRun &&
            state.pendingVersion === currentVersion &&
            state.lastPendingCheckAt &&
            now - state.lastPendingCheckAt <
              (state.pendingReason === 'network'
                ? NETWORK_RETRY_COOLDOWN_MS
                : PENDING_DOC_COOLDOWN_MS);

          if (!inCooldown) {
            const fetched = fetchText(CHANGELOG_MD_URL, exePath);
            if (!fetched.ok) {
              const attempts =
                state.pendingVersion === currentVersion
                  ? (state.pendingAttempts || 0) + 1
                  : 1;
              nextState = {
                ...nextState,
                exePath,
                exeMtimeMs: stat.mtimeMs,
                exeSize: stat.size,
                pendingVersion:
                  attempts >= MAX_PENDING_ATTEMPTS ? '' : currentVersion,
                pendingReason: 'network',
                pendingAttempts: attempts,
                lastPendingCheckAt: now,
                lastError: fetched.error,
              };
              stateDirty = true;
            } else {
              writeDocsCache({ changelogMd: fetched.text, changelogAt: now });
              const allReleases = parseChangelogSection(fetched.text, 'hub');
              latestSiteVersion = allReleases[0]?.version || '';
              const allMatched = selectUpdatedReleases(
                allReleases,
                fromVersion,
                currentVersion,
              );
              totalMatched = allMatched.length;
              exactVersionPublished = allMatched.some(
                (r) => compareVersions(r.version, currentVersion) === 0,
              );
              const sliced = allMatched.slice(0, MAX_RELEASES_PER_PUSH);

              const diskRel = readDocsCache()?.releasesJson?.latest?.hub;
              const officialHighlightsByVersion =
                diskRel?.version && Array.isArray(diskRel.highlights)
                  ? { [normalizeVersion(diskRel.version)]: diskRel.highlights }
                  : null;
              if (exactVersionPublished) {
                nextState = {
                  ...nextState,
                  lastSeenVersion: currentVersion,
                  exePath,
                  exeMtimeMs: stat.mtimeMs,
                  exeSize: stat.size,
                  pendingVersion: '',
                  pendingReason: '',
                  pendingAttempts: 0,
                  lastPushedFrom: fromVersion,
                  lastPushedTo: currentVersion,
                  updatedAt: new Date().toISOString(),
                };
                stateDirty = true;
                selectedReleases = translateReleasesToZh(sliced, exePath, 'hub', {
                  officialHighlightsByVersion,
                });
                appUpdated = true;
              } else {
                const attempts =
                  state.pendingVersion === currentVersion
                    ? (state.pendingAttempts || 0) + 1
                    : 1;
                const highestPublished = sliced[0]?.version || fromVersion;
                const giveUp = attempts >= MAX_PENDING_ATTEMPTS;
                nextState = {
                  ...nextState,
                  lastSeenVersion: giveUp ? currentVersion : highestPublished,
                  exePath,
                  exeMtimeMs: stat.mtimeMs,
                  exeSize: stat.size,
                  pendingVersion: giveUp ? '' : currentVersion,
                  pendingReason: 'awaiting_docs',
                  pendingAttempts: giveUp ? 0 : attempts,
                  lastPendingCheckAt: now,
                  updatedAt: new Date().toISOString(),
                };
                stateDirty = true;
                if (attempts === 1 || sliced.length > 0) {
                  selectedReleases = translateReleasesToZh(sliced, exePath, 'hub', {
                    officialHighlightsByVersion,
                  });
                  appUpdated = true;
                }
              }
            }
          }
        }
      }
    }

    // Respect autoPopup setting for normal (non-simulated) app updates
    if (appUpdated && !simulateFrom && !settings.autoPopup) {
      appUpdated = false;
      selectedReleases = [];
    }

    // 2. Check new official model launches & optional pre-update notice
    let newModels = [];
    if (simulateModel || appUpdated || needsRemoteMetaCheck) {
      const mRes = checkRemoteMeta({
        exePath,
        state: nextState,
        settings,
        localVersion: currentLocalVersion,
        dryRun,
        simulateModel,
        now,
      });
      newModels = mRes.newModels;
      if (Object.keys(mRes.statePatch).length > 0) {
        nextState = { ...nextState, ...mRes.statePatch };
        stateDirty = true;
      }
      if (!appUpdated && mRes.preUpdateVersion) {
        const fetched = fetchText(CHANGELOG_MD_URL, exePath);
        if (fetched.ok) {
          writeDocsCache({ changelogMd: fetched.text, changelogAt: now });
          const allReleases = parseChangelogSection(fetched.text, 'hub');
          const matched = selectUpdatedReleases(
            allReleases,
            currentLocalVersion,
            mRes.preUpdateVersion,
          ).slice(0, MAX_RELEASES_PER_PUSH);
          if (matched.length > 0) {
            selectedReleases = translateReleasesToZh(matched, exePath, 'hub');
            fromVersion = currentLocalVersion;
            toVersion = mRes.preUpdateVersion;
            totalMatched = matched.length;
            exactVersionPublished = true;
            latestSiteVersion = mRes.preUpdateVersion;
            preUpdateTriggered = true;
          }
        }
      }
    }

    // 3. Independent proxy patch loss alert right after an exe update
    const proxyHealth = checkProxyPatchHealth(exePath);
    const exeSig = `${stat.mtimeMs}:${stat.size}`;
    if (
      !appUpdated &&
      !exeUnchanged &&
      proxyHealth.supported &&
      proxyHealth.needsRepair &&
      state.lastProxyAlertExeSig !== exeSig
    ) {
      proxyAlert = true;
      nextState = { ...nextState, lastProxyAlertExeSig: exeSig };
      stateDirty = true;
    }

    if (stateDirty && !dryRun) {
      writeState(nextState);
    }

    if (!appUpdated && !preUpdateTriggered && !proxyAlert && newModels.length === 0) {
      return;
    }

    const kind =
      appUpdated && newModels.length > 0
        ? 'combined'
        : appUpdated
          ? 'app_update'
          : preUpdateTriggered
            ? 'pre_update'
            : proxyAlert
              ? 'proxy_alert'
              : 'model_launch';

    const dataPayload = {
      kind,
      fromVersion: fromVersion || state.lastSeenVersion || '',
      toVersion: toVersion || state.lastSeenVersion || '',
      totalMatched,
      exactVersionPublished,
      latestSiteVersion,
      generatedAt: new Date().toLocaleString('zh-CN', { hour12: false }),
      releases: selectedReleases,
      newModels,
      proxyHealth,
      settings,
      coreScriptPath: CORE_SCRIPT_PATH,
      nodeExePath: process.execPath,
    };

    const dataPath = getPopupDataPath();
    fs.mkdirSync(path.dirname(dataPath), { recursive: true });
    fs.writeFileSync(
      dataPath,
      JSON.stringify(dataPayload, null, 2) + '\n',
      'utf8',
    );

    releaseLock(lockPath);
    lockReleased = true;

    let mode = 'rendered-only';
    if (!flags['no-open']) {
      mode =
        viaTask && triggerDetachedOpenTask()
          ? 'wpf-toast-task'
          : openNativeToastPopup(dataPath);
    }

    if (flags.verbose || simulateFrom || simulateModel || flags['no-open']) {
      console.log(
        JSON.stringify(
          {
            ok: true,
            kind,
            mode,
            fromVersion: dataPayload.fromVersion,
            toVersion: dataPayload.toVersion,
            releasesCount: selectedReleases.length,
            newModelsCount: newModels.length,
            proxyStatus: proxyHealth.status,
            dataPath,
          },
          null,
          2,
        ),
      );
    }
  } finally {
    if (!lockReleased) releaseLock(lockPath);
  }
}

run();
