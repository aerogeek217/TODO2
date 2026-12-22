import { afterEach, describe, expect, it } from 'vitest'
import { beforePageClose, onPageHide } from '../../utils/page-hide'

describe('beforePageClose', () => {
  const stops: Array<() => void> = []
  afterEach(() => { for (const stop of stops.splice(0)) stop() })

  it('runs ahead of the saves as the page closes, though added after them', () => {
    const ran: string[] = []
    stops.push(onPageHide(() => { ran.push('save') }))
    stops.push(beforePageClose(() => { ran.push('leave the field') }))
    window.dispatchEvent(new Event('pagehide'))
    expect(ran).toEqual(['leave the field', 'save'])
  })

  it('stops once the returned function is called', () => {
    const ran: string[] = []
    beforePageClose(() => { ran.push('leave the field') })()
    window.dispatchEvent(new Event('pagehide'))
    expect(ran).toEqual([])
  })
})
