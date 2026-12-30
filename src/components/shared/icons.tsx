import type { ReactNode } from 'react'
import { KIND_LINE_ICON, type WidgetKind } from '../../models/workspace-layout'
import type { LineIconKey } from '../../models/icon'
import { GLANCE_GLYPH } from '../../utils/glance-glyphs'

/**
 * Inline stroke icons for the workspace chrome: 16×16 viewBox, stroke 1.6,
 * round caps and joins, `currentColor`. Decorative — callers label the
 * control that holds them.
 */
function Svg({ size = 14, strokeWidth = 1.6, children }: { size?: number; strokeWidth?: number; children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  )
}

const KIND_PATHS: Record<WidgetKind, ReactNode> = {
  lens: (
    <>
      <path d="M6 4h7.5M6 8h7.5M6 12h7.5" />
      <circle cx="2.75" cy="4" r=".9" fill="currentColor" stroke="none" />
      <circle cx="2.75" cy="8" r=".9" fill="currentColor" stroke="none" />
      <circle cx="2.75" cy="12" r=".9" fill="currentColor" stroke="none" />
    </>
  ),
  calendar: (
    <>
      <rect x="2.5" y="3.5" width="11" height="10" rx="2" />
      <path d="M2.5 7h11M5.5 2v3M10.5 2v3" />
    </>
  ),
  notes: (
    <>
      <path d="M4 2.5h5.5L12.5 5.5v8H4z" />
      <path d="M6 8h4.5M6 10.5h4.5" />
    </>
  ),
  // Review: the review's glyph — list lines and a play triangle.
  review: (
    <>
      <path d="M2.5 4h8M2.5 7.5h8M2.5 11h4" />
      <path d="M9.5 9.5v4.5l3.75-2.25z" />
    </>
  ),
  // The Planner: a strip of day tiles, today's filled, over two task lines.
  planner: (
    <>
      <path d="M2.5 2.5h3v3.5h-3z" fill="currentColor" />
      <path d="M6.5 2.5h3v3.5h-3zM10.5 2.5h3v3.5h-3zM2.5 9.5h11M2.5 13h7" />
    </>
  ),
  // The List board: three rounded tiles, and an arrow out where the fourth would be.
  shortcuts: (
    <>
      <rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1.25" />
      <rect x="9" y="2.5" width="4.5" height="4.5" rx="1.25" />
      <rect x="2.5" y="9" width="4.5" height="4.5" rx="1.25" />
      <path d="M9.5 13.5l4-4M10.5 9.5h3v3" />
    </>
  ),
  // A scatter plot: two axes and three dots, the largest top right (Slipping).
  neglect: (
    <>
      <path d="M2.5 2.5v11h11" />
      <circle cx="6" cy="10" r="1" fill="currentColor" stroke="none" />
      <circle cx="8.75" cy="6.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="12" cy="4.5" r="1.5" fill="currentColor" stroke="none" />
    </>
  ),
  // Work clusters: three bubbles of different sizes, joined.
  clusters: (
    <>
      <circle cx="5" cy="5.5" r="2.5" />
      <circle cx="11.5" cy="5" r="1.75" />
      <circle cx="9.5" cy="11.5" r="2" />
      <path d="M7.4 5.3l2.4-.2M6.4 7.6l1.9 2.3" />
    </>
  ),
  // The glance widgets: a Number is a tile holding a 1; each section, its glyph (`GLANCE_GLYPH`).
  numbers: <path d="M3.5 2.5h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zM6.8 6.2 8.2 5v6M6.8 11h2.8" />,
  trend: <path d={GLANCE_GLYPH.chart} />,
  // Breakdown: a bar per row, longest first.
  breakdown: <path d="M2.5 3.5h11M2.5 8h7M2.5 12.5h4" />,
}

export function WidgetKindIcon({ kind, size = 14 }: { kind: WidgetKind; size?: number }) {
  return <Svg size={size}>{KIND_PATHS[kind]}</Svg>
}

