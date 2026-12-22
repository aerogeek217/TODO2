import { describe, it, expect } from 'vitest'
import {
  addLink,
  addNode,
  dropLostTasks,
  duplicateMap,
  emptyMap,
  lineBetween,
  moveNode,
  removeLink,
  removeNode,
  moveLinkEnd,
  reverseLink,
  setLinkColor,
  pointLink,
  setLinkEnds,
  setLinkLabel,
  setLinkStyle,
  setNodeFolded,
  setNodeKind,
  setNodesColor,
  setNodeNotes,
  setNodeRole,
  setNodeSteps,
  setNodeTask,
  setNodeText,
  withKindRestored,
  withoutKind,
  withoutTask,
  withTaskTitles,
  oneTaskPlace,
  addTaskItems,
} from '../../../utils/maps/map-edits'
import { MAP_LINK_LABEL_MAX, MAP_TEXT_MAX, type MapDoc, type MapNode } from '../../../models/maps/map-doc'
import { outlineTop } from '../../../utils/maps/outline'

const NOW = new Date('2026-12-07T10:00:00.000Z')

/** A map: part P (A, B under it; C under A) on the canvas, loose L in Unsorted, a link A → L. */
function sample(): MapDoc {
  return {
    name: 'Plan',
    sortOrder: 0,
    view: 'outline',
    nodes: [
      { id: 'P', parentId: null, order: 0, role: 'part', text: 'Part', at: { x: 10, y: 20 } },
      { id: 'A', parentId: 'P', order: 0, role: 'item', text: 'A' },
      { id: 'B', parentId: 'P', order: 1, role: 'item', text: 'B', taskId: 7 },
      { id: 'C', parentId: 'A', order: 0, role: 'item', text: 'C' },
      { id: 'L', parentId: null, order: 1, role: 'item', text: 'Loose' },
    ],
    links: [{ id: 'l1', from: 'A', to: 'L' }],
    createdAt: NOW,
    modifiedAt: NOW,
  }
}

function node(doc: MapDoc, id: string): MapNode | undefined {
  return doc.nodes.find((n) => n.id === id)
}

/** The ids under `parentId`, in order. */
function kids(doc: MapDoc, parentId: string | null): string[] {
  return doc.nodes.filter((n) => n.parentId === parentId).sort((a, b) => a.order - b.order).map((n) => n.id)
}

/** Every parent's children numbered 0, 1, 2, … */
function expectNumbered(doc: MapDoc) {
  const parents = new Set(doc.nodes.map((n) => n.parentId))
  for (const p of parents) {
    expect(doc.nodes.filter((n) => n.parentId === p).map((n) => n.order).sort((a, b) => a - b)).toEqual(
      doc.nodes.filter((n) => n.parentId === p).map((_, i) => i),
    )
  }
}

describe('addNode', () => {
  it('adds an item last at the top level by default, in Unsorted, with a fresh id', () => {
    const { doc, id } = addNode(sample())
    expect(id).toBe('n1')
    expect(node(doc, 'n1')).toEqual({ id: 'n1', parentId: null, order: 2, role: 'item', text: '' })
  })

  it('adds into a parent at an index, numbering the siblings again', () => {
    const { doc, id } = addNode(sample(), { parentId: 'P', index: 1, text: 'Between', kindId: 3, role: 'part' })
    expect(kids(doc, 'P')).toEqual(['A', id, 'B'])
    expect(node(doc, id!)).toMatchObject({ text: 'Between', kindId: 3, role: 'part' })
    expectNumbered(doc)
  })

  it('gives a place on the canvas only at the top level', () => {
    expect(node(addNode(sample(), { at: { x: 1, y: 2 } }).doc, 'n1')?.at).toEqual({ x: 1, y: 2 })
    expect(node(addNode(sample(), { parentId: 'P', at: { x: 1, y: 2 } }).doc, 'n1')?.at).toBeUndefined()
  })

  it('takes the next number after the ids of that shape', () => {
    const doc = { ...sample(), nodes: [...sample().nodes, { id: 'n9', parentId: null, order: 2, role: 'item' as const, text: '' }] }
    expect(addNode(doc).id).toBe('n10')
  })

  it('refuses a parent not in the map', () => {
    const before = sample()
    expect(addNode(before, { parentId: 'nope' })).toEqual({ doc: before, id: null })
  })

  it('cuts long words', () => {
    expect(node(addNode(sample(), { text: 'x'.repeat(MAP_TEXT_MAX + 1) }).doc, 'n1')?.text).toHaveLength(MAP_TEXT_MAX)
  })

  it('leaves the map it was given as it was', () => {
    const before = sample()
    const copy = structuredClone(before)
    addNode(before, { parentId: 'P', index: 0 })
    expect(before).toEqual(copy)
  })
})

