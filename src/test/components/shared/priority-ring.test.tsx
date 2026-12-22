import { describe, it, expect } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { PriorityRing } from '../../../components/shared/PriorityRing'
import { priorityRing, type MarkerSummary } from '../../../utils/markers'

type Marks = Pick<MarkerSummary, 'urgent' | 'important'>

const NONE: Marks = { urgent: null, important: false }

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
    expect(ring({ urgent: 'flag', important: true }, true).svg).toBeNull()
  })

  it('Urgent: a solid 1.5px ring in the urgent colour, nothing filled', () => {
    const { svg, parts } = ring({ urgent: 'flag' })
    expect(svg).toHaveAttribute('data-priority-ring', 'urgent')
    expect(svg).toHaveAttribute('stroke-width', '1.5')
    expect(parts).toEqual([{
      part: 'urgent', tag: 'rect', stroke: 'var(--color-marker-urgent)', fill: 'none', dash: null, pathLength: null,
    }])
  })

  it('Important: the important colour', () => {
    expect(ring({ important: true }).parts).toEqual([{
      part: 'important', tag: 'rect', stroke: 'var(--color-marker-important)', fill: 'none', dash: null, pathLength: null,
    }])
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

  it('nothing is filled inside a ring: no tint, no gradient', () => {
    for (const summary of [{ urgent: 'flag' }, { important: true }, { urgent: 'flag', important: true }] as const) {
      const { svg, parts } = ring(summary)
      expect(svg!.querySelector('linearGradient, [data-ring-tint]')).toBeNull()
      expect(parts.map((p) => p.fill)).toEqual(parts.map(() => 'none'))
      cleanup()
    }
  })

  it('named only when given a label (the phone row); else hidden', () => {
    render(<PriorityRing summary={{ ...NONE, important: true }} completed={false} size={20} label="Priority: Important" />)
    expect(screen.getByRole('img', { name: 'Priority: Important' })).toHaveAttribute('viewBox', '0 0 20 20')
    cleanup()
    expect(ring({ urgent: 'flag' }).svg).toHaveAttribute('aria-hidden', 'true')
  })

  it('a label with nothing to draw still names it: no priority, a completed task (cr33 U14)', () => {
    cleanup()
    render(<PriorityRing summary={NONE} completed={false} size={20} label="No priority" />)
    expect(screen.getByRole('img', { name: 'No priority' })).toBeEmptyDOMElement()
    expect(document.querySelector('[data-priority-ring]')).toBeNull()
    cleanup()
    render(<PriorityRing summary={{ ...NONE, urgent: 'flag' }} completed size={20} label="Priority: Urgent" />)
    expect(screen.getByRole('img', { name: 'Priority: Urgent' })).toBeEmptyDOMElement()
    expect(document.querySelector('[data-priority-ring]')).toBeNull()
    cleanup()
    // Unlabelled, nothing at all.
    const { container } = render(<PriorityRing summary={NONE} completed={false} size={18} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('priorityRing', () => {
  it('one ring per priority, split for both; dashed when urgent only by date', () => {
    expect(priorityRing({ urgent: null, important: false }, false)).toEqual({ kind: 'none', urgentDashed: false })
    expect(priorityRing({ urgent: 'flag', important: false }, false)).toEqual({ kind: 'urgent', urgentDashed: false })
    expect(priorityRing({ urgent: 'date', important: true }, false)).toEqual({ kind: 'split', urgentDashed: true })
    expect(priorityRing({ urgent: null, important: true }, false)).toEqual({ kind: 'important', urgentDashed: false })
  })

  it('completed: no ring', () => {
    expect(priorityRing({ urgent: 'flag', important: true }, true)).toEqual({ kind: 'none', urgentDashed: false })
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

  it('a single ring folds its bottom-right corner 6.5px up each side, its flap alone filled, faintly, in its colour', () => {
    const { svg, parts, flap } = folded({ urgent: 'flag' })
    expect(svg).toHaveAttribute('data-dog-ear')
    expect(parts).toHaveLength(1)
    const [outline] = parts
    expect(outline?.tagName.toLowerCase()).toBe('path')
    // lo 0.75, hi 17.25, r 4.25: the right side runs down to the fold at 10.75, then across to (10.75, 17.25).
    expect(outline?.getAttribute('d')).toContain('V10.75 L10.75 17.25')
    expect(outline?.style.fill).toBe('none')
    expect(flap[0]?.getAttribute('d')).toBe('M17.25 10.75 L10.75 10.75 L10.75 17.25 Z')
    expect(flap[0]?.style.fill).toBe('var(--color-marker-urgent)')
    expect(flap[0]?.style.fillOpacity).toBe('0.32')
    expect(flap[1]?.style.stroke).toBe('var(--color-marker-urgent)')
  })

  it('a split ring: urgent runs through the fold, important starts where it ends, the flap urgent’s', () => {
    const { parts, flap } = folded({ urgent: 'flag', important: true })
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
  })
})