/** The widget kind whose glyph a line icon is (the kinds' icons lead the picker). */
const KIND_OF_LINE_ICON: Partial<Record<LineIconKey, WidgetKind>> = Object.fromEntries(
  (Object.entries(KIND_LINE_ICON) as Array<[WidgetKind, LineIconKey]>).map(([kind, key]) => [key, kind]),
)

/**
 * One of the built-in line icons a user can pick, by key: a
 * widget kind's glyph or one of the app's generic icons — the one icon
 * family, nothing drawn twice.
 */
export function LineIcon({ name, size = 14 }: { name: LineIconKey; size?: number }) {
  const kind = KIND_OF_LINE_ICON[name]
  if (kind) return <WidgetKindIcon kind={kind} size={size} />
  switch (name) {
    case 'layout': return <LayoutIcon size={size} />
    case 'flag': return <FlagIcon size={size} />
    case 'check': return <CheckCircleIcon size={size} />
    case 'person': return <PersonIcon size={size} />
    case 'at': return <AtIcon size={size} />
    case 'hash': return <HashIcon size={size} />
    case 'envelope': return <EnvelopeIcon size={size} />
    case 'search': return <SearchIcon size={size} />
    case 'file': return <FileIcon size={size} />
    case 'lock': return <LockIcon size={size} />
    case 'funnel': return <FunnelIcon size={size} />
    case 'glasses': return <GlassesIcon size={size} />
    case 'repeat': return <RepeatIcon size={size} />
    case 'checklist': return <ChecklistIcon size={size} />
    case 'link': return <LinkIcon size={size} />
    case 'ring': return <RingIcon size={size} />
    case 'radar': return <RadarIcon size={size} />
    case 'table': return <TableIcon size={size} />
    case 'wall': return <WallIcon size={size} />
    case 'question': return <QuestionIcon size={size} />
    case 'option': return <OptionIcon size={size} />
    case 'plus': return <PlusIcon size={size} />
    case 'minus': return <MinusIcon size={size} />
    case 'warning': return <WarningIcon size={size} />
    case 'decision': return <DecisionIcon size={size} />
    case 'idea': return <IdeaIcon size={size} />
    case 'action': return <ActionIcon size={size} />
    default: return <WidgetKindIcon kind="lens" size={size} />
  }
}

/** A rounded rect split into three columns: the workspace / layout glyph. */
export function LayoutIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <rect x="2" y="2.5" width="12" height="11" rx="2" />
      <path d="M6.5 2.5v11M10 2.5v11" />
    </Svg>
  )
}

export function ChevronDownIcon({ size = 12 }: { size?: number }) {
  return <Svg size={size}><path d="M4 6l4 4 4-4" /></Svg>
}

export function ChevronUpIcon({ size = 14 }: { size?: number }) {
  return <Svg size={size}><path d="M4 10l4-4 4 4" /></Svg>
}

export function ChevronRightIcon({ size = 12 }: { size?: number }) {
  return <Svg size={size}><path d="M6 4l4 4-4 4" /></Svg>
}

export function ChevronLeftIcon({ size = 12 }: { size?: number }) {
  return <Svg size={size}><path d="M10 4l-4 4 4 4" /></Svg>
}

/**
 * Two chevrons pointing apart from a line: expand a collapsed row (`rows`,
 * up and down) or column (`columns`, the same turned a quarter: left and right).
 */
export function UnfoldIcon({ axis, size = 14 }: { axis: 'rows' | 'columns'; size?: number }) {
  return (
    <Svg size={size}>
      <g transform={axis === 'columns' ? 'rotate(90 8 8)' : undefined}>
        <path d="M3 8h10M5.5 5L8 2.5 10.5 5M5.5 11L8 13.5 10.5 11" />
      </g>
    </Svg>
  )
}

