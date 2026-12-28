<p align="center">
  <img src="resources/icon.png" width="112" alt="The Arbutus logo: a twisting red-barked tree" />
</p>

<h1 align="center">Arbutus</h1>

<p align="center">
  <b>Notes, handwriting and focus, in plain files.</b><br />
  Your own personal digital garden.
</p>

<p align="center">
  <a href="#a-garden-you-can-walk-through">Garden</a> ·
  <a href="#markdown-notes">Notes</a> ·
  <a href="#boards">Boards</a> ·
  <a href="#handwriting">Handwriting</a> ·
  <a href="#the-greenhouse">Greenhouse</a> ·
  <a href="#focus-timer">Focus timer</a> ·
  <a href="#your-notes-are-just-files">Files</a> ·
  <a href="#getting-started">Getting started</a>
</p>

<img width="2875" height="1618" alt="Arbutus, showing a garden of notes" src="https://github.com/user-attachments/assets/02efbaf4-0edd-4a25-8dd3-e026857353be" />

## What is Arbutus?

Arbutus is a note-taking and thought-management space for your thoughts, ideas and goals. Every folder is a fenced bed, and every note is a plant that grows as you write in it. Walk through your garden, zoom into a folder, and pick up where you left off.

- **Three kinds of notes.** Markdown notes, free-form boards and handwritten pages, so you choose how much structure you want.
- **Built for touch and pen.** Pinch, pan, fling and write. Every view works with a finger, a stylus or a mouse.
- **A greenhouse for your goals.** Habits grow into plants, trackers climb a trellis, and every dated to-do in every note shows up in one place.
- **A focus timer that remembers.** A Pomodoro timer with tags for each class or project, so you can see where your time went.
- **Plain files, forever.** Notes are Markdown, boards are JSON Canvas and handwriting is SVG. No database, no account and no lock-in. Your notes will outlive the app.

## A garden you can walk through

Open any folder as your garden. Folders are drawn as fenced beds with stone paths between them, and notes grow from sprouts into full trees as they get longer. Zoom in on a folder to step inside it, and zoom back out to climb up a level.

<table>
  <tr>
    <td><img src="docs/screenshots/garden-arborist.png" alt="The garden in the Arborist theme" /></td>
    <td><img src="docs/screenshots/garden-sakura.png" alt="The garden in the Sakura theme" /></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Arborist:</b> deep greens, woody browns, trees and fences</sub></td>
    <td align="center"><sub><b>Sakura:</b> soft pinks, plaster walls, torii and stepping stones</sub></td>
  </tr>
</table>

- **Getting around:** scroll or drag to pan, and pinch or Ctrl+scroll to zoom. Use Back and Forward with Alt+←/→ or your mouse's side buttons.
- **Rearranging:** drag a note or a folder onto another folder to move it. Links that pointed at it are updated everywhere, and its images move with it.
- **Planting:** use **+** to plant a note, a board, a handwritten page or a new folder. Right-click anything to open, rename or delete it.
- **Deleting is safe:** things you delete go to the Recycle Bin, never straight into the void.
- **The sidebar:** a file tree (Ctrl+B) is there whenever you'd rather see a list.

## Three kinds of notes

### Markdown notes

For your most structured and fast-paced writing. Markdown renders as you type: headings, bold and italics, tables, quotes and code tidy themselves up, and the syntax comes back when you put your cursor on it.

<img src="docs/screenshots/note.png" alt="A markdown note with a callout, an equation, a table and to-dos" />

<table>
  <tr>
    <td width="40%"><img src="docs/screenshots/slash.png" alt="The slash menu" /></td>
    <td>
      <b>A slash menu for everything.</b> Type <code>/</code> to add headings, lists, to-dos, callouts, toggles, tables, code, equations, images, links and today's date. You never have to remember the syntax.
      <br /><br />
      <b>Maths with LaTeX.</b> Write <code>$inline$</code> or <code>$$block$$</code> equations, typeset with KaTeX. Type <code>\</code> inside maths for a LaTeX autocomplete with live previews.
      <br /><br />
      <b>Callouts and toggles.</b> Obsidian-style <code>&gt; [!tip]</code> callouts in thirteen kinds, which can fold, plus <code>&lt;details&gt;</code> toggles.
    </td>
  </tr>
