import { realpathSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// returns true if the passed file is being invoked from node,
// not imported. `node -e` / stdin runs have no argv[1]: nothing is main.
// Node resolves symlinks in import.meta.url but leaves argv[1] as typed, so
// compare real paths (macOS temp dirs live behind /var -> /private/var).
/** @param {string} importMetaUrl @returns {boolean} */
export function isMain(importMetaUrl) {
    const entry = process.argv[1];
    if (entry === undefined) return false;
    try {
        return importMetaUrl === pathToFileURL(realpathSync(path.resolve(entry))).href;
    } catch (error) {
        // With node -e the first argument can be a label instead of a file.
        if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return false;
        throw error;
    }
}
