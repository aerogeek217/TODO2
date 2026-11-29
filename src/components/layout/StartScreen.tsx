import { useEffect, useId, useState } from 'react'
import { useUIStore } from '../../stores/ui-store'
import type { LaunchStep } from '../../services/app-startup'
import { START_SCREEN_EXPLAIN_MS, startScreenCopy } from './start-screen'
import styles from './StartScreen.module.css'

/**
 * Whether the part of launch under way has taken long (`START_SCREEN_EXPLAIN_MS`).
 * While a confirm prompt is up (`held`) nothing is slow: launch waits for the user.
 */
function useSlowStep(step: LaunchStep, held: boolean): boolean {
  const waitingOn = held ? null : step
  const [stretch, setStretch] = useState({ of: waitingOn, n: 0 })
  if (stretch.of !== waitingOn) setStretch({ of: waitingOn, n: stretch.n + 1 })
  const [slowStretch, setSlowStretch] = useState(-1)
  const n = stretch.n
  useEffect(() => {
    if (waitingOn == null) return
    const timer = setTimeout(() => setSlowStretch(n), START_SCREEN_EXPLAIN_MS)
    return () => clearTimeout(timer)
  }, [waitingOn, n])
  return waitingOn != null && stretch.of === waitingOn && slowStretch === n
}

/**
 * The start screen: what shows until launch is done (`App`'s version check
 * and `runAppStartup`, whose part under way is `step`). A spinner and
 * `Loading…` at first. Once one part has taken long (`START_SCREEN_EXPLAIN_MS`),
 * it says which step is waiting and offers Reload.
 */
export function StartScreen({ step }: { step: LaunchStep }) {
  const confirmQuestion = useUIStore((s) => s.confirmPrompts.length > 0)
  const titleId = useId()
  const slow = useSlowStep(step, confirmQuestion)

  if (!slow) {
    return (
      <div className={styles.screen} data-testid="start-screen">
        <div className={styles.spinner} />
        Loading…
      </div>
    )
  }

  const copy = startScreenCopy(step)
  return (
    <div className={styles.screen} data-testid="start-screen" data-slow-step={step}>
      <section className={styles.card} aria-labelledby={titleId}>
        <div role="status">
          <h2 id={titleId} className={styles.title}>
            <span className={styles.spinner} aria-hidden="true" />
            {copy.title}
          </h2>
          <p className={styles.body}>{copy.body}</p>
        </div>
        <div className={styles.actions}>
          <button type="button" className={styles.secondary} onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </section>
    </div>
  )
}
