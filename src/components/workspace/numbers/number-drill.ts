import { useUIStore } from '../../../stores/ui-store'
import type { OnGlanceDrill } from '../glance/glance-types'

/** A Number's click on its count (in a cell, on a phone, in the widget popup): the tasks behind it, in the task dialog. */
export const showNumberDrill: OnGlanceDrill = (drill) => useUIStore.getState().showTaskDialog(drill)
