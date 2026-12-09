import type { GapMark, SnapGuide } from '../../utils/maps/canvas-snap'
import styles from './MapCanvas.module.css'

/**
 * The alignment guides and spacing marks over the canvas while a box, note
 * or timeline (or a width grip) is dragged: thin lines in the accent, in
 * canvas units on the canvas's scaled layer, a screen pixel thick at any
 * zoom. Drawn only while the drag lasts; they take no pointer events and
 * are not part of the map (nor of Save picture or Print, which draw their
 * own stage).
 */
export function CanvasGuides({ guides, gaps }: { guides: readonly SnapGuide[]; gaps: readonly GapMark[] }) {
  if (guides.length === 0 && gaps.length === 0) return null
  return (
    <>
      {guides.map((g) => (
        <span
          key={`g-${g.axis}-${g.at}`}
          className={`${styles.guide} ${g.axis === 'x' ? styles.upright : ''}`}
          style={g.axis === 'x' ? { left: g.at, top: g.from, height: g.to - g.from } : { top: g.at, left: g.from, width: g.to - g.from }}
          data-canvas-guide={g.axis}
          data-at={g.at}
        />
      ))}
      {gaps.map((m) => (
        <span
          key={`m-${m.axis}-${m.from}-${m.at}`}
          className={`${styles.gapMark} ${m.axis === 'y' ? styles.upright : ''}`}
          style={m.axis === 'x' ? { left: m.from, top: m.at, width: m.to - m.from } : { top: m.from, left: m.at, height: m.to - m.from }}
          data-canvas-gap={m.axis}
        />
      ))}
    </>
  )
}
