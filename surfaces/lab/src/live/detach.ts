// Core child processes. `detached` is setsid on Linux, so a closed parent shell does not deliver SIGHUP.
// stderr (and the AG-UI child's stdout) go to a log file, not the shell pipe, so a closed pipe is not SIGPIPE.
import type { SpawnOptions } from 'node:child_process';

export const CORE_LOG = 'core.log';

export function childStdio(logFd: number, pipe: boolean): SpawnOptions {
  return pipe
    ? { detached: true, stdio: ['pipe', 'pipe', logFd] }
    : { detached: true, stdio: ['ignore', logFd, logFd] };
}
