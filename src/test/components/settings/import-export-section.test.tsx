import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react'

// No File System Access API (the download fallback) unless a test sets a save picker.
const picker = vi.hoisted(() => ({ save: null as null | ((opts: unknown) => Promise<unknown>) }))
vi.mock('../../../utils/file-picker', () => ({
  getSaveFilePicker: () => picker.save,
  getOpenFilePicker: () => null,
}))

import { ImportExportSection } from '../../../components/settings/sections/ImportExportSection'
import { CURRENT_DB_VERSION, db } from '../../../data/database'
import { SCHEMA_VERSION_KEY } from '../../../data/file-version'
import { useBackupStatusStore } from '../../../stores/backup-status-store'
import { makeTodo } from '../../helpers'

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  URL.createObjectURL = vi.fn(() => 'blob:mock')
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  picker.save = null
})

async function clickExport() {
  render(<ImportExportSection />)
  fireEvent.click(await screen.findByRole('button', { name: 'Export JSON' }))
}

describe('Settings → Import / Export — Export JSON self-check', () => {
  it('saves the file and shows a persistent warning naming the bad row', async () => {
    await db.todos.add(makeTodo({ id: 1 }))
    await db.todos.add(makeTodo({ id: 2, title: '' }))

    await clickExport()

    const warning = await screen.findByTestId('export-self-check-warning')
    expect(warning).toHaveTextContent('would not import back')
    expect(warning).toHaveTextContent('Invalid "todos" record at index 1')
    expect(warning).toHaveTextContent('bad field "title"')
    // The file was still produced.
    expect(URL.createObjectURL).toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByTestId('export-self-check-warning')).toBeNull()
  })

  it('shows no warning for a clean export', async () => {
    await db.todos.add(makeTodo({ id: 1 }))

    await clickExport()

    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled())
    expect(screen.queryByTestId('export-self-check-warning')).toBeNull()
  })
})