</table>

- **To-dos with due dates and repeats:** `📅 2026-12-24` and `🔁 every week` show up as chips. Tick a repeating task and the next one is planned for you. The format is compatible with the Obsidian Tasks plugin.
- **Links between notes:** type `[[` to search every note, board and folder, and Ctrl+click to follow a link. Links are ordinary relative Markdown links, so they work in any other editor too.
- **Images:** paste or drop them straight into a note. They're saved next to it.
- **Find and replace:** Ctrl+F and Ctrl+H, with a match count and a case toggle.

<img src="docs/screenshots/find.png" alt="The find bar" />

### Boards

If notes aren't flexible enough for your ideas, boards might be your jam. Lay out your thoughts on an endless 2D plane of cards and images. Whether you're organizing a project or putting together inspiration for an outfit, boards are where your brainstorming takes shape.

<img src="docs/screenshots/board.png" alt="A board with grouped cards and an image" />

- **Cards are full notes:** Markdown, to-dos, maths, callouts and links all work on cards, and you edit them with the same slash menu.
- **Groups:** select a few cards and group them. Drag the group and everything inside comes along.
- **Arranging:** snapping guides line things up as you drag, and the arrange bar aligns, spaces and matches sizes. One button tidies a rough layout into a grid.
- **Images:** paste or drop them in, and resize them without stretching.
- **Editing:** undo, copy, paste and duplicate all work the way you'd expect.
- **Touch-friendly:** pinch to zoom, two fingers to pan, and a Select mode for picking cards with a finger.

### Handwriting

For when you need the most flexibility: handwritten pages that feel like paper. They're pressure-sensitive, fast and low-latency, with palm rejection.

<table>
  <tr>
    <td><img src="docs/screenshots/ink.png" alt="Handwritten study notes on Q-learning" /></td>
    <td><img src="docs/screenshots/ink-select.png" alt="A formula lassoed, with the Copy, Cut, Duplicate, Paste and Delete menu open" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Six colours, three widths, and plain, lined, grid or dotted paper</sub></td>
    <td align="center"><sub>Lasso strokes to move, copy, duplicate or delete them</sub></td>
  </tr>
</table>

- **Straight lines:** hold your pen's side button (or Shift) to draw a straight line. It snaps level or upright.
- **Select and move:** tap a stroke, or lasso several, and drag them anywhere. Right-click or tap with the side button for Copy, Cut, Duplicate, Paste and Delete.
- **Images:** paste, drop or add them, then write over the top. Copy an image anywhere and paste it right where you tap.
- **Erasing:** flip your pen over to erase, just like a pencil.
- **Big notebooks:** pages are added as you go. Fling-scroll through dozens of pages, or use the big, finger-friendly scroll bar, which shows the page number as you drag.
- **Make it fit your hand:** scale all the pen widths from 25% to 400%, and put the toolbar on the top, bottom, left or right of the screen.

## The Greenhouse

The Greenhouse is your space for habits, priorities and tasks.

<img src="docs/screenshots/greenhouse.png" alt="The Greenhouse with habits, trackers and today's tasks" />

- **Every to-do in one place.** Any to-do with a due date, in any note, is gathered here under **To do today** and **Coming up**. Overdue ones are flagged, and you can tick them off without opening the note.
- **Habits that grow.** Plant a habit with a schedule in plain words, such as "every day", "3x a week" or "every Monday and Thursday". Water it each time you do it, and it grows from a sprout to a flowering plant. Miss a few days and it wilts a little, but it never dies.
- **Trackers on a trellis.** Track anything with a number: weight, sleep, pages read or screen time. Each one grows as a vine with a goal line, a weekly change, and a history you can browse by week, month or year.

## Focus timer

A Pomodoro timer lives in the top bar. Tag each session with the class or project you spent it on, and see where your time went.

<table>
  <tr>
    <td align="center" width="50%"><img src="docs/screenshots/focus.png" width="360" alt="The focus timer" /></td>
    <td align="center" width="50%"><img src="docs/screenshots/focus-studied.png" width="360" alt="Time studied, by tag" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Focus, short and long breaks, with a tomato that ripens as you go</sub></td>
    <td align="center"><sub>Time studied by tag, this week, this month or all time</sub></td>
  </tr>
