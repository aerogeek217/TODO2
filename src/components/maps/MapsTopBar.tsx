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
 * The Maps space's top row (desktop): the Tasks top bar's glass, hairline and
 * sky, and what belongs to Maps alone: the map tabs (and their dialogs) and
 * the drawing switch (Canvas · Outline) and Collapse all. The
 * app's shortcuts stop at its edge as at the page's; Undo / Redo and a key
 * that starts an Unsorted item work from its tabs as from the page. No
 * screen filter, no History, no New task (a task is made with the Quick Add
 * shortcut).
 */
export function MapsTopBar() {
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
      <MapTabs />
      <MapDrawingSwitch />
      <MapReviewTools />
      <MapFoldAll />
      <MapDialogs />
    </header>
  )
}
