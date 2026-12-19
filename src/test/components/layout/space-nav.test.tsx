import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import { SpaceGear, SpaceNav } from '../../../components/layout/SpaceNav'
import { usePurgeNoticeStore } from '../../../stores/purge-notice-store'
import { useSettingsStore } from '../../../stores/settings-store'
import { useUIStore } from '../../../stores/ui-store'

/** The route shown, as text. */
function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>
}
const where = () => screen.getByTestId('where').textContent

function renderGroup(at = '/') {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <SpaceNav />
      <SpaceGear />
      <Where />
    </MemoryRouter>,
  )
}

afterEach(cleanup)

describe('SpaceNav and SpaceGear: the spaces at the start of a top row, the gear at its end', () => {
  it('Tasks and Maps pick the space: the one shown is marked, a click on the other goes there', () => {
    renderGroup('/')
    const group = screen.getByRole('navigation', { name: 'Spaces' })
    const tasks = within(group).getByRole('button', { name: 'Tasks' })
    const maps = within(group).getByRole('button', { name: 'Maps' })
    expect(tasks).toHaveAttribute('aria-current', 'page')
    expect(maps).not.toHaveAttribute('aria-current')
    expect(tasks).toHaveAttribute('data-tooltip', 'Tasks')
    expect(maps).toHaveAttribute('data-tooltip', 'Maps')
    fireEvent.click(maps)
    expect(where()).toBe('/maps')
    expect(maps).toHaveAttribute('aria-current', 'page')
    expect(tasks).not.toHaveAttribute('aria-current')
    fireEvent.click(tasks)
    expect(where()).toBe('/')
  })

  it('holds Tasks and Maps, then a rule no screen reader hears; the gear is not in it', () => {
    renderGroup()
    const group = screen.getByRole('navigation', { name: 'Spaces' })
    expect(within(group).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Tasks', 'Maps'])
    expect(within(group).queryByTestId('settings-button')).toBeNull()
    const rule = group.lastElementChild
    expect(rule?.tagName).toBe('SPAN')
    expect(rule).toHaveAttribute('aria-hidden', 'true')
  })

  it('the Tasks icon is a task’s square with a check, not a circle; Maps is branches; the icons are 18px', () => {
    renderGroup()
    const icon = screen.getByRole('button', { name: 'Tasks' }).querySelector('svg')
    expect(icon).toHaveAttribute('width', '18')
    expect(icon).toHaveAttribute('viewBox', '0 0 16 16')
    const square = icon?.querySelector('rect')
    expect(square).toHaveAttribute('width', '11')
    expect(square).toHaveAttribute('height', '11')
    expect(square).toHaveAttribute('rx', '3.1')
    expect(icon?.querySelector('circle')).toBeNull()
    expect(icon?.querySelectorAll('path')).toHaveLength(1)
    // Branches: one point leading to two.
    const maps = screen.getByRole('button', { name: 'Maps' }).querySelector('svg')
    expect(maps?.querySelectorAll('circle')).toHaveLength(3)
    for (const name of ['Maps', 'Settings']) {
      expect(screen.getByRole('button', { name }).querySelector('svg')).toHaveAttribute('width', '18')
    }
  })

  it('the gear opens Settings, without leaving the route', () => {
    renderGroup('/maps')
    const gear = screen.getByRole('button', { name: 'Settings' })
    expect(gear).toHaveAttribute('data-tooltip', 'Settings')
    expect(gear).toHaveAttribute('data-tooltip-shortcut', 'G then S')
    fireEvent.click(gear)
    expect(useUIStore.getState().settingsOpen).toBe(true)
    expect(where()).toBe('/maps')
  })

  it('the gear carries the storage status: marked, its click opens the status under it and not Settings', () => {
    useSettingsStore.setState({ completedRetentionDays: 30 })
    usePurgeNoticeStore.setState({ count: 4 })
    renderGroup()
    const gear = screen.getByTestId('settings-button')
    expect(within(gear).getByTestId('settings-mark')).toHaveAttribute('data-tone', 'notice')
    expect(gear).toHaveAttribute('data-tooltip', '4 old completed')
    fireEvent.click(gear)
    expect(screen.getByTestId('storage-popover')).toBeInTheDocument()
    expect(useUIStore.getState().settingsOpen).toBe(false)
    expect(where()).toBe('/')
  })
})