</table>

- **Hard to miss:** when a session ends, you get a chime, a glowing card that stays until you dismiss it, and a notification if Arbutus is in the background. Turn on **Keep chiming** if you tend to miss it.
- **Chimes:** a bell, a wood knock, a wind bell or a singing bowl. Each theme has its own default.
- **Your log is yours:** every session is written to `Focus log.md` in your garden, one readable line each. Edit it or take it anywhere.
- **Reliable:** the timer keeps time through sleep and reloads.

## Make it yours

<table>
  <tr>
    <td><img src="docs/screenshots/settings-themes.png" alt="Theme settings" /></td>
    <td><img src="docs/screenshots/settings-handwriting.png" alt="Handwriting settings" /></td>
  </tr>
</table>

- **Three themes:** Default, Arborist and Sakura. Each one changes the plants, folders, paths and chime, and even the colour of the window's own buttons.
- **Paths:** stone paths and gates between folders, if you like them.
- **Focus timer:** session lengths, auto-start, chimes and tags.
- **Handwriting:** pen width scale and toolbar position.

## Your notes are just files

Everything Arbutus makes is an ordinary file in your garden folder, readable by other apps:

| What | File | Format |
| --- | --- | --- |
| Notes | `Name.md` | Markdown (GitHub-flavoured, Obsidian-friendly callouts, links and tasks) |
| Boards | `Name.canvas` | [JSON Canvas](https://jsoncanvas.org), the same format Obsidian uses |
| Handwriting | `Name.ink.svg` | SVG, which opens in any browser or image viewer |
| Images | `Name.png` | Saved next to the note that uses them |
| Habits and trackers | `Greenhouse/Name.md` | Markdown with a little front matter and one line per day |
| Focus log | `Focus log.md` | Markdown, one line per session |

A habit, for example, is just this:

```markdown
---
habit: 3x a week
---
# Gym

- 2026-12-15
- 2026-12-17 legs day
- 2026-12-19
```

Point Arbutus at an existing folder of Markdown, such as an Obsidian vault, and it'll grow a garden from it. Hidden folders like `.git` and `.obsidian` are left alone.

## Keyboard shortcuts

| | |
| --- | --- |
| **Anywhere** | Ctrl+B sidebar · Ctrl+, settings · Alt+←/→ back and forward · Esc up a level |
| **Notes** | / slash menu · [[ link · Ctrl+B/I/E bold, italic and code · Ctrl+Shift+X strikethrough · Ctrl+K link · Ctrl+F find · Ctrl+H replace |
| **Boards** | Double-click to add a card · Ctrl+C/X/V/D · Ctrl+A select all · Delete · Ctrl+Z/Y · hold Alt to skip snapping |
| **Handwriting** | Pen side button or Shift for straight lines · Ctrl+C/X/V/D · Delete · Ctrl+Z/Y |

## Getting started

Arbutus is an Electron app built with React and TypeScript.

```bash
npm install      # install dependencies
npm run dev      # run it in development
```

To build an installer:

```bash
npm run build:win     # Windows
npm run build:mac     # macOS
npm run build:linux   # Linux
```

Then click **Choose a folder for your notes**, pick an empty folder (or one that already has notes), and start planting.

## Built with

[Electron](https://www.electronjs.org/), [React](https://react.dev/), [CodeMirror](https://codemirror.net/) for the editor, [KaTeX](https://katex.org/) for the maths, and [react-markdown](https://github.com/remarkjs/react-markdown) for rendering on cards. The garden art, handwriting engine and chimes are all drawn and synthesised in code.

## License

Copyright © 2026 Alex Skvortsov.

Arbutus is free software: you can redistribute it and/or modify it under the terms of the [GNU General Public License](LICENSE) as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.

Arbutus is distributed in the hope that it will be useful, but without any warranty; without even the implied warranty of merchantability or fitness for a particular purpose. See the [GNU General Public License](LICENSE) for more details.

The open-source libraries it includes keep their own licenses. Their notices are listed in the app under **Settings → About**.
