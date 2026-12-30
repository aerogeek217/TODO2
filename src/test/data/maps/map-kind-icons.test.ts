import { describe, it, expect, beforeEach } from 'vitest'
import { db, CURRENT_DB_VERSION } from '../../../data/database'
import { prepareImport } from '../../../data/import-pipeline'
import { restoreFromImportData } from '../../../data/restore'
import { buildExportData } from '../../../data/export-data'
import { mapRepository } from '../../../data/maps/map-repository'
import { SCHEMA_VERSION_KEY } from '../../../data/file-version'
import type { MapDoc, MapNode } from '../../../models/maps/map-doc'
import {
  MAP_KIND_ICONS,
  MAP_KIND_LINE_ICON,
  MAP_STARTER_KINDS,
  mapKindIconValue,
  mapKindLookAfterPick,
  mapKindMeaning,
  meaningOfGlyph,
  withMapKindLook,
  type PersistedMapKind,
} from '../../../models/maps/map-kind'
import { LINE_ICON_KEYS } from '../../../models/icon'
import { MAP_KIND_ICON_CHOICES } from '../../../components/maps/map-kind-icon-choices'
import { LINE_ICON_CHOICES } from '../../../components/shared/icon-picker-choices'
import { mapAsText } from '../../../utils/maps/map-text'
import { parseOutlinePaste } from '../../../utils/maps/outline-paste'
import { pasteBranches } from '../../../utils/maps/outline-edits'
import { sideBySide } from '../../../components/maps/canvas-shape'
import { resetDb } from '../../helpers'

/**
 * A map type's icon, stored as a status's is: its glyph (`icon`, one of the
 * eight) always there, an app line icon or an emoji drawn over it. The
 * import keeps all three, refuses nothing, and what a type means (Question,
 * Option, For, Against) stays with the glyph whatever is drawn over it.
 */

function fileWith(tables: Record<string, unknown>): unknown {
  return JSON.parse(JSON.stringify({ [SCHEMA_VERSION_KEY]: CURRENT_DB_VERSION, todos: [], settings: [], ...tables }))
}

/** The starters in their glyphs' order: ids 1 to 8. */
const BY_GLYPH = MAP_KIND_ICONS.flatMap((icon) => MAP_STARTER_KINDS.filter((k) => k.icon === icon))

const kindsOf = (over: Record<string, Partial<PersistedMapKind>> = {}): PersistedMapKind[] =>
  BY_GLYPH.map((k, i) => ({ ...k, id: i + 1, sortOrder: i, ...over[k.name] }) as PersistedMapKind)

beforeEach(async () => {
  await resetDb()
})

