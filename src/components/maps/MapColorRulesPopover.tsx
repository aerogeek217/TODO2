import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import {
  MAP_COLOR_RULE_LIMIT,
  MAP_COLOR_TESTS,
  MAP_COLOR_VALUE_MAX,
  type MapColorRule,
  type MapColorTest,
  type MapColumnColors,
  type MapGridColumn,
} from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import { HUE_PRESET_HEX, presetHueOf } from '../../utils/layout-hue'
import { cellNumber } from '../../utils/maps/map-cells'
import { scaleColor } from '../../utils/maps/map-colors'
import { optionIndex } from '../../utils/maps/map-grid'
import { AnchoredPicker } from '../shared/AnchoredPicker'
import { ColorPicker } from '../shared/ColorPicker'
import { RemoveButton } from '../shared/RemoveButton'
import { SegmentedControl, type SegmentOption } from '../shared/SegmentedControl'
import { usePopoverFocus } from '../shared/use-popover-focus'
import { PlusIcon } from '../shared/icons'
import { MapPickMenu } from './MapPickMenu'
import styles from './MapColorRulesPopover.module.css'

type Mode = MapColumnColors['kind']
type Scale = Extract<MapColumnColors, { kind: 'scale' }>

const MODES: readonly SegmentOption<Mode>[] = [{ value: 'rules', label: 'Rules' }, { value: 'scale', label: 'Scale' }]

/** A test in words, as its menu and its button say it. */
const TEST_WORDS: Readonly<Record<MapColorTest, string>> = { is: 'is', atLeast: 'at least', over: 'over', atMost: 'at most', under: 'under' }

/** The colors new rules take in turn: the app's presets, the first one no rule has yet. */
const RULE_COLORS = [HUE_PRESET_HEX.green, HUE_PRESET_HEX.blue, HUE_PRESET_HEX.amber, HUE_PRESET_HEX.rose, HUE_PRESET_HEX.violet, HUE_PRESET_HEX.teal]

/** The scale a column starts with: cool at its low end, warm at its high one. */
const NEW_SCALE: Scale = { kind: 'scale', low: HUE_PRESET_HEX.blue, high: HUE_PRESET_HEX.amber }

/** How many stops the scale's preview is drawn with. */
const PREVIEW_STOPS = 9

/** A number as its field shows it. */
const numberText = (n: number | undefined) => (n === undefined ? '' : String(n))

/** A color's swatch: a button that opens the app's color picker under its row. */
function Swatch({ color, label, open, onToggle }: { color: string; label: string; open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className={styles.swatch}
      style={{ background: color }}
      aria-label={label}
      aria-expanded={open}
      data-tooltip={label}
      data-map-color-swatch={color}
      onClick={onToggle}
    />
  )
}

/** The app's color picker, under the row whose swatch opened it. */
function Picker({ color, onPick }: { color: string; onPick: (hex: string) => void }) {
  return (
    <div className={styles.picker}>
      <ColorPicker value={color} onChange={onPick} />
    </div>
  )
}

/** An end of a scale typed as a number: blank is none (the column's own lowest or highest); text that is no number is marked and not kept. */
function EndField({ label, placeholder, value, onChange }: {
  label: string
  placeholder: string
  value: number | undefined
  /** `value` undefined: left blank. */
  onChange: (value: number | undefined) => void
}) {
  const [text, setText] = useState(numberText(value))
  const bad = text.trim() !== '' && cellNumber(text) === null
  return (
    <label className={styles.end}>
      <span className={styles.endLabel}>{label}</span>
      <input
        className={`${styles.field} ${bad ? styles.invalid : ''}`}
        value={text}
        inputMode="decimal"
        placeholder={placeholder}
        aria-invalid={bad || undefined}
        data-tooltip={bad ? 'Not a number' : undefined}
        onChange={(e) => {
          setText(e.target.value)
          const typed = e.target.value.trim()
          const n = cellNumber(typed)
          if (typed === '') onChange(undefined)
          else if (n !== null) onChange(n)
        }}
        // Left holding text that is no number: back to the end it has.
        onBlur={() => { if (bad) setText(numberText(value)) }}
      />
    </label>
  )
}

