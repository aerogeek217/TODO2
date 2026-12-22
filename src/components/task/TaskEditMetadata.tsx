import { useRef, useState, type ReactNode } from 'react'
import type { Interval, Person, Tag } from '../../models'
import { ChipSelector } from '../shared/ChipSelector'
import { NEUTRAL_PERSON_COLOR } from '../../constants'
import { personPickerItems, PERSON_PICKER_PLACEHOLDER } from '../../utils/person'
import { AnchoredPicker } from '../shared/AnchoredPicker'
import { PlusIcon } from '../shared/icons'
import { DueFacts } from './DueFacts'
import { RemoveButton } from '../shared/RemoveButton'
import { byName } from '../../utils/sort-order'
import { FactSection } from './TaskFacts'
import styles from './TaskDetails.module.css'

type MetadataDropdown = 'people' | 'tags'

interface TaskEditMetadataProps {
  // Due date + repeat
  deadline: Date | null
  /** The repeat (schema v84); null for none. */
  repeat: Interval | null
  onDeadlineChange: (next: Date | null) => void
  /** A new repeat typed (the ↻ popover's `RepeatField`: only when it changed; null removes it). */
  onRepeatChange: (every: Interval | null) => void
  /** The due date's state, as its row colours it (`row-date-state.dueState`). */
  dueTone?: 'past' | 'soon'

  // People & tags
  assignedPeople: Person[]
  assignedTags: Tag[]
  allPeople: Person[]
  allTags: Tag[]
  onTogglePerson: (id: number) => void
  onToggleTag: (id: number) => void
  onCreatePerson?: (name: string) => Promise<void>
  onCreateTag?: (name: string) => Promise<void>

  /** The Planned cell, after Due (`PlannedFacts`: the host's, stored or drafted). */
  planned?: ReactNode
}

/**
 * The fact band's People, Tags and Due cells (the task
 * editor and the review card alike), in that order after Status. Each person
 * and tag is a pill: its name opens the picker, its own × unassigns. After
 * them a dashed round **+** — always shown, so where to add one is never a
 * hover away — opens the picker too. The picker is placed by
 * `AnchoredPicker` under the cell's pills (flipped above near the bottom,
 * clamped inside the viewport); a press outside closes it — not one in a
 * layer stacked above (a person's / tag's menu or the dialog it opened), and
 * not one on the pills, whose own toggle runs. Due: `DueFacts` — a typed
 * date field (×, the ↻ repeat button, the calendar) over how far the date
 * is. Then the host's Planned cell (`planned`), the band's last.
 */
export function TaskEditMetadata({
  deadline, repeat, dueTone,
  onDeadlineChange, onRepeatChange,
  assignedPeople, assignedTags, allPeople, allTags,
  onTogglePerson, onToggleTag,
  onCreatePerson, onCreateTag, planned,
}: TaskEditMetadataProps) {
  const [openDropdown, setOpenDropdown] = useState<MetadataDropdown | null>(null)
  const peopleRef = useRef<HTMLDivElement>(null)
  const tagsRef = useRef<HTMLDivElement>(null)
  const toggleDropdown = (which: MetadataDropdown) => setOpenDropdown(openDropdown === which ? null : which)
  const close = () => setOpenDropdown(null)

  const assignedPeopleIds = new Set(assignedPeople.flatMap((p) => (p.id != null ? [p.id] : [])))
  const assignedTagIds = new Set(assignedTags.flatMap((t) => (t.id != null ? [t.id] : [])))

  return (
    <>
      <FactSection fact="people">
        <div className={styles.chipArea} ref={peopleRef} data-task-people="">
          {/* A pill: its name opens the picker, its × (a button of its own, beside it) unassigns. */}
          {assignedPeople.map((person) => (
            <span key={`p-${person.id}`} className={styles.personChip}>
              <button type="button" className={styles.chipOpen}
                onClick={() => toggleDropdown('people')}>
                <span className={styles.personAvatar} style={{ background: person.color || NEUTRAL_PERSON_COLOR }} aria-hidden="true">
                  {(person.initials || person.name).charAt(0).toUpperCase()}
                </span>
                <span className={styles.personName}>{person.name}</span>
              </button>
              <RemoveButton label={`Remove ${person.name}`}
                onClick={() => { if (person.id != null) onTogglePerson(person.id) }} />
            </span>
          ))}
          <button type="button" className={styles.chipAdd} aria-label="Add person" data-tooltip="Add person"
            aria-expanded={openDropdown === 'people'}
            onClick={() => toggleDropdown('people')}>
            <PlusIcon size={11} strokeWidth={2} />
          </button>
          {openDropdown === 'people' && (
            <AnchoredPicker anchorRef={peopleRef} onClose={close}>
              <div className={styles.chipDropdown}>
                <ChipSelector
                  items={personPickerItems(allPeople)}
                  selectedIds={assignedPeopleIds}
                  onToggle={onTogglePerson}
                  onCreate={onCreatePerson}
                  onClose={close}
                  avatars
                  entityMenu="person"
                  placeholder={PERSON_PICKER_PLACEHOLDER}
                />
              </div>
            </AnchoredPicker>
          )}
        </div>
      </FactSection>

      <FactSection fact="tags">
        <div className={styles.chipArea} ref={tagsRef} data-task-tags="">
          {assignedTags.map((tag) => (
            <span key={`t-${tag.id}`} className={styles.tagChip} style={{ color: tag.color, borderColor: tag.color }}>
              <button type="button" className={styles.chipOpen}
                onClick={() => toggleDropdown('tags')}>
                <span className={styles.personName}>#{tag.name}</span>
              </button>
              <RemoveButton label={`Remove #${tag.name}`}
                onClick={() => { if (tag.id != null) onToggleTag(tag.id) }} />
            </span>
          ))}
          <button type="button" className={styles.chipAdd} aria-label="Add tag" data-tooltip="Add tag"
            aria-expanded={openDropdown === 'tags'}
            onClick={() => toggleDropdown('tags')}>
            <PlusIcon size={11} strokeWidth={2} />
          </button>
          {openDropdown === 'tags' && (
            <AnchoredPicker anchorRef={tagsRef} onClose={close}>
              <div className={styles.chipDropdown}>
                <ChipSelector
                  items={allTags.toSorted(byName).flatMap((t) => (t.id != null ? [{ id: t.id, name: t.name, color: t.color }] : []))}
                  selectedIds={assignedTagIds}
                  onToggle={onToggleTag}
                  onCreate={onCreateTag}
                  onClose={close}
                  placeholder="Search tags..."
                  entityMenu="tag"
                />
              </div>
            </AnchoredPicker>
          )}
        </div>
      </FactSection>

      {/* One block of dates at the band's right end: Due and Planned, their fields joined. */}
      <div className={styles.factDates} role="group" aria-label="Dates" data-fact-dates="">
        <div className={styles.dateBlock}>
          <DueFacts
            deadline={deadline}
            repeat={repeat}
            tone={dueTone}
            onDeadlineChange={onDeadlineChange}
            onRepeatChange={onRepeatChange}
          />
          {planned}
        </div>
      </div>
    </>
  )
}
