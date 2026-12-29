import { useEffect, useRef, useState } from 'react'
import type { TreeNode } from '../../shared/types'
import BoardEditor from './components/BoardEditor'
import FileTree from './components/FileTree'
import NavIcon from './components/NavIcon'
import GardenView from './components/GardenView'
import GreenhouseView from './components/GreenhouseView'
import CalendarView from './components/CalendarView'
import { CALENDAR } from './calendar/events'
import { GREENHOUSE } from './greenhouse/habits'
import NavBar from './components/NavBar'
import NoteEditor from './components/NoteEditor'
import InkEditor from './components/InkEditor'
import Settings, { type SettingsTab } from './components/Settings'
import Guide from './components/Guide'
import icon from '../../../resources/icon.png'
import { releasesSince, VERSION, WELCOME, type Release } from './guides'
import { growth, isBoard, isInk } from './files'
import { saved } from './useAutosave'
import { applyPaths, applyTheme, savedPaths, savedTheme } from './themes'
import { retile } from './retile'
import { slideSidebar } from './sidebar'
import { gardenOpened, whenLogCreated } from './focusLog'
import { crossfade, still, zoomBetween, zoomSeed } from './zoom'

// A place you can be: a plot shown in the garden view, or a seed (tree or board) open.
interface Place {
  kind: 'plot' | 'seed'
  path: string
}

const START = { places: [{ kind: 'plot', path: '' } as Place], at: 0 }

// Set once the welcome guide has been seen, so it only opens by itself once.
const GUIDE_SEEN = 'welcome-guide-seen'
// The version last opened, to show what's new once after an update.
const VERSION_SEEN = 'version-seen'

// The guide showing: the welcome, or what's new in some releases.
type GuideShown = { kind: 'welcome' } | { kind: 'news'; releases: Release[] }

// What opens by itself at launch: the welcome guide the very first time, or what's
// new after an update (once: it's marked seen when closed). With nothing to show,
// this version is marked seen straight away.
function guideAtLaunch(): GuideShown | null {
  if (!localStorage.getItem(GUIDE_SEEN)) return { kind: 'welcome' }
  const seen = localStorage.getItem(VERSION_SEEN)
  // (No version seen: from before updates were noticed. Nothing to catch up on.)
  const news = seen ? releasesSince(seen) : []
  if (news.length) return { kind: 'news', releases: news }
  localStorage.setItem(VERSION_SEEN, VERSION)
  return null
}
// How many places Back can go through.
const HISTORY_LIMIT = 100

// Whether the sidebar is open is a viewing preference, not garden data,
// so it lives in the app's own storage.
const SIDEBAR_KEY = 'sidebar'

interface OpenNote {
  path: string
  content: string
}

// '' is the garden root. Returns null if the folder no longer exists.
function findFolder(nodes: TreeNode[], path: string): TreeNode[] | null {
  if (path === '') return nodes
  for (const node of nodes) {
    if (node.kind !== 'folder') continue
    if (node.path === path) return node.children ?? []
    if (path.startsWith(node.path + '/')) return findFolder(node.children ?? [], path)
  }
  return null
}

// Every seed's stage of growth, as one string: whether any seed has grown or
// shrunk into another stage.
function growthOf(nodes: TreeNode[]): string {
  return nodes
    .map((node) =>
      node.kind === 'folder' ? `(${growthOf(node.children ?? [])})` : growth(node.kind, node.size)
    )
    .join('')
}

