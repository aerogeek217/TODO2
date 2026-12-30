import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useState } from 'react'
import { render, fireEvent, cleanup } from '@testing-library/react'
import { ColorInput } from '../../components/shared/ColorInput'

beforeEach(() => {
  HTMLInputElement.prototype.showPicker = vi.fn()
})

afterEach(cleanup)

function getHexInput(container: HTMLElement): HTMLInputElement {
  return container.querySelector('input[type="text"]') as HTMLInputElement
}

function getSwatchInput(container: HTMLElement): HTMLInputElement {
  return container.querySelector('input[type="color"]') as HTMLInputElement
}

describe('ColorInput', () => {
  it('renders swatch and hex input with initial value', () => {
    const { container } = render(<ColorInput value="#537fe7" onChange={() => {}} />)
    const hex = getHexInput(container)
    const swatch = getSwatchInput(container)
    expect(hex.value).toBe('#537fe7')
    expect(swatch.value).toBe('#537fe7')
  })

  it('calls onChange when valid hex is typed', () => {
    const onChange = vi.fn()
    const { container } = render(<ColorInput value="#537fe7" onChange={onChange} />)
    fireEvent.change(getHexInput(container), { target: { value: '#ff0000' } })
    expect(onChange).toHaveBeenCalledWith('#ff0000')
  })

  it('does not call onChange for invalid hex', () => {
    const onChange = vi.fn()
    const { container } = render(<ColorInput value="#537fe7" onChange={onChange} />)
    fireEvent.change(getHexInput(container), { target: { value: '#gggggg' } })
    expect(onChange).not.toHaveBeenCalled()
  })

  it('expands 3-digit hex to 6-digit', () => {
    const onChange = vi.fn()
    const { container } = render(<ColorInput value="#537fe7" onChange={onChange} />)
    fireEvent.change(getHexInput(container), { target: { value: '#abc' } })
    expect(onChange).toHaveBeenCalledWith('#aabbcc')
  })

  it('auto-adds # prefix when typing without it', () => {
    const onChange = vi.fn()
    const { container } = render(<ColorInput value="#537fe7" onChange={onChange} />)
    fireEvent.change(getHexInput(container), { target: { value: 'ff0000' } })
    expect(onChange).toHaveBeenCalledWith('#ff0000')
  })

  it('reverts hex text on blur when invalid', () => {
    const { container } = render(<ColorInput value="#537fe7" onChange={() => {}} />)
    const hex = getHexInput(container)
    fireEvent.change(hex, { target: { value: '#xyz' } })
    expect(hex.value).toBe('#xyz')
    fireEvent.blur(hex)
    expect(hex.value).toBe('#537fe7')
  })

  it('keeps valid hex text on blur', () => {
    const onChange = vi.fn()
    const { container } = render(<ColorInput value="#537fe7" onChange={onChange} />)
    const hex = getHexInput(container)
    fireEvent.change(hex, { target: { value: '#ff0000' } })
    fireEvent.blur(hex)
    expect(hex.value).toBe('#ff0000')
  })

  it('syncs hex text when value prop changes', () => {
    const { container, rerender } = render(<ColorInput value="#537fe7" onChange={() => {}} />)
    rerender(<ColorInput value="#00ff00" onChange={() => {}} />)
    expect(getHexInput(container).value).toBe('#00ff00')
  })

  it('calls onChange from native color picker', () => {
    const onChange = vi.fn()
    const { container } = render(<ColorInput value="#537fe7" onChange={onChange} />)
    fireEvent.change(getSwatchInput(container), { target: { value: '#ff0000' } })
    expect(onChange).toHaveBeenCalledWith('#ff0000')
  })

  it('six digits typed one by one without # are that color, in a parent that stores each change', () => {
    const stored: string[] = []
    function Parent() {
      const [color, setColor] = useState('#537fe7')
      return <ColorInput value={color} onChange={(c) => { stored.push(c); setColor(c) }} />
    }
    const { container } = render(<Parent />)
    const hex = getHexInput(container)
    fireEvent.focus(hex)
    fireEvent.change(hex, { target: { value: '' } })
    let typed = ''
    for (const ch of '3a7d44') {
      typed += ch
      fireEvent.change(hex, { target: { value: typed } })
      expect(hex.value).toBe(typed)
    }
    expect(stored.at(-1)).toBe('#3a7d44')
    fireEvent.blur(hex)
    expect(hex.value).toBe('#3a7d44')
    expect(getSwatchInput(container).value).toBe('#3a7d44')
  })

  it('three digits without # still expand, and show expanded once the field is left', () => {
    const onChange = vi.fn()
    const { container } = render(<ColorInput value="#537fe7" onChange={onChange} />)
    const hex = getHexInput(container)
    fireEvent.focus(hex)
    fireEvent.change(hex, { target: { value: 'ABC' } })
    expect(onChange).toHaveBeenCalledWith('#aabbcc')
    fireEvent.blur(hex)
    expect(hex.value).toBe('#aabbcc')
  })

  it('a new value from outside replaces the text while the field is not being typed in', () => {
    const { container, rerender } = render(<ColorInput value="#537fe7" onChange={() => {}} />)
    const hex = getHexInput(container)
    fireEvent.focus(hex)
    fireEvent.change(hex, { target: { value: '12' } })
    rerender(<ColorInput value="#00ff00" onChange={() => {}} />)
    expect(hex.value).toBe('12')
    fireEvent.blur(hex)
    expect(hex.value).toBe('#00ff00')
    rerender(<ColorInput value="#0000ff" onChange={() => {}} />)
    expect(hex.value).toBe('#0000ff')
  })

  it('normalizes hex to lowercase', () => {
    const onChange = vi.fn()
    const { container } = render(<ColorInput value="#537fe7" onChange={onChange} />)
    fireEvent.change(getHexInput(container), { target: { value: '#FF0000' } })
    expect(onChange).toHaveBeenCalledWith('#ff0000')
  })
})
