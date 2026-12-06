import { describe, expect, it } from 'vitest'
import { STATUS_UPDATE_TEXT_MAX, type PersistedTodoItem } from '../../../models'
import {
  diffCheckinReply,
  diffNotes,
  notesLineKey,
  notesPreviewLines,
  type NotesDiffLine,
  type CheckinChange,
  type CheckinReplyDiff,
} from '../../../services/checkin-reply/diff'
import type { ParsedCheckinReply } from '../../../services/checkin-reply/parse'
import { checkinSampleStatusUpdates, checkinSampleTasks } from '../../fixtures/checkin-replies/sample-tasks'
import { editHtml, editPlain, parse, sampleEmail } from './helpers'
import { expectWithin } from '../../timing'

function changesOf(diff: CheckinReplyDiff, ref: string): CheckinChange[] {
  const task = diff.tasks.find((t) => t.ref === ref)
  if (!task) throw new Error(`no task ${ref}`)
  return task.changes
}

function notesChange(diff: CheckinReplyDiff, ref: string) {
  const change = changesOf(diff, ref).find((c) => c.field === 'notes')
  if (!change || change.field !== 'notes') throw new Error(`no notes change for ${ref}`)
  return change
}

function reply(blocks: ParsedCheckinReply['blocks'], extra: Partial<ParsedCheckinReply> = {}): ParsedCheckinReply {
  return { blocks, source: 'plain', orphanUpdates: 0, sentDate: '2026-10-12', personName: 'Marcus Chen', ...extra }
}

describe('diffCheckinReply — an unedited reply', () => {
  it.each(['html', 'plain'] as const)('%s: proposes nothing (formatting round trip included)', (flavour) => {
    const email = sampleEmail()
    const parsed = parse(flavour === 'html' ? { html: email.html, plain: email.plain } : { plain: email.plain })
    const diff = diffCheckinReply(parsed, { todos: checkinSampleTasks(), statusUpdatesByTodo: checkinSampleStatusUpdates() })
    expect(diff.tasks).toHaveLength(4)
    expect(diff.changeCount).toBe(0)
    expect(diff.unmatched).toEqual([])
    expect(diff).toMatchObject({ personName: 'Marcus Chen', sentDate: '2026-10-12', blockCount: 4 })
  })

  it('proposes nothing for notes with headings, bullets, checkboxes, links and blank lines', () => {
    const notes = '## PLAN\n\nIntro with *emphasis* and `code`.\n\n* star bullet\n- [x] done item\n- [ ] open item\n- see [the doc](https://example.com/a?b=1&c=2)\n\n1. numbered line'
    const todos = checkinSampleTasks().map((t) => (t.id === 3 ? { ...t, notes } : t))
    const email = sampleEmail(todos)
    for (const input of [{ html: email.html, plain: email.plain }, { plain: email.plain }]) {
      expect(diffCheckinReply(parse(input), { todos, statusUpdatesByTodo: checkinSampleStatusUpdates() }).changeCount).toBe(0)
    }
  })
})

describe('Completed', () => {
  it('a marked box completes an open task; an empty box proposes nothing', () => {
    const plain = editPlain(sampleEmail().plain, 'b71e05d9', 'Completed:', ['Completed: [x]'])
    const diff = diffCheckinReply(parse({ plain }), { todos: checkinSampleTasks(), statusUpdatesByTodo: checkinSampleStatusUpdates() })
    expect(changesOf(diff, 'b71e05d9')).toEqual([{ field: 'completed', defaultSelected: true }])
    expect(changesOf(diff, '0c4d8e17')).toEqual([])
  })

  it('never reopens: a task already completed in the app is listed with no changes', () => {
    const todos = checkinSampleTasks().map((t) => (t.id === 2 ? { ...t, isCompleted: true, completedAt: new Date(2026, 9, 12, 15) } : t))
    let plain = editPlain(sampleEmail().plain, 'b71e05d9', 'Completed:', ['Completed: [ ]'])
    plain = editPlain(plain, 'b71e05d9', 'Status:', ['Status: 90%'])
    const diff = diffCheckinReply(parse({ plain }), { todos, statusUpdatesByTodo: checkinSampleStatusUpdates() })
    const task = diff.tasks.find((t) => t.ref === 'b71e05d9')
    expect(task).toMatchObject({ alreadyCompleted: true, changes: [] })
  })
})

