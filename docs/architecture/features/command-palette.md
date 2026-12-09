# Command palette

`Ctrl+K` opens one palette, `components/overlays/CommandPalette`, in both spaces. `App.tsx` gives it its commands and its search: on `/` the registry's commands (`services/command-registry.createCommands`) and its task search (`searchDynamicCommands`); on `/maps` Maps' commands and its search over the maps' items and the tasks on no map ([maps](maps.md#the-palette)). The palette's steps, its fuzzy match and its groups are in its row in [components](../components.md).

## What a query finds

- **Commands** are matched loosely with Fuse over their names (and categories): the typed letters need only appear in order, near enough. With several words each word must match on its own. A query also reaches the leaves inside steps, each listed by its path (`Go to Layout › Planning`).
- **Search results** come from the space's search, unless the query starts with `>` (commands only) or a step is open. They hold what was typed, case-insensitive. At most 20 are listed.

## The order

With a query typed at the top level (not after `>`, not inside a step) the rows are ordered by how their shown name holds the query (`components/overlays/palette-order`):

1. The query starts a word in the name (`tent` in `Tents`, `Pack the tents`, `Go to Layout › Tent Plans`).
2. The query is in the name, but only inside a word (`tent` in `Contents`).
3. The name matches only loosely (`tent` in `Copy Map as Text`).

The query is compared as one phrase, ignoring case, runs of spaces as one: `copy map` is in `Copy Map as Text`, `clear filters` is not in `Clear All Filters` (that one is found loosely).

- **Inside a group** the rows go by that order; rows that tie keep the search's order.
- **The groups** keep their headings and go by their best row; groups that tie keep the usual order: Maps, Navigation, Layouts, Tasks, Bulk Actions, Filters, Search Results. So `tent` puts the item Tents above Copy Map as Text, and a task titled with the word typed goes above a command that matches the word loosely; a command typed by its name (`copy map`, `keyboard shortcuts`) stays on top, ahead of a result that holds the same words, since its group comes first in the usual order.
- **Only the order changes**: which rows show, and the cap of 20 results, are the search's.
- **Unchanged**: an empty query (the commands as listed), the `>` mode (commands in their usual order) and an open step (its rows in its own order).

The top row is active when the palette opens and whenever the query changes, so Enter runs it. The search runs in the same render as the commands, so results never arrive after them. A row picked with an arrow key stays active when the rows change under the same query (a task or item read again as the stores change); a new query starts again at the top.
