import type { ReactElement } from 'react'
import type { GlanceTab } from '../../../models/workspace-layout'
import { useWidgetPreviewStore } from '../../../stores/widget-preview-store'
import { NumberBody } from '../numbers/NumberBody'
import type { GlanceWidgetProps } from './glance-hooks'
import { BreakdownWidget } from './BreakdownWidget'
import { TrendWidget } from './TrendWidget'

/**
 * A glance tab's widget, by kind (a case per kind: a new glance kind doesn't
 * compile without one) — drawn from its open editor's unsaved config while
 * there is one (`widget-preview-store`), else from the tab's. A Numbers tab
 * draws its Numbers bare, each through `numbers/NumberBody` (its own preview,
 * under its own id): in a cell it is `numbers/NumbersWidget`, with each
 * Number's controls and menu.
 */
export function GlanceWidget({ tab: stored, ...props }: GlanceWidgetProps<GlanceTab>): ReactElement | null {
  const preview = useWidgetPreviewStore((s) => s.configs[stored.id])
  const tab = preview ? ({ ...stored, config: preview } as GlanceTab) : stored
  switch (tab.kind) {
    case 'numbers': return <>{tab.config.items.map((item) => <NumberBody key={item.id} item={item} {...props} />)}</>
    case 'trend': return <TrendWidget tab={tab} {...props} />
    // D26 P8: the chart widget.
    case 'breakdown': return <BreakdownWidget tab={tab} {...props} />
  }
}