describe('Status (a new status update)', () => {
  const todos = checkinSampleTasks()
  /**
   * The reply's Status value (as parsed) against task 1's newest status
   * update (`current` in place of the sample's text; `null`: none).
   */
  const statusOf = (value: string, current?: string | null) => {
    const updates = checkinSampleStatusUpdates()
    const first = updates.get(1)?.[0]
    if (current === null) updates.delete(1)
    else if (current !== undefined && first) updates.set(1, [{ ...first, text: current }])
    const diff = diffCheckinReply(reply([{ ref: '0c4d8e17', statusUpdate: value }]), { todos, statusUpdatesByTodo: updates })
    return changesOf(diff, '0c4d8e17')
  }

  it('a new text is a new status update, shown over the newest now', () => {
    expect(statusOf('section 4 done')).toEqual([{
      field: 'statusUpdate',
      text: 'section 4 done',
      newest: { date: new Date(2026, 9, 10), text: 'half done' },
      defaultSelected: true,
    }])
  })

  it('a task without status updates: the change has no newest', () => {
    expect(statusOf('first word', null)).toEqual([{ field: 'statusUpdate', text: 'first word', defaultSelected: true }])
  })

  it('the newest’s text (whitespace aside) is no change', () => {
    expect(statusOf('  half   done ')).toEqual([])
    expect(statusOf('half done', 'half\ndone')).toEqual([])
  })

  it('an empty value proposes nothing (a reply never removes an entry)', () => {
    expect(statusOf('')).toEqual([])
    expect(statusOf(' ')).toEqual([])
    expect(statusOf('', null)).toEqual([])
  })

  it('is one line, capped like an entry', () => {
    const [change] = statusOf(`${'a'.repeat(STATUS_UPDATE_TEXT_MAX)}\nmore`)
    expect(change).toMatchObject({ field: 'statusUpdate', text: 'a'.repeat(STATUS_UPDATE_TEXT_MAX) })
    const [multi] = statusOf('line one\n  line two')
    expect(multi).toMatchObject({ text: 'line one line two' })
  })

  it.each(['html', 'plain'] as const)('%s: the email’s (MM/DD) kept, removed or retyped is no change; new text after it is', (flavour) => {
    const email = sampleEmail()
    const edit = (cell: string) => (flavour === 'html'
      ? parse({ html: editHtml(email.html, '0c4d8e17', 'Status:', cell), plain: '' })
      : parse({ plain: editPlain(email.plain, '0c4d8e17', 'Status:', [`Status: ${cell}`]) }))
    const diffOf = (cell: string) => changesOf(diffCheckinReply(edit(cell), { todos, statusUpdatesByTodo: checkinSampleStatusUpdates() }), '0c4d8e17')
    expect(diffOf('(10/10) half done')).toEqual([])
    expect(diffOf('half done')).toEqual([])
    expect(diffOf('( 10/10 )  half done')).toEqual([])
    expect(diffOf('(10/10)')).toEqual([])
    expect(diffOf('(10/10) section 4 done')).toMatchObject([{ field: 'statusUpdate', text: 'section 4 done' }])
    expect(diffOf('(10/10/2026) section 4 done')).toMatchObject([{ field: 'statusUpdate', text: 'section 4 done' }])
  })

  it.each(['html', 'plain'] as const)('%s: a leading date that isn’t the one the email printed is the reply’s own text', (flavour) => {
    const email = sampleEmail()
    const edit = (cell: string) => (flavour === 'html'
      ? parse({ html: editHtml(email.html, '0c4d8e17', 'Status:', cell), plain: '' })
      : parse({ plain: editPlain(email.plain, '0c4d8e17', 'Status:', [`Status: ${cell}`]) }))
    const diffOf = (cell: string, updates = checkinSampleStatusUpdates()) => changesOf(diffCheckinReply(edit(cell), { todos, statusUpdatesByTodo: updates }), '0c4d8e17')
    expect(diffOf('(3/4) modules done')).toMatchObject([{ field: 'statusUpdate', text: '(3/4) modules done' }])
    // With no status update the email printed no date.
    const none = checkinSampleStatusUpdates()
    none.delete(1)
    expect(diffOf('(10/10) modules done', none)).toMatchObject([{ field: 'statusUpdate', text: '(10/10) modules done' }])
  })
})

