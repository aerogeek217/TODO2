import { useLocation, useNavigate } from 'react-router'
import { ROUTE_MAPS, ROUTE_WORKSPACE } from '../../routes'
import { useUIStore } from '../../stores/ui-store'
import { useShortcutLabel } from '../../hooks/use-shortcut-label'
import { CheckCircleIcon, GearIcon } from '../shared/icons'
import { StoragePill } from './StoragePill'
import styles from './Sidebar.module.css'

/** A map: a framed sheet with a box and two lines on it (the icons' 16px line style). */
function MapIcon() {
  return (
    <svg width={16} height={16} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.6}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="2" y="2.5" width="12" height="11" rx="2" />
      <rect x="4.5" y="5.5" width="3.5" height="5" rx="1" />
      <path d="M10.5 6h1M10.5 8.5h1" />
    </svg>
  )
}

const SPACES = [
  { path: ROUTE_WORKSPACE, name: 'Tasks', icon: <CheckCircleIcon size={16} /> },
  { path: ROUTE_MAPS, name: 'Maps', icon: <MapIcon /> },
] as const

/**
 * The desktop's sidebar: a 44px icon rail beside the top bar and the page.
 * Tasks and Maps at the top pick the space (a route change, so an editor
 * holding changes asks first); the storage status (its icon, its words in the
 * tooltip) and the Settings gear at the foot. The phone has its bottom tab
 * bar instead.
 */
export function Sidebar() {
  const pathname = useLocation().pathname
  const navigate = useNavigate()
  const settingsOpen = useUIStore((s) => s.settingsOpen)
  const settingsKeys = useShortcutLabel('open-settings')
  return (
    <nav className={styles.rail} aria-label="Spaces">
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
            onClick={() => { if (!current) navigate(path) }}
          >
            {icon}
          </button>
        )
      })}
      <div className={styles.foot}>
        <StoragePill placement="rail" />
        <button
          type="button"
          className={`${styles.button} ${settingsOpen ? styles.open : ''}`}
          onClick={() => useUIStore.getState().openSettings()}
          aria-label="Settings"
          data-tooltip="Settings"
          data-tooltip-shortcut={settingsKeys}
        >
          <GearIcon />
        </button>
      </div>
    </nav>
  )
}
