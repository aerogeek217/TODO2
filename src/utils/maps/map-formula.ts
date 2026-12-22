import { MAP_FORMULA_MAX, type MapGridColumn } from '../../models/maps/map-doc'

/**
 * A table's formulas, pure: read (`tokenizeFormula`, `parseFormula`) and
 * worked out (`evaluateFormula`), with nothing run as code.
 *
 * A formula is text that starts with `=`: numbers, `+ - * /`, a leading
 * minus, brackets, the table's column names, and `sum`, `min`, `max`, `avg`,
 * `count` and `round(x, digits)`.
 *
 * - **A name** is one of the table's added columns, whatever its case, the
 *   longest that fits first. One that holds a character of the grammar
 *   (`+ - * / ( ) [ ] , =`) or starts with a digit is written in square
 *   brackets: `[Cost (k)]`. Of two columns with one name the first is meant.
 * - **A name alone** is this row's cell in that column. A blank cell or one
 *   that is no number is nothing, and anything worked out from nothing is
 *   nothing: an empty cell, never a fault.
 * - **`sum(Name)`** with one bare name works across rows (`FormulaScope.rows`
 *   says which), skipping what is nothing; with any other arguments a
 *   function works across the values given.
 * - **A fault** (`FormulaFault`: a name that is no column, a division by
 *   zero, a formula that does not read) is a value, with its reason in
 *   words. Nothing here throws.
 */

/** The functions a formula can call. */
type FormulaFunction = 'sum' | 'min' | 'max' | 'avg' | 'count' | 'round'

const FUNCTIONS: readonly FormulaFunction[] = ['sum', 'min', 'max', 'avg', 'count', 'round']

/** Metadata for formula editor function suggestions. */
const FORMULA_FUNCTION_INFO: readonly { name: FormulaFunction; signature: string; description: string }[] = [
  { name: 'sum', signature: 'sum(Column)', description: 'Total across rows or values' },
  { name: 'avg', signature: 'avg(Column)', description: 'Average across rows or values' },
  { name: 'min', signature: 'min(Column)', description: 'Lowest value' },
  { name: 'max', signature: 'max(Column)', description: 'Highest value' },
  { name: 'count', signature: 'count(Column)', description: 'Count of numbers' },
  { name: 'round', signature: 'round(value, decimals)', description: 'Round to decimal places' },
]

type Operator = '+' | '-' | '*' | '/'
type Mark = Operator | '(' | ')' | ','

/** A formula that cannot be worked out, and why, in words a cell's tooltip shows. */
export interface FormulaFault {
  fault: string
}

/** What a formula works out to: a number, nothing (an empty cell), or a fault. */
export type FormulaValue = number | null | FormulaFault

export function isFormulaFault(v: unknown): v is FormulaFault {
  return typeof v === 'object' && v !== null && 'fault' in v
}

/** Why a cell that leads back to itself shows nothing. */
export const FORMULA_CYCLE = 'Refers to itself'

const fault = (reason: string): FormulaFault => ({ fault: reason })

/** Whether a cell's text (or a column's formula) is a formula: it starts with `=`. */
export function isFormula(text: string | undefined): text is string {
  return text !== undefined && text.trimStart().startsWith('=')
}

/**
 * A column's formula as stored, from what was typed: trimmed, with its `=`
 * (added when left out). Null for a blank one (no formula) and for one past
 * `MAP_FORMULA_MAX`.
 */
export function storedFormula(typed: string): string | null {
  const t = typed.trim()
  const body = t.startsWith('=') ? t.slice(1).trim() : t
  if (body === '') return null
  const formula = `=${body}`
  return formula.length > MAP_FORMULA_MAX ? null : formula
}

/** Whether `v` is a column formula as stored (`storedFormula` would leave it as it is). */
export function isStoredFormula(v: unknown): v is string {
  return typeof v === 'string' && storedFormula(v) === v
}

// ── Reading ──────────────────────────────────────────────────────────────

/** A piece of a formula and where it is in its text (`end` exclusive). */
type FormulaToken = { start: number; end: number } & (
  | { kind: 'number'; value: number }
  | { kind: 'mark'; mark: Mark }
  | { kind: 'function'; name: FormulaFunction }
  /** A column's name, bare or in square brackets. */
  | { kind: 'column'; id: string }
  /** A name no column has. */
  | { kind: 'unknown'; name: string }
  /** Text the grammar has no place for; `why` says so in words. */
  | { kind: 'bad'; why: string }
)

