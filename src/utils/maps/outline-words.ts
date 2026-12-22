import type { MapNode } from '../../models/maps/map-doc'

/**
 * How Copy as text writes words that would read as something else when
 * pasted, and how a paste reads them back. Pure.
 *
 * - Words that start like a list mark, a heading or a task box, or like a
 *   type's name and a colon, get Markdown's backslash: `1\. Discovery`,
 *   `Decision\: paint it`. Words that hold such a backslash of their own get
 *   one more, so taking one off always gives the words back.
 * - A line's other end is named by its words. Where several nodes have them,
 *   which one is said after: `Chairs [2 of 3]`, counted down the text.
 */

/** What a line may start with that a paste would take off: a list mark or a heading's `#`s (alone or before a space), a task box, a rule. */
const LEAD = String.raw`(?:[-–*•+‣◦]|#{1,6})(?:\s|$)|\[[ xX]\]\s|-{3,}$|\*{3,}$|_{3,}$`
const STARTS_AS_MARK = new RegExp(`^(?=${LEAD})`)
const STARTS_AS_BOX = /^(?=\[[ xX]\]\s)/
const ESCAPED_LEAD = new RegExp(String.raw`^\\(?=\\*(?:${LEAD}))`)
const NUMBER = /^(\d{1,3})(?=[.)](?:\s|$))/
const ESCAPED_NUMBER = /^(\d{1,3}\\*)\\(?=[.)](?:\s|$))/
const NAME = /^([^:\\]{1,100})(?=:\s)/
const ESCAPED_NAME = /^([^:\\]{1,100}\\*)\\(?=:\s)/
const REF_WORDS = ['see also', 'then']

/** `words` as written first on their line, or after a list mark (`marked`), so that a paste reads them as words. */
export function escapeWords(words: string, { marked, kindNames }: { marked: boolean; kindNames: readonly string[] }): string {
  for (const escaped of [ESCAPED_LEAD, ESCAPED_NUMBER, ESCAPED_NAME]) {
    if (escaped.test(words)) return words.replace(escaped, (m) => `${m}\\`)
  }
  if ((marked ? STARTS_AS_BOX : STARTS_AS_MARK).test(words)) return `\\${words}`
  if (!marked && NUMBER.test(words)) return words.replace(NUMBER, '$1\\')
  const name = NAME.exec(words)?.[1]?.trim().toLowerCase()
  const taken = name !== undefined && [...kindNames, ...(marked ? [] : REF_WORDS)].some((k) => k.trim().toLowerCase() === name)
  return taken ? words.replace(NAME, '$1\\') : words
}

/** `text` without the backslash `escapeWords` put in. */
export function unescapeWords(text: string): string {
  if (ESCAPED_LEAD.test(text)) return text.slice(1)
  return text.replace(ESCAPED_NUMBER.test(text) ? ESCAPED_NUMBER : ESCAPED_NAME, '$1')
}

/** What a reference may say: the words of its other end, which of the nodes with those words it is, and the line's label. */
interface RefReading {
  words: string
  which?: { nth: number; of: number }
  label?: string
}

/** Every way to read a reference's text, the likeliest first: all of it words, then the shortest label in brackets, then a longer one. */
export function refReadings(text: string): RefReading[] {
  const plain: RefReading[] = [{ words: text }]
  if (text.endsWith(')')) {
    for (let i = text.lastIndexOf(' ('); i > 0; i = text.lastIndexOf(' (', i - 1)) {
      plain.push({ words: text.slice(0, i).trimEnd(), label: text.slice(i + 2, -1) })
    }
  }
  return plain.flatMap((r) => {
    const m = /^(.*\S) \[(\d+) of (\d+)\]$/.exec(r.words)
    return m ? [r, { ...r, words: m[1] ?? '', which: { nth: Number(m[2]), of: Number(m[3]) } }] : [r]
  })
}

/** A node as the text writes it: its id and its words. */
export interface WrittenNode {
  id: string
  words: string
}

/** The text of a reference to `to`, among the nodes the text holds (`written`, down the text); which one is said only where the words don't. */
export function refText(to: WrittenNode, label: string | undefined, written: readonly WrittenNode[]): string {
  const tail = label ? ` (${label})` : ''
  const same = written.filter((w) => w.words === to.words)
  const nth = same.findIndex((w) => w.id === to.id) + 1
  if (nth === 0) return `${to.words}${tail}`
  // The words and the label may read together as another node's words.
  const read = refReadings(`${to.words}${tail}`).find((r) => written.some((w) => w.words === r.words))
  return same.length === 1 && read?.words === to.words ? `${to.words}${tail}` : `${to.words} [${nth} of ${same.length}]${tail}`
}

/** The node reading `r` names among `nodes`: the one it counts to when as many have its words, else an item before a box. */
export function readRef(r: RefReading, nodes: readonly MapNode[]): MapNode | undefined {
  const all = nodes.filter((n) => n.text === r.words)
  if (r.which && all.length === r.which.of) return all[r.which.nth - 1]
  return all.find((n) => n.role === 'item') ?? all[0]
}
