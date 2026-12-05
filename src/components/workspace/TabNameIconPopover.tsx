import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { iconDescription, iconSummary } from '../../models/icon'
import { numberTitle, tabNameMax, tabStripIcon, widgetKindLabel, type LayoutTab } from '../../models/workspace-layout'
import { NUMBER_NAME_MAX, trendName, type NumberItem } from '../../models/glance-widgets'
import { useListDefinitionStore } from '../../stores/list-definition-store'
import { useWorkspaceStore } from '../../stores/workspace-store'
import { getTab, namedNumber } from '../../utils/workspace-layout-queries'
import { usePopoverAnchor } from '../../hooks/use-popover-anchor'
import { useLatestRef } from '../../hooks/use-latest-ref'
import { useRecentEmoji } from '../../hooks/use-recent-emoji'
import { IconPickerButton } from '../shared/IconPickerButton'
import { PopoverRoot } from '../shared/PopoverRoot'
import { KEEP_EVENTS_INSIDE } from '../shared/keep-events-inside'
import styles from './TabNameIconPopover.module.css'

/**
 * What Name and icon… names: a tab, or a Number — one of a Numbers widget's
 * by its own id, or a Numbers widget of one, which is named and shows its
 * icon as its Number (`namedNumber`).
 */
type Named = { kind: 'tab'; tab: LayoutTab } | { kind: 'number'; item: NumberItem }

/** The name a tab's field starts with: its own name as stored (a list's, a Number's, a chart's, or the tab's), blank for none. */
function storedName(named: Named, listName: string | undefined): string {
  if (named.kind === 'number') return named.item.name
  const { tab } = named
  switch (tab.kind) {
    case 'lens': return listName ?? ''
    case 'breakdown': return tab.config.name
    case 'trend': return tab.config.name ?? ''
    default: return tab.name ?? ''
  }
}

/** What the field shows while blank: the name the tab then has. */
function defaultName(named: Named): string {
  if (named.kind === 'number') return numberTitle({ name: '' })
  return named.tab.kind === 'trend' ? trendName({}) : widgetKindLabel(named.tab.kind)
}

/** The line under the fields for a kind with a name of its own (the board's: the name is that thing's name). */
function ownNameNote(named: Named): string | null {
  if (named.kind === 'number') return 'Named after its Number'
  switch (named.tab.kind) {
    case 'lens': return 'Named after its list'
    case 'breakdown':
    case 'trend': return 'Named after its chart'
    default: return null
  }
}

/** What `id` names in `layout` (`Named`), the same object while it is unchanged. */
function namedIn(layout: Parameters<typeof getTab>[0], id: string): LayoutTab | NumberItem | undefined {
  return namedNumber(layout, id)?.item ?? getTab(layout, id)
}

/**
 * Name and icon… (items 11, 14; the icons board): a tab's name and icon,
 * under the tab (or, alone in its cell, its top line). The name is written
 * when it is left — Enter, Esc, a press outside, the popover closing any
 * way (the popover rule: what was typed sticks) —, one undo step
 * (`renameTab`): a list's name is its list's, a Number's or a chart's its
 * own, any other kind's the tab's (blank: back to the kind's label). The
 * Icon button opens the icon picker; a pick is written at once
 * (`setTabIcon`), one undo step.
 */
export function TabNameIconPopover({ tabId, anchor, onClose }: {
  tabId: string
  /** What it opens under: the tab, or the top line standing for it; a point when neither is there. */
  anchor: RefObject<HTMLElement | null> | { x: number; y: number }
  onClose: () => void
}) {
  const subject = useWorkspaceStore((s) => (s.working ? namedIn(s.working, tabId) : undefined))
  const named: Named | undefined = subject == null ? undefined : 'kind' in subject ? { kind: 'tab', tab: subject } : { kind: 'number', item: subject }
  const tab = named?.kind === 'tab' ? named.tab : undefined
  const listId = tab?.kind === 'lens' ? tab.config.listDefinitionId : undefined
  const listName = useListDefinitionStore((s) => (listId != null ? s.listDefinitions.find((d) => d.id === listId)?.name : undefined))
  const [initial] = useState(() => (named ? storedName(named, listName) : ''))
  const [name, setName] = useState(initial)
  const nameField = useRef<HTMLInputElement | null>(null)
  const recent = useRecentEmoji()
  const ids = useId()
  const isRef = 'current' in anchor
  const { panelRef, style, caret } = usePopoverAnchor({
    anchor: isRef ? { kind: 'ref', ref: anchor } : { kind: 'point', x: anchor.x, y: anchor.y },
    open: true,
    closeOnScroll: false,
    closeOnResize: false,
    consumeEscape: true,
    anchorIsInside: false,
    observeSize: true,
    caret: isRef,
    onClose,
  })

  // The name sticks however it closes (unmount): one write, when it changed.
  const commit = useLatestRef(() => {
    if (!named || name.trim() === initial.trim()) return
    void useWorkspaceStore.getState().renameTab(tabId, name)
  })
  useEffect(() => () => commit.current(), [commit])
  // Focus: the name field (its text selected) on open; back to the tab on close, unless the focus went elsewhere.
  const [backEl] = useState(() => ('current' in anchor ? anchor.current : null))
  useEffect(() => {
    const field = nameField.current
    field?.focus()
    field?.select()
    return () => {
      const active = document.activeElement
      const focusLeft = !active || active === document.body || !active.isConnected
      if (focusLeft && backEl?.isConnected) backEl.focus({ preventScroll: true })
    }
  }, [backEl])

  if (!named) return null
  const shownIcon = tabStripIcon(named.kind === 'number' ? named.item : named.tab)
  const listGone = tab?.kind === 'lens' && listName == null
  const note = ownNameNote(named)

  return createPortal(
    <PopoverRoot
      ref={panelRef}
      caret={caret}
      role="dialog"
      aria-label="Name and icon"
      className={styles.popover}
      data-tab-name-icon={tabId}
      style={{ position: style.position, left: style.left, top: style.top }}
      {...KEEP_EVENTS_INSIDE}
    >
      <label className={styles.field}>
        <span className={styles.caption}>Name</span>
        <input
          ref={nameField}
          className={styles.input}
          type="text"
          value={name}
          // The longest name the tab's kind stores (a Number's and a chart's are shorter than a tab's own).
          maxLength={named.kind === 'number' ? NUMBER_NAME_MAX : tabNameMax(named.tab.kind)}
          placeholder={defaultName(named)}
          disabled={listGone}
          aria-describedby={note ? `${ids}-note` : undefined}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              onClose()
            }
          }}
        />
      </label>
      <div className={styles.field}>
        <span className={styles.caption}>Icon</span>
        <IconPickerButton
          shown={shownIcon}
          ariaLabel={`Icon: ${iconDescription(shownIcon)}. Change`}
          summary={iconSummary(shownIcon)}
          value={named.kind === 'number' ? named.item.icon : named.tab.icon}
          fallback={shownIcon}
          recent={recent}
          label={`Icon of “${name.trim() || defaultName(named)}”`}
          onPick={(icon) => { if (icon.kind !== 'status') useWorkspaceStore.getState().setTabIcon(tabId, icon) }}
        />
      </div>
      {note && <div className={styles.note} id={`${ids}-note`}>{note}</div>}
    </PopoverRoot>,
    document.body,
  )
}
