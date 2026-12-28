import { useEffect, useRef, useState } from 'react'
import type { GuideCard } from '../guides'

// A few cards, one at a time: the welcome guide on first launch, or what's new
// after an update (guides.ts). Swipe, arrow keys, the dots or Next to go through.

// How far a swipe has to go to turn the card.
const SWIPE = 50

interface GuideProps {
  // What the guide is, for screen readers ("Welcome to Arbutus").
  label: string
  // The small line above each card's title, per card.
  eyebrow: (index: number) => string
  cards: GuideCard[]
  // The last card's button ("Start planting").
  finish: string
  onClose: () => void
}

function Guide({ label, eyebrow, cards, finish, onClose }: GuideProps): React.JSX.Element {
  const [at, setAt] = useState(0)
  const card = cards[at]
  const last = at === cards.length - 1
  const swipeFrom = useRef<number | null>(null)
  const dialog = useRef<HTMLDivElement>(null)

  const go = (to: number): void => setAt(Math.max(0, Math.min(cards.length - 1, to)))

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
      else if (event.key === 'ArrowRight') setAt((now) => Math.min(cards.length - 1, now + 1))
      else if (event.key === 'ArrowLeft') setAt((now) => Math.max(0, now - 1))
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, cards.length])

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
        aria-label={label}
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
        {card.image && (
          <div className={card.tall ? 'guide-picture tall' : 'guide-picture'}>
            <img src={card.image} alt="" draggable={false} />
          </div>
        )}
        <div className="guide-body">
          <p className="guide-eyebrow">{eyebrow(at)}</p>
          <h2 className="guide-title">{card.title}</h2>
          <p className="guide-text" aria-live="polite">
            {card.text}
          </p>
          <div className="guide-footer">
            {/* One card needs no dots (or Back). */}
            <div className="guide-dots" role="tablist" aria-label="Cards">
              {cards.length > 1 &&
                cards.map((each, index) => (
                  <button
                    key={index}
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
                cards.length > 1 && (
                  <button className="focus-control" onClick={onClose}>
                    Skip
                  </button>
                )
              )}
              <button className="focus-start" onClick={() => (last ? onClose() : go(at + 1))}>
                {last ? finish : 'Next'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default Guide
