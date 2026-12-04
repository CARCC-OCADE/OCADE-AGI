import { describe, expect, it } from 'vitest'

import { isOcadeCloudUrl } from './ocade-cloud'

describe('isOcadeCloudUrl', () => {
  it('recognises production and staging agent hosts, nothing else', () => {
    expect(isOcadeCloudUrl('https://ares-3009.agents.carcc.com')).toBe(true)
    expect(isOcadeCloudUrl('https://ares--app.agents.staging-carcc.com/')).toBe(true)
    expect(isOcadeCloudUrl('https://agents.carcc.com.evil.example')).toBe(false)
    expect(isOcadeCloudUrl('https://my-box.tailnet.ts.net')).toBe(false)
    expect(isOcadeCloudUrl('not a url')).toBe(false)
    expect(isOcadeCloudUrl(undefined)).toBe(false)
  })
})
