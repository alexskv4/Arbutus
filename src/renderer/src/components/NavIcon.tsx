// The nav bar's icons: thin lines on a 16×16 grid, all drawn alike (.nav-icon in
// main.css), so they sit together and take the theme's colours.
const PATHS = {
  // A window with a panel down its left side: the sidebar.
  sidebar: 'M2.5 3.5H13.5V12.5H2.5ZM6.5 3.5V12.5',
  back: 'M10 3.5L5.5 8L10 12.5',
  forward: 'M6 3.5L10.5 8L6 12.5',
  up: 'M8 13V3.5M4 7.5L8 3.5L12 7.5',
  plus: 'M8 3V13M3 8H13',
  // Arrows each way: swap to another garden.
  switch: 'M3 5.5H12.5M10 3L12.5 5.5L10 8M13 10.5H3.5M6 8L3.5 10.5L6 13',
  // A chevron pointing right, turned down when a folder's open.
  chevron: 'M6.5 4L10.5 8L6.5 12',
  // Two sliders, each with its knob.
  settings:
    'M2.5 5H8.2M11.8 5H13.5M2.5 11H4.2M7.8 11H13.5M8.2 5A1.8 1.8 0 1 0 11.8 5A1.8 1.8 0 1 0 8.2 5M4.2 11A1.8 1.8 0 1 0 7.8 11A1.8 1.8 0 1 0 4.2 11',
  // A tomato, for the focus timer: round fruit, a stalk and two leaves.
  tomato:
    'M8 5.6C5 5.6 2.6 7.4 2.6 10C2.6 12.4 5 14.2 8 14.2C11 14.2 13.4 12.4 13.4 10C13.4 7.4 11 5.6 8 5.6ZM8 5.6V2.6M8 5.6C7 4.4 5.6 4.2 4.6 4.8M8 5.6C9 4.4 10.4 4.2 11.4 4.8',
  // A question mark in a circle, for help.
  help: 'M8 14.2A6.2 6.2 0 1 0 8 1.8A6.2 6.2 0 1 0 8 14.2ZM6.2 6.3C6.2 5.2 7 4.5 8 4.5C9 4.5 9.8 5.2 9.8 6.2C9.8 7.6 8 7.7 8 9.2M8 11.4V11.5',
  // A page of a calendar, with its two rings.
  calendar:
    'M2.5 3.5H13.5V13.5H2.5ZM2.5 6.5H13.5M5.5 2V4.5M10.5 2V4.5M5 9H6M7.5 9H8.5M10 9H11M5 11.2H6M7.5 11.2H8.5',
  // A little glasshouse.
  greenhouse: 'M2 14V7L8 2.5L14 7V14ZM8 2.5V14M2 9.5H14M5 5V14M11 5V14',
  // A sprout, for the whole garden.
  garden:
    'M8 14V6.5M8 9.5C5.2 9.5 3 7.8 3 4.8C5.8 4.8 8 6.5 8 9.5M8 7C8 4.2 10 2.5 13 2.5C13 5.3 11 7 8 7M4.5 14H11.5'
}

export type NavIconName = keyof typeof PATHS

function NavIcon({ name }: { name: NavIconName }): React.JSX.Element {
  return (
    <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  )
}

export default NavIcon
