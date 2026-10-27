import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import CodeMirror from '@uiw/react-codemirror'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorView, keymap, tooltips } from '@codemirror/view'
import Markdown, { type Components } from 'react-markdown'
import rehypeKatex from 'rehype-katex'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import { blockKeys } from '../editor/blockKeys'
import { blocks } from '../editor/blocks'
import { calloutHelp } from '../editor/calloutHelp'
import { remarkBlocks } from '../editor/cardBlocks'
import { formatting } from '../editor/formatting'
import { imageUrl, images } from '../editor/images'
import { followLink, gardenFacet, linkTarget, links, type GardenAccess } from '../editor/links'
import { latexHelp } from '../editor/latexHelp'
import { math } from '../editor/math'
import { markMath } from '../editor/mathSyntax'
import { pointer } from '../editor/pointer'
import { preview } from '../editor/preview'

// Maths in cards is typeset as in notes (editor/math.ts): mistakes in the
// theme's error colour, not thrown.
const KATEX_OPTIONS = { throwOnError: false, errorColor: 'var(--error-text)' }
import { slashCommands } from '../editor/slash'
import { tasks } from '../editor/tasks'
import { editorTheme } from '../editor/theme'

// A board's text card is markdown, like a note: links, images, task lists and all.
// `boardPath` is the board's own file; links and images in its cards are relative
// to it, just as a note's are to the note.

interface CardMarkdownProps {
  boardPath: string
  text: string
  garden: GardenAccess
  // Tick or untick the task whose list item starts at `offset` in the text.
  onToggleTask: (offset: number) => void
}

// The card as you see it on the board.
export function CardMarkdown({
  boardPath,
  text,
  garden,
  onToggleTask
}: CardMarkdownProps): React.JSX.Element {
  // The board redraws every card on each step of a pan or zoom. Parsing markdown
  // is the slow part, so it's done again only when the text (or what links point
  // at) changes. The latest toggle is read through a ref so it doesn't count.
  const toggle = useRef(onToggleTask)
  useLayoutEffect(() => {
    toggle.current = onToggleTask
  })
  const components = useMemo<Components>(
    () => ({
      // A span, not <a>: a plain click selects or drags the card, Ctrl+click follows.
      a: ({ href, children }) => {
        const target = linkTarget(boardPath, href ?? '', garden)
        return (
          <span
            className={target.className}
            title={target.title}
            role="link"
            onPointerDown={(event) => {
              // Ctrl on a card would add it to the selection; on a link it follows.
              if (event.ctrlKey || event.metaKey) event.stopPropagation()
            }}
            onClick={(event) => {
              if (!(event.ctrlKey || event.metaKey)) return
              event.stopPropagation()
              followLink(target, garden)
            }}
          >
            {children}
          </span>
        )
      },
      img: ({ src, alt }) => {
        const url = typeof src === 'string' ? imageUrl(boardPath, src) : null
        return url ? <img src={url} alt={alt ?? ''} draggable={false} /> : null
      },
      // GFM's own checkboxes are disabled inputs; task items draw a working one instead.
      input: () => null,
      li: ({ node, className, children }) => {
        const offset = node?.position?.start.offset
        if (!className?.includes('task-list-item') || offset === undefined) {
          return <li className={className}>{children}</li>
        }
        const box = node?.children.find(
          (child) => child.type === 'element' && child.tagName === 'input'
        )
        const checked = box?.type === 'element' && Boolean(box.properties.checked)
        return (
          <li className={className}>
            <span
              className="cm-task-box"
              role="checkbox"
              aria-checked={checked}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => toggle.current(offset)}
            />
            {children}
          </li>
        )
      }
    }),
    [boardPath, garden]
  )

  // The same element each time lets React skip the whole card.
  return useMemo(
    () => (
      <div className="card-markdown">
        <Markdown
          remarkPlugins={[remarkGfm, remarkMath, remarkBlocks]}
          rehypePlugins={[[rehypeKatex, KATEX_OPTIONS]]}
          components={components}
        >
          {markMath(text)}
        </Markdown>
      </div>
    ),
    [text, components]
  )
}

interface CardTextEditorProps {
  boardPath: string
  text: string
  garden: GardenAccess
  // Every change, as it's typed: the card always holds what's on screen.
  onChange: (text: string) => void
  // Escape, or focus leaving the editor. (Clicking elsewhere on the board ends
  // editing from the board's side.)
  onDone: () => void
}

// Editing a card: the same editor as a note, slash menu and "[[" links included.
export function CardTextEditor({
  boardPath,
  text,
  garden,
  onChange,
  onDone
}: CardTextEditorProps): React.JSX.Element {
  const wrapper = useRef<HTMLDivElement>(null)
  // Starts from the card's text once; after that the editor is the source.
  const [initialText] = useState(text)
  const [initialGarden] = useState(garden)
  const extensions = useMemo(
    () => [
      markdown({ base: markdownLanguage }),
      EditorView.lineWrapping,
      editorTheme,
      formatting,
      pointer,
      preview,
      blocks,
      blockKeys,
      calloutHelp,
      math,
      latexHelp,
      tasks,
      gardenFacet.of(initialGarden),
      links(boardPath),
      images(boardPath),
      slashCommands(boardPath),
      // Menus go on the page itself: inside the zoomed board they'd be scaled and misplaced.
      tooltips({ parent: document.body }),
      keymap.of([
        {
          key: 'Escape',
          run: () => {
            onDone()
            return true
          }
        }
      ])
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [boardPath, initialGarden]
  )

  return (
    <div
      ref={wrapper}
      className="card-editor-wrap"
      // Typing shouldn't drag the card, and keys like Delete or Ctrl+Z act on the
      // text, not the board.
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
      onBlur={(event) => {
        // Not when the window itself lost focus (switching apps, or the image file
        // picker), or focus only moved within the editor.
        if (!document.hasFocus() || wrapper.current?.contains(event.relatedTarget as Node)) return
        onDone()
      }}
    >
      <CodeMirror
        value={initialText}
        onChange={onChange}
        extensions={extensions}
        theme="none"
        basicSetup={{ lineNumbers: false, foldGutter: false, highlightActiveLine: false }}
        autoFocus
      />
    </div>
  )
}
