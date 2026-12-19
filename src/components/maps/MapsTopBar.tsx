import type { MouseEvent, ReactNode } from 'react'
import { AmbienceSky } from '../ambience/AmbienceSky'
import { shortcutScope } from '../../utils/dom-contract'
import { MAPS_TOP_ROW_ATTR, keepsBrowserMenu } from '../../hooks/maps/map-key-target'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import { MapDialogs } from './MapDialogs'
import { MapTabs } from './MapTabs'
import { MapDrawingSwitch } from './MapDrawingSwitch'
import { MapReviewTools } from './MapReview'
import { MapFoldAll } from './MapFoldAll'
import styles from './MapsTopBar.module.css'

/**
 * The shell's controls are not Maps': a right-click on them opens nothing (no
 * tab menu, no browser menu). Not one in a popover they portaled out, which
 * reaches here through React alone.
 */
function shellMenu(e: MouseEvent<HTMLElement>) {
  if (e.target instanceof Node && e.currentTarget.contains(e.target)) e.preventDefault()
}

/**
 * The Maps space's top row (desktop): the Tasks top bar's glass, hairline and
 * sky, the shell's group at its start (`start`: the spaces) and its gear at
 * the end (`end`: Settings), both handed in by the top bar, and between them
 * what belongs to Maps alone: the map
 * tabs (and their dialogs), the drawing switch (Canvas · Outline) and
 * Collapse all. The
 * app's shortcuts stop at its edge as at the page's; Undo / Redo and a key
 * that starts an Unsorted item work from its tabs as from the page. No
 * screen filter, no History, no New task (a task is made with the Quick Add
 * shortcut).
 */
export function MapsTopBar({ start, end }: { start?: ReactNode; end?: ReactNode } = {}) {
  return (
    // Outside the Maps page's own element, so it holds the app's shortcuts back
    // itself, as the page does, and takes Maps' own keys (`isMapsKeyTarget`).
    <header
      className={styles.topBar}
      aria-label="Maps"
      {...shortcutScope('none')}
      {...{ [MAPS_TOP_ROW_ATTR]: '' }}
      onContextMenu={(e) => {
        // Past the tabs (which open their own), a right-click opens the open map's tab menu, never the browser's.
        const target = e.target
        if (e.defaultPrevented || !(target instanceof Node) || !e.currentTarget.contains(target) || keepsBrowserMenu(target)) return
        e.preventDefault()
        useMapDialogsStore.getState().askTabMenu(e.clientX, e.clientY)
      }}
    >
      {/* Ambience: the sky over the glass, under the controls. */}
      <AmbienceSky />
      {start !== undefined && (
        <div className={styles.start} onContextMenu={shellMenu}>
          {start}
        </div>
      )}
      <MapTabs />
      <MapDrawingSwitch />
      <MapReviewTools />
      <MapFoldAll />
      {end !== undefined && (
        <div className={styles.end} onContextMenu={shellMenu}>
          {end}
        </div>
      )}
      <MapDialogs />
    </header>
  )
}
