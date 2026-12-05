import { expect, test, type Locator, type Page } from '@playwright/test'
import { createTab, kindTabTitle, WIDGET_KINDS, widgetKindAddLabel, widgetKindLabel, widgetKindsOf, type WidgetKind } from '../src/models/workspace-layout'
import { addWidgetAsTab, openChangeWidget, pickWidgetKind, seedWorkspace, wsCell, type WsLayoutSeed, wsRow } from './fixtures/workspace'

/**
 * Every widget kind (from the one kind table) can be added, switched to and
 * closed on the desktop, and shows in the phone's column view. A list tab
 * whose list was deleted reads "(Deleted list)" in the tab strip's overflow
 * menu too.
 */

/** The list the list tabs show: the name a layout's first new list gets. */
const LIST = 'New list'

/** What a kind's body shows, to know it rendered. */
function body(cell: Locator, kind: WidgetKind): Locator {
  switch (kind) {
    case 'lens': return cell.locator('[data-list-widget]')
    case 'calendar': return cell.locator('[data-calendar-widget]')
    case 'notes': return cell.locator('.cm-content')
    case 'review': return cell.locator('[data-review-widget]')
    case 'planner': return cell.locator('[data-planner]')
    case 'neglect': return cell.locator('[data-neglect-map]')
    case 'clusters': return cell.locator('[data-clusters]')
    case 'shortcuts': return cell.locator('[data-shortcuts]')
    // The Numbers: each Number's frame (one, for a new Numbers widget).
    case 'numbers': return cell.locator('[data-glance="number"]')
    default: return cell.locator(`[data-glance="${kind}"]`)
  }
}

/** A kind's tab title: a list tab shows its list, a Number its metric. */
const title = (kind: WidgetKind) => (kind === 'lens' ? LIST : kindTabTitle(createTab(kind, 't')))
/** A kind's tab (its name may go on with a count — not with another kind's longer title). */
const tab = (page: Page, kind: WidgetKind) => {
  const mine = title(kind)
  const longer = WIDGET_KINDS.map(title).filter((t) => t !== mine && t.startsWith(mine)).map((t) => t.slice(mine.length))
  return page.getByRole('tab', { name: new RegExp(`^${mine}${longer.length > 0 ? `(?!${longer.join('|')})` : ''}`) })
}
/** The add-widget menu's items: the task kinds, then the Insights submenu. */
/** No editor opens on add (decision 8): no Edit list, no Number or chart editor. */
const noEditor = async (page: Page) => {
  await expect(page.getByRole('dialog', { name: /^Edit list / })).toHaveCount(0)
  await expect(page.locator('[data-number-editor], [data-chart-editor], [data-trend-editor]')).toHaveCount(0)
}
/** The menus that add or change a widget name each kind by its add label (the Numbers: Number). */
const MENU_ITEMS = [...widgetKindsOf('tasks').map(widgetKindAddLabel), 'Insights']

