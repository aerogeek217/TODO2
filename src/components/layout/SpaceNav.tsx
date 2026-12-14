import { useLocation, useNavigate } from 'react-router'
import { ROUTE_MAPS, ROUTE_WORKSPACE } from '../../routes'
import { TaskSquareIcon } from '../shared/icons'
import { SettingsButton } from './SettingsButton'
import styles from './SpaceNav.module.css'

/** The group's icons: 18px in its 32px buttons. */
const ICON_SIZE = 18

/** A map: a framed sheet with a box and two lines on it (the icons' 16px line style). */
function MapIcon() {
  return (
    <svg width={ICON_SIZE} height={ICON_SIZE} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.6}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="2" y="2.5" width="12" height="11" rx="2" />
      <rect x="4.5" y="5.5" width="3.5" height="5" rx="1" />
      <path d="M10.5 6h1M10.5 8.5h1" />
    </svg>
  )
}

const SPACES = [
  { path: ROUTE_WORKSPACE, name: 'Tasks', icon: <TaskSquareIcon size={ICON_SIZE} /> },
  { path: ROUTE_MAPS, name: 'Maps', icon: <MapIcon /> },
] as const

/**
 * The group at the start of every desktop top row (the Tasks bar at rest,
 * the layout edit bar, Maps' row): Tasks and Maps pick the space (a route
 * change, so an editor holding changes asks first), then the Settings gear,
 * which carries the storage status (`SettingsButton`), then a rule before
 * the row's own controls. The phone has its bottom tab bar instead.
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
      <SettingsButton className={`${styles.button} ${styles.gear}`} openClassName={styles.open} iconSize={ICON_SIZE} />
      <span className={styles.rule} aria-hidden="true" />
    </nav>
  )
}
