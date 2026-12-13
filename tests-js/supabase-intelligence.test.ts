import { expect, test, vi } from 'vitest'

import { handleOnlineIntelligence, type OnlineHandlerDependencies } from '../supabase/functions/ocade-intelligence/edge-handler'

const origin = 'https://ocade.in'

function request(messages = [{ role: 'user', content: 'Who are you?' }]) {
  return new Request('https://sazhgaisyhkdbrooycdv.supabase.co/functions/v1/ocade-intelligence', {
    method: 'POST',
    headers: { origin, authorization: 'Bearer fixture-session', 'content-type': 'application/json' },
    body: JSON.stringify({
      permit: { id: 'permit', generationId: 'generation', idempotencyKey: 'intent', surface: 'chat', source: 'server' },
      generationId: 'generation', idempotencyKey: 'intent', surface: 'chat', messages, tools: [], attachments: [],
      privacy: { onlineInferenceConsented: true, sealed: false }
    })
  })
}

function dependencies(overrides: Partial<OnlineHandlerDependencies> = {}): OnlineHandlerDependencies {
  return {
    allowedOrigins: new Set([origin]), providerReady: true,
    verifyJwt: vi.fn(async () => ({ userId: 'fixture-user' })),
    claimPermit: vi.fn(async () => ({ ok: true as const })),
    callProvider: vi.fn(async () => new Response('data: ' + JSON.stringify({
      candidates: [{ content: { parts: [{ text: 'I am OCADE.' }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 8, candidatesTokenCount: 4 }
    }) + '\n\n', { headers: { 'content-type': 'text/event-stream' } })),
    ...overrides
  }
}

test('the real Gemini boundary supplies a stable OCADE identity and preserves conversation turns', async () => {
  const deps = dependencies()
  const first = await handleOnlineIntelligence(request(), deps)
  expect(first.status).toBe(200)
  expect(await first.text()).toContain('I am OCADE.')
  expect(vi.mocked(deps.callProvider).mock.calls[0][0].model).toBe('gemini-3.5-flash-lite')
  const initial = vi.mocked(deps.callProvider).mock.calls[0][0].body
  expect(initial.system_instruction).toMatchObject({ parts: [{ text: expect.stringContaining('I am OCADE.') }] })

  const history = [{ role: 'user', content: 'Who are you?' }, { role: 'assistant', content: 'I am OCADE.' },
    { role: 'user', content: 'Help me write a letter.' }]

  const next = await handleOnlineIntelligence(request(history), deps)
  await next.text()
  const continued = vi.mocked(deps.callProvider).mock.calls[1][0].body
  expect(continued.system_instruction).toEqual(initial.system_instruction)
  expect(continued.contents).toEqual(history.map(message => ({
    role: message.role === 'assistant' ? 'model' : 'user', parts: [{ text: message.content }]
  })))
})

test('branding never bypasses verified Supabase identity or a valid single-use permit', async () => {
  for (const overrides of [
    { verifyJwt: vi.fn(async () => null) },
    { claimPermit: vi.fn(async () => ({ ok: false as const, reason: 'used' })) }
  ]) {
    const deps = dependencies(overrides)
    const response = await handleOnlineIntelligence(request(), deps)
    expect([401, 409]).toContain(response.status)
    expect(deps.callProvider).not.toHaveBeenCalled()
  }
})

test('Gemini quota stays on the original key and never rotates to evade limits', async () => {
  const callProvider = vi.fn<OnlineHandlerDependencies['callProvider']>(async () => new Response('{}', { status: 429 }))
  const sleep = vi.fn(async () => undefined)

  const response = await handleOnlineIntelligence(request(), dependencies({
    providerSlots: ['primary', 'secondary', 'tertiary'], callProvider, sleep
  }))

  expect(response.status).toBe(429)
  expect(callProvider).toHaveBeenCalledTimes(3)
  expect(callProvider.mock.calls.map(call => call[0].slot)).toEqual(['primary', 'primary', 'primary'])
})

test('a key-local refusal can fail over before output without dropping tool, source or usage events', async () => {
  const calls: string[] = []

  const deps = dependencies({
    providerSlots: ['primary', 'secondary', 'tertiary'],
    callProvider: vi.fn(async ({ slot }) => {
      calls.push(slot)

      if (slot === 'primary') {return new Response('{"error":{"message":"API key expired"}}', { status: 400 })}

      return new Response('data: ' + JSON.stringify({
        candidates: [{ content: { parts: [{ text: 'Result.' }, { functionCall: { name: 'inspect', args: { file: 'report.txt' } } }] },
          groundingMetadata: { groundingChunks: [{ web: { title: 'Source', uri: 'https://example.org/reference' } }] }, finishReason: 'STOP' }],
        usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 5 }
      }) + '\r\n\r\n')
    })
  })

  const response = await handleOnlineIntelligence(request(), deps)
  const events = (await response.text()).split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)))
  const final = events.find(event => event.type === 'final').response

  expect(calls).toEqual(['primary', 'secondary'])
  expect(final.text).toContain('[Source](https://example.org/reference)')
  expect(final.toolCalls).toEqual([{ id: 'provider-tool-0', name: 'inspect', arguments: { file: 'report.txt' } }])
  expect(final.usage).toEqual({ inputTokens: 12, outputTokens: 5 })
})

test.each([
  ['content-blocked', 'data: {"promptFeedback":{"blockReason":"SAFETY"}}\n\n', 'content_blocked'],
  ['truncated', 'data: {"candidates":[', 'provider_failed']
])('a %s stream never reports a successful final result', async (_label, body, code) => {
  const response = await handleOnlineIntelligence(request(), dependencies({ callProvider: vi.fn(async () => new Response(body)) }))
  const stream = await response.text()

  expect(stream).toContain(`"code":"${code}"`)
  expect(stream).not.toContain('"type":"final"')
})
