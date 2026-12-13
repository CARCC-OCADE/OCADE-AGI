
import path from 'node:path';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// returns true if the passsed file is being invoked from node,
// not imported. `node -e` / stdin runs have no argv[1]: nothing is main.
/** @param {string} importMetaUrl @returns {boolean} */
export function isMain(importMetaUrl) {
    const entry = process.argv[1];
    if (entry === undefined) return false;
    try {
        return realpathSync.native(fileURLToPath(importMetaUrl)) === realpathSync.native(path.resolve(entry));
    } catch {
        return false;
    }
}