describe('a type’s icon in the import', () => {
  it('reads the eight glyph names as they are, with no fix', () => {
    const prepared = prepareImport(fileWith({ mapKinds: kindsOf() }))
    if (!prepared.ok) throw new Error(prepared.error)
    expect(prepared.warnings).toEqual([])
    expect(prepared.data.mapKinds.map((k) => k.icon)).toEqual([...MAP_KIND_ICONS])
  })

  it('keeps a line icon and an emoji (muted, or in its own colors) drawn over the glyph', () => {
    const rows = [
      { id: 1, name: 'Flagged', icon: 'idea', lineIcon: 'flag', color: '#7ec4bc', sortOrder: 0 },
      { id: 2, name: 'Hot', icon: 'risk', emoji: '🔥', color: '#e9a23b', sortOrder: 1 },
      { id: 3, name: 'Done', icon: 'decision', emoji: '✅', emojiShow: 'color', color: '#a78bfa', sortOrder: 2 },
    ]
    const prepared = prepareImport(fileWith({ mapKinds: rows }))
    if (!prepared.ok) throw new Error(prepared.error)
    expect(prepared.warnings).toEqual([])
    // Stored before types had a meaning: each is read with its glyph's (a risk's; none for the other two).
    expect(prepared.data.mapKinds).toEqual(rows.map((r) => ({ ...r, meaning: r.icon === 'risk' ? 'risk' : null })))
  })

  it('drops what this build doesn’t draw, the glyph showing again, and says so', () => {
    const prepared = prepareImport(fileWith({ mapKinds: [
      { id: 1, name: 'Odd', icon: 'star', lineIcon: 'sparkle', emoji: 'abc', emojiShow: 'loud', color: '#7ec4bc', sortOrder: 0 },
      { id: 2, name: 'Muted', icon: 'for', emojiShow: 'color', color: '#4fb286', sortOrder: 1 },
    ] }))
    if (!prepared.ok) throw new Error(prepared.error)
    expect(prepared.data.mapKinds).toEqual([
      { id: 1, name: 'Odd', icon: 'idea', meaning: null, color: '#7ec4bc', sortOrder: 0 },
      // A color style with no emoji means nothing: dropped quietly, as a status's is.
      { id: 2, name: 'Muted', icon: 'for', meaning: 'for', color: '#4fb286', sortOrder: 1 },
    ])
    expect(prepared.warnings).toEqual(['Fixed 1 map type: "Odd" (glyph reset, icon dropped, emoji dropped, emoji style reset)'])
  })

  it('round-trips a line icon and an emoji through an export and an import', async () => {
    await db.mapKinds.bulkAdd([
      { id: 1, name: 'For', icon: 'for', lineIcon: 'check', color: '#4fb286', sortOrder: 0 },
      { id: 2, name: 'Risk', icon: 'risk', emoji: '🔥', emojiShow: 'color', color: '#e9a23b', sortOrder: 1 },
      { id: 3, name: 'Idea', icon: 'idea', color: '#7ec4bc', sortOrder: 2 },
    ])
    const before = await db.mapKinds.toArray()
    const prepared = prepareImport(JSON.parse(JSON.stringify(await buildExportData())))
    if (!prepared.ok) throw new Error(prepared.error)
    expect(prepared.warnings).toEqual([])
    await resetDb()
    await restoreFromImportData(prepared.data)
    // Each comes back with the meaning its glyph gave it, now its own.
    expect(await db.mapKinds.toArray()).toEqual(before.map((k) => ({ ...k, meaning: meaningOfGlyph(k.icon) })))
  })

  it('the repository reads a kind without adding absent keys (its meaning, read from its glyph, is its own)', async () => {
    await db.mapKinds.add({ id: 1, name: 'Idea', icon: 'idea', color: '#7ec4bc', sortOrder: 0 })
    await db.maps.add({ id: 1, name: 'M', sortOrder: 0, view: 'outline', nodes: [], links: [], createdAt: new Date(), modifiedAt: new Date() })
    const [kind] = await mapRepository.getKinds()
    expect(Object.keys(kind ?? {}).sort()).toEqual(['color', 'icon', 'id', 'meaning', 'name', 'sortOrder'])
  })
})

describe('a type’s look and the icon picker', () => {
  it('draws its emoji, else its line icon, else its glyph as the app’s line icon', () => {
    expect(mapKindIconValue({ icon: 'for' })).toEqual({ kind: 'line', key: 'plus' })
    expect(mapKindIconValue({ icon: 'for', lineIcon: 'flag' })).toEqual({ kind: 'line', key: 'flag' })
    expect(mapKindIconValue({ icon: 'for', lineIcon: 'flag', emoji: '🔥' })).toEqual({ kind: 'emoji', emoji: '🔥' })
    expect(mapKindIconValue({ icon: 'for', emoji: '🔥', emojiShow: 'color' })).toEqual({ kind: 'emoji', emoji: '🔥', show: 'color' })
    for (const g of MAP_KIND_ICONS) expect(LINE_ICON_KEYS).toContain(MAP_KIND_LINE_ICON[g])
  })

  it('a map glyph replaces the glyph; a line icon or emoji is drawn over it, the glyph kept; No icon is refused', () => {
    const look = { icon: 'for' as const, emoji: '🔥' }
    expect(mapKindLookAfterPick(look, { kind: 'line', key: 'minus' })).toEqual({ icon: 'against' })
    expect(mapKindLookAfterPick(look, { kind: 'line', key: 'flag' })).toEqual({ icon: 'for', lineIcon: 'flag' })
    expect(mapKindLookAfterPick({ icon: 'for', lineIcon: 'flag' }, { kind: 'emoji', emoji: '✅', show: 'color' })).toEqual({ icon: 'for', emoji: '✅', emojiShow: 'color' })
    expect(mapKindLookAfterPick(look, { kind: 'none' })).toBeNull()
    expect(withMapKindLook({ id: 1, name: 'For', icon: 'for', emoji: '🔥', color: '#4fb286', sortOrder: 0 }, { icon: 'for', lineIcon: 'flag' }))
      .toEqual({ id: 1, name: 'For', icon: 'for', lineIcon: 'flag', color: '#4fb286', sortOrder: 0 })
  })

  it('offers the eight glyphs first under the types’ names, then every other line icon once', () => {
    expect(MAP_KIND_ICON_CHOICES.slice(0, 8).map((c) => c.label)).toEqual(['Question', 'Option', 'For', 'Against', 'Risk', 'Decision', 'Idea', 'Action'])
    expect(MAP_KIND_ICON_CHOICES.slice(8)).toEqual(LINE_ICON_CHOICES.slice(0, 30))
    expect(new Set(MAP_KIND_ICON_CHOICES.map((c) => c.label)).size).toBe(MAP_KIND_ICON_CHOICES.length)
  })
})

