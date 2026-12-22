import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { REVIEW_POPUP_TAB_ID } from '../../models/review'
import { kindIcon, numberTitle, shortcutListTabId, type LayoutTab, type ListTab, type ListTabViewState, type ReviewTab } from '../../models/workspace-layout'
import { numberEntryOf, type NumberItem } from '../../models/glance-widgets'
import { useIsMobile } from '../../hooks/use-is-mobile'
import { WidgetFaceContext, type WidgetFaceHost } from '../../hooks/use-widget-face'
import { onDataReplaced } from '../../services/replace-data'
import { closeWidgetPopup } from '../../services/widget-popup'
import { afterLeavingEditors } from '../../stores/editor-leave'
import { useListDefinitionStore } from '../../stores/list-definition-store'
import { useUIStore } from '../../stores/ui-store'
import { useWorkspaceStore } from '../../stores/workspace-store'
import { attrSelector, CELL_OPTIONS_ATTR } from '../../utils/dom-contract'
import { registerModuleReset } from '../../utils/module-reset'
import { shortcutListIcon } from '../../utils/shortcuts'
import { findNumberItem, layoutTabs } from '../../utils/workspace-layout-queries'
import { DialogFrame } from '../shared/Dialog'
import { DialogCloseButton } from '../shared/DialogCloseButton'
import { MoreIcon } from '../shared/icons'
import { MenuPopover, type MenuEntry } from '../shared/MenuPopover'
import { widgetKindMenuEntries } from '../shared/widget-kind-menu-entries'
import { mergedCellMenu, useWidgetMenuContent } from './cell-menu'
import { glanceCopyActions, numberSettingEntries } from './glance/glance-menu'
import type { GlanceSummary } from './glance/glance-summary'
import { NumberBody } from './numbers/NumberBody'
import { showNumberDrill } from './numbers/number-drill'
import { ListTabViewContext, type ListTabViewHost } from './list/list-tab-view'
import { TabIcon } from './TabIcon'
import { WidgetBody, type WidgetResult } from './WidgetBody'
import { useTabTitle } from './widget-hooks'
import styles from './WidgetPopup.module.css'

/** The popup's ⋯ menu's name (and its button's). */
const WIDGET_POPUP_MENU_LABEL = 'Widget options'

/** The task editor on top owns Esc while it's open. */
const editorIsOpen = () => useUIStore.getState().editPopupMode != null

/**
 * The user's close — Esc, ×, a press on the scrim: an editor opened from
 * inside the popup that holds changes (Edit list, a widget editor) is asked
 * first, Save / Discard / Keep editing (`editor-leave`): closing the popup
 * takes its widget off the screen. With none it closes at once.
 */
const leavePopup = () => afterLeavingEditors(closeWidgetPopup)

/**
 * Where the focus goes back in a cell when what opened the popup is gone (a
 * menu item): its active tab, else (alone in its cell) its widget's top line
 * when that takes focus, else the cell's ⋯.
 */
const CELL_FOCUS_TARGETS = [
  '[role="tab"][aria-selected="true"]:not([aria-hidden="true"])',
  '[data-widget-top-line][data-ws-tab][tabindex]',
  `[data-cell-controls] button${attrSelector(CELL_OPTIONS_ATTR)}`,
]

/** The cell showing tab `tabId` as its active widget (its top line or its tab stands for it) — or the Number `tabId`. */
function tabCell(tabId: string): Element | null {
  const id = CSS.escape(tabId)
  return document.querySelector(`[data-ws-cell] [data-ws-tab="${id}"], [data-ws-cell] [data-number-item="${id}"]`)?.closest('[data-ws-cell]') ?? null
}

/**
 * The button of the tab's cell that had the focus when the popup opened, by
 * its name (`Open larger`, `Cell options`): the cell's widget is away while
 * the popup shows its tab (`OpenLargerPlaceholder`), so a button in the
 * widget's top line is another element once it is back.
 */
