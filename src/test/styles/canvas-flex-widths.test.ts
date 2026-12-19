import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { SRC } from './css-source'

/**
 * Safari sizes a box that fits its content (`width: max-content`, a table's
 * auto column, a box as wide as its lines) by its flex items' widths, not
 * their bases. So a fixed column on the canvas whose content is smaller than
 * the column, or placed out of flow, gives a `width` as well as its flex
 * basis, or Safari counts it short and what follows it is cut or wrapped:
 *
 * - The timeline's two columns: the rows' labels and the axis's track, which
 *   holds only placed marks. With a basis alone the track counts as nothing
 *   and the axis draws past the box. The box holding its axis is measured in
 *   `e2e/maps-timeline.spec.ts` (in Chromium).
 * - An item's glyph column (the type icon or the 4px dot) and its step
 *   number. With a basis alone a table's Item column comes out 10px short and
 *   its names lose their last letters, and a box's longest line wraps.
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

describe('an item’s fixed columns', () => {
  it.each([
    ['.kind', '14px'],
    ['.step', '14px'],
  ])('%s is %s wide by its width as well as its basis', (selector, width) => {
    const decls = rule(selector)
    expect(decls.get('flex')).toBe(`0 0 ${width}`)
    expect(decls.get('width')).toBe(width)
  })

  it('the bullet’s column (.lead) is as wide as its basis, a task item’s wider one too', () => {
    const decls = rule('.lead')
    expect(decls.get('flex-basis')).toBe('var(--map-lead, 14px)')
    expect(decls.get('width')).toBe('var(--map-lead, 14px)')
  })
})
