import { describe, it, expect } from 'vitest'
import { oneLine, parseOutlinePaste, type OutlineBranch } from '../../../utils/maps/outline-paste'
import { MAP_TEXT_MAX } from '../../../models/maps/map-doc'

/** A branch tree as nested arrays of words, for short expectations. */
type Shape = string | [string, Shape[]]
function shape(branches: OutlineBranch[] | null): Shape[] | null {
  if (!branches) return null
  return branches.map((b) => (b.children.length === 0 ? b.text : [b.text, shape(b.children) ?? []]))
}

describe('parseOutlinePaste', () => {
  it('reads one item per line, flat when nothing is indented', () => {
    expect(shape(parseOutlinePaste('Alpha\nBeta\nGamma'))).toEqual(['Alpha', 'Beta', 'Gamma'])
  })

  it('nests by tabs', () => {
    expect(shape(parseOutlinePaste('A\n\tA1\n\t\tA1a\n\tA2\nB'))).toEqual([['A', [['A1', ['A1a']], 'A2']], 'B'])
  })

  it('nests by two-space and four-space indents alike', () => {
    expect(shape(parseOutlinePaste('A\n  A1\n    A1a\nB\n  B1'))).toEqual([['A', [['A1', ['A1a']]]], ['B', ['B1']]])
    expect(shape(parseOutlinePaste('A\n    A1\n        A1a\n    A2'))).toEqual([['A', [['A1', ['A1a']], 'A2']]])
  })

  it('takes off -, *, •, + and numbered markers, and task boxes', () => {
    const text = ['- One', '  * Two', '    • Three', '1. Four', '2) Five', '- [ ] Six', '- [x] Seven', '+ Eight'].join('\n')
    expect(shape(parseOutlinePaste(text))).toEqual([['One', [['Two', ['Three']]]], 'Four', 'Five', 'Six', 'Seven', 'Eight'])
  })

  it('keeps a dash or star that is part of the words', () => {
    expect(shape(parseOutlinePaste('-5 degrees\n*important*\n2026.12 numbers'))).toEqual(['-5 degrees', '*important*', '2026.12 numbers'])
  })

  it('skips blank lines and lines that are only a marker, and reads CRLF and no-break spaces', () => {
    expect(shape(parseOutlinePaste('A\r\n\r\n-\r\n\u00a0\u00a0A1\r\n   \r\nB'))).toEqual([['A', ['A1']], 'B'])
  })

  it('reads a line dedented between two levels as a child of the nearest shallower line', () => {
    expect(shape(parseOutlinePaste('A\n    deep\n  middle\nB'))).toEqual([['A', ['deep', 'middle']], 'B'])
  })

  it('reads a first line indented deeper than the rest as a sibling, not a parent of nothing', () => {
    expect(shape(parseOutlinePaste('    A\nB\n  B1'))).toEqual(['A', ['B', ['B1']]])
  })

  it('mixes tabs and spaces by columns (a tab to the next stop of four)', () => {
    expect(shape(parseOutlinePaste('A\n\tA1\n    A2\n  \tA3'))).toEqual([['A', ['A1', 'A2', 'A3']]])
  })

  it('is ordinary text (null) with fewer than two lines of words', () => {
    expect(parseOutlinePaste('Just one line')).toBeNull()
    expect(parseOutlinePaste('One line\n')).toBeNull()
    expect(parseOutlinePaste('\n  - only\n\n')).toBeNull()
    expect(parseOutlinePaste('')).toBeNull()
  })

  it('cuts a long line to an item’s longest words', () => {
    const long = 'x'.repeat(MAP_TEXT_MAX + 50)
    expect(parseOutlinePaste(`${long}\nB`)?.[0]?.text).toHaveLength(MAP_TEXT_MAX)
  })

  it('keeps each line’s mark: a bullet, a number, + (For) and – (Against)', () => {
    const out = parseOutlinePaste('Part\n  - plain\n  + for it\n  – against it\n  2. second\n  no mark')
    expect(out?.[0]?.children.map((c) => [c.text, c.mark ?? null])).toEqual([
      ['plain', 'bullet'], ['for it', 'for'], ['against it', 'against'], ['second', 'number'], ['no mark', null],
    ])
  })

  it('reads see also / then lines under a line as its references, not items', () => {
    const out = parseOutlinePaste('A\n  - One\n      then: Two (decide first)\n      see also: Three\n  - Two\n    - Under two')
    expect(shape(out)).toEqual([['A', ['One', ['Two', ['Under two']]]]])
    expect(out?.[0]?.children[0]?.refs).toEqual([{ arrow: true, text: 'Two (decide first)' }, { arrow: false, text: 'Three' }])
    // At the top, with nothing above it, it is an ordinary line.
    expect(shape(parseOutlinePaste('then: go\nNext'))).toEqual(['then: go', 'Next'])
  })
})

describe('Markdown notes', () => {
  it('a heading holds what follows, down to the next of its level or above', () => {
    const out = parseOutlinePaste('Before\n# Fair\nIn the park\n## Stalls ##\n- Cakes\n  - Lemon\n\n---\n## Music\n1. Band\n# After\n- Tidy')
    expect(shape(out)).toEqual(['Before', ['Fair', ['In the park', ['Stalls', [['Cakes', ['Lemon']]]], ['Music', ['Band']]]], ['After', ['Tidy']]])
    expect(out?.map((b) => b.mark ?? null)).toEqual([null, 'heading', 'heading'])
  })

  it('a # that is no heading stays: no space, or in a list', () => {
    expect(shape(parseOutlinePaste('#garden\n- # 4 pots'))).toEqual(['#garden', '# 4 pots'])
  })

  it('takes bold marks off, and puts a link’s address in the details', () => {
    const out = parseOutlinePaste('- **Hall** is booked, see [the form](https://example.com/form)\n- 2 ** 3 ** 4')
    expect(out).toEqual([
      { text: 'Hall is booked, see the form', children: [], mark: 'bullet', notes: 'https://example.com/form' },
      { text: '2 ** 3 ** 4', children: [], mark: 'bullet' },
    ])
  })
})

describe('oneLine', () => {
  it('drops the line breaks at the ends, turns those inside into spaces, and keeps the spaces', () => {
    expect(oneLine('\n and one\r\ntwo\n')).toBe(' and one two')
  })
})