describe('Settings → Import / Export — the Markdown file’s name', () => {
  it('is today’s local day, late in the evening too', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 9, 21, 23, 45))
    try {
      render(<ImportExportSection />)
      fireEvent.click(await screen.findByRole('button', { name: 'Export Markdown' }))
      expect(await screen.findByText('Downloaded todos-2026-10-21.md — check your Downloads folder.')).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('Settings → Import / Export — what an export says', () => {
  const pickerSaving = () => {
    picker.save = async () => ({ createWritable: async () => ({ write: async () => {}, close: async () => {} }) })
  }
  const pickerCancelled = () => {
    const cancel = vi.fn(async () => { throw Object.assign(new Error('cancel'), { name: 'AbortError' }) })
    picker.save = cancel
    return cancel
  }

  for (const [button, savedText, fileName] of [
    ['Export JSON', 'Exported!', /^todo2-backup-.+\.json$/],
    ['Export Markdown', 'Markdown exported!', /^todos-\d{4}-\d{2}-\d{2}\.md$/],
  ] as const) {
    it(`${button}: a plain download names the file and points to the Downloads folder`, async () => {
      render(<ImportExportSection />)
      fireEvent.click(await screen.findByRole('button', { name: button }))
      const message = await screen.findByText(/^Downloaded .+ — check your Downloads folder\.$/)
      const name = /^Downloaded (.+) — check/.exec(message.textContent ?? '')?.[1] ?? ''
      expect(name).toMatch(fileName)
      expect(screen.queryByText(savedText)).toBeNull()
    })

    it(`${button}: saved through the save dialog says "${savedText}"`, async () => {
      pickerSaving()
      render(<ImportExportSection />)
      fireEvent.click(await screen.findByRole('button', { name: button }))
      expect(await screen.findByText(savedText)).toBeTruthy()
      expect(screen.queryByText(/Downloaded/)).toBeNull()
      expect(URL.createObjectURL).not.toHaveBeenCalled()
    })

    it(`${button}: an export that fails says so`, async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      vi.mocked(URL.createObjectURL).mockImplementation(() => { throw new Error('Out of memory') })
      render(<ImportExportSection />)
      fireEvent.click(await screen.findByRole('button', { name: button }))
      expect(await screen.findByText('Export failed — Out of memory')).toBeTruthy()
      expect(screen.queryByText(savedText)).toBeNull()
    })

    it(`${button}: cancelling the save dialog says nothing`, async () => {
      const cancel = pickerCancelled()
      render(<ImportExportSection />)
      fireEvent.click(await screen.findByRole('button', { name: button }))
      await waitFor(() => expect(cancel).toHaveBeenCalled())
      await act(async () => {})
      expect(URL.createObjectURL).not.toHaveBeenCalled()
      expect(screen.queryByText(savedText)).toBeNull()
      expect(screen.queryByText(/Downloaded/)).toBeNull()
    })
  }
})

describe('Settings → Import / Export — Import JSON confirmation, record counts, and sticky errors', () => {
  it('previews record counts in a confirm dialog, cancels cleanly, and reports imported counts on confirm', async () => {
    await db.todos.add(makeTodo({ id: 1, title: 'Existing task' }))
    const payload = JSON.stringify({
      [SCHEMA_VERSION_KEY]: CURRENT_DB_VERSION,
      todos: [
        makeTodo({ id: 10, uid: 'u-10', title: 'Imported one' }),
        makeTodo({ id: 11, uid: 'u-11', title: 'Imported two' }),
      ],
      settings: [],
      layouts: [],
      listDefinitions: [],
    })
    render(<ImportExportSection />)
    const input = screen.getByTestId('import-json-input') as HTMLInputElement
    const file = new File([payload], 'my-backup.json', { type: 'application/json' })
    fireEvent.change(input, { target: { files: [file] } })

    const confirm = await screen.findByRole('dialog', { name: 'Import backup?' })
    expect(confirm).toHaveTextContent('my-backup.json')
    expect(confirm).toHaveTextContent('2 tasks, 0 layouts, 0 lists, 0 people, 0 tags')

    // Cancel preserves existing DB.
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByText('Import cancelled — nothing changed.')).toBeInTheDocument()
    expect((await db.todos.toArray()).map((t) => t.title)).toEqual(['Existing task'])

    // Confirm replaces DB and records export/import freshness.
    fireEvent.change(input, { target: { files: [file] } })
    await screen.findByRole('dialog', { name: 'Import backup?' })
    fireEvent.click(screen.getByRole('button', { name: 'Replace & Import' }))

    expect(await screen.findByText('Imported 2 tasks, 0 layouts, 0 lists.')).toBeInTheDocument()
    expect((await db.todos.toArray()).map((t) => t.title).sort()).toEqual(['Imported one', 'Imported two'])
    expect(useBackupStatusStore.getState().lastExportedAt).not.toBeNull()
  })

  it('shows a persistent dismissible alert when the imported file is invalid JSON', async () => {
    render(<ImportExportSection />)
    const input = screen.getByTestId('import-json-input') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['{bad json'], 'broken.json', { type: 'application/json' })] } })

    const alert = await screen.findByTestId('import-error')
    expect(alert).toHaveAttribute('role', 'alert')
    expect(alert).toHaveTextContent(/Import failed — File contains invalid JSON/)
    expect(screen.queryByRole('dialog', { name: 'Import backup?' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByTestId('import-error')).toBeNull()
  })

  it('updates lastExportedAt and displays persistence status on Export JSON', async () => {
    useBackupStatusStore.setState({ storagePersisted: true })
    render(<ImportExportSection />)
    expect(screen.getByTestId('import-export-status')).toHaveTextContent('Last JSON backup: never in this browser · Browser storage: Persistent')
    fireEvent.click(screen.getByRole('button', { name: 'Export JSON' }))
    await waitFor(() => expect(useBackupStatusStore.getState().lastExportedAt).not.toBeNull())
    expect(screen.getByTestId('import-export-status')).toHaveTextContent('Last JSON backup: just now')
  })
})
