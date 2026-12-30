import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { MAP_CHART_CORNER_MAX, type MapNode } from '../../models/maps/map-doc'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import { useMapsStore } from '../../stores/maps/maps-store'
import { CHART_DOT_RADIUS, CHART_LABEL_GAP, CHART_PLOT, axisColumns, cornerSlot, placeDots, readChart, type ChartAxis, type ChartKey, type ChartMark, type ChartOmittedItem, type ChartRead } from '../../utils/maps/map-chart'
import { gridValues } from '../../utils/maps/map-cells'
import { shownEnd } from '../../utils/maps/map-links'
import { mapTables } from '../../utils/maps/map-tables'
import { AnchoredPicker } from '../shared/AnchoredPicker'
import { MoreIcon, WidgetKindIcon } from '../shared/icons'
import { usePopoverFocus } from '../shared/use-popover-focus'
import { Chevron, Words } from './CanvasNodes'
import { CHART_CORNERS } from './map-chart-menu'
import { CHART_ATTR, CHART_DOT_ATTR, GRAB_ATTR, OBJECT_ATTR, TOP_ATTR, lightNode, nodeIdOf, mainPress, pressPans, useCanvas, type ChartPick } from './canvas-context'
import canvasStyles from './MapCanvas.module.css'
import styles from './MapChart.module.css'

/**
 * A chart on the canvas: a titled box among the parts and notes (dragged by
 * its header or its body, pushed and settled as a part is) that reads one
 * table (`utils/maps/map-chart`) and draws each of its rows that has a
 * value in both of two columns as a dot, its words beside it. With bands it
 * is cut into cells, which a column can shade; at 2 by 2 its corners take
 * names typed in place. Pointing at a dot lights its row in the table and
 * pointing at the row lights the dot; a click on a dot puts the caret in
 * its item, and a right-click opens that item's menu (the canvas's). Its
 * own menu is on its title bar's button. Collapsed, it is its header alone.
 */
export function CanvasChart({ node }: { node: MapNode }) {
  const { map, kids, tasks, selection, marked, api } = useCanvas()
  const read = useMemo(() => {
    const table = map.nodes.find((n) => n.id === node.reads)
    const values = table ? gridValues(kids, table) : undefined
    return { chart: readChart(map, kids, node, (item) => tasks.get(item.id)?.title ?? item.text, values), values }
  }, [map, kids, node, tasks])
  const selected = selection.has(node.id)
  const isMarked = marked === node.id
  const cls = [canvasStyles.box, canvasStyles.wide, styles.chart, node.folded ? canvasStyles.folded : '', selected ? canvasStyles.selected : '', isMarked ? canvasStyles.marked : ''].join(' ')
  return (
    <section
      className={cls}
      {...{ [OBJECT_ATTR]: node.id, [CHART_ATTR]: node.id }}
      data-selected={selected ? '' : undefined}
      data-marked={isMarked ? '' : undefined}
      data-chart-state={read.chart.state}
      aria-label={node.text || 'Chart'}
    >
      <header className={canvasStyles.head} {...{ [GRAB_ATTR]: node.id }}>
        <Chevron node={node} has />
        {/* The app's scatter plot (two axes and three dots), as the tool's button. */}
        <span className={canvasStyles.timelineIcon} aria-hidden="true"><WidgetKindIcon kind="neglect" /></span>
        <Words node={node} placeholder="Chart" label="Chart" />
        {api.interactive && (
          <button
            type="button"
            className={canvasStyles.objectMore}
            tabIndex={-1}
            aria-label="Chart menu"
            aria-haspopup="menu"
            data-map-control=""
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation()
              const r = e.currentTarget.getBoundingClientRect()
              api.openItemMenu(node.id, r.left, r.bottom + 4)
            }}
          >
            <MoreIcon />
          </button>
        )}
      </header>
      {!node.folded && (read.chart.state === 'drawn'
        ? <ChartPlot node={node} chart={read.chart} />
        : <ChartEmpty node={node} chart={read.chart} canPick={read.values !== undefined && read.chart.state !== 'table' && axisColumns(read.chart.table, read.values).length > 0} />)}
    </section>
  )
}

