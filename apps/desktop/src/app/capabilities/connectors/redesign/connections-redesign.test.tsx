// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import { previewInterfaceMode } from '@/store/interface-mode'
import { stubMenuDomApis } from '@/test/jsdom'

import type { McpServersController } from '../../mcp/use-mcp-servers'
import { $accountOperations, type AccountOperation } from '../data/account-operations'
import { type WriteOutcome } from '../data/mutations'
import { asConnectorError } from '../data/rpc'
import type { ConnectorCardModel } from '../types'

import { ConnectionSheet, type ConnectionSheetProps } from './connection-sheet'
import { ConnectionToolsPage, type ConnectionToolsPageProps } from './connection-tools-page'
import { ConnectionsView, type ConnectionsViewProps } from './connections-view'

const ok = (): Promise<WriteOutcome> => Promise.resolve({ ok: true })
const fail = (): Promise<WriteOutcome> => Promise.resolve({ ok: false, error: asConnectorError(new Error('nope')) })

const CONTROLLER = {
  authenticate: vi.fn(async () => undefined),
  probes: {
    tracker: {
      ok: true,
      tools: [
        { annotations: { readOnlyHint: true }, description: 'List every issue.', name: 'list_issues' },
        { annotations: { readOnlyHint: false }, description: 'Create an issue.', name: 'create_issue' },
        { annotations: { destructiveHint: true }, description: 'Delete an issue.', name: 'delete_issue' },
        { annotations: { readOnlyHint: true }, description: 'Old admin tool.', name: 'old_tool' }
      ]
    }
  },
  runProbe: vi.fn(async () => undefined),
  servers: { tracker: { command: 'tracker-mcp', tools: { exclude: ['old_tool'] } } },
  setServerEnabled: vi.fn(async () => undefined),
  setServerTools: vi.fn(async () => true)
} as unknown as McpServersController

function hostedCard(name: string, slug: string, { connected = false }: { connected?: boolean } = {}): ConnectorCardModel {
  const state = connected ? 'connected' : 'available'
  const verb = connected ? undefined : 'connect'

  return {
    name,
    residency: 'hosted',
    slug,
    state,
    stateWord: state,
    verb,
    ways: { hosted: { connected, state, verb }, local: null }
  }
}

const TRACKER: ConnectorCardModel = {
  name: 'Tracker',
  residency: 'local',
  slug: 'tracker',
  state: 'connected',
  stateWord: 'serverOn',
  ways: {
    hosted: null,
    local: { serverEnabled: true, serverName: 'tracker', state: 'connected', target: 'tracker-mcp' }
  }
}

const SLACK = hostedCard('Slack', 'slack', { connected: true })
const NOTION = hostedCard('Notion', 'notion')
const LINEAR = hostedCard('Linear', 'linear')
const CANVA = hostedCard('Canva', 'canva')
const HIGGSFIELD = hostedCard('Higgsfield', 'higgsfield')
const FIGMA = hostedCard('Figma', 'figma')
const CLOUDFLARE = hostedCard('Cloudflare', 'cloudflare')
const CONTEXT7 = hostedCard('Context7', 'context7')

const DIRECTORY_CARDS = [SLACK, NOTION, LINEAR, CANVA, HIGGSFIELD, FIGMA, CLOUDFLARE, CONTEXT7]

function baseViewProps(overrides: Partial<ConnectionsViewProps> = {}): ConnectionsViewProps {
  return {
    agentControls: true,
    cards: DIRECTORY_CARDS,
    controller: CONTROLLER,
    onCloseCard: vi.fn(),
    onConnect: vi.fn(ok),
    onGiveUp: vi.fn(),
    onOpenCard: vi.fn(),
    onRemoveLocalServer: vi.fn(),
    onVerb: vi.fn(),
    openCard: null,
    profile: 'default',
    ...overrides
  }
}

