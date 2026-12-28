const clampLevel = (level: number) => Math.min(1, Math.max(0, level))

/** Recorded horns: a tap of H, holding H (horn with the driver shouting), NPC vehicles and the railway crossing. */
const SAMPLE_URLS = {
  playerHorn: '/audio/horns/player.mp3',
  playerDialogue: '/audio/horns/player-dialogue.mp3',
  npcBus: '/audio/horns/npc-bus.mp3',
  car: '/audio/horns/car.mp3',
  train: '/audio/horns/train.mp3',
} as const
export type SampleName = keyof typeof SAMPLE_URLS

interface PlayingSample {
  source: AudioBufferSourceNode
  gain: GainNode
}

/** Tiny WebAudio synth: horns, rickshaw bells, crashes and an engine drone. */
export class GameAudio {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private engineOsc: OscillatorNode | null = null
  private engineGain: GainNode | null = null
  private noise: AudioBuffer | null = null
  private skidGain: GainNode | null = null
  private rainGain: GainNode | null = null
  private sirenGain: GainNode | null = null
  private samples = new Map<SampleName, AudioBuffer>()
  private samplesRequested = false
  private nextBusHorn = 0
  private channels = new Map<string, PlayingSample>()
  muted = false

  unlock() {
    if (typeof window === 'undefined') return
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return
      const ctx = new Ctor()
      const master = ctx.createGain()
      master.gain.value = this.muted ? 0 : 0.55
      master.connect(ctx.destination)

      const osc = ctx.createOscillator()
      osc.type = 'sawtooth'
      osc.frequency.value = 45
      const filter = ctx.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = 380
      const gain = ctx.createGain()
      gain.gain.value = 0
      osc.connect(filter).connect(gain).connect(master)
      osc.start()

      const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
      const data = noise.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1

      const skid = ctx.createBufferSource()
      skid.buffer = noise
      skid.loop = true
      const skidFilter = ctx.createBiquadFilter()
      skidFilter.type = 'bandpass'
      skidFilter.frequency.value = 1700
      skidFilter.Q.value = 6
      const skidGain = ctx.createGain()
      skidGain.gain.value = 0
      skid.connect(skidFilter).connect(skidGain).connect(master)
      skid.start()
      this.skidGain = skidGain

      const rain = ctx.createBufferSource()
      rain.buffer = noise
      rain.loop = true
      rain.playbackRate.value = 0.83
      const rainFilter = ctx.createBiquadFilter()
      rainFilter.type = 'lowpass'
      rainFilter.frequency.value = 2600
      const rainGain = ctx.createGain()
      rainGain.gain.value = 0
      rain.connect(rainFilter).connect(rainGain).connect(master)
      rain.start()
      this.rainGain = rainGain

      this.ctx = ctx
      this.master = master
      this.engineOsc = osc
      this.engineGain = gain
      this.noise = noise
      this.loadSamples(ctx)
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
  }

