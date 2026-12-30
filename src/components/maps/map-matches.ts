import { createContext, useContext } from 'react'

export const MapMatches = createContext<ReadonlySet<string> | null>(null)

export function useMapMatch(id: string) {
  return useContext(MapMatches)?.has(id) ? '' : undefined
}
