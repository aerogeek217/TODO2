import { describe, it, expect, vi, beforeEach } from 'vitest'
import { normalizeToMarkdown, mdToHtml, copyNotesRich, htmlToMarkdown, sanitizeHref, trimTrailingNewlines } from '../../services/notes-export'
import { expectWithin } from '../timing'

describe('normalizeToMarkdown', () => {
  it('converts ALL-CAPS lines into H2 headings', () => {
    const md = normalizeToMarkdown('MEETING NOTES\nbody text')
    expect(md).toBe('## MEETING NOTES\nbody text')
  })

  it('leaves mixed-case lines untouched', () => {
    const md = normalizeToMarkdown('Meeting notes\nbody')
    expect(md).toBe('Meeting notes\nbody')
  })

  it('skips ALL-CAPS lines that are too short (less than 3 uppercase letters)', () => {
    const md = normalizeToMarkdown('A B')
    expect(md).toBe('A B')
  })

  it('converts em-dash bullets to Markdown bullets', () => {
    const md = normalizeToMarkdown('— first\n– second\n• third')
    expect(md).toBe('- first\n- second\n- third')
  })

  it('preserves existing Markdown bullets and checkboxes', () => {
    const input = '- item\n- [ ] todo\n- [x] done'
    expect(normalizeToMarkdown(input)).toBe(input)
  })

  it('returns empty strings for blank lines', () => {
    const md = normalizeToMarkdown('hi\n\nthere')
    expect(md).toBe('hi\n\nthere')
  })
})

describe('mdToHtml', () => {
  it('renders headings, bullets, checkboxes, bold/italic, code, and links', () => {
    const input = [
      '## Meeting',
      '- item one',
      '- [ ] open task',
      '- [x] done task',
      '**bold** and *em* and `code` and [link](https://example.com)',
    ].join('\n')
    const html = mdToHtml(input)
    expect(html).toContain('<h2>Meeting</h2>')
    expect(html).toMatch(/<ul>\s*<li>item one<\/li>/)
    expect(html).toContain('<li>☐ open task</li>')
    expect(html).toContain('<li>☑ done task</li>')
    expect(html).toContain('<strong>bold</strong>')
    expect(html).toContain('<em>em</em>')
    expect(html).toContain('<code>code</code>')
    expect(html).toContain('<a href="https://example.com">link</a>')
  })

  it('closes the list on a blank line before switching to a paragraph', () => {
    const html = mdToHtml('- one\n- two\n\ntail')
    expect(html.match(/<\/ul>/g)?.length).toBe(1)
    expect(html).toContain('<p>tail</p>')
  })

  it('escapes HTML special chars inside plain text', () => {
    const html = mdToHtml('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;')
  })

  it('reads links before emphasis: a * or ` in a URL stays in the URL', () => {
    expect(mdToHtml('[docs](https://x.com/a*b*c) and *em*'))
      .toBe('<p><a href="https://x.com/a*b*c">docs</a> and <em>em</em></p>')
    expect(mdToHtml('[a](https://x.com/*) or [b](https://y.com/*)'))
      .toBe('<p><a href="https://x.com/*">a</a> or <a href="https://y.com/*">b</a></p>')
    expect(mdToHtml('[c](https://x.com/`q`)')).toBe('<p><a href="https://x.com/`q`">c</a></p>')
  })

  it('emphasis still wraps a link, and a link’s text', () => {
    expect(mdToHtml('**see [docs](https://x.com)**')).toBe('<p><strong>see <a href="https://x.com">docs</a></strong></p>')
    expect(mdToHtml('[**docs**](https://x.com) `code`')).toBe('<p><a href="https://x.com"><strong>docs</strong></a> <code>code</code></p>')
    expect(mdToHtml('`[a](u)`')).toBe('<p><code><a href="u">a</a></code></p>')
  })

  it('a NUL in the text is dropped, never read as a link', () => {
    expect(mdToHtml('a\u00000\u0000b [x](u)')).toBe('<p>a0b <a href="u">x</a></p>')
  })
})