/** A pick named in a chart's empty state: a quiet button that opens its menu under itself. */
function Pick({ node, pick, children }: { node: MapNode; pick: ChartPick; children: ReactNode }) {
  const { api } = useCanvas()
  return (
    <button
      type="button"
      className={canvasStyles.objectPick}
      tabIndex={-1}
      aria-haspopup="menu"
      data-map-control=""
      data-chart-pick={pick}
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => {
        e.stopPropagation()
        api.openChartPick(node.id, pick, e.currentTarget)
      }}
    >
      {children}
    </button>
  )
}

/** A chart with nothing to plot: why, in a quiet line, with the pick it waits for. */
function ChartEmpty({ node, chart, canPick }: { node: MapNode; chart: Exclude<ChartRead, { state: 'drawn' }>; canPick: boolean }) {
  const { map, kids, api } = useCanvas()
  if (chart.state === 'table') {
    return (
      <div className={canvasStyles.objectEmpty} data-chart-empty="table">
        {mapTables(map, kids).length > 0
          ? <Pick node={node} pick="table"><span>Pick a table…</span></Pick>
          : (
            <>
              <span>No table on this map</span>
              <button
                type="button"
                className={canvasStyles.objectPick}
                tabIndex={-1}
                data-map-control=""
                data-object-new-table=""
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation()
                  api.newTableFor(node.id)
                }}
              >
                <span>New table</span>
              </button>
            </>
          )}
      </div>
    )
  }
  if (!canPick) {
    return <div className={canvasStyles.objectEmpty} data-chart-empty="columns">No column of numbers or options in {chart.table.text.trim() || 'the table'}</div>
  }
  return (
    <div className={canvasStyles.objectEmpty} data-chart-empty={chart.state}>
      {chart.state === 'rows' && <span>No row has both values</span>}
      {chart.state === 'rows' && chart.omitted.length > 0 && (
        <ChartCoverage mapId={map.id} shown={0} total={chart.totalItems} omitted={chart.omitted} />
      )}
      <Pick node={node} pick="x"><span>Across: {chart.x?.name ?? 'pick a column…'}</span></Pick>
      <Pick node={node} pick="y"><span>Up: {chart.y?.name ?? 'pick a column…'}</span></Pick>
    </div>
  )
}

/** How wide the ticks of the axis up are drawn: as its longest, within a limit. */
function upTicksWidth(axis: ChartAxis): number {
  const longest = axis.ticks.reduce((most, t) => Math.max(most, t.label.length), 0)
  return Math.min(96, Math.max(18, Math.ceil(longest * 6.2) + 8))
}

/** Where corner `index` (top left, top right, bottom left, bottom right) sits in the plot. */
function cornerPlace(index: number): CSSProperties {
  return { ...(index % 2 === 0 ? { left: 4 } : { right: 4 }), ...(index < 2 ? { top: 3 } : { bottom: 3 }) }
}

