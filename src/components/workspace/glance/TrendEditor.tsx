import { useEffect, useId, useState, type RefObject } from 'react'
import { WidgetEditorHost } from './WidgetEditorHost'
import { tabFinder } from '../../../utils/workspace-layout-queries'
import { createPortal } from 'react-dom'
import {
  CHART_NAME_MAX,
} from '../../../models/chart-widgets'
import {
  DEFAULT_TREND_NAME,
  TREND_RANGES,
  TREND_SHOWS,
  trendName,
  trendShow,
  type TrendRange,
  type TrendTabConfig,
} from '../../../models/glance-widgets'
import type { LayoutTab, TrendTab } from '../../../models/workspace-layout'
import { trendFilter } from '../../../hooks/use-glance-data'
import { usePopoverAnchor } from '../../../hooks/use-popover-anchor'
import { useLatestRef } from '../../../hooks/use-latest-ref'
import { useChartWidgetsStore } from '../../../stores/chart-widgets-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { hasFilterClause } from '../../../utils/filter-clauses'
import { PredicateChips } from '../../shared/filters/PredicateChips'
import { ExpressionReportProvider } from '../../shared/filters/expression-report'
import { DialogCloseButton } from '../../shared/DialogCloseButton'
import { HelpTip } from '../../shared/HelpTip'
import { PopoverRoot } from '../../shared/PopoverRoot'
import { TREND_SHOW_HINTS, TREND_SHOW_LABELS, trendRangeLabel } from './glance-copy'
import { useEditorDraft, widgetEditorElsewhere } from './editor-draft'
import { useEscapeCloses, usePressElsewhereCloses } from '../../../hooks/use-close-events'
import { EditorFooter } from './EditorFooter'
import styles from './ChartEditor.module.css'

/**
 * Created vs completed's open editor (`chart-widgets-store.trendEditorTabId`),
 * under the widget's title (`[data-trend-head]`).
 */
export function TrendEditorHost() {
  const tabId = useChartWidgetsStore((s) => s.trendEditorTabId)
  const close = useChartWidgetsStore((s) => s.closeTrendEditor)
  return <WidgetEditorHost tabId={tabId} find={findTrend} anchor="data-trend-head" close={close} Editor={TrendEditor} />
}

const isTrendTab = (tab: LayoutTab): tab is TrendTab => tab.kind === 'trend'
const findTrend = tabFinder(isTrendTab)

/**
 * Created vs completed's editor (the chart editor's pattern): its name, the
 * filter it counts — the Graphical / Expression filter Edit list has, with
 * Reads as —, Show as (Bars, Burndown, Cumulative) and its range. A popover
 * under the widget's title, opened by its ⋯ menu's Edit chart…. Its
 * controls edit a copy of the config, which the widget draws live
 * (`useEditorDraft`): Save writes the changed keys for good as one layout
 * config update — one undo step — and Discard drops them. Esc, × or a press
 * elsewhere close it at once while nothing changed, else ask Save / Discard
 * / Keep editing.
 */
