import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, act } from '@testing-library/react'
import { StartScreen } from '../../../components/layout/StartScreen'
import { START_SCREEN_EXPLAIN_MS, startScreenCopy } from '../../../components/layout/start-screen'
import { useUIStore } from '../../../stores/ui-store'
import type { LaunchStep } from '../../../services/app-startup'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
const buttons = () => screen.queryAllByRole('button').map((b) => b.textContent)
const explained = () => screen.getByTestId('start-screen').getAttribute('data-slow-step')

describe('StartScreen — the delay', () => {
  it.each<[LaunchStep, string]>([
    ['database', 'Still opening the database…'],
    ['tasks', 'Still loading tasks…'],
  ])('%s: Loading… and nothing else before the delay; its step named after it', (step, title) => {
    render(<StartScreen step={step} />)
    expect(screen.getByTestId('start-screen')).toHaveTextContent(/^Loading…$/)
    wait(START_SCREEN_EXPLAIN_MS - 1)
    expect(screen.getByTestId('start-screen')).toHaveTextContent(/^Loading…$/)
    expect(buttons()).toEqual([])
    expect(explained()).toBeNull()

    wait(1)
    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(title)
    expect(explained()).toBe(step)
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument()
  })

  it('each step is timed from its own start', () => {
    const view = render(<StartScreen step="database" />)
    wait(START_SCREEN_EXPLAIN_MS - 1)
    view.rerender(<StartScreen step="tasks" />)
    wait(START_SCREEN_EXPLAIN_MS - 1)
    expect(explained()).toBeNull()
    wait(1)
    expect(explained()).toBe('tasks')
  })

  it('no step’s words or actions speak of deleting anything', () => {
    for (const step of ['database', 'tasks'] as const) {
      const copy = startScreenCopy(step)
      expect(`${copy.title} ${copy.body}`).not.toMatch(/delet|clear|reset|eras/i)
      expect(copy.actions).toEqual(['reload'])
    }
  })

  it('while a confirm prompt is up: spinner alone; timer starts anew after the answer', () => {
    render(<StartScreen step="tasks" />)
    wait(START_SCREEN_EXPLAIN_MS)
    expect(explained()).toBe('tasks')

    act(() => {
      void useUIStore.getState().askConfirmation({
        title: 'Continue without a backup?',
        message: 'm',
        confirmLabel: 'Continue',
      })
    })
    expect(explained()).toBeNull()
    act(() => { useUIStore.getState().answerConfirmation(false) })
    expect(explained()).toBeNull()
    wait(START_SCREEN_EXPLAIN_MS)
    expect(explained()).toBe('tasks')
  })
})
