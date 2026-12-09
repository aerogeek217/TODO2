import { afterEach, describe, it, expect, vi } from 'vitest'
import { cleanup, render, screen, fireEvent } from '@testing-library/react'
import { EntityIconButton } from '../../../components/shared/EntityIconButton'
import { STATUS_GLYPH_CHOICES } from '../../../components/shared/icon-picker-choices'

afterEach(cleanup)

function renderButton(onPick = vi.fn()) {
  render(
    <EntityIconButton
      mark={<span data-testid="mark">M</span>}
      words="Circle icon"
      color="#7ec4bc"
      value={undefined}
      choices={STATUS_GLYPH_CHOICES}
      recent={[]}
      allowNone={false}
      label="Icon of “Waiting”"
      onPick={onPick}
    />,
  )
  return { onPick, button: screen.getByRole('button', { name: 'Icon: Circle icon. Change' }) }
}

describe('EntityIconButton', () => {
  it('draws the mark in the color, named and tooltipped by its words, closed', () => {
    const { button } = renderButton()
    expect(button).toContainElement(screen.getByTestId('mark'))
    expect(button.style.color).toBe('rgb(126, 196, 188)')
    expect(button.getAttribute('data-tooltip')).toBe('Circle icon')
    expect(button.getAttribute('aria-haspopup')).toBe('dialog')
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a click opens the icon picker with the given props; again closes it', () => {
    const { button } = renderButton()
    fireEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    const picker = screen.getByRole('dialog', { name: 'Icon of “Waiting”' })
    // allowNone={false}: no No icon at its foot.
    expect(screen.queryByRole('button', { name: 'No icon' })).toBeNull()
    expect(picker.querySelectorAll('[role="group"] button')).toHaveLength(STATUS_GLYPH_CHOICES.length)
    fireEvent.click(button)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a pick reaches onPick and closes the picker; Esc closes it too', () => {
    const { button, onPick } = renderButton()
    fireEvent.click(button)
    const first = STATUS_GLYPH_CHOICES[0]!
    fireEvent.click(screen.getByRole('button', { name: first.label }))
    expect(onPick).toHaveBeenCalledWith(first.value)
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(button)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(button.getAttribute('aria-expanded')).toBe('false')
  })
})
