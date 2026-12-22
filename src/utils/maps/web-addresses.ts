/** An address in running text: a scheme and `://`, or `www.`, up to a space, a quote or an angle bracket. */
const ADDRESS = /\b(?:[a-z][a-z0-9+.-]*:\/\/|www\.)[^\s<>"“”]+/gi

/** What ends an address only as the sentence's own punctuation; a closing bracket only when the address opened none. */
function withoutTail(address: string): string {
  let out = address
  for (;;) {
    const last = out.at(-1) ?? ''
    if (/[.,;:!?'’*_]/.test(last)) out = out.slice(0, -1)
    else if ((last === ')' && out.split('(').length < out.split(')').length) || (last === ']' && out.split('[').length < out.split(']').length)) out = out.slice(0, -1)
    else return out
  }
}

/** The addresses written in `texts`, in order, each once. They are only ever copied: Maps opens none. */
export function webAddresses(...texts: readonly (string | null | undefined)[]): string[] {
  const found = texts.flatMap((text) => text?.match(ADDRESS) ?? []).map(withoutTail)
  return [...new Set(found)].filter((a) => !/(?:\/\/|^www\.?)$/i.test(a))
}
