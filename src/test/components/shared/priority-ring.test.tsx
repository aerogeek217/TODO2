import { describe, it, expect } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { PriorityRing } from '../../../components/shared/PriorityRing'
import { priorityRing, type MarkerSummary } from '../../../utils/markers'

type Marks = Pick<MarkerSummary, 'focus' | 'urgent' | 'important'>

const NONE: Marks = { focus: false, urgent: null, important: false }

function ring(marks: Partial<Marks>, completed = false) {
  const { container } = render(<PriorityRing summary={{ ...NONE, ...marks }} completed={completed} size={18} />)
  const svg = container.querySelector('svg')
  const parts = Array.from(container.querySelectorAll<SVGElement>('[data-ring-part]')).map((el) => ({
    part: el.getAttribute('data-ring-part'),
    tag: el.tagName.toLowerCase(),
    stroke: el.style.stroke,
    fill: el.style.fill,
    dash: el.getAttribute('stroke-dasharray'),
    pathLength: el.getAttribute('pathLength'),
  }))
  return { svg, parts }
}

describe('PriorityRing (D25 B)', () => {
  it('no priority, or a completed task: nothing drawn', () => {
    expect(ring({}).svg).toBeNull()
    expect(ring({ urgent: 'flag', important: true, focus: true }, true).svg).toBeNull()
  })

  it('Urgent: a solid 1.5px ring in the urgent colour with its tint', () => {
    const { svg, parts } = ring({ urgent: 'flag' })
    expect(svg).toHaveAttribute('data-priority-ring', 'urgent')
    expect(svg).toHaveAttribute('stroke-width', '1.5')
    expect(parts).toEqual([{
      part: 'urgent', tag: 'rect', stroke: 'var(--color-marker-urgent)', fill: 'var(--color-marker-urgent-fill)', dash: null, pathLength: null,
    }])
  })

  it('Important: the important colour with its fill; Focus alone draws no ring', () => {
    expect(ring({ important: true }).parts).toEqual([{
      part: 'important', tag: 'rect', stroke: 'var(--color-marker-important)', fill: 'var(--color-marker-important-fill)', dash: null, pathLength: null,
    }])
    expect(ring({ focus: true }).parts).toEqual([])
  })

  it('urgent only by its due date: finely dashed (2 / 1.5), a whole number of dashes round the box, no fill', () => {
    const { svg, parts } = ring({ urgent: 'date' })
    expect(svg).toHaveAttribute('data-priority-ring', 'urgent')
    expect(parts).toHaveLength(1)
    const [p] = parts
    expect(p).toMatchObject({ part: 'urgent', stroke: 'var(--color-marker-urgent)', fill: 'none', dash: '2 1.5' })
    const length = Number(p?.pathLength)
    expect(length % 3.5).toBeCloseTo(0)
    // About the box's perimeter: 4 × (16.5 − 8.5) + 2π × 4.25 ≈ 58.7.
    expect(Math.abs(length - 58.7)).toBeLessThan(1.75)
  })

  it('Urgent + Important: a split ring — the urgent half first (top-right), then the important half (bottom-left), neither filled', () => {
    const { svg, parts } = ring({ urgent: 'flag', important: true })
    expect(svg).toHaveAttribute('data-priority-ring', 'split')
    expect(parts.map((p) => [p.part, p.tag, p.stroke, p.fill, p.dash])).toEqual([
      ['urgent', 'path', 'var(--color-marker-urgent)', 'none', null],
      ['important', 'path', 'var(--color-marker-important)', 'none', null],
    ])
    // The urgent half runs from the top-left corner along the top and right edges to the bottom-right corner.
    const d = svg!.querySelector('[data-ring-part="urgent"]')!.getAttribute('d')!
    expect(d).toMatch(/^M1\.99\d* 1\.99\d* /)
    expect(d).toContain('H13')
    expect(d).toContain('V13')
  })

  it('urgent by date + Important: the split with its urgent half dashed', () => {
    const { parts } = ring({ urgent: 'date', important: true })
    expect(parts.map((p) => [p.part, p.dash])).toEqual([['urgent', '2 1.5'], ['important', null]])
  })

  it('a split ring lies over one tint that fades from the top right to the bottom left; a lone ring has no gradient', () => {
    const { svg } = ring({ urgent: 'flag', important: true })
    const gradient = svg!.querySelector('linearGradient')!
    // Across the box's diagonal, from the urgent corner to the important one.
    expect([gradient.getAttribute('x1'), gradient.getAttribute('y1'), gradient.getAttribute('x2'), gradient.getAttribute('y2')]).toEqual(['17.25', '0.75', '0.75', '17.25'])
    expect(Array.from(gradient.querySelectorAll('stop')).map((stop) => stop.getAttribute('offset'))).toEqual(['0.15', '0.85'])
    const tint = svg!.querySelector<SVGElement>('[data-ring-tint]')!
    expect(tint.tagName.toLowerCase()).toBe('rect')
    expect(tint.style.fill).toContain(`#${gradient.id}`)
    // Under the halves: drawn first.
    expect(tint.compareDocumentPosition(svg!.querySelector('[data-ring-part]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    cleanup()
    expect(ring({ urgent: 'flag' }).svg!.querySelector('linearGradient, [data-ring-tint]')).toBeNull()
  })

  it('Focus is a thin solid ring just outside the box under a tight glow: with a priority ring, or alone around the plain box', () => {
    const { container } = render(<PriorityRing summary={{ ...NONE, focus: true, urgent: 'flag' }} completed={false} size={18} />)
    expect(container.querySelector('svg')).toHaveAttribute('data-priority-ring', 'urgent')
    const glow = container.querySelector<HTMLElement>('[data-focus-glow]')!
    // The 1px ring, then the glow: 4px blur, 1px spread at a row's 18px box; the box's 5px corner.
    expect(glow.style.boxShadow).toBe('0 0 0 1px var(--color-marker-focus), 0 0 4px 1px var(--color-marker-focus-glow)')
    expect(glow.style.borderRadius).toBe('5px')
    cleanup()
    // Focus alone: no priority ring (the box keeps its border), only Focus's ring and glow.
    const alone = render(<PriorityRing summary={{ ...NONE, focus: true }} completed={false} size={11} />)
    expect(alone.container.querySelector('[data-priority-ring]')).toBeNull()
    expect(alone.container.querySelector<HTMLElement>('[data-focus-glow]')!.style.boxShadow).toBe('0 0 0 1px var(--color-marker-focus), 0 0 2.5px 0.5px var(--color-marker-focus-glow)')
    cleanup()
    expect(ring({ urgent: 'flag' }).svg!.parentElement!.querySelector('[data-focus-glow]')).toBeNull()
    cleanup()
    // Without the thin ring (the List board's squares): the glow alone.
    const board = render(<PriorityRing summary={{ ...NONE, focus: true }} completed={false} size={10} corner={2} focusRing={false} />)
    expect(board.container.querySelector<HTMLElement>('[data-focus-glow]')!.style.boxShadow).toBe('0 0 2px 0.5px var(--color-marker-focus-glow)')
  })

  it('named only when given a label (the phone row) — the ring, or the glow when Focus has no ring; else hidden', () => {
    render(<PriorityRing summary={{ ...NONE, focus: true }} completed={false} size={20} label="Priority: Focus" />)
    expect(screen.getByRole('img', { name: 'Priority: Focus' })).toHaveAttribute('data-focus-glow')
    cleanup()
    render(<PriorityRing summary={{ ...NONE, focus: true, important: true }} completed={false} size={20} label="Priority: Focus, Important" />)
    expect(screen.getByRole('img', { name: 'Priority: Focus, Important' })).toHaveAttribute('viewBox', '0 0 20 20')
    expect(document.querySelector('[data-focus-glow]')).toHaveAttribute('aria-hidden', 'true')
    cleanup()
    expect(ring({ urgent: 'flag' }).svg).toHaveAttribute('aria-hidden', 'true')
  })

  it('a label with nothing to draw still names it: no priority, a completed task (cr33 U14)', () => {
    cleanup()
    render(<PriorityRing summary={NONE} completed={false} size={20} label="No priority" />)
    expect(screen.getByRole('img', { name: 'No priority' })).toBeEmptyDOMElement()
    expect(document.querySelector('[data-priority-ring], [data-focus-glow]')).toBeNull()
    cleanup()
    render(<PriorityRing summary={{ ...NONE, urgent: 'flag', focus: true }} completed size={20} label="Priority: Focus, Urgent" />)
    expect(screen.getByRole('img', { name: 'Priority: Focus, Urgent' })).toBeEmptyDOMElement()
    expect(document.querySelector('[data-priority-ring], [data-focus-glow]')).toBeNull()
    cleanup()
    // Unlabelled, nothing at all.
    const { container } = render(<PriorityRing summary={NONE} completed={false} size={18} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('priorityRing', () => {
  it('Focus is the glow, never a ring: alone it draws no ring', () => {
    expect(priorityRing({ focus: true, urgent: null, important: false }, false)).toEqual({ kind: 'none', urgentDashed: false, focusGlow: true })
    expect(priorityRing({ focus: true, urgent: 'flag', important: false }, false)).toEqual({ kind: 'urgent', urgentDashed: false, focusGlow: true })
    expect(priorityRing({ focus: true, urgent: 'date', important: true }, false)).toEqual({ kind: 'split', urgentDashed: true, focusGlow: true })
    expect(priorityRing({ focus: false, urgent: null, important: true }, false)).toEqual({ kind: 'important', urgentDashed: false, focusGlow: false })
  })

  it('completed: neither ring nor glow', () => {
    expect(priorityRing({ focus: true, urgent: 'flag', important: true }, true)).toEqual({ kind: 'none', urgentDashed: false, focusGlow: false })
  })
})

describe('PriorityRing — an often delayed task’s dog-ear', () => {
  function folded(marks: Partial<Marks>) {
    const { container } = render(<PriorityRing summary={{ ...NONE, ...marks }} completed={false} size={18} dogEar />)
    const svg = container.querySelector('svg')
    const parts = Array.from(container.querySelectorAll<SVGElement>('[data-ring-part]'))
    const flap = Array.from(container.querySelectorAll<SVGElement>('[data-dog-ear-flap]'))
    return { svg, parts, flap }
  }

  it('a single ring folds its bottom-right corner 6.5px up each side, its flap filled faintly in its colour', () => {
    const { svg, parts, flap } = folded({ urgent: 'flag' })
    expect(svg).toHaveAttribute('data-dog-ear')
    expect(parts).toHaveLength(1)
    const [outline] = parts
    expect(outline?.tagName.toLowerCase()).toBe('path')
    // lo 0.75, hi 17.25, r 4.25: the right side runs down to the fold at 10.75, then across to (10.75, 17.25).
    expect(outline?.getAttribute('d')).toContain('V10.75 L10.75 17.25')
    expect(outline?.style.fill).toBe('var(--color-marker-urgent-fill)')
    expect(flap[0]?.getAttribute('d')).toBe('M17.25 10.75 L10.75 10.75 L10.75 17.25 Z')
    expect(flap[0]?.style.fill).toBe('var(--color-marker-urgent)')
    expect(flap[0]?.style.fillOpacity).toBe('0.32')
    expect(flap[1]?.style.stroke).toBe('var(--color-marker-urgent)')
  })

  it('a split ring: urgent runs through the fold, important starts where it ends, the flap urgent’s, the tint cut by the fold', () => {
    const { svg, parts, flap } = folded({ urgent: 'flag', important: true })
    expect(svg!.querySelector('[data-ring-tint]')?.getAttribute('d')).toContain('V10.75 L10.75 17.25')
    expect(parts.map((p) => p.getAttribute('data-ring-part'))).toEqual(['urgent', 'important'])
    expect(parts[0]?.getAttribute('d')).toMatch(/V10\.75 L10\.75 17\.25$/)
    expect(parts[1]?.getAttribute('d')).toMatch(/^M10\.75 17\.25 /)
    expect(flap[0]?.style.fill).toBe('var(--color-marker-urgent)')
  })

  it('dashed: a whole number of dashes round the folded outline (shorter than the box’s), and the fold drawn whole', () => {
    const { parts, flap } = folded({ urgent: 'date' })
    const length = Number(parts[0]?.getAttribute('pathLength'))
    expect(length % 3.5).toBeCloseTo(0)
    // 58.7 less the cut corner (2 × 2.25 + 2.125π) plus the diagonal (6.5√2 ≈ 9.19) ≈ 56.7.
    expect(Math.abs(length - 56.7)).toBeLessThan(1.75)
    // The flap's edges and the solid fold: no dashes.
    expect(flap).toHaveLength(3)
    for (const f of flap) expect(f.getAttribute('stroke-dasharray')).toBeNull()
  })

  it('without a ring there is nothing to fold here (the row draws the plain box’s dog-ear)', () => {
    expect(folded({}).svg).toBeNull()
    const focus = render(<PriorityRing summary={{ ...NONE, focus: true }} completed={false} size={18} dogEar />)
    expect(focus.container.querySelector('[data-priority-ring]')).toBeNull()
  })

  it('Focus’s ring and glow follow the fold: drawn round the folded edge, the box’s inside masked out — no rounded box-shadow span', () => {
    const edgeOf = (marks: Partial<Marks>) => {
      const { container, unmount } = render(<PriorityRing summary={{ ...NONE, ...marks }} completed={false} size={18} dogEar />)
      const glow = container.querySelector<SVGElement>('[data-focus-glow]')
      expect(glow?.tagName.toLowerCase()).toBe('svg')
      expect(glow).toHaveAttribute('data-folded')
      expect(container.querySelector<HTMLElement>('span[data-focus-glow]')).toBeNull()
      // The glow's shape and the mask's hole are the same folded edge.
      const glowPath = glow?.querySelector('g[mask] path')?.getAttribute('d')
      const hole = glow?.querySelector('mask path')?.getAttribute('d')
      expect(glowPath).toBe(hole)
      // The thin ring is the same edge, stroked 2px under the mask: 1px shows outside it.
      const thin = glow?.querySelector<SVGElement>('g[mask] [data-focus-ring]')
      expect(thin?.getAttribute('d')).toBe(hole)
      expect(thin?.style.strokeWidth).toBe('2')
      unmount()
      return glowPath
    }
    // The fold's outer edge (x + y = 29.06): the plain border's and a ring's, both 1.5px.
    expect(edgeOf({ focus: true })).toContain('H13A5 5 0 0 1 18 5V11.061L11.061 18H5')
    expect(edgeOf({ focus: true, urgent: 'flag' })).toContain('V11.061L11.061 18')
    // Unfolded, the glow stays the rounded box-shadow span.
    const { container } = render(<PriorityRing summary={{ ...NONE, focus: true }} completed={false} size={18} />)
    expect(container.querySelector<HTMLElement>('span[data-focus-glow]')?.style.boxShadow).toBe('0 0 0 1px var(--color-marker-focus), 0 0 4px 1px var(--color-marker-focus-glow)')
  })
})