describe('Notes', () => {
  const runbook = checkinSampleTasks()[2]?.notes ?? ''

  it('one edited line in formatted notes: the other lines keep their Markdown', () => {
    const email = sampleEmail()
    const html = editHtml(email.html, '3f9a1c42', 'Notes:', [
      '<p class="MsoNormal">Cover the cutover sequence, rollback steps and who is on call.<o:p></o:p></p>',
      '<ul type="disc"><li class="MsoListParagraph" style="mso-list:l0 level1 lfo1">Link the existing <b><span>DB checklist</span></b><o:p></o:p></li>',
      '<li class="MsoListParagraph">Ask Nina about the <a href="https://example.com/runbook"><span style="color:#0563C1">rollback window</span></a> by Friday<o:p></o:p></li>',
      '<li class="MsoListParagraph"><span style="font-family:\'Segoe UI Symbol\'">☐</span> Dry run on staging<o:p></o:p></li></ul>',
    ].join(''))
    const change = notesChange(diffCheckinReply(parse({ html, plain: '' }), { todos: checkinSampleTasks(), statusUpdatesByTodo: checkinSampleStatusUpdates() }), '3f9a1c42')
    expect(change.to).toBe([
      'Cover the cutover sequence, rollback steps and who is on call.',
      '- Link the existing **DB checklist**',
      '- Ask Nina about the [rollback window](https://example.com/runbook) by Friday',
      '- [ ] Dry run on staging',
    ].join('\n'))
    expect(change.lines).toEqual([
      { op: '=', text: 'Cover the cutover sequence, rollback steps and who is on call.' },
      { op: '=', text: '- Link the existing **DB checklist**' },
      { op: '-', text: '- Ask Nina about the [rollback window](https://example.com/runbook)' },
      { op: '+', text: '- Ask Nina about the [rollback window](https://example.com/runbook) by Friday' },
      { op: '=', text: '- [ ] Dry run on staging' },
    ])
    expect(change).toMatchObject({ from: runbook, emptied: false, defaultSelected: true })
  })

  it('keeps blank lines between kept lines and adds new lines where they were typed', () => {
    const change = diffNotes('First para.\n\nSecond para.\nThird.', ['First para.', 'Inserted.', 'Second para.', 'Third.'])
    expect(change?.to).toBe('First para.\nInserted.\n\nSecond para.\nThird.')
    expect(change?.lines.map((l) => l.op)).toEqual(['=', '+', '=', '='])
  })

  it('emptied notes are a change that starts unticked', () => {
    const plain = editPlain(sampleEmail().plain, '3f9a1c42', 'Notes:', ['Notes:'])
    const change = notesChange(diffCheckinReply(parse({ plain }), { todos: checkinSampleTasks(), statusUpdatesByTodo: checkinSampleStatusUpdates() }), '3f9a1c42')
    expect(change).toMatchObject({ to: '', emptied: true, defaultSelected: false })
    expect(change.lines.every((l) => l.op === '-')).toBe(true)
  })

  it('notes added to a task without notes', () => {
    const plain = editPlain(sampleEmail().plain, 'b71e05d9', 'Notes:', ['Notes:', 'Rerun scheduled for Thursday.'])
    const change = notesChange(diffCheckinReply(parse({ plain }), { todos: checkinSampleTasks(), statusUpdatesByTodo: checkinSampleStatusUpdates() }), 'b71e05d9')
    expect(change).toMatchObject({ from: '', to: 'Rerun scheduled for Thursday.', emptied: false, lines: [{ op: '+', text: 'Rerun scheduled for Thursday.' }] })
  })

  it('no Notes row (notes left out of the email) proposes nothing', () => {
    const email = sampleEmail(undefined, { includeNotes: false })
    const diff = diffCheckinReply(parse({ html: email.html, plain: email.plain }), { todos: checkinSampleTasks(), statusUpdatesByTodo: checkinSampleStatusUpdates() })
    expect(diff.changeCount).toBe(0)
  })

  it('a pasted script never reaches the notes; script-like text stays literal text', () => {
    const email = sampleEmail()
    const html = editHtml(email.html, '0c4d8e17', 'Notes:', '<p>Sections 4 and 7 still open.</p><script>alert(1)</script><p>Sam has the SOC 2 letter.</p><p>&lt;img src=x onerror=alert(1)&gt;</p>')
    const change = notesChange(diffCheckinReply(parse({ html, plain: '' }), { todos: checkinSampleTasks(), statusUpdatesByTodo: checkinSampleStatusUpdates() }), '0c4d8e17')
    expect(change.to).toBe('Sections 4 and 7 still open.\nSam has the SOC 2 letter.\n<img src=x onerror=alert(1)>')
    expect(change.to).not.toContain('alert(1)</')
  })

  it('compares visible text: emphasis, link targets and bullet glyphs don’t count', () => {
    expect(notesLineKey('- Ask about the [window](https://a.example/x)')).toBe('Ask about the window')
    expect(notesLineKey('• **Bold** and *it* and `code`')).toBe('Bold and it and code')
    expect(notesLineKey('- ☐ Dry run')).toBe(notesLineKey('- [ ] Dry run'))
    expect(notesLineKey('- [x] Done')).not.toBe(notesLineKey('- [ ] Done'))
    expect(notesLineKey('## Heading')).toBe('Heading')
  })

  it('stays fast on huge notes (no LCS: not exact, so the preview pairs nothing)', () => {
    const old = Array.from({ length: 3000 }, (_, i) => `old line ${i}`).join('\n')
    const next = Array.from({ length: 3000 }, (_, i) => `new line ${i}`)
    expectWithin(5000, () => {
      const change = diffNotes(old, next)
      expect(change?.lines).toHaveLength(6000)
      expect(change?.exact).toBe(false)
      expect(notesPreviewLines(change?.lines ?? [], change?.exact)).toHaveLength(6000)
    })
    expect(diffNotes('a\nb', ['a', 'c'])?.exact).toBe(true)
  })
})

