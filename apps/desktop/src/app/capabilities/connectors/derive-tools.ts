import type { FacetSummaryRow, SwitchState, ToolInput, ToolRowModel, ToolsEditorCounts } from './types'

const FACET_ORDER: readonly string[] = ['read', 'write', 'destructive', 'unclassified']

export function toolDisplayName(slug: string): string {
  const words = slug
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_.\-/]+/g, ' ')
    .trim()

  return words.charAt(0).toUpperCase() + words.slice(1)
}

export function filterTools(tools: readonly ToolRowModel[], query: string): ToolRowModel[] {
  const needle = query.trim().toLowerCase()

  return tools.filter(
    tool => needle.length === 0 || tool.slug.toLowerCase().includes(needle) || tool.name.toLowerCase().includes(needle)
  )
}

export const switchStateOf = (on: number, total: number): SwitchState =>
  on === 0 ? 'off' : on === total ? 'on' : 'mixed'

/** One row per effect the tools declare: read, write, destructive, then the undeclared ones. */
export function facetSummary(tools: readonly ToolRowModel[]): FacetSummaryRow[] {
  return FACET_ORDER.flatMap(facet => {
    const own = tools.filter(tool => tool.facet === facet)
    const on = own.filter(tool => tool.on).length

    return own.length === 0 ? [] : [{ facet, switchState: switchStateOf(on, own.length), total: own.length }]
  })
}

const plainWords = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

export function describesNothingNew(tool: ToolRowModel): boolean {
  const description = plainWords(tool.description)

  return description === '' || description === plainWords(tool.name)
}

export function sameSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) {
    return false
  }

  const seen = new Set(a)

  return b.every(value => seen.has(value))
}

export function editorCounts(local: readonly string[], baseline: readonly string[]): ToolsEditorCounts {
  const before = new Set(baseline)
  const after = new Set(local)

  return {
    backOn: baseline.filter(slug => !after.has(slug)).length,
    off: local.filter(slug => !before.has(slug)).length
  }
}

export const toolRows = (tools: readonly ToolInput[], disabled: ReadonlySet<string>): ToolRowModel[] =>
  tools.map(tool => ({ ...tool, on: !disabled.has(tool.slug) }))
