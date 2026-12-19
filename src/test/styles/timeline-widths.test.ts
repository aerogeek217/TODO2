import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { SRC } from './css-source'

/**
 * A timeline on the canvas is as wide as its content (`width: max-content`),
 * and its content is two columns: the rows' labels and the axis's track,
 * which holds only placed marks. Each column gives a `width` as well as its
 * flex basis, because Safari sizes a `max-content` box by its flex items'
 * widths, not their bases: with a basis alone the track counts as nothing
 * and the axis draws past the box. The box holding its axis is measured in
 * `e2e/maps-timeline.spec.ts` (in Chromium).
 */

/** A stylesheet's source, its line ends as LF whatever the checkout's. */
const CANVAS = readFileSync(join(SRC, 'components/maps/MapCanvas.module.css'), 'utf8').split('\r').join('')

/** The declarations of the first rule whose selector list is exactly `selector`, comments left out. */
function rule(selector: string): Map<string, string> {
  const start = CANVAS.indexOf(`\n${selector} {`)
  if (start < 0) throw new Error(`no rule ${selector}`)
  const open = CANVAS.indexOf('{', start)
  const body = CANVAS.slice(open + 1, CANVAS.indexOf('}', open)).replace(/\/\*[\s\S]*?\*\//g, '')
  return new Map([...body.matchAll(/([\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]))
}

describe('the timeline’s columns', () => {
  it.each([
    ['.timelineLabel', 'var(--label-width)'],
    ['.timelineTrack', 'var(--axis-width)'],
  ])('%s is %s wide by its width as well as its basis', (selector, width) => {
    const decls = rule(selector)
    expect(decls.get('flex')).toBe(`0 0 ${width}`)
    expect(decls.get('width')).toBe(width)
  })
})
