import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { db } from '../../data/database'
import { useFileOpsStore } from '../../stores/file-ops-store'
import { cleanupCurrentAudit, replaceData } from '../../services/replace-data'
import { DataIntegritySection } from '../../components/settings/sections/DataIntegritySection'
import { makeTodo, resetDb } from '../helpers'

beforeEach(async () => {
  await resetDb()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/** An orphaned person join (task 999 is missing), scanned into the report on show. */
async function scanOrphan(): Promise<number> {
  const personId = await db.people.add({ name: 'Ann', initials: 'A' }) as number
  const joinId = await db.todoPeople.add({ todoId: 999, personId }) as number
  await useFileOpsStore.getState().runAudit()
  expect(useFileOpsStore.getState().auditReport?.issues.map((i) => i.ids)).toEqual([[joinId]])
  return personId
}

describe('an audit report on show when the data changes', () => {
  it.each(['import', 'backup-restore', 'append-import'] as const)('a %s clears it', async (source) => {
    await scanOrphan()
    await replaceData(source, { backup: 'best-effort', write: async () => {} })
    expect(useFileOpsStore.getState().auditReport).toBeNull()
  })

  it('Clean Up re-audits first: rows that became valid are kept, nothing is backed up, the fresh report shows', async () => {
    await scanOrphan()
    // The data under the report changes: the join's task now exists.
    await db.todos.add(makeTodo({ id: 999 }))

    expect(await cleanupCurrentAudit()).toEqual({ status: 'changed', remaining: 0 })
    expect(await db.todoPeople.count()).toBe(1)
    expect(await db.backups.count()).toBe(0)
    expect(useFileOpsStore.getState().auditReport?.totalOrphans).toBe(0)
  })

  it('Clean Up with different issues now cleans nothing and shows them, with a note', async () => {
    const personId = await scanOrphan()
    await db.todoPeople.add({ todoId: 998, personId })
    render(<DataIntegritySection />)

    fireEvent.click(screen.getByRole('button', { name: 'Clean Up 1 Issue' }))

    expect(await screen.findByText('The data changed since this audit. Check the new report, then clean up.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Clean Up 2 Issues' })).toBeTruthy()
    expect(await db.todoPeople.count()).toBe(2)
  })

  it('Clean Up that can’t be saved says so: nothing changed, and the report stays', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await scanOrphan()
    const full = () => { throw new Error('disk full') }
    db.todoPeople.hook('deleting').subscribe(full)
    render(<DataIntegritySection />)

    fireEvent.click(screen.getByRole('button', { name: 'Clean Up 1 Issue' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('The cleanup failed, so nothing changed. Browser storage may be full.')
    db.todoPeople.hook('deleting').unsubscribe(full)
    expect(await db.todoPeople.count()).toBe(1)
    expect(screen.getByRole('button', { name: 'Clean Up 1 Issue' })).toBeTruthy()
  })

  it('Clean Up of an unchanged report still cleans', async () => {
    await scanOrphan()
    expect(await cleanupCurrentAudit()).toEqual({ status: 'done', cleaned: 1, noBackup: false })
    expect(await db.todoPeople.count()).toBe(0)
  })
})
