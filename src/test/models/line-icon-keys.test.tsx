import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { LINE_ICON_KEYS, LINE_ICON_LABELS, isIconValue } from '../../models/icon'
import { LINE_ICON_CHOICES } from '../../components/shared/icon-picker-choices'
import { LineIcon } from '../../components/shared/icons'

/**
 * A line icon's key is stored (a layout's icon, a tab's, a map type's), so
 * the set only ever grows at its end: a key moved, renamed or dropped would
 * change what stored data draws, or the pickers' order.
 */
const PINNED = [
  'list', 'calendar', 'notes', 'review', 'number', 'chart', 'ring', 'bars', 'table', 'scatter',
  'radar', 'clusters', 'wall', 'planner', 'shortcuts', 'layout', 'flag', 'check', 'person', 'at', 'hash', 'envelope', 'search', 'file', 'lock',
  'funnel', 'glasses', 'repeat', 'checklist', 'link',
  'question', 'option', 'plus', 'minus', 'warning', 'decision', 'idea', 'action',
]

describe('the line icon set', () => {
  it('starts with every pinned key, in the pinned order (add new icons at the end only)', () => {
    expect(LINE_ICON_KEYS.slice(0, PINNED.length)).toEqual(PINNED)
  })

  it('ends with the map types’ glyphs, after the thirty icons before them', () => {
    expect(LINE_ICON_KEYS.indexOf('question')).toBe(30)
    expect(LINE_ICON_KEYS.slice(30)).toEqual(['question', 'option', 'plus', 'minus', 'warning', 'decision', 'idea', 'action'])
  })

  it('gives each key a name, a stored value and a picker cell in the same order', () => {
    for (const key of LINE_ICON_KEYS) {
      expect(LINE_ICON_LABELS[key]).toMatch(/\S/)
      expect(isIconValue({ kind: 'line', key })).toBe(true)
    }
    expect(LINE_ICON_CHOICES.map((c) => c.value)).toEqual(LINE_ICON_KEYS.map((key) => ({ kind: 'line', key })))
  })

  it('draws each appended icon itself, not the fallback list glyph', () => {
    const fallback = render(<LineIcon name="list" />).container.innerHTML
    for (const key of LINE_ICON_KEYS.slice(30)) {
      expect(render(<LineIcon name={key} />).container.innerHTML).not.toBe(fallback)
    }
  })
})