describe('the setters', () => {
  it('return the same map when nothing changes', () => {
    const doc = sample()
    expect(setNodeText(doc, 'A', 'A')).toBe(doc)
    expect(setNodeText(doc, 'nope', 'x')).toBe(doc)
    expect(setNodeRole(doc, 'P', 'part')).toBe(doc)
    expect(setNodeKind(doc, 'A', null)).toBe(doc)
    expect(setNodeNotes(doc, 'A', '   ')).toBe(doc)
    expect(setNodeSteps(doc, 'P', false)).toBe(doc)
    expect(setNodeFolded(doc, 'P', false)).toBe(doc)
  })

  it('set words, role, kind, notes, steps and fold, storing only what is on', () => {
    let doc = sample()
    doc = setNodeText(doc, 'A', 'Renamed')
    doc = setNodeRole(doc, 'A', 'part')
    doc = setNodeKind(doc, 'A', 4)
    doc = setNodeNotes(doc, 'A', 'Some notes')
    doc = setNodeSteps(doc, 'A', true)
    doc = setNodeFolded(doc, 'A', true)
    expect(node(doc, 'A')).toEqual({ id: 'A', parentId: 'P', order: 0, role: 'part', text: 'Renamed', kindId: 4, notes: 'Some notes', steps: true, folded: true })
    doc = setNodeKind(doc, 'A', null)
    doc = setNodeNotes(doc, 'A', '')
    doc = setNodeSteps(doc, 'A', false)
    doc = setNodeFolded(doc, 'A', false)
    expect(node(doc, 'A')).toEqual({ id: 'A', parentId: 'P', order: 0, role: 'part', text: 'Renamed' })
  })
})

describe('moveNode', () => {
  it('reorders among siblings', () => {
    const doc = moveNode(sample(), 'B', { parentId: 'P', index: 0 })
    expect(kids(doc, 'P')).toEqual(['B', 'A'])
    expectNumbered(doc)
  })

  it('moves into another parent with its branch, numbering both parents again', () => {
    const doc = moveNode(sample(), 'A', { parentId: null, index: 0 })
    expect(kids(doc, null)).toEqual(['A', 'P', 'L'])
    expect(kids(doc, 'P')).toEqual(['B'])
    expect(kids(doc, 'A')).toEqual(['C'])
    expectNumbered(doc)
  })

  it('drops a place when going into a parent; keeps, sets or clears it at the top level', () => {
    expect(node(moveNode(sample(), 'P', { parentId: 'L' }), 'P')?.at).toBeUndefined()
    expect(node(moveNode(sample(), 'P', { parentId: null, index: 1 }), 'P')?.at).toEqual({ x: 10, y: 20 })
    expect(node(moveNode(sample(), 'P', { parentId: null, at: { x: 5, y: 6 } }), 'P')?.at).toEqual({ x: 5, y: 6 })
    expect(node(moveNode(sample(), 'P', { parentId: null, at: null }), 'P')?.at).toBeUndefined()
  })

  it('refuses a move into its own branch, an unknown node or parent, and a move to where it is', () => {
    const doc = sample()
    expect(moveNode(doc, 'P', { parentId: 'C' })).toBe(doc)
    expect(moveNode(doc, 'A', { parentId: 'A' })).toBe(doc)
    expect(moveNode(doc, 'nope', { parentId: null })).toBe(doc)
    expect(moveNode(doc, 'A', { parentId: 'nope' })).toBe(doc)
    expect(moveNode(doc, 'A', { parentId: 'P', index: 0 })).toBe(doc)
  })
})

describe('removeNode', () => {
  it('removes the node with its branch and the links that touch them; the siblings close up', () => {
    const doc = removeNode(sample(), 'A')
    expect(doc.nodes.map((n) => n.id)).toEqual(['P', 'B', 'L'])
    expect(node(doc, 'B')?.order).toBe(0)
    expect(doc.links).toEqual([])
  })

  it('returns the same map for an unknown node', () => {
    const doc = sample()
    expect(removeNode(doc, 'nope')).toBe(doc)
  })
})

