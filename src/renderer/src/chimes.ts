// The focus timer's chimes, made here with Web Audio rather than played from
// files. Each has two ways of going: 'down' when a focus session ends (time to
// rest) and 'up' when a break does (back to it).

export type ChimeId = 'bell' | 'knock' | 'windbell' | 'bowl' | 'blip'
export type Direction = 'up' | 'down'

export const CHIMES: { id: ChimeId; name: string }[] = [
  { id: 'bell', name: 'Bell' },
  { id: 'knock', name: 'Wood knock' },
  { id: 'windbell', name: 'Wind bell' },
  { id: 'bowl', name: 'Singing bowl' },
  { id: 'blip', name: 'Arcade blip' }
]

export const isChime = (id: unknown): id is ChimeId => CHIMES.some((chime) => chime.id === id)

let audio: AudioContext | null = null

// Audio can only start from something you did, so it's readied then (Start).
export function warmUpSound(): void {
  try {
    audio ??= new AudioContext()
    if (audio.state === 'suspended') audio.resume().catch(() => {})
  } catch {
    // No sound, then.
  }
}

export function play(id: ChimeId, direction: Direction): void {
  warmUpSound()
  if (!audio) return
  const out = audio.createGain()
  out.gain.value = 0.35
  out.connect(audio.destination)
  SOUNDS[id](audio, out, audio.currentTime + 0.02, direction)
}

type Sound = (audio: AudioContext, out: AudioNode, at: number, direction: Direction) => void

// A tone struck at `at`: up to `loudness` over `attack` seconds, then dying away
// over `decay`.
function strike(
  audio: AudioContext,
  out: AudioNode,
  frequency: number,
  loudness: number,
  at: number,
  decay: number,
  attack = 0.008
): OscillatorNode {
  const tone = audio.createOscillator()
  const level = audio.createGain()
  tone.frequency.value = frequency
  level.gain.setValueAtTime(0, at)
  level.gain.linearRampToValueAtTime(loudness, at + attack)
  level.gain.exponentialRampToValueAtTime(0.0001, at + decay)
  tone.connect(level).connect(out)
  tone.start(at)
  tone.stop(at + decay + 0.05)
  return tone
}

// The bell: two soft notes, each a few overtones dying away.
const bell: Sound = (audio, out, at, direction) => {
  const notes = direction === 'down' ? [987.77, 659.25] : [659.25, 987.77]
  notes.forEach((frequency, index) => {
    for (const [ratio, loudness, decay] of [
      [1, 0.6, 1.8],
      [2.76, 0.18, 0.9],
      [5.4, 0.07, 0.5]
    ]) {
      strike(audio, out, frequency * ratio, loudness, at + index * 0.3, decay)
    }
  })
}

// A short burst of noise, for the tap at the start of a knock.
function noise(audio: AudioContext): AudioBuffer {
  const buffer = audio.createBuffer(1, Math.round(audio.sampleRate * 0.05), audio.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  return buffer
}

// Knock knock, on a wooden door: each knock a tap (filtered noise) and the wood's
// hollow ring, low and quickly gone, its pitch falling a little as it dies. The
// second knock's a touch lower (down) or higher (up).
const knock: Sound = (audio, out, at, direction) => {
  const second = direction === 'down' ? 0.94 : 1.08
  ;[
    [at, 0.8, 1],
    [at + 0.2, 0.7, second]
  ].forEach(([when, loudness, pitch]) => {
    const tap = audio.createBufferSource()
    tap.buffer = noise(audio)
    const filter = audio.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = 1800 * pitch
    filter.Q.value = 1.2
    const level = audio.createGain()
    level.gain.setValueAtTime(0.9 * loudness, when)
    level.gain.exponentialRampToValueAtTime(0.0001, when + 0.035)
    tap.connect(filter).connect(level).connect(out)
    tap.start(when)
    for (const [ratio, part, decay] of [
      [1, 0.9, 0.16],
      [2.4, 0.35, 0.08],
      [4.1, 0.12, 0.05]
    ]) {
      const tone = strike(audio, out, 210 * pitch * ratio, part * loudness, when, decay, 0.002)
      tone.frequency.setValueAtTime(210 * pitch * ratio * 1.06, when)
      tone.frequency.exponentialRampToValueAtTime(210 * pitch * ratio, when + 0.05)
    }
  })
}

// A wind bell (fūrin): a small glass bell, its clapper swung by the breeze, so
// it rings a few times, unevenly, high and clear.
const windbell: Sound = (audio, out, at, direction) => {
  const base = direction === 'down' ? 2093 : 2349
  ;[
    [0, 0.5],
    [0.16, 0.3],
    [0.5, 0.42],
    [0.95, 0.2]
  ].forEach(([after, loudness]) => {
    for (const [ratio, part, decay] of [
      [1, 1, 1.6],
      [2.32, 0.35, 0.7],
      [4.25, 0.15, 0.35]
    ]) {
      strike(audio, out, base * ratio, loudness * part * 1.2, at + after, decay, 0.003)
    }
  })
}

// A singing bowl (rin), struck: a deep shimmering hum, slowly dying, its
// partials each a pair a hair apart so they beat. Struck once to rest (down),
// twice to go again (up).
const bowl: Sound = (audio, out, at, direction) => {
  const strikes = direction === 'down' ? [0] : [0, 0.9]
  for (const after of strikes) {
    for (const [ratio, part, decay] of [
      [1, 0.55, 4.5],
      [2.71, 0.25, 3],
      [5.2, 0.08, 1.6]
    ]) {
      for (const detune of [1, 1.0035]) {
        const loudness = (part * 0.5) / strikes.length ** 0.5
        strike(audio, out, 528 * ratio * detune, loudness, at + after, decay, 0.012)
      }
    }
  }
}

// An arcade blip: a quick run of square-wave notes, softened a little, down the
// scale to rest (down) and up it, with a high one on the end, to go again (up).
const blip: Sound = (audio, out, at, direction) => {
  const notes =
    direction === 'down' ? [1318.51, 987.77, 659.25] : [659.25, 987.77, 1318.51, 1975.53]
  const soften = audio.createBiquadFilter()
  soften.type = 'lowpass'
  soften.frequency.value = 3200
  soften.connect(out)
  notes.forEach((frequency, index) => {
    const tone = strike(audio, soften, frequency, 0.22, at + index * 0.085, 0.16, 0.003)
    tone.type = 'square'
  })
}

const SOUNDS: Record<ChimeId, Sound> = { bell, knock, windbell, bowl, blip }
