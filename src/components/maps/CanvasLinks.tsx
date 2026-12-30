import { memo, useCallback, useEffect, useLayoutEffect, useRef, type CSSProperties, type RefObject } from 'react'
import { isMapObjectRole, type MapDoc, type MapLinkSide, type MapPoint } from '../../models/maps/map-doc'
import { linkShape, type LinkEnds } from '../../utils/maps/link-path'
import { linkLook } from '../../utils/maps/link-look'
import { checkLink, shownEnd } from '../../utils/maps/map-links'
import { HANDLE_ATTR, anchorsOf, dropTargetAt, handleSpots, nodeElement, yieldsTo } from './link-anchors'
import { CANVAS_FRAME_EVENT, NODE_ATTR, TOP_ATTR, UNSORTED_ATTR, nodeIdOf, mainPress } from './canvas-context'
import styles from './MapCanvas.module.css'

/** Marks a line's group in the layer, its label, and the item a pointing pick would take. */
export const LINK_ATTR = 'data-map-link'
export const LINK_LABEL_ATTR = 'data-map-link-label'
const LINK_MID_ATTR = 'data-map-link-mid'
const END_ATTR = 'data-link-end'
const CANDIDATE_ATTR = 'data-link-candidate'
/** On a top-level thing while the pointer is on one of its handles (or its items'): it stays pointed at, its + line shown. */
const HANDLE_POINTED_ATTR = 'data-handle-pointed'
/** Marks the selected line's two end grips (`from`, `to`): dragged onto a node or its handle, the end moves there. */
const GRIP_ATTR = 'data-map-link-grip'
export { HANDLE_ATTR }

/** Where along its line a label may sit, in the order tried: the middle, then off it either way. */
const LABEL_SPOTS = [0.5, 0.38, 0.62, 0.28, 0.72]
const LABEL_HEIGHT = 18

/** How long a run of redraws follows a push's glide at most (ms). */
const GLIDE_LIMIT = 600

/** How many nodes show their handles at once (the one pointed at and the one selected), four handles each at most. */
const HANDLE_POOL = 8