describe('htmlToMarkdown', () => {
  it('converts headings h1–h3', () => {
    expect(htmlToMarkdown('<h1>A</h1><h2>B</h2><h3>C</h3>')).toBe('# A\n\n## B\n\n### C')
  })

  it('converts <ul><li> to dash bullets', () => {
    const md = htmlToMarkdown('<ul><li>one</li><li>two</li></ul>')
    expect(md).toBe('- one\n- two')
  })

  it('converts <ol><li> to numbered list', () => {
    const md = htmlToMarkdown('<ol><li>one</li><li>two</li></ol>')
    expect(md).toBe('1. one\n2. two')
  })

  it('converts checkbox list items to [ ] / [x]', () => {
    const md = htmlToMarkdown(
      '<ul><li><input type="checkbox"> open</li><li><input type="checkbox" checked> done</li></ul>',
    )
    expect(md).toContain('- [ ] open')
    expect(md).toContain('- [x] done')
  })

  it('converts <strong>/<b> to ** and <em>/<i> to *', () => {
    expect(htmlToMarkdown('<p><strong>bold</strong> and <em>italic</em></p>')).toBe('**bold** and *italic*')
    expect(htmlToMarkdown('<p><b>bold</b> and <i>italic</i></p>')).toBe('**bold** and *italic*')
  })

  it('converts inline <code> to backticks', () => {
    expect(htmlToMarkdown('<p>see <code>fn()</code></p>')).toBe('see `fn()`')
  })

  it('converts <a href> to Markdown link', () => {
    expect(htmlToMarkdown('<p><a href="https://x.com">X</a></p>')).toBe('[X](https://x.com)')
  })

  it('escapes brackets in a link’s text, so they can’t end it or start another link', () => {
    expect(htmlToMarkdown('<p><a href="https://x.com">see [1]</a></p>')).toBe('[see \\[1\\]](https://x.com)')
    expect(htmlToMarkdown('<p><a href="https://x.com">a](https://evil.example)[b</a></p>'))
      .toBe('[a\\](https://evil.example)\\[b](https://x.com)')
    expect(htmlToMarkdown('<p><a href="//evil.example/a">X</a></p>')).toBe('[X](#)')
  })

  it('escapes backslashes in a link’s text, so one can’t escape the bracket after it', () => {
    expect(htmlToMarkdown('<p><a href="https://x.com">a\\</a></p>')).toBe('[a\\\\](https://x.com)')
    expect(htmlToMarkdown('<p><a href="https://x.com">a\\](https://evil.example)[b</a></p>'))
      .toBe('[a\\\\\\](https://evil.example)\\[b](https://x.com)')
  })

  it('strips <script> tags', () => {
    const md = htmlToMarkdown('<p>before</p><script>alert(1)</script><p>after</p>')
    expect(md).not.toContain('alert')
    expect(md).not.toContain('script')
    expect(md).toContain('before')
    expect(md).toContain('after')
  })

  it('passes through unknown tags to their text content', () => {
    expect(htmlToMarkdown('<custom>text</custom>')).toBe('text')
  })

  it('round-trips mdToHtml(htmlToMarkdown(html)) for a known-good fixture', () => {
    const html = '<h2>Title</h2><ul><li>alpha</li><li>beta</li></ul><p><strong>bold</strong></p>'
    const md = htmlToMarkdown(html)
    const roundTripped = mdToHtml(md)
    expect(roundTripped).toContain('<h2>Title</h2>')
    expect(roundTripped).toContain('<li>alpha</li>')
    expect(roundTripped).toContain('<li>beta</li>')
    expect(roundTripped).toContain('<strong>bold</strong>')
  })
})

