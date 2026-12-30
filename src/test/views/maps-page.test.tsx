import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { MapsPage } from '../../views/MapsPage'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'

afterEach(cleanup)

describe('MapsPage', () => {
  it('stops the app’s shortcuts at its edge and takes the focus as it opens', () => {
    render(<MapsPage />)
    const page = screen.getByRole('region', { name: 'Maps' })
    expect(page).toHaveAttribute('data-shortcut-scope', 'none')
    expect(document.activeElement).toBe(page)
  })

  it('takes the focus back on a key pressed while the focus is nowhere', () => {
    render(<MapsPage />)
    const page = screen.getByRole('region', { name: 'Maps' })
    page.blur()
    expect(document.activeElement).toBe(document.body)
    fireEvent.keyDown(document.body, { key: 'e' })
    expect(document.activeElement).toBe(page)
  })

  it('with no map yet shows an empty state whose one action opens New map', () => {
    useMapsStore.setState({ loaded: true, maps: [], openMapId: null })
    render(<MapsPage />)
    expect(screen.getByText('No maps yet')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'New map' }))
    expect(useMapDialogsStore.getState().dialog).toEqual({ kind: 'new' })
  })

  it('draws the open map as its outline, Unsorted last', () => {
    const at = new Date('2026-12-07T10:00:00.000Z')
    useMapsStore.setState({
      loaded: true,
      openMapId: 3,
      maps: [{
        id: 3, name: 'Plan', sortOrder: 0, view: 'outline', links: [], createdAt: at, modifiedAt: at,
        nodes: [
          { id: 'p', parentId: null, order: 0, role: 'part', text: 'The idea', at: { x: 0, y: 0 } },
          { id: 'i', parentId: 'p', order: 0, role: 'item', text: 'Who signs?' },
          { id: 'u', parentId: null, order: 1, role: 'item', text: 'Stray' },
        ],
      }],
    })
    const { container } = render(<MapsPage />)
    const fields = [...container.querySelectorAll<HTMLTextAreaElement>('[data-outline-field]')].map((f) => f.value)
    // Unsorted ends with its blank New item line.
    expect(fields).toEqual(['The idea', 'Who signs?', 'Stray', ''])
    expect(screen.getByText('Unsorted')).toBeInTheDocument()
  })

  it('draws a map whose drawing is the canvas as boxes, notes and the Unsorted strip', () => {
    const at = new Date('2026-12-07T10:00:00.000Z')
    useMapsStore.setState({
      loaded: true,
      openMapId: 3,
      maps: [{
        id: 3, name: 'Plan', sortOrder: 0, view: 'canvas', links: [], createdAt: at, modifiedAt: at,
        nodes: [
          { id: 'p', parentId: null, order: 0, role: 'part', text: 'The idea', at: { x: 0, y: 0 } },
          { id: 'i', parentId: 'p', order: 0, role: 'item', text: 'Who signs?' },
          { id: 'n', parentId: null, order: 1, role: 'item', text: 'A note', at: { x: 400, y: 0 } },
          { id: 'u', parentId: null, order: 2, role: 'item', text: 'Stray' },
        ],
      }],
    })
    const { container } = render(<MapsPage />)
    expect(container.querySelector('[data-map-outline]')).toBeNull()
    expect(container.querySelector('[data-canvas-box="p"]')).toHaveTextContent('The ideaWho signs?')
    expect(container.querySelector('[data-canvas-note="n"]')).toHaveTextContent('A note')
    expect(container.querySelector('[data-canvas-unsorted]')).toHaveTextContent('Stray')
    expect(screen.getByRole('button', { name: 'Zoom 100%' })).toBeInTheDocument()
  })

  it('leaves the focus alone while a modal is open', () => {
    const modal = document.createElement('div')
    modal.setAttribute('data-shortcut-scope', 'modal')
    document.body.appendChild(modal)
    try {
      render(<MapsPage />)
      expect(document.activeElement).toBe(document.body)
      fireEvent.keyDown(document.body, { key: 'e' })
      expect(document.activeElement).toBe(document.body)
    } finally {
      modal.remove()
    }
  })
})