function App(): React.JSX.Element {
  const [root, setRoot] = useState<string | null>(null)
  const [tree, setTree] = useState<TreeNode[]>([])
  // Path and content are set together, only once the read finishes, so the
  // editor can never show one note's text while saving to another's path.
  const [note, setNote] = useState<OpenNote | null>(null)
  // The plot shown when no note is open. '' is the whole garden.
  const [folder, setFolder] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(
    () => localStorage.getItem(SIDEBAR_KEY) !== 'closed'
  )

  // Settings, if open: at which tab.
  const [settingsOpen, setSettingsOpen] = useState<SettingsTab | null>(null)
  // The welcome guide or what's new, if showing (guideAtLaunch).
  const [guideShown, setGuideShown] = useState(guideAtLaunch)
  const closeGuide = (): void => {
    localStorage.setItem(GUIDE_SEEN, '1')
    localStorage.setItem(VERSION_SEEN, VERSION)
    setGuideShown(null)
  }
  const showWelcome = (): void => setGuideShown({ kind: 'welcome' })
  const guide = guideShown && <GuideFor shown={guideShown} onClose={closeGuide} />
  const [theme, setTheme] = useState(savedTheme)
  // Where you've been, for Back and Forward; `at` is where you are now.
  const [history, setHistory] = useState<{ places: Place[]; at: number }>(START)

  // Notes a new place you've gone to. Going somewhere new after going back drops
  // the places you could have gone forward to, as in a browser.
  const record = (place: Place): void =>
    setHistory((current) => {
      const here = current.places[current.at]
      if (here?.kind === place.kind && here.path === place.path) return current
      const places = [...current.places.slice(0, current.at + 1), place].slice(-HISTORY_LIMIT)
      return { places, at: places.length - 1 }
    })

  // Back (-1) or Forward (1): shows that place without noting it as a new one.
  const travel = (step: -1 | 1): void => {
    const at = history.at + step
    const place = history.places[at]
    if (!place) return
    setHistory({ ...history, at })
    if (place.kind === 'plot') {
      if (note) leaveSeed(place.path)
      else zoomBetween(folder, place.path, () => setFolder(place.path))
    } else {
      window.api
        .readFile(place.path)
        .then((content) => showSeed(place.path, content))
        .catch(() => {
          // It's been moved or deleted since; stay where you are.
        })
    }
  }

  // Shows a tree or board: zooming into its dot from the garden, or a quick
  // cross-fade from another tree or board.
  const showSeed = (path: string, content: string): void => {
    const update = (): void => setNote({ path, content })
    if (note) crossfade(update)
    else zoomSeed('in', path, update)
  }

  // From a tree or board back to a plot, zooming out to where its dot is.
  const leaveSeed = (plot: string): void => {
    if (!note) return
    zoomSeed('out', note.path, () => {
      setNote(null)
      setFolder(plot)
    })
  }

  // The keyboard and mouse listeners below are set up once; they reach the latest
  // travel through this.
  const travelRef = useRef(travel)
  useEffect(() => {
    travelRef.current = travel
  })

  // Alt+Left / Alt+Right, and the mouse's own back and forward buttons.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
      event.preventDefault()
      travelRef.current(event.key === 'ArrowLeft' ? -1 : 1)
    }
    const onMouseUp = (event: MouseEvent): void => {
      if (event.button !== 3 && event.button !== 4) return
      event.preventDefault()
      travelRef.current(event.button === 3 ? -1 : 1)
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('mouseup', onMouseUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('mouseup', onMouseUp)
    }
  }, [])

  const sidebarRef = useRef<HTMLElement>(null)
  const contentRef = useRef<HTMLElement>(null)
  const toggleSidebar = (): void =>
    slideSidebar(sidebarRef.current, contentRef.current, () => setSidebarOpen((open) => !open))

  const chooseTheme = (id: string): void => {
    applyTheme(id)
    setTheme(id)
  }

  const [paths, setPaths] = useState(savedPaths)
  const choosePaths = (on: boolean): void => {
    applyPaths(on)
    setPaths(on)
  }

  useEffect(() => {
    localStorage.setItem(SIDEBAR_KEY, sidebarOpen ? 'open' : 'closed')
  }, [sidebarOpen])

  // Back in the garden from a tree or board: what was written in it may have grown
  // it into its next stage. Once its last save is on disk and the zoom back out has
  // finished, the garden re-tiles round it. Only if it did: a new tree lays the whole
  // garden out again.
  const treeNow = useRef(tree)
  useEffect(() => {
    treeNow.current = tree
  })
  const leftSeed = note === null
  useEffect(() => {
    if (!leftSeed || !root) return
    let stale = false
    Promise.all([saved(), still()])
      .then(() => window.api.listTree())
      .then((next) => {
        if (!stale && growthOf(next) !== growthOf(treeNow.current)) retile(() => setTree(next))
      })
      .catch((error) => console.error('Could not look at the garden again', error))
    return () => {
      stale = true
    }
  }, [leftSeed, root])

  // Ctrl+B toggles the sidebar and Ctrl+, opens settings, as in VS Code. Not when
  // something's already handled the key: in a note, Ctrl+B makes text bold.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'F1' && !event.defaultPrevented) {
        event.preventDefault()
        showWelcome()
        return
      }
      if (!(event.ctrlKey || event.metaKey) || event.defaultPrevented) return
      if (event.key.toLowerCase() === 'b') {
        event.preventDefault()
        toggleSidebar()
      } else if (event.key === ',') {
        event.preventDefault()
        setSettingsOpen((open) => open ?? 'themes')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const showGarden = async (path: string): Promise<void> => {
    setRoot(path)
    setTree(await window.api.listTree())
    // The focus log's in this garden: read it, and write any focus waiting for it.
    gardenOpened().catch(console.error)
    setNote(null)
    setFolder('')
    setHistory(START)
  }

  const goToFolder = (path: string): void => {
    record({ kind: 'plot', path })
    if (note) {
      leaveSeed(path)
    } else {
      zoomBetween(folder, path, () => setFolder(path))
    }
  }

  // Out of the greenhouse or the calendar, as their buttons do: back to wherever you
  // came from.
  const inGreenhouse = !note && folder === GREENHOUSE
  const inCalendar = !note && folder === CALENDAR
  const leaveGreenhouse = (): void => {
    if (history.at > 0) travel(-1)
    else goToFolder('')
  }

  // Up a level, as the ↑ button: from a tree or board to its plot, from a plot to
  // the one around it. Nothing at the top of the garden. From the greenhouse or the
  // calendar, back to where you came from, like their buttons.
  const goUp = (): void => {
    if (inGreenhouse || inCalendar) return leaveGreenhouse()
    const path = note?.path ?? folder
    if (path) goToFolder(path.split('/').slice(0, -1).join('/'))
  }
  const goUpRef = useRef(goUp)
  useEffect(() => {
    goUpRef.current = goUp
  })

  // Escape goes up a level (out of the greenhouse, back where you were), unless it
  // has something nearer to do: closing a dialog,
  // menu or panel, leaving a text box, or whatever the board or editor used it for.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      const target = event.target as HTMLElement
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      const open =
        '.settings-backdrop, .guide-backdrop, .item-menu, .plant-panel, .seed-rename, .cm-tooltip-autocomplete, .ink-paper-menu, .ink-selection, .focus-panel'
      if (document.querySelector(open)) return
      goUpRef.current()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const openGarden = async (): Promise<void> => {
    const chosen = await window.api.openGarden()
    if (chosen) await showGarden(chosen)
  }

  // The focus log appears in the garden when it's first written.
  useEffect(() => {
    whenLogCreated(() => {
      window.api.listTree().then((next) => retile(() => setTree(next)), console.error)
    })
  }, [])

  useEffect(() => {
    window.api.restoreGarden().then((path) => {
      if (path) showGarden(path)
    })
  }, [])

  // Plants into the plot being viewed. Resolves to the step that shows it, so the
  // caller can tidy up (close its panel) before the garden re-tiles around it.
  const plant = async (kind: TreeNode['kind'], name: string): Promise<() => void> => {
    await window.api.plant(folder, kind, name)
    const next = await window.api.listTree()
    return () => retile(() => setTree(next))
  }

  // After `from` was moved or renamed to `to` (or thrown away, when `to` is null):
  // shows the garden re-tiling around the change, and keeps the plot you're on and
  // your Back / Forward history pointing at where things are now.
  const reorganized = async (from: string, to: string | null): Promise<void> => {
    const next = await window.api.listTree()
    const follow = (path: string): string => {
      if (to === null) return path
      if (path === from) return to
      return path.startsWith(from + '/') ? to + path.slice(from.length) : path
    }
    retile(() => {
      setTree(next)
      setFolder(follow)
      setHistory((current) => ({
        ...current,
        places: current.places.map((place) => ({ ...place, path: follow(place.path) }))
      }))
    })
  }

  // Follows a link to something in the garden: a tree or board opens, a plot is shown.
  const openPath = (path: string): void => {
    if (path.toLowerCase().endsWith('.md') || isBoard(path) || isInk(path)) {
      selectNote(path).catch(console.error)
    } else goToFolder(path)
  }

  const selectNote = async (path: string): Promise<void> => {
    const content = await window.api.readFile(path)
    showSeed(path, content)
    record({ kind: 'seed', path })
  }

  if (!root) {
    return (
      <>
        <div className="welcome">
          <img src={icon} alt="" className="welcome-logo" />
          <h1 className="welcome-title">Where should your notes live?</h1>
          <p className="welcome-text">
            Arbutus saves everything you write as ordinary files in one folder: your garden. Choose
            an empty folder to start fresh, or one that already has notes in it.
          </p>
          <button onClick={openGarden}>Choose a folder for your notes</button>
        </div>
        {guide}
      </>
    )
  }

  return (
    <div className="layout">
      {/* inert while closed, so Tab can't reach the hidden buttons. */}
      <aside
        ref={sidebarRef}
        className={sidebarOpen ? 'sidebar' : 'sidebar closed'}
        inert={!sidebarOpen}
      >
        <div className="sidebar-inner">
          <div className="garden-header">
            <button className="garden-name" onClick={() => goToFolder('')} title={root}>
              <NavIcon name="garden" />
              <span>{root.split(/[\\/]/).pop()}</span>
            </button>
          </div>
          <nav className="tree-root" aria-label="Garden">
            <FileTree
              nodes={tree}
              selectedPath={note?.path ?? null}
              currentFolder={note ? null : folder}
              onSelect={selectNote}
            />
          </nav>
          {/* Down here, with words, well away from the sidebar button at the top:
              it's rarely wanted, and easy to hit by mistake up there. */}
          <div className="garden-footer">
            <button className="garden-switch" onClick={openGarden}>
              <NavIcon name="switch" />
              <span>Open another notes folder</span>
            </button>
          </div>
        </div>
      </aside>
      <main ref={contentRef} className="content">
        <NavBar
          path={note?.path ?? folder}
          onNavigate={goToFolder}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={toggleSidebar}
          // The greenhouse plants habits its own way, and the calendar events.
          onPlant={note || inGreenhouse || inCalendar ? undefined : plant}
          inGreenhouse={inGreenhouse}
          onGreenhouse={() => (inGreenhouse ? leaveGreenhouse() : goToFolder(GREENHOUSE))}
          inCalendar={inCalendar}
          onCalendar={() => (inCalendar ? leaveGreenhouse() : goToFolder(CALENDAR))}
          onOpenSettings={(tab = 'themes') => setSettingsOpen(tab)}
          onOpenNote={selectNote}
          onHelp={showWelcome}
          onBack={history.at > 0 ? () => travel(-1) : undefined}
          onForward={history.at < history.places.length - 1 ? () => travel(1) : undefined}
        />
        <div className="content-body">
          {note && isBoard(note.path) ? (
            <BoardEditor
              key={note.path}
              path={note.path}
              initialContent={note.content}
              garden={{ tree, open: openPath }}
            />
          ) : note && isInk(note.path) ? (
            <InkEditor key={note.path} path={note.path} initialContent={note.content} />
          ) : note ? (
            <NoteEditor
              key={note.path}
              path={note.path}
              initialContent={note.content}
              garden={{ tree, open: openPath }}
            />
          ) : folder === GREENHOUSE ? (
            <GreenhouseView
              tree={tree}
              onOpen={selectNote}
              onPlanted={async () => setTree(await window.api.listTree())}
              onOpenCalendar={() => goToFolder(CALENDAR)}
            />
          ) : folder === CALENDAR ? (
            <CalendarView
              tree={tree}
              onOpen={selectNote}
              onPlanted={async () => setTree(await window.api.listTree())}
            />
          ) : (
            <GardenView
              nodes={findFolder(tree, folder) ?? tree}
              theme={theme}
              path={folder}
              onOpen={selectNote}
              onOpenPlot={goToFolder}
              // Diving and climbing as you zoom: straight into the next view, lined
              // up with this one (GardenView's handoff), so the zoom never stalls.
              onDive={(plot) => {
                record({ kind: 'plot', path: plot })
                setFolder(plot)
              }}
              onClimb={() => {
                const parent = folder.split('/').slice(0, -1).join('/')
                record({ kind: 'plot', path: parent })
                setFolder(parent)
              }}
              onMove={async (path, toFolder) =>
                reorganized(path, await window.api.move(path, toFolder))
              }
              onRename={async (path, name) =>
                reorganized(path, await window.api.rename(path, name))
              }
              onTrash={async (path) => {
                await window.api.trash(path)
                await reorganized(path, null)
              }}
            />
          )}
        </div>
      </main>
      {guide}
      {settingsOpen && (
        <Settings
          tab={settingsOpen}
          theme={theme}
          onTheme={chooseTheme}
          paths={paths}
          onPaths={choosePaths}
          onClose={() => setSettingsOpen(null)}
          onShowGuide={() => {
            setSettingsOpen(null)
            showWelcome()
          }}
          onShowRelease={(release) => {
            setSettingsOpen(null)
            setGuideShown({ kind: 'news', releases: [release] })
          }}
        />
      )}
    </div>
  )
}

// The guide's cards for the welcome, or for what's new in some releases (each
// card saying which version it's new in).
function GuideFor({
  shown,
  onClose
}: {
  shown: GuideShown
  onClose: () => void
}): React.JSX.Element {
  if (shown.kind === 'welcome') {
    return (
      <Guide
        label="Welcome to Arbutus"
        eyebrow={() => 'Welcome to Arbutus'}
        cards={WELCOME}
        finish="Start planting"
        onClose={onClose}
      />
    )
  }
  const cards = shown.releases.flatMap((release) => release.cards)
  const versions = shown.releases.flatMap((release) => release.cards.map(() => release.version))
  return (
    <Guide
      key={versions.join()}
      label={`What’s new in Arbutus ${shown.releases[0].version}`}
      eyebrow={(index) => `New in Arbutus ${versions[index]}`}
      cards={cards}
      finish="Got it"
      onClose={onClose}
    />
  )
}

export default App