const quote = (id: string) => id.replace(/["\\]/g, '\\$&')

/** What lights lines: the item, note or box pointed at or focused (its drawn id), or one line. */
type Hot = { node: string } | { link: string } | null

/** A line being made: from node `from` (keeping to `fromSide`), or a selected line's end being moved (`reattach`). */
export interface CanvasPicking {
  from: string
  fromSide?: MapLinkSide
  reattach?: { id: string; end: 'from' | 'to' }
}

/**
 * The lines of a map on the canvas (board 2), in the canvas's scaled layer,
 * over its boxes and notes and under the Unsorted strip. React draws which
 * lines there are and their labels; where they run is set straight on the
 * page (`redraw`) on each canvas frame (`CANVAS_FRAME_EVENT`: a drag frame,
 * a push, an edit, a pan or zoom), through a push's glide and as the strip
 * scrolls — never a render of the canvas per pointer move.
 *
 * Pointing at an item, a note or a line lights its lines and their two ends
 * and quiets the others; the selected line is lit too, with its end grips.
 * The node pointed at, and the one selected, show their handles
 * (`onStartLine`: a press on one starts a line from that side; it is made
 * only once dragged). A handle over another thing's content yields to it
 * (`data-yield`): a press there is that thing's. While a line is being made (`picking`), a rubber
 * line runs from its node to the pointer, and the node it would go to is
 * lit with its handles shown, the one pointed at lit.
 */
export const CanvasLinks = memo(function CanvasLinks({
  map, worldRef, stripRef, viewportRef, zoom, picking, onStartLine, selectedLine = null, selectedNode = null, onStartReattach, focusLines,
}: {
  focusLines?: ReadonlySet<string>
  map: Pick<MapDoc, 'nodes' | 'links'>
  worldRef: RefObject<HTMLElement | null>
  stripRef: RefObject<HTMLElement | null>
  viewportRef: RefObject<HTMLElement | null>
  zoom: number
  picking: CanvasPicking | null
  /** A press on node `from`'s handle on `side` at client point `at`: a line is drawn from it by dragging (absent: no handles, as in a picture). */
  onStartLine?: (from: string, side: MapLinkSide, at: MapPoint) => void
  /** The line selected: lit, its grips and its bar shown. */
  selectedLine?: string | null
  /** The one part or note selected: its handles shown. */
  selectedNode?: string | null
  /** A press on the selected line's grip at end `end`, at client point `at`. */
  onStartReattach?: (linkId: string, end: 'from' | 'to', at: MapPoint) => void
}) {
  const layerRef = useRef<HTMLDivElement>(null)
  const rubberRef = useRef<SVGPathElement>(null)
  const handlesRef = useRef<(HTMLSpanElement | null)[]>([])
  const gripsRef = useRef<{ from: HTMLSpanElement | null; to: HTMLSpanElement | null }>({ from: null, to: null })
  const latest = useRef({ map, zoom, picking, selectedLine, selectedNode })
  useLayoutEffect(() => { latest.current = { map, zoom, picking, selectedLine, selectedNode } })
  const pointed = useRef<Hot>(null)
  const focused = useRef<Hot>(null)
  /** The handle the pointer is on. */
  const onHandle = useRef<{ node: string; side: MapLinkSide } | null>(null)
  /** Where a line being made would go now: a node, kept to a side when it is on that side's handle. */
  const candidate = useRef<{ node: string; side: MapLinkSide | null } | null>(null)
  const pointer = useRef<MapPoint | null>(null)

  /** Whether node `id` may show handles: a node drawn here that can be a line's end (never an object). */
  const canEnd = useCallback((id: string | null): id is string => {
    if (id === null) return false
    const n = latest.current.map.nodes.find((x) => x.id === id)
    return n !== undefined && !isMapObjectRole(n.role)
  }, [])

  /**
   * The handles of the node pointed at and of the one selected (while a line
   * is being made: the side it leaves from, and the node it would go to), each
   * just outside a side the node meets lines on, over the canvas, so nothing
   * they show moves or resizes anything.
   */
  const placeHandles = useCallback(() => {
    const world = worldRef.current
    const pool = handlesRef.current
    if (!world || pool.length === 0) return
    const { zoom: z, picking: pick, selectedNode: sel } = latest.current
    // The thing whose handle the pointer is on keeps its pointed look (its + line, so its frame keeps its size)
    // though the pointer has left it for the handle: set before the handles are placed against its frame.
    // Only a top-level box's or note's own handle: an item's handle leaves its box as the pointer leaves it.
    const handleEl = onHandle.current && !pick ? nodeElement(world, stripRef.current, onHandle.current.node) : null
    const handleTop = handleEl?.parentElement?.hasAttribute(TOP_ATTR) ? handleEl.parentElement : null
    for (const el of world.querySelectorAll(`[${HANDLE_POINTED_ATTR}]`)) if (el !== handleTop) el.removeAttribute(HANDLE_POINTED_ATTR)
    handleTop?.setAttribute(HANDLE_POINTED_ATTR, '')
    /** Each node to show, with the side lit and (while a line is made from it) the one side shown. */
    const shown: { id: string; lit: MapLinkSide | null; only?: MapLinkSide }[] = []
    if (pick) {
      if (pick.fromSide) shown.push({ id: pick.from, lit: pick.fromSide, only: pick.fromSide })
      const c = candidate.current
      if (c && c.node !== pick.from) shown.push({ id: c.node, lit: c.side })
    } else {
      const hot = pointed.current
      const hovered = onHandle.current?.node ?? (hot && 'node' in hot ? hot.node : null)
      if (canEnd(hovered)) shown.push({ id: hovered, lit: onHandle.current?.node === hovered ? onHandle.current.side : null })
      if (canEnd(sel) && sel !== hovered) shown.push({ id: sel, lit: null })
    }
    let i = 0
    const vp = viewportRef.current
    const o = world.getBoundingClientRect()
    for (const { id, lit, only } of shown) {
      const el = nodeElement(world, stripRef.current, id)
      if (!el) continue
      for (const spot of handleSpots(el, world, z)) {
        if (only && spot.side !== only) continue
        const h = pool[i++]
        if (!h) break
        h.hidden = false
        h.dataset.node = id
        h.dataset.side = spot.side
        h.style.left = `${spot.x}px`
        h.style.top = `${spot.y}px`
        h.toggleAttribute('data-active', spot.side === lit)
        // Over another thing's content (a neighbor close under a box): it yields, so a press there is the neighbor's.
        h.toggleAttribute('data-yield', !pick && vp !== null && yieldsTo(vp, o.left + spot.x * z, o.top + spot.y * z, id) !== null)
      }
    }
    for (; i < pool.length; i++) {
      const h = pool[i]
      if (h && !h.hidden) h.hidden = true
    }
  }, [canEnd, stripRef, viewportRef, worldRef])

  /** Lights the lines of whatever is pointed at (else focused) and the selected line, quieting the rest; marks their ends. */
  const light = useCallback(() => {
    const layer = layerRef.current
    const world = worldRef.current
    if (!layer || !world) return
    const { map: doc, selectedLine: sel } = latest.current
    const hot = pointed.current ?? focused.current
    const lit = new Set<string>()
    const ends = new Set<string>()
    let hotLit = false
    for (const l of doc.links) {
      const a = shownEnd(doc, l.from)
      const b = shownEnd(doc, l.to)
      if (a === b) continue
      const on = hot !== null && ('link' in hot ? hot.link === l.id : hot.node === a || hot.node === b)
      if (!on && l.id !== sel) continue
      if (on) hotLit = true
      lit.add(l.id)
      ends.add(a)
      ends.add(b)
    }
    layer.toggleAttribute('data-hot', hotLit)
    for (const el of layer.querySelectorAll(`[${LINK_ATTR}], [${LINK_LABEL_ATTR}]`)) {
      const id = el.getAttribute(LINK_ATTR) ?? el.getAttribute(LINK_LABEL_ATTR) ?? ''
      el.toggleAttribute('data-lit', lit.has(id))
      el.toggleAttribute('data-selected', id === sel)
    }
    const strip = stripRef.current
    for (const el of [...world.querySelectorAll(`[${END_ATTR}]`), ...(strip?.querySelectorAll(`[${END_ATTR}]`) ?? [])]) {
      if (!ends.has(el.getAttribute(NODE_ATTR) ?? '')) el.removeAttribute(END_ATTR)
    }
    for (const id of ends) nodeElement(world, strip, id)?.setAttribute(END_ATTR, '')
    placeHandles()
  }, [placeHandles, stripRef, worldRef])

  /** The rubber line of a line being made: from its node to the node it would take (on the handle pointed at), else to the pointer. */
  const drawRubber = useCallback(() => {
    const world = worldRef.current
    const rubber = rubberRef.current
    const { map: doc, zoom: z, picking: pick } = latest.current
    if (!world || !rubber) return
    const strip = stripRef.current
    for (const el of world.parentElement?.querySelectorAll(`[${CANDIDATE_ATTR}]`) ?? []) el.removeAttribute(CANDIDATE_ATTR)
    const fromEl = pick ? nodeElement(world, strip, pick.from) : null
    if (!pick || !fromEl || !pointer.current) {
      candidate.current = null
      rubber.setAttribute('d', '')
      placeHandles()
      return
    }
    const vp = viewportRef.current
    const o = world.getBoundingClientRect()
    const client = { x: pointer.current.x * z + o.left, y: pointer.current.y * z + o.top }
    const over = vp ? dropTargetAt(vp, client.x, client.y) : null
    const ok = over !== null && checkLink(doc, pick.from, over.node, pick.reattach?.id) === 'ok'
    const el = ok ? nodeElement(world, strip, over.node) : null
    candidate.current = ok && el ? over : null
    el?.setAttribute(CANDIDATE_ATTR, '')
    const to: LinkEnds = el ? anchorsOf(el, world, z) : { left: pointer.current, right: pointer.current }
    rubber.setAttribute('d', linkShape(anchorsOf(fromEl, world, z), to, { from: pick.fromSide, to: candidate.current?.side ?? undefined }).d)
    placeHandles()
  }, [placeHandles, stripRef, viewportRef, worldRef])

  /** Runs every line along its two nodes as they are drawn now. */
  const redraw = useCallback(() => {
    const layer = layerRef.current
    const world = worldRef.current
    if (!layer || !world) return
    const { map: doc, zoom: z, selectedLine: sel, picking: pick } = latest.current
    const strip = stripRef.current
    /** The labels placed so far (canvas units): a label that would sit on one slides along its own line. */
    const placed: { x: number; y: number; w: number }[] = []
    let selectedAt: { at: MapPoint; start: MapPoint; end: MapPoint } | null = null
    for (const l of doc.links) {
      const g = layer.querySelector<SVGGElement>(`[${LINK_ATTR}="${quote(l.id)}"]`)
      const label = layer.querySelector<HTMLElement>(`[${LINK_LABEL_ATTR}="${quote(l.id)}"]`)
      const mid = layer.querySelector<HTMLElement>(`[${LINK_MID_ATTR}="${quote(l.id)}"]`)
      if (!g) continue
      const a = shownEnd(doc, l.from)
      const b = shownEnd(doc, l.to)
      const elA = a === b ? null : nodeElement(world, strip, a)
      const elB = a === b ? null : nodeElement(world, strip, b)
      // Both ends folded into one box, or both in the Unsorted strip: nothing to draw.
      const hidden = !elA || !elB || (strip !== null && strip.contains(elA) && strip.contains(elB))
      g.toggleAttribute('hidden', hidden)
      label?.toggleAttribute('hidden', hidden)
      if (!elA || !elB || hidden) continue
      // A folded end is drawn at the box it is folded into: its own side is that node's, not the box's.
      const shape = linkShape(anchorsOf(elA, world, z), anchorsOf(elB, world, z), {
        from: a === l.from ? l.fromSide : undefined,
        to: b === l.to ? l.toSide : undefined,
      })
      for (const path of g.querySelectorAll('path[data-line]')) path.setAttribute('d', shape.d)
      g.querySelector('[data-head]')?.setAttribute('d', shape.head)
      g.querySelector('[data-start-head]')?.setAttribute('d', shape.startHead)
      const start = g.querySelector('[data-start]')
      start?.setAttribute('cx', String(shape.start.x))
      start?.setAttribute('cy', String(shape.start.y))
      const end = g.querySelector('[data-end]')
      end?.setAttribute('cx', String(shape.end.x))
      end?.setAttribute('cy', String(shape.end.y))
      let at = shape.middle
      if (label) {
        const w = label.offsetWidth
        const clear = (p: MapPoint) => placed.every((q) => Math.abs(q.x - p.x) * 2 >= q.w + w + 4 || Math.abs(q.y - p.y) >= LABEL_HEIGHT + 2)
        at = LABEL_SPOTS.map((t) => shape.pointAt(t)).find(clear) ?? shape.middle
        placed.push({ ...at, w })
        label.style.left = `${at.x}px`
        label.style.top = `${at.y}px`
      }
      if (mid) {
        mid.style.left = `${at.x}px`
        mid.style.top = `${at.y}px`
      }
      if (l.id === sel) selectedAt = { at, start: shape.start, end: shape.end }
    }
    // The selected line's grips at its ends and its bar over its label's place (none while a line is being made).
    const show = selectedAt !== null && !pick
    for (const end of ['from', 'to'] as const) {
      const grip = gripsRef.current[end]
      if (!grip) continue
      grip.hidden = !show
      const p = selectedAt ? (end === 'from' ? selectedAt.start : selectedAt.end) : null
      if (show && p) {
        grip.style.left = `${p.x}px`
        grip.style.top = `${p.y}px`
      }
    }
    light()
    drawRubber()
  }, [drawRubber, light, stripRef, worldRef])

  // After each render (the lines, the map or the selection changed); the canvas's own frame follows.
  useLayoutEffect(() => { redraw() })

  // Each canvas frame, once more on the next (a drop's transform lets go a frame later), and through a push's glide.
  useEffect(() => {
    const world = worldRef.current
    const strip = stripRef.current
    if (!world) return
    let frame = 0
    let gliding = 0
    let until = 0
    const tick = () => {
      redraw()
      frame = gliding > 0 && performance.now() < until ? requestAnimationFrame(tick) : 0
    }
    const onFrame = () => {
      redraw()
      if (frame === 0) frame = requestAnimationFrame(tick)
    }
    const isGlide = (e: TransitionEvent) => e.target instanceof HTMLElement && e.target.hasAttribute(TOP_ATTR)
    const onRun = (e: TransitionEvent) => {
      if (!isGlide(e)) return
      gliding++
      until = performance.now() + GLIDE_LIMIT
      if (frame === 0) frame = requestAnimationFrame(tick)
    }
    const onDone = (e: TransitionEvent) => {
      if (!isGlide(e)) return
      gliding = Math.max(0, gliding - 1)
      if (gliding === 0) onFrame()
    }
    world.addEventListener(CANVAS_FRAME_EVENT, onFrame)
    world.addEventListener('transitionrun', onRun)
    world.addEventListener('transitionend', onDone)
    world.addEventListener('transitioncancel', onDone)
    strip?.addEventListener('scroll', onFrame)
    window.addEventListener('resize', onFrame)
    return () => {
      cancelAnimationFrame(frame)
      world.removeEventListener(CANVAS_FRAME_EVENT, onFrame)
      world.removeEventListener('transitionrun', onRun)
      world.removeEventListener('transitionend', onDone)
      world.removeEventListener('transitioncancel', onDone)
      strip?.removeEventListener('scroll', onFrame)
      window.removeEventListener('resize', onFrame)
    }
  }, [redraw, stripRef, worldRef])

  // Pointing and focus light lines; while a line is being made, the pointer drags the rubber line.
  useEffect(() => {
    const vp = viewportRef.current
    if (!vp) return
    const hotAt = (target: EventTarget | null): Hot => {
      if (!(target instanceof Element)) return null
      const line = target.closest(`[${LINK_ATTR}], [${LINK_LABEL_ATTR}]`)
      if (line) return { link: line.getAttribute(LINK_ATTR) ?? line.getAttribute(LINK_LABEL_ATTR) ?? '' }
      // A grid's row lights its item, any cell of it.
      const node = nodeIdOf(target)
      return node !== null ? { node } : null
    }
    const same = (a: Hot, b: Hot) => JSON.stringify(a) === JSON.stringify(b)
    const onOver = (e: PointerEvent) => {
      // On a node's handle: that node stays pointed at (its handles shown, its lines lit), that side lit.
      const handle = e.target instanceof Element ? e.target.closest<HTMLElement>(`[${HANDLE_ATTR}]`) : null
      const handleNode = handle?.dataset.node ?? null
      const handleSide = (handle?.dataset.side ?? null) as MapLinkSide | null
      const at = handleNode !== null && handleSide !== null ? { node: handleNode, side: handleSide } : null
      const hot = at ? { node: at.node } : hotAt(e.target)
      if (same(hot, pointed.current) && same(at as Hot, onHandle.current as Hot)) return
      onHandle.current = at
      pointed.current = hot
      light()
    }
    const onLeave = () => {
      pointed.current = null
      onHandle.current = null
      light()
    }
    const onFocus = () => {
      const active = document.activeElement
      focused.current = active && vp.contains(active) && !active.closest(`[${UNSORTED_ATTR}] header`) ? hotAt(active) : null
      light()
    }
    const onMove = (e: PointerEvent) => {
      const world = worldRef.current
      if (!latest.current.picking || !world) return
      const o = world.getBoundingClientRect()
      const z = latest.current.zoom
      pointer.current = { x: (e.clientX - o.left) / z, y: (e.clientY - o.top) / z }
      drawRubber()
    }
    vp.addEventListener('pointerover', onOver)
    vp.addEventListener('pointerleave', onLeave)
    vp.addEventListener('focusin', onFocus)
    vp.addEventListener('focusout', onFocus)
    window.addEventListener('pointermove', onMove)
    return () => {
      vp.removeEventListener('pointerover', onOver)
      vp.removeEventListener('pointerleave', onLeave)
      vp.removeEventListener('focusin', onFocus)
      vp.removeEventListener('focusout', onFocus)
      window.removeEventListener('pointermove', onMove)
    }
  }, [drawRubber, light, viewportRef, worldRef])

  // A line being made starts at its node; done, the rubber line goes.
  useLayoutEffect(() => {
    if (!picking) pointer.current = null
    drawRubber()
  }, [picking, drawRubber])

  const scale = { '--map-zoom': zoom, '--map-inv-zoom': 1 / zoom } as CSSProperties
  return (
    <div ref={layerRef} className={styles.linkLayer} style={scale} data-map-links="">
      <svg className={styles.links} aria-hidden="true" focusable="false">
        {map.links.map((l) => {
          const look = linkLook(l)
          return (
            <g
              key={l.id}
              className={`${styles.link} ${look.ends !== 'none' ? styles.arrow : ''}`}
              style={look.color ? { color: look.color } : undefined}
              data-style={look.style}
              data-ends={look.ends}
              data-colored={look.color ? '' : undefined}
              {...{ [LINK_ATTR]: l.id }}
              data-outside-focus={focusLines && !focusLines.has(l.id) ? '' : undefined}
            >
              <path className={styles.linkHalo} data-line="" />
              <path className={styles.linkHit} data-line="" />
              <path className={styles.linkLine} data-line="" />
              {look.ends === 'both' ? <path className={styles.linkHead} data-start-head="" /> : <circle className={styles.linkDot} r={3.2} data-start="" />}
              {look.ends !== 'none' ? <path className={styles.linkHead} data-head="" /> : <circle className={styles.linkDot} r={3.2} data-end="" />}
            </g>
          )
        })}
        <path ref={rubberRef} className={styles.rubber} data-map-link-rubber="" />
      </svg>
      {/* The handles of the node pointed at and the one selected (`placeHandles` places them): a press and drag draws a line from that side. */}
      {onStartLine && Array.from({ length: HANDLE_POOL }, (_, i) => (
        <span
          key={i}
          ref={(el) => { handlesRef.current[i] = el }}
          className={styles.linkHandle}
          hidden
          data-tooltip="Drag to connect · Shift for an arrow"
          {...{ [HANDLE_ATTR]: '' }}
          onPointerDown={(e) => {
            const { node: from, side } = e.currentTarget.dataset
            // While a line is being made by pointing, a press on a handle picks it (the canvas's own press).
            if (!mainPress(e) || !from || !side || latest.current.picking) return
            // Over another thing's content, the press is that thing's (the canvas reads what is under the handle).
            const vp = viewportRef.current
            if (vp && yieldsTo(vp, e.clientX, e.clientY, from)) return
            // Never the node's own drag, a pan, a selection or the caret: only the line.
            e.preventDefault()
            e.stopPropagation()
            onStartLine(from, side as MapLinkSide, { x: e.clientX, y: e.clientY })
          }}
        >
          <span className={styles.linkHandleDot} />
        </span>
      ))}
      {onStartReattach && (['from', 'to'] as const).map((end) => (
        <span
          key={end}
          ref={(el) => { gripsRef.current[end] = el }}
          className={styles.linkGrip}
          hidden
          data-tooltip="Drag to move this end"
          {...{ [GRIP_ATTR]: end }}
          onPointerDown={(e) => {
            const id = latest.current.selectedLine
            if (!mainPress(e) || !id) return
            e.preventDefault()
            e.stopPropagation()
            onStartReattach(id, end, { x: e.clientX, y: e.clientY })
          }}
        />
      ))}
      {map.links.map((l) => (
        <span key={l.id} className={styles.linkMid} {...{ [LINK_MID_ATTR]: l.id }} />
      ))}
      {map.links.filter((l) => l.label).map((l) => (
        <button key={l.id} type="button" tabIndex={-1} className={styles.linkLabel} {...{ [LINK_LABEL_ATTR]: l.id }}
          data-outside-focus={focusLines && !focusLines.has(l.id) ? '' : undefined}>
          {l.label}
        </button>
      ))}
    </div>
  )
})
