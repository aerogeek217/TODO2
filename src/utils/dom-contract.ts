/**
 * The data attributes code outside a component reads from the rendered page:
 * the keyboard shortcuts and the palette (`services/keyboard-shortcuts`,
 * `services/command-registry`), the selection hooks and the list widgets' row
 * geometry. The components that emit them and the modules that read them both
 * name them from here — emit with `{...{ [TODO_ID_ATTR]: id }}`, read with
 * `attrSelector` / `getAttribute`.
 */

/** A task's row (list rows, the phone row) or calendar entry: its task id. */
export const TODO_ID_ATTR = 'data-todo-id'
/**
 * A creating surface that closes once its task is made (Quick Add, the New
 * task editor): a new task's flight (`overlays/task-fly`) is
 * decided while it is still up, so its hit test looks through it.
 */
export const FLIGHT_SEE_THROUGH_ATTR = 'data-flight-see-through'
/** The top bar's search field. */
export const SEARCH_INPUT_ATTR = 'data-search-input'
/** The top bar's filter tray (the field, the Filter button, the set filters' chips, the counter). */
export const FILTER_ROW_ATTR = 'data-filter-row'
/** The top bar's Filter button: what Open filter menu (`F`) presses. */
export const FILTER_MENU_ATTR = 'data-filter-menu'
/** The tray's Show N tasks (the filtered-tasks panel's toggle): where the focus goes back when the panel closes. */
export const SHOW_FILTERED_TASKS_ATTR = 'data-show-filtered-tasks'
/** A widget that owns a row selection (list, a glance row widget): its scope, the tab id. */
export const SELECTION_SCOPE_ATTR = 'data-selection-scope'
/** A list widget row: its occurrence key within the scope. */
export const ROW_KEY_ATTR = 'data-row-key'
/** A list widget row: the task it shows. */
export const ROW_TODO_ATTR = 'data-row-todo'
/** A list widget (a list tab's body): its tab id — the palette's Zoom List In / Out find the list on screen by it. */
export const LIST_WIDGET_ATTR = 'data-list-widget'
/** A Review widget (its face's host): its tab id — a Review button's jump moves the focus into it. */
export const REVIEW_WIDGET_ATTR = 'data-review-widget'
/** A review card's Status update line: where a jump puts the focus while a card shows. */
export const REVIEW_UPDATE_ATTR = 'data-review-update'
/** A Review widget's prompt row (its filter field): where a jump puts the focus while no card shows. */
export const PROMPT_ROW_ATTR = 'data-prompt-row'
/** A list widget section (a group): its key. */
export const LIST_SECTION_ATTR = 'data-list-section'
/** The top bar's History button: the undo bar and the New notice open under it (`overlays/ConfirmationStack`). */
export const HISTORY_BUTTON_ATTR = 'data-history-button'
/** The History popover: while it is open the undo bar and the New notice open under it. */
export const HISTORY_POPOVER_ATTR = 'data-history-popover'
/** The undo bar and the New notice's box: a press there is not outside History. */
export const CONFIRM_STACK_ATTR = 'data-confirm-stack'
/** An area where a click keeps the row selection (the bulk bar, the snackbar, the row grid). */
export const KEEPS_SELECTION_ATTR = 'data-keeps-selection'
/**
 * Where the app's shortcuts stop: `none` = a text-field-like area, only the
 * bindings allowed in text fields fire; `modal` = a dialog, none fire.
 */
export const SHORTCUT_SCOPE_ATTR = 'data-shortcut-scope'
export type ShortcutScope = 'none' | 'modal'

/** The props that mark an element's shortcut scope: `{...shortcutScope('none')}`. */
export function shortcutScope(scope: ShortcutScope): { [SHORTCUT_SCOPE_ATTR]: ShortcutScope } {
  return { [SHORTCUT_SCOPE_ATTR]: scope }
}

/**
 * `[attr]`, or `[attr="value"]` — `value` escaped (`CSS.escape`): pass it
 * as it is stored. An id is any string (a quote, a backslash), which would
 * make a selector `querySelector` throws on.
 */
export function attrSelector(attr: string, value?: string): string {
  return value === undefined ? `[${attr}]` : `[${attr}="${CSS.escape(value)}"]`
}