describe('sanitizeHref', () => {
  it('returns # for javascript: scheme', () => {
    expect(sanitizeHref('javascript:alert(1)')).toBe('#')
  })

  it('is case-insensitive on the scheme', () => {
    expect(sanitizeHref('JAVASCRIPT:alert(1)')).toBe('#')
    expect(sanitizeHref('JavaScript:void(0)')).toBe('#')
  })

  it('strips leading whitespace / control chars before scheme check', () => {
    expect(sanitizeHref(' javascript:alert(1)')).toBe('#')
    expect(sanitizeHref('\tjavascript:alert(1)')).toBe('#')
    expect(sanitizeHref('java\tscript:alert(1)')).toBe('#')
    expect(sanitizeHref('\u0000javascript:alert(1)')).toBe('#')
  })

  it('rejects data:, vbscript:, file:, blob: schemes', () => {
    expect(sanitizeHref('data:text/html,<script>alert(1)</script>')).toBe('#')
    expect(sanitizeHref('vbscript:msgbox(1)')).toBe('#')
    expect(sanitizeHref('file:///etc/passwd')).toBe('#')
    expect(sanitizeHref('blob:https://x.com/abc')).toBe('#')
  })

  it('decodes numeric entities before scheme check', () => {
    expect(sanitizeHref('&#106;avascript:alert(1)')).toBe('#')
    expect(sanitizeHref('&#x6A;avascript:alert(1)')).toBe('#')
  })

  it('allows http, https, mailto, tel', () => {
    expect(sanitizeHref('https://example.com')).toBe('https://example.com')
    expect(sanitizeHref('http://x.com')).toBe('http://x.com')
    expect(sanitizeHref('mailto:a@b.com')).toBe('mailto:a@b.com')
    expect(sanitizeHref('tel:+15551234')).toBe('tel:+15551234')
  })

  it('allows schemeless values (relative, anchor)', () => {
    expect(sanitizeHref('/path/to/x')).toBe('/path/to/x')
    expect(sanitizeHref('#anchor')).toBe('#anchor')
    expect(sanitizeHref('relative.html')).toBe('relative.html')
  })

  it('returns # for a protocol-relative, UNC or backslashed value (another host without a scheme)', () => {
    expect(sanitizeHref('//cdn.example.com/a')).toBe('#')
    expect(sanitizeHref(' //host/share')).toBe('#')
    expect(sanitizeHref('\\\\host\\share')).toBe('#')
    expect(sanitizeHref('/\\host')).toBe('#')
    expect(sanitizeHref('https:\\\\example.com')).toBe('#')
    expect(sanitizeHref('path\\file.html')).toBe('#')
    expect(sanitizeHref('&#47;&#47;host')).toBe('#')
  })

  it('returns # for empty input', () => {
    expect(sanitizeHref('')).toBe('#')
  })

  it('returns stripped value (no whitespace smuggling) on allowlisted hrefs', () => {
    // Pre-fix, an allowlisted scheme returned `raw`, leaking tabs / control
    // chars to downstream consumers. Post-fix, the stripped form is returned.
    const stripped = sanitizeHref('http:\t//evil')
    expect(stripped).not.toContain('\t')
    expect(stripped).toBe('http://evil')
  })

  it('returns stripped value for schemeless inputs (no whitespace smuggling)', () => {
    expect(sanitizeHref('/path\t/x')).toBe('/path/x')
    expect(sanitizeHref('rel\native.html')).toBe('relative.html')
  })
})

