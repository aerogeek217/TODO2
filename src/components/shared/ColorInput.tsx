import { useState } from 'react'
import styles from './ColorInput.module.css'

const HEX_RE = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/

/**
 * Typed hex as a color: three or six hex digits, with or without `#`, as a
 * lowercase six-digit `#rrggbb`; anything else is null.
 */
function parseHex(raw: string): string | null {
  const text = raw.trim()
  if (!HEX_RE.test(text)) return null
  const digits = text.startsWith('#') ? text.slice(1) : text
  const six = digits.length === 3 ? [...digits].map((c) => c + c).join('') : digits
  return `#${six.toLowerCase()}`
}

interface ColorInputProps {
  value: string
  onChange: (color: string) => void
  /** Show the color wheel, not `value`: the picker's value is one of its presets, so no custom color is set. */
  wheel?: boolean
  /** The swatch's name (default "Custom color"). */
  label?: string
}

/**
 * The custom color: the native color input as a swatch in a color-wheel
 * ring (the wheel alone while `wheel`), then the hex to type. While the hex
 * field has focus a new `value` doesn't replace what is typed, so the color a
 * short prefix already makes (`3a7`) never cuts the rest (`3a7d44`) off.
 */
export function ColorInput({ value, onChange, wheel = false, label = 'Custom color' }: ColorInputProps) {
  const [hexText, setHexText] = useState(value)
  const [typing, setTyping] = useState(false)
  // A new `value` from the parent replaces the text (adjusted during render,
  // not in an effect: no render with the stale text), unless it is being typed.
  const [shownValue, setShownValue] = useState(value)
  if (value !== shownValue) {
    setShownValue(value)
    if (!typing) setHexText(value)
  }

  const handleHexChange = (raw: string) => {
    setHexText(raw)
    const color = parseHex(raw)
    if (color) onChange(color)
  }

  const handleBlur = () => {
    setTyping(false)
    setHexText(parseHex(hexText) ?? value)
  }

  return (
    <div className={styles.wrapper}>
      <span className={`${styles.ring} ${wheel ? styles.wheel : ''}`} data-tooltip={label}>
        <input
          type="color"
          className={styles.swatch}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label={label}
        />
      </span>
      <input
        type="text"
        className={styles.hex}
        value={hexText}
        onChange={(e) => handleHexChange(e.target.value)}
        onFocus={() => setTyping(true)}
        onBlur={handleBlur}
        maxLength={7}
        spellCheck={false}
      />
    </div>
  )
}