const MARKS = '+-*/(),'
/** What a bare name cannot hold: the grammar's own characters. */
const GRAMMAR = /[-+*/()[\],=]/
const DIGIT = /[0-9]/
const SPACE = /\s/

/** Whether a name can start at `ch` (not a space, a digit, a point or a character of the grammar). */
function startsName(ch: string): boolean {
  return !SPACE.test(ch) && !DIGIT.test(ch) && ch !== '.' && !GRAMMAR.test(ch)
}

/** Whether `ch` goes on a name already begun (so `Costs` is not the column `Cost`). */
function continuesName(ch: string | undefined): boolean {
  return ch !== undefined && !SPACE.test(ch) && !GRAMMAR.test(ch)
}

/** Whether a column named `name` can be written without square brackets. */
function writtenBare(name: string): boolean {
  const first = name[0]
  return first !== undefined && startsName(first) && !GRAMMAR.test(name)
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/**
 * The column named in square brackets at `[` (`at`) of `text`, and where its
 * `]` ends: the longest name that fits, so a name may hold brackets of its
 * own (`[Cost [est]]`); of equal ones, the first column.
 */
function columnInBrackets(text: string, at: number, columns: readonly MapGridColumn[]): { id: string; end: number } | null {
  let from = at + 1
  while (SPACE.test(text.charAt(from))) from++
  let found: { id: string; end: number; length: number } | null = null
  for (const c of columns) {
    const name = c.name.trim()
    if (name.length <= (found?.length ?? 0) || !sameName(text.slice(from, from + name.length), name)) continue
    let end = from + name.length
    while (SPACE.test(text.charAt(end))) end++
    if (text[end] === ']') found = { id: c.id, end: end + 1, length: name.length }
  }
  return found
}

/** Where the bracket opened at `at` closes, the pairs inside it passed over; its first `]` when they do not pair, -1 with none. */
function closingBracket(text: string, at: number): number {
  let depth = 0
  for (let i = at; i < text.length; i++) {
    if (text[i] === '[') depth++
    else if (text[i] === ']' && --depth === 0) return i
  }
  return text.indexOf(']', at)
}

/** Where the bracket still open at the end of `text` was opened (-1: none), whole references passed over. */
function openBracketIn(text: string, columns: readonly MapGridColumn[]): number {
  let i = 0
  while (i < text.length) {
    if (text[i] !== '[') {
      i++
      continue
    }
    const end = columnInBrackets(text, i, columns)?.end ?? closingBracket(text, i) + 1
    if (end === 0) return i
    i = end
  }
  return -1
}

/**
 * The pieces of formula `text` (from after its `=`; all of it when it has
 * none), each with its place in the text. It never fails: a name no column
 * has is an `unknown` piece, anything else that does not read a `bad` one.
 */
export function tokenizeFormula(text: string, columns: readonly MapGridColumn[]): FormulaToken[] {
  const tokens: FormulaToken[] = []
  // The longest name that fits wins; of equal ones, the first column.
  const bare = columns.filter((c) => writtenBare(c.name)).sort((a, b) => b.name.length - a.name.length)
  const lead = text.length - text.trimStart().length
  let i = text.startsWith('=', lead) ? lead + 1 : lead
  while (i < text.length) {
    const ch = text.charAt(i)
    if (SPACE.test(ch)) {
      i++
      continue
    }
    if (MARKS.includes(ch)) {
      tokens.push({ kind: 'mark', mark: ch as Mark, start: i, end: i + 1 })
      i++
      continue
    }
    const number = /^(?:\d+(?:\.\d*)?|\.\d+)/.exec(text.slice(i))?.[0]
    if (number !== undefined) {
      tokens.push({ kind: 'number', value: Number(number), start: i, end: i + number.length })
      i += number.length
      continue
    }
    if (ch === '[') {
      const held = columnInBrackets(text, i, columns)
      if (held) {
        tokens.push({ kind: 'column', id: held.id, start: i, end: held.end })
        i = held.end
        continue
      }
      const close = closingBracket(text, i)
      if (close < 0) {
        tokens.push({ kind: 'bad', why: 'Missing ]', start: i, end: text.length })
        break
      }
      tokens.push({ kind: 'unknown', name: text.slice(i + 1, close).trim(), start: i, end: close + 1 })
      i = close + 1
      continue
    }
    if (!startsName(ch)) {
      tokens.push({ kind: 'bad', why: `Can’t read “${ch}”`, start: i, end: i + 1 })
      i++
      continue
    }
    // A function is its name with a bracket after it; anything else that fits is a column.
    const word = /^[A-Za-z]+/.exec(text.slice(i))?.[0] ?? ''
    const fn = FUNCTIONS.find((f) => f === word.toLowerCase())
    if (fn !== undefined && text.slice(i + word.length).trimStart().startsWith('(')) {
      tokens.push({ kind: 'function', name: fn, start: i, end: i + word.length })
      i += word.length
      continue
    }
    const column = bare.find((c) => sameName(text.slice(i, i + c.name.length), c.name) && !continuesName(text[i + c.name.length]))
    if (column) {
      tokens.push({ kind: 'column', id: column.id, start: i, end: i + column.name.length })
      i += column.name.length
      continue
    }
    let end = i + 1
    while (continuesName(text[end])) end++
    tokens.push({ kind: 'unknown', name: text.slice(i, end), start: i, end })
    i = end
  }
  return tokens
}

/** A formula as read: what `evaluateFormula` works out. */
export type FormulaNode =
  | { kind: 'number'; value: number }
  | { kind: 'column'; id: string }
  | { kind: 'negate'; of: FormulaNode }
  | { kind: 'binary'; op: Operator; left: FormulaNode; right: FormulaNode }
  | { kind: 'call'; name: FormulaFunction; args: FormulaNode[] }

/** How a piece reads in a reason. */
function written(t: FormulaToken, text: string): string {
  return text.slice(t.start, t.end)
}

/**
 * Reads formula `text` against the table's `columns`: what to work out, or
 * the fault that says why it does not read (the first one met).
 */
export function parseFormula(text: string, columns: readonly MapGridColumn[]): FormulaNode | FormulaFault {
  const tokens = tokenizeFormula(text, columns)
  if (tokens.length === 0) return fault('Nothing to work out')
  for (const t of tokens) {
    if (t.kind === 'bad') return fault(t.why)
    if (t.kind === 'unknown') return fault(`No column named “${t.name}”`)
  }
  let at = 0
  const peek = () => tokens[at]
  const isMark = (t: FormulaToken | undefined, ...marks: Mark[]): t is FormulaToken & { kind: 'mark' } => t?.kind === 'mark' && marks.includes(t.mark)
  const unexpected = (t: FormulaToken | undefined) => fault(t === undefined ? 'Ends too soon' : `Can’t read “${written(t, text)}” there`)

  const primary = (): FormulaNode | FormulaFault => {
    const t = peek()
    if (t === undefined) return unexpected(t)
    if (t.kind === 'number') {
      at++
      return { kind: 'number', value: t.value }
    }
    if (t.kind === 'column') {
      at++
      return { kind: 'column', id: t.id }
    }
    if (isMark(t, '(')) {
      at++
      const inner = sum()
      if (isFormulaFault(inner)) return inner
      if (!isMark(peek(), ')')) return fault('Missing )')
      at++
      return inner
    }
    if (t.kind === 'function') {
      at += 2 // its name and the bracket the tokenizer saw after it
      const args: FormulaNode[] = []
      if (isMark(peek(), ')')) {
        at++
      } else {
        for (;;) {
          const arg = sum()
          if (isFormulaFault(arg)) return arg
          args.push(arg)
          if (isMark(peek(), ',')) {
            at++
            continue
          }
          if (!isMark(peek(), ')')) return fault('Missing )')
          at++
          break
        }
      }
      if (t.name === 'round' ? args.length < 1 || args.length > 2 : args.length < 1) {
        return fault(t.name === 'round' ? 'round takes a value, then how many decimals' : `${t.name} needs a value`)
      }
      return { kind: 'call', name: t.name, args }
    }
    return unexpected(t)
  }

  const unary = (): FormulaNode | FormulaFault => {
    const t = peek()
    if (isMark(t, '-', '+')) {
      at++
      const of = unary()
      if (isFormulaFault(of)) return of
      return t.mark === '-' ? { kind: 'negate', of } : of
    }
    return primary()
  }

  const product = (): FormulaNode | FormulaFault => {
    let left = unary()
    for (let t = peek(); !isFormulaFault(left) && isMark(t, '*', '/'); t = peek()) {
      at++
      const right = unary()
      if (isFormulaFault(right)) return right
      left = { kind: 'binary', op: t.mark as Operator, left, right }
    }
    return left
  }

  function sum(): FormulaNode | FormulaFault {
    let left = product()
    for (let t = peek(); !isFormulaFault(left) && isMark(t, '+', '-'); t = peek()) {
      at++
      const right = product()
      if (isFormulaFault(right)) return right
      left = { kind: 'binary', op: t.mark as Operator, left, right }
    }
    return left
  }

  const node = sum()
  if (isFormulaFault(node)) return node
  return at < tokens.length ? unexpected(peek()) : node
}

/** The columns formula `node` names, each once, in the order met. */
export function formulaColumns(node: FormulaNode): string[] {
  const out = new Set<string>()
  const walk = (n: FormulaNode) => {
    if (n.kind === 'column') out.add(n.id)
    else if (n.kind === 'negate') walk(n.of)
    else if (n.kind === 'binary') {
      walk(n.left)
      walk(n.right)
    } else if (n.kind === 'call') n.args.forEach(walk)
  }
  walk(node)
  return [...out]
}

// ── Working out ──────────────────────────────────────────────────────────

/** Where a formula is worked out: the row it is in, and the rows a function with one bare name works across. */
export interface FormulaScope {
  /** This row's cell in column `columnId`. */
  cell: (columnId: string) => FormulaValue
  /** The cells of column `columnId` in the rows `sum(Name)` works across. */
  rows: (columnId: string) => readonly FormulaValue[]
}

/** The most decimals `round` keeps, either way. */
const ROUND_LIMIT = 10

/** `value` to `digits` decimals (a negative count rounds to tens, hundreds, …), a half away from zero. */
export function roundTo(value: number, digits: number): number {
  const d = Math.max(-ROUND_LIMIT, Math.min(ROUND_LIMIT, Math.round(digits)))
  // Past this size a number has no decimals left to round.
  if (!Number.isFinite(value) || (d >= 0 && Math.abs(value) >= 1e15)) return value
  const written = String(Math.abs(value))
  let rounded: number
  if (written.includes('e')) {
    // Too small or too large to be written out in full.
    const scale = 10 ** d
    rounded = Math.round(Math.abs(value) * scale) / scale
  } else {
    // The point is moved in the number's text, so 1.005 to two decimals is 1.01, not 1.
    rounded = Number(`${Math.round(Number(`${written}e${d}`))}e${-d}`)
  }
  if (!Number.isFinite(rounded)) return value
  return rounded === 0 ? 0 : Math.sign(value) * rounded
}

/** A worked-out number, or the fault of one too large to be one. */
function finite(n: number): FormulaValue {
  return Number.isFinite(n) ? n : fault('Too large to work out')
}

/** Works formula `node` out in `scope`: a number, nothing, or a fault. */
export function evaluateFormula(node: FormulaNode, scope: FormulaScope): FormulaValue {
  switch (node.kind) {
    case 'number':
      return node.value
    case 'column':
      return scope.cell(node.id)
    case 'negate': {
      const v = evaluateFormula(node.of, scope)
      return typeof v === 'number' ? -v : v
    }
    case 'binary': {
      const l = evaluateFormula(node.left, scope)
      if (isFormulaFault(l)) return l
      const r = evaluateFormula(node.right, scope)
      if (isFormulaFault(r)) return r
      if (l === null || r === null) return null
      if (node.op === '+') return finite(l + r)
      if (node.op === '-') return finite(l - r)
      if (node.op === '*') return finite(l * r)
      return r === 0 ? fault('Divides by zero') : finite(l / r)
    }
    case 'call': {
      if (node.name === 'round') {
        const [of, places] = node.args
        const v = of ? evaluateFormula(of, scope) : null
        if (isFormulaFault(v)) return v
        const d = places ? evaluateFormula(places, scope) : 0
        if (isFormulaFault(d)) return d
        return v === null || d === null ? null : roundTo(v, d)
      }
      const [only] = node.args
      const values = node.args.length === 1 && only?.kind === 'column' ? scope.rows(only.id) : node.args.map((a) => evaluateFormula(a, scope))
      const numbers: number[] = []
      for (const v of values) {
        if (isFormulaFault(v)) return v
        if (v !== null) numbers.push(v)
      }
      if (node.name === 'count') return numbers.length
      if (numbers.length === 0) return null
      if (node.name === 'min') return Math.min(...numbers)
      if (node.name === 'max') return Math.max(...numbers)
      const total = numbers.reduce((a, b) => a + b, 0)
      return finite(node.name === 'avg' ? total / numbers.length : total)
    }
  }
}

/**
 * The decimals a formula asks for itself: `round(x, digits)` as the whole
 * formula shows `digits` of them (none for a negative count). Undefined for
 * any other formula, which shows what its number needs.
 */
export function formulaDecimals(node: FormulaNode, scope: FormulaScope): number | undefined {
  if (node.kind !== 'call' || node.name !== 'round') return undefined
  const places = node.args[1]
  const d = places ? evaluateFormula(places, scope) : 0
  return typeof d === 'number' ? Math.max(0, Math.min(ROUND_LIMIT, Math.round(d))) : undefined
}

/**
 * Formats a reference to `column` in `columns`: bare when it parses cleanly
 * back to `column.id`, else bracketed as `[Name]`.
 */
export function formatColumnRef(column: Pick<MapGridColumn, 'id' | 'name'>, columns: readonly MapGridColumn[]): string {
  if (writtenBare(column.name)) {
    const tokens = tokenizeFormula(`=${column.name}`, columns)
    if (tokens.length === 1 && tokens[0]?.kind === 'column' && tokens[0].id === column.id) return column.name
  }
  return `[${column.name}]`
}

/** One autocomplete suggestion while editing a formula. */
export interface FormulaSuggestion {
  kind: 'column' | 'function'
  id: string
  label: string
  detail?: string
  /** Text inserted into the formula (`Column`, `[My Col]`, or `sum(`). */
  insert: string
}

/** Active autocomplete state at the caret. */
export interface FormulaCompletion {
  replaceStart: number
  replaceEnd: number
  /** True when the fragment at the caret already resolves to a complete valid column name. */
  exactColumn: boolean
  items: FormulaSuggestion[]
}

/**
 * Where the name being typed at `pos` starts when it runs over more than its
 * last word (which starts at `wordStart`): the earliest start of a word, back
 * to `from` and short of any character of the grammar, from which the text up
 * to `pos` begins the name of a column that is written bare. Null when no
 * earlier word belongs to it.
 */
function nameStart(text: string, from: number, wordStart: number, pos: number, columns: readonly MapGridColumn[]): number | null {
  const names = columns.filter((c) => writtenBare(c.name)).map((c) => c.name.toLowerCase())
  let found: number | null = null
  for (let at = wordStart - 1; at >= from; at--) {
    const ch = text.charAt(at)
    if (GRAMMAR.test(ch)) break
    if (SPACE.test(ch) || (at > from && continuesName(text[at - 1])) || !startsName(ch)) continue
    const typed = text.slice(at, pos).toLowerCase()
    if (names.some((name) => name.startsWith(typed))) found = at
  }
  return found
}

/**
 * Suggests valid column names and supported functions for the partial name
 * ending at `caret` in formula `text`. A name of several words is one name.
 */
export function formulaSuggestions(
  text: string,
  caret: number,
  columns: readonly MapGridColumn[],
  opts: { always?: boolean; excludeColumnId?: string } = {},
): FormulaCompletion | null {
  const lead = text.length - text.trimStart().length
  const hasEq = text.startsWith('=', lead)
  if (!opts.always && !hasEq) return null
  const bodyStart = hasEq ? lead + 1 : lead
  const pos = Math.max(bodyStart, Math.min(caret, text.length))
  if (pos < bodyStart) return null

  const before = text.slice(bodyStart, pos)
  const openBracket = openBracketIn(before, columns)
  const inBracket = openBracket >= 0

  let replaceStart: number
  let query: string
  if (inBracket) {
    replaceStart = bodyStart + openBracket
    query = before.slice(openBracket + 1)
  } else {
    let start = pos
    while (start > bodyStart && continuesName(text[start - 1])) start--
    if (start === pos) return null
    // A name of several words (`Unit cost`) is one name: the words before the caret's that begin a column's
    // name with it are part of what is being typed, so its completion replaces all of them.
    const named = nameStart(text, bodyStart, start, pos, columns)
    replaceStart = named ?? start
    query = text.slice(replaceStart, pos)
    if (named === null && /^\d/.test(query)) return null
  }

  const q = query.trim().toLowerCase()
  const allowedCols = columns.filter((c) => c.id !== opts.excludeColumnId)
  const colMatches = allowedCols
    .filter((c) => q === '' || c.name.toLowerCase().includes(q))
    .sort((a, b) => {
      const aStarts = a.name.toLowerCase().startsWith(q) ? 0 : 1
      const bStarts = b.name.toLowerCase().startsWith(q) ? 0 : 1
      return aStarts - bStarts || a.name.localeCompare(b.name)
    })
    .map((c): FormulaSuggestion => ({
      kind: 'column',
      id: c.id,
      label: c.name,
      detail: 'Column',
      insert: formatColumnRef(c, columns),
    }))

  const fnMatches = inBracket
    ? []
    : FORMULA_FUNCTION_INFO
      .filter((f) => f.name.includes(q))
      .sort((a, b) => (a.name.startsWith(q) ? 0 : 1) - (b.name.startsWith(q) ? 0 : 1))
      .map((f): FormulaSuggestion => ({
        kind: 'function',
        id: f.name,
        label: f.signature,
        detail: f.description,
        insert: `${f.name}(`,
      }))

  const items = [...colMatches, ...fnMatches]
  if (items.length === 0) return null

  const fragment = text.slice(replaceStart, pos)
  const exactColumn = !inBracket && colMatches.some((c) => c.insert.toLowerCase() === fragment.toLowerCase())
  if (exactColumn && items.length === 1) return null

  const replaceEnd = inBracket && text[pos] === ']' ? pos + 1 : pos
  return { replaceStart, replaceEnd, exactColumn, items }
}

/**
 * Inserts an escaped column reference `ref` at `[selStart, selEnd]` while
 * composing a formula, keeping adjacent tokens separated cleanly.
 */
export function insertFormulaRef(text: string, selStart: number, selEnd: number, ref: string): { value: string; caret: number } {
  const start = Math.max(0, Math.min(selStart, text.length))
  const end = Math.max(start, Math.min(selEnd, text.length))
  const before = text.slice(0, start)
  const after = text.slice(end)
  const prev = before.at(-1)
  const next = after[0]
  const padBefore = prev !== undefined && !SPACE.test(prev) && !MARKS.includes(prev) && prev !== '=' && prev !== '[' ? ' ' : ''
  const padAfter = next !== undefined && !SPACE.test(next) && !MARKS.includes(next) ? ' ' : ''
  const inserted = `${padBefore}${ref}${padAfter}`
  const value = `${before}${inserted}${after}`
  return { value, caret: before.length + padBefore.length + ref.length }
}

// ── A column's formula ───────────────────────────────────────────────────

/** What text does to a column's formula: sets it (as stored), takes it off (blank), or does not read (`fault` says why). */
type ColumnFormulaRead = { formula: string | null } | { fault: string }

/**
 * Reads `text` as the formula of column `columnId`, one of the table's
 * `columns`: the one rule for a formula typed in Formula… and one that
 * comes with a copied column's settings. Blank takes the formula off. A
 * formula past `MAP_FORMULA_MAX`, one that does not read (a name no column
 * of the table has, a fault of the language) and one that names its own
 * column (`FORMULA_CYCLE`) are faults.
 */
export function readColumnFormula(text: string, columnId: string, columns: readonly MapGridColumn[]): ColumnFormulaRead {
  if (text.trim().replace(/^=/, '').trim() === '') return { formula: null }
  const formula = storedFormula(text)
  if (formula === null) return { fault: `Longer than ${MAP_FORMULA_MAX} characters` }
  const parsed = parseFormula(formula, columns)
  if (isFormulaFault(parsed)) return { fault: parsed.fault }
  // The column's own name in its formula is every row's own cell: it would lead back to itself.
  if (formulaColumns(parsed).includes(columnId)) return { fault: FORMULA_CYCLE }
  return { formula }
}

// ── Renaming a column ────────────────────────────────────────────────────

/**
 * Formula `text` after column `columnId` of `columns` is renamed `name`:
 * each place that names it is rewritten, bare when the new name reads so
 * and still means that column, else in square brackets. The same text when
 * the formula does not name the column.
 */
export function formulaWithColumnRenamed(text: string, columns: readonly MapGridColumn[], columnId: string, name: string): string {
  const tokens = tokenizeFormula(text, columns)
  if (!tokens.some((t) => t.kind === 'column' && t.id === columnId)) return text
  const renamed = columns.map((c) => (c.id === columnId ? { ...c, name } : c))
  const named = (t: string, cols: readonly MapGridColumn[]) => tokenizeFormula(t, cols).map((k) => (k.kind === 'column' ? k.id : k.kind)).join(' ')
  const write = (as: string) => {
    let out = ''
    let from = 0
    for (const t of tokens) {
      if (t.kind !== 'column' || t.id !== columnId) continue
      out += text.slice(from, t.start) + as
      from = t.end
    }
    return out + text.slice(from)
  }
  if (writtenBare(name)) {
    const bare = write(name)
    if (named(bare, renamed) === named(text, columns)) return bare
  }
  return write(`[${name}]`)
}
