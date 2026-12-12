import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, act, within, waitFor } from '@testing-library/react'
import { SettingsModal } from '../../components/settings/SettingsModal'
import { useUIStore } from '../../stores/ui-store'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useUndoStore } from '../../stores/undo-store'
import { db } from '../../data/database'
import { settleModuleWork } from '../../utils/module-reset'
import { MAP_STARTER_KINDS } from '../../models/maps/map-kind'
import { resetDb } from '../helpers'

/**
 * Settings › Maps: the kinds editor, drawn and handled as the status editor
 * is — rows, a name edited in place, the glyph and color, add, reorder,
 * Remove (asked first, one undo step that clears the kind from its items).
 */

const T0 = new Date('2026-12-01T09:00:00.000Z')

beforeEach(async () => {
  await resetDb()
  localStorage.clear()
})

afterEach(cleanup)

async function openMapsSection(): Promise<HTMLElement> {
  render(<SettingsModal />)
  act(() => useUIStore.getState().openSettings('maps'))
  const list = await screen.findByRole('list', { name: 'Types' })
  await waitFor(() => expect(within(list).getAllByRole('listitem').length).toBeGreaterThan(0))
  return list
}

const rowNames = (list: HTMLElement) => within(list).getAllByRole('listitem').map((li) => li.textContent)

describe('Settings › Maps', () => {
  it('lists the kinds in order, under the section’s heading', async () => {
    const list = await openMapsSection()
    expect(screen.getByRole('dialog', { name: 'Settings' }).querySelector('h2')?.textContent).toBe('Maps')
    expect(rowNames(list)).toEqual(MAP_STARTER_KINDS.map((k) => k.name))
  })

  it('adds a kind with its glyph and color, and renames one in place', async () => {
    const list = await openMapsSection()
    fireEvent.click(screen.getByRole('button', { name: '+ Add Type' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Type name' }), { target: { value: 'Assumption' } })
    fireEvent.click(screen.getByRole('button', { name: /^Icon: Idea/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Question' }))
    fireEvent.click(screen.getByRole('radio', { name: /green/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(rowNames(list).at(-1)).toBe('Assumption'))
    const added = useMapsStore.getState().kinds.at(-1)
    expect(added).toMatchObject({ name: 'Assumption', icon: 'question' })
    expect(added?.color).not.toBe('#537FE7')

    fireEvent.click(within(list).getByText('Risk'))
    const field = screen.getByRole('textbox', { name: 'Type name' })
    fireEvent.change(field, { target: { value: 'Threat' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    await waitFor(() => expect(rowNames(list)).toContain('Threat'))
    await settleModuleWork()
    expect((await db.mapKinds.toArray()).map((k) => k.name)).toContain('Threat')
  })

  it('a kind’s icon is picked with the app’s icon picker: an app line icon, then an emoji over its glyph', async () => {
    const list = await openMapsSection()
    fireEvent.click(within(list).getByText('For'))
    fireEvent.click(screen.getByRole('button', { name: 'Icon: For icon. Change' }))
    const picker = screen.getByRole('dialog', { name: 'Icon of “For”' })
    expect(within(picker).getByRole('button', { name: 'For' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(picker).queryByRole('button', { name: 'No icon' })).toBeNull()
    fireEvent.click(within(picker).getByRole('button', { name: 'Flag' }))
    expect(screen.getByRole('button', { name: 'Icon: Flag icon. Change' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(useMapsStore.getState().kinds.find((k) => k.name === 'For')).toMatchObject({ icon: 'for', lineIcon: 'flag' }))

    // The store updates before the editor has finished saving and restored its row.
    fireEvent.click(await within(list).findByText('For'))
    fireEvent.click(screen.getByRole('button', { name: 'Icon: Flag icon. Change' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Icon of “For”' })).getByRole('tab', { name: 'Emoji' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Emoji' }), { target: { value: '🔥' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(useMapsStore.getState().kinds.find((k) => k.name === 'For')).toMatchObject({ icon: 'for', emoji: '🔥' }))
    await settleModuleWork()
    const stored = (await db.mapKinds.toArray()).find((k) => k.name === 'For')
    expect(stored).toMatchObject({ icon: 'for', emoji: '🔥' })
    expect(stored).not.toHaveProperty('lineIcon')
  })

  it('refuses another kind’s name, and Esc leaves the edit with Settings open', async () => {
    const list = await openMapsSection()
    fireEvent.click(within(list).getByText('Risk'))
    const field = screen.getByRole('textbox', { name: 'Type name' })
    fireEvent.change(field, { target: { value: 'idea' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(await screen.findByText('A type named "idea" already exists')).toBeInTheDocument()
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(screen.queryByRole('textbox', { name: 'Type name' })).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeInTheDocument()
  })

  it('Remove asks first, naming the items that have the kind; it leaves them, and its undo gives both back', async () => {
    // First use (the starters), then a map whose item has Risk.
    await useMapsStore.getState().load()
    const risk = useMapsStore.getState().kinds.find((k) => k.name === 'Risk')!
    await db.maps.add({
      id: 1, name: 'Plan', sortOrder: 0, view: 'outline', links: [], createdAt: T0, modifiedAt: T0,
      nodes: [{ id: 'a', parentId: null, order: 0, role: 'item', text: 'Late', kindId: risk.id }],
    })
    await useMapsStore.getState().load()
    const list = await openMapsSection()
    fireEvent.click(within(list).getByRole('button', { name: 'Remove Risk' }))
    const confirm = screen.getByRole('dialog', { name: 'Remove type' })
    expect(confirm).toHaveTextContent('Remove Risk? On 1 item.')
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(rowNames(list)).not.toContain('Risk'))
    await settleModuleWork()
    expect((await db.maps.get(1))?.nodes[0]?.kindId).toBeUndefined()
    expect(useUndoStore.getState().undoStack.at(-1)?.description).toBe('Removed type “Risk”')
    await act(() => useUndoStore.getState().undo())
    await waitFor(() => expect(rowNames(list)).toContain('Risk'))
    await settleModuleWork()
    expect((await db.maps.get(1))?.nodes[0]?.kindId).toBe(risk.id)
  })

  it('with every kind removed and a map there, shows the empty list', async () => {
    await db.maps.add({ id: 1, name: 'Plan', sortOrder: 0, view: 'outline', links: [], nodes: [], createdAt: T0, modifiedAt: T0 })
    render(<SettingsModal />)
    act(() => useUIStore.getState().openSettings('maps'))
    expect(await screen.findByText('No types yet')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '+ Add Type' })).toBeInTheDocument()
  })
})