describe('notesPreviewLines (the dialog’s redline pairing)', () => {
  const l = (op: NotesDiffLine['op'], text: string): NotesDiffLine => ({ op, text })

  it('a removed line followed by its replacement: one edited line, word-diffed', () => {
    expect(notesPreviewLines([l('=', 'Keep'), l('-', 'Dry run on staging'), l('+', 'Dry run on staging by Friday'), l('=', 'End')])).toEqual([
      l('=', 'Keep'),
      { op: '~', parts: [{ op: '=', text: 'Dry run on staging' }, { op: '+', text: ' by Friday' }] },
      l('=', 'End'),
    ])
  })

  it('a run of removes then adds pairs in order; extra lines stay whole', () => {
    const shown = notesPreviewLines([l('-', 'one a'), l('-', 'two b'), l('-', 'three c'), l('+', 'one A'), l('+', 'two B')])
    expect(shown.map((x) => x.op)).toEqual(['~', '~', '-'])
    expect(shown[2]).toEqual(l('-', 'three c'))
    const more = notesPreviewLines([l('-', 'one a'), l('+', 'one A'), l('+', 'brand new')])
    expect(more.map((x) => x.op)).toEqual(['~', '+'])
  })

  it('lone adds and removes, and adds before removes, stay whole lines', () => {
    expect(notesPreviewLines([l('+', 'new'), l('=', 'k'), l('-', 'old')])).toEqual([l('+', 'new'), l('=', 'k'), l('-', 'old')])
    expect(notesPreviewLines([l('+', 'x y'), l('-', 'x z')])).toEqual([l('+', 'x y'), l('-', 'x z')])
  })

  it('a pair that shares no word stays a whole removed and a whole added line', () => {
    expect(notesPreviewLines([l('-', 'Call the vendor.'), l('+', 'Signed off!')])).toEqual([l('-', 'Call the vendor.'), l('+', 'Signed off!')])
  })

  it('a pair keeping fewer than half the shorter line’s words stays whole (one shared `the` is not an edit)', () => {
    expect(notesPreviewLines([l('-', 'Ordered the parts on Monday'), l('+', 'Call the vendor about pricing')]))
      .toEqual([l('-', 'Ordered the parts on Monday'), l('+', 'Call the vendor about pricing')])
    // Half exactly is enough: 2 of 4.
    expect(notesPreviewLines([l('-', 'ship the beta build'), l('+', 'ship the final release')]).map((x) => x.op)).toEqual(['~'])
  })

  it('a deleted line before an edited one: the edit pairs with its own line, the deleted line shows whole', () => {
    // Current: L1 `Ordered the parts on Monday`, L2 `Call the vendor about the quote`;
    // the reply deletes L1 and edits L2.
    const lines = diffNotes('Ordered the parts on Monday\nCall the vendor about the quote', ['Call the vendor about pricing'])?.lines ?? []
    expect(lines).toEqual([
      l('-', 'Ordered the parts on Monday'),
      l('-', 'Call the vendor about the quote'),
      l('+', 'Call the vendor about pricing'),
    ])
    expect(notesPreviewLines(lines)).toEqual([
      l('-', 'Ordered the parts on Monday'),
      {
        op: '~',
        parts: [{ op: '=', text: 'Call the vendor about ' }, { op: '-', text: 'the quote' }, { op: '+', text: 'pricing' }],
      },
    ])
  })

  it('pairs by best overlap in order: an added line before the edit stays whole', () => {
    const shown = notesPreviewLines([l('-', 'Book the venue for May'), l('+', 'Brand new idea'), l('+', 'Book the venue for June')])
    expect(shown).toEqual([
      l('+', 'Brand new idea'),
      { op: '~', parts: [{ op: '=', text: 'Book the venue for ' }, { op: '-', text: 'May' }, { op: '+', text: 'June' }] },
    ])
  })

  it('pairs never cross: the order of the notes is kept', () => {
    const shown = notesPreviewLines([l('-', 'alpha one'), l('-', 'beta two'), l('+', 'beta two X'), l('+', 'alpha one X')])
    // One of the two crossing pairs is kept; the other two lines stay whole.
    expect(shown.filter((x) => x.op === '~')).toHaveLength(1)
    expect(shown).toHaveLength(3)
  })

  it('stays fast when every line of a run is rewritten long: over the run’s token budget it pairs nothing (cr31 L1)', () => {
    // 50 ordinary lines (~30 tokens) each rewritten into ~8,000 tokens: every
    // pair is under the word diff's own cap, 2,500 of them took ~17 s.
    const removed = Array.from({ length: 50 }, (_, i) => l('-', `Line ${i} about the plan for the vendor and the quote`))
    const added = Array.from({ length: 50 }, (_, i) => l('+', `Line ${i} about the plan ${'and more words '.repeat(1300)}`))
    expectWithin(1000, () => {
      const shown = notesPreviewLines([...removed, ...added])
      expect(shown).toEqual([...removed, ...added])
    })
  })

  it('still pairs a whole ordinary note rewritten line by line (under the token budget)', () => {
    const words = 'about the plan for the vendor and the quote we got on Monday from the team'
    const removed = Array.from({ length: 50 }, (_, i) => l('-', `Line ${i} ${words}`))
    const added = Array.from({ length: 50 }, (_, i) => l('+', `Line ${i} ${words} done`))
    const shown = notesPreviewLines([...removed, ...added])
    expect(shown.map((x) => x.op)).toEqual(Array.from({ length: 50 }, () => '~'))
  })

  it('pairs nothing when the line diff was too long for an LCS', () => {
    const lines = [l('-', 'one a'), l('+', 'one A')]
    expect(notesPreviewLines(lines, false)).toEqual(lines)
  })
})

