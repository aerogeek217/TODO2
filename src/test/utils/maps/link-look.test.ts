import { describe, it, expect } from 'vitest'
import { defaultStyle, linkEnds, linkLook, sameLook, withLook } from '../../../utils/maps/link-look'

describe('a line’s look', () => {
  it('reads a line stored before lines had a look as it always drew: a link dashed with no head, an arrow solid with one', () => {
    expect(linkLook({})).toEqual({ style: 'dashed', ends: 'none', color: null })
    expect(linkLook({ arrow: true })).toEqual({ style: 'solid', ends: 'end', color: null })
    expect(linkLook({ ends: 'both' })).toEqual({ style: 'solid', ends: 'both', color: null })
    expect(linkLook({ arrow: true, style: 'dotted', color: '#e07a9a' })).toEqual({ style: 'dotted', ends: 'end', color: '#e07a9a' })
    expect(linkEnds({ arrow: true, ends: 'both' })).toBe('both')
    expect(defaultStyle('none')).toBe('dashed')
    expect(defaultStyle('both')).toBe('solid')
  })

  it('writes a look in its one stored form', () => {
    const base = { id: 'l1', from: 'a', to: 'b', label: 'x', fromSide: 'top' as const }
    expect(withLook(base, { style: 'dashed', ends: 'none', color: null })).toEqual(base)
    expect(withLook(base, { style: 'solid', ends: 'end', color: null })).toEqual({ ...base, arrow: true })
    expect(withLook(base, { style: 'dashed', ends: 'both', color: '#111111' })).toEqual({ ...base, ends: 'both', style: 'dashed', color: '#111111' })
    expect(withLook({ ...base, arrow: true, style: 'dotted' }, { style: 'dashed', ends: 'none', color: null })).toEqual(base)
    expect(sameLook(linkLook({ arrow: true }), { style: 'solid', ends: 'end', color: null })).toBe(true)
  })
})