test.describe('desktop', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test('every kind can be added as a tab, switched to and closed', async ({ page }) => {
    // It walks every kind twice (add, then switch): that outlasts the default timeout under load.
    test.slow()
    // (A layout's lists are the ones it shows: the list tab makes its own.)
    await seedWorkspace(page, {
      tasks: [{ title: 'A task' }],
      layouts: [{ name: 'Blank', columns: [] }],
    })
    // The empty layout offers every kind, in the table's order.
    await expect(page.getByText('This layout is empty')).toBeVisible()
    for (const kind of WIDGET_KINDS) await expect(page.getByRole('button', { name: widgetKindAddLabel(kind), exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Notes', exact: true }).click()
    const cell = page.locator('[data-ws-cell]').first()
    await expect(body(cell, 'notes')).toBeVisible()

    // Add: every kind but Notes, from the add-tab menu (a list gets a new list; no editor opens) —
    // the first from the ⋯'s Add widget as tab ›: one widget has no strip, so no + (D26 AA1; E4).
    for (const kind of WIDGET_KINDS.filter((k) => k !== 'notes')) {
      const plus = page.getByRole('button', { name: 'Add tab' })
      if (await plus.count() > 0) {
        await plus.click()
        const menu = page.getByRole('menu', { name: 'Add widget' })
        await expect(menu.getByRole('menuitem')).toHaveText(MENU_ITEMS)
        await pickWidgetKind(page, 'Add widget', widgetKindAddLabel(kind))
      } else {
        await addWidgetAsTab(page, (await cell.getAttribute('data-ws-cell')) ?? '', widgetKindAddLabel(kind))
      }
      await expect(tab(page, kind)).toHaveAttribute('aria-selected', 'true')
      await noEditor(page)
      await expect(body(cell, kind)).toBeVisible()
    }

    // A Numbers widget's menu has no Change widget › (it adds Numbers instead).
    await tab(page, 'numbers').first().click()
    await tab(page, 'numbers').first().click({ button: 'right' })
    await expect(page.getByRole('menu', { name: 'Cell options' }).getByRole('menuitem', { name: 'Add number' })).toBeVisible()
    await expect(page.getByRole('menu', { name: 'Cell options' }).getByRole('menuitem', { name: /^Change widget/ })).toHaveCount(0)
    await page.keyboard.press('Escape')

    // Switch: the first tab (Notes) through every other kind but Numbers and back, from its menu.
    let current: WidgetKind = 'notes'
    for (const kind of [...WIDGET_KINDS.filter((k) => k !== 'notes' && k !== 'numbers'), 'notes' as const]) {
      await tab(page, current).first().click()
      await tab(page, current).first().click({ button: 'right' })
      const menu = page.getByRole('menu', { name: 'Cell options' })
      // The widget's part is headed by its kind; Change widget › names it and checks it in its submenu.
      await expect(menu.locator(':scope > [role="presentation"]').first()).toHaveText(widgetKindLabel(current))
      await expect(menu.getByRole('menuitem', { name: /^Change widget/ })).toContainText(widgetKindLabel(current))
      const kinds = await openChangeWidget(page)
      await expect(kinds.getByRole('menuitemradio', { name: widgetKindAddLabel(current), exact: true })).toHaveAttribute('aria-checked', 'true')
      await kinds.getByRole('menuitemradio', { name: widgetKindAddLabel(kind), exact: true }).click()
      // Switched to List: a new list of the layout; no editor opens.
      current = kind
      await expect(body(cell, kind)).toBeVisible()
      await noEditor(page)
    }

    // Remove: every tab; the last one — alone, no strip: its ⋯ › Remove widget — leaves the cell, empty (E4).
    for (const kind of WIDGET_KINDS.slice(0, -1)) {
      const t = tab(page, kind).first()
      await t.click()
      await t.getByRole('button', { name: `Remove ${title(kind)}` }).click()
    }
    await expect(cell.getByRole('tablist')).toHaveCount(0)
    await cell.hover()
    await cell.getByRole('button', { name: 'Cell options' }).click()
    await page.getByRole('menuitem', { name: 'Remove widget', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Empty cell' })).toBeVisible()
  })

  test('a list tab whose list was deleted reads “(Deleted list)” in the overflow menu', async ({ page }) => {
    const tabs = [{ id: 'gone', kind: 'lens' as const, listDefIdx: 1 }, ...WIDGET_KINDS.map((kind, i) => ({ id: `t${i}`, kind, ...(kind === 'lens' ? { listDefIdx: 0 } : {}) }))]
    await seedWorkspace(page, {
      listDefinitions: [{ name: LIST }, { name: 'Old list' }],
      layouts: [{
        name: 'Main',
        columns: [
          { id: 'c1', weight: 1, rows: [wsRow({ id: 'k1', tabs, activeTabId: 't4' })] },
          { id: 'c2', weight: 4, rows: [wsRow({ id: 'k2', tabs: [{ id: 'n', kind: 'notes' }] })] },
        ],
      }],
    })
    // The list goes (as with its layout's Save elsewhere): from the database and the store.
    await page.evaluate(async () => {
      const mod = (await import(/* @vite-ignore */ '/src/stores/list-definition-store.ts' as string)) as {
        useListDefinitionStore: { getState: () => { listDefinitions: Array<{ id: number; name: string }>; forgetLists: (ids: number[]) => void } }
      }
      const data = (await import(/* @vite-ignore */ '/src/data/database.ts' as string)) as { db: { listDefinitions: { delete: (id: number) => Promise<void> } } }
      const s = mod.useListDefinitionStore.getState()
      const old = s.listDefinitions.find((d) => d.name === 'Old list')
      if (old) {
        await data.db.listDefinitions.delete(old.id)
        s.forgetLists([old.id])
      }
    })
    const more = wsCell(page, 'k1').getByRole('button', { name: /more tabs$/ })
    await more.click()
    const menu = page.getByRole('menu', { name: 'More tabs' })
    await expect(menu.getByRole('menuitem', { name: '(Deleted list)' })).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: 'List', exact: true })).toHaveCount(0)
  })

  test('the overflow menu names a list as its tab does: the unsaved name while it is being edited', async ({ page }) => {
    const tabs = [{ id: 'renamed', kind: 'lens' as const, listDefIdx: 1 }, ...WIDGET_KINDS.map((kind, i) => ({ id: `t${i}`, kind, ...(kind === 'lens' ? { listDefIdx: 0 } : {}) }))]
    await seedWorkspace(page, {
      listDefinitions: [{ name: LIST }, { name: 'Old name' }],
      layouts: [{
        name: 'Main',
        columns: [
          { id: 'c1', weight: 1, rows: [wsRow({ id: 'k1', tabs, activeTabId: 't4' })] },
          { id: 'c2', weight: 4, rows: [wsRow({ id: 'k2', tabs: [{ id: 'n', kind: 'notes' }] })] },
        ],
      }],
    })
    // An unsaved rename (what Edit list's name field writes).
    await page.evaluate(async () => {
      const defs = (await import(/* @vite-ignore */ '/src/stores/list-definition-store.ts' as string)) as {
        useListDefinitionStore: { getState: () => { listDefinitions: Array<{ id: number; name: string }> } }
      }
      const drafts = (await import(/* @vite-ignore */ '/src/stores/list-draft-store.ts' as string)) as {
        useListDraftStore: { getState: () => { edit: (id: number, fn: (d: { name: string }) => { name: string }) => void } }
      }
      const old = defs.useListDefinitionStore.getState().listDefinitions.find((d) => d.name === 'Old name')
      if (old) drafts.useListDraftStore.getState().edit(old.id, (d) => ({ ...d, name: 'New name' }))
    })
    await wsCell(page, 'k1').getByRole('button', { name: /more tabs$/ }).click()
    const menu = page.getByRole('menu', { name: 'More tabs' })
    await expect(menu.getByRole('menuitem', { name: 'New name' })).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: 'Old name' })).toHaveCount(0)
  })
})

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('the one scroll shows every kind', async ({ page }) => {
    const layout: WsLayoutSeed = {
      name: 'Kinds',
      columns: WIDGET_KINDS.map((kind, i) => ({ id: `col${i}`, rows: [wsRow({ id: `cell${i}`, tabs: [{ id: `tab${i}`, kind, ...(kind === 'lens' ? { listDefIdx: 0 } : {}) }] })] })),
    }
    await seedWorkspace(page, { listDefinitions: [{ name: LIST }], tasks: [{ title: 'A task' }], layouts: [layout] })
    for (const [i, kind] of WIDGET_KINDS.entries()) {
      await wsCell(page, `cell${i}`).scrollIntoViewIfNeeded()
      await expect(body(wsCell(page, `cell${i}`), kind)).toBeInViewport()
    }
  })
})