describe('notes-export XSS hardening', () => {
  it('mdToHtml neutralises javascript: URLs', () => {
    const html = mdToHtml('[click](javascript:alert(1))')
    expect(html).toContain('<a href="#">click</a>')
    expect(html).not.toContain('javascript:')
  })

  it('mdToHtml HTML-attribute-escapes quotes in URLs', () => {
    const html = mdToHtml('[t](https://x.com/"a)')
    // The URL's raw `"` is escaped once for the attribute.
    expect(html).toContain('href="https://x.com/&quot;a"')
    expect(html).not.toMatch(/href="https:\/\/x\.com\/"a"/)
    expect(html).not.toMatch(/<a href="[^"]*"[^>]*"/) // no second `"` in attr
  })

  it('htmlToMarkdown strips javascript: from pasted anchors', () => {
    const md = htmlToMarkdown('<a href="javascript:alert(1)">click</a>')
    expect(md).not.toContain('javascript:')
    expect(md).toContain('[click](#)')
  })

  it('round-trip mdToHtml(htmlToMarkdown(hostile)) yields inert href', () => {
    const hostile = '<a href="javascript:alert(1)">x</a>'
    const roundTripped = mdToHtml(htmlToMarkdown(hostile))
    expect(roundTripped).not.toContain('javascript:')
    expect(roundTripped).toContain('href="#"')
  })

  it('preserves legitimate links through the converters', () => {
    const html = mdToHtml('[X](https://example.com)')
    expect(html).toContain('href="https://example.com"')
    const md = htmlToMarkdown('<a href="https://example.com">X</a>')
    expect(md).toBe('[X](https://example.com)')
  })

  it('inlineMd escapes link text once and keeps markup inert', () => {
    const html = mdToHtml('[<script>x](https://example.com)')
    expect(html).not.toMatch(/<script[\s>]/i)
    expect(html).toContain('<a href="https://example.com">&lt;script&gt;x</a>')
    expect(html).not.toContain('&amp;lt;')
  })

  it.each([
    ['bold', '**<script>x & y**', '<strong>&lt;script&gt;x &amp; y</strong>'],
    ['italic', '*<script>x & y*', '<em>&lt;script&gt;x &amp; y</em>'],
    ['code', '`<script>x & y`', '<code>&lt;script&gt;x &amp; y</code>'],
  ])('inlineMd escapes %s text once', (_kind, md, expected) => {
    const html = mdToHtml(md)
    expect(html).not.toMatch(/<script[\s>]/i)
    expect(html).toContain(expected)
  })

  it("inlineMd shows apostrophes and ampersands in formatted text as written", () => {
    const html = mdToHtml("**Dana's Q&A** and *it's* [R&D](https://a.example/?b=1&c=2)")
    expect(html).toContain('<strong>Dana&#39;s Q&amp;A</strong>')
    expect(html).toContain('<em>it&#39;s</em>')
    expect(html).toContain('<a href="https://a.example/?b=1&amp;c=2">R&amp;D</a>')
    expect(html).not.toContain('&amp;#39;')
    expect(html).not.toContain('&amp;amp;')
  })

  it('inlineMd still blocks an entity-hidden javascript: link', () => {
    expect(mdToHtml('[x](&#106;avascript:alert(1))')).toContain('href="#"')
    expect(mdToHtml('[x](javascript:alert(1))')).toContain('href="#"')
  })

  it('escapeHtml escapes both single and double quotes (attribute-context safety)', () => {
    const html = mdToHtml(`Mixed quotes: 'apostrophe' and "double".`)
    expect(html).toContain('&#39;')
    expect(html).toContain('&quot;')
    expect(html).not.toContain(`'apostrophe'`)
    expect(html).not.toContain(`"double"`)
  })
})

