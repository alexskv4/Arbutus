import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  choose,
  dismiss,
  dueMessage,
  finishIfDue,
  lengthOf,
  pause,
  PHASE_NAMES,
  reset,
  setTag,
  skip,
  start,
  tomatoesToday,
  useFocus,
  useFocusSettings,
  type Phase
} from '../focus'
import {
  addTag,
  breakdown,
  cleanTag,
  FOCUS_LOG,
  hours,
  readLog,
  tagStyle,
  useFocusLog
} from '../focusLog'
import { today, weekStart } from '../greenhouse/dates'
import NavIcon from './NavIcon'

// How many of today's tomatoes are drawn; more are counted ("+3").
const TOMATOES_SHOWN = 12

// 1499999 ms → "25:00": rounded up, so it reads 25:00 the moment it starts and
// reaches 0:00 only as it ends.
function clock(ms: number): string {
  const seconds = Math.ceil(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

// A tomato: its fruit (class "fruit") and leafy top. `ripe` from 0 (green) to 1
// (red), mixed between the theme's colours (.tomato in main.css).
export function Tomato({
  ripe = 1,
  className = ''
}: {
  ripe?: number
  className?: string
}): React.JSX.Element {
  return (
    <svg
      className={`tomato ${className}`}
      viewBox="0 0 24 24"
      aria-hidden="true"
      style={{ '--ripe': ripe } as React.CSSProperties}
    >
      <ellipse className="fruit" cx="12" cy="14.2" rx="9" ry="7.6" />
      <path
        className="calyx"
        d="M12 8.4L9.2 6.2L10.2 8.6L6.6 8.8L10 10L12 9.2L14 10L17.4 8.8L13.8 8.6L14.8 6.2Z M11.4 8.6V4.6Q11.4 3.8 12.6 3.4"
      />
    </svg>
  )
}

interface FocusTimerProps {
  // Opens Settings at the timer's lengths and tags.
  onSettings: () => void
  // Opens the focus log note.
  onOpenLog: (path: string) => void
}

// The focus timer's button in the nav bar, and the panel it opens. While a session
// runs the button shows the time left, ringed by how far through it is.
function FocusTimer({ onSettings, onOpenLog }: FocusTimerProps): React.JSX.Element {
  const focus = useFocus()
  const settings = useFocusSettings()
  const [open, setOpen] = useState(false)
  // The panel shows the timer, or the time studied, by tag.
  const [view, setView] = useState<'timer' | 'studied'>('timer')
  const root = useRef<HTMLDivElement>(null)

  // Each time it opens, with the log read afresh (it may have been edited).
  useEffect(() => {
    if (open) readLog().catch(console.error)
  }, [open])

  // The time now, kept up to date while a session runs (only this redraws).
  const running = focus.endsAt !== null
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!running) return
    const tick = (): void => {
      setNow(Date.now())
      finishIfDue()
    }
    tick()
    const timer = setInterval(tick, 250)
    return () => clearInterval(timer)
  }, [running])

  // Closes on a press anywhere else, or Escape.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent): void => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  // As long as it was when it started, or as Settings says now if it hasn't.
  const total = focus.length ?? settings[focus.phase] * 60_000
  const left = Math.min(
    total,
    focus.endsAt !== null ? Math.max(0, focus.endsAt - now) : (focus.left ?? lengthOf(focus.phase))
  )
  const through = total ? 1 - left / total : 0
  const started = running || focus.left !== null
  const tomatoes = tomatoesToday(focus)
  const onBreak = focus.phase !== 'focus'
  // A session that ended, ringing until it's seen to: in the colour of the one
  // that ended.
  const due = focus.due
  const dueClass = due === 'focus' ? 'due' : 'due break-due'

  return (
    <div className="focus" ref={root}>
      <button
        className={[
          'nav-button',
          'focus-button',
          started && 'started',
          running && 'running',
          onBreak && 'break',
          due && dueClass,
          open && 'active'
        ]
          .filter(Boolean)
          .join(' ')}
        onClick={() => {
          // Opening the panel counts as seeing it. It opens at the timer.
          if (!open) {
            dismiss()
            setView('timer')
          }
          setOpen(!open)
        }}
        aria-expanded={open}
        title={
          started
            ? `${PHASE_NAMES[focus.phase]}: ${clock(left)} left${running ? '' : ' (paused)'}`
            : 'Focus timer'
        }
      >
        <span className="focus-icon">
          <NavIcon name="tomato" />
          {started && <Ring through={through} />}
        </span>
        {started && <span className="focus-button-time">{clock(left)}</span>}
      </button>
      {due && !open && <DueCard running={running} />}
      {due &&
        createPortal(
          <div className={`focus-glow ${dueClass}`} aria-hidden="true" />,
          document.body
        )}
      {open && view === 'studied' && (
        <div className="focus-panel" role="dialog" aria-label="Time studied">
          <Studied
            onBack={() => setView('timer')}
            onOpenLog={() => {
              setOpen(false)
              onOpenLog(FOCUS_LOG)
            }}
          />
        </div>
      )}
      {open && view === 'timer' && (
        <div className="focus-panel" role="dialog" aria-label="Focus timer">
          <div className="plant-kinds" role="radiogroup" aria-label="Session">
            {(['focus', 'short', 'long'] as Phase[]).map((phase) => (
              <button
                key={phase}
                role="radio"
                aria-checked={focus.phase === phase}
                className={focus.phase === phase ? 'plant-kind selected' : 'plant-kind'}
                onClick={() => focus.phase !== phase && choose(phase)}
              >
                {PHASE_NAMES[phase]}
              </button>
            ))}
          </div>
          <TagPicker />
          <div className={onBreak ? 'focus-dial break' : 'focus-dial'}>
            <Ring through={through} />
            <div className="focus-dial-face">
              <Tomato ripe={onBreak ? 1 : through} className="focus-dial-tomato" />
              <span className="focus-time">{clock(left)}</span>
              <span className="focus-phase">
                {running ? PHASE_NAMES[focus.phase] : started ? 'Paused' : 'Ready'}
              </span>
            </div>
          </div>
          <div
            className="focus-rounds"
            aria-label={`Round ${focus.round + 1} of ${settings.rounds}`}
          >
            {Array.from({ length: settings.rounds }, (_, index) => (
              <Tomato
                key={index}
                className={index < focus.round ? 'focus-round done' : 'focus-round'}
              />
            ))}
          </div>
          <div className="focus-controls">
            <button className="focus-start" onClick={running ? pause : start}>
              {running ? 'Pause' : started ? 'Resume' : 'Start'}
            </button>
            <button
              className="focus-control"
              onClick={reset}
              disabled={!started}
              title="Back to the start of this session"
            >
              Reset
            </button>
            <button className="focus-control" onClick={skip} title="On to the next session">
              Skip
            </button>
          </div>
          <div className="focus-footer">
            <span className="focus-today" title="Focus sessions finished today">
              {tomatoes === 0
                ? 'No tomatoes yet today'
                : Array.from({ length: Math.min(tomatoes, TOMATOES_SHOWN) }, (_, index) => (
                    <Tomato key={index} className="focus-today-tomato" />
                  ))}
              {tomatoes > TOMATOES_SHOWN && <span>+{tomatoes - TOMATOES_SHOWN}</span>}
            </span>
            <span className="focus-footer-buttons">
              <button className="focus-settings" onClick={() => setView('studied')}>
                Studied
              </button>
              <button
                className="focus-settings"
                onClick={() => {
                  setOpen(false)
                  onSettings()
                }}
              >
                Settings
              </button>
            </span>
          </div>
        </div>
      )}
    </div>
  )
}

