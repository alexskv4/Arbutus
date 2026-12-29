// SVG filters a theme can name in its filter tokens (--graphic-filter,
// --ink-glow, --icon-glow), as url(#id). Drawn once, out of sight, for the whole
// window.
export function ThemeFilters(): React.JSX.Element {
  return (
    <svg className="theme-filters" aria-hidden="true" focusable="false">
      {/* A picture made of filled shapes as a vector display would draw it: just
          its outline, bright and glowing, with a faint ghost of the colours inside. */}
      <filter
        id="vector-outline"
        x="-25%"
        y="-25%"
        width="150%"
        height="150%"
        colorInterpolationFilters="sRGB"
      >
        <feMorphology in="SourceAlpha" operator="erode" radius="1.1" result="inside" />
        <feComposite in="SourceGraphic" in2="inside" operator="out" result="edge" />
        <feColorMatrix
          in="edge"
          type="matrix"
          values="1.35 0 0 0 0.1  0 1.35 0 0 0.1  0 0 1.35 0 0.1  0 0 0 1 0"
          result="beam"
        />
        <feGaussianBlur in="beam" stdDeviation="1.8" result="bloom" />
        <feColorMatrix
          in="SourceGraphic"
          type="matrix"
          values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 0.14 0"
          result="ghost"
        />
        <feMerge>
          <feMergeNode in="ghost" />
          <feMergeNode in="bloom" />
          <feMergeNode in="beam" />
        </feMerge>
      </filter>
      {/* Lines that glow in their own colours: a soft blur of them, under them. */}
      <filter
        id="vector-bloom"
        x="-10%"
        y="-10%"
        width="120%"
        height="120%"
        colorInterpolationFilters="sRGB"
      >
        <feGaussianBlur in="SourceGraphic" stdDeviation="2" result="bloom" />
        <feMerge>
          <feMergeNode in="bloom" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
    </svg>
  )
}
