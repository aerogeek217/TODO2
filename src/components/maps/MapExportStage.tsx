import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { MapNode, MapPoint, PersistedMapDoc } from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useTaskIndex } from '../../hooks/maps/use-map-tasks'
import { settleCanvas, type CanvasRect } from '../../utils/maps/canvas-push'
import { setPlaces } from '../../utils/maps/canvas-edits'
import { unfoldAll } from '../../utils/maps/fold-all'
import { objectsOf, outlineTop } from '../../utils/maps/outline'
import { ownDates, taskDates, type MapDates } from '../../utils/maps/map-dates'
import { CanvasTop, UnsortedLine } from './CanvasNodes'
import { CanvasLinks } from './CanvasLinks'
import { CanvasContext, TOP_ATTR, UNSORTED_ATTR, type CanvasApi, type CanvasState } from './canvas-context'
import { mapTaskOf, type MapTask } from './map-task'
import canvasStyles from './MapCanvas.module.css'
import styles from './MapExport.module.css'

/** Room round the map in the picture and the print (px). */
const PAD = 32
/** Room between the map and the Unsorted strip beside it. */
const STRIP_GAP = 48

/** The drawn size of a stage, once laid out. */
export interface StageSize {
  width: number
  height: number
}

const NO_SELECTION: ReadonlySet<string> = new Set()
const NO_API: CanvasApi = {
  onFieldKey: () => {},
  onFieldText: () => {},
  onFieldBlur: () => {},
  toggleFold: () => {},
  pickKind: () => {},
  pickStatus: () => {},
  openNotes: () => {},
  editWords: () => {},
  openItemMenu: () => {},
  toPage: () => {},
  addItem: () => {},
  addOption: () => {},
  removeOption: () => {},
  openDates: () => {},
  startResize: () => {},
  resetWidth: () => {},
  openChartPick: () => {},
  openBoardPick: () => {},
  openComparePick: () => {},
  newTableFor: () => {},
  createBoardFromColumn: () => {},
  getZoom: () => 1,
  setColumnResizing: () => {},
  emitFrame: () => {},
}

/** Where the drawn map sits in the stage: its offset, size, and the strip's place. */
interface Frame {
  ox: number
  oy: number
  width: number
  height: number
  strip: MapPoint | null
}

/**
 * The whole map as the canvas draws it — every part unfolded, its notes and
 * lines, the Unsorted strip beside it on the right — at its natural size
 * (100%, whatever the canvas's pan and zoom), still and in the light theme
 * (dark text on white), for Save picture and Print (board 5).
 *
 * Drawn with the canvas's own parts (`CanvasTop`, `CanvasLinks`,
 * `UnsortedLine`) over the map with every fold opened. Opened parts are
 * taller than the places stored for them allow, so the stage settles them
 * apart here as the canvas would on Expand all (`settleCanvas`, the grown
 * parts first) — for this drawing only, nothing is written. Then it frames
 * the map, places the strip and tells `onReady` its size.
 */
