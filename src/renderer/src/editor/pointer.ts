import {
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Transaction
} from '@codemirror/state'
import { ViewPlugin, type ViewUpdate } from '@codemirror/view'

// Whether a mouse button or finger is down in the editor. The live preview
// (preview.ts, math.ts, blocks.ts, links.ts, tasks.ts) shows a bit of markdown's
// marks where the cursor is; if that happened mid-click, the text would shift
// under the pointer and the click would land somewhere else, or turn into a drag.
// So while pressing, they hold still, and catch up once it's let go.

const setPressing = StateEffect.define<boolean>()

const pressingField = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setPressing)) return effect.value
    return value
  }
})

// Whether to hold the preview still: pressing, in an editor that keeps track.
export const pressing = (state: EditorState): boolean => state.field(pressingField, false) ?? false

// Whether a press has just ended, so the preview should catch up.
export const released = (transactions: readonly Transaction[]): boolean =>
  transactions.some((tr) => tr.effects.some((effect) => effect.is(setPressing) && !effect.value))

// For a view plugin: whether anything it shows by the cursor needs redrawing.
export const cursorMoved = (update: ViewUpdate): boolean =>
  (update.selectionSet && !pressing(update.state)) || released(update.transactions)

const tracker = ViewPlugin.define((view) => {
  const up = (): void => {
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
    // After the editor's own handling of the release has set where the cursor is.
    setTimeout(() => {
      if (pressing(view.state)) view.dispatch({ effects: setPressing.of(false) })
    })
  }
  const down = (event: PointerEvent): void => {
    if (event.button !== 0) return
    view.dispatch({ effects: setPressing.of(true) })
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }
  view.contentDOM.addEventListener('pointerdown', down)
  return {
    destroy: () => {
      view.contentDOM.removeEventListener('pointerdown', down)
      up()
    }
  }
})

export const pointer: Extension = [pressingField, tracker]
