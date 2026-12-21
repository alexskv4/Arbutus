import { useEffect, useRef, useState } from 'react'
import garden from '../assets/welcome/garden.jpg'
import notes from '../assets/welcome/notes.jpg'
import boards from '../assets/welcome/boards.jpg'
import handwriting from '../assets/welcome/handwriting.jpg'
import greenhouse from '../assets/welcome/greenhouse.jpg'
import focus from '../assets/welcome/focus.jpg'

// A few cards on what Arbutus does, for someone new: shown on first launch.
// (The pictures are crops of the README's screenshots, docs/screenshots.)

interface Card {
  title: string
  text: string
  image: string
  // Tall pictures sit whole in the frame; wide ones fill it.
  tall?: boolean
}

const CARDS: Card[] = [
  {
    title: 'Your garden',
    text: 'Choose any folder as your garden. Folders are drawn as fenced beds, and notes are plants that grow as you write. Zoom in to step inside a folder, zoom out to climb back up, and use + to add something new.',
    image: garden
  },
  {
    title: 'Notes',
    text: 'Type / for headings, lists, to-dos, tables, maths and more. Type [[ to link to another note, and paste images straight in. It’s all plain Markdown.',
    image: notes
  },
  {
    title: 'Boards',
    text: 'Lay out cards and images anywhere on an open canvas. Double-click to add a card, and select a few to group them or tidy them into a grid.',
    image: boards
  },
  {
    title: 'Handwriting',
    text: 'Write with a pen or your finger. Hold the pen’s side button for straight lines, flip it over to erase, and use Select to lasso strokes and move them.',
    image: handwriting
  },
  {
    title: 'The Greenhouse',
    text: 'Habits grow into plants as you keep them, trackers climb a trellis, and every to-do with a date, from every note, is gathered in one place.',
    image: greenhouse
  },
  {
    title: 'Focus timer',
    text: 'The tomato in the top bar is a focus timer. Tag each session with what you’re working on, and see where your time went.',
    image: focus,
    tall: true
  }
]

// How far a swipe has to go to turn the card.
const SWIPE = 50

interface WelcomeGuideProps {
  onClose: () => void
}

function WelcomeGuide({ onClose }: WelcomeGuideProps): React.JSX.Element {
  const [at, setAt] = useState(0)
  const card = CARDS[at]
  const last = at === CARDS.length - 1
  const swipeFrom = useRef<number | null>(null)
  const dialog = useRef<HTMLDivElement>(null)

  const go = (to: number): void => setAt(Math.max(0, Math.min(CARDS.length - 1, to)))

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
      else if (event.key === 'ArrowRight') setAt((now) => Math.min(CARDS.length - 1, now + 1))
      else if (event.key === 'ArrowLeft') setAt((now) => Math.max(0, now - 1))
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  // Keyboard focus starts in the guide (not on a button, so no ring shows), and
  // Tab goes on from there.
  useEffect(() => dialog.current?.focus(), [])

  return (
    <div className="guide-backdrop">
      <div
        ref={dialog}
        tabIndex={-1}
        className="guide"
        role="dialog"
        aria-modal="true"
        aria-label="Welcome to Arbutus"
        onPointerDown={(event) => {
          if (event.pointerType !== 'mouse') swipeFrom.current = event.clientX
        }}
        onPointerUp={(event) => {
          if (swipeFrom.current === null) return
          const moved = event.clientX - swipeFrom.current
          swipeFrom.current = null
          if (Math.abs(moved) >= SWIPE) go(at + (moved < 0 ? 1 : -1))
        }}
        onPointerCancel={() => (swipeFrom.current = null)}
        // Enter on the guide itself is Next (a focused button does its own thing).
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.target !== event.currentTarget) return
          event.preventDefault()
          if (last) onClose()
          else go(at + 1)
        }}
      >
        <div className={card.tall ? 'guide-picture tall' : 'guide-picture'}>
          <img src={card.image} alt="" draggable={false} />
        </div>
        <div className="guide-body">
          <p className="guide-eyebrow">Welcome to Arbutus</p>
          <h2 className="guide-title">{card.title}</h2>
          <p className="guide-text" aria-live="polite">
            {card.text}
          </p>
          <div className="guide-footer">
            <div className="guide-dots" role="tablist" aria-label="Cards">
              {CARDS.map((each, index) => (
                <button
                  key={each.title}
                  role="tab"
                  aria-selected={index === at}
                  aria-label={each.title}
                  className={index === at ? 'guide-dot current' : 'guide-dot'}
                  onClick={() => go(index)}
                />
              ))}
            </div>
            <div className="guide-buttons">
              {at > 0 ? (
                <button className="focus-control" onClick={() => go(at - 1)}>
                  Back
                </button>
              ) : (
                <button className="focus-control" onClick={onClose}>
                  Skip
                </button>
              )}
              <button className="focus-start" onClick={() => (last ? onClose() : go(at + 1))}>
                {last ? 'Start planting' : 'Next'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default WelcomeGuide