export function MapExportStage({ map, selectedIds, onReady }: {
  map: PersistedMapDoc
  /** When provided, exports only these top-level nodes (and their contents / internal lines) while linked views still read the full map. */
  selectedIds?: readonly string[]
  onReady: (stage: HTMLElement, size: StageSize) => void
}) {
  const kinds = useMapsStore((s) => s.kinds)
  const { tasks: taskIndex, loaded } = useTaskIndex()
  const rootRef = useRef<HTMLDivElement>(null)
  const worldRef = useRef<HTMLDivElement>(null)
  const stripRef = useRef<HTMLDivElement>(null)
  const [places, setPlacesState] = useState<ReadonlyMap<string, MapPoint> | null>(null)
  const [frame, setFrame] = useState<Frame | null>(null)
  const reported = useRef(false)

  const opened = useMemo(() => unfoldAll(map), [map])
  const doc = useMemo((): PersistedMapDoc => (places && places.size > 0 ? { ...setPlaces(opened, places), id: opened.id } : opened), [opened, places])
  const top = useMemo(() => outlineTop(doc), [doc])
  // The timelines as they are (Expand all leaves a collapsed one so), among the parts and notes.
  const allTops = useMemo(() => [...top.placed, ...objectsOf(doc)], [top, doc])
  const selectedSet = useMemo(() => (selectedIds ? new Set(selectedIds) : null), [selectedIds])
  const tops = useMemo(() => (selectedSet ? allTops.filter((n) => selectedSet.has(n.id)) : allTops), [allTops, selectedSet])
  const state = useMemo<CanvasState>(() => {
    const kids = new Map<string | null, MapNode[]>()
    for (const n of doc.nodes) {
      const list = kids.get(n.parentId)
      if (list) list.push(n)
      else kids.set(n.parentId, [n])
    }
    for (const list of kids.values()) list.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
    const taskByNode = new Map<string, MapTask>()
    const dates = new Map<string, MapDates>()
    for (const n of doc.nodes) {
      const task = mapTaskOf(n, taskIndex, loaded)
      if (task) taskByNode.set(n.id, task)
      const live = task?.live ? taskIndex.get(task.id) : undefined
      const when = live ? taskDates(live) : task ? null : ownDates(n)
      if (when) dates.set(n.id, when)
    }
    return { map: doc, kinds, kids, editing: null, selection: NO_SELECTION, picked: NO_SELECTION, lifted: NO_SELECTION, tasks: taskByNode, notes: new Map(), dates, marked: null, api: NO_API }
  }, [doc, kinds, taskIndex, loaded])

  // For selection exports, draw only lines whose BOTH ends live inside the selected subtrees.
  const linksDoc = useMemo((): PersistedMapDoc => {
    if (!selectedSet) return doc
    const included = new Set<string>()
    const collect = (id: string) => {
      if (included.has(id)) return
      included.add(id)
      for (const child of state.kids.get(id) ?? []) collect(child.id)
    }
    for (const n of tops) collect(n.id)
    return { ...doc, links: doc.links.filter((l) => included.has(l.from) && included.has(l.to)) }
  }, [doc, selectedSet, state.kids, tops])

  // 1. The opened parts settled apart (as the canvas would on Expand all), once.
  useLayoutEffect(() => {
    const world = worldRef.current
    if (!world || places !== null) return
    const rects: CanvasRect[] = []
    for (const n of tops) {
      const el = world.querySelector<HTMLElement>(`[${TOP_ATTR}="${n.id.replace(/["\\]/g, '\\$&')}"]`)
      if (!el || !n.at) continue
      rects.push({ id: n.id, x: n.at.x, y: n.at.y, w: el.offsetWidth, h: el.offsetHeight, part: n.role !== 'item' })
    }
    const grown = tops.filter((n) => n.role === 'part' && map.nodes.some((m) => m.id === n.id && m.folded)).map((n) => n.id)
    setPlacesState(settleCanvas(rects, grown))
  }, [map, places, tops])

  // 2. Framed: the map's extent (boxes, notes, lines and labels) with room round it, the strip beside it.
  useLayoutEffect(() => {
    const world = worldRef.current
    if (!world || places === null || frame !== null) return
    const o = world.getBoundingClientRect()
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    const take = (r: { left: number; top: number; right: number; bottom: number }) => {
      if (r.right <= r.left && r.bottom <= r.top) return
      minX = Math.min(minX, r.left - o.left)
      minY = Math.min(minY, r.top - o.top)
      maxX = Math.max(maxX, r.right - o.left)
      maxY = Math.max(maxY, r.bottom - o.top)
    }
    for (const el of world.querySelectorAll<HTMLElement>(`[${TOP_ATTR}]`)) take(el.getBoundingClientRect())
    for (const el of world.querySelectorAll<HTMLElement>('[data-map-link-label]:not([hidden])')) take(el.getBoundingClientRect())
    for (const g of world.querySelectorAll<SVGGElement>('[data-map-link]:not([hidden])')) take(g.getBoundingClientRect())
    if (!Number.isFinite(minX)) {
      minX = 0
      minY = 0
      maxX = 0
      maxY = 0
    }
    const mapWidth = maxX - minX
    const hasStrip = selectedSet === null && top.unsorted.length > 0
    const strip = hasStrip ? { x: (mapWidth > 0 ? mapWidth + PAD + STRIP_GAP : PAD), y: PAD } : null
    setFrame({ ox: PAD - minX, oy: PAD - minY, width: mapWidth + PAD * 2, height: maxY - minY + PAD * 2, strip })
  }, [frame, places, selectedSet, top])

  // 3. Laid out (the lines to Unsorted drawn to the strip where it now is): the size told.
  useLayoutEffect(() => {
    const root = rootRef.current
    const world = worldRef.current
    if (!root || !world || frame === null || reported.current) return
    const strip = stripRef.current
    const width = Math.ceil(strip && frame.strip ? Math.max(frame.width, frame.strip.x + strip.offsetWidth + PAD) : frame.width)
    const height = Math.ceil(strip && frame.strip ? Math.max(frame.height, frame.strip.y + strip.offsetHeight + PAD) : frame.height)
    root.style.width = `${width}px`
    root.style.height = `${height}px`
    reported.current = true
    onReady(root, { width, height })
  }, [frame, onReady])

  return (
    <div ref={rootRef} className={styles.stage} data-theme="light" data-map-export="">
      <CanvasContext.Provider value={state}>
        {/* Before the map's layer, so it is in place when the lines are drawn to it. */}
        {frame?.strip && (
          <div
            ref={stripRef}
            className={`${canvasStyles.unsorted} ${styles.strip}`}
            style={{ left: frame.strip.x, top: frame.strip.y }}
            {...{ [UNSORTED_ATTR]: '' }}
          >
            <header className={canvasStyles.head}>
              <span>Unsorted</span>
              <span className={canvasStyles.count}>{top.unsorted.length}</span>
            </header>
            {top.unsorted.map((n) => <UnsortedLine key={n.id} node={n} />)}
          </div>
        )}
        <div
          ref={worldRef}
          className={styles.world}
          style={frame ? { transform: `translate(${frame.ox}px, ${frame.oy}px)` } : undefined}
          data-map-export-world=""
        >
          {tops.map((n) => <CanvasTop key={n.id} node={n} lifted={false} />)}
          {/* Drawn anew at each step (its first drawing runs before this layer's ref is set):
              along the settled parts, then to the strip where it now is. */}
          <CanvasLinks key={`${places ? 'settled' : 'stored'}-${frame ? 'framed' : 'loose'}`} map={linksDoc} worldRef={worldRef} stripRef={stripRef} viewportRef={rootRef} zoom={1} picking={null} />
        </div>
      </CanvasContext.Provider>
    </div>
  )
}
