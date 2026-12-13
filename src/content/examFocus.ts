import examFocus from './exam-focus.json'

const lessonIds = new Set(examFocus.lessonIds)
const [year, month, day] = examFocus.visibleUntil.split('-').map(Number)
/** Beginn des Ablauftags in lokaler Zeit: Ab dann verschwindet die Markierung. */
const hiddenFrom = new Date(year, month - 1, day)

/** Letzter Tag, an dem die Markierung sichtbar ist, z. B. „15.12.2026“. */
export const examFocusLastDay = new Date(year, month - 1, day - 1).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })

export function isExamFocusActive(now: Date = new Date()): boolean {
  return now < hiddenFrom
}

/** Ob eine Lernseite derzeit als klausurrelevant markiert wird. */
export function isExamFocusLesson(lessonId: string, now: Date = new Date()): boolean {
  return isExamFocusActive(now) && lessonIds.has(lessonId)
}
