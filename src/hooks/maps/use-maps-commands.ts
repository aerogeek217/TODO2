import { useCallback, useMemo } from 'react'
import type { Command } from '../../services/command-registry'
import { createMapsCommands, searchMapsCommands, MAPS_PALETTE_PLACEHOLDER } from '../../services/maps/maps-commands'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import { useTodoStore } from '../../stores/todo-store'
import { canFoldAll, canUnfoldAll } from '../../utils/maps/fold-all'

/** The Maps palette: its commands, its search as it is typed in, and its field's words. */
interface MapsPalette {
  commands: Command[]
  search: (query: string) => Command[]
  placeholder: string
}

/**
 * The Maps palette for the maps as they are now: the commands
 * (`createMapsCommands`), rebuilt when they change — the open drawing's own
 * (the current item's, New Part…) read from it as the palette opens — and
 * the search (`searchMapsCommands`) over every map's items and the tasks
 * (`todo-store`), read as it is typed.
 */
export function useMapsCommands(): MapsPalette {
  const maps = useMapsStore((s) => s.maps)
  const openMapId = useMapsStore((s) => s.openMapId)
  const source = useMapDialogsStore((s) => s.paletteSource)
  const current = useMapDialogsStore((s) => s.current)
  const todos = useTodoStore((s) => s.todos)
  const open = maps.find((m) => m.id === openMapId)
  const view = open?.view ?? null
  const canFold = open ? canFoldAll(open) : false
  const canUnfold = open ? canUnfoldAll(open) : false
  const commands = useMemo(
    () => createMapsCommands({ maps, openMapId, view, folds: { canFold, canUnfold }, drawing: source?.(current) ?? [] }),
    [maps, openMapId, view, canFold, canUnfold, source, current],
  )
  const search = useCallback(
    (query: string) => searchMapsCommands(query, { maps, openMapId, tasks: todos }),
    [maps, openMapId, todos],
  )
  return useMemo(() => ({ commands, search, placeholder: MAPS_PALETTE_PLACEHOLDER }), [commands, search])
}
