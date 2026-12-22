import { describe, expect, it } from 'vitest'
import { runMapUndo } from '../../hooks/maps/map-undo-keys'
import { useUndoStore } from '../../stores/undo-store'

describe('runMapUndo', () => {
  it('a second press made while the first is still being written waits for it, and is not lost', async () => {
    const ran: string[] = []
    let written = () => {}
    const writing = new Promise<void>((resolve) => { written = resolve })
    const { push } = useUndoStore.getState()
    push({ description: 'First', undo: () => { ran.push('undo first') }, redo: () => {} })
    push({
      description: 'Second',
      undo: () => { ran.push('undo second'); return writing },
      redo: () => { ran.push('redo second') },
    })

    const presses = [runMapUndo('undo'), runMapUndo('undo'), runMapUndo('redo')]
    // The first runs at once.
    expect(ran).toEqual(['undo second'])
    written()
    await Promise.all(presses)
    expect(ran).toEqual(['undo second', 'undo first'])
    expect(useUndoStore.getState().undoStack.map((e) => e.description)).toEqual(['First'])
  })
})