/** The task ids of the task rows / entries under `root`, in document order. */
export function readTodoIds(root: ParentNode = document): { rows: Element[]; ids: number[] } {
  const rows = Array.from(root.querySelectorAll(attrSelector(TODO_ID_ATTR)))
  return { rows, ids: rows.map((el) => Number(el.getAttribute(TODO_ID_ATTR))) }
}

/**
 * A modal's backdrop (the dialog frame's and Quick Add's scrim). Modals are
 * added to the page in the order they open, after the app, so what comes
 * before the last backdrop in the page is under a modal: a dialog opening
 * then adds no second blur (`shared/Dialog`), and a task drag finds no drop
 * target there (`task-dnd/collision`).
 */
export const MODAL_BACKDROP_ATTR = 'data-modal-backdrop'

/** The backdrop of the modal opened last (the last in the page), or null with none open. */
export function topModalBackdrop(): Element | null {
  const backdrops = document.querySelectorAll(attrSelector(MODAL_BACKDROP_ATTR))
  return backdrops[backdrops.length - 1] ?? null
}

/** Whether `node` is under a modal: before `backdrop` (default: the last modal backdrop) in the page. */
export function underModal(node: Node, backdrop: Element | null = topModalBackdrop()): boolean {
  return backdrop != null && (backdrop.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING) !== 0
}

/** A cell strip's tab (`CellTabStrip`): its click switches its cell to it. */
export const STRIP_TAB_SELECTOR = '[role="tab"][data-ws-tab]'

/** The widget popup's panel (Open larger): the id of the tab it shows. */
export const WIDGET_POPUP_ATTR = 'data-widget-popup'

/** The widget popup's panel while it shows tab `tabId`, else null. */
export function widgetPopupOf(tabId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(attrSelector(WIDGET_POPUP_ATTR, tabId))
}

/**
 * The first element matching `selector` in tab `tabId`'s widget as it shows
 * now: in the widget popup while it shows that tab (an editor opened from
 * there opens beside it), else anywhere in the page.
 */
export function widgetElement(tabId: string, selector: string): HTMLElement | null {
  return widgetPopupOf(tabId)?.querySelector<HTMLElement>(selector) ?? document.querySelector<HTMLElement>(selector)
}

/**
 * An element's hover text (one tooltip everywhere): `TooltipHost`
 * shows it as the app's tooltip. Elements write it as `data-tooltip="…"`;
 * the native `title` attribute is banned (ESLint).
 */
export const TOOLTIP_ATTR = 'data-tooltip'
/** An optional muted key after a `data-tooltip`'s label (`Settings G S`). */
export const TOOLTIP_SHORTCUT_ATTR = 'data-tooltip-shortcut'
/** An optional colour bar before a `data-tooltip`'s label, as a CSS colour (a calendar entry's date type: `var(--date-bar-due)`). */
export const TOOLTIP_BAR_ATTR = 'data-tooltip-bar'
/** `TOOLTIP_BAR_ATTR`'s value for the hollow bar (a planned day: the Planner's plan mark) instead of a colour. */
export const TOOLTIP_BAR_HOLLOW = 'hollow'
/** What the bar means, for assistive tech (the bar is its only sign on screen): `Due`. */
export const TOOLTIP_BAR_LABEL_ATTR = 'data-tooltip-bar-label'

/** The layout edit mode's bar's widget tray slot (`LayoutEditBar`; `LayoutEditTray` fills it). */
export const LAYOUT_EDIT_TRAY_ATTR = 'data-layout-edit-tray'
/** The layout picker (desktop and phone): where the focus goes when the layout edit mode ends and nothing holds it. */
export const LAYOUT_PICKER_ATTR = 'data-layout-picker'
/** A list widget's filter line (`ListFilterRow`): what Edit list opens under when it fits beside nothing. */
export const LIST_FILTER_ROW_ATTR = 'data-list-filter-row'
/** A list filter chip (`ListFilterChip`): where the focus goes when a chip does. */
export const LIST_FILTER_CHIP_ATTR = 'data-list-filter-chip'
/** A cell's ⋯ (Cell options) in its controls slot: where the focus goes back in a cell after the widget popup. */
export const CELL_OPTIONS_ATTR = 'data-cell-options'
