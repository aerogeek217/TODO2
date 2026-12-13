import type { FormulaPreview } from '../../utils/maps/map-cells'
import type { FormulaCompletion, FormulaSuggestion } from '../../utils/maps/map-formula'
import styles from './MapFormulaAssist.module.css'

/**
 * Shared live preview / diagnostic and autocomplete suggestion list for both
 * cell and column formula editors. Mouse clicks keep focus in the formula field.
 */
export function MapFormulaAssist({
  preview,
  completion,
  activeIndex,
  onPick,
  onHover,
  showSampleLabel = false,
  onRestoreFormula,
}: {
  preview: FormulaPreview | null
  completion: FormulaCompletion | null
  activeIndex: number
  onPick: (item: FormulaSuggestion) => void
  onHover: (index: number) => void
  showSampleLabel?: boolean
  onRestoreFormula?: () => void
}) {
  const hasSuggestions = completion !== null && completion.items.length > 0
  if (!preview && !hasSuggestions && !onRestoreFormula) return null

  return (
    <div className={styles.assist} onMouseDown={(e) => e.preventDefault()}>
      {(preview || onRestoreFormula) && (
        <div className={styles.previewRow} data-formula-preview="">
          <div className={styles.previewText}>
            {preview?.kind === 'result' && (
              <>
                {showSampleLabel && preview.sampleRow ? <span className={styles.sample}>{preview.sampleRow}:</span> : <span className={styles.eq}>=</span>}
                <span className={styles.value}>{preview.text}</span>
              </>
            )}
            {preview?.kind === 'empty' && (
              <>
                {showSampleLabel && preview.sampleRow ? <span className={styles.sample}>{preview.sampleRow}:</span> : <span className={styles.eq}>=</span>}
                <span className={styles.muted}>—</span>
              </>
            )}
            {preview?.kind === 'fault' && (
              <>
                {showSampleLabel && preview.sampleRow && <span className={styles.sample}>{preview.sampleRow}:</span>}
                <span className={styles.fault}>{preview.reason}</span>
              </>
            )}
            {preview?.kind === 'no-rows' && <span className={styles.muted}>No item rows to preview</span>}
          </div>
          {onRestoreFormula && (
            <button
              type="button"
              className={styles.restoreBtn}
              onClick={onRestoreFormula}
            >
              Restore column formula
            </button>
          )}
        </div>
      )}
      {hasSuggestions && (
        <ul className={styles.list} role="listbox" aria-label="Formula suggestions" data-formula-suggestions="">
          {completion.items.map((item, i) => (
            <li
              key={`${item.kind}:${item.id}`}
              role="option"
              aria-selected={i === activeIndex}
              className={`${styles.option} ${i === activeIndex ? styles.active : ''}`}
              data-formula-suggestion={item.id}
              onMouseEnter={() => onHover(i)}
              onClick={() => onPick(item)}
            >
              <span className={styles.optionName}>{item.label}</span>
              {item.detail && <span className={styles.optionDetail}>{item.detail}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
