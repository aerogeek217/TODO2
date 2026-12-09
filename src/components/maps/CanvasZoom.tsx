import { MinusIcon, PlusIcon } from '../shared/icons'
import styles from './MapCanvas.module.css'

/**
 * The zoom readout at a panned drawing's bottom right: − and + step the
 * zoom, the percentage opens the drawing's Zoom menu (`onMenu`, at the
 * readout's box).
 */
export function CanvasZoom({ zoom, onStep, onMenu }: { zoom: number; onStep: (dir: 1 | -1) => void; onMenu: (at: DOMRect) => void }) {
  return (
    // A press leaves the focus on the page, so the canvas's keys answer at once.
    <div className={styles.zoom} data-canvas-zoom="" onMouseDown={(e) => e.preventDefault()}>
      <button type="button" className={styles.zoomButton} aria-label="Zoom out" data-tooltip="Zoom out" onClick={() => onStep(-1)}><MinusIcon size={12} /></button>
      <button
        type="button"
        className={`${styles.zoomButton} ${styles.zoomValue}`}
        aria-label={`Zoom ${Math.round(zoom * 100)}%`}
        aria-haspopup="menu"
        data-tooltip="Zoom"
        data-canvas-zoom-value=""
        onClick={(e) => onMenu(e.currentTarget.getBoundingClientRect())}
      >
        {Math.round(zoom * 100)}%
      </button>
      <button type="button" className={styles.zoomButton} aria-label="Zoom in" data-tooltip="Zoom in" onClick={() => onStep(1)}><PlusIcon size={12} /></button>
    </div>
  )
}