describe('ticking (no timestamps)', () => {
  const edited = () => {
    let plain = editPlain(sampleEmail().plain, '0c4d8e17', 'Completed:', ['Completed: [x]'])
    plain = editPlain(plain, '0c4d8e17', 'Status:', ['Status: section 4 done'])
    plain = editPlain(plain, '0c4d8e17', 'Notes:', ['Notes:', 'All sections done.'])
    return parse({ plain })
  }
  const withModified = (modifiedAt: Date): PersistedTodoItem[] =>
    checkinSampleTasks().map((t) => (t.id === 1 ? { ...t, modifiedAt } : t))

  it.each([
    ['before the send date', new Date(2026, 9, 10)],
    ['on the send date', new Date(2026, 9, 12, 23, 50)],
    ['after the send date', new Date(2026, 9, 13, 0, 5)],
    ['long after', new Date(2030, 0, 1)],
  ])('a task modified %s: every change starts ticked, nothing flagged', (_, modifiedAt) => {
    const diff = diffCheckinReply(edited(), { todos: withModified(modifiedAt), statusUpdatesByTodo: checkinSampleStatusUpdates() })
    const task = diff.tasks.find((t) => t.ref === '0c4d8e17')
    expect(task?.changes.map((c) => [c.field, c.defaultSelected])).toEqual([['completed', true], ['statusUpdate', true], ['notes', true]])
    expect(Object.keys(task ?? {}).sort()).toEqual(['alreadyCompleted', 'changes', 'ref', 'todo'])
    expect(Object.keys(diff)).not.toContain('staleCount')
  })

  it('without a footer date: the same ticks', () => {
    const diff = diffCheckinReply({ ...edited(), sentDate: undefined }, { todos: withModified(new Date(2030, 0, 1)), statusUpdatesByTodo: checkinSampleStatusUpdates() })
    expect(diff.sentDate).toBeUndefined()
    expect(diff.tasks.find((t) => t.ref === '0c4d8e17')?.changes.every((c) => c.defaultSelected)).toBe(true)
  })
})

