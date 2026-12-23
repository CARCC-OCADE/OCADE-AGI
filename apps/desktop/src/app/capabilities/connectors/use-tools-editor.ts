import { useCallback, useEffect, useMemo, useState } from 'react'

import { editorCounts, sameSet } from './derive-tools'
import type { ToolRowModel, ToolsEditorCounts, ToolsEditorPhase, ToolsEditorStatus } from './types'

export type SaveResult = 'failed' | 'saved'

export interface UseToolsEditorOptions {
  editorKey?: string
  onSave: (disabled: string[]) => Promise<SaveResult>
  savedDisabled: readonly string[]
  status?: ToolsEditorStatus | null
  tools: readonly ToolRowModel[]
}

export interface ToolsEditor {
  counts: ToolsEditorCounts
  dirty: boolean
  discard: () => void
  isOn: (slug: string) => boolean
  phase: ToolsEditorPhase
  save: () => Promise<SaveResult>
  saveFailed: boolean
  toggle: (slug: string) => void
  toggleAll: (on: boolean) => void
}

export function useToolsEditor({
  editorKey,
  onSave,
  savedDisabled,
  status,
  tools
}: UseToolsEditorOptions): ToolsEditor {
  const [local, setLocal] = useState<string[]>([...savedDisabled])
  const [baseline, setBaseline] = useState<string[]>([...savedDisabled])
  const [saving, setSaving] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)

  const savedKey = `${editorKey ?? ''}\u0000${[...savedDisabled].sort().join('\u0000')}`

  useEffect(() => {
    setLocal([...savedDisabled])
    setBaseline([...savedDisabled])
    setSaving(false)
    setSaveFailed(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedKey])

  const known = useMemo(() => new Set(tools.map(tool => tool.slug)), [tools])
  const disabledSet = useMemo(() => new Set(local), [local])
  const dirty = !sameSet(local, baseline)
  const counts = useMemo(() => editorCounts(local, baseline), [local, baseline])

  const toggle = useCallback((slug: string) => {
    setSaveFailed(false)
    setLocal(previous => (previous.includes(slug) ? previous.filter(s => s !== slug) : [...previous, slug]))
  }, [])

  const toggleAll = useCallback(
    (on: boolean) => {
      setSaveFailed(false)
      setLocal(on ? [] : [...known])
    },
    [known]
  )

  const discard = useCallback(() => {
    setLocal(baseline)
    setSaving(false)
    setSaveFailed(false)
  }, [baseline])

  const save = useCallback(async () => {
    setSaving(true)
    setSaveFailed(false)

    const result = await onSave(local)

    setSaving(false)
    setSaveFailed(result === 'failed')

    if (result === 'saved') {
      setBaseline(local)
    }

    return result
  }, [local, onSave])

  const isOn = useCallback((slug: string) => known.has(slug) && !disabledSet.has(slug), [disabledSet, known])

  return {
    counts,
    dirty,
    discard,
    isOn,
    phase: status ?? (saving ? 'saving' : 'ready'),
    save,
    saveFailed,
    toggle,
    toggleAll
  }
}
