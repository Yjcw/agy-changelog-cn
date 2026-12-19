import { execFileSync, spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  findLocalAntigravityExe,
  getExeStat,
  readState,
} from './changelog-core.mjs';

function drainStdin(timeoutMs = 150) {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) {
      resolve();
      return;
    }
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      process.stdin.removeAllListeners();
      try {
        process.stdin.pause();
      } catch {
        // ignore
      }
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    process.stdin.resume();
    process.stdin.on('data', () => {});
    process.stdin.on('end', done);
    process.stdin.on('error', done);
  });
}

function launchDetachedWorker(scriptDir) {
  if (process.platform === 'win32') {
    // Primary: trigger our user-level Scheduled Task so the worker and Edge popup
    // run completely outside the hook runner's Windows Job Object (KILL_ON_JOB_CLOSE).
    try {
      execFileSync(
        'schtasks.exe',
        ['/Run', '/TN', 'AntigravityChangelogPopup'],
        {
          timeout: 4000,
          windowsHide: true,
          stdio: 'ignore',
        },
      );
      return;
    } catch {
      // Fallback if user deleted the scheduled task
      const vbs = path.join(scriptDir, 'run-hidden.vbs');
      const esc = (s) => s.replace(/'/g, "''");
      const ps = `(New-Object -ComObject Shell.Application).ShellExecute('wscript.exe', '//B //Nologo "${esc(vbs)}"', '', 'open', 0)`;
      execFileSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps],
        {
          timeout: 4000,
          windowsHide: true,
          stdio: 'ignore',
        },
      );
      return;
    }
  }
  const worker = path.join(scriptDir, 'popup-worker.mjs');
  const child = spawn(process.execPath, [worker], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.unref();
}

async function main() {
  try {
    await drainStdin();
    const exePath = findLocalAntigravityExe();
    const stat = getExeStat(exePath);
    const state = readState();

    const needsCheck =
      Boolean(exePath && stat) &&
      (!state.lastSeenVersion ||
        Boolean(state.pendingVersion) ||
        state.exeMtimeMs !== stat.mtimeMs ||
        state.exeSize !== stat.size);

    if (needsCheck) {
      const scriptDir = path.dirname(fileURLToPath(import.meta.url));
      launchDetachedWorker(scriptDir);
    }
  } catch {
    // Always fail open silently
  }
  // Never inject anything into any conversation
  process.stdout.write('{}');
}

main();
