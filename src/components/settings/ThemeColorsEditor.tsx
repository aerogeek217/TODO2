import { useState } from 'react'
import { useSettingsStore, type ThemeColors, type ThemeName } from '../../stores/settings-store'
import { THEME_COLOR_FOLLOWS, themeColorShown } from '../../models/theme-colors'
import { useResolvedTheme } from '../../hooks/use-resolved-theme'
import { ColorInput } from '../shared/ColorInput'
import styles from '../shared/EntityRows.module.css'
import settingsStyles from './modal-chrome.module.css'
import { EditorModal } from './EditorModal'
import editorStyles from './ThemeColorsEditor.module.css'

const colorLabels: Record<keyof ThemeColors, string> = {
  accent: 'Accent',
  appBg: 'App background',
  surface: 'Surface',
  border: 'Border',
  header: 'Header',
  danger: 'Danger accent',
  warning: 'Warning accent',
  star: 'Follow up',
  deadline: 'Due date',
  focus: 'Focus priority',
  urgent: 'Urgent priority',
  important: 'Important priority',
}

const themeLabel: Record<ThemeName, string> = { dark: 'Dark', light: 'Light' }

interface ThemeColorsEditorProps {
  onClose: () => void
}

export function ThemeColorsEditor({ onClose }: ThemeColorsEditorProps) {
  const colors = useSettingsStore((s) => s.colors)
  const { setColor, resetColor, resetColors } = useSettingsStore.getState()
  // Editor binds to the resolved theme on mount; the Light/Dark toggle below
  // only switches which `colors[theme]` bag the inputs read/write — it does
  // not change the user's theme (Settings → Appearance).
  const resolvedTheme = useResolvedTheme()
  const [workingTheme, setWorkingTheme] = useState<ThemeName>(resolvedTheme)
  const workingColors = colors[workingTheme]
  // A priority without a color of its own shows the one it follows (the accent, Danger, Follow up).
  const customized = useSettingsStore((s) => s.customizedColors)[workingTheme]

  return (
    <EditorModal title={<>Theme Colors — {themeLabel[workingTheme]}</>} onClose={onClose}>
      <div className={editorStyles.themeToggle} role="tablist" aria-label="Working theme">
        {(['dark', 'light'] as const).map((theme) => (
          <button
            key={theme}
            type="button"
            role="tab"
            aria-selected={workingTheme === theme}
            className={`${editorStyles.themeToggleBtn} ${workingTheme === theme ? editorStyles.themeToggleBtnActive : ''}`}
            onClick={() => setWorkingTheme(theme)}
          >
            {themeLabel[theme]}
          </button>
        ))}
      </div>

      <div className={styles.list}>
        {(Object.keys(colorLabels) as Array<keyof ThemeColors>).map((key) => {
          const follows = THEME_COLOR_FOLLOWS[key]
          return (
            <div key={key} className={settingsStyles.colorRow} data-color-row={key}>
              <span className={settingsStyles.colorLabel}>{colorLabels[key]}</span>
              {/* Only a color the user set has a default to go back to. */}
              {customized.includes(key) && (
                <button
                  type="button"
                  className={editorStyles.rowReset}
                  aria-label={`Reset ${colorLabels[key]}`}
                  data-tooltip={follows ? `Use the ${colorLabels[follows]} color again` : 'Use the default color again'}
                  onClick={(e) => {
                    // The button goes with the override: the focus moves to the row's swatch first.
                    e.currentTarget.closest('[data-color-row]')?.querySelector<HTMLInputElement>('input[type="color"]')?.focus()
                    void resetColor(workingTheme, key)
                  }}
                >
                  Reset
                </button>
              )}
              <ColorInput value={themeColorShown(workingColors, customized, key)} onChange={(color) => setColor(workingTheme, key, color)} label={colorLabels[key]} />
            </div>
          )
        })}
      </div>

      <div className={settingsStyles.buttonRow}>
        <button className={`${settingsStyles.button} ${settingsStyles.buttonSecondary}`} onClick={() => resetColors(workingTheme)}>
          Reset {themeLabel[workingTheme]} to Defaults
        </button>
      </div>
    </EditorModal>
  )
}
