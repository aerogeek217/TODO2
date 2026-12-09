import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { MAP_LINK_LABEL_MAX } from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import { AnchoredPicker } from '../shared/AnchoredPicker'
import styles from './MapLinkLabelPopover.module.css'

/**
 * A line's label: the words typed on a link or an arrow, in a small
 * popover at the line (on the canvas) or its reference (in the outline).
 * It opens right after a line is made and from the line's menu or a click
 * on the label. Enter, Esc, a click off — however it closes, what was typed
 * is kept (empty is fine: no label). Made straight after its line, the
 * label joins the line's own step.
 */
export function MapLinkLabelPopover({ mapId, linkId, findAnchor, onClose }: {
  mapId: number
  linkId: string
  /** What it opens at, found as drawn when it is placed (a line made in the same moment has just been drawn). */
  findAnchor: () => HTMLElement | null
  onClose: () => void
}) {
  const [anchorRef] = useState<RefObject<HTMLElement | null>>(() => ({
    get current() { return findAnchor() },
  }))
  const link = useMapsStore((s) => s.maps.find((m) => m.id === mapId)?.links.find((l) => l.id === linkId))
  const [text, setText] = useState(link?.label ?? '')
  // What a close writes: kept outside React's state so the unmount reads the last keystroke.
  const typedRef = useRef(link?.label ?? '')
  const fieldRef = useRef<HTMLInputElement>(null)
  const id = useId()

  useLayoutEffect(() => {
    const field = fieldRef.current
    if (!field) return
    field.focus({ preventScroll: true })
    field.select()
  }, [])

  useEffect(() => {
    const typed = typedRef
    return () => {
      const { maps, openMapId } = useMapsStore.getState()
      if (openMapId !== mapId || !maps.some((m) => m.id === mapId)) return
      useMapsStore.getState().setLinkLabel(linkId, typed.current)
    }
  }, [mapId, linkId])

  return (
    <AnchoredPicker anchorRef={anchorRef} onClose={onClose} closeOnEscape dialogLabel={link?.arrow ? 'Arrow label' : 'Line label'}>
      <div className={styles.popover} data-map-link-label-popover="">
        <div className={styles.body}>
        <label className={styles.label} htmlFor={id}>Label</label>
        <input
          id={id}
          ref={fieldRef}
          className={styles.field}
          value={text}
          maxLength={MAP_LINK_LABEL_MAX}
          placeholder="No label"
          onChange={(e) => {
            typedRef.current = e.target.value
            setText(e.target.value)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              onClose()
            }
          }}
        />
        </div>
      </div>
    </AnchoredPicker>
  )
}
