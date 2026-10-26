import {
  autocompletion,
  snippet,
  type Completion,
  type CompletionContext,
  type CompletionResult
} from '@codemirror/autocomplete'
import { markdownLanguage } from '@codemirror/lang-markdown'
import type { EditorState, Extension } from '@codemirror/state'
import katex from 'katex'
import { codeSpans, isMathFence, oneLineEquation } from './mathSyntax'

// Help with LaTeX: typing \ in maths lists the commands that fit, each beside how
// it looks, typeset. Ones that take something (\frac, \sqrt, \hat...) come with
// places to fill in, Tab to the next.

// Whether `at` is in maths: between $s in its line, or inside a $$ equation.
export function inMath(state: EditorState, at: number): boolean {
  const line = state.doc.lineAt(at)
  // An equation between $$ lines: count the fences above, outside code blocks.
  let fence: string | null = null
  let open = false
  for (let n = 1; n < line.number; n++) {
    const text = state.doc.line(n).text
    const code = /^\s*(`{3,}|~{3,})/.exec(text)
    if (fence) {
      if (code && code[1][0] === fence[0]) fence = null
    } else if (code) fence = code[1]
    else if (isMathFence(text)) open = !open
  }
  if (fence) return false
  if (open && !isMathFence(line.text)) return true
  if (oneLineEquation(line.text) !== null) return true
  // In the line: an odd number of $ (or $$) before it, not counting code.
  const before = line.text.slice(0, at - line.from)
  const code = codeSpans(line.text)
  let single = false
  let double = false
  for (let i = 0; i < before.length; i++) {
    if (code.some(([from, to]) => i >= from && i < to)) continue
    if (before[i] === '\\') {
      i++
      continue
    }
    if (before[i] !== '$') continue
    if (before[i + 1] === '$') {
      if (!single) double = !double
      i++
    } else if (!double) single = !single
  }
  return single || double
}

// [command, what it is, an example to show (when it isn't just the command), and
// what to put in (when it takes something: ${} are the places to fill)].
type Entry = [string, string, string?, string?]

const GREEK: Entry[] = [
  'alpha',
  'beta',
  'gamma',
  'delta',
  'epsilon',
  'varepsilon',
  'zeta',
  'eta',
  'theta',
  'vartheta',
  'iota',
  'kappa',
  'lambda',
  'mu',
  'nu',
  'xi',
  'pi',
  'varpi',
  'rho',
  'varrho',
  'sigma',
  'varsigma',
  'tau',
  'upsilon',
  'phi',
  'varphi',
  'chi',
  'psi',
  'omega',
  'Gamma',
  'Delta',
  'Theta',
  'Lambda',
  'Xi',
  'Pi',
  'Sigma',
  'Upsilon',
  'Phi',
  'Psi',
  'Omega'
].map((name) => [name, /^[A-Z]/.test(name) ? 'Greek capital' : 'Greek'])

const ENTRIES: Entry[] = [
  // Structures.
  ['frac', 'fraction', '\\frac{a}{b}', '\\frac{${}}{${}}'],
  ['dfrac', 'fraction, full size', '\\dfrac{a}{b}', '\\dfrac{${}}{${}}'],
  ['sqrt', 'square root', '\\sqrt{x}', '\\sqrt{${}}'],
  ['sqrt[n]', 'nth root', '\\sqrt[n]{x}', '\\sqrt[${n}]{${}}'],
  ['binom', 'binomial', '\\binom{n}{k}', '\\binom{${}}{${}}'],
  ['text', 'words in maths', '\\text{if}', '\\text{${}}'],
  ['left( \\right)', 'brackets that grow', '\\left(\\frac{a}{b}\\right)', '\\left( ${} \\right)'],
  [
    'left[ \\right]',
    'square brackets that grow',
    '\\left[\\frac{a}{b}\\right]',
    '\\left[ ${} \\right]'
  ],
  [
    'left\\{ \\right\\}',
    'braces that grow',
    '\\left\\{\\frac{a}{b}\\right\\}',
    '\\left\\{ ${} \\right\\}'
  ],
  [
    'begin{matrix}',
    'matrix',
    '\\begin{matrix}a&b\\\\c&d\\end{matrix}',
    '\\begin{matrix}\n${} & ${} \\\\\n${} & ${}\n\\end{matrix}'
  ],
  [
    'begin{pmatrix}',
    'matrix in brackets',
    '\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}',
    '\\begin{pmatrix}\n${} & ${} \\\\\n${} & ${}\n\\end{pmatrix}'
  ],
  [
    'begin{cases}',
    'cases',
    '\\begin{cases}a&x>0\\\\b&x\\le0\\end{cases}',
    '\\begin{cases}\n${} & ${} \\\\\n${} & ${}\n\\end{cases}'
  ],
  [
    'begin{aligned}',
    'lines lined up at &',
    '\\begin{aligned}a&=b\\\\&=c\\end{aligned}',
    '\\begin{aligned}\n${} &= ${} \\\\\n&= ${}\n\\end{aligned}'
  ],
  // Big operators.
  ['sum', 'sum', '\\sum_{i=1}^{n}', '\\sum_{${i=1}}^{${n}}'],
  ['prod', 'product', '\\prod_{i=1}^{n}', '\\prod_{${i=1}}^{${n}}'],
  ['int', 'integral', '\\int_{a}^{b}', '\\int_{${a}}^{${b}}'],
  ['iint', 'double integral'],
  ['oint', 'contour integral'],
  ['lim', 'limit', '\\lim_{x \\to \\infty}', '\\lim_{${x \\to \\infty}}'],
  ['bigcup', 'union of many'],
  ['bigcap', 'intersection of many'],
  ['partial', 'partial derivative'],
  ['nabla', 'nabla, del'],
  ['infty', 'infinity'],
  // Relations.
  ['le', 'less than or equal'],
  ['leq', 'less than or equal'],
  ['ge', 'greater than or equal'],
  ['geq', 'greater than or equal'],
  ['ne', 'not equal'],
  ['neq', 'not equal'],
  ['approx', 'approximately'],
  ['equiv', 'equivalent, identical'],
  ['sim', 'similar'],
  ['simeq', 'similar or equal'],
  ['cong', 'congruent'],
  ['propto', 'proportional to'],
  ['ll', 'much less than'],
  ['gg', 'much greater than'],
  ['in', 'element of'],
  ['notin', 'not an element of'],
  ['ni', 'contains as element'],
  ['subset', 'subset'],
  ['subseteq', 'subset or equal'],
  ['supset', 'superset'],
  ['supseteq', 'superset or equal'],
  ['perp', 'perpendicular'],
  ['parallel', 'parallel'],
  ['mid', 'divides, such that'],
  // Binary operators.
  ['times', 'times'],
  ['cdot', 'dot, times'],
  ['div', 'divided by'],
  ['pm', 'plus or minus'],
  ['mp', 'minus or plus'],
  ['ast', 'asterisk'],
  ['circ', 'compose, ring'],
  ['cup', 'union'],
  ['cap', 'intersection'],
  ['setminus', 'set minus'],
  ['wedge', 'and, wedge'],
  ['vee', 'or, vee'],
  ['oplus', 'direct sum'],
  ['otimes', 'tensor product'],
  // Arrows.
  ['to', 'to, arrow'],
  ['rightarrow', 'right arrow'],
  ['leftarrow', 'left arrow'],
  ['leftrightarrow', 'both ways'],
  ['Rightarrow', 'implies'],
  ['Leftarrow', 'is implied by'],
  ['Leftrightarrow', 'if and only if'],
  ['implies', 'implies'],
  ['iff', 'if and only if'],
  ['mapsto', 'maps to'],
  ['uparrow', 'up arrow'],
  ['downarrow', 'down arrow'],
  ['longrightarrow', 'long right arrow'],
  // Logic and sets.
  ['forall', 'for all'],
  ['exists', 'there exists'],
  ['nexists', 'there is no'],
  ['neg', 'not'],
  ['emptyset', 'empty set'],
  ['varnothing', 'empty set'],
  ['therefore', 'therefore'],
  ['because', 'because'],
  ['mathbb{R}', 'real numbers', '\\mathbb{R}', '\\mathbb{R}'],
  ['mathbb{N}', 'natural numbers', '\\mathbb{N}', '\\mathbb{N}'],
  ['mathbb{Z}', 'integers', '\\mathbb{Z}', '\\mathbb{Z}'],
  ['mathbb{Q}', 'rationals', '\\mathbb{Q}', '\\mathbb{Q}'],
  ['mathbb{C}', 'complex numbers', '\\mathbb{C}', '\\mathbb{C}'],
  // Letters in other styles.
  ['mathbb', 'blackboard bold', '\\mathbb{A}', '\\mathbb{${}}'],
  ['mathcal', 'calligraphic', '\\mathcal{A}', '\\mathcal{${}}'],
  ['mathbf', 'bold', '\\mathbf{A}', '\\mathbf{${}}'],
  ['mathrm', 'upright', '\\mathrm{A}', '\\mathrm{${}}'],
  ['mathfrak', 'fraktur', '\\mathfrak{A}', '\\mathfrak{${}}'],
  // Accents.
  ['hat', 'hat', '\\hat{x}', '\\hat{${}}'],
  ['bar', 'bar', '\\bar{x}', '\\bar{${}}'],
  ['vec', 'vector arrow', '\\vec{x}', '\\vec{${}}'],
  ['dot', 'dot, derivative', '\\dot{x}', '\\dot{${}}'],
  ['ddot', 'two dots', '\\ddot{x}', '\\ddot{${}}'],
  ['tilde', 'tilde', '\\tilde{x}', '\\tilde{${}}'],
  ['overline', 'line over', '\\overline{AB}', '\\overline{${}}'],
  ['underline', 'line under', '\\underline{AB}', '\\underline{${}}'],
  ['overbrace', 'brace over', '\\overbrace{a+b}^{n}', '\\overbrace{${}}^{${}}'],
  ['underbrace', 'brace under', '\\underbrace{a+b}_{n}', '\\underbrace{${}}_{${}}'],
  // Functions.
  ...[
    'sin',
    'cos',
    'tan',
    'arcsin',
    'arccos',
    'arctan',
    'sinh',
    'cosh',
    'tanh',
    'log',
    'ln',
    'exp',
    'max',
    'min',
    'sup',
    'inf',
    'det',
    'gcd'
  ].map((name): Entry => [name, 'function']),
  // Dots and the rest.
  ['ldots', 'dots, low'],
  ['cdots', 'dots, centred'],
  ['vdots', 'dots, upright'],
  ['ddots', 'dots, slanted'],
  ['angle', 'angle'],
  ['triangle', 'triangle'],
  ['degree', 'degrees', '90^\\circ', '^\\circ'],
  ['prime', 'prime'],
  ['hbar', 'h-bar'],
  ['ell', 'script l'],
  ['Re', 'real part'],
  ['Im', 'imaginary part'],
  ['quad', 'a wide space', 'a\\quad b'],
  [',', 'a thin space', 'a\\,b'],
  ...GREEK
]

interface LatexCompletion extends Completion {
  // What to typeset beside it.
  tex: string
}

const OPTIONS: LatexCompletion[] = ENTRIES.map(([name, info, example, insert]) => ({
  label: `\\${name}`,
  detail: info,
  type: 'latex',
  // The bracket pairs, \begin blocks and the thin space after plain symbols that
  // match as well (\le is ≤ before it's \left).
  boost: /^(left|begin|,)/.test(name) ? -1 : 0,
  tex: example ?? `\\${name}`,
  apply: insert ? snippet(insert) : `\\${name}`
}))

// Typeset once each, as the list is shown.
const typeset = new Map<string, string>()

function render(completion: Completion): Node | null {
  if (!('tex' in completion)) return null
  const tex = (completion as LatexCompletion).tex
  if (!typeset.has(tex)) {
    typeset.set(tex, katex.renderToString(tex, { throwOnError: false }))
  }
  const element = document.createElement('span')
  element.className = 'cm-completionLatex'
  element.innerHTML = typeset.get(tex)!
  return element
}

function source(context: CompletionContext): CompletionResult | null {
  const typed = context.matchBefore(/\\[a-zA-Z]*$/)
  if (!typed || !inMath(context.state, typed.from)) return null
  // Not the second \ of a "\\" line break.
  if (context.state.sliceDoc(typed.from - 1, typed.from) === '\\') return null
  return { from: typed.from, options: OPTIONS, validFor: /^\\[a-zA-Z]*$/ }
}

export const latexHelp: Extension = [
  markdownLanguage.data.of({ autocomplete: source }),
  // The typeset symbol, in the icon's place at the start of each row.
  autocompletion({ addToOptions: [{ render, position: 20 }] })
]
