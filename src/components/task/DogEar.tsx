import styles from './DogEar.module.css'

/** The box's border, px: the outline is drawn on its centre line, half of it in from the edge. */
const BORDER = 1.5
/** The box's corner radius (`--radius-checkbox`), px. */
const CORNER = 5
/** How far up each side, from the far corner's outline, the fold runs, px. */
export const DOG_EAR_FOLD = 6.5

/**
 * The plain checkbox's outline with its bottom-right corner folded in — an
 * often delayed task's mark: the box's rounded outline cut by the fold, and
 * the flap lying over the box. Drawn over the box inside the row's
 * `checkWrap`, which must be positioned and hides the box's own border while
 * this shows (the input and its hit target stay whole). `size` is the box's
 * side, px. Decorative — the row's tooltip and description say it. A
 * priority ring draws its own fold instead (`PriorityRing`'s `dogEar`).
 */
export function DogEar({ size }: { size: number }) {
  const b = BORDER / 2
  const e = size - b
  const f = e - DOG_EAR_FOLD
  const r = CORNER - b
  const arc = `A${r} ${r} 0 0 1`
  const outline = `M${b + r} ${b}H${e - r}${arc} ${e} ${b + r}V${f}L${f} ${e}H${b + r}${arc} ${b} ${e - r}V${b + r}${arc} ${b + r} ${b}Z`
  return (
    <svg
      className={styles.dogEar}
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      strokeWidth={BORDER}
      aria-hidden="true"
      focusable="false"
      data-dog-ear=""
    >
      <path d={outline} />
      <path className={styles.flap} d={`M${e} ${f}L${f} ${f}L${f} ${e}Z`} />
      <path d={`M${e} ${f}L${f} ${f}L${f} ${e}`} />
    </svg>
  )
}
