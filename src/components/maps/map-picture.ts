import { OBJECT_URL_REVOKE_MS } from '../../constants'

/**
 * Save picture: a drawn stage (`MapExportStage`) made into a PNG, within the
 * app's rules — nothing fetched, no markup parsed from a string, nothing
 * added to either build's policy.
 *
 * The stage is cloned into an SVG `foreignObject` with the page's own
 * stylesheets (so it is drawn by the same rules, its light theme from the
 * `data-theme` it carries) and the app's font as `data:` URLs (an SVG drawn
 * as an image loads nothing; the font files are bundled into this chunk with
 * `?inline`). The SVG is serialized (`XMLSerializer`), loaded as a `data:`
 * image — which both policies' `img-src` allow — drawn on a canvas at twice
 * its size, and saved as PNG.
 */

const SVG_NS = 'http://www.w3.org/2000/svg'

/** The picture's scale (crisp on a high-density screen or in print), within a canvas the browser draws. */
const PICTURE_SCALE = 2
const CANVAS_MAX_SIDE = 16_000
const CANVAS_MAX_AREA = 40_000_000

/** The app's font faces with their files as `data:` URLs, read once. */
let fontFaces: Promise<string> | null = null

function appFontFaces(): Promise<string> {
  fontFaces ??= Promise.all([
    import('../../fonts/PlusJakartaSans-latin.woff2?inline'),
    import('../../fonts/PlusJakartaSans-latin-ext.woff2?inline'),
  ]).then(([latin, ext]) => {
    // The page's own @font-face rules (`styles/fonts.css`), each pointed at its file's data.
    const faces: string[] = []
    for (const rule of cssRules()) {
      if (!(rule instanceof CSSFontFaceRule)) continue
      const range = rule.style.getPropertyValue('unicode-range')
      const data = /U\+0+-0*FF\b/i.test(range) ? latin.default : ext.default
      faces.push(`@font-face { font-family: ${rule.style.getPropertyValue('font-family')}; font-style: ${rule.style.getPropertyValue('font-style') || 'normal'}; font-weight: ${rule.style.getPropertyValue('font-weight') || 'normal'}; src: url("${data}") format("woff2"); unicode-range: ${range || 'U+0-10FFFF'}; }`)
    }
    return faces.join('\n')
  })
  return fontFaces
}

/** Every rule the page's stylesheets hold (a sheet whose rules can't be read is passed over). */
function cssRules(): CSSRule[] {
  const out: CSSRule[] = []
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      out.push(...Array.from(sheet.cssRules))
    } catch {
      // Not readable (another origin): nothing of the app's.
    }
  }
  return out
}

/** The page's styles as text, its font faces left out (they come as data). */
function pageCss(): string {
  return cssRules().filter((r) => !(r instanceof CSSFontFaceRule)).map((r) => r.cssText).join('\n')
}

/** A copy of `stage` to draw: what only a property holds (a ticked box) written as an attribute. */
function cloneForPicture(stage: HTMLElement): HTMLElement {
  const clone = stage.cloneNode(true) as HTMLElement
  const from = stage.querySelectorAll('input')
  const to = clone.querySelectorAll('input')
  from.forEach((input, i) => {
    const copy = to[i]
    if (!copy) return
    if (input.checked) copy.setAttribute('checked', '')
    else copy.removeAttribute('checked')
  })
  return clone
}

/** `stage` (`width` × `height` px) as an SVG document's text, drawn by the page's styles and font. */
async function stageSvg(stage: HTMLElement, width: number, height: number): Promise<string> {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('width', String(width))
  svg.setAttribute('height', String(height))
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
  const style = document.createElementNS(SVG_NS, 'style')
  style.textContent = `${await appFontFaces()}\n${pageCss()}`
  const object = document.createElementNS(SVG_NS, 'foreignObject')
  object.setAttribute('x', '0')
  object.setAttribute('y', '0')
  object.setAttribute('width', String(width))
  object.setAttribute('height', String(height))
  object.appendChild(cloneForPicture(stage))
  svg.append(style, object)
  return new XMLSerializer().serializeToString(svg)
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('The map’s picture could not be drawn.'))
    img.src = src
  })
}

/** `stage` drawn as a PNG, at twice its size (less for a map too big for one canvas). */
export async function stagePng(stage: HTMLElement, width: number, height: number): Promise<Blob> {
  const text = await stageSvg(stage, width, height)
  const img = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`)
  const scale = Math.max(0.1, Math.min(PICTURE_SCALE, CANVAS_MAX_SIDE / width, CANVAS_MAX_SIDE / height, Math.sqrt(CANVAS_MAX_AREA / (width * height))))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('The map’s picture could not be drawn.')
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The map’s picture could not be drawn.'))), 'image/png')
  })
}

/** A file name from a map's name: what a file name can't hold taken out. */
export function pictureFileName(mapName: string): string {
  const base = mapName.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
  return `${base || 'Map'}.png`
}

/** Hands `blob` to the browser as a download named `fileName` (as the app's other downloads). */
export function downloadBlob(blob: Blob, fileName: string): void {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  const url = a.href
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), OBJECT_URL_REVOKE_MS)
}