/** Two arrows chasing round: a recurring task. */
export function RepeatIcon({ size = 10 }: { size?: number }) {
  return (
    <Svg size={size}>
      <path d="M12.5 6.5A4.5 4.5 0 0 0 4.2 5M3.5 9.5A4.5 4.5 0 0 0 11.8 11" />
      <path d="M4 2.5V5h2.5M12 13.5V11H9.5" />
    </Svg>
  )
}

/** A page with a folded corner and two lines: a task's status / notes. */
export function NotesIcon({ size = 12 }: { size?: number }) {
  return (
    <Svg size={size}>
      <path d="M3.5 2h6l3 3v9h-9z" />
      <path d="M9.5 2v3h3" />
      <path d="M5.5 8.5h5M5.5 11h3.5" />
    </Svg>
  )
}

/** Lines of text: show titles. */
export function TitlesIcon({ size = 14 }: { size?: number }) {
  return <Svg size={size}><path d="M3 4.5h10M3 8h10M3 11.5h6" /></Svg>
}

/** A ring with a dot: jump to today. */
export function TodayIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 8h.01" strokeWidth={3} />
    </Svg>
  )
}

export function PlusIcon({ size = 14, strokeWidth = 1.6 }: { size?: number; strokeWidth?: number }) {
  return <Svg size={size} strokeWidth={strokeWidth}><path d="M8 3v10M3 8h10" /></Svg>
}

/** The plus's bar alone: a step down (a list tab menu's Zoom out). */
export function MinusIcon({ size = 14, strokeWidth = 1.6 }: { size?: number; strokeWidth?: number }) {
  return <Svg size={size} strokeWidth={strokeWidth}><path d="M3 8h10" /></Svg>
}

/** The Settings gear (stroke ≈ 1.9 at 16px): Settings, Customize panes…. */
export function GearIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

export function CloseIcon({ size = 10, strokeWidth = 2 }: { size?: number; strokeWidth?: number }) {
  return <Svg size={size} strokeWidth={strokeWidth}><path d="M4 4l8 8M12 4l-8 8" /></Svg>
}

export function MoreIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size} strokeWidth={2.4}>
      <path d="M3.5 8h.01M8 8h.01M12.5 8h.01" />
    </Svg>
  )
}

/** Two corners pulled outward: open a widget larger (its popup). */
export function ExpandIcon({ size = 14 }: { size?: number }) {
  return <Svg size={size}><path d="M9.5 3H13v3.5M13 3L9 7M6.5 13H3V9.5M3 13l4-4" /></Svg>
}

export function CheckIcon({ size = 14 }: { size?: number }) {
  return <Svg size={size} strokeWidth={2}><path d="M3.5 8.5l3 3 6-7" /></Svg>
}

/** A checklist: three lines, the lower two indented under a bracket (subtasks). */
export function ChecklistIcon({ size = 14 }: { size?: number }) {
  return <Svg size={size}><path d="M3 3.5h10M6 8h7M6 12.5h7M3 8v4.5" /></Svg>
}

/** An arrow turning in under a line: make this a subtask of another task. */
export function IndentIcon({ size = 14 }: { size?: number }) {
  return <Svg size={size}><path d="M4 3v5.5a2 2 0 0 0 2 2h6.5M9.5 7.5l3 3-3 3" /></Svg>
}

export function CopyIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M10.5 5.5V3.5a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2" />
    </Svg>
  )
}

export function PencilIcon({ size = 14 }: { size?: number }) {
  return <Svg size={size}><path d="M10.5 2.5l3 3L6 13H3v-3z" /></Svg>
}

/** Undo: a hook arrow back to the left. */
export function UndoIcon({ size = 14 }: { size?: number }) {
  return <Svg size={size}><path d="M5.5 3L2.5 6l3 3" /><path d="M2.5 6h7a4 4 0 0 1 0 8H7" /></Svg>
}

/** History: the Reset arrow with clock hands (the top bar's History). */
export function HistoryIcon({ size = 16 }: { size?: number }) {
  return <Svg size={size}><path d="M3 8a5 5 0 1 0 1.6-3.7M3 2.8v2.7h2.7" /><path d="M8 5.4V8l1.9 1.2" /></Svg>
}

