/**
 * A fixed-window limiter keyed by user. Its counts live in this isolate's
 * memory, so every isolate keeps its own allowance: a caller spread across
 * isolates gets one allowance per isolate. A database-backed limiter is the
 * follow-up that closes that gap; this one only stops a single warm isolate
 * from being hammered into paid provider calls.
 */
export function createWindowLimiter(options: {
  limit: number;
  windowMs: number;
  now?: () => number;
}): (key: string) => boolean {
  const now = options.now ?? (() => Date.now());
  const windows = new Map<string, { start: number; count: number }>();

  return (key) => {
    const at = now();
    const current = windows.get(key);

    if (!current || at - current.start >= options.windowMs) {
      windows.set(key, { start: at, count: 1 });

      return true;
    }

    if (current.count >= options.limit) {return false;}
    current.count += 1;

    return true;
  };
}