  private loadSamples(ctx: AudioContext) {
    if (this.samplesRequested) return
    this.samplesRequested = true
    for (const [name, url] of Object.entries(SAMPLE_URLS) as [SampleName, string][]) {
      fetch(url)
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          return res.arrayBuffer()
        })
        .then((data) => ctx.decodeAudioData(data))
        .then((buffer) => this.samples.set(name, buffer))
        .catch((err) => console.warn(`[v0] Could not load horn sample ${name}:`, err))
    }
  }

  hasSample(name: SampleName) {
    return this.samples.has(name)
  }

  /**
   * Play a recorded sample. With a channel, only one sound plays on it at a time:
   * `restart` cuts the previous one off, otherwise the call is ignored while it plays.
   */
  playSample(name: SampleName, volume = 1, channel?: string, restart = true, destination?: AudioNode) {
    const { ctx, master } = this
    const buffer = this.samples.get(name)
    if (!ctx || !master || !buffer) return false
    if (channel && this.channels.has(channel)) {
      if (!restart) return true
      this.stopChannel(channel, 0.03)
    }
    const source = ctx.createBufferSource()
    source.buffer = buffer
    const gain = ctx.createGain()
    gain.gain.value = clampLevel(volume)
    source.connect(gain).connect(destination ?? master)
    if (name === 'npcBus') {
      const end = ctx.currentTime + Math.min(2, buffer.duration)
      gain.gain.setValueAtTime(gain.gain.value, Math.max(ctx.currentTime, end - .12))
      gain.gain.linearRampToValueAtTime(0, end)
      source.start(ctx.currentTime, 0, 2)
    } else source.start()
    if (channel) {
      const playing = { source, gain }
      this.channels.set(channel, playing)
      source.onended = () => {
        if (this.channels.get(channel) === playing) this.channels.delete(channel)
      }
    }
    return true
  }

  isPlaying(channel: string) {
    return this.channels.has(channel)
  }

  stopChannel(channel: string, fade = 0.12) {
    const playing = this.channels.get(channel)
    if (!playing || !this.ctx) return
    this.channels.delete(channel)
    const t = this.ctx.currentTime
    playing.gain.gain.setTargetAtTime(0, t, fade / 3)
    playing.source.stop(t + fade)
  }

  private tone(
    freq: number,
    start: number,
    duration: number,
    type: OscillatorType,
    level: number,
    opts: { dest?: AudioNode; cutoff?: number; band?: number; bendTo?: number; attack?: number } = {},
  ) {
    const { ctx, master } = this
    if (!ctx || !master) return
    const osc = ctx.createOscillator()
    osc.type = type
    osc.frequency.setValueAtTime(freq, start)
    if (opts.bendTo) osc.frequency.exponentialRampToValueAtTime(opts.bendTo, start + duration)
    const gain = ctx.createGain()
    const attack = opts.attack ?? 0.015
    gain.gain.setValueAtTime(0, start)
    gain.gain.linearRampToValueAtTime(level, start + attack)
    gain.gain.setValueAtTime(level, start + Math.max(attack, duration * 0.7))
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
    const filter = ctx.createBiquadFilter()
    if (opts.band) {
      filter.type = 'bandpass'
      filter.frequency.value = opts.band
      filter.Q.value = 2.2
    } else {
      filter.type = 'lowpass'
      filter.frequency.value = opts.cutoff ?? 2400
    }
    osc.connect(filter).connect(gain).connect(opts.dest ?? master)
    osc.start(start)
    osc.stop(start + duration + 0.05)
  }

  /** A stereo panner feeding the master bus, so horns come from where the vehicle is. */
  private panner(pan: number) {
    const { ctx, master } = this
    if (!ctx || !master) return undefined
    if (!ctx.createStereoPanner) return master
    const node = ctx.createStereoPanner()
    node.pan.value = Math.max(-1, Math.min(1, pan))
    node.connect(master)
    setTimeout(() => node.disconnect(), 3000)
    return node
  }

  horn(distant = false) {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    const level = distant ? 0.025 : 0.11
    const freqs = distant ? [330 + Math.random() * 80, 415] : [440, 554]
    for (const f of freqs) this.tone(f, t, distant ? 0.22 : 0.32, 'square', level)
    if (!distant) for (const f of freqs) this.tone(f, t + 0.38, 0.2, 'square', level)
  }

  /**
   * Each vehicle type has its own horn, picked at random from a few real Dhaka patterns;
   * volume falls off with distance and `pan` places it left or right of the bus.
   */
  vehicleHorn(kind: 'rickshaw' | 'cng' | 'car' | 'bike' | 'bus' | 'police', volume: number, pan = 0) {
    if (!this.ctx || volume <= 0.01) return
    if (kind === 'bus') {
      if (this.ctx.currentTime < this.nextBusHorn) return
      this.nextBusHorn = this.ctx.currentTime + 2.6
    }
    const v = Math.min(1, volume)
    const dest = this.panner(pan)
    const t = this.ctx.currentTime + Math.random() * 0.04
    const r = Math.random()
    if (kind === 'rickshaw') {
      // kring-kring: a thumb bell flicked a few times
      const rings = 2 + Math.floor(Math.random() * 3)
      const f = 1850 + Math.random() * 400
      for (let i = 0; i < rings; i++) {
        this.tone(f, t + i * 0.11, 0.16, 'sine', 0.07 * v, { dest })
        this.tone(f * 1.51, t + i * 0.11, 0.1, 'sine', 0.025 * v, { dest })
      }
    } else if (kind === 'police') {
      this.whoop(v, dest)
    } else if (kind === 'bike') {
      // high, thin "pip-pip-pip", or one long angry peeeep
      const f = 1050 + Math.random() * 250
      if (r < 0.3) {
        this.tone(f, t, 0.55, 'square', 0.05 * v, { dest, cutoff: 3200 })
      } else {
        const beeps = 2 + Math.floor(Math.random() * 3)
        for (let i = 0; i < beeps; i++) this.tone(f, t + i * 0.12, 0.08, 'square', 0.05 * v, { dest, cutoff: 3200 })
      }
    } else if (kind === 'cng') {
      // nasal, buzzy "pyaa-pyaa" of a two-stroke autorickshaw
      const f = 560 + Math.random() * 120
      const n = r < 0.5 ? 2 : 3
      for (let i = 0; i < n; i++) {
        this.tone(f, t + i * 0.19, 0.15, 'sawtooth', 0.09 * v, { dest, band: 1300, bendTo: f * 0.86 })
        this.tone(f * 1.02, t + i * 0.19, 0.15, 'sawtooth', 0.05 * v, { dest, band: 1300 })
      }
    } else if (kind === 'car') {
      if (this.playSample('car', v, 'car', false, dest)) return
      // Synth fallback while the recording loads.
      const [a, b] = r < 0.5 ? [415, 523] : [370, 466]
      if (Math.random() < 0.35) {
        this.tone(a, t, 0.75, 'square', 0.055 * v, { dest, cutoff: 1800 })
        this.tone(b, t, 0.75, 'square', 0.055 * v, { dest, cutoff: 1800 })
      } else {
        for (const d of [0, 0.22]) {
          this.tone(a, t + d, 0.16, 'square', 0.055 * v, { dest, cutoff: 1800 })
          this.tone(b, t + d, 0.16, 'square', 0.055 * v, { dest, cutoff: 1800 })
        }
      }
    } else if (r < 0.3) {
      // the musical "pa-pa-pa-paaa" horn the private buses are famous for
      const notes = Math.random() < 0.5 ? [523, 659, 784, 1047] : [784, 659, 523, 659, 784]
      notes.forEach((f, i) => {
        const last = i === notes.length - 1
        this.tone(f, t + i * 0.14, last ? 0.42 : 0.12, 'sawtooth', 0.05 * v, { dest, cutoff: 2600 })
      })
    } else if (r < 0.6 || !this.playSample('npcBus', 0.85 * v, 'npcBus', false)) {
      // deep air horn chord
      for (const f of [196, 247, 294]) this.tone(f, t, 0.8, 'sawtooth', 0.06 * v, { dest, cutoff: 1500 })
    }
  }

  /** The recording includes the passing train. Ignore the second cue while it plays. */
  trainHorn(volume = 1) {
    if (!this.ctx || this.playSample('train', .82 * volume, 'train', false)) return
    const t = this.ctx.currentTime
    const v = Math.min(1, volume)
    for (const [d, len] of [[0, 1.3], [1.5, 0.9]]) {
      for (const f of [277, 330, 415]) {
        this.tone(f, t + d, len, 'sawtooth', 0.075 * v, { cutoff: 1400, attack: 0.08 })
      }
      this.tone(139, t + d, len, 'sine', 0.12 * v, { attack: 0.08 })
    }
  }

  /** The level-crossing bell: a single clang, played over and over while the gates are shut. */
  crossingBell(volume = 1) {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    const v = Math.min(1, volume)
    this.tone(1480, t, 0.32, 'triangle', 0.08 * v)
    this.tone(2220, t, 0.18, 'sine', 0.03 * v)
  }

  /** Splintering wooden boom gate. */
  gateSmash() {
    this.crash()
    this.scrape(1)
    if (!this.ctx) return
    const t = this.ctx.currentTime
    this.tone(320, t, 0.12, 'square', 0.12, { cutoff: 1200, bendTo: 120 })
  }

  /** Huge blast with a long rumbling tail, for the train hitting the bus. */
  explosion() {
    const { ctx, master, noise } = this
    if (!ctx || !master || !noise) return
    const t = ctx.currentTime
    const src = ctx.createBufferSource()
    src.buffer = noise
    src.loop = true
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(4000, t)
    filter.frequency.exponentialRampToValueAtTime(160, t + 2.4)
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0, t)
    gain.gain.linearRampToValueAtTime(1.1, t + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.001, t + 3)
    src.connect(filter).connect(gain).connect(master)
    src.start(t)
    src.stop(t + 3.1)
    this.tone(55, t, 1.4, 'sine', 0.6, { bendTo: 28 })
    this.tone(90, t, 0.6, 'sine', 0.4, { bendTo: 40 })
    for (let i = 0; i < 6; i++) this.thudAt(t + 0.3 + Math.random() * 1.6)
  }

  private thudAt(start: number) {
    this.tone(70 + Math.random() * 60, start, 0.2, 'sine', 0.18)
  }

  /** Short rising police "whoop", for a patrol pickup clearing its way. */
  whoop(volume = 1, dest?: AudioNode) {
    const { ctx, master } = this
    if (!ctx || !master) return
    const t = ctx.currentTime
    const osc = ctx.createOscillator()
    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(500, t)
    osc.frequency.exponentialRampToValueAtTime(1500, t + 0.35)
    osc.frequency.exponentialRampToValueAtTime(700, t + 0.55)
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 2600
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0, t)
    gain.gain.linearRampToValueAtTime(0.07 * volume, t + 0.03)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.6)
    osc.connect(filter).connect(gain).connect(dest ?? master)
    osc.start(t)
    osc.stop(t + 0.65)
  }

  /** Wailing siren for the chasing police pickup; level follows how close it is. */
  setSiren(level: number) {
    const { ctx, master } = this
    if (!ctx || !master) return
    if (!this.sirenGain && level > 0) {
      const osc = ctx.createOscillator()
      osc.type = 'sawtooth'
      osc.frequency.value = 950
      const lfo = ctx.createOscillator()
      lfo.type = 'triangle'
      lfo.frequency.value = 0.55
      const depth = ctx.createGain()
      depth.gain.value = 380
      lfo.connect(depth).connect(osc.frequency)
      const filter = ctx.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = 2200
      const gain = ctx.createGain()
      gain.gain.value = 0
      osc.connect(filter).connect(gain).connect(master)
      osc.start()
      lfo.start()
      this.sirenGain = gain
    }
    this.sirenGain?.gain.setTargetAtTime(clampLevel(level) * 0.075, ctx.currentTime, 0.15)
  }

  /** Continuous tyre squeal while the hard brake locks the wheels. */
  /** Steady hiss of rain on the roof, 0..1. */
  setRain(level: number) {
    const { ctx, rainGain } = this
    if (!ctx || !rainGain) return
    rainGain.gain.setTargetAtTime(clampLevel(level) * 0.22, ctx.currentTime, 0.4)
  }

  setSkid(level: number) {
    const { ctx, skidGain } = this
    if (!ctx || !skidGain) return
    skidGain.gain.setTargetAtTime(Math.min(1, level) * 0.16, ctx.currentTime, 0.05)
  }

  bell() {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    this.tone(1900, t, 0.18, 'sine', 0.06)
    this.tone(1900, t + 0.13, 0.25, 'sine', 0.05)
  }

  coin() {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    this.tone(988, t, 0.08, 'triangle', 0.12)
    this.tone(1319, t + 0.07, 0.16, 'triangle', 0.12)
  }

  crash() {
    const { ctx, master, noise } = this
    if (!ctx || !master || !noise) return
    const t = ctx.currentTime
    const src = ctx.createBufferSource()
    src.buffer = noise
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 900
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0.6, t)
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.4)
    src.connect(filter).connect(gain).connect(master)
    src.start(t)
    src.stop(t + 0.45)
    this.tone(70, t, 0.25, 'sine', 0.35)
  }

  /** Metal grinding against concrete or another vehicle. */
  scrape(level = 1) {
    const { ctx, master, noise } = this
    if (!ctx || !master || !noise) return
    const t = ctx.currentTime
    const src = ctx.createBufferSource()
    src.buffer = noise
    src.playbackRate.value = 0.6 + Math.random() * 0.3
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = 2200 + Math.random() * 1200
    filter.Q.value = 3
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0, t)
    gain.gain.linearRampToValueAtTime(0.22 * level, t + 0.03)
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3)
    src.connect(filter).connect(gain).connect(master)
    src.start(t)
    src.stop(t + 0.35)
  }

  /** Soft body bump, for pedestrians. */
  thud() {
    const { ctx } = this
    if (!ctx) return
    const t = ctx.currentTime
    this.tone(110, t, 0.12, 'sine', 0.35)
    this.tone(70, t + 0.02, 0.18, 'sine', 0.25)
  }

  setEngine(ratio: number, active: boolean) {
    const { ctx, engineOsc, engineGain } = this
    if (!ctx || !engineOsc || !engineGain) return
    engineOsc.frequency.setTargetAtTime(42 + ratio * 85, ctx.currentTime, 0.1)
    engineGain.gain.setTargetAtTime(active ? 0.05 + ratio * 0.06 : 0, ctx.currentTime, 0.2)
  }

  setMuted(muted: boolean) {
    this.muted = muted
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : 0.55, this.ctx.currentTime, 0.05)
  }

  dispose() {
    void this.ctx?.close()
    this.ctx = null
  }
}