/** The plot: its axes, bands and shades, its dots and their words, its corners' names and its key. */
function ChartPlot({ node, chart }: { node: MapNode; chart: Extract<ChartRead, { state: 'drawn' }> }) {
  const { map, api, corner: asked } = useCanvas()
  const { w, h } = CHART_PLOT
  const marks = useMemo(() => placeDots(chart.dots), [chart.dots])
  const [lit, setLit] = useState<string | null>(null)
  const [corner, setCorner] = useState<number | null>(null)
  // Corner names › in the chart's menu: the caret goes into the corner asked for, once per request.
  const [answered, setAnswered] = useState(asked?.token ?? null)
  if (asked && asked.token !== answered) {
    setAnswered(asked.token)
    if (asked.id === node.id && chart.corners) setCorner(asked.index)
  }
  const plotRef = useRef<HTMLDivElement>(null)
  // Esc in a corner's field: what was typed is dropped, though the field's blur follows.
  const dropped = useRef(false)

  // Pointing at a row of the table lights its dot here.
  const ids = useMemo(() => new Set(chart.dots.map((d) => d.id)), [chart.dots])
  useEffect(() => {
    const plot = plotRef.current
    const own = plot?.closest(`[${TOP_ATTR}]`)
    const world = own?.parentElement
    if (!plot || !own || !world || !api.interactive) return
    const over = (e: Event) => {
      const target = e.target
      if (!(target instanceof Element) || own.contains(target)) return
      const id = nodeIdOf(target)
      setLit(id !== null && ids.has(id) ? id : null)
    }
    const out = () => setLit(null)
    world.addEventListener('pointerover', over)
    world.addEventListener('pointerleave', out)
    return () => {
      world.removeEventListener('pointerover', over)
      world.removeEventListener('pointerleave', out)
    }
  }, [ids, api.interactive])

  /** A dot (or its words) pointed at: it is lit, and so is its item where it sits (or the box it is collapsed into). */
  const point = (el: Element, id: string | null) => {
    setLit(id)
    lightNode(el, id === null ? null : shownEnd(map, id))
  }
  /** A click on a dot: its item shown where it sits, the caret in its words. */
  const pick = (mark: ChartMark) => useMapDialogsStore.getState().revealNode(map.id, mark.id, false, { start: mark.label.length })

  const markProps = (mark: ChartMark) => ({
    [CHART_DOT_ATTR]: mark.id,
    'data-chart-lit': lit === mark.id ? '' : undefined,
    onPointerEnter: (e: { currentTarget: Element }) => point(e.currentTarget, mark.id),
    onPointerLeave: (e: { currentTarget: Element }) => point(e.currentTarget, null),
    // The press is the dot's own: it neither selects nor drags the chart. With the Hand tool or Space held it pans the canvas.
    onPointerDown: (e: { button: number; ctrlKey: boolean; currentTarget: Element; stopPropagation: () => void }) => { if (mainPress(e) && !pressPans(e.currentTarget)) e.stopPropagation() },
    onClick: () => pick(mark),
  })

  const keepCorner = (index: number, name: string) => {
    setCorner(null)
    if (dropped.current) return
    if (useMapsStore.getState().openMapId === map.id) useMapsStore.getState().setChartCorner(node.id, cornerSlot(index, chart.x, chart.y), name)
  }
  const reach = CHART_DOT_RADIUS + CHART_LABEL_GAP

  return (
    <div className={styles.body} data-chart-body="">
      <div className={styles.frame} style={{ gridTemplateColumns: `16px ${upTicksWidth(chart.y)}px ${w}px`, gridTemplateRows: `${h}px 18px 18px` }}>
        <div className={styles.upName} data-chart-axis="y" data-reversed={chart.y.reversed ? '' : undefined}>
          {chart.y.column.name}{chart.y.reversed ? ' ↓' : ''}
        </div>
        <div className={styles.upTicks} aria-hidden="true">
          {chart.y.ticks.map((t) => <span key={t.at} className={styles.tick} style={{ bottom: t.at * h }}>{t.label}</span>)}
        </div>
        <div ref={plotRef} className={styles.plot} data-chart-plot="" data-chart-bands={chart.x.bands.length > 0 ? `${chart.x.bands.length}x${chart.y.bands.length}` : undefined} data-chart-shaded={chart.shades.length > 0 ? '' : undefined}>
          <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`${chart.y.column.name} by ${chart.x.column.name}: ${marks.length} ${marks.length === 1 ? 'item' : 'items'}`}>
            {chart.shades.map((s) => {
              const bx = chart.x.bands[s.x]
              const by = chart.y.bands[s.y]
              if (!bx || !by) return null
              return <rect key={`${s.x}:${s.y}`} className={styles.shade} x={bx.from * w} y={(1 - by.to) * h} width={(bx.to - bx.from) * w} height={(by.to - by.from) * h} fill={s.color} data-chart-shade={`${s.x}:${s.y}`} data-color={s.color} />
            })}
            <path className={styles.edge} d={`M0.5 0.5H${w - 0.5}V${h - 0.5}`} fill="none" />
            {chart.x.bands.slice(1).map((b) => <line key={`x${b.from}`} className={styles.bandLine} x1={b.from * w} x2={b.from * w} y1={0} y2={h} data-chart-band="x" />)}
            {chart.y.bands.slice(1).map((b) => <line key={`y${b.from}`} className={styles.bandLine} x1={0} x2={w} y1={(1 - b.from) * h} y2={(1 - b.from) * h} data-chart-band="y" />)}
            <path className={styles.axisLine} d={`M0.5 0V${h - 0.5}H${w}`} fill="none" />
            {marks.map((mark) => (
              <g
                key={mark.id}
                className={styles.dot}
                style={mark.color ? ({ '--dot': mark.color } as CSSProperties) : undefined}
                data-x={mark.xText}
                data-y={mark.yText}
                data-at={`${Math.round(mark.x * 1000) / 1000},${Math.round(mark.y * 1000) / 1000}`}
                data-color={mark.color ?? undefined}
                {...markProps(mark)}
              >
                <circle className={styles.hit} cx={mark.px} cy={mark.py} r={CHART_DOT_RADIUS + 3} />
                <circle className={styles.ring} cx={mark.px} cy={mark.py} r={CHART_DOT_RADIUS + 2.5} />
                <circle className={styles.mark} cx={mark.px} cy={mark.py} r={CHART_DOT_RADIUS} />
              </g>
            ))}
          </svg>
          {chart.corners?.map((name, i) => (corner === i
            ? (
              <input
                key={i}
                className={styles.cornerField}
                style={cornerPlace(i)}
                defaultValue={name}
                maxLength={MAP_CHART_CORNER_MAX}
                aria-label={`${CHART_CORNERS[i]} corner`}
                autoFocus
                data-chart-corner={i}
                onFocus={(e) => {
                  dropped.current = false
                  e.currentTarget.select()
                }}
                onBlur={(e) => keepCorner(i, e.currentTarget.value)}
                onKeyDown={(e) => {
                  // The field's keys are its own: none of the canvas's.
                  e.stopPropagation()
                  if (e.nativeEvent.isComposing) return
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    e.currentTarget.blur()
                  } else if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
                    // Tab keeps the name and goes on to the next corner (Shift+Tab: the one before), round the four.
                    e.preventDefault()
                    e.currentTarget.blur()
                    setCorner((i + (e.shiftKey ? 3 : 1)) % 4)
                  } else if (e.key === 'Escape') {
                    e.preventDefault()
                    dropped.current = true
                    setCorner(null)
                    api.toPage()
                  }
                }}
              />
            )
            : (name !== '' || api.interactive) && (
              <button
                key={i}
                type="button"
                className={styles.corner}
                style={cornerPlace(i)}
                tabIndex={-1}
                aria-label={`${CHART_CORNERS[i]} corner${name === '' ? '' : `: ${name}`}`}
                // A name is part of the drawing, so a picture or a print keeps it: no `data-map-control`.
                data-chart-corner={i}
                data-unnamed={name === '' ? '' : undefined}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation()
                  setCorner(i)
                }}
              >
                {name === '' ? 'Name' : name}
              </button>
            )))}
          {marks.map((mark) => (
            <span
              key={mark.id}
              className={styles.label}
              style={{
                top: mark.py,
                maxWidth: mark.room,
                ...(mark.side === 'right' ? { left: mark.px + reach - 2 } : { right: w - mark.px + reach - 2 }),
              }}
              data-chart-label={mark.id}
              data-side={mark.side}
              data-tooltip={mark.label || undefined}
              {...markProps(mark)}
            >
              {mark.label || 'Item'}
            </span>
          ))}
        </div>
        <div className={styles.acrossTicks} aria-hidden="true">
          {chart.x.ticks.map((t) => (
            <span key={t.at} className={styles.tick} style={{ left: t.at * w, maxWidth: chart.x.kind === 'options' ? w / Math.max(1, chart.x.ticks.length) - 4 : undefined }}>{t.label}</span>
          ))}
        </div>
        <div className={styles.acrossName} data-chart-axis="x" data-reversed={chart.x.reversed ? '' : undefined}>
          {chart.x.column.name}{chart.x.reversed ? ' ←' : ''}
        </div>
      </div>
      {(chart.colorKey || chart.shadeKey || chart.omitted.length > 0) && (
        <div className={styles.keys} data-chart-keys="">
          {chart.colorKey ? <Key chartKey={chart.colorKey} of="color" /> : chart.shadeKey ? <span /> : null}
          {chart.shadeKey && <Key chartKey={chart.shadeKey} of="shade" />}
          {chart.omitted.length > 0 && (
            <ChartCoverage mapId={map.id} shown={chart.dots.length} total={chart.totalItems} omitted={chart.omitted} />
          )}
        </div>
      )}
    </div>
  )
}

