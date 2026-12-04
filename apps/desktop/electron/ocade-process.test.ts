import { describe, expect, it } from 'vitest'

import { commandLineIsOcadeRuntime } from './ocade-process'

// HX003: process identity comes from a whole argv TOKEN, never an argv substring.
describe('commandLineIsOcadeRuntime (HX003 token matching)', () => {
  it('matches a real Ocade gateway command line', () => {
    expect(commandLineIsOcadeRuntime('ocade\0gateway\0run')).toBe(true)
    expect(commandLineIsOcadeRuntime('ocade gateway run')).toBe(true)
    expect(commandLineIsOcadeRuntime('ocade --profile work gateway run')).toBe(true)
  })

  it('matches a Ocade launched by an interpreter (basename of a path token)', () => {
    expect(commandLineIsOcadeRuntime('/venv/bin/python\0/venv/bin/ocade\0gateway\0run')).toBe(true)
    expect(commandLineIsOcadeRuntime('C:\\Ocade\\ocade.exe gateway run')).toBe(true)
  })

  // The bug this replaces: a bare `.includes('ocade')` matched any of these.
  it('does NOT match an unrelated process whose path merely contains "ocade"', () => {
    expect(commandLineIsOcadeRuntime('vim /home/user/ocade-notes.txt')).toBe(false)
    expect(commandLineIsOcadeRuntime('/opt/ocadebrew/bin/tool --run')).toBe(false)
    expect(commandLineIsOcadeRuntime('node /srv/ocade-dashboard/server.js')).toBe(false)
    expect(commandLineIsOcadeRuntime('cat ~/.ocade/config.yaml')).toBe(false)
  })

  // G2 (#150283): the real unmanaged-gateway launch is `python -m ocade_cli.main … gateway
  // run`, which the executable-basename-only matcher REJECTED — so findRunningGatewayProfiles
  // missed a live gateway at first launch / profile repair. Mirror the canonical Python matcher
  // (gateway.status.looks_like_gateway_command_line): recognize the module entry point, by argv
  // TOKENS not a substring, carrying the gateway subcommand.
  it('matches a module-launched gateway (python -m ocade_cli.main … gateway run)', () => {
    expect(commandLineIsOcadeRuntime('python\0-m\0ocade_cli.main\0-p\0x\0gateway\0run')).toBe(true)
    expect(commandLineIsOcadeRuntime('python -m ocade_cli.main -p x gateway run')).toBe(true)
    expect(commandLineIsOcadeRuntime('/venv/bin/python /venv/lib/ocade_cli/main.py gateway run')).toBe(true)
    expect(commandLineIsOcadeRuntime('python -m ocade_cli.main --profile work gateway run')).toBe(true)
  })

  it('does NOT match a module entry without the gateway subcommand, nor an unrelated ocade-tool path', () => {
    // A ocade_cli.main invocation that is not a gateway (e.g. `chat`) is not a running gateway.
    expect(commandLineIsOcadeRuntime('python -m ocade_cli.main chat')).toBe(false)
    // HX003: no substring; an unrelated tool whose path contains "ocade" is never a runtime.
    expect(commandLineIsOcadeRuntime('/opt/ocade-tool/foo gateway run')).toBe(false)
    // `-p gateway` is a profile value, not a subcommand.
    expect(commandLineIsOcadeRuntime('python -m ocade_cli.main -p gateway chat')).toBe(false)
  })
})