describe('what a type means stays with it, whatever is drawn', () => {
  const n = (id: string, parentId: string | null, order: number, text: string, over: Partial<MapNode> = {}): MapNode => ({ id, parentId, order, role: 'item', text, ...over })
  const doc: MapDoc = {
    name: 'M', sortOrder: 0, view: 'canvas', createdAt: new Date(), modifiedAt: new Date(),
    nodes: [
      n('Q', null, 0, 'Which way?', { role: 'part', kindId: 1, at: { x: 0, y: 0 } }),
      n('O1', 'Q', 0, 'Left', { role: 'part', kindId: 2 }),
      n('O2', 'Q', 1, 'Right', { role: 'part', kindId: 2 }),
      n('a', 'O1', 0, 'Shorter', { kindId: 3 }),
      n('b', 'O1', 1, 'Steeper', { kindId: 4 }),
    ],
    links: [],
  }
  const redrawn = kindsOf({
    Question: { emoji: '🤔' },
    Option: { lineIcon: 'flag' },
    For: { lineIcon: 'check' },
    Against: { emoji: '👎', emojiShow: 'color' },
  })

  it('Copy as text writes + and – for For and Against drawn with another icon', () => {
    expect(mapAsText(doc, { kinds: redrawn })).toBe(mapAsText(doc, { kinds: kindsOf() }))
    expect(mapAsText(doc, { kinds: redrawn })).toContain('+ Shorter')
    expect(mapAsText(doc, { kinds: redrawn })).toContain('– Steeper')
  })

  it('a question’s options are still drawn side by side', () => {
    const q = doc.nodes[0]!
    expect(sideBySide(q, doc.nodes.filter((x) => x.parentId === 'Q'), redrawn)).toBe(true)
  })

  it('a pasted + and – still name For and Against', () => {
    const start: MapDoc = { ...doc, nodes: [n('x', null, 0, '', { at: { x: 0, y: 0 } })] }
    const out = pasteBranches(start, 'x', parseOutlinePaste('+ Good\n– Bad\n') ?? [], redrawn)
    expect(out.doc.nodes.filter((x) => x.text !== '').map((x) => [x.text, x.kindId])).toEqual([['Good', 3], ['Bad', 4]])
  })
})

