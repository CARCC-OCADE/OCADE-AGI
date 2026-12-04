// The Ocade home the desktop main process runs against, resolved once at boot.
// Resolving it here also registers it with the file-preview read guard, so the
// home's (and every profile's) credential stores are refused before any IPC
// read can be served.

import { resolveDesktopOcadeHome } from './data-paths'
import { directoryExists } from './fs-probes'
import { setSensitiveOcadeHome } from './hardening'
import { readWindowsUserEnvVar } from './windows-user-env'

export function resolveMainOcadeHome(home: string): string {
  const ocadeHome = resolveDesktopOcadeHome({
    home,
    directoryExists,
    readWindowsHome: (): string | null => readWindowsUserEnvVar('OCADE_HOME')
  })

  setSensitiveOcadeHome(ocadeHome)

  return ocadeHome
}