/** A clock: Snooze. */
export function ClockIcon({ size = 14 }: { size?: number }) {
  return <Svg size={size}><circle cx="8" cy="8" r="5.5" /><path d="M8 5v3l2 1.3" /></Svg>
}

/** Reset: an arrow round a circle, back to its start (the Planner's Reset plan). */
export function ResetIcon({ size = 14 }: { size?: number }) {
  return <Svg size={size}><path d="M3 8a5 5 0 1 0 1.6-3.7M3 2.8v2.7h2.7" /></Svg>
}

/** A week's load: three bars of a chart on a baseline (the Planner's Week load…). */
export function WeekLoadIcon({ size = 14 }: { size?: number }) {
  return <Svg size={size}><path d="M2.5 13.5h11M4.5 11V8M8 11V4M11.5 11V6.5" /></Svg>
}

/** Redo: the undo arrow, mirrored. */
export function RedoIcon({ size = 14 }: { size?: number }) {
  return <Svg size={size}><path d="M10.5 3l3 3-3 3" /><path d="M13.5 6h-7a4 4 0 0 0 0 8H9" /></Svg>
}

/** An eye: show what is hidden (the layout edit mode's Content toggle). */
export function EyeIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" />
      <circle cx="8" cy="8" r="2" />
    </Svg>
  )
}

/** Four arrows out from the middle: move a card (the layout edit mode's toolbar). */
export function MoveIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <path d="M8 1.75v12.5M1.75 8h12.5M6 3.75l2-2 2 2M6 12.25l2 2 2-2M3.75 6l-2 2 2 2M12.25 6l2 2-2 2" />
    </Svg>
  )
}

export function TrashIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <path d="M2.5 4.5h11M6 4.5V3h4v1.5M4 4.5l.7 9h6.6l.7-9" />
    </Svg>
  )
}

export function SplitRightIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <rect x="2" y="2.5" width="12" height="11" rx="2" />
      <path d="M8 2.5v11" />
    </Svg>
  )
}

export function SplitBelowIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <rect x="2" y="2.5" width="12" height="11" rx="2" />
      <path d="M2 8h12" />
    </Svg>
  )
}

export function CloseCellIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <rect x="2.5" y="2.5" width="11" height="11" rx="2" />
      <path d="M6 6l4 4M10 6l-4 4" />
    </Svg>
  )
}

/** Funnel: a screen (top-bar) filter. */
export function FunnelIcon({ size = 12 }: { size?: number }) {
  return <Svg size={size}><path d="M2.5 3h11l-4.25 5.25V13l-2.5-1.5V8.25z" /></Svg>
}


/** A ring with a wedge: one of the pickable line icons (`LineIcon`; once Project pulse's glyph). */
function RingIcon({ size = 14 }: { size?: number }) {
  return <Svg size={size}><path d="M8 2.5a5.5 5.5 0 1 1 0 11a5.5 5.5 0 1 1 0-11zM8 2.5V8h5.5" /></Svg>
}

/** A radar — two rings, the cross, a dot near the middle: one of the pickable line icons (`LineIcon`; once the Pressure radar's glyph). */
function RadarIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <circle cx="8" cy="8" r="5.5" />
      <circle cx="8" cy="8" r="2.5" />
      <path d="M8 2.5v11M2.5 8h11" strokeWidth="1" />
      <circle cx="10.4" cy="6" r="1.1" fill="currentColor" stroke="none" />
    </Svg>
  )
}

/** A table with a heading row and column: one of the pickable line icons (`LineIcon`). */
function TableIcon({ size = 14 }: { size?: number }) {
  return <Svg size={size}><path d="M2.5 2.5h11v11h-11zM2.5 6h11M6 2.5v11M2.5 9.75h11M9.75 6v7.5" /></Svg>
}