describe('copyNotesRich', () => {
  let writeSpy: ReturnType<typeof vi.fn>
  let writeTextSpy: ReturnType<typeof vi.fn>

  beforeEach(() => {
    writeSpy = vi.fn().mockResolvedValue(undefined)
    writeTextSpy = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: { write: writeSpy, writeText: writeTextSpy },
    })
    class StubClipboardItem {
      constructor(public data: unknown) {}
    }
    ;(globalThis as unknown as { ClipboardItem?: typeof ClipboardItem }).ClipboardItem = StubClipboardItem as unknown as typeof ClipboardItem
  })

  it('writes a ClipboardItem containing HTML + plain text', async () => {
    const ok = await copyNotesRich('HEADING\n- one')
    expect(ok).toBe(true)
    expect(writeSpy).toHaveBeenCalledTimes(1)
    expect(writeTextSpy).not.toHaveBeenCalled()
  })

  it('falls back to writeText when ClipboardItem rejects', async () => {
    writeSpy.mockRejectedValueOnce(new Error('denied'))
    const ok = await copyNotesRich('note')
    expect(ok).toBe(true)
    expect(writeTextSpy).toHaveBeenCalledTimes(1)
  })

  it('returns false when both paths reject', async () => {
    writeSpy.mockRejectedValueOnce(new Error('denied'))
    writeTextSpy.mockRejectedValueOnce(new Error('denied'))
    const ok = await copyNotesRich('note')
    expect(ok).toBe(false)
  })
})

describe('sanitizeHref hex entities', () => {
  it('decodes a hex entity made only of digits as hex, not decimal', () => {
    // `&#x70;` is `p`; read as decimal 70 it became `F`.
    expect(sanitizeHref('htt&#x70;s://example.com')).toBe('https://example.com')
    expect(sanitizeHref('&#X6a;avascript:alert(1)')).toBe('#')
  })
})

describe('notes-export on long pathological lines', () => {
  // Each input took seconds to minutes with the old regexes (quadratic
  // backtracking); a linear pass takes milliseconds.
  const N = 200_000
  const within = expectWithin

  it('mdToHtml: a long run of whitespace inside a line', () => {
    within(1000, () => expect(mdToHtml(`a${' '.repeat(N)}b`)).toBe(`<p>a${' '.repeat(N)}b</p>`))
  })

  it('mdToHtml: a long run of `[` with no `]`, and of `[a](` with no `)`', () => {
    within(1000, () => {
      expect(mdToHtml('['.repeat(N))).toBe(`<p>${'['.repeat(N)}</p>`)
      expect(mdToHtml('[a]('.repeat(N / 4))).toBe(`<p>${'[a]('.repeat(N / 4)}</p>`)
    })
  })

  it('htmlToMarkdown: a <pre> with a long run of newlines before its text', () => {
    within(1000, () => expect(htmlToMarkdown(`<pre>${'\n'.repeat(N)}x</pre>`)).toContain('x'))
  })

  it('mdToHtml: a heading / checkbox / bullet line with a long space run before a mid-line line break', () => {
    // `.` stops at `\r` / U+2028, so `(.+)$` failed after every split of the
    // space run (quadratic). Imported notes keep those characters.
    for (const sep of ['\r', '\u2028']) {
      const pad = ' '.repeat(N)
      within(1000, () => {
        expect(mdToHtml(`# ${pad}a${sep}b`)).toBe(`<h1>a${sep}b</h1>`)
        expect(mdToHtml(`- [x] ${pad}a${sep}b`)).toBe(`<ul>\n<li>☑ a${sep}b</li>\n</ul>`)
        expect(mdToHtml(`- ${pad}a${sep}b`)).toBe(`<ul>\n<li>a${sep}b</li>\n</ul>`)
      })
    }
  })

  it('trimTrailingNewlines: a long run of newlines inside or at the end', () => {
    within(1000, () => {
      expect(trimTrailingNewlines(`${'\n'.repeat(N)}x`)).toBe(`${'\n'.repeat(N)}x`)
      expect(trimTrailingNewlines(`x${'\n'.repeat(N)}`)).toBe('x')
    })
    expect(trimTrailingNewlines('a\n\nb\n\n')).toBe('a\n\nb')
    expect(trimTrailingNewlines('\n\n')).toBe('')
  })

  it('mdToHtml still links and trims as before', () => {
    expect(mdToHtml('see [docs](https://x.com/a&b)   ')).toBe('<p>see <a href="https://x.com/a&amp;b">docs</a></p>')
    expect(mdToHtml('[[a](u)')).toBe('<p><a href="u">[a</a></p>')
  })
})
