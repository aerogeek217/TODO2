/**
 * File System Access API wrappers. The standard DOM lib does not declare
 * `showSaveFilePicker`, `showOpenFilePicker`, `showDirectoryPicker`, or
 * `queryPermission` / `requestPermission`, so we declare the shapes here and
 * expose typed accessors that return the picker function (when supported by
 * the running browser) or `undefined`.
 *
 * The one place that casts `window` / `FileSystemHandle` for File System
 * Access APIs, so callers stay cast-free.
 */

type HandlePermissionMode = 'read' | 'readwrite'

interface FilePickerAcceptType {
  description?: string
  accept: Record<string, string[]>
}

interface ShowSaveFilePickerOptions {
  suggestedName?: string
  types?: FilePickerAcceptType[]
  startIn?: FileSystemHandle | string
  excludeAcceptAllOption?: boolean
}

interface ShowOpenFilePickerOptions {
  multiple?: boolean
  types?: FilePickerAcceptType[]
  startIn?: FileSystemHandle | string
  excludeAcceptAllOption?: boolean
}

interface ShowDirectoryPickerOptions {
  id?: string
  mode?: HandlePermissionMode
  startIn?: FileSystemHandle | string
}

type ShowSaveFilePicker = (opts: ShowSaveFilePickerOptions) => Promise<FileSystemFileHandle>
type ShowOpenFilePicker = (opts: ShowOpenFilePickerOptions) => Promise<FileSystemFileHandle[]>
type ShowDirectoryPicker = (opts?: ShowDirectoryPickerOptions) => Promise<FileSystemDirectoryHandle>

interface FSAWindow {
  showSaveFilePicker?: ShowSaveFilePicker
  showOpenFilePicker?: ShowOpenFilePicker
  showDirectoryPicker?: ShowDirectoryPicker
}

interface PermissionCapableHandle {
  queryPermission?: (desc?: { mode?: HandlePermissionMode }) => Promise<PermissionState>
  requestPermission?: (desc?: { mode?: HandlePermissionMode }) => Promise<PermissionState>
}

export function getSaveFilePicker(): ShowSaveFilePicker | undefined {
  return (window as unknown as FSAWindow).showSaveFilePicker
}

export function getOpenFilePicker(): ShowOpenFilePicker | undefined {
  return (window as unknown as FSAWindow).showOpenFilePicker
}

export function getDirectoryPicker(): ShowDirectoryPicker | undefined {
  return typeof window === 'undefined' ? undefined : (window as unknown as FSAWindow).showDirectoryPicker
}

/** Checks permission on a stored File System Access handle, defaulting to `'granted'` if unsupported. */
export async function queryHandlePermission(handle: FileSystemHandle, mode: HandlePermissionMode): Promise<PermissionState> {
  const fn = (handle as unknown as PermissionCapableHandle).queryPermission
  return fn ? fn.call(handle, { mode }) : 'granted'
}

/** Requests permission on a stored File System Access handle during a user gesture. */
export async function requestHandlePermission(handle: FileSystemHandle, mode: HandlePermissionMode): Promise<PermissionState> {
  const fn = (handle as unknown as PermissionCapableHandle).requestPermission
  return fn ? fn.call(handle, { mode }) : 'granted'
}