/** Blocks of squares, the last filled: one of the pickable line icons (`LineIcon`; once the List wall's glyph). */
function WallIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <path d="M2.5 2.5h4v4h-4zM9.5 2.5h4v4h-4zM2.5 9.5h4v4h-4z" />
      <path d="M9.5 9.5h4v4h-4z" fill="currentColor" stroke="none" />
    </Svg>
  )
}

/** Glasses: one of the pickable line icons (`LineIcon`). */
function GlassesIcon({ size = 16 }: { size?: number }) {
  return (
    <Svg size={size}>
      <circle cx="4.5" cy="10" r="3" />
      <circle cx="11.5" cy="10" r="3" />
      <path d="M7.5 10h1M1.5 9.5 3.5 4h2M14.5 9.5 12.5 4h-2" />
    </Svg>
  )
}

/** Sort lines: a list's group · sort. */
export function SortIcon({ size = 14 }: { size?: number }) {
  return <Svg size={size}><path d="M2.5 4.5h11M4.5 8h7M6.5 11.5h3" /></Svg>
}

/** An arrow up (a sort's natural order) or down (reversed). */
export function SortDirectionIcon({ direction, size = 14 }: { direction: 'asc' | 'desc'; size?: number }) {
  return (
    <Svg size={size}>
      {direction === 'asc'
        ? <path d="M8 13V3M4 7l4-4 4 4" />
        : <path d="M8 3v10M4 9l4 4 4-4" />}
    </Svg>
  )
}

/** Two chain links: shared between widgets. */
export function LinkIcon({ size = 12 }: { size?: number }) {
  return (
    <Svg size={size}>
      <path d="M7 9a2.5 2.5 0 0 0 3.5 0l2-2A2.5 2.5 0 0 0 9 3.5l-.75.75" />
      <path d="M9 7a2.5 2.5 0 0 0-3.5 0l-2 2A2.5 2.5 0 0 0 7 12.5l.75-.75" />
    </Svg>
  )
}

/** `@`: people. */
export function AtIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <circle cx="8" cy="8" r="2.5" />
      <path d="M10.5 8v1a2 2 0 0 0 3 0V8A5.5 5.5 0 1 0 11 12.6" />
    </Svg>
  )
}

/** `#`: tags. */
export function HashIcon({ size = 14 }: { size?: number }) {
  return <Svg size={size}><path d="M6 2.5 5 13.5M11 2.5l-1 11M3 6h10.5M2.5 10H13" /></Svg>
}

/** A flag: follow-up. */
export function FlagIcon({ size = 14 }: { size?: number }) {
  return <Svg size={size}><path d="M4 14V2.5M4 3h7.5l-1.5 3 1.5 3H4" /></Svg>
}

/** A half-filled circle: status. */
export function StatusRingIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 2.5v11a5.5 5.5 0 0 0 0-11z" fill="currentColor" />
    </Svg>
  )
}

/** A magnifier: text search. */
export function SearchIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <circle cx="7" cy="7" r="4.5" />
      <path d="M10.5 10.5 14 14" />
    </Svg>
  )
}

/** A box with an arrow out of its corner: open. */
export function OpenIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <path d="M9.5 2.5h4v4M13.5 2.5 8 8" />
      <path d="M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3" />
    </Svg>
  )
}

/** A check in a circle: complete. */
export function CheckCircleIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M5.75 8.25l1.6 1.6 2.9-3.2" />
    </Svg>
  )
}

/** A check in a task's own square (its rounded box): the Tasks space. */
export function TaskSquareIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <rect x="2.5" y="2.5" width="11" height="11" rx="3.1" />
      <path d="M5.3 8.3l1.9 1.9 3.6-4.2" />
    </Svg>
  )
}

/** A head and shoulders: a person. */
export function PersonIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <circle cx="8" cy="5.5" r="2.5" />
      <path d="M3.5 13.5a4.5 4.5 0 0 1 9 0" />
    </Svg>
  )
}

