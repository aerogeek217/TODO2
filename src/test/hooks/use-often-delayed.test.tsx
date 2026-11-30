import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import type { TodoEvent } from '../../models'
import { useOftenDelayed, useOftenDelayedSync } from '../../hooks/use-often-delayed'
import { useOftenDelayedStore } from '../../stores/often-delayed-store'
import { useSettingsStore } from '../../stores/settings-store'
import { useStatusUpdateStore } from '../../stores/status-update-store'
import { useTodoStore } from '../../stores/todo-store'
import { trendEventsKey, useTrendEventsStore } from '../../stores/trend-events-store'
import { makeTodo } from '../helpers'

/**
 * The often delayed host (`useOftenDelayedSync`) and its readers: the
 * `week-load` events window shared with the week load, the threshold read
 * live, nothing read at 0, and an unchanged task keeping its object.
 */

const NOW = new Date(2026, 10, 25, 14, 0) // Wed
const TODAY = new Date(2026, 10, 25)
const OLD = new Date(2026, 8, 1)
const nov = (d: number, h = 0) => new Date(2026, 10, d, h)
const iso = (d: Date) => d.toISOString()

let seq = 0
const ev = (todoId: number, at: Date, from: Date, to: Date): TodoEvent => ({
  id: ++seq, todoId, type: 'deadline', fromValue: iso(from), toValue: iso(to), timestamp: iso(at),
})

/** Task 1's due date moved on its own day three times (Nov 2 → 3 → 4 → 30); task 2's once. */
const EVENTS: TodoEvent[] = [
  ev(1, nov(2, 10), nov(2), nov(3)), ev(1, nov(3, 10), nov(3), nov(4)), ev(1, nov(4, 10), nov(4), nov(30)),
  ev(2, nov(9, 10), nov(9), nov(30)),
]

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  useSettingsStore.setState({ weekStartsOn: 1, planLogSince: OLD, historyLogSince: OLD, oftenDelayedAfter: 3 })
  useStatusUpdateStore.setState({ loaded: true, byTodo: new Map() })
  useTodoStore.setState({
    todos: [
      makeTodo({ id: 1, title: 'Alpha', dueDate: nov(30), createdAt: OLD, modifiedAt: OLD }),
      makeTodo({ id: 2, title: 'Beta', dueDate: nov(30), createdAt: OLD, modifiedAt: OLD }),
    ],
  })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

function withEvents(events: TodoEvent[] | null): void {
  useTrendEventsStore.setState({
    entries: new Map([[trendEventsKey('week-load', TODAY, 1), { events, stale: false, loading: events == null }]]),
    generation: 0,
  })
}

describe('useOftenDelayedSync', () => {
  it('publishes nothing until the events are read, then the tasks at or over the threshold', () => {
    withEvents(null)
    renderHook(() => useOftenDelayedSync())
    expect(useOftenDelayedStore.getState().ready).toBe(false)

    act(() => withEvents(EVENTS))
    const { byId, ids, ready } = useOftenDelayedStore.getState()
    expect(ready).toBe(true)
    expect([...ids]).toEqual([1])
    expect(byId.get(1)).toEqual({ count: 3, since: nov(2) })
  })

  it('reads Often delayed after live', () => {
    withEvents(EVENTS)
    renderHook(() => useOftenDelayedSync())
    expect([...useOftenDelayedStore.getState().ids]).toEqual([1])
    act(() => useSettingsStore.setState({ oftenDelayedAfter: 1 }))
    expect([...useOftenDelayedStore.getState().ids].sort()).toEqual([1, 2])
    act(() => useSettingsStore.setState({ oftenDelayedAfter: 4 }))
    expect(useOftenDelayedStore.getState().ids.size).toBe(0)
  })

  it('reads no events at 0 (off), and publishes none', () => {
    const load = vi.spyOn(useTrendEventsStore.getState(), 'load')
    useSettingsStore.setState({ oftenDelayedAfter: 0 })
    renderHook(() => useOftenDelayedSync())
    expect(load).not.toHaveBeenCalled()
    expect(useOftenDelayedStore.getState()).toMatchObject({ ready: true })
    expect(useOftenDelayedStore.getState().ids.size).toBe(0)
  })

  it('a recompute that changes nothing keeps each task’s object and the same id set', () => {
    withEvents(EVENTS)
    renderHook(() => useOftenDelayedSync())
    const { result } = renderHook(() => useOftenDelayed(1))
    const before = result.current
    const ids = useOftenDelayedStore.getState().ids
    // Another task's edit: a new todos array, the same answer.
    act(() => useTodoStore.setState((s) => ({ todos: s.todos.map((t) => (t.id === 2 ? { ...t, title: 'Beta 2' } : t)) })))
    expect(result.current).toBe(before)
    expect(useOftenDelayedStore.getState().ids).toBe(ids)
  })
})
