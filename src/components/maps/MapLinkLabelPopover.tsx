import { useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { MAP_LINK_LABEL_MAX } from '../../models/maps/map-doc'
import { useTypedDraft } from '../../hooks/maps/use-typed-draft'
import { useMapsStore } from '../../stores/maps/maps-store'
import { linkEnds } from '../../utils/maps/link-look'
import { AnchoredPicker } from '../shared/AnchoredPicker'
import { usePopoverFocus } from '../shared/use-popover-focus'
import { ArrowGlyph } from './MapKindGlyph'
import styles from './MapLinkLabelPopover.module.css'

/**
 * A line's label: the words typed on a link or an arrow, in a small
 * popover at the line (on the canvas) or its reference (in the outline).
 * It opens right after a line is made and from the line's menu or a click
 * on the label. What is typed is written as it is typed, to the map it was
 * opened on (`useTypedDraft`), so Enter, Esc, a click off, another map or a
 * closed page all keep it (empty is fine: no label). Made straight after
 * its line, the label joins the line's own step.
 *
 * A line with no head says its label from both its ends, so one like
 * `depends on` would read both ways: while it has a label, the field offers
 * to make it an arrow, one way or the other (`from`'s first). A pick writes
 * the label and the arrow as one step and closes.
 */
export function MapLinkLabelPopover({ mapId, linkId, from, findAnchor, onClose }: {
  mapId: number
  linkId: string
  /** The end it was opened from (the outline's line): the arrow that starts there is offered first. The line's own start otherwise. */
  from?: string
  /** What it opens at, found as drawn when it is placed (a line made in the same moment has just been drawn). */
  findAnchor: () => HTMLElement | null
  onClose: () => void
}) {
  const [anchorRef] = useState<RefObject<HTMLElement | null>>(() => ({
    get current() { return findAnchor() },
  }))
  const link = useMapsStore((s) => s.maps.find((m) => m.id === mapId)?.links.find((l) => l.id === linkId))
  const nodes = useMapsStore((s) => s.maps.find((m) => m.id === mapId)?.nodes)
  const { text, type } = useTypedDraft(link?.label ?? '', (label) => { useMapsStore.getState().setLinkLabel(linkId, label, mapId) })
  const fieldRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const onPanelKey = usePopoverFocus({ open: true, panelRef, triggerRef: anchorRef })
  const id = useId()

  useLayoutEffect(() => {
    const field = fieldRef.current
    if (!field) return
    field.focus({ preventScroll: true })
    field.select()
  }, [])

  // The two arrows it could be, each by its ends' words.
  const arrows = useMemo(() => {
    if (!link || linkEnds(link) !== 'none') return []
    const words = (nodeId: string) => nodes?.find((n) => n.id === nodeId)?.text.trim() || 'Untitled'
    const starts = from === link.to ? [link.to, link.from] : [link.from, link.to]
    return starts.map((start) => ({ start, startWords: words(start), endWords: words(start === link.from ? link.to : link.from) }))
  }, [link, nodes, from])
  const offers = text.trim() !== '' && arrows.length > 0

  return (
    <AnchoredPicker anchorRef={anchorRef} onClose={onClose} closeOnEscape dialogLabel={link?.arrow ? 'Arrow label' : 'Line label'}>
      <div ref={panelRef} className={styles.popover} data-map-link-label-popover="" onKeyDown={onPanelKey}>
        <div className={styles.body}>
        <label className={styles.label} htmlFor={id}>Label</label>
        <input
          id={id}
          ref={fieldRef}
          className={styles.field}
          value={text}
          maxLength={MAP_LINK_LABEL_MAX}
          placeholder="No label"
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              onClose()
            }
          }}
        />
        {offers && (
          <div className={styles.arrows} role="group" aria-labelledby={`${id}-ways`}>
            <span id={`${id}-ways`} className={styles.ways}>Reads both ways. Make it an arrow:</span>
            {arrows.map(({ start, startWords, endWords }) => (
              <button
                key={start}
                type="button"
                className={styles.arrow}
                aria-label={`Arrow from ${startWords} to ${endWords}`}
                data-line-arrow-from={start}
                onClick={() => {
                  useMapsStore.getState().pointLink(linkId, start, text)
                  onClose()
                }}
              >
                <span className={styles.end}>{startWords}</span>
                <ArrowGlyph size={12} />
                <span className={styles.end}>{endWords}</span>
              </button>
            ))}
          </div>
        )}
        </div>
      </div>
    </AnchoredPicker>
  )
}