function cellOpenerName(tabId: string): string | null {
  const el = document.activeElement
  if (!(el instanceof HTMLButtonElement)) return null
  const cell = el.closest('[data-ws-cell]')
  return cell != null && cell === tabCell(tabId) ? el.getAttribute('aria-label') : null
}

/** The last closed popup's focus return, still to run. */
let focusReturn: number | undefined
function cancelFocusReturn(): void {
  window.clearTimeout(focusReturn)
  focusReturn = undefined
}
registerModuleReset(cancelFocusReturn)

function focusTabCell(tabId: string, openerName: string | null): void {
  const cell = tabCell(tabId)
  if (!cell) return
  const targets = openerName != null ? [`button[aria-label="${CSS.escape(openerName)}"]`, ...CELL_FOCUS_TARGETS] : CELL_FOCUS_TARGETS
  for (const selector of targets) {
    const el = cell.querySelector<HTMLElement>(selector)
    if (el) {
      el.focus({ preventScroll: true })
      return
    }
  }
}

/**
 * The widget popup's host (on the workspace page; `ui-store.widgetPopup`,
 * opened through `services/widget-popup`): one widget at a time, the tab of
 * the open layout it names — closed when that tab goes (a layout switch, the
 * tab closed) —, the list a Number that follows a list shows, a Shortcuts
 * tile's list of any layout (under `shortcutListTabId`; closed when the list
 * goes), one Number of a Numbers widget (by its own id: a widget offers
 * Open larger on each Number), or the popup review (`REVIEW_POPUP_TAB_ID`, its view state
 * `ui-store.popupReviewView`). A data replace closes it, as does the
 * workspace leaving.
 *
 * A tab has one live widget at a time: while the popup shows a
 * layout tab, its cell draws `OpenLargerPlaceholder` (`cell-face.useCellFace`'s
 * `open`). The followed list is a second widget on the same list as that
 * list's own tab, if it has one — under the Number's tab id, so their drag
 * ids differ; its zoom and details width are held here (`ListTabViewContext`),
 * as a Shortcuts tile's list's are.
 */