describe('a type’s meaning is its own, apart from its icon', () => {
  const n = (id: string, parentId: string | null, order: number, text: string, over: Partial<MapNode> = {}): MapNode => ({ id, parentId, order, role: 'item', text, ...over })
  const doc: MapDoc = {
    name: 'M', sortOrder: 0, view: 'canvas', createdAt: new Date(), modifiedAt: new Date(),
    nodes: [
      n('Q', null, 0, 'Which stall?', { role: 'part', kindId: 1, at: { x: 0, y: 0 } }),
      n('O1', 'Q', 0, 'Cakes', { role: 'part', kindId: 2 }),
      n('O2', 'Q', 1, 'Plants', { role: 'part', kindId: 2 }),
      n('a', 'O1', 0, 'Easy to sell', { kindId: 3 }),
      n('b', 'O1', 1, 'Needs a fridge', { kindId: 4 }),
    ],
    links: [],
  }
  // Every starter's glyph swapped for another built-in glyph: the meanings stay.
  const reglyphed = kindsOf({
    Question: { icon: 'idea' },
    Option: { icon: 'risk' },
    For: { icon: 'against' },
    Against: { icon: 'for' },
  })

  it('five starters carry their meaning; the others none', () => {
    expect(MAP_STARTER_KINDS.map((k) => k.meaning)).toEqual([null, null, 'question', null, 'risk', 'option', 'for', 'against'])
  })

  it('a changed glyph, another built-in one included, changes nothing a type does', () => {
    expect(mapAsText(doc, { kinds: reglyphed })).toContain('+ Easy to sell')
    expect(mapAsText(doc, { kinds: reglyphed })).toContain('– Needs a fridge')
    expect(sideBySide(doc.nodes[0]!, doc.nodes.filter((x) => x.parentId === 'Q'), reglyphed)).toBe(true)
    const start: MapDoc = { ...doc, nodes: [n('x', null, 0, '', { at: { x: 0, y: 0 } })] }
    const out = pasteBranches(start, 'x', parseOutlinePaste('+ Good\n– Bad\n') ?? [], reglyphed)
    expect(out.doc.nodes.filter((x) => x.text !== '').map((x) => [x.text, x.kindId])).toEqual([['Good', 3], ['Bad', 4]])
  })

  it('a type with no meaning drawn with the For glyph is not For', () => {
    const plain = kindsOf({ For: { meaning: null }, Risk: { icon: 'for', meaning: null } })
    expect(mapKindMeaning(plain[2])).toBeNull()
    expect(mapKindMeaning(plain[4])).toBeNull()
    expect(mapAsText(doc, { kinds: plain })).toContain('- For: Easy to sell')
  })

  it('a type stored before types had a meaning gets its glyph’s, on read and in the import', async () => {
    expect(mapKindMeaning({ icon: 'against' })).toBe('against')
    expect(mapKindMeaning({ icon: 'idea' })).toBeNull()
    await db.mapKinds.bulkAdd([
      { id: 1, name: 'Yes', icon: 'for', color: '#4fb286', sortOrder: 0 },
      { id: 2, name: 'Ask', icon: 'question', lineIcon: 'flag', color: '#5b8def', sortOrder: 1 },
      { id: 3, name: 'Hm', icon: 'risk', color: '#e9a23b', sortOrder: 2 },
    ])
    await db.maps.add({ id: 1, name: 'M', sortOrder: 0, view: 'outline', nodes: [], links: [], createdAt: new Date(), modifiedAt: new Date() })
    expect((await mapRepository.getKinds()).map((k) => k.meaning)).toEqual(['for', 'question', 'risk'])
  })

  it('the import keeps a meaning, keeps none, and drops one that doesn’t read with a fix (the glyph’s then)', () => {
    const prepared = prepareImport(fileWith({ mapKinds: [
      { id: 1, name: 'Pro', icon: 'idea', meaning: 'for', color: '#4fb286', sortOrder: 0 },
      { id: 2, name: 'Plain', icon: 'for', meaning: null, color: '#4fb286', sortOrder: 1 },
      { id: 3, name: 'Odd', icon: 'against', meaning: 'maybe', color: '#e07a9a', sortOrder: 2 },
      { id: 4, name: 'Odder', icon: 'idea', meaning: 7, color: '#7ec4bc', sortOrder: 3 },
    ] }))
    if (!prepared.ok) throw new Error(prepared.error)
    expect(prepared.data.mapKinds.map((k) => [k.name, k.meaning])).toEqual([['Pro', 'for'], ['Plain', null], ['Odd', 'against'], ['Odder', null]])
    expect(prepared.warnings).toEqual(['Fixed 2 map types: "Odd" (meaning dropped); "Odder" (meaning dropped)'])
  })
})
