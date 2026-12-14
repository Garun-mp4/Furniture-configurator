// Short, damped wooden impacts. One shared audio context, no loop or network.
export type Cue = 'place' | 'undo' | 'move'
export function impact(rate: number, cue: Cue) {
  const place = cue !== 'undo'
  const data = new Float32Array(Math.ceil(rate * (place ? 0.17 : 0.11)))
  const modes = place
    ? [
        [188, 0.085, 35],
        [356, 0.05, 47],
        [778, 0.022, 63],
        [1640, 0.014, 105],
      ]
    : [
        [420, 0.043, 55],
        [685, 0.025, 70],
      ]
  let seed = 73
  for (let i = 0; i < data.length; i++) {
    const t = i / rate
    let sample = 0
    for (const [hz, amp, decay] of modes)
      sample += Math.sin(Math.PI * 2 * hz * t) * amp * Math.exp(-t * decay)
    seed = (seed * 16807) % 2147483647
    sample += (seed / 1073741824 - 1) * 0.012 * Math.exp(-t * 310)
    // A second softer contact after the initial tap gives the impact body.
    if (place && t > 0.024) {
      const dt = t - 0.024
      sample += 0.025 * Math.sin(Math.PI * 2 * 236 * dt) * Math.exp(-dt * 44)
    }
    data[i] =
      (cue === 'move' ? 0.52 : 1) *
      sample *
      Math.min(1, t / 0.002) *
      Math.min(1, (data.length - 1 - i) / (rate * 0.015))
  }
  return data
}
let context: AudioContext | undefined
const buffers = new Map<Cue, AudioBuffer>()
export function playCue(cue: Cue) {
  if (typeof AudioContext === 'undefined' || document.hidden) return
  try {
    const audio = (context ??= new AudioContext())
    if (audio.state === 'suspended') void audio.resume().catch(() => {})
    let buffer = buffers.get(cue)
    if (!buffer) {
      const samples = impact(audio.sampleRate, cue)
      buffer = audio.createBuffer(1, samples.length, audio.sampleRate)
      buffer.copyToChannel(samples, 0)
      buffers.set(cue, buffer)
    }
    const source = audio.createBufferSource()
    source.buffer = buffer
    source.connect(audio.destination)
    source.start()
  } catch {
    /* Audio may be disabled in an embedded browser. */
  }
}
