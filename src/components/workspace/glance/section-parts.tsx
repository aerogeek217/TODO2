import type { ReactNode } from 'react'
import type { GlanceGlyphName } from '../../../utils/glance-glyphs'
import { GlanceGlyph } from '../../shared/GlanceGlyph'
import { WidgetTopLine } from '../WidgetTopLine'
import styles from './GlanceSections.module.css'

/** What a panel's header names (Created vs completed). */
interface PanelDef {
  id: string
  title: string
  glyph: GlanceGlyphName
  glyphColor: string
}

export function Panel({ def, sub, extras, titleData, className, children }: {
  def: PanelDef
  sub?: string
  extras?: ReactNode
  /** Data attributes on its title (Created vs completed's editor anchors there, `data-trend-head`). */
  titleData?: Record<`data-${string}`, string>
  className?: string
  children: ReactNode
}) {
  return (
    <section className={`${styles.panel} ${styles.surface}${className ? ` ${className}` : ''}`} aria-label={def.title} data-glance-section={def.id}>
      <WidgetTopLine className={styles.panelHeader}>
        <GlanceGlyph name={def.glyph} color={def.glyphColor} />
        <span className={styles.panelTitle} {...titleData}>{def.title}</span>
        {sub && <span className={styles.panelSub}>{sub}</span>}
        {extras && <span className={styles.panelExtras}>{extras}</span>}
      </WidgetTopLine>
      {children}
    </section>
  )
}

/** A widget with nothing to show: a title and a hint. */
export function Empty({ title, hint }: { title: string; hint: string }) {
  return (
    <div className={styles.empty}>
      <span className={styles.emptyTitle}>{title}</span>
      <span className={styles.emptyHint}>{hint}</span>
    </div>
  )
}

/** A chart key: the series' colour as a swatch. */
export function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className={styles.legend}>
      <i className={styles.swatch} style={{ background: color }} />
      {label}
    </span>
  )
}

/** A button when the number can be opened, else a plain element with the same look. */
export function Clickable({ as, className, label, title, onClick, children, ...rest }: {
  as: 'div' | 'span'
  className?: string
  label?: string
  /** Its tooltip, either way. */
  title?: string
  onClick?: () => void
  children: ReactNode
} & Record<`data-${string}`, string | undefined>) {
  if (onClick) {
    return <button type="button" className={className} aria-label={label} data-tooltip={title} onClick={onClick} {...rest}>{children}</button>
  }
  const Tag = as
  return <Tag className={className} data-tooltip={title} {...rest}>{children}</Tag>
}
