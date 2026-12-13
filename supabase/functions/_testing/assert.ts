/*
 * Assertions for the Edge Function behaviour tests. Local on purpose: importing
 * `node:assert` drags @types/node into deno.lock, and the lock is frozen.
 */

function describe(value: unknown): string {
  return Deno.inspect(value, { depth: 6, compact: true });
}

export function assert(value: unknown, message = "expected a truthy value"): asserts value {
  if (!value) {throw new Error(message);}
}

export function equal<T>(actual: T, expected: T, message?: string): void {
  if (!Object.is(actual, expected)) {
    throw new Error(message ?? `expected ${describe(expected)}, got ${describe(actual)}`);
  }
}

function sameShape(actual: unknown, expected: unknown): boolean {
  if (Object.is(actual, expected)) {return true;}

  if (Array.isArray(expected)) {
    return Array.isArray(actual) && actual.length === expected.length &&
      expected.every((item, index) => sameShape(actual[index], item));
  }

  if (expected && typeof expected === "object") {
    if (!actual || typeof actual !== "object" || Array.isArray(actual)) {return false;}
    const keys = Object.keys(expected);

    return keys.length === Object.keys(actual).length &&
      keys.every((key) => sameShape((actual as Record<string, unknown>)[key], (expected as Record<string, unknown>)[key]));
  }

  return false;
}

export function deepEqual(actual: unknown, expected: unknown, message?: string): void {
  if (!sameShape(actual, expected)) {
    throw new Error(message ?? `expected ${describe(expected)}, got ${describe(actual)}`);
  }
}

export function match(text: string, pattern: RegExp, message?: string): void {
  if (!pattern.test(text)) {throw new Error(message ?? `expected ${describe(text)} to match ${pattern}`);}
}

export async function rejects(promise: Promise<unknown>): Promise<void> {
  try {
    await promise;
  } catch {
    return;
  }

  throw new Error("expected the promise to reject");
}
