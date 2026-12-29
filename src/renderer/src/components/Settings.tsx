import { useEffect, useState } from 'react'
import {
  LIMITS,
  setFocusSettings,
  setTag,
  useFocus,
  useFocusSettings,
  type FocusSettings
} from '../focus'
import { addTag, cleanTag, FOCUS_LOG, removeTag, tagStyle, useFocusLog } from '../focusLog'
import { THEMES, themeChime } from '../themes'
import { CHIMES, play } from '../chimes'
import {
  MAX_PEN_SCALE,
  MIN_PEN_SCALE,
  PEN_SIZES,
  setPenScale,
  setToolbarPlace,
  TOOLBAR_PLACES,
  usePenScale,
  useToolbarPlace,
  type ToolbarPlace
} from '../handwriting'
import { RELEASES, VERSION, type Release } from '../guides'
import icon from '../../../../resources/icon.png'

export type SettingsTab = 'themes' | 'focus' | 'handwriting' | 'help' | 'updates' | 'about'

const TAB_NAMES: Record<SettingsTab, string> = {
  themes: 'Themes',
  focus: 'Focus timer',
  handwriting: 'Handwriting',
  help: 'Help',
  updates: 'Updates',
  about: 'About'
}

interface SettingsProps {
  // The tab it opens at.
  tab?: SettingsTab
  theme: string
  onTheme: (id: string) => void
  // Stone paths and gates in the garden view.
  paths: boolean
  onPaths: (on: boolean) => void
  onClose: () => void
  // Closes Settings and opens the welcome guide.
  onShowGuide: () => void
  // Closes Settings and shows what was new in a release.
  onShowRelease: (release: Release) => void
}

// The settings window: themes, the focus timer, handwriting, and help.
function Settings({
  tab: firstTab = 'themes',
  theme,
  onTheme,
  paths,
  onPaths,
  onClose,
  onShowGuide,
  onShowRelease
}: SettingsProps): React.JSX.Element {
  const [tab, setTab] = useState(firstTab)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div
      className="settings-backdrop"
      onPointerDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="settings" role="dialog" aria-modal="true" aria-label="Settings">
        <nav className="settings-tabs">
          <h1 className="settings-title">Settings</h1>
          {(Object.keys(TAB_NAMES) as SettingsTab[]).map((option) => (
            <button
              key={option}
              className={option === tab ? 'settings-tab active' : 'settings-tab'}
              aria-current={option === tab ? 'page' : undefined}
              onClick={() => setTab(option)}
            >
              {TAB_NAMES[option]}
            </button>
          ))}
        </nav>
        <section className="settings-body">
          <button className="settings-close nav-button" onClick={onClose} title="Close (Esc)">
            ×
          </button>
          {tab === 'focus' ? (
            <FocusSettingsTab theme={theme} />
          ) : tab === 'handwriting' ? (
            <HandwritingTab />
          ) : tab === 'help' ? (
            <HelpTab onShowGuide={onShowGuide} />
          ) : tab === 'updates' ? (
            <UpdatesTab onShowRelease={onShowRelease} />
          ) : tab === 'about' ? (
            <AboutTab />
          ) : (
            <ThemesTab theme={theme} onTheme={onTheme} paths={paths} onPaths={onPaths} />
          )}
        </section>
      </div>
    </div>
  )
}

// Keyboard shortcuts, by where they work. (Kept short: the README has them all.)
const SHORTCUTS: { place: string; keys: [string, string][] }[] = [
  {
    place: 'Anywhere',
    keys: [
      ['F1', 'Help'],
      ['Ctrl+,', 'Settings'],
      ['Ctrl+B', 'Show or hide the sidebar'],
      ['Alt+← / Alt+→', 'Back and forward'],
      ['Esc', 'Up a level']
    ]
  },
  {
    place: 'Notes',
    keys: [
      ['/', 'Add anything: headings, lists, to-dos, maths...'],
      ['[[', 'Link to a note or folder'],
      ['Ctrl+click', 'Follow a link'],
      ['Ctrl+B / I / E', 'Bold, italic, code'],
      ['Ctrl+K', 'Make a link'],
      ['Ctrl+F / Ctrl+H', 'Find, and replace']
    ]
  },
  {
    place: 'Boards',
    keys: [
      ['Double-click', 'Add a card'],
      ['Ctrl+D', 'Duplicate'],
      ['Ctrl+A', 'Select everything'],
      ['Alt while dragging', 'Place freely, without snapping']
    ]
  },
  {
    place: 'Handwriting',
    keys: [
      ['Pen side button or Shift', 'A straight line'],
      ['Other end of the pen', 'Erase'],
      ['Right-click', 'Copy, duplicate, paste or delete (with Select)']
    ]
  },
  {
    place: 'Everywhere you edit',
    keys: [
      ['Ctrl+Z / Ctrl+Y', 'Undo and redo'],
      ['Ctrl+C / X / V', 'Copy, cut and paste']
    ]
  }
]

