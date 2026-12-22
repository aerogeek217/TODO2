import { describe, expect, it } from 'vitest'
import { findMaps, mapBeside, tabbedMaps } from '../../../utils/maps/map-tabs'

const maps = [
  { id: 1, name: 'Spring fair' },
  { id: 2, name: 'Garden plan', archived: true as const },
  { id: 3, name: 'Garden shed' },
  { id: 4, name: 'Book club' },
]
const ids = (list: { id: number }[]) => list.map((m) => m.id)

describe('map tabs', () => {
  it('an archived map has a tab only while it is open', () => {
    expect(ids(tabbedMaps(maps, 1))).toEqual([1, 3, 4])
    expect(ids(tabbedMaps(maps, 2))).toEqual([1, 2, 3, 4])
  })

  it('a map put away gives way to the next tab, else the one before, never an archived one', () => {
    expect(mapBeside(maps, 1)).toBe(3)
    expect(mapBeside(maps, 4)).toBe(3)
    expect(mapBeside(maps.slice(0, 2), 1)).toBeNull()
  })

  it('finds by every word, the archived apart', () => {
    const found = findMaps(maps, 'GARD')
    expect([ids(found.tabs), ids(found.archived)]).toEqual([[3], [2]])
    expect(ids(findMaps(maps, 'shed gar').tabs)).toEqual([3])
    expect(ids(findMaps(maps, '').tabs)).toEqual([1, 3, 4])
  })
})
