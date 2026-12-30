import { useLocation, useNavigate } from 'react-router'
import { ROUTE_MAPS, ROUTE_WORKSPACE } from '../../routes'
import { TaskSquareIcon } from '../shared/icons'
import { SettingsButton } from './SettingsButton'
import styles from './SpaceNav.module.css'

/** The group's icons: 18px in its 32px buttons. */
const ICON_SIZE = 18

/** Maps: branches, one point leading to two (the icons' 16px line style). */
function MapsIcon() {
  return (
    <svg width={ICON_SIZE} height={ICON_SIZE} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.6}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <circle cx="3.5" cy="8" r="2" />
      <circle cx="12.5" cy="3.5" r="2" />
      <circle cx="12.5" cy="12.5" r="2" />
      <path d="M5.3 7.1l5.4-2.7M5.3 8.9l5.4 2.7" />
    </svg>
  )
}

const SPACES = [
  { path: ROUTE_WORKSPACE, name: 'Tasks', icon: <TaskSquareIcon size={ICON_SIZE} /> },
  { path: ROUTE_MAPS, name: 'Maps', icon: <MapsIcon /> },
] as const

/**
 * The group at the start of every desktop top row (the Tasks bar at rest,
 * the layout edit bar, Maps' row): Tasks and Maps pick the space (a route
 * change, so an editor holding changes asks first), the one shown in the
 * accent, then a rule before the row's own controls. The Settings gear ends
 * the row (`SpaceGear`). The phone has its bottom tab bar instead.
 */
export function SpaceNav() {
  const pathname = useLocation().pathname
  const navigate = useNavigate()
  return (
    <nav className={styles.nav} aria-label="Spaces">
      {SPACES.map(({ path, name, icon }) => {
        const current = pathname === path
        return (
          <button
            key={path}
            type="button"
            className={`${styles.button} ${current ? styles.current : ''}`}
            aria-label={name}
            aria-current={current ? 'page' : undefined}
            data-tooltip={name}
            onClick={() => { if (!current) void navigate(path) }}
          >
            {icon}
          </button>
        )
      })}
      <span className={styles.rule} aria-hidden="true" />
    </nav>
  )
}

/**
 * The Settings gear at the end of every desktop top row, in the spaces'
 * buttons' shape; it carries the storage status (`SettingsButton`), whose
 * popover hangs from its right edge.
 */
export function SpaceGear() {
  return (
    <SettingsButton className={`${styles.button} ${styles.gear}`} openClassName={styles.open} iconSize={ICON_SIZE} />
  )
}