// Where Arbutus's source code is, as the GPL asks it be offered.
const SOURCE = 'https://github.com/alexskv4/Arbutus'

// Who made Arbutus, its licence (GPL 3.0 or later), where its source is, and the
// notices of the open-source software in it.
function AboutTab(): React.JSX.Element {
  const [texts, setTexts] = useState<{ license: string | null; notices: string | null } | null>(
    null
  )
  const [showing, setShowing] = useState<'license' | 'notices' | null>(null)

  useEffect(() => {
    window.api.licenses().then(setTexts, console.error)
  }, [])

  const text = showing && texts?.[showing === 'license' ? 'license' : 'notices']
  const toggle = (which: 'license' | 'notices'): void =>
    setShowing((now) => (now === which ? null : which))

  return (
    <>
      <div className="about-head">
        <img src={icon} alt="" className="about-logo" />
        <div>
          <h2>Arbutus</h2>
          <p className="settings-hint">Version {VERSION}</p>
        </div>
      </div>
      <p className="about-text">
        Notes, handwriting and focus, in plain files. Copyright © 2026 Alex Skvortsov.
      </p>
      <p className="about-text">
        Arbutus is free software: you can share it and change it under the terms of the GNU General
        Public License, version 3 or (at your option) any later version. It comes with no warranty.
        The source code is at{' '}
        <a href={SOURCE} target="_blank" rel="noreferrer">
          {SOURCE.replace('https://', '')}
        </a>
        .
      </p>
      <div className="about-buttons">
        <button
          className={showing === 'license' ? 'focus-control picked' : 'focus-control'}
          onClick={() => toggle('license')}
          aria-expanded={showing === 'license'}
        >
          The licence (GPL 3.0)
        </button>
        <button
          className={showing === 'notices' ? 'focus-control picked' : 'focus-control'}
          onClick={() => toggle('notices')}
          aria-expanded={showing === 'notices'}
        >
          Open-source notices
        </button>
      </div>
      {showing && (
        <pre className="about-licence">
          {text ??
            (texts
              ? 'Not here in development: it comes with the built app (npm run build).'
              : 'Loading…')}
        </pre>
      )}
    </>
  )
}

