import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import type { PersistedMapDoc } from '../../models/maps/map-doc'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import { useUndoStore } from '../../stores/undo-store'
import { MapExportStage, type StageSize } from './MapExportStage'
import { MapPrintOutline } from './MapPrintOutline'
import { downloadBlob, pictureFileName, stagePng } from './map-picture'
import styles from './MapExport.module.css'

/** Marks the page while a map prints: the print stylesheet then shows only the map (`MapExport.module.css`). */
const MAP_PRINTING_ATTR = 'data-map-printing'

/**
 * A page's printable area (px at 96 per inch) inside 12 mm margins, the
 * smaller of Letter and A4 each way, so the map fits one page of either.
 */
const PAGE_LONG = 955
const PAGE_SHORT = 695
/** The most a small map is enlarged to fill its page. */
const PRINT_GROW_MAX = 1.5

/** How a drawn map fits a page: its scale and which way the page turns. */
function fitPage({ width, height }: StageSize): { scale: number; landscape: boolean } {
  const landscape = width > height
  const [w, h] = landscape ? [PAGE_LONG, PAGE_SHORT] : [PAGE_SHORT, PAGE_LONG]
  return { scale: Math.min(PRINT_GROW_MAX, w / width, h / height), landscape }
}

/** The page rule a print takes (its margins, and a canvas print's orientation), added while it prints. */
function addPageRule(landscape: boolean | null): HTMLStyleElement {
  const style = document.createElement('style')
  style.setAttribute('data-map-print-page', '')
  style.textContent = `@page { margin: 12mm;${landscape === null ? '' : ` size: ${landscape ? 'landscape' : 'portrait'};`} }`
  document.head.appendChild(style)
  return style
}

/**
 * The open map's Save picture and Print (board 5), mounted by the Maps page.
 *
 * - **Save picture**: the map is drawn light, off screen (`MapExportStage`),
 *   made into a PNG (`map-picture`) and downloaded with the map's name.
 * - **Print**: while the browser prints — from the menu, the palette or the
 *   browser's own Print — a print-only copy of the map is mounted on the page
 *   and the print stylesheet hides everything else. From the canvas it is
 *   the whole map on one page (turned landscape when wider than tall); from
 *   the outline, the outline as a document. Always light. Saving it as a PDF
 *   is the print dialog's.
 */
/** Writes a PNG blob to the system clipboard; throws when unavailable or permission is denied. */
async function copyPngToClipboard(blob: Blob): Promise<void> {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    throw new Error('Clipboard image copy unavailable')
  }
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
}

export function MapExportHost({ map }: { map: PersistedMapDoc }) {
  const request = useMapDialogsStore((s) => s.exportRequest)
  // A picture asked of this map is drawn until it is saved or copied (the request is taken then).
  const pictureRequest = request?.kind === 'picture' && request.mapId === map.id ? request : null
  const pictureToken = pictureRequest?.token ?? null
  const [printing, setPrinting] = useState(false)
  const [fit, setFit] = useState<{ scale: number; width: number; height: number } | null>(null)
  const pageRule = useRef<HTMLStyleElement | null>(null)
  const name = map.name

  // A print asked of this map opens the browser's print once the map is on screen.
  useEffect(() => {
    if (request?.kind !== 'print' || request.mapId !== map.id) return
    const token = request.token
    const frame = requestAnimationFrame(() => {
      useMapDialogsStore.getState().exportTaken(token)
      window.print()
    })
    return () => cancelAnimationFrame(frame)
  }, [request, map.id])

  const pictureMode = pictureRequest?.mode ?? 'save'
  const pictureLabel = pictureRequest?.label ?? name

  const onPictureReady = useCallback((stage: HTMLElement, size: StageSize) => {
    const token = pictureToken
    const fileName = pictureFileName(pictureLabel)
    const mode = pictureMode
    void stagePng(stage, size.width, size.height)
      .then(async (blob) => {
        if (mode === 'copy') {
          try {
            await copyPngToClipboard(blob)
            useUndoStore.getState().notify('Copied picture to clipboard.')
          } catch {
            useUndoStore.getState().notify('Couldn’t copy picture — clipboard access was denied.', {
              action: {
                label: 'Save as picture',
                run: () => {
                  downloadBlob(blob, fileName)
                  useUndoStore.getState().notify(`Downloading ${fileName} — check your Downloads folder.`)
                },
              },
            })
          }
          return
        }
        downloadBlob(blob, fileName)
        useUndoStore.getState().notify(`Downloading ${fileName} — check your Downloads folder.`)
      })
      .catch((err: unknown) => {
        console.warn('[maps] the picture could not be made', err)
        useUndoStore.getState().notify(mode === 'copy' ? 'Couldn’t copy the picture.' : 'Couldn’t save the picture.')
      })
      .finally(() => { if (token !== null) useMapDialogsStore.getState().exportTaken(token) })
  }, [pictureLabel, pictureMode, pictureToken])

  // Printing: the copy mounts before the browser lays the page out for print, and goes after.
  useEffect(() => {
    const end = () => {
      document.documentElement.removeAttribute(MAP_PRINTING_ATTR)
      pageRule.current?.remove()
      pageRule.current = null
      setPrinting(false)
      setFit(null)
    }
    const begin = () => {
      // Already mounted (a second beforeprint, as a print to PDF fires its own): left as it is.
      if (document.documentElement.hasAttribute(MAP_PRINTING_ATTR)) return
      document.documentElement.setAttribute(MAP_PRINTING_ATTR, '')
      // The page's margins now; a canvas print turns the page once its map is measured (`onPrintReady`).
      pageRule.current = addPageRule(null)
      flushSync(() => setPrinting(true))
    }
    window.addEventListener('beforeprint', begin)
    window.addEventListener('afterprint', end)
    return () => {
      window.removeEventListener('beforeprint', begin)
      window.removeEventListener('afterprint', end)
      end()
    }
  }, [])

  const canvas = map.view === 'canvas'

  const onPrintReady = useCallback((_stage: HTMLElement, size: StageSize) => {
    const { scale, landscape } = fitPage(size)
    pageRule.current?.remove()
    pageRule.current = addPageRule(landscape)
    setFit({ scale, width: size.width, height: size.height })
  }, [])

  return (
    <>
      {pictureToken !== null && (
        <div className={styles.offscreen} aria-hidden="true" inert>
          <MapExportStage key={pictureToken} map={map} selectedIds={pictureRequest?.selectedIds} onReady={onPictureReady} />
        </div>
      )}
      {printing && createPortal(
        <div className={styles.printRoot} data-map-print="" data-theme="light" aria-hidden="true" inert>
          {canvas
            ? (
              <div
                className={styles.printFit}
                style={fit ? { width: fit.width * fit.scale, height: fit.height * fit.scale } : undefined}
              >
                <div className={styles.printScale} style={fit ? { transform: `scale(${fit.scale})` } : undefined}>
                  <MapExportStage map={map} onReady={onPrintReady} />
                </div>
              </div>
            )
            : <MapPrintOutline map={map} />}
        </div>,
        document.body,
      )}
    </>
  )
}
