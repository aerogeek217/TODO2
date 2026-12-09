import { afterEach, describe, it, expect, vi } from 'vitest'
import { cleanup, render, screen, fireEvent } from '@testing-library/react'
import { SegmentedControl, type SegmentOption, type SegmentSemantics } from '../../../components/shared/SegmentedControl'

afterEach(cleanup)

type Fruit = 'apple' | 'pear' | 'plum'
const OPTIONS: readonly SegmentOption<Fruit>[] = [
  { value: 'apple', label: 'Apple' },
  { value: 'pear', label: 'Pear' },
  { value: 'plum', label: 'Plum' },
]

function renderSwitch(semantics?: SegmentSemantics, onChange = vi.fn()) {
  render(<SegmentedControl options={OPTIONS} value="pear" onChange={onChange} semantics={semantics} look="setting" aria-label="Fruit" className="placed" />)
  return onChange
}

describe('SegmentedControl', () => {
  it('radio (the default): a named radio group, the picked option checked', () => {
    renderSwitch()
    const group = screen.getByRole('radiogroup', { name: 'Fruit' })
    expect(group.className).toContain('placed')
    const radios = screen.getAllByRole('radio')
    expect(radios.map((r) => r.textContent)).toEqual(['Apple', 'Pear', 'Plum'])
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false'])
    for (const r of radios) {
      expect(r.getAttribute('aria-selected')).toBeNull()
      expect(r.getAttribute('aria-pressed')).toBeNull()
    }
  })

  it('tabs: a tab list, the picked tab selected', () => {
    renderSwitch('tabs')
    screen.getByRole('tablist', { name: 'Fruit' })
    expect(screen.getAllByRole('tab').map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false'])
  })

  it('toggle: a group of pressed buttons, no roles of their own', () => {
    renderSwitch('toggle')
    screen.getByRole('group', { name: 'Fruit' })
    const buttons = screen.getAllByRole('button')
    expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false'])
    expect(buttons.every((b) => b.getAttribute('role') === null)).toBe(true)
  })

  it('aria-labelledby names it instead', () => {
    render(<><span id="lbl">Show as</span><SegmentedControl options={OPTIONS} value="apple" onChange={() => {}} look="popover" aria-labelledby="lbl" /></>)
    screen.getByRole('radiogroup', { name: 'Show as' })
  })

  it('a click picks, the picked option too', () => {
    const onChange = renderSwitch()
    fireEvent.click(screen.getByRole('radio', { name: 'Plum' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Pear' }))
    expect(onChange.mock.calls).toEqual([['plum'], ['pear']])
  })

  it('keys: each segment a native button and a Tab stop (Enter and Space click it); arrows pick nothing', () => {
    const onChange = renderSwitch()
    for (const r of screen.getAllByRole('radio')) {
      expect(r.tagName).toBe('BUTTON')
      expect(r.getAttribute('type')).toBe('button')
      expect(r.hasAttribute('tabindex')).toBe(false)
      expect((r as HTMLButtonElement).disabled).toBe(false)
    }
    const pear = screen.getByRole('radio', { name: 'Pear' })
    pear.focus()
    for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'Home', 'End']) fireEvent.keyDown(pear, { key })
    expect(pear).toHaveFocus()
    expect(onChange).not.toHaveBeenCalled()
  })
})
