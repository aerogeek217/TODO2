/**
 * `s` on one line: every whitespace run (line breaks, tabs, no-break spaces)
 * becomes one space, and the ends are trimmed.
 */
export function collapseWhitespace(s: string): string {
  return s.replace(/\s+/g, ' ').trim()
}

/** `1 task` / `3 tasks`: the count and its word, `many` for any count but 1. */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}


/** `s` cut to `max` characters with an ellipsis, for an undo entry's name, a prompt or a dialog's subline. */
export function shortTitle(s: string, max = 40): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}

/**
 * `s` as its leading whitespace, the rest, and its trailing whitespace
 * (all-space text is all lead). By `trimStart` / `trimEnd` lengths, not an
 * `^(\s*)(.*?)(\s*)$` regex — that backtracks quadratically on a long space
 * run before a non-space (cr31 L2).
 */
export function splitEdgeSpace(s: string): { lead: string; core: string; trail: string } {
  const start = s.length - s.trimStart().length
  if (start === s.length) return { lead: s, core: '', trail: '' }
  const end = s.trimEnd().length
  return { lead: s.slice(0, start), core: s.slice(start, end), trail: s.slice(end) }
}