describe('links', () => {
  it('adds a cross-link or an arrow with a trimmed label', () => {
    const { doc, id } = addLink(sample(), { from: 'B', to: 'C', label: '  blocks  ', arrow: true })
    expect(id).toBe('l2')
    expect(doc.links.at(-1)).toEqual({ id: 'l2', from: 'B', to: 'C', label: 'blocks', arrow: true })
  })

  it('does not add the same line twice, and refuses a missing end or a line to itself', () => {
    const doc = sample()
    expect(addLink(doc, { from: 'A', to: 'L' })).toEqual({ doc, id: 'l1' })
    expect(addLink(doc, { from: 'A', to: 'nope' })).toEqual({ doc, id: null })
    expect(addLink(doc, { from: 'A', to: 'A' })).toEqual({ doc, id: null })
    // Two items are joined by one line at most: an arrow, or the other way, adds nothing.
    expect(addLink(doc, { from: 'A', to: 'L', arrow: true })).toEqual({ doc, id: 'l1' })
    expect(addLink(doc, { from: 'L', to: 'A' })).toEqual({ doc, id: 'l1' })
    expect(lineBetween(doc, 'L', 'A')?.id).toBe('l1')
    expect(lineBetween(doc, 'L', 'B')).toBeUndefined()
  })

  it('adds a line kept to the sides it was started from and dropped on', () => {
    const { doc } = addLink(sample(), { from: 'P', to: 'C', fromSide: 'bottom', toSide: 'left' })
    expect(doc.links.at(-1)).toEqual({ id: 'l2', from: 'P', to: 'C', fromSide: 'bottom', toSide: 'left' })
  })

  it('makes a line an arrow from either of its ends, its sides going with them', () => {
    const { doc } = addLink(sample(), { from: 'P', to: 'C', fromSide: 'bottom', toSide: 'left' })
    expect(pointLink(doc, 'l2', 'P').links.at(-1)).toEqual({ id: 'l2', from: 'P', to: 'C', fromSide: 'bottom', toSide: 'left', arrow: true, style: 'dashed' })
    expect(pointLink(doc, 'l2', 'C').links.at(-1)).toEqual({ id: 'l2', from: 'C', to: 'P', fromSide: 'left', toSide: 'bottom', arrow: true, style: 'dashed' })
    // Neither of its ends, or no such line: nothing changes.
    expect(pointLink(doc, 'l2', 'A')).toBe(doc)
    expect(pointLink(doc, 'nope', 'P')).toBe(doc)
  })

  it('gives a line heads, none, one or both: its stroke stays as drawn, stored only where it is not the heads’ own', () => {
    const one = setLinkEnds(sample(), 'l1', 'end')
    // A dashed link given a head stays dashed.
    expect(one.links[0]).toEqual({ id: 'l1', from: 'A', to: 'L', arrow: true, style: 'dashed' })
    expect(setLinkEnds(one, 'l1', 'end')).toBe(one)
    const both = setLinkEnds(one, 'l1', 'both')
    expect(both.links[0]).toEqual({ id: 'l1', from: 'A', to: 'L', ends: 'both', style: 'dashed' })
    expect(setLinkEnds(both, 'l1', 'none').links[0]).toEqual({ id: 'l1', from: 'A', to: 'L' })
    expect(setLinkEnds(both, 'nope', 'none')).toBe(both)
    // An arrow made solid back to its own default stores no stroke.
    const arrow = addLink(sample(), { from: 'B', to: 'C', arrow: true }).doc
    const dotted = setLinkStyle(arrow, 'l2', 'dotted')
    expect(dotted.links.at(-1)).toEqual({ id: 'l2', from: 'B', to: 'C', arrow: true, style: 'dotted' })
    expect(setLinkStyle(dotted, 'l2', 'solid').links.at(-1)).toEqual({ id: 'l2', from: 'B', to: 'C', arrow: true })
    expect(setLinkStyle(arrow, 'l2', 'solid')).toBe(arrow)
  })

  it('colors a line and takes its color off; reverses it, sides and all', () => {
    const red = setLinkColor(sample(), 'l1', '#e07a9a')
    expect(red.links[0]).toEqual({ id: 'l1', from: 'A', to: 'L', color: '#e07a9a' })
    expect(setLinkColor(red, 'l1', '#e07a9a')).toBe(red)
    expect(setLinkColor(red, 'l1', null).links[0]).toEqual({ id: 'l1', from: 'A', to: 'L' })
    const sided = addLink(sample(), { from: 'P', to: 'C', arrow: true, fromSide: 'bottom' }).doc
    expect(reverseLink(sided, 'l2').links.at(-1)).toEqual({ id: 'l2', from: 'C', to: 'P', arrow: true, toSide: 'bottom' })
    expect(reverseLink(sided, 'nope')).toBe(sided)
  })

  it('moves a line’s end to another node or side; refuses its other end or a pair already joined', () => {
    const doc = sample()
    expect(moveLinkEnd(doc, 'l1', 'to', 'C', 'left').links[0]).toEqual({ id: 'l1', from: 'A', to: 'C', toSide: 'left' })
    // The same node, another side; then back to chosen.
    const sided = moveLinkEnd(doc, 'l1', 'from', 'A', 'right')
    expect(sided.links[0]).toEqual({ id: 'l1', from: 'A', to: 'L', fromSide: 'right' })
    expect(moveLinkEnd(sided, 'l1', 'from', 'A', null).links[0]).toEqual({ id: 'l1', from: 'A', to: 'L' })
    expect(moveLinkEnd(doc, 'l1', 'from', 'A', null)).toBe(doc)
    expect(moveLinkEnd(doc, 'l1', 'to', 'A', null)).toBe(doc)
    expect(moveLinkEnd(doc, 'l1', 'to', 'nope', null)).toBe(doc)
    const two = addLink(doc, { from: 'B', to: 'C' }).doc
    expect(moveLinkEnd(two, 'l1', 'from', 'B', null).links[0]).toEqual({ id: 'l1', from: 'B', to: 'L' })
    expect(moveLinkEnd(two, 'l2', 'to', 'A', null).links[1]).toEqual({ id: 'l2', from: 'B', to: 'A' })
    // B–C is joined: l1 can't take both its ends there.
    const joined = moveLinkEnd(two, 'l1', 'to', 'C', null)
    expect(moveLinkEnd(joined, 'l1', 'from', 'B', null)).toBe(joined)
  })

  it('removing a part takes the lines that end on it', () => {
    const doc = addLink(sample(), { from: 'P', to: 'L' }).doc
    expect(removeNode(doc, 'P').links).toEqual([])
  })

  it('labels a link (blank: none, cut to the limit) and removes it', () => {
    let doc = setLinkLabel(sample(), 'l1', 'x'.repeat(MAP_LINK_LABEL_MAX + 3))
    expect(doc.links[0]?.label).toHaveLength(MAP_LINK_LABEL_MAX)
    doc = setLinkLabel(doc, 'l1', ' ')
    expect(doc.links[0]).toEqual({ id: 'l1', from: 'A', to: 'L' })
    expect(removeLink(doc, 'l1').links).toEqual([])
    expect(removeLink(doc, 'nope')).toBe(doc)
  })
})

