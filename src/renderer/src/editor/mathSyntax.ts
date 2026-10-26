// Where the maths is in markdown, the way Obsidian, GitHub and Pandoc write it:
//
//   The area is $\pi r^2$.          maths in a line
//   $$                              an equation of its own, between $$ lines
//   \int_0^1 x^2 \, dx
//   $$
//
// A single $ only starts maths with no space after it, and only ends it with no
// space before it and no digit after it, so "it cost $5 and $10" stays text.
// "\$" is always a dollar sign. $$…$$ in a line is maths too. The editor
// (math.ts) and board cards (CardText) both go by this, so they agree.

export interface MathSpan {
  // Where it is in the line, $s and all.
  from: number
  to: number
  // The LaTeX between the $s.
  tex: string
}

const escaped = (text: string, at: number): boolean => {
  let slashes = 0
  for (let i = at - 1; i >= 0 && text[i] === '\\'; i--) slashes++
  return slashes % 2 === 1
}

// How many $s run from `at`.
const dollars = (text: string, at: number): number => {
  let n = 0
  while (text[at + n] === '$') n++
  return n
}

// The maths in a line, leaving out anything inside the `skip` ranges (code).
export function inlineMath(text: string, skip: [number, number][] = []): MathSpan[] {
  const spans: MathSpan[] = []
  const skipped = (at: number): boolean => skip.some(([from, to]) => at >= from && at < to)
  for (let i = 0; i < text.length;) {
    if (text[i] !== '$' || escaped(text, i) || skipped(i)) {
      i++
      continue
    }
    const run = dollars(text, i)
    if (run >= 2) {
      // $$…$$: up to the next $$.
      let end = -1
      for (let j = i + 2; j < text.length - 1; j++) {
        if (text[j] === '$' && text[j + 1] === '$' && !escaped(text, j) && !skipped(j)) {
          end = j
          break
        }
      }
      if (end > i + 2) {
        spans.push({ from: i, to: end + 2, tex: text.slice(i + 2, end) })
        i = end + 2
      } else i += run
      continue
    }
    // $…$: no space just inside, no digit straight after.
    if (i + 1 >= text.length || /\s/.test(text[i + 1])) {
      i++
      continue
    }
    let end = -1
    for (let j = i + 1; j < text.length; j++) {
      if (text[j] !== '$' || escaped(text, j) || skipped(j)) continue
      if (dollars(text, j) > 1) break
      if (!/\s/.test(text[j - 1]) && !/\d/.test(text[j + 1] ?? '')) end = j
      break
    }
    if (end > i + 1) {
      spans.push({ from: i, to: end + 1, tex: text.slice(i + 1, end) })
      i = end + 1
    } else i++
  }
  return spans
}

// Whether a line opens or closes an equation block ("$$" alone).
export const isMathFence = (line: string): boolean => line.trim() === '$$'

// A line that's an equation all on its own: "$$ E = mc^2 $$". Its LaTeX, if so.
export function oneLineEquation(line: string): string | null {
  const match = /^\s*\$\$(.+)\$\$\s*$/.exec(line)
  return match && !match[1].includes('$$') ? match[1].trim() : null
}

// Where the inline code is in a line: `…` spans, as [from, to) ranges.
export function codeSpans(text: string): [number, number][] {
  const spans: [number, number][] = []
  for (let i = 0; i < text.length;) {
    if (text[i] !== '`') {
      i++
      continue
    }
    let run = 0
    while (text[i + run] === '`') run++
    const close = text.indexOf('`'.repeat(run), i + run)
    if (close < 0) {
      i += run
      continue
    }
    spans.push([i, close + run])
    i = close + run
  }
  return spans
}

// Markdown made ready for remark-math (board cards): equations on one line put on
// lines of their own, and every $ that isn't maths by the rules above (and isn't
// in code) escaped, so the two read it the same way.
export function markMath(markdown: string): string {
  let fence: string | null = null
  let inEquation = false
  return markdown
    .split('\n')
    .map((line) => {
      const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(line)
      if (fence) {
        if (fenceMatch && fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length) {
          fence = null
        }
        return line
      }
      if (fenceMatch) {
        fence = fenceMatch[1]
        return line
      }
      if (isMathFence(line)) {
        inEquation = !inEquation
        return line
      }
      if (inEquation) return line
      const equation = oneLineEquation(line)
      if (equation !== null) return `$$\n${equation}\n$$`
      const code = codeSpans(line)
      const maths = inlineMath(line, code)
      let out = ''
      for (let i = 0; i < line.length; i++) {
        const inMaths = maths.some((span) => i >= span.from && i < span.to)
        const inCode = code.some(([from, to]) => i >= from && i < to)
        if (line[i] === '$' && !inMaths && !inCode && !escaped(line, i)) out += '\\'
        out += line[i]
      }
      return out
    })
    .join('\n')
}