// Every release's notes, newest first, each able to show its cards again.
function UpdatesTab({
  onShowRelease
}: {
  onShowRelease: (release: Release) => void
}): React.JSX.Element {
  return (
    <>
      <h2>Updates</h2>
      <p className="settings-hint">
        You’re on Arbutus {VERSION}. What came in each version, newest first.
      </p>
      {RELEASES.map((release) => (
        <section key={release.version} className="release">
          <div className="release-head">
            <h3 className="settings-subheading">
              Version {release.version}
              {release.version === VERSION && <span className="release-current">This version</span>}
            </h3>
            {release.date && <span className="release-date">{release.date}</span>}
            <button className="focus-control" onClick={() => onShowRelease(release)}>
              Show
            </button>
          </div>
          <ul className="release-notes">
            {release.cards.map((card) => (
              <li key={card.title}>
                <b>{card.title}.</b> {card.text}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}

function HelpTab({ onShowGuide }: { onShowGuide: () => void }): React.JSX.Element {
  return (
    <>
      <h2>Help</h2>
      <p className="settings-hint">
        A quick tour of what Arbutus does, and the keys worth knowing.
      </p>
      <button className="focus-start help-guide" onClick={onShowGuide}>
        Show the welcome guide
      </button>
      <h3 className="settings-subheading">Keyboard shortcuts</h3>
      {SHORTCUTS.map(({ place, keys }) => (
        <section key={place} className="help-keys">
          <h4>{place}</h4>
          <dl>
            {keys.map(([key, what]) => (
              <div key={key}>
                <dt>
                  <kbd>{key}</kbd>
                </dt>
                <dd>{what}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </>
  )
}

function ThemesTab({
  theme,
  onTheme,
  paths,
  onPaths
}: Pick<SettingsProps, 'theme' | 'onTheme' | 'paths' | 'onPaths'>): React.JSX.Element {
  return (
    <>
      <h2>Themes</h2>
      <p className="settings-hint">How your garden looks. Applies straight away.</p>
      <div className="theme-grid">
        {THEMES.map((option) => (
          <button
            key={option.id}
            className={option.id === theme ? 'theme-card selected' : 'theme-card'}
            aria-pressed={option.id === theme}
            onClick={() => onTheme(option.id)}
          >
            <ThemePreview id={option.id} />
            <span className="theme-name">{option.name}</span>
            <span className="theme-description">{option.description}</span>
          </button>
        ))}
      </div>

      <label className="settings-switch-row">
        <span>
          <span className="settings-switch-name">Stone paths and gates</span>
          <span className="settings-switch-description">
            Stepping-stone paths between plots, and a gate on each, in themes that draw them
            (Arborist).
          </span>
        </span>
        <button
          className="settings-switch"
          role="switch"
          aria-checked={paths}
          onClick={() => onPaths(!paths)}
        />
      </label>
    </>
  )
}

// Handwritten notes: how wide the pen's three widths are.
function HandwritingTab(): React.JSX.Element {
  const scale = usePenScale()
  return (
    <>
      <h2>Handwriting</h2>
      <p className="settings-hint">For handwritten notes.</p>
      <h3 className="settings-subheading">Pen widths</h3>
      <p className="settings-hint">
        Makes all three of the pen&apos;s widths bigger or smaller together. What you&apos;ve
        already written stays as it is.
      </p>
      {/* Along a log scale, so 100% is in the middle and each half is the same
          four times bigger (or smaller). */}
      <div className="pen-scale">
        <input
          type="range"
          aria-label="Pen widths"
          min={Math.log2(MIN_PEN_SCALE)}
          max={Math.log2(MAX_PEN_SCALE)}
          // Fine enough to land on any whole percent.
          step={0.001}
          value={Math.log2(scale)}
          onChange={(event) => setPenScale(2 ** Number(event.target.value))}
        />
        <span className="pen-scale-value">{Math.round(scale * 100)}%</span>
        <button
          className="focus-control"
          onClick={() => setPenScale(1)}
          disabled={scale === 1}
          title="Back to the widths as they come"
        >
          Reset
        </button>
      </div>
      <PenPreview scale={scale} />
      <ToolbarPlaceSetting />
    </>
  )
}

const PLACE_NAMES: Record<ToolbarPlace, string> = {
  top: 'Top',
  bottom: 'Bottom',
  left: 'Left',
  right: 'Right'
}

// Where the toolbar sits in a handwritten note: each choice with a little picture
// of a page and the bar along that edge.
function ToolbarPlaceSetting(): React.JSX.Element {
  const place = useToolbarPlace()
  const bar: Record<ToolbarPlace, { x: number; y: number; width: number; height: number }> = {
    top: { x: 6, y: 3, width: 12, height: 2.5 },
    bottom: { x: 6, y: 12.5, width: 12, height: 2.5 },
    left: { x: 3, y: 4, width: 2.5, height: 10 },
    right: { x: 18.5, y: 4, width: 2.5, height: 10 }
  }
  return (
    <>
      <h3 className="settings-subheading">Toolbar</h3>
      <p className="settings-hint">
        Where the pen&apos;s toolbar sits. Down a side, it stands upright, out of the way of a hand
        resting along the bottom.
      </p>
      <div className="plant-kinds settings-choices" role="radiogroup" aria-label="Toolbar">
        {TOOLBAR_PLACES.map((option) => (
          <button
            key={option}
            role="radio"
            aria-checked={place === option}
            className={place === option ? 'plant-kind selected' : 'plant-kind'}
            onClick={() => setToolbarPlace(option)}
          >
            <svg className="toolbar-place-icon" viewBox="0 0 24 18" aria-hidden="true">
              <rect className="frame" x="1" y="1" width="22" height="16" rx="2" />
              <rect className="bar" rx="1" {...bar[option]} />
            </svg>
            {PLACE_NAMES[option]}
          </button>
        ))}
      </div>
    </>
  )
}

// The three widths as they'll write, on a bit of paper: a wavy line each, as far
// apart as they need to be not to touch.
function PenPreview({ scale }: { scale: number }): React.JSX.Element {
  const rows: { size: number; y: number }[] = []
  let y = 0
  for (const size of PEN_SIZES) {
    const width = size * scale
    y += Math.max(22, width + 12)
    rows.push({ size, y })
  }
  const height = y + Math.max(22, PEN_SIZES[PEN_SIZES.length - 1] * scale + 12)
  return (
    <svg className="pen-preview" viewBox={`0 0 300 ${height}`} aria-hidden="true">
      <rect className="pen-preview-paper" width="300" height={height} rx="6" />
      {rows.map(({ size, y: row }) => (
        <path
          key={size}
          d={`M30 ${row}c40 -12 80 12 120 0s80 -12 120 0`}
          strokeWidth={size * scale}
        />
      ))}
    </svg>
  )
}

const MINUTES: { key: 'focus' | 'short' | 'long' | 'rounds'; name: string; unit: string }[] = [
  { key: 'focus', name: 'Focus', unit: 'minutes' },
  { key: 'short', name: 'Short break', unit: 'minutes' },
  { key: 'long', name: 'Long break', unit: 'minutes' },
  { key: 'rounds', name: 'Long break after', unit: 'focus sessions' }
]

// The focus timer's lengths, and how it behaves.
function FocusSettingsTab({ theme }: { theme: string }): React.JSX.Element {
  const settings = useFocusSettings()
  const change = (next: Partial<FocusSettings>): void => setFocusSettings({ ...settings, ...next })

  return (
    <>
      <h2>Focus timer</h2>
      <p className="settings-hint">
        The tomato in the top bar: focus for a while, then a break. Each focus session you finish
        ripens a tomato.
      </p>
      <div className="settings-numbers">
        {MINUTES.map(({ key, name, unit }) => (
          <NumberSetting
            key={key}
            name={name}
            unit={unit}
            value={settings[key]}
            limits={LIMITS[key]}
            onChange={(value) => change({ [key]: value })}
          />
        ))}
      </div>
      <label className="settings-switch-row">
        <span>
          <span className="settings-switch-name">Start the next one by itself</span>
          <span className="settings-switch-description">
            When a session ends, the next starts straight away: a break after focus, focus after a
            break.
          </span>
        </span>
        <button
          className="settings-switch"
          role="switch"
          aria-checked={settings.autoStart}
          onClick={() => change({ autoStart: !settings.autoStart })}
        />
      </label>
      <label className="settings-switch-row">
        <span>
          <span className="settings-switch-name">Chime</span>
          <span className="settings-switch-description">
            A sound when a session ends: the theme&apos;s own, or one you pick. Windows tells you
            too, if you&apos;re in another window.
          </span>
        </span>
        <button
          className="settings-switch"
          role="switch"
          aria-checked={settings.sound}
          onClick={() => change({ sound: !settings.sound })}
        />
      </label>
      {/* Which chime: a list, so it stays one control however many there are. Picking
          one plays it, and Play plays it again. */}
      <div className={settings.sound ? 'settings-chimes' : 'settings-chimes disabled'}>
        <select
          className="settings-select"
          aria-label="Which chime"
          value={settings.chime}
          disabled={!settings.sound}
          onChange={(event) => {
            const id = event.currentTarget.value as typeof settings.chime
            change({ chime: id })
            play(id === 'theme' ? themeChime(theme) : id, 'down')
          }}
        >
          <option value="theme">
            Theme’s own ({CHIMES.find((chime) => chime.id === themeChime(theme))?.name})
          </option>
          {CHIMES.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <button
          className="settings-chime-play"
          disabled={!settings.sound}
          onClick={() =>
            play(settings.chime === 'theme' ? themeChime(theme) : settings.chime, 'down')
          }
        >
          Play
        </button>
      </div>
      <label className={settings.sound ? 'settings-switch-row' : 'settings-switch-row disabled'}>
        <span>
          <span className="settings-switch-name">Keep chiming</span>
          <span className="settings-switch-description">
            The chime again every few seconds until you dismiss it or start the next session.
          </span>
        </span>
        <button
          className="settings-switch"
          role="switch"
          aria-checked={settings.sound && settings.repeat}
          disabled={!settings.sound}
          onClick={() => change({ repeat: !settings.repeat })}
        />
      </label>
      <FocusTags />
    </>
  )
}

// The tags focus can be spent on (a class, a project), kept in the garden's focus
// log. Taking one off the list leaves the time logged on it.
function FocusTags(): React.JSX.Element {
  const log = useFocusLog()
  const focus = useFocus()
  const [name, setName] = useState('')
  const add = (): void => {
    if (!cleanTag(name)) return
    addTag(name).catch(console.error)
    setName('')
  }

  return (
    <>
      <h3 className="settings-subheading">Tags</h3>
      <p className="settings-hint">
        What you spend focus on, like each of your classes: pick one in the timer, and the time
        studied is added up by tag. They&apos;re kept in &ldquo;{FOCUS_LOG.replace(/\.md$/, '')}
        &rdquo; in your garden, with every session. Removing a tag keeps the time logged on it.
      </p>
      {!log ? (
        <p className="settings-hint">Open a garden to add tags.</p>
      ) : (
        <>
          <ul className="settings-tags">
            {log.tags.map((tag) => (
              <li key={tag} className="focus-tag" style={tagStyle(tag)}>
                {tag}
                <button
                  className="settings-tag-remove"
                  aria-label={`Remove ${tag}`}
                  title="Remove (the time logged on it stays)"
                  onClick={() => {
                    if (focus.tag === tag) setTag(null)
                    removeTag(tag).catch(console.error)
                  }}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
          <form
            className="settings-tag-add"
            onSubmit={(event) => {
              event.preventDefault()
              add()
            }}
          >
            <input
              value={name}
              maxLength={40}
              placeholder="A new tag, like a class"
              onChange={(event) => setName(event.target.value)}
            />
            <button type="submit" className="focus-control" disabled={!cleanTag(name)}>
              Add
            </button>
          </form>
        </>
      )}
    </>
  )
}

interface NumberSettingProps {
  name: string
  unit: string
  value: number
  limits: [number, number]
  onChange: (value: number) => void
}

// A number to type, or to step with − and + (big enough for a finger). Typing
// only takes effect once it's a number in range; leaving the box puts back the
// last good one.
function NumberSetting({
  name,
  unit,
  value,
  limits,
  onChange
}: NumberSettingProps): React.JSX.Element {
  const [text, setText] = useState(String(value))
  const [shown, setShown] = useState(value)
  // Changed from outside (the steppers): show the new value.
  if (shown !== value) {
    setShown(value)
    setText(String(value))
  }
  const [low, high] = limits
  const step = (by: number): void => onChange(Math.min(high, Math.max(low, value + by)))
  return (
    <div className="settings-number">
      <span className="settings-switch-name">{name}</span>
      <span className="settings-number-input">
        <button onClick={() => step(-1)} disabled={value <= low} aria-label={`Less ${name}`}>
          −
        </button>
        <input
          inputMode="numeric"
          value={text}
          aria-label={`${name}, ${unit}`}
          onChange={(event) => {
            setText(event.target.value)
            const number = Number(event.target.value)
            if (
              event.target.value.trim() &&
              Number.isInteger(number) &&
              number >= low &&
              number <= high
            ) {
              onChange(number)
            }
          }}
          onBlur={() => setText(String(value))}
        />
        <button onClick={() => step(1)} disabled={value >= high} aria-label={`More ${name}`}>
          +
        </button>
      </span>
      <span className="settings-switch-description">{unit}</span>
    </div>
  )
}

// A tiny garden drawn with the theme's own styles: data-theme scopes its variables.
function ThemePreview({ id }: { id: string }): React.JSX.Element {
  return (
    <span className="theme-preview" data-theme={id} aria-hidden="true">
      <span className="plot">
        <span className="plot-name">woodworking</span>
        <span className="seeds" style={{ '--seed-columns': 3 } as React.CSSProperties}>
          {[0, 1, 2, 3, 1].map((variant, index) => (
            <span
              key={index}
              className="seed"
              data-variant={variant}
              data-growth={[3, 1, 2, 0, 2][index]}
            />
          ))}
          <span className="seed board-seed" data-growth={2} />
        </span>
      </span>
      <span className="plot">
        <span className="plot-name">synths</span>
        <span className="seeds" style={{ '--seed-columns': 2 } as React.CSSProperties}>
          {[2, 3, 0].map((variant, index) => (
            <span
              key={index}
              className="seed"
              data-variant={variant}
              data-growth={[1, 3, 2][index]}
            />
          ))}
          <span className="seed ink-seed" data-variant={0} data-growth={3} />
        </span>
      </span>
    </span>
  )
}

export default Settings