describe('tasks', () => {
  it('a task sits in one place on a map: giving it to a node takes it from the other', () => {
    const doc = setNodeTask(sample(), 'A', 7)
    expect(node(doc, 'A')?.taskId).toBe(7)
    expect(node(doc, 'B')?.taskId).toBeUndefined()
    expect(node(doc, 'B')?.text).toBe('B')
  })

  it('lets a task go (null), and is the same map when nothing changes', () => {
    const doc = sample()
    expect(node(setNodeTask(doc, 'B', null), 'B')).toEqual({ id: 'B', parentId: 'P', order: 1, role: 'item', text: 'B' })
    expect(setNodeTask(doc, 'B', 7)).toBe(doc)
    expect(setNodeTask(doc, 'A', null)).toBe(doc)
  })

  it('withoutTask lets the task go wherever it is on a map', () => {
    const doc = sample()
    expect(node(withoutTask(doc, 7), 'B')?.taskId).toBeUndefined()
    expect(withoutTask(doc, 99)).toBe(doc)
  })

  it('a task that is gone leaves a plain item with the same words', () => {
    const doc = sample()
    const dropped = dropLostTasks(doc, new Set([1, 2]))
    expect(node(dropped, 'B')).toEqual({ id: 'B', parentId: 'P', order: 1, role: 'item', text: 'B' })
    expect(dropLostTasks(doc, new Set([7]))).toBe(doc)
  })
})

describe('kinds', () => {
  it('takes a removed kind off every node, and puts it back on those nodes only', () => {
    let doc = setNodeKind(setNodeKind(sample(), 'A', 2), 'B', 2)
    doc = withoutKind(doc, 2)
    expect(doc.nodes.some((n) => n.kindId !== undefined)).toBe(false)
    doc = withKindRestored(doc, 2, new Set(['A']))
    expect(node(doc, 'A')?.kindId).toBe(2)
    expect(node(doc, 'B')?.kindId).toBeUndefined()
    expect(withoutKind(doc, 5)).toBe(doc)
  })
})