/** Coverage badge when some table rows are omitted; interactive popover lists each omitted row, reason, and jump-to-row. */
function ChartCoverage({ mapId, shown, total, omitted }: {
  mapId: number
  shown: number
  total: number
  omitted: readonly ChartOmittedItem[]
}) {
  const { api } = useCanvas()
  const [open, setOpen] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  // The list holds the keyboard while it is open: the focus goes to its first row, Tab goes round its rows, and the
  // focus is the button's again once it closes. A press elsewhere and Esc close it (`AnchoredPicker`).
  const onTab = usePopoverFocus({ open, panelRef, triggerRef: btnRef })

  const label = `${shown} of ${total} ${total === 1 ? 'item' : 'items'} shown`
  if (!api.interactive) {
    return <span className={styles.coverageStatic} data-chart-coverage="">{label}</span>
  }
  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={styles.coverageButton}
        data-chart-coverage=""
        aria-expanded={open}
        aria-haspopup="dialog"
        onMouseDown={(e) => e.preventDefault()}
        // The press is the button's own: it neither selects nor drags the chart. With the Hand tool or Space held it pans the canvas.
        onPointerDown={(e) => { if (!pressPans(e.currentTarget)) e.stopPropagation() }}
        onClick={(e) => {
          e.stopPropagation()
          if (pressPans(e.currentTarget)) return
          setOpen((v) => !v)
        }}
      >
        {label}
      </button>
      {open && (
        <AnchoredPicker anchorRef={btnRef} anchorIsInside closeOnEscape onClose={() => setOpen(false)} dialogLabel="Omitted items">
          <div ref={panelRef} className={styles.omittedPopover} data-chart-omitted="" onKeyDown={onTab}>
            <div className={styles.omittedHeader}>
              Not plotted ({omitted.length})
            </div>
            <div className={styles.omittedList}>
              {omitted.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={styles.omittedRow}
                  data-chart-omitted-item={item.id}
                  data-omit-kind={item.kind}
                  onClick={(e) => {
                    e.stopPropagation()
                    setOpen(false)
                    useMapDialogsStore.getState().revealNode(mapId, item.id, true)
                  }}
                >
                  <span className={styles.omittedTitle}>{item.label || 'Untitled'}</span>
                  <span className={styles.omittedReason}>{item.reason}</span>
                </button>
              ))}
            </div>
          </div>
        </AnchoredPicker>
      )}
    </>
  )
}

/** One key under the plot: what colors the dots (round marks), or what shades the bands (square ones). */
function Key({ chartKey, of }: { chartKey: ChartKey; of: 'color' | 'shade' }) {
  return (
    <div className={styles.key} data-chart-key={of}>
      {chartKey.name !== undefined && <span className={styles.keyName}>{chartKey.name}</span>}
      {chartKey.entries.map((entry, i) => (
        <span key={i} className={styles.keyEntry}>
          <span className={of === 'color' ? styles.keyDot : styles.keySwatch} style={entry.color ? ({ '--dot': entry.color } as CSSProperties) : undefined} />
          {entry.label}
        </span>
      ))}
      {chartKey.scale && (
        <span className={styles.keyEntry}>
          {chartKey.scale.from}
          <span className={styles.keyScale} data-shade={of === 'shade' ? '' : undefined} style={{ background: `linear-gradient(to right, ${chartKey.scale.colors.join(', ')})` }} />
          {chartKey.scale.to}
        </span>
      )}
    </div>
  )
}
