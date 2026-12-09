import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import { Sidebar } from '../../../components/layout/Sidebar'
import { useUIStore } from '../../../stores/ui-store'

/** The route shown, as text. */
function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>
}
const where = () => screen.getByTestId('where').textContent

function renderRail(at = '/') {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <Sidebar />
      <Where />
    </MemoryRouter>,
  )
}

afterEach(cleanup)

describe('Sidebar', () => {
  it('Tasks and Maps pick the space: the one shown is marked, a click on the other goes there', () => {
    renderRail('/')
    const rail = screen.getByRole('navigation', { name: 'Spaces' })
    const tasks = within(rail).getByRole('button', { name: 'Tasks' })
    const maps = within(rail).getByRole('button', { name: 'Maps' })
    expect(tasks).toHaveAttribute('aria-current', 'page')
    expect(maps).not.toHaveAttribute('aria-current')
    expect(maps).toHaveAttribute('data-tooltip', 'Maps')
    fireEvent.click(maps)
    expect(where()).toBe('/maps')
    expect(maps).toHaveAttribute('aria-current', 'page')
    fireEvent.click(tasks)
    expect(where()).toBe('/')
  })

  it('the gear at its foot opens Settings, without leaving the route', () => {
    renderRail('/maps')
    const gear = screen.getByRole('button', { name: 'Settings' })
    expect(gear).toHaveAttribute('data-tooltip', 'Settings')
    expect(gear).toHaveAttribute('data-tooltip-shortcut', 'G then S')
    fireEvent.click(gear)
    expect(useUIStore.getState().settingsOpen).toBe(true)
    expect(where()).toBe('/maps')
  })

  it('the storage status sits above the gear, its words in its tooltip and name, its popover beside it', () => {
    renderRail()
    const pill = screen.getByTestId('storage-pill')
    expect(pill.compareDocumentPosition(screen.getByRole('button', { name: 'Settings' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(pill).toHaveAttribute('data-tooltip')
    expect(pill.getAttribute('aria-label')).toBeTruthy()
    fireEvent.click(pill)
    expect(screen.getByTestId('storage-popover')).toBeInTheDocument()
  })
})