/**
 * A column's colors, in a popover under its header: the app's segmented
 * switch between **Rules** (discrete: a test, a value and a color a row, the
 * first that fits coloring a cell) and **Scale** (continuous: a low and a
 * high color, a middle one when asked for, and for numbers the ends it runs
 * between). A swatch opens the app's color picker under its row. Every
 * change is written at once and is one undo step; a value typed, or a color
 * dragged in the picker, is one step for the run. Switching keeps what the
 * other side held for as long as the popover is open. No rule left is no
 * colors.
 */
export function MapColorRulesPopover({ mapId, partId, column, numbers, anchor, onClose }: {
  mapId: number
  /** The table's box. */
  partId: string
  column: MapGridColumn
  /** The column shows a number in some row: a new rule starts as `at least`. */
  numbers: boolean
  /** The column's header. */
  anchor: HTMLElement
  /** `byKey`: closed from the keyboard, so the focus goes back to the page. */
  onClose: (byKey: boolean) => void
}) {
  const anchorRef = useRef<HTMLElement | null>(anchor)
  const colors = column.colors
  /** The side shown while the column has no colors. */
  const [tab, setTab] = useState<Mode>(colors?.kind ?? 'rules')
  const mode = colors?.kind ?? tab
  const rules = colors?.kind === 'rules' ? colors.rules : []
  const scale = colors?.kind === 'scale' ? colors : null
  /** What the other side held when it was left, to come back to. */
  const kept = useRef<{ rules?: MapColorRule[]; scale?: Scale }>({})
  /** Which color's picker is open under its row: a rule's index, or a scale's end. */
  const [picking, setPicking] = useState<number | 'low' | 'mid' | 'high' | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const done = useRef(false)
  // Tab and Shift+Tab go round inside it, as in the app's other popovers that hold the keyboard.
  const onTab = usePopoverFocus({ open: true, panelRef, triggerRef: anchorRef })
  // One step for a run of typing or dragging: the key holds until another kind of change is made.
  const session = useId()
  const run = useRef(0)
  const options = column.options

  /** Writes the column's colors; `merge` names a run (a value typed, a color dragged) whose writes are one step. */
  const write = (next: MapColumnColors | null, merge?: string) => {
    const s = useMapsStore.getState()
    if (s.openMapId !== mapId) return
    if (merge === undefined) run.current += 1
    s.setColumnColors(partId, column.id, next, merge === undefined ? undefined : `maps:columncolors:${mapId}:${column.id}:${session}:${run.current}:${merge}`)
  }
  /** A color picked for `slot`: a preset is a step of its own, a custom color dragged is one step for the drag. */
  const colorMerge = (slot: string, hex: string) => (presetHueOf(hex) !== null ? undefined : `color:${slot}`)

  const writeRules = (next: MapColorRule[], merge?: string) => write(next.length > 0 ? { kind: 'rules', rules: next } : null, merge)
  const setRule = (index: number, change: Partial<MapColorRule>, merge?: string) => writeRules(rules.map((r, i) => (i === index ? { ...r, ...change } : r)), merge)
  const setScale = (change: Partial<Scale>, merge?: string) => { if (scale) write({ ...scale, ...change }, merge) }

  const switchTo = (to: Mode) => {
    setPicking(null)
    setTab(to)
    if (to === mode) return
    if (to === 'scale') {
      if (rules.length > 0) kept.current.rules = rules
      write(kept.current.scale ?? NEW_SCALE)
    } else {
      if (scale) kept.current.scale = scale
      writeRules(kept.current.rules ?? [])
    }
  }

  const addRule = () => {
    const color = RULE_COLORS.find((c) => !rules.some((r) => r.color.toLowerCase() === c)) ?? RULE_COLORS[rules.length % RULE_COLORS.length] ?? HUE_PRESET_HEX.green
    // On a column with options: the first option no rule is on yet.
    const option = options?.find((o) => !rules.some((r) => r.test === 'is' && optionIndex({ options: [o] }, r.value) === 0)) ?? options?.[0]
    writeRules([...rules, { test: options === undefined && numbers ? 'atLeast' : 'is', value: option ?? '', color }])
  }

  const close = (byKey: boolean) => {
    if (done.current) return
    done.current = true
    onClose(byKey)
  }

  // A press anywhere else closes it (everything is already written). The canvas holds back a press's default,
  // so the press itself is heard; one in a menu opened from here is not a press elsewhere.
  const latest = useRef({ close })
  useLayoutEffect(() => { latest.current = { close } })
  useEffect(() => {
    const onPress = (e: PointerEvent) => {
      const own = panelRef.current?.closest('[data-anchored-picker]')
      if (e.target instanceof Element && (own?.contains(e.target) || e.target.closest('[role="menu"]'))) return
      latest.current.close(false)
    }
    // Esc with the focus nowhere (the thing that had it is gone) still closes it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.target !== document.body) return
      e.preventDefault()
      e.stopPropagation()
      latest.current.close(true)
    }
    document.addEventListener('pointerdown', onPress, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onPress, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [])

  // A row removed takes the focus with it: it goes on to the button that adds one in its place.
  const focusNext = useRef<'rule' | 'middle' | null>(null)
  useLayoutEffect(() => {
    if (focusNext.current === null) return
    panelRef.current?.querySelector<HTMLElement>(`[data-map-color-add="${focusNext.current}"]`)?.focus({ preventScroll: true })
    focusNext.current = null
  })

  // It opens with the focus on the switch's own side.
  useLayoutEffect(() => {
    panelRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true })
  }, [])

  const full = rules.length >= MAP_COLOR_RULE_LIMIT
  const preview = scale
    ? `linear-gradient(to right, ${Array.from({ length: PREVIEW_STOPS }, (_, i) => scaleColor(scale, i / (PREVIEW_STOPS - 1))).join(', ')})`
    : undefined

  return (
    <AnchoredPicker anchorRef={anchorRef} anchorIsInside={false} onClose={() => close(false)} dialogLabel={`Color rules of column ${column.name}`}>
      <div
        ref={panelRef}
        className={styles.popover}
        data-map-color-rules=""
        onKeyDown={(e) => {
          onTab(e)
          if (e.key !== 'Escape') return
          e.preventDefault()
          e.stopPropagation()
          close(true)
        }}
      >
        <div className={styles.body}>
          <SegmentedControl options={MODES} value={mode} onChange={switchTo} semantics="tabs" look="popover" aria-label="Color by" className={styles.modes} />
          {mode === 'rules' ? (
            <div className={styles.rules} role="list" aria-label="Rules">
              {rules.map((rule, i) => (
                <div key={i} className={styles.rule} role="listitem" data-map-color-rule={i}>
                  <div className={styles.line}>
                    <MapPickMenu
                      className={`${styles.pick} ${styles.test}`}
                      label={`Test of rule ${i + 1}`}
                      text={TEST_WORDS[rule.test]}
                      entries={MAP_COLOR_TESTS.map((test) => ({ kind: 'item' as const, label: TEST_WORDS[test], radio: true, checked: test === rule.test, onSelect: () => setRule(i, { test }) }))}
                    />
                    {options !== undefined ? (
                      <MapPickMenu
                        className={`${styles.pick} ${styles.value}`}
                        label={`Value of rule ${i + 1}`}
                        text={rule.value}
                        entries={options.map((option, at) => ({ kind: 'item' as const, label: option, radio: true, checked: optionIndex(column, rule.value) === at, onSelect: () => setRule(i, { value: option }) }))}
                      />
                    ) : (
                      <input
                        className={`${styles.field} ${styles.value}`}
                        value={rule.value}
                        maxLength={MAP_COLOR_VALUE_MAX}
                        aria-label={`Value of rule ${i + 1}`}
                        onChange={(e) => setRule(i, { value: e.target.value }, `value:${i}`)}
                      />
                    )}
                    <Swatch color={rule.color} label={`Color of rule ${i + 1}`} open={picking === i} onToggle={() => setPicking(picking === i ? null : i)} />
                    <RemoveButton
                      label={`Remove rule ${i + 1}`}
                      tooltip
                      onClick={() => {
                        setPicking(null)
                        focusNext.current = 'rule'
                        writeRules(rules.filter((_, at) => at !== i))
                      }}
                    />
                  </div>
                  {picking === i && <Picker color={rule.color} onPick={(hex) => setRule(i, { color: hex }, colorMerge(String(i), hex))} />}
                </div>
              ))}
              <button
                type="button"
                className={styles.add}
                disabled={full}
                data-tooltip={full ? `A column has at most ${MAP_COLOR_RULE_LIMIT} rules` : undefined}
                data-map-color-add="rule"
                onClick={addRule}
              >
                <PlusIcon size={12} />
                <span>Add a rule</span>
              </button>
            </div>
          ) : scale && (
            <div className={styles.scale}>
              <div className={styles.preview} style={{ background: preview }} aria-hidden="true" data-map-color-scale="" />
              <div className={styles.line}>
                <span className={styles.endName}>Low</span>
                <Swatch color={scale.low} label="Low color" open={picking === 'low'} onToggle={() => setPicking(picking === 'low' ? null : 'low')} />
              </div>
              {picking === 'low' && <Picker color={scale.low} onPick={(hex) => setScale({ low: hex }, colorMerge('low', hex))} />}
              {scale.mid !== undefined ? (
                <>
                  <div className={styles.line}>
                    <span className={styles.endName}>Middle</span>
                    <Swatch color={scale.mid} label="Middle color" open={picking === 'mid'} onToggle={() => setPicking(picking === 'mid' ? null : 'mid')} />
                    <RemoveButton
                      label="Remove the middle color"
                      tooltip
                      onClick={() => {
                        setPicking(null)
                        focusNext.current = 'middle'
                        const { mid: _mid, ...rest } = scale
                        void _mid
                        write(rest)
                      }}
                    />
                  </div>
                  {picking === 'mid' && <Picker color={scale.mid} onPick={(hex) => setScale({ mid: hex }, colorMerge('mid', hex))} />}
                </>
              ) : (
                <button type="button" className={styles.add} data-map-color-add="middle" onClick={() => setScale({ mid: scaleColor(scale, 0.5) })}>
                  <PlusIcon size={12} />
                  <span>Add a middle color</span>
                </button>
              )}
              <div className={styles.line}>
                <span className={styles.endName}>High</span>
                <Swatch color={scale.high} label="High color" open={picking === 'high'} onToggle={() => setPicking(picking === 'high' ? null : 'high')} />
              </div>
              {picking === 'high' && <Picker color={scale.high} onPick={(hex) => setScale({ high: hex }, colorMerge('high', hex))} />}
              {options === undefined && (
                <div className={styles.ends}>
                  <EndField
                    label="From"
                    placeholder="Lowest"
                    value={scale.from}
                    onChange={(from) => {
                      const { from: _from, ...rest } = scale
                      void _from
                      write(from === undefined ? rest : { ...rest, from }, 'from')
                    }}
                  />
                  <EndField
                    label="To"
                    placeholder="Highest"
                    value={scale.to}
                    onChange={(to) => {
                      const { to: _to, ...rest } = scale
                      void _to
                      write(to === undefined ? rest : { ...rest, to }, 'to')
                    }}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </AnchoredPicker>
  )
}
