import { useMemo } from 'react'
import { numberEntryOf, type NumberConfig, type NumberItem } from '../../../models/glance-widgets'
import { useWidgetPreviewStore } from '../../../stores/widget-preview-store'
import type { GlanceResult } from '../glance/glance-hooks'
import type { OnGlanceDrill } from '../glance/glance-types'
import { NumberWidget } from '../glance/NumberWidget'

/**
 * One Number of a Numbers widget, drawn by its shape (`glance/NumberWidget`)
 * — from its open editor's unsaved config while there is one
 * (`widget-preview-store`, under the Number's id), else from its item's. A
 * Numbers widget's slot, a phone's two-up item and the widget popup draw a
 * Number through it, its click opening its tasks (`onDrill`; absent: its
 * numbers aren't buttons).
 */
export function NumberBody({ item, onResult, onDrill }: {
  item: NumberItem
  onResult?: (result: GlanceResult) => void
  onDrill?: OnGlanceDrill
}) {
  const preview = useWidgetPreviewStore((s) => s.configs[item.id]) as NumberConfig | undefined
  // One object per item and preview: the Number's hooks' shared memos key on its config.
  const number = useMemo(() => numberEntryOf(item, preview), [item, preview])
  return <NumberWidget tab={number} onResult={onResult} onDrill={onDrill} />
}
