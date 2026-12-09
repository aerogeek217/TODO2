/**
 * How the command palette orders its rows for a typed query: a row whose name
 * contains what was typed comes before one that matches only loosely (its
 * letters in order). Pure; the palette's search decides which rows are shown.
 */

/** How a row's name matches the query: at a word's start, inside a word, or only loosely. */
const MatchTier = { wordStart: 0, inWord: 1, loose: 2 } as const
type MatchTier = (typeof MatchTier)[keyof typeof MatchTier]

const WORD_CHAR = /[\p{L}\p{N}]/u

/** Lower case with runs of spaces as one, so `copy  map` reads as `copy map`. */
function normalize(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ')
}

/**
 * Where `query` is in `name`, ignoring case: `wordStart` when it starts a word
 * somewhere (the name's start, or after a character that is not a letter or
 * digit), `inWord` when it is only inside words, `loose` when the name does
 * not contain it.
 */
function matchTier(name: string, query: string): MatchTier {
  const q = normalize(query).trim()
  if (!q) return MatchTier.loose
  const n = normalize(name)
  let at = n.indexOf(q)
  if (at < 0) return MatchTier.loose
  while (at >= 0) {
    const before = at === 0 ? '' : n.charAt(at - 1)
    if (!before || !WORD_CHAR.test(before)) return MatchTier.wordStart
    at = n.indexOf(q, at + 1)
  }
  return MatchTier.inWord
}

/** A group of rows under its heading, the rows named by `name`. */
interface OrderableGroup<T extends { name: string }> {
  items: T[]
}

/**
 * `groups` ordered for `query`: inside each group the rows by their tier
 * (`matchTier`), ties keeping their order; then the groups by their best row,
 * ties keeping the groups' order (the palette's category order). An empty
 * query gives `groups` back unchanged.
 */
export function orderByMatch<T extends { name: string }, G extends OrderableGroup<T>>(groups: readonly G[], query: string): G[] {
  if (!query.trim()) return [...groups]
  const ranked = groups.map((group, index) => {
    const rows = group.items.map((item, i) => ({ item, i, tier: matchTier(item.name, query) }))
    rows.sort((a, b) => a.tier - b.tier || a.i - b.i)
    const best = rows.reduce<number>((min, r) => Math.min(min, r.tier), MatchTier.loose)
    return { group: { ...group, items: rows.map((r) => r.item) }, index, best }
  })
  ranked.sort((a, b) => a.best - b.best || a.index - b.index)
  return ranked.map((r) => r.group)
}