describe('refs', () => {
  it('lists refs that match no task (deleted) or several, with the title from the reply', () => {
    const todos = [
      ...checkinSampleTasks().filter((t) => t.id !== 4),
      { ...checkinSampleTasks()[1]!, id: 7, uid: 'abcdef12-0000-4000-8000-000000000001' },
      { ...checkinSampleTasks()[1]!, id: 8, uid: 'abcdef12-0000-4000-8000-000000000002' },
    ]
    const parsed = reply([
      { ref: '9e8d7c6b', title: 'Renew the Contoso support contract' },
      { ref: 'abcdef12', title: 'Twin' },
      { ref: 'b71e05d9', completed: true },
    ])
    const diff = diffCheckinReply(parsed, { todos, statusUpdatesByTodo: checkinSampleStatusUpdates() })
    expect(diff.unmatched).toEqual([
      { ref: '9e8d7c6b', title: 'Renew the Contoso support contract', reason: 'not-found' },
      { ref: 'abcdef12', title: 'Twin', reason: 'ambiguous' },
    ])
    expect(diff.tasks.map((t) => t.ref)).toEqual(['b71e05d9'])
    expect(diff.blockCount).toBe(3)
  })

  it('a task named by two refs (short and lengthened) is listed once, by the first', () => {
    const parsed = reply([
      { ref: 'b71e05d9', statusUpdate: 'first' },
      { ref: 'b71e05d91111', statusUpdate: 'second' },
    ])
    const diff = diffCheckinReply(parsed, { todos: checkinSampleTasks(), statusUpdatesByTodo: checkinSampleStatusUpdates() })
    expect(diff.tasks).toHaveLength(1)
    expect(changesOf(diff, 'b71e05d9')).toEqual([{ field: 'statusUpdate', text: 'first', newest: { date: new Date(2026, 9, 10), text: '40%' }, defaultSelected: true }])
  })
})

describe('notesLineKey on long pathological lines', () => {
  it('stays linear on a long run of `[` (a crafted reply line)', () => {
    const line = '['.repeat(200_000)
    expectWithin(1000, () => {
      expect(notesLineKey(line)).toBe(line)
      expect(notesLineKey(`x${'[]('.repeat(50_000)}`)).toBe(`x${'[]('.repeat(50_000)}`)
    })
  })

  it('still keys links as their text', () => {
    expect(notesLineKey('- see [the doc](https://x.com) and [](u)')).toBe('see the doc and')
  })
})
