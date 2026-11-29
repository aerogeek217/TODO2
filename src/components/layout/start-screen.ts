import type { LaunchStep } from '../../services/app-startup'

/** How long one part of launch may take before the start screen names it and offers Reload. */
export const START_SCREEN_EXPLAIN_MS = 6000

type StartScreenAction = 'reload'

interface StartScreenCopy {
  title: string
  body: string
  actions: readonly StartScreenAction[]
}

/** The start screen's words once a part of launch has taken long (`START_SCREEN_EXPLAIN_MS`). */
export function startScreenCopy(step: LaunchStep): StartScreenCopy {
  switch (step) {
    case 'database':
      return {
        title: 'Still opening the database…',
        body: 'Your browser hasn’t answered yet. If TODO2 is open in another tab or window, close it there, then reload. Your tasks stay in this browser.',
        actions: ['reload'],
      }
    case 'tasks':
      return {
        title: 'Still loading tasks…',
        body: 'Your browser hasn’t answered yet. Reloading starts again; your tasks stay in this browser.',
        actions: ['reload'],
      }
  }
}
