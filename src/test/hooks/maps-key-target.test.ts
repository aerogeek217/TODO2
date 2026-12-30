import { describe, expect, it } from 'vitest'
import { keepsBrowserMenu } from '../../hooks/maps/map-key-target'

describe('keepsBrowserMenu', () => {
  it('leaves the browser’s menu to a field only while text is selected in it', () => {
    const field = document.createElement('textarea')
    field.value = 'Who signs the permit?'
    document.body.append(field)
    field.setSelectionRange(4, 4)
    expect(keepsBrowserMenu(field)).toBe(false)
    field.setSelectionRange(4, 11)
    expect(keepsBrowserMenu(field)).toBe(true)
    field.remove()
  })

  it('never for anything that is not a field', () => {
    const div = document.createElement('div')
    expect(keepsBrowserMenu(div)).toBe(false)
    expect(keepsBrowserMenu(null)).toBe(false)
    const box = document.createElement('input')
    box.type = 'checkbox'
    expect(keepsBrowserMenu(box)).toBe(false)
  })
})