export function WidgetPopupHost() {
  const target = useUIStore((s) => s.widgetPopup)
  const reviewView = useUIStore((s) => s.popupReviewView)
  const layoutTab = useWorkspaceStore((s) => (
    target?.kind === 'tab' && s.working ? layoutTabs(s.working).find((t) => t.id === target.tabId) : undefined
  ))
  // A Number (by its own id): one Number open larger, or the list one that follows a list shows.
  const number = useWorkspaceStore((s) => (
    target != null && (target.kind === 'tab' || target.kind === 'list') && s.working ? findNumberItem(s.working, target.tabId)?.item : undefined
  ))
  // A Number that follows a list: the list as a list tab of the Number's id (its prompt picks are the Number's).
  const followedListId = target?.kind === 'list' && number?.show === 'list' ? number.list?.listDefinitionId : undefined
  // A Shortcuts tile's list, of any layout: a list tab of its own id (`shortcutListTabId`), with its list tab's icon.
  const shortcutDef = useListDefinitionStore((s) => (
    target?.kind === 'shortcut' ? s.listDefinitions.find((d) => d.id === target.listDefinitionId) : undefined
  ))
  const layouts = useWorkspaceStore((s) => s.layouts)
  const working = useWorkspaceStore((s) => s.working)
  const shortcutIcon = useMemo(() => (shortcutDef ? shortcutListIcon(shortcutDef, layouts, working) : undefined), [shortcutDef, layouts, working])
  // That list's zoom and details width: no layout tab holds them (the tab of that id is a Number, or
  // none), so the host does — for the list last opened, while the workspace page is open; never saved.
  const [heldView, setHeldView] = useState<{ tabId: string; view: ListTabViewState } | null>(null)
  const listTabId = followedListId != null ? number?.id : shortcutDef ? shortcutListTabId(shortcutDef.id) : undefined
  const listId = followedListId ?? shortcutDef?.id
  const listView = listTabId != null && heldView?.tabId === listTabId ? heldView.view : undefined
  const listTab = useMemo<ListTab | undefined>(
    () => (listTabId != null && listId != null
      ? {
          id: listTabId,
          kind: 'lens',
          config: { listDefinitionId: listId },
          ...(listView ? { viewState: listView } : {}),
          ...(shortcutIcon ? { icon: shortcutIcon } : {}),
        }
      : undefined),
    [listTabId, listId, listView, shortcutIcon],
  )
  const holdsView = target?.kind === 'list' || target?.kind === 'shortcut'
  const listViewHost = useMemo<ListTabViewHost | null>(() => (holdsView && listTabId != null ? {
    patch: (patch) => setHeldView((held) => {
      const view = { ...(held?.tabId === listTabId ? held.view : {}), ...patch }
      // A key patched to `undefined` is back at its default.
      return { tabId: listTabId, view: Object.fromEntries(Object.entries(view).filter(([, v]) => v !== undefined)) as ListTabViewState }
    }),
  } : null), [holdsView, listTabId])
  const reviewTab = useMemo<ReviewTab>(
    () => ({ id: REVIEW_POPUP_TAB_ID, kind: 'review', config: {}, icon: kindIcon('review'), viewState: reviewView }),
    [reviewView],
  )
  const tab: LayoutTab | undefined = target?.kind === 'review' ? reviewTab : holdsView ? listTab : layoutTab
  const shownNumber = target?.kind === 'tab' && !tab ? number : undefined
  const gone = target != null && target.kind !== 'review' && tab == null && shownNumber == null
  useEffect(() => {
    if (gone) closeWidgetPopup()
  }, [gone])
  useEffect(() => onDataReplaced(() => {
    closeWidgetPopup()
    // The held view was another data set's tab's.
    setHeldView(null)
  }), [])
  useEffect(() => () => { closeWidgetPopup() }, [])
  if (shownNumber) return <NumberPopup item={shownNumber} />
  if (!tab) return null
  // The list's view state is held here: the widget and its menu (its Zoom stepper, `list/zoom-menu`) write it.
  return (
    <ListTabViewContext.Provider value={holdsView ? listViewHost : null}>
      <WidgetPopup key={tab.id} tab={tab} />
    </ListTabViewContext.Provider>
  )
}

/**
 * **Open larger**: a widget drawn at its large face (the popup review on a
 * phone at its medium face, as the phone's cells show it) in a popup over
 * the workspace — `min(1400px, 100vw − 48px)` × `100vh − 48px`, centered, on
 * the dialogs' overlay tier, the full screen on a phone. The same tab as the
 * cell's: what is edited here is the cell's. Its header: the tab's icon, its
 * title, the widget's own ⋯ entries (no cell layout entries, no Open larger,
 * no Change widget ›) and ×. What opens from inside (menus, editors, the task
 * editor, the task dialog) is a layer above it. Esc, × or a press on the
 * scrim close it (`leavePopup`: an editor with changes asks first); the
 * focus goes back to what opened it (to the tab's cell when that is gone).
 */
function WidgetPopup({ tab }: { tab: LayoutTab }) {
  const title = useTabTitle(tab)
  const isMobile = useIsMobile()
  const [result, setResult] = useState<WidgetResult | undefined>(undefined)
  const content = useWidgetMenuContent(tab, result)
  const entries = content ? widgetKindMenuEntries({ ...content, kindSwitch: false }) : []
  const face = useMemo<WidgetFaceHost>(
    () => ({ forced: isMobile && tab.kind === 'review' ? 'medium' : 'large' }),
    [isMobile, tab.kind],
  )
  return (
    <PopupFrame id={tab.id} title={title} icon={tab} entries={entries}>
      <WidgetFaceContext.Provider value={face}>
        <WidgetBody tab={tab} onResult={setResult} />
      </WidgetFaceContext.Provider>
    </PopupFrame>
  )
}