function TrendEditor({ tab, anchorRef, onClose }: {
  tab: TrendTab
  /** The widget's title it sits under. */
  anchorRef: RefObject<HTMLElement | null>
  onClose: () => void
}) {
  const id = useId()
  const storedName = trendName(tab.config)
  const edit = useEditorDraft<TrendTabConfig>({
    tabId: tab.id,
    stored: tab.config,
    write: (p) => useWorkspaceStore.getState().patchTabConfig(tab.id, 'trend', p, `Edited chart “${trendName({ name: p.name ?? tab.config.name })}”`),
    onClose,
    promptTitle: `Save changes to “${storedName}”?`,
  })
  const config = edit.draft
  const patch = edit.patch
  const filter = trendFilter(config)
  const show = trendShow(config)
  const { panelRef, style, caret } = usePopoverAnchor({
    anchor: { kind: 'ref', ref: anchorRef },
    open: true,
    onClose: edit.requestClose,
    placement: 'bottom-start',
    closeOnScroll: false,
    closeOnResize: false,
    closeOnEscape: false,
    closeOnOutsideClick: false,
    observeSize: true,
    caret: true,
  })
  const [panel, setPanel] = useState<HTMLDivElement | null>(null)
  const panelEl = useLatestRef(panel)
  useEscapeCloses(panelEl, edit.requestClose, { leaveLayersAbove: true })
  usePressElsewhereCloses((t) => widgetEditorElsewhere(t, panelEl.current, anchorRef.current), edit.requestClose)

  // The focus goes back to the widget when it was inside the editor as it closed.
  useEffect(() => () => {
    const active = document.activeElement
    if (!active || active === document.body || !active.isConnected || panelEl.current?.contains(active)) {
      anchorRef.current?.closest('section')?.querySelector<HTMLElement>('button, [tabindex]')?.focus({ preventScroll: true })
    }
  }, [anchorRef, panelEl])

  const noFilter = !hasFilterClause(filter) && !filter.expression
  return createPortal(
    <PopoverRoot
      ref={(el) => {
        panelRef(el)
        setPanel(el)
      }}
      style={style}
      caret={caret}
      className={styles.editor}
      role="dialog"
      aria-labelledby={`${id}-title`}
      data-trend-editor={tab.id}
    >
      <div className={styles.header}>
        <span id={`${id}-title`} className={styles.title}>Edit chart</span>
        <DialogCloseButton size={24} onClick={() => { edit.requestClose() }} />
      </div>
      <ExpressionReportProvider value={edit.reportExpression}>
        <div className={styles.body}>
          <label className={styles.field}>
            <span className={styles.label}>Name</span>
            <input
              type="text"
              className={styles.input}
              value={config.name ?? DEFAULT_TREND_NAME}
              maxLength={CHART_NAME_MAX}
              placeholder={DEFAULT_TREND_NAME}
              autoFocus
              onChange={(e) => patch({ name: e.target.value.slice(0, CHART_NAME_MAX) })}
            />
          </label>
          <div className={styles.fieldset} role="group" aria-labelledby={`${id}-filter`}>
            <span className={styles.labelRow}>
              <span id={`${id}-filter`} className={styles.label}>Count tasks where</span>
              <HelpTip label="Count tasks where" text="Among the tasks the top bar shows. Each day counts the tasks the filter kept that day." />
            </span>
            <div className={styles.filter} data-testid="trend-editor-filter">
              <PredicateChips
                predicate={filter}
                onChange={(next) => patch({ filter: next })}
                addLabel="Count tasks where"
                layout="stack"
                inDialog
                before={noFilter ? <span className={styles.noFilter}>No filter — every task</span> : undefined}
              />
            </div>
          </div>
          <div className={styles.fieldset} role="group" aria-labelledby={`${id}-show`}>
            <span id={`${id}-show`} className={styles.label}>Show as</span>
            <div className={styles.segmented} role="radiogroup" aria-labelledby={`${id}-show`} data-testid="trend-editor-show">
              {TREND_SHOWS.map((s) => (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={show === s}
                  className={styles.segment}
                  onClick={() => patch({ show: s })}
                >
                  {TREND_SHOW_LABELS[s]}
                </button>
              ))}
            </div>
            <span className={styles.hint}>{TREND_SHOW_HINTS[show]}</span>
          </div>
          <label className={styles.field}>
            <span className={styles.label}>Range</span>
            <select className={styles.select} value={config.range} onChange={(e) => patch({ range: e.target.value as TrendRange })}>
              {TREND_RANGES.map((r) => <option key={r} value={r}>{trendRangeLabel(r)}</option>)}
            </select>
          </label>
        </div>
      </ExpressionReportProvider>
      <EditorFooter draft={edit} />
    </PopoverRoot>,
    document.body,
  )
}