// What focus is being spent on: one of the log's tags, or none. Pressing the one
// picked unpicks it; + adds a tag.
function TagPicker(): React.JSX.Element | null {
  const focus = useFocus()
  const log = useFocusLog()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  if (!log) return null

  const add = (): void => {
    const tag = cleanTag(name)
    setAdding(false)
    setName('')
    if (!tag) return
    // As written in the list, if it's already there in another case.
    const existing = log.tags.find((other) => other.toLowerCase() === tag.toLowerCase())
    setTag(existing ?? tag)
    if (!existing) addTag(tag).catch(console.error)
  }

  return (
    <div className="focus-tags" role="group" aria-label="Spent on">
      {log.tags.map((tag) => (
        <button
          key={tag}
          className={focus.tag === tag ? 'focus-tag picked' : 'focus-tag'}
          style={tagStyle(tag)}
          aria-pressed={focus.tag === tag}
          onClick={() => setTag(focus.tag === tag ? null : tag)}
        >
          {tag}
        </button>
      ))}
      {adding ? (
        <input
          className="focus-tag-input"
          autoFocus
          value={name}
          placeholder="Tag, like a class"
          maxLength={40}
          onChange={(event) => setName(event.target.value)}
          onBlur={add}
          onKeyDown={(event) => {
            if (event.key === 'Enter') add()
            if (event.key === 'Escape') {
              // Just this, not the panel too.
              event.stopPropagation()
              setName('')
              setAdding(false)
            }
          }}
        />
      ) : (
        <button
          className="focus-tag add"
          onClick={() => setAdding(true)}
          title="A new tag, for what you focus on"
        >
          {log.tags.length ? '+' : '+ Tag what you focus on'}
        </button>
      )}
    </div>
  )
}

