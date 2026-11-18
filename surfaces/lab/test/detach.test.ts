// Core children must not inherit the shell pipe: a closed parent would kill them with SIGPIPE.
import { describe, it, expect } from 'vitest';
import { CORE_LOG, childStdio } from '../src/live/detach';

describe('detached core children', () => {
  it('logs to a file and starts a new session', () => {
    expect(CORE_LOG).toBe('core.log');
    expect(childStdio(7, true)).toEqual({ detached: true, stdio: ['pipe', 'pipe', 7] });
    expect(childStdio(7, false)).toEqual({ detached: true, stdio: ['ignore', 7, 7] });
  });
});
