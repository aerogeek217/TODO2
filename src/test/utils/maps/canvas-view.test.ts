import { describe, expect, it } from 'vitest'
import { wheelZoom } from '../../../utils/maps/canvas-view'

describe('wheelZoom', () => {
  it('a pinch (many small steps) zooms as far as the fingers spread', () => {
    // Twenty steps of 5 pixels: a pinch that spreads the fingers to about 2.7 times.
    expect(Math.pow(wheelZoom(-5), 20)).toBeCloseTo(Math.E, 2)
    expect(wheelZoom(-5) * wheelZoom(5)).toBeCloseTo(1, 10)
    expect(wheelZoom(0)).toBe(1)
  })

  it('a mouse wheel’s notch zooms by about a fifth, and never less for a bigger turn', () => {
    expect(wheelZoom(-100)).toBeCloseTo(1.22, 2)
    expect(wheelZoom(100)).toBeCloseTo(0.82, 2)
    let last = 1
    for (let dy = 0; dy <= 400; dy += 10) {
      expect(wheelZoom(-dy)).toBeGreaterThanOrEqual(last)
      last = wheelZoom(-dy)
    }
  })
})
