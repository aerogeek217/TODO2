import { describe, it, expect } from 'vitest'
import { orderByMatch } from '../../../components/overlays/palette-order'

const row = (name: string) => ({ name })
const group = (key: string, ...names: string[]) => ({ key, items: names.map(row) })
const shape = (groups: { key: string; items: { name: string }[] }[]) => groups.map((g) => [g.key, ...g.items.map((i) => i.name)])
/** `names` in one group, as ordered for `query`. */
const ordered = (query: string, ...names: string[]) => orderByMatch([group('g', ...names)], query)[0]?.items.map((i) => i.name)

describe('orderByMatch: how a name holds the query', () => {
  it('at a word’s start, then inside a word, then only loosely', () => {
    expect(ordered('tent', 'Copy Map as Text', 'Contents of the shed', 'Tents')).toEqual(['Tents', 'Contents of the shed', 'Copy Map as Text'])
  })

  it('ignores case; a word starts after any character that is not a letter or digit', () => {
    expect(ordered('TENT', 'Contents', 'Pack the tents')).toEqual(['Pack the tents', 'Contents'])
    expect(ordered('tent', 'Contents', 'Re-tent the frame')).toEqual(['Re-tent the frame', 'Contents'])
    expect(ordered('plan', 'Explanation', 'Go to Layout › Planning')).toEqual(['Go to Layout › Planning', 'Explanation'])
  })

  it('a later occurrence at a word’s start counts', () => {
    expect(ordered('tent', 'Contents', 'Contents and tents')).toEqual(['Contents and tents', 'Contents'])
  })

  it('several words match as one phrase, runs of spaces as one', () => {
    expect(ordered('clear filters', 'Clear All Filters', 'Clear filters weekly')).toEqual(['Clear filters weekly', 'Clear All Filters'])
    expect(ordered('copy   map', 'Map copy', 'Copy Map as Text')).toEqual(['Copy Map as Text', 'Map copy'])
  })
})

describe('orderByMatch: groups', () => {
  it('puts a group with an exact row above one with only loose rows', () => {
    const groups = [group('maps', 'Copy Map as Text'), group('search-results', 'Tents')]
    expect(shape(orderByMatch(groups, 'tent'))).toEqual([['search-results', 'Tents'], ['maps', 'Copy Map as Text']])
  })

  it('a word’s start above inside a word, across groups and inside one', () => {
    const groups = [group('maps', 'Contents List'), group('search-results', 'Old contents', 'Tents')]
    expect(shape(orderByMatch(groups, 'tent'))).toEqual([['search-results', 'Tents', 'Old contents'], ['maps', 'Contents List']])
  })

  it('ties keep the groups’ order and the rows’ order', () => {
    const groups = [group('maps', 'Copy Map as Text', 'Copy Map Outline'), group('search-results', 'Copy map for the trip')]
    expect(shape(orderByMatch(groups, 'copy map'))).toEqual([
      ['maps', 'Copy Map as Text', 'Copy Map Outline'],
      ['search-results', 'Copy map for the trip'],
    ])
    const loose = [group('a', 'Xylo'), group('b', 'Xaly')]
    expect(shape(orderByMatch(loose, 'xl'))).toEqual([['a', 'Xylo'], ['b', 'Xaly']])
  })

  it('inside a group, exact rows first, the rest in their order', () => {
    const groups = [group('filter', 'Open Filter Menu', 'Focus Filter Field', 'Clear All Filters')]
    expect(shape(orderByMatch(groups, 'filters'))).toEqual([['filter', 'Clear All Filters', 'Open Filter Menu', 'Focus Filter Field']])
  })

  it('an empty or blank query changes nothing', () => {
    const groups = [group('maps', 'Copy Map as Text'), group('search-results', 'Tents')]
    expect(orderByMatch(groups, '')).toEqual(groups)
    expect(orderByMatch(groups, '   ')).toEqual(groups)
  })

  it('keeps each group’s other fields', () => {
    const groups = [{ key: 'k', label: 'L', heading: true, items: [row('b'), row('a')] }]
    expect(orderByMatch(groups, 'a')).toEqual([{ key: 'k', label: 'L', heading: true, items: [row('a'), row('b')] }])
  })
})
