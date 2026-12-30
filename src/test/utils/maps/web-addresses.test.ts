import { describe, expect, it } from 'vitest'
import { webAddresses } from '../../../utils/maps/web-addresses'

describe('webAddresses', () => {
  it('finds each address once, in order, across the texts', () => {
    expect(webAddresses('See https://example.com/a?b=1#c and www.example.org', 'https://example.com/a?b=1#c\nftp://files.example.com/x'))
      .toEqual(['https://example.com/a?b=1#c', 'www.example.org', 'ftp://files.example.com/x'])
  })
  it('leaves the sentence’s punctuation and brackets out, and keeps the address’s own', () => {
    expect(webAddresses('(https://example.com/a), "https://example.com/b". [https://example.com/c_(d)]!'))
      .toEqual(['https://example.com/a', 'https://example.com/b', 'https://example.com/c_(d)'])
  })
  it('finds none in plain words, a bare scheme or nothing', () => {
    expect(webAddresses('Venue: hall 2, a/b, 10:30', 'https://', undefined, null)).toEqual([])
  })
})