function DirectoryHarness(overrides: Partial<ConnectionsViewProps>) {
  const [open, setOpen] = useState<ConnectorCardModel | null>(null)

  return (
    <ConnectionsView
      {...baseViewProps(overrides)}
      onCloseCard={() => setOpen(null)}
      onOpenCard={setOpen}
      openCard={open}
    />
  )
}

function renderDirectory(props: Partial<ConnectionsViewProps> = {}) {
  return render(
    <I18nProvider>
      <DirectoryHarness {...props} />
    </I18nProvider>
  )
}

function sectionFor(title: string): HTMLElement {
  const heading = screen.getByRole('heading', { level: 2, name: title })

  return heading.closest('section') as HTMLElement
}

beforeEach(() => {
  stubMenuDomApis()
  previewInterfaceMode('simple')
})

afterEach(() => {
  cleanup()
  previewInterfaceMode(null)
  $accountOperations.set({})
  vi.clearAllMocks()
})

describe('ConnectionsView directory', () => {
  it('leads with Connected then Suggested, and previews categories in Simple order', () => {
    renderDirectory()

    expect(screen.getByRole('heading', { level: 2, name: 'Connected' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Suggested for you' })).toBeTruthy()

    const order = screen.getAllByRole('heading', { level: 2 }).map(heading => heading.textContent ?? '')
    const work = order.indexOf('Work & productivity')
    const design = order.indexOf('Design & content')
    const engineering = order.indexOf('Engineering')

    expect(work).toBeGreaterThan(-1)
    expect(work).toBeLessThan(design)
    expect(design).toBeLessThan(engineering)
  })

  it('puts Engineering first in Advanced', () => {
    previewInterfaceMode('advanced')
    renderDirectory()

    const order = screen.getAllByRole('heading', { level: 2 }).map(heading => heading.textContent ?? '')

    expect(order.indexOf('Engineering')).toBeLessThan(order.indexOf('Work & productivity'))
    expect(order.indexOf('Work & productivity')).toBeLessThan(order.indexOf('Design & content'))
  })

  it('offers Manage, Connect and Add on the rows they belong to', () => {
    renderDirectory()

    expect(within(sectionFor('Connected')).getByRole('button', { name: 'Manage' })).toBeTruthy()
    expect(within(sectionFor('Work & productivity')).getByRole('button', { name: 'Connect' })).toBeTruthy()
    expect(within(sectionFor('Reference')).getByRole('button', { name: 'Add' })).toBeTruthy()
  })

  it('opens a category See-All page and returns to the directory', async () => {
    const onSubviewChange = vi.fn()
    renderDirectory({ onSubviewChange })

    fireEvent.click(within(sectionFor('Work & productivity')).getByRole('button', { name: 'See all 3' }))

    expect(screen.getByRole('heading', { level: 1, name: 'Work & productivity' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Docs & files' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Communication' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Projects & tasks' })).toBeTruthy()
    await waitFor(() => expect(onSubviewChange).toHaveBeenLastCalledWith(true))

    fireEvent.click(screen.getByRole('button', { name: 'Connections' }))

    expect(screen.queryByRole('heading', { level: 1, name: 'Work & productivity' })).toBeNull()
    expect(screen.getByRole('heading', { level: 2, name: 'Connected' })).toBeTruthy()
    await waitFor(() => expect(onSubviewChange).toHaveBeenLastCalledWith(false))
  })

  it('opens the app drawer on Manage', () => {
    renderDirectory()

    fireEvent.click(within(sectionFor('Connected')).getByRole('button', { name: 'Manage' }))

    expect(screen.getByRole('dialog', { name: 'Slack' })).toBeTruthy()
  })

  it('opens a local server’s Tools page from its drawer and comes back', () => {
    renderDirectory({ cards: [...DIRECTORY_CARDS, TRACKER] })

    fireEvent.click(screen.getByText('Tracker'))
    fireEvent.click(screen.getByRole('button', { name: 'Review all 4' }))

    expect(screen.getByRole('heading', { level: 1, name: 'Tracker Tools' })).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: 'Tracker' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Tracker' }))
    expect(screen.getByRole('heading', { level: 2, name: 'Connected' })).toBeTruthy()
  })

  it('asks for a first server, without a filter to clear or a warning, when nothing is configured', () => {
    renderDirectory({ cards: [], onAddServer: vi.fn() })

    expect(screen.getByText('No apps here yet. Add a server on this computer to get started.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Add MCP server' })).toBeTruthy()
    expect(screen.queryByText('No connections match')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('filters by status and category, shows the matching count, and clears chips', async () => {
    renderDirectory()

    fireEvent.click(screen.getByRole('button', { name: /^Filters/ }))
    fireEvent.click(await screen.findByRole('radio', { name: /Connected/ }))
    fireEvent.click(screen.getByRole('button', { name: /All categories/ }))

    const list = screen.getByRole('listbox', { name: 'Categories' })
    fireEvent.click(within(list).getByRole('option', { name: /Work & productivity/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Show 1 connections' }))

    expect(screen.getByText('Slack')).toBeTruthy()
    expect(screen.queryAllByText('Figma')).toHaveLength(0)
    expect(screen.getByRole('button', { name: 'Clear all: Connected' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Clear all: Work & productivity' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Clear all: Work & productivity' }))
    expect(screen.queryByRole('button', { name: 'Clear all: Work & productivity' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
    expect(screen.getAllByText('Figma').length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Clear all: Connected' })).toBeNull()
  })

  it('narrows the rows with search', async () => {
    renderDirectory()
    const search = screen.getByRole('textbox', { name: 'Search for apps and keywords' })

    fireEvent.change(search, { target: { value: 'figma' } })

    expect(screen.getAllByText('Figma').length).toBeGreaterThan(0)
    expect(screen.queryByText('Slack')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(screen.getByText('Slack')).toBeTruthy()
  })
})

// The drawer's shipped stylesheet text (vitest hands CSS imports over empty). jsdom applies no
// cascade, so the stacking contract the drawer depends on is asserted against the source itself.
const SHEET_CSS = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'connections-sheet.css'), 'utf8')

function baseSheetProps(overrides: Partial<ConnectionSheetProps> = {}): ConnectionSheetProps {
  return {
    agentControls: true,
    card: TRACKER,
    controller: CONTROLLER,
    onClose: vi.fn(),
    onConnect: vi.fn(ok),
    onGiveUp: vi.fn(),
    onOpenToolsPage: vi.fn(),
    onRemoveLocalServer: vi.fn(),
    profile: 'default',
    ...overrides
  }
}

function renderSheet(overrides: Partial<ConnectionSheetProps> = {}) {
  return render(
    <I18nProvider>
      <ConnectionSheet {...baseSheetProps(overrides)} />
    </I18nProvider>
  )
}

const signIn: AccountOperation = {
  connectors: ['gmail'],
  deadlineAt: 1_800_000_000,
  opId: 'op_1',
  reconnect: false,
  scope: 'default',
  seq: 1,
  settled: false,
  settledBy: null,
  targets: [
    {
      action: 'connect',
      connectUrl: 'https://example.com/sign-in',
      connectionId: 'ca_1',
      detail: '',
      discoveryError: null,
      instructions: null,
      kind: 'connector',
      name: 'gmail',
      requiredEnv: [],
      state: 'initiated',
      tools: []
    }
  ]
}

describe('ConnectionSheet', () => {
  it('shows a local server connected, with its availability switch and tool permissions', () => {
    renderSheet()

    expect(screen.getByRole('heading', { level: 2, name: 'Tracker' })).toBeTruthy()
    expect(screen.getByText('Connected')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Review all 4' })).toBeTruthy()

    fireEvent.click(screen.getByRole('switch', { name: 'Available to agents' }))
    expect(CONTROLLER.setServerEnabled).toHaveBeenCalledWith('tracker', false)
  })

  it('turns one facet off without touching the tools already off', async () => {
    renderSheet()

    fireEvent.click(screen.getByRole('switch', { name: 'Write' }))

    await waitFor(() => expect(CONTROLLER.setServerTools).toHaveBeenCalledTimes(1))
    expect(vi.mocked(CONTROLLER.setServerTools).mock.calls[0]?.[1]).toEqual(['create_issue', 'old_tool'])
  })

  it('portals out of the covered layout, holding only its own header actions', () => {
    const { container, unmount } = render(
      <I18nProvider>
        <div data-slot="layout-cover">
          <ConnectionSheet {...baseSheetProps()} />
        </div>
      </I18nProvider>
    )

    const drawer = screen.getByRole('dialog', { name: 'Tracker' })
    const cover = document.querySelector('[data-slot="layout-cover"]') as HTMLElement

    // A body portal: the layout tree's `isolation: isolate` cannot trap the drawer under the
    // root-level, fixed z-70 band, and the band is stood down for the drawer's lifetime
    // (connections-sheet.css reads this marker) so its top-right corner is the drawer's own.
    expect(cover.contains(drawer)).toBe(false)
    expect(container.contains(drawer)).toBe(false)
    expect(drawer.closest('[data-slot="layout-cover"]')).toBeNull()
    expect(document.body.contains(drawer)).toBe(true)
    expect(document.documentElement.hasAttribute('data-connection-sheet')).toBe(true)

    const header = drawer.querySelector('.conn-sheet-header') as HTMLElement

    expect(within(header).getByRole('button', { name: 'Close' })).toBeTruthy()
    expect(within(header).getByRole('button', { name: 'More options' })).toBeTruthy()
    expect(within(header).queryByLabelText('Layout editor')).toBeNull()
    expect(within(drawer).queryByLabelText('Layout editor')).toBeNull()

    unmount()
    expect(document.documentElement.hasAttribute('data-connection-sheet')).toBe(false)
  })

  it('keeps its modal behaviour portalled: Escape and a backdrop press close it', async () => {
    // Radix DismissableLayer registers its document pointerdown listener in a setTimeout(0), and
    // the deferred outside-press path resolves through another.
    const flushTimers = async () => {
      const tick = Promise.withResolvers<void>()
      setTimeout(tick.resolve, 10)
      await tick.promise
    }

    const onClose = vi.fn()
    renderSheet({ onClose })

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)

    onClose.mockClear()
    await flushTimers()
    const overlay = document.querySelector('[data-slot="sheet-overlay"]') as HTMLElement
    expect(overlay).toBeTruthy()
    fireEvent.pointerDown(overlay, { button: 0 })
    fireEvent.pointerUp(overlay, { button: 0 })
    fireEvent.click(overlay, { button: 0 })
    await flushTimers()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('keeps the drawer and its scrim above the z-70 band, with the band stood down', () => {
    // Above the band's clusters (z-70)…
    expect(SHEET_CSS).toMatch(/\.conn-sheet \{[^}]*z-index: var\(--z-modal\);/)
    // …with the generic sheet scrim lifted from z-50 to the modal backdrop…
    expect(SHEET_CSS).toMatch(
      /\[data-connection-sheet\][^{]*\[data-slot='sheet-overlay'\][^{]*\{[^}]*z-index: var\(--z-modal-backdrop\);/
    )
    // …and the band's clusters hidden while the drawer is open, so no tool can sit over it.
    expect(SHEET_CSS).toMatch(
      /\[data-connection-sheet\][^{]*\[data-titlebar-cluster\][^{]*\{[^}]*visibility: hidden;/
    )
  })

  it('offers to connect a new hosted app, and shows a refused start with a retry', async () => {
    const onConnect = vi.fn(fail)
    renderSheet({ card: hostedCard('Gmail', 'gmail'), onConnect })

    expect(screen.getByRole('heading', { level: 3, name: 'Sign in with Gmail' })).toBeTruthy()
    expect(screen.queryByText('Connected')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))

    expect(onConnect).toHaveBeenLastCalledWith(false)
    const alert = await screen.findByRole('alert')
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }))
    expect(onConnect).toHaveBeenCalledTimes(2)
  })

  it('offers Reconnect on a connected hosted app, and none on one the gateway turned off', () => {
    const onConnect = vi.fn(ok)
    const gmail = hostedCard('Gmail', 'gmail', { connected: true })
    const { unmount } = renderSheet({ card: gmail, onConnect })

    fireEvent.click(screen.getByRole('button', { name: 'Reconnect' }))
    expect(onConnect).toHaveBeenCalledWith(true)
    unmount()

    renderSheet({
      card: { ...gmail, state: 'off', stateWord: 'serverOff', ways: { hosted: { connected: true, state: 'off' }, local: null } }
    })
    expect(screen.queryByRole('button', { name: 'Reconnect' })).toBeNull()
  })

  it('waits on an open sign-in and can stop waiting', () => {
    const onGiveUp = vi.fn()
    $accountOperations.set({ op_1: signIn })
    renderSheet({ card: hostedCard('Gmail', 'gmail'), onGiveUp })

    expect(screen.getByRole('heading', { level: 3, name: 'Finish signing in' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel connection' }))
    expect(onGiveUp).toHaveBeenCalledWith('op_1')
  })
})

function baseToolsProps(overrides: Partial<ConnectionToolsPageProps> = {}): ConnectionToolsPageProps {
  return { agentControls: true, card: TRACKER, controller: CONTROLLER, onBack: vi.fn(), ...overrides }
}

function renderTools(overrides: Partial<ConnectionToolsPageProps> = {}) {
  return render(
    <I18nProvider>
      <ConnectionToolsPage {...baseToolsProps(overrides)} />
    </I18nProvider>
  )
}

describe('ConnectionToolsPage', () => {
  it('lists tool names, facets and the Off state, and expands a tool', () => {
    renderTools()

    expect(screen.getByRole('heading', { level: 1, name: 'Tracker Tools' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'All tools (4)' })).toBeTruthy()
    expect(screen.getAllByText(/Read/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Write/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Destructive/).length).toBeGreaterThan(0)
    expect(screen.getByText('Off')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Show what List issues does' }))

    expect(screen.getByText('Tool name: list_issues')).toBeTruthy()
    expect(screen.getByText('List every issue.')).toBeTruthy()
  })

  it('filters tools from the Tool Filter popover and shows the active chips', async () => {
    renderTools()

    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    expect(await screen.findByText('Filters', { selector: '.conn-filter-title' })).toBeTruthy()
    expect(screen.getByText('What it does')).toBeTruthy()

    fireEvent.click(screen.getByRole('checkbox', { name: /^Read/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Show 2 tools' }))

    expect(screen.getByRole('button', { name: 'Clear search: Read' })).toBeTruthy()
    expect(screen.getByText('List issues')).toBeTruthy()
    expect(screen.queryByText('Create issue')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Clear search: Read' }))
    expect(screen.getByText('Create issue')).toBeTruthy()
  })

  it('raises the dirty Save/Discard bar and discards cleanly', () => {
    renderTools()

    fireEvent.click(screen.getByRole('switch', { name: 'Turn List issues off' }))

    const bar = screen.getByRole('region', { name: '1 unsaved changes' })
    expect(within(bar).getByRole('button', { name: 'Save' })).toBeTruthy()

    fireEvent.click(within(bar).getByRole('button', { name: 'Discard' }))

    expect(screen.queryByRole('region', { name: '1 unsaved changes' })).toBeNull()
  })

  it('goes back to the app from the tools page', () => {
    const onBack = vi.fn()
    renderTools({ onBack })

    fireEvent.click(screen.getByRole('button', { name: 'Tracker' }))

    expect(onBack).toHaveBeenCalledTimes(1)
  })
})