type Period = 'week' | 'month' | 'all'
const PERIOD_NAMES: Record<Period, string> = {
  week: 'This week',
  month: 'This month',
  all: 'All time'
}

// Time studied in a week, month or ever, by tag.
function Studied({
  onBack,
  onOpenLog
}: {
  onBack: () => void
  onOpenLog: () => void
}): React.JSX.Element {
  const log = useFocusLog()
  const [period, setPeriod] = useState<Period>('week')
  const day = today()
  const since =
    period === 'week' ? weekStart(day) : period === 'month' ? day.slice(0, 8) + '01' : null
  const rows = breakdown(log?.sessions ?? [], since)
  const total = rows.reduce((sum, [, minutes]) => sum + minutes, 0)
  const most = rows[0]?.[1] ?? 0

  return (
    <>
      <div className="focus-studied-head">
        <button className="focus-settings" onClick={onBack}>
          ‹ Timer
        </button>
        <span className="focus-studied-total">{hours(total)} focused</span>
      </div>
      <div className="plant-kinds" role="radiogroup" aria-label="Over">
        {(Object.keys(PERIOD_NAMES) as Period[]).map((each) => (
          <button
            key={each}
            role="radio"
            aria-checked={period === each}
            className={period === each ? 'plant-kind selected' : 'plant-kind'}
            onClick={() => setPeriod(each)}
          >
            {PERIOD_NAMES[each]}
          </button>
        ))}
      </div>
      {!log ? (
        <p className="focus-studied-empty">Open a garden to keep a focus log.</p>
      ) : rows.length === 0 ? (
        <p className="focus-studied-empty">Nothing yet. Finished focus sessions show up here.</p>
      ) : (
        <ul className="focus-studied">
          {rows.map(([tag, minutes]) => (
            <li
              key={tag}
              className={tag ? 'focus-studied-row' : 'focus-studied-row untagged'}
              style={tag ? tagStyle(tag) : undefined}
            >
              <span className="focus-studied-name">{tag || 'No tag'}</span>
              <span className="focus-studied-time">{hours(minutes)}</span>
              <span className="focus-studied-bar">
                <span style={{ width: `${(minutes / most) * 100}%` }} />
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="focus-footer">
        <span />
        <button className="focus-settings" onClick={onOpenLog} disabled={!log}>
          Open the log
        </button>
      </div>
    </>
  )
}

// Under the button when a session ends, until it's dismissed: what's next, and a
// button to start it (or, if it started by itself, to say you've seen it).
function DueCard({ running }: { running: boolean }): React.JSX.Element {
  const focus = useFocus()
  const { title, body } = dueMessage(focus)
  return (
    <div
      className={focus.due === 'focus' ? 'focus-due' : 'focus-due break-due'}
      role="alertdialog"
      aria-label={title}
    >
      <Tomato className="focus-due-tomato" ripe={focus.due === 'focus' ? 1 : 0.15} />
      <div className="focus-due-text">
        <strong>{title}</strong>
        <span>{body}</span>
      </div>
      <div className="focus-due-actions">
        {running ? (
          <button className="focus-start" onClick={dismiss}>
            OK
          </button>
        ) : (
          <>
            <button className="focus-start" onClick={start}>
              {focus.phase === 'focus' ? 'Start focus' : 'Start break'}
            </button>
            <button className="focus-control" onClick={dismiss}>
              Dismiss
            </button>
          </>
        )}
      </div>
    </div>
  )
}

// How far through the session is, as a ring that fills clockwise from the top.
function Ring({ through }: { through: number }): React.JSX.Element {
  return (
    <svg className="focus-ring" viewBox="0 0 36 36" aria-hidden="true">
      <circle className="focus-ring-track" cx="18" cy="18" r="16" pathLength={100} />
      {/* Not at the very start, when its round end would show as a dot. */}
      {through > 0.002 && (
        <circle
          className="focus-ring-fill"
          cx="18"
          cy="18"
          r="16"
          pathLength={100}
          strokeDasharray={`${Math.max(0, Math.min(1, through)) * 100} 100`}
        />
      )}
    </svg>
  )
}

export default FocusTimer
