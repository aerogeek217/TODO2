import { createContext } from 'react'

/** The gap between the top bar (or History, while it is open) and what opens under the History button, px. */
export const UNDER_TOP_BAR_GAP_PX = 6

/** True inside `ConfirmationStack` while it hangs under the History button: the undo bar and the New notice drop their own places. */
export const ConfirmAnchoredContext = createContext(false)