describe('new maps', () => {
  it('gives nodes a color of their own, and takes it back to their type\'s', () => {
    const doc = sample()
    const colored = setNodesColor(doc, ['P', 'A'], '#7ec4bc')
    expect(node(colored, 'P')?.color).toBe('#7ec4bc')
    expect(node(colored, 'A')?.color).toBe('#7ec4bc')
    expect(setNodesColor(colored, ['P', 'A'], '#7ec4bc')).toBe(colored)
    const back = setNodesColor(colored, ['A'], null)
    expect(node(back, 'A')).not.toHaveProperty('color')
    expect(node(back, 'P')?.color).toBe('#7ec4bc')
    expect(duplicateMap(colored, 'Copy', NOW).nodes.find((n) => n.id === 'P')?.color).toBe('#7ec4bc')
  })

  it('an empty map opens on the canvas', () => {
    expect(emptyMap('Fresh', NOW)).toEqual({ name: 'Fresh', view: 'canvas', nodes: [], links: [], createdAt: NOW, modifiedAt: NOW })
  })

  it('a copy keeps the items and links but holds no task (a task sits on one map)', () => {
    const copy = duplicateMap(sample(), 'Copy', NOW)
    expect(copy.name).toBe('Copy')
    expect(copy.nodes.map((n) => n.text)).toEqual(sample().nodes.map((n) => n.text))
    expect(copy.nodes.some((n) => n.taskId !== undefined)).toBe(false)
    expect(copy.links).toEqual(sample().links)
  })
})

describe('task items', () => {
  it('copies each task’s title into its item’s words, and leaves a task not given as it is', () => {
    const doc = sample()
    expect(withTaskTitles(doc, new Map([[9, 'Other']]))).toBe(doc)
    const next = withTaskTitles(doc, new Map([[7, 'Renamed']]))
    expect(next.nodes.find((n) => n.id === 'B')?.text).toBe('Renamed')
    expect(withTaskTitles(next, new Map([[7, 'Renamed']]))).toBe(next)
  })

  it('keeps a task in its first place across maps', () => {
    const a = sample()
    const b = { ...sample(), name: 'Second' }
    const [ka, kb] = oneTaskPlace([a, b])
    expect(ka).toBe(a)
    expect(kb?.nodes.find((n) => n.id === 'B')).toEqual({ id: 'B', parentId: 'P', order: 1, role: 'item', text: 'B' })
  })

  it('brings tasks in: a new item with the title, or the item it already is moved, at the end of the target', () => {
    const { doc, ids } = addTaskItems(sample(), [{ id: 7, title: 'B' }, { id: 8, title: 'Eight' }], { parentId: null })
    expect(ids[0]).toBe('B')
    expect(doc.nodes.find((n) => n.id === 'B')).toMatchObject({ parentId: null, taskId: 7 })
    expect(doc.nodes.find((n) => n.id === 'B')?.at).toBeUndefined()
    expect(doc.nodes.find((n) => n.taskId === 8)).toMatchObject({ parentId: null, text: 'Eight', role: 'item' })
    const spot = addTaskItems(sample(), [{ id: 8, title: 'E' }, { id: 9, title: 'N' }], { parentId: null, at: { x: 100, y: 200 } })
    expect(spot.doc.nodes.filter((n) => n.taskId === 8 || n.taskId === 9).map((n) => n.at)).toEqual([{ x: 100, y: 200 }, { x: 100, y: 256 }])
    const into = addTaskItems(sample(), [{ id: 8, title: 'E' }], { parentId: 'P' })
    expect(into.doc.nodes.find((n) => n.taskId === 8)).toMatchObject({ parentId: 'P', order: 2 })
    expect(addTaskItems(sample(), [{ id: 8, title: 'E' }], { parentId: 'nope' }).ids).toEqual([])
  })
})

describe('duplicating a map whose Outline has its own order', () => {
  it('keeps the order, apart from where the boxes sit', () => {
    let doc = addNode(blankOrder(), { role: 'part', text: 'Low', at: { x: 0, y: 500 } }).doc
    doc = addNode(doc, { role: 'part', text: 'High', at: { x: 0, y: 0 } }).doc
    const manual: MapDoc = { ...doc, manualOrder: true }
    expect(outlineTop(manual).placed.map((n) => n.text)).toEqual(['Low', 'High'])
    expect(outlineTop(duplicateMap(manual, 'Copy', new Date(1))).placed.map((n) => n.text)).toEqual(['Low', 'High'])
    expect('manualOrder' in duplicateMap(doc, 'Copy', new Date(1))).toBe(false)
  })
})

function blankOrder(): MapDoc {
  return { name: 'Fair', sortOrder: 0, view: 'outline', nodes: [], links: [], createdAt: new Date(0), modifiedAt: new Date(0) }
}
