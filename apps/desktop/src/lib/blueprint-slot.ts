/**
 * Renders one `key=value` slot of a `/blueprint` command. The command is later split with Python's
 * POSIX `shlex.split`, so any value that shlex would treat specially must be double-quoted with
 * `\` and `"` escaped; a bare Windows path like `C:\Users\me` would otherwise lose its backslashes.
 */
const NEEDS_QUOTING = /[\s"'\\]|^$/

export function formatBlueprintSlot(key: string, value: string): string {
  const rendered = NEEDS_QUOTING.test(value) ? `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"` : value

  return `${key}=${rendered}`
}