/** The popup's face for one Number: its large face. */
const LARGE_FACE: WidgetFaceHost = { forced: 'large' }

/**
 * One Number open larger: its large face; its menu its own entries (Edit
 * number…, Breakdown ›, Copy), under its name and icon.
 */
function NumberPopup({ item }: { item: NumberItem }) {
  const [summary, setSummary] = useState<GlanceSummary | undefined>(undefined)
  const number = numberEntryOf(item)
  const entries = mergedCellMenu(numberSettingEntries(number), glanceCopyActions(summary).map((a) => ({ kind: 'item' as const, label: a.label, icon: a.icon, onSelect: a.onSelect })))
  return (
    <PopupFrame id={item.id} title={numberTitle(item)} icon={{ icon: item.icon }} entries={entries}>
      <WidgetFaceContext.Provider value={LARGE_FACE}>
        <NumberBody item={item} onResult={(r) => setSummary(r.summary)} onDrill={showNumberDrill} />
      </WidgetFaceContext.Provider>
    </PopupFrame>
  )
}

/** The popup's frame (`WidgetPopup`'s): its header — icon, title, the ⋯ with `entries`, × — over `children`. */
function PopupFrame({ id: tabId, title, icon, entries, children }: {
  /** The tab (or Number) it shows. */
  id: string
  title: string
  icon: Pick<LayoutTab, 'icon'> | LayoutTab
  entries: readonly MenuEntry[]
  children: ReactNode
}) {
  const isMobile = useIsMobile()
  const [menuOpen, setMenuOpen] = useState(false)
  const moreRef = useRef<HTMLButtonElement | null>(null)
  const hasItems = entries.some((e) => e.kind === 'item')
  // What opened it, read before the cell swaps its widget for the placeholder.
  const [openerName] = useState(() => cellOpenerName(tabId))
  // The focus back to the tab's cell when what opened the popup is gone (a menu item, a button of the
  // cell's widget — mounted again by now): after the frame's own return. A popup opened before that has run
  // takes its place: run late, it would hand the focus to what opened the one before.
  useEffect(() => {
    cancelFocusReturn()
    return () => {
      cancelFocusReturn()
      focusReturn = window.setTimeout(() => {
        focusReturn = undefined
        // The page is gone by now (the popup closed with it): nothing to focus.
        if (typeof document === 'undefined') return
        const active = document.activeElement
        if (active == null || active === document.body || !active.isConnected) focusTabCell(tabId, openerName)
      }, 0)
    }
  }, [tabId, openerName])
  return (
    <DialogFrame
      onClose={leavePopup}
      layer="overlay"
      initialFocus="panel"
      escapeBelongsElsewhere={() => menuOpen || editorIsOpen()}
      aria-label={title}
      className={`${styles.popup} ${isMobile ? styles.sheet : ''}`}
      data={{ 'widget-popup': tabId, testid: 'widget-popup' }}
    >
      <div className={styles.header}>
        <TabIcon tab={icon} className={styles.kindIcon} />
        <span className={styles.title} data-testid="widget-popup-title">{title}</span>
        {hasItems && (
          <button
            ref={moreRef}
            type="button"
            className={`${styles.action} ${menuOpen ? styles.actionPressed : ''}`}
            aria-label={WIDGET_POPUP_MENU_LABEL}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            data-tooltip={WIDGET_POPUP_MENU_LABEL}
            onClick={() => setMenuOpen((o) => !o)}
          >
            <MoreIcon />
          </button>
        )}
        {/* The ⋯'s class, so the two match. */}
        <DialogCloseButton className={styles.action} tooltip onClick={leavePopup} />
      </div>
      <div className={styles.body}>
        {children}
      </div>
      {menuOpen && hasItems && (
        <MenuPopover
          anchorRef={moreRef}
          placement="bottom-end"
          width={248}
          label={WIDGET_POPUP_MENU_LABEL}
          entries={entries}
          onClose={() => setMenuOpen(false)}
        />
      )}
    </DialogFrame>
  )
}
