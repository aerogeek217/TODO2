import { useMemo } from 'react'
import type { PersistedMapDoc } from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useTaskIndex } from '../../hooks/maps/use-map-tasks'
import { unfoldAll } from '../../utils/maps/fold-all'
import { linkRefs } from '../../utils/maps/map-links'
import { outlineRows, type OutlineRow } from '../../utils/maps/outline'
import { ArrowGlyph, MapKindMark } from './MapKindGlyph'
import { mapTaskOf, TASK_TEXT_CLASS, taskLineProps, taskWordsClass } from './map-task'
import { MapTaskSquare } from './MapTaskSquare'
import styles from './MapExport.module.css'

/**
 * The outline drawing as a printed document (Print from the Outline
 * drawing): the map's name, then every line unfolded in the outline's
 * order, Unsorted last — a part a heading, a step's number, a task's square
 * where a plain item has its dot (its kind glyph after it) and its completed
 * look as a task row's, an item's kind glyph, and its lines after its words
 * (as the outline shows them). Notes are left out. Light, still, and
 * flowing over as many pages as it needs.
 */
export function MapPrintOutline({ map }: { map: PersistedMapDoc }) {
  const kinds = useMapsStore((s) => s.kinds)
  const { tasks, loaded } = useTaskIndex()
  const doc = useMemo(() => unfoldAll(map), [map])
  const { placed, unsorted } = useMemo(() => outlineRows(doc), [doc])

  const line = (row: OutlineRow) => {
    const { node } = row
    const kind = kinds.find((k) => k.id === node.kindId)
    const task = mapTaskOf(node, tasks, loaded)
    const words = (task?.title ?? node.text) || (node.role === 'part' ? 'Part' : 'Item')
    const heading = row.depth === 0 && node.role === 'part' && row.section === 'placed'
    const cls = [styles.printLine, heading ? styles.printHeading : '', node.role === 'part' && !heading ? styles.printPart : ''].join(' ')
    return (
      <div key={node.id} className={cls} style={{ paddingLeft: (row.depth + (row.section === 'unsorted' ? 1 : 0)) * 20 }} data-map-print-line="" {...taskLineProps(task)}>
        {row.step !== undefined && <span className={styles.printStep}>{row.step}</span>}
        {task && <span className={styles.printBox}><MapTaskSquare task={task} still /></span>}
        {kind
          ? <span className={`${styles.printKind} ${task ? '' : styles.printLead}`} style={{ color: kind.color }} aria-label={kind.name}><MapKindMark kind={kind} /></span>
          : node.role === 'item' && !task && <span className={`${styles.printKind} ${styles.printLead}`} aria-hidden="true"><span className={styles.printDot} /></span>}
        {task ? <span className={taskWordsClass(task)}><span className={TASK_TEXT_CLASS}>{words}</span></span> : <span>{words}</span>}
        {linkRefs(doc, node.id).map(({ link, other }) => (
          <span key={link.id} className={styles.printRef}>
            {link.arrow ? <ArrowGlyph size={12} /> : 'see also'}
            {' '}
            {other.text || 'Item'}
            {link.label ? ` (${link.label})` : ''}
          </span>
        ))}
      </div>
    )
  }

  return (
    <article className={styles.printOutline} data-theme="light" data-map-print-outline="">
      <h1 className={styles.printTitle}>{map.name}</h1>
      {placed.map(line)}
      {unsorted.length > 0 && (
        <>
          <div className={`${styles.printLine} ${styles.printHeading}`}>Unsorted</div>
          {unsorted.map(line)}
        </>
      )}
    </article>
  )
}