/** An envelope: email. */
export function EnvelopeIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <rect x="2" y="3.5" width="12" height="9" rx="1.5" />
      <path d="M2.5 4.75 8 8.75l5.5-4" />
    </Svg>
  )
}

/** A reply arrow: a check-in reply pasted back. */
export function ReplyIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <path d="M6.5 4 3 7.5 6.5 11" />
      <path d="M3 7.5h6a4 4 0 0 1 4 4V13" />
    </Svg>
  )
}

/** Three list lines and a play triangle: a review (Review with X) — step through these tasks. */
export function ReviewIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size} strokeWidth={1.5}>
      <path d="M2.5 4h8M2.5 7.5h8M2.5 11h4" />
      <path d="M9.5 9.5v4.5l3.75-2.25z" />
    </Svg>
  )
}

/** A short bar: the mixed state of a checkbox item. */
export function DashIcon({ size = 14 }: { size?: number }) {
  return <Svg size={size} strokeWidth={2}><path d="M4.5 8h7" /></Svg>
}

/** A page with a folded corner. */
function FileIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <path d="M4 2h5l3.5 3.5V14H4z" />
      <path d="M9 2v3.5h3.5" />
    </Svg>
  )
}

/** A padlock. */
function LockIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <rect x="3.5" y="7" width="9" height="6.5" rx="1.5" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
    </Svg>
  )
}

/** Two bars: the screen filter's pause. */
export function PauseIcon({ size = 14 }: { size?: number }) {
  return <Svg size={size}><path d="M6 4v8M10 4v8" /></Svg>
}

/** A triangle pointing right: resume (the screen filter paused). */
export function PlayIcon({ size = 14 }: { size?: number }) {
  return <Svg size={size}><path d="M5.5 3.5v9l7-4.5z" /></Svg>
}

/** A circle with an exclamation mark: something failed. */
export function AlertCircleIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 5.2v3.3M8 10.8h.01" />
    </Svg>
  )
}

/** A triangle with an exclamation mark: a warning (backups). */
export function WarningIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <path d="M8 2.5 14 13H2z" />
      <path d="M8 6.5v3M8 11.2h.01" />
    </Svg>
  )
}

/** A question mark in a circle: one of the pickable line icons (`LineIcon`; a map type's glyph). */
function QuestionIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M6.5 6.6a1.6 1.6 0 1 1 2.3 1.5c-.5.3-.8.6-.8 1.1M8 11.2h.01" />
    </Svg>
  )
}

/** A diamond: one of the pickable line icons (`LineIcon`; a map type's glyph). */
function OptionIcon({ size = 14 }: { size?: number }) {
  return <Svg size={size}><path d="M8 2.5 13.5 8 8 13.5 2.5 8z" /></Svg>
}

/** A diamond with a tick: one of the pickable line icons (`LineIcon`; a map type's glyph). */
function DecisionIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <path d="M8 2.5 13.5 8 8 13.5 2.5 8z" />
      <path d="M6 8.1l1.4 1.4 2.6-2.9" />
    </Svg>
  )
}

/** A light bulb: one of the pickable line icons (`LineIcon`; a map type's glyph). */
function IdeaIcon({ size = 14 }: { size?: number }) {
  return <Svg size={size}><path d="M5.5 9.5a3.8 3.8 0 1 1 5 0c-.5.5-.8 1-.8 1.7H6.3c0-.7-.3-1.2-.8-1.7zM6.6 13.5h2.8" /></Svg>
}

/** An arrow to the right: one of the pickable line icons (`LineIcon`; a map type's glyph). */
function ActionIcon({ size = 14 }: { size?: number }) {
  return <Svg size={size}><path d="M3 8h9.5M9 4.5 12.5 8 9 11.5" /></Svg>
}

/** A circle with an i: a status note. */
export function InfoIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg size={size}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 7.5v3.3M8 5.2h.01" />
    </Svg>
  )
}
