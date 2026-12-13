import { useLayoutEffect, useMemo, useRef, type ComponentPropsWithoutRef, type ReactNode, type Ref } from 'react'
import type { MapGridColumn } from '../../models/maps/map-doc'
import { isFormula, tokenizeFormula } from '../../utils/maps/map-formula'
import styles from './MapFormulaField.module.css'

/**
 * A one-line field a formula is typed in: while its text is a formula, the
 * column names in it are tinted. The field's own text is then transparent
 * (its caret and selection stay) over a mirror of the text in the same font,
 * as Quick Add tints its tokens, so no character moves.
 *
 * `always`: the text is a formula with or without its `=` (a column's);
 * else only text that starts with `=` is one (a cell's).
 */
export function MapFormulaField({ value, columns, always = false, inputRef, className, wrapClassName, onScroll, ...rest }: Omit<ComponentPropsWithoutRef<'input'>, 'value'> & {
  value: string
  /** The table's columns: the names a formula can hold. */
  columns: readonly MapGridColumn[]
  always?: boolean
  inputRef?: Ref<HTMLInputElement>
  wrapClassName?: string
}) {
  const mirrorRef = useRef<HTMLSpanElement>(null)
  const tinted = always || isFormula(value)
  const pieces = useMemo(() => {
    if (!tinted) return null
    const out: ReactNode[] = []
    let at = 0
    for (const t of tokenizeFormula(value, columns)) {
      if (t.kind !== 'column') continue
      if (t.start > at) out.push(value.slice(at, t.start))
      out.push(<span key={t.start} className={styles.name}>{value.slice(t.start, t.end)}</span>)
      at = t.end
    }
    out.push(value.slice(at))
    return out
  }, [tinted, value, columns])

  /** The mirror follows the field's text (the element after it) as it scrolls sideways. */
  const follow = () => {
    const mirror = mirrorRef.current
    const field = mirror?.nextElementSibling
    if (mirror && field) mirror.scrollLeft = field.scrollLeft
  }
  useLayoutEffect(follow)

  return (
    <span className={`${styles.wrap} ${wrapClassName ?? ''}`}>
      {pieces && <span ref={mirrorRef} className={styles.mirror} aria-hidden="true">{pieces}</span>}
      <input
        {...rest}
        ref={inputRef}
        className={`${className ?? ''} ${pieces ? styles.tinted : ''}`}
        value={value}
        spellCheck={false}
        autoComplete="off"
        onScroll={(e) => {
          follow()
          onScroll?.(e)
        }}
        // The caret moving scrolls the text without a scroll event in every engine.
        onSelect={follow}
      />
    </span>
  )
}
