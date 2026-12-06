import * as THREE from 'three'
import { Atmosphere, type AtmosphereEvent } from './atmosphere'
import { GameAudio } from './audio'
import type { BusModelId } from './bus-catalog'
import { BusFleet } from './bus-fleet'
import { BusStop } from './bus-stop'
import {
  clamp,
  damp,
  FARE,
  KERB_LANE_X,
  KILLS_FOR_CHASE,
  MEDIAN_HALF_WIDTH,
  NEAR_MISS_REWARD,
  normalizeAngle,
  PED_KILL_PENALTY,
  PEDESTRIAN_PENALTY,
  pick,
  rand,
  randInt,
  RIDER_FALL_PENALTY,
  RIDER_KILL_PENALTY,
  ROAD_HALF_WIDTH,
  STOPS,
  UTURN_INTERVAL,
} from './constants'
import { Explosion } from './explosion'
import { type DeckPlayer, FlyoverTraffic } from './flyover-traffic'
import { createMaterials, type GameMaterials } from './materials'
import { createModelLibrary, type ModelLibrary } from './models'
import { type PedEvent, Pedestrians } from './pedestrians'
import { type BusInput, PlayerBus } from './player-bus'
import { PoliceChaser, PoliceKit } from './police'
import { type CrossingEvent, pickGatemanLine, RailCrossing } from './rail-crossing'
import { Traffic, type TrafficEvent } from './traffic'
import { SpeechBubbles } from './voice'
import {
  CHASE_CAUGHT_LINE,
  POLICE_CHASE_LINES,
  HARD_BRAKE_LINE,
  NPC_HORN_LINES,
  PED_BUMP_LINES,
  PED_HIT_LINES,
  PED_NEAR_MISS_LINES,
  RIDER_BANG_LINES,
  RIDER_FALL_LINES,
  RIDER_KILLED_LINES,
  VEHICLE_VOICES,
} from './voice-lines'
import { DECK_HALF, deckHeight, RAMP_WALL_X, World } from './world'

/**
 * The player's bus as seen by one of the game systems. While the bus is up on the flyover,
 * the ground systems (traffic, pedestrians, police, the railgate) get a ghost far off to the
 * side, so nothing down on the road can touch it.
 */
class BusView implements DeckPlayer {
  constructor(
    private bus: () => PlayerBus,
    private elevated: () => boolean,
    private ghostWhenElevated: boolean,
  ) {}

  private get ghost() {
    return this.ghostWhenElevated && this.elevated()
  }

  get x() {
    const b = this.bus()
    return this.ghost ? b.x + (b.x > 0 ? 1000 : -1000) : b.x
  }
  get z() {
    return this.bus().z
  }
  get yaw() {
    return this.bus().yaw
  }
  get speed() {
    return this.bus().speed
  }
  get vx() {
    return this.bus().vx
  }
  get vz() {
    return this.bus().vz
  }
  get halfW() {
    return this.bus().halfW
  }
  get halfL() {
    return this.bus().halfL
  }
  get onFlyover() {
    return this.elevated()
  }
  applyImpulse(dvx: number, dSpeed: number, yawKick: number) {
    if (!this.ghost) this.bus().applyImpulse(dvx, dSpeed, yawKick)
  }
  nudge(dx: number, dz: number) {
    if (!this.ghost) this.bus().nudge(dx, dz)
  }
}

export type GameStatus = 'ready' | 'playing' | 'paused' | 'over'
export type ToastTone = 'good' | 'bad' | 'info'
export type EndReason = 'wrecked' | 'arrested' | 'train'
export type CameraMode = 'chase' | 'close' | 'cockpit'

const CHASE_DURATION = 30
/** Every extra kill during a chase keeps the police on you for longer. */
const CHASE_EXTENSION = 10
const ESCAPE_REWARD = 100
/** How long H must be held before the driver starts shouting along with the horn. */
const HORN_HOLD_DELAY = 0.35
/** Seconds of fire and smoke after a train hit before the game-over screen. */
const BLAST_DURATION = 2.8
const TRAIN_HIT_LINE = { bn: 'আল্লাহ! ট্রেন!', roman: 'Allah! Train!' }

const CAMERA_ORDER: CameraMode[] = ['chase', 'close', 'cockpit']
const CAMERA_LABELS: Record<CameraMode, string> = {
  chase: 'Chase cam',
  close: 'Close chase cam',
  cockpit: "Driver's seat",
}
const NO_INPUT = { up: false, down: false, left: false, right: false, brake: false }

export interface GameSnapshot {
  status: GameStatus
  taka: number
  health: number
  /** 0..1, how close the police are to being called (kills / kills needed). */
  heat: number
  kills: number
  killsForChase: number
  busModel: BusModelId
  /** Seconds left to survive the police chase, or null when nobody is chasing. */
  chaseTimeLeft: number | null
  /** 0..1, how close the police are to pulling you over. */
  catchProgress: number
  policeDistance: number | null
  policeEscapes: number
  speedKmh: number
  passengers: number
  stopsServed: number
  nextStop: { en: string; bn: string; distance: number }
  distanceKm: number
  nearMisses: number
  crashes: number
  muted: boolean
  endReason: EndReason | null
  cameraMode: CameraMode
  /** Metres to the next U-turn opening ahead, or null when none is close. */
  uturnDistance: number | null
  wrongWay: boolean
  hardBraking: boolean
  /** The level crossing ahead, when it is close enough to matter. */
  railCrossing: { distance: number; closed: boolean } | null
  /** Driving up on the elevated flyover. */
  onFlyover: boolean
  /** Metres to the next flyover on-ramp ahead, when one is coming up. */
  flyoverAhead: number | null
}

export interface GameCallbacks {
  onSnapshot: (snapshot: GameSnapshot) => void
  onToast: (text: string, tone: ToastTone) => void
}

export type InputKey = keyof BusInput

const KEY_MAP: Record<string, InputKey> = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  Space: 'brake',
}

export class DhakaBusGame {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera: THREE.PerspectiveCamera
  private sun: THREE.DirectionalLight
  private hemi: THREE.HemisphereLight
  /** The player's headlights, only switched on after dark. */
  private headlight = new THREE.SpotLight('#fff0c8', 0, 90, 0.62, 0.55, 1)
  private atmosphere: Atmosphere
  private flyoverTraffic: FlyoverTraffic
  private mats: GameMaterials
  private lib: ModelLibrary
  private world: World
  private traffic: Traffic
  private bus: PlayerBus
  private stop: BusStop
  private peds: Pedestrians
  private bubbles: SpeechBubbles
  private policeKit: PoliceKit
  private fleet: BusFleet
  private crossing: RailCrossing
  private explosion = new Explosion()
  /** Up on the flyover deck (or on one of its ramps). */
  private onFlyover = false
  /** What ground systems see of the bus: a ghost while it is up on the flyover. */
  private groundBus = new BusView(() => this.bus, () => this.onFlyover, true)
  private deckBus = new BusView(() => this.bus, () => this.onFlyover, false)
  private blastTimer = 0
  private blastRollDir = 1
  private gateToastTimer = 0
  private honkTimer = 1
  private busModel: BusModelId = 'classic'
  /** Two patrol pickups come after you, one on each side. */
  private chasers: PoliceChaser[]
  private kills = 0
  private hornHeld = false
  private hornHoldTime = 0
  private chaseTimer = 0
  private catchMeter = 0
  private policeLineTimer = 0
  private playTime = 0
  private audio = new GameAudio()
  private scrapeTimer = 0
  private kerbToastTimer = 0
  private kerbDamage = 0
  private input: BusInput = { ...NO_INPUT }
  private cameraMode: CameraMode = 'chase'
  private camYaw = 0
  /** Flips with the world so shadows don't jump when the road is switched. */
  private sunSign = 1
  private driveTimer = 0
  private wrongWay = false
  private wrongWayToastTimer = 0
  private npcHornCooldown = 0
  private brakeLineTimer = 0
  private eye = new THREE.Vector3()
  private eyeLook = new THREE.Vector3()
  private status: GameStatus = 'ready'
  private endReason: EndReason | null = null
  private stats = this.freshStats()
  private stopIndex = randInt(0, STOPS.length - 1)
  private hints = { slow: false, lane: false }
  private boardTimer = 0
  private startZ = 0
  private shake = 0
  private snapshotTimer = 0
  private ambientTimer = 3
  private bellTimer = 0
  private hornCooldown = 0
  private camPos = new THREE.Vector3(0, 6, 14)
  private camLook = new THREE.Vector3(0, 1.8, -14)
  private tmp = new THREE.Vector3()
  private timer = new THREE.Timer()
  private resizeObserver: ResizeObserver

  constructor(
    private container: HTMLElement,
    private callbacks: GameCallbacks,
    private font: string,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.domElement.style.display = 'block'
    this.renderer.domElement.setAttribute('aria-label', 'Dhaka Bus Rush 3D game view')
    container.appendChild(this.renderer.domElement)

    const haze = new THREE.Color('#e6c9a8')
    this.scene.background = haze.clone()
    const fog = new THREE.Fog(haze, 55, 230)
    this.scene.fog = fog

    this.camera = new THREE.PerspectiveCamera(60, 1, 0.5, 400)

    this.hemi = new THREE.HemisphereLight('#fff1d6', '#6b5a45', 1.7)
    this.scene.add(this.hemi)
    this.sun = new THREE.DirectionalLight('#ffdcaa', 2.4)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    const sc = this.sun.shadow.camera
    sc.left = -45
    sc.right = 45
    sc.top = 45
    sc.bottom = -45
    sc.near = 1
    sc.far = 160
    this.sun.shadow.bias = -0.0006
    this.sun.shadow.normalBias = 0.03
    this.scene.add(this.sun, this.sun.target)

    this.mats = createMaterials(font)
    this.lib = createModelLibrary()
    this.world = new World(this.mats, this.lib)
    this.policeKit = new PoliceKit(font)
    this.fleet = new BusFleet(font)
    this.traffic = new Traffic(this.lib, this.mats.vertex, this.policeKit, this.fleet)
    this.traffic.innerAt = (z) => this.world.groundInner(z)
    this.chasers = [0, 1].map(() => new PoliceChaser(this.lib.police[0], this.mats.vertex, this.policeKit))
    this.bus = new PlayerBus(this.lib, this.mats, this.fleet, font, this.busModel)
    this.stop = new BusStop(this.lib, this.mats, font)
    this.peds = new Pedestrians(this.lib, this.mats)
    this.bubbles = new SpeechBubbles(font)
    this.crossing = new RailCrossing(this.mats, font)
    this.flyoverTraffic = new FlyoverTraffic(this.lib, this.mats.vertex, this.fleet)
    this.atmosphere = new Atmosphere(this.scene, fog, this.hemi, this.sun, this.mats)
    this.scene.add(
      this.crossing.group,
      this.explosion.group,
      this.world.group,
      this.traffic.group,
      ...this.chasers.map((c) => c.root),
      this.peds.group,
      this.bus.group,
      this.bus.effects,
      this.stop.group,
      this.bubbles.group,
      this.flyoverTraffic.group,
      this.atmosphere.rainMesh,
      this.headlight,
      this.headlight.target,
    )

    this.traffic.reset(this.bus.z)
    this.placeNextStop(this.bus.z - 140)
    this.placeCrossing(this.bus.z - 330)
    this.bus.update(0, this.input, false)
    this.camPos.set(this.bus.x * 0.7, 6.2, this.bus.z + 13.5)

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)
    this.resize()

    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('blur', this.onBlur)
    document.addEventListener('visibilitychange', this.onVisibility)

    this.renderer.setAnimationLoop(this.tick)
    this.emit()
  }

  start() {
    this.audio.unlock()
    this.stats = this.freshStats()
    this.endReason = null
    this.bus.reset()
    this.onFlyover = false
    this.updateFlyover()
    this.startZ = this.bus.z
    this.traffic.reset(this.bus.z)
    this.peds.reset()
    this.kerbDamage = 0
    this.driveTimer = 0
    this.wrongWay = false
    this.camYaw = 0
    this.playTime = 0
    this.kills = 0
    this.chaseTimer = 0
    this.catchMeter = 0
    for (const c of this.chasers) c.despawn()
    this.hornHeld = false
    this.audio.setSiren(0)
    this.blastTimer = 0
    this.explosion.clear()
    this.atmosphere.reset()
    this.placeNextStop(this.bus.z - 140)
    this.placeCrossing(this.bus.z - rand(320, 420))
    this.status = 'playing'
    this.callbacks.onToast('Pick up passengers at the yellow bays. Keep the bus in one piece!', 'info')
    this.emit()
  }

  /** Swap the player's bus model. Only allowed from the menus, not mid-run. */
  selectBus(id: BusModelId) {
    if (this.status === 'playing' || this.status === 'paused' || id === this.busModel) return
    this.busModel = id
    const { z } = this.bus
    this.scene.remove(this.bus.group, this.bus.effects)
    this.bus.dispose()
    this.bus = new PlayerBus(this.lib, this.mats, this.fleet, this.font, id)
    this.bus.z = z
    this.bus.setCockpit(this.cameraMode === 'cockpit')
    this.bus.update(0, this.input, false)
    this.scene.add(this.bus.group, this.bus.effects)
    this.emit()
  }

  togglePause() {
    if (this.status === 'playing') {
      this.status = 'paused'
      this.audio.setSiren(0)
    } else if (this.status === 'paused') {
      this.status = 'playing'
      this.audio.unlock()
    }
    this.emit()
  }

  toggleMute() {
    this.audio.setMuted(!this.audio.muted)
    this.emit()
  }

  setInput(key: InputKey, pressed: boolean) {
    this.input[key] = pressed
  }

  cycleCamera() {
    const next = CAMERA_ORDER[(CAMERA_ORDER.indexOf(this.cameraMode) + 1) % CAMERA_ORDER.length]
    this.cameraMode = next
    this.bus.setCockpit(next === 'cockpit')
    this.applyLens()
    if (this.status === 'playing') this.callbacks.onToast(`Camera: ${CAMERA_LABELS[next]}`, 'info')
    this.emit()
  }

  /** Tap H for the horn; keep holding it and the driver shouts out of the window too. */
  hornDown() {
    if (this.hornHeld) return
    this.hornHeld = true
    this.hornHoldTime = 0
    this.honk()
  }

  hornUp() {
    if (!this.hornHeld) return
    this.hornHeld = false
    // a quick tap plays the short horn to the end; a released hold cuts the shouting off
    if (this.hornHoldTime >= HORN_HOLD_DELAY) this.audio.stopChannel('dialogue', 0.25)
  }

  private updateHorn(dt: number) {
    if (!this.hornHeld) return
    this.hornHoldTime += dt
    if (this.hornHoldTime < HORN_HOLD_DELAY || this.audio.isPlaying('dialogue')) return
    this.audio.stopChannel('horn', 0.08)
    if (this.audio.playSample('playerDialogue', 0.95, 'dialogue', false)) this.clearTheWay()
  }

  honk() {
    if (this.hornCooldown > 0) return
    this.hornCooldown = 0.2
    this.audio.unlock()
    if (!this.audio.playSample('playerHorn', 0.9, 'horn')) this.audio.horn()
    this.clearTheWay()
  }

  private clearTheWay() {
    if (this.status === 'playing') {
      const moved = this.traffic.honk(this.groundBus)
      const scared = this.peds.honk(this.groundBus)
      if (moved >= 3) this.callbacks.onToast(`Pom pom! ${moved} vehicles made way`, 'info')
      else if (scared > 0) this.callbacks.onToast('Pedestrians scramble across!', 'info')
    }
  }

  dispose() {
    this.renderer.setAnimationLoop(null)
    this.timer.dispose()
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('blur', this.onBlur)
    document.removeEventListener('visibilitychange', this.onVisibility)
    this.resizeObserver.disconnect()
    this.world.dispose()
    this.atmosphere.dispose()
    this.crossing.dispose()
    this.explosion.dispose()
    this.stop.dispose()
    this.peds.dispose()
    this.bubbles.dispose()
    this.policeKit.dispose()
    this.bus.dispose()
    this.fleet.dispose()
    this.lib.dispose()
    this.mats.dispose()
    this.audio.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }

  private freshStats() {
    return {
      taka: 0,
      health: 100,
      policeEscapes: 0,
      passengers: 0,
      stopsServed: 0,
      nearMisses: 0,
      crashes: 0,
      pedsHit: 0,
    }
  }

  private onKeyDown = (e: KeyboardEvent) => {
    const mapped = KEY_MAP[e.code]
    if (mapped) {
      this.input[mapped] = true
      if (this.status === 'playing') e.preventDefault()
      return
    }
    if (e.code === 'KeyH') {
      if (this.status === 'playing') e.preventDefault()
      if (!e.repeat) this.hornDown()
    } else if (e.code === 'KeyC') {
      if (!e.repeat) this.cycleCamera()
    } else if (e.code === 'KeyP' || e.code === 'Escape') {
      this.togglePause()
    } else if (e.code === 'KeyM') {
      this.toggleMute()
    } else if (e.code === 'Enter' && (this.status === 'ready' || this.status === 'over')) {
      this.start()
    }
  }

  private onKeyUp = (e: KeyboardEvent) => {
    if (e.code === 'KeyH') this.hornUp()
    const mapped = KEY_MAP[e.code]
    if (mapped) this.input[mapped] = false
  }

  private onBlur = () => {
    this.input = { ...NO_INPUT }
    this.hornUp()
  }

  private onVisibility = () => {
    if (document.hidden && this.status === 'playing') this.togglePause()
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.container
    if (w === 0 || h === 0) return
    this.renderer.setSize(w, h, false)
    this.renderer.domElement.style.width = '100%'
    this.renderer.domElement.style.height = '100%'
    this.camera.aspect = w / h
    this.applyLens()
  }

  /** The driver's seat needs a wider lens and a near plane close enough for the dashboard. */
  private applyLens() {
    const portrait = this.camera.aspect < 1
    const cockpit = this.cameraMode === 'cockpit'
    this.camera.fov = cockpit ? (portrait ? 88 : 72) : portrait ? 78 : 60
    this.camera.near = cockpit ? 0.05 : 0.5
    this.camera.updateProjectionMatrix()
  }

  /** Lay the next level crossing across the road somewhere around world z, clear of the bus stop. */
  private placeCrossing(near: number) {
    let z = near
    if (Math.abs(z - this.stop.z) < 40) z -= 60
    z = this.world.placeRail(z)
    if (Math.abs(z - this.stop.z) < 30) z = this.world.placeRail(z - 40)
    this.crossing.place(z)
  }

  /** Once the bus is well past the crossing (or turned round), move it further down the road. */
  private updateCrossingPlacement() {
    const passed = this.crossing.z - this.bus.z
    const quiet = this.crossing.phase === 'idle' || this.crossing.phase === 'done'
    if ((passed > 70 && quiet) || passed > 200) this.placeCrossing(this.bus.z - rand(520, 820))
  }

  private handleCrossingEvents(events: CrossingEvent[], playing: boolean) {
    for (const event of events) {
      if (event.type === 'bell') {
        this.audio.crossingBell(event.volume)
      } else if (event.type === 'trainHorn') {
        this.audio.trainHorn(event.volume)
      } else if (!playing) {
        continue
      } else if (event.type === 'warning') {
        this.callbacks.onToast('Railgate closing! Train coming — stop before the boom', 'info')
      } else if (event.type === 'gateBlocked') {
        if (this.gateToastTimer <= 0) {
          this.gateToastTimer = 6
          this.callbacks.onToast('Wait for the train to pass… (or ram the gate)', 'info')
        }
      } else if (event.type === 'gateBroken') {
        this.audio.gateSmash()
        this.shake = Math.max(this.shake, 0.5)
        this.stats.crashes++
        const line = pickGatemanLine()
        const g = this.crossing.gatemanPosition()
        this.bubbles.show(line.bn, g.x, g.y, g.z)
        this.stats.taka = Math.max(0, this.stats.taka - 50)
        this.callbacks.onToast('Smashed the railgate! −৳50', 'bad')
        this.damage(3)
      } else if (event.type === 'trainHit') {
        this.startBlast(event.x, event.z, event.dirX)
        return
      }
    }
  }

  /** The train ploughs into the bus: it blows up, rolls over, and the run ends. */
  private startBlast(x: number, z: number, dirX: number) {
    if (this.blastTimer > 0) return
    this.blastTimer = BLAST_DURATION
    this.input = { ...NO_INPUT }
    this.hornHeld = false
    this.audio.stopChannel('horn', 0.05)
    this.audio.stopChannel('dialogue', 0.05)
    this.audio.explosion()
    this.explosion.start(x, z)
    this.shake = 1
    this.stats.crashes++
    this.stats.health = 0
    this.bus.applyImpulse(dirX * 16, -this.bus.speed * 0.85, dirX * 2.2)
    this.blastRollDir = dirX
    this.bubbles.show(TRAIN_HIT_LINE.bn, x, 4.2, z)
    this.callbacks.onToast('ট্রেনের সাথে ধাক্কা! The train hit your bus!', 'bad')
  }

  private updateBlast(dt: number) {
    this.blastTimer -= dt
    this.bus.wreckRoll = damp(this.bus.wreckRoll, -this.blastRollDir * 1.35, 3, dt)
    this.explosion.follow(this.bus.x, this.bus.z)
    this.shake = Math.max(this.shake, 0.25)
    if (this.blastTimer <= 0) {
      this.blastTimer = 0
      this.endGame('train')
    }
  }

  private placeNextStop(z: number) {
    // no bus stops up on (or underneath) a flyover: the bay goes past where it comes down
    for (let pass = 0; pass < 4; pass++) {
      let moved = false
      if (this.crossing?.placed && Math.abs(z - this.crossing.z) < 30) {
        z -= 45
        moved = true
      }
      for (const span of this.world.flyoverSpans()) {
        if (z < span.max + 30 && z > span.min - 30) {
          z = span.min - 40
          moved = true
        }
      }
      if (!moved) break
    }
    this.world.reserved = [z]
    this.stopIndex = (this.stopIndex + 1) % STOPS.length
    const extra = Math.min(4, Math.floor(this.playTime / 45))
    this.stop.place(z, STOPS[this.stopIndex], randInt(3, 5) + extra)
    this.hints = { slow: false, lane: false }
  }

  private tick = (time: number) => {
    this.timer.update(time)
    const dt = Math.min(this.timer.getDelta(), 0.05)
    this.hornCooldown = Math.max(0, this.hornCooldown - dt)
    this.npcHornCooldown = Math.max(0, this.npcHornCooldown - dt)
    this.updateHorn(dt)

    if (this.status !== 'paused') {
      const blasting = this.blastTimer > 0
      const playing = this.status === 'playing'
      const driving = playing && !blasting
      this.gateToastTimer -= dt
      const wasUp = this.onFlyover
      this.updateFlyover()
      if (playing && wasUp !== this.onFlyover) this.announceFlyover(this.onFlyover)
      this.bus.uturnZone =
        !this.onFlyover && this.world.uturnGaps().some((g) => this.bus.z > g.min - 2 && this.bus.z < g.max + 2)
      this.bus.update(dt, driving ? this.input : NO_INPUT, driving)
      // turned round to face back down the road: switch carriageways
      if (!blasting && Math.abs(this.bus.yaw) > Math.PI / 2 + 0.2) this.switchCarriageway(playing)

      const crossingEvents: CrossingEvent[] = []
      this.crossing.update(dt, this.groundBus, driving, crossingEvents)
      this.handleCrossingEvents(crossingEvents, driving)
      this.explosion.update(dt)

      const events: TrafficEvent[] = []
      this.traffic.update(dt, this.groundBus, [...this.peds.obstacles(), ...this.crossing.obstacles()], events)
      const pedEvents: PedEvent[] = []
      this.peds.update(dt, this.groundBus, this.traffic.movers(), this.world.crossings(), playing, pedEvents)
      this.bubbles.update(dt)
      this.policeKit.update(dt)
      this.flyoverTraffic.update(dt, this.world.flyoverRuns(), this.deckBus, events)
      const skyEvents: AtmosphereEvent[] = []
      this.atmosphere.update(dt, driving, this.camera.position, skyEvents)
      if (driving) this.announceWeather(skyEvents)
      const raining = this.atmosphere.raining
      this.peds.raining = raining
      this.stop.setRain(raining)
      this.audio.setRain(this.atmosphere.rain)
      if (playing && this.blastTimer > 0) {
        this.updateBlast(dt)
        this.updateAmbience(dt)
      } else if (playing) {
        this.updateCrossingPlacement()
        this.playTime += dt
        this.handleTrafficEvents(events)
        this.handlePedEvents(pedEvents)
        this.handleKerb(dt)
        this.updateStop(dt)
        if (this.status === 'playing') this.updatePolice(dt)
        this.updateAmbience(dt)
        this.updateUturns(dt)
        this.updateWrongWay(dt)
        this.updateHardBrake(dt)
      } else {
        this.stop.update(dt, this.bus.doorX, this.bus.doorZ, () => {})
      }
      this.world.update(this.bus.z)
      this.audio.setEngine(Math.abs(this.bus.speed) / this.bus.maxSpeed, driving)
      this.audio.setSkid(playing && this.bus.skidding ? Math.abs(this.bus.speed) / 14 : 0)
    } else {
      this.audio.setSkid(0)
      this.audio.setRain(0)
    }

    this.updateCamera(dt)

    this.snapshotTimer -= dt
    if (this.snapshotTimer <= 0) {
      this.snapshotTimer = 0.1
      this.emit()
    }

    this.renderer.render(this.scene, this.camera)
  }

  /**
   * Work out whether the bus is up on the flyover, how high the road under it is, and which
   * walls hem it in. A bus in the inner lanes at the foot of a ramp drives up; anyone in the
   * outer lanes carries on along the road beside the ramp wall.
   */
  private updateFlyover() {
    const bus = this.bus
    const t = this.world.flyoverAt(bus.z)
    if (t === null) {
      this.onFlyover = false
      bus.y = 0
      bus.slope = 0
      bus.bounds = null
      return
    }
    if (!this.onFlyover && t < 0.08 && Math.abs(bus.x) < RAMP_WALL_X) this.onFlyover = true
    const side = bus.x > 0 ? 1 : -1
    if (this.onFlyover) {
      // between the parapet and the divider of whichever half the bus is on
      const inner = 0.25
      const outer = DECK_HALF - 0.4
      bus.bounds = side < 0 ? { min: -outer, max: -inner } : { min: inner, max: outer }
      bus.y = deckHeight(t)
      const ahead = this.world.flyoverAt(bus.z - 1.5) ?? 0
      const behind = this.world.flyoverAt(bus.z + 1.5) ?? 0
      bus.slope = Math.atan((deckHeight(ahead) - deckHeight(behind)) / 3)
      return
    }
    bus.y = 0
    bus.slope = 0
    if (this.world.rampAt(bus.z)) {
      // down on the road beside a ramp: the inner lanes are walled off
      const edge = ROAD_HALF_WIDTH - 0.15
      bus.bounds = side < 0 ? { min: -edge, max: -RAMP_WALL_X } : { min: RAMP_WALL_X, max: edge }
    } else {
      bus.bounds = null
    }
  }

  private announceFlyover(up: boolean) {
    if (up) {
      this.callbacks.onToast('Up on the flyover! No stops up here: passengers wait below', 'info')
      if (this.chaseTimer > 0) this.callbacks.onToast('The police are stuck in the jam below!', 'good')
    } else {
      this.callbacks.onToast('Back down on the road', 'info')
    }
  }

  /** Metres to the foot of the next flyover ramp ahead, for the HUD. */
  private flyoverAhead() {
    if (this.onFlyover) return null
    let best: number | null = null
    for (const span of this.world.flyoverSpans()) {
      if (span.max > this.bus.z) continue
      const d = this.bus.z - span.max
      if (d < 260 && (best === null || d < best)) best = d
    }
    return best === null ? null : Math.round(best)
  }

  /**
   * The bus finished turning round. Rotate the entire scene 180° about the bus so it
   * keeps driving towards -z on the other carriageway; the view doesn't change at all.
   */
  private switchCarriageway(playing: boolean) {
    const zc = this.bus.z
    this.bus.flip(zc)
    this.world.flip(zc)
    this.traffic.flip(zc)
    this.peds.flip(zc)
    this.bubbles.flip(zc)
    this.world.flipRail(zc)
    this.crossing.flip(zc)
    this.flyoverTraffic.flip(zc)
    for (const c of this.chasers) if (c.active) c.flip(zc)
    for (const v of [this.camPos, this.camLook]) {
      v.x = -v.x
      v.z = 2 * zc - v.z
    }
    this.camYaw = normalizeAngle(this.camYaw + Math.PI)
    this.sunSign = -this.sunSign
    this.driveTimer = 0
    this.placeNextStop(this.bus.z - rand(170, 230))
    if (playing && this.bus.x < 0) {
      this.callbacks.onToast('U-turn done! Other side of the road, new passengers', 'good')
    }
  }

  private updateUturns(dt: number) {
    if (Math.abs(this.bus.speed) > 1) this.driveTimer += dt
    if (this.driveTimer >= UTURN_INTERVAL) {
      this.driveTimer = 0
      this.world.requestUturn()
    }
    if (this.world.flyoverBuilt) {
      this.world.flyoverBuilt = false
      this.callbacks.onToast('Flyover ahead! Keep to the right lanes to drive up. Buses and cars only', 'info')
    }
    if (this.world.uturnBuilt) {
      this.world.uturnBuilt = false
      this.callbacks.onToast('U-turn ahead! Slow down and swing right through the gap', 'info')
    }
  }

  private announceWeather(events: AtmosphereEvent[]) {
    for (const event of events) {
      if (event === 'nightFalls') this.callbacks.onToast('সন্ধ্যা নামছে — night is falling over Dhaka. Lights on!', 'info')
      else if (event === 'dayBreaks') this.callbacks.onToast('ভোর হলো — morning again, the city wakes up', 'info')
      else if (event === 'rainStarts') this.callbacks.onToast('বৃষ্টি! Monsoon shower — out come the umbrellas', 'info')
      else this.callbacks.onToast('The rain is easing off', 'info')
    }
  }

  private uturnDistance() {
    let best: number | null = null
    for (const gap of this.world.uturnGaps()) {
      if (gap.min > this.bus.z) continue
      const d = Math.max(0, this.bus.z - gap.max)
      if (d < 420 && (best === null || d < best)) best = d
    }
    return best
  }

  /** Driving on the oncoming carriageway is allowed, but everyone lets you know. */
  private updateWrongWay(dt: number) {
    this.wrongWayToastTimer -= dt
    const wrong = this.bus.x > MEDIAN_HALF_WIDTH && !this.bus.uturnZone
    if (wrong && (!this.wrongWay || this.wrongWayToastTimer <= 0)) {
      this.wrongWayToastTimer = 8
      this.callbacks.onToast('Wrong side! Oncoming traffic: cross back at the next U-turn', 'bad')
    }
    this.wrongWay = wrong
  }

  private updateHardBrake(dt: number) {
    this.brakeLineTimer -= dt
    if (this.bus.skidding && Math.abs(this.bus.speed) > 15 && this.stats.passengers > 0 && this.brakeLineTimer <= 0) {
      this.brakeLineTimer = 15
      this.callbacks.onToast(HARD_BRAKE_LINE.bn, 'info')
    }
  }

  private damage(amount: number) {
    if (this.blastTimer > 0) return false
    const hit = Math.max(1, Math.round(amount * this.bus.model.armor))
    this.stats.health = Math.max(0, this.stats.health - hit)
    if (this.stats.health <= 0) {
      this.endGame('wrecked')
      return true
    }
    return false
  }

  private handleTrafficEvents(events: TrafficEvent[]) {
    for (const event of events) {
      if (event.type === 'crash') {
        this.stats.crashes++
        this.shake = Math.min(1, 0.3 + event.damage / 30)
        this.audio.crash()
        const voice = VEHICLE_VOICES[event.kind]
        const line = pick(voice.lines)
        this.bubbles.show(line.bn, event.x, (event.kind === 'bus' ? 4.6 : 3.2) + this.bus.y, event.z)
        this.callbacks.onToast(`${line.bn} −${event.damage}`, 'bad')
        // ramming a patrol pickup brings the police straight away
        if (event.kind === 'police' && this.chaseTimer <= 0) this.startChase()
        if (this.damage(event.damage)) return
      } else if (event.type === 'scrape') {
        if (this.scrapeTimer <= 0) {
          this.scrapeTimer = 0.25
          this.audio.scrape(0.7)
        }
      } else if (event.type === 'npcHorn') {
        if (this.npcHornCooldown > 0) continue
        this.npcHornCooldown = 0.3
        const d = Math.hypot(event.x - this.bus.x, event.z - this.bus.z)
        this.audio.vehicleHorn(event.kind, 1 - d / 45, (event.x - this.bus.x) / 18)
        if (event.angry && Math.random() < 0.35) {
          const line = pick(NPC_HORN_LINES)
          this.bubbles.show(line.bn, event.x, event.kind === 'bus' ? 4.6 : 3.0, event.z)
        }
      } else if (event.type === 'ejected') {
        this.peds.spawnRider(event.rider, event.x, event.z, event.vx, event.vz, event.fatal, event.home)
        this.stats.crashes++
        this.audio.crash()
        this.audio.thud()
        this.shake = Math.max(this.shake, event.fatal ? 0.6 : 0.35)
        const fine = event.fatal ? RIDER_KILL_PENALTY : RIDER_FALL_PENALTY
        this.stats.taka = Math.max(0, this.stats.taka - fine)
        if (event.fatal) {
          const line = pick(RIDER_KILLED_LINES)
          this.bubbles.show(line.bn, event.x, 2.8, event.z)
          this.callbacks.onToast(`${line.bn} −৳${fine}`, 'bad')
          this.registerKill(event.kind === 'bike' ? 'biker' : 'rickshaw puller')
        } else {
          const line = pick(RIDER_FALL_LINES[event.kind])
          this.bubbles.show(line.bn, event.x, 2.8, event.z)
          this.callbacks.onToast(`${line.bn} −৳${fine}`, 'bad')
        }
        if (this.damage(event.damage)) return
      } else {
        this.stats.nearMisses++
        this.stats.taka += NEAR_MISS_REWARD
        this.callbacks.onToast(`Close shave! +৳${NEAR_MISS_REWARD}`, 'good')
      }
    }
  }

  private handlePedEvents(events: PedEvent[]) {
    for (const event of events) {
      if (event.type === 'riderBang') {
        // the knocked-off rider caught up and is pounding on the bus
        this.audio.thud()
        this.audio.scrape(0.4)
        this.shake = Math.max(this.shake, 0.15)
        const line = pick(RIDER_BANG_LINES)
        this.bubbles.show(line.bn, event.x, 2.8, event.z)
        this.stats.taka = Math.max(0, this.stats.taka - 5)
        this.callbacks.onToast(`${line.bn} −৳5`, 'bad')
        continue
      }
      if (event.type === 'pedHit') {
        this.audio.thud()
        const lines = event.fatal ? RIDER_KILLED_LINES : event.hard ? PED_HIT_LINES : PED_BUMP_LINES
        const line = pick(lines)
        this.bubbles.show(line.bn, event.x, 2.6, event.z)
        const fine = event.fatal ? PED_KILL_PENALTY : event.hard ? PEDESTRIAN_PENALTY : 10
        this.stats.taka = Math.max(0, this.stats.taka - fine)
        this.stats.pedsHit++
        if (event.hard) this.shake = Math.max(this.shake, 0.4)
        this.callbacks.onToast(`${line.bn} −৳${fine}`, 'bad')
        if (event.fatal) this.registerKill('pedestrian')
        if (event.hard && this.damage(4)) return
      } else {
        const line = pick(PED_NEAR_MISS_LINES)
        this.bubbles.show(line.bn, event.x, 2.6, event.z)
        this.callbacks.onToast(line.bn, 'info')
      }
    }
  }

  /** Grinding along the kerb or the median costs a little health. */
  private handleKerb(dt: number) {
    this.scrapeTimer -= dt
    this.kerbToastTimer -= dt
    if (!this.bus.scraping) return
    if (this.scrapeTimer <= 0) {
      this.scrapeTimer = 0.18
      this.audio.scrape(1)
    }
    this.kerbDamage += dt * 2
    if (this.kerbDamage >= 1) {
      this.kerbDamage -= 1
      if (this.damage(1)) return
    }
    if (this.kerbToastTimer <= 0) {
      this.kerbToastTimer = 4
      const median = this.bus.x > KERB_LANE_X + 3
      const text = this.onFlyover
        ? 'Grinding the flyover railing!'
        : this.world.rampAt(this.bus.z) && median
          ? 'Scraping the ramp wall!'
          : median
            ? 'Grinding the road divider!'
            : 'Scraping the footpath kerb!'
      this.callbacks.onToast(text, 'bad')
    }
  }

  private onBoard = () => {
    this.stats.passengers++
    this.stats.taka += FARE
    this.audio.coin()
  }

  private finishStop(leftEarly: boolean) {
    const name = this.stop.name?.en ?? 'Stop'
    this.stop.boardWalkers(this.onBoard)
    const boarded = this.stop.boardedHere
    const leftBehind = this.stop.waiting
    if (boarded > 0) {
      this.stats.stopsServed++
      this.callbacks.onToast(`${name}: ${boarded} aboard · +৳${boarded * FARE}`, 'good')
    }
    if (leftEarly && leftBehind > 0) {
      this.callbacks.onToast(`Left ${leftBehind} behind at ${name}`, 'bad')
    }
    this.placeNextStop(this.stop.z - rand(260, 420))
  }

  private updateStop(dt: number) {
    const stop = this.stop
    const rel = this.bus.z - stop.z
    const slow = Math.abs(this.bus.speed) < 2.5
    const inZone = Math.abs(rel) < 6

    if (stop.state === 'waiting') {
      if (inZone && slow && this.bus.x < KERB_LANE_X + 1.4) {
        stop.state = 'boarding'
        this.boardTimer = 0.6
        if (stop.name && stop.waiting > 0) {
          this.bubbles.show(`${stop.name.bn}! উঠেন উঠেন!`, this.bus.doorX - 0.6, 3.6, this.bus.doorZ, 'call')
        }
      } else if (inZone && slow && !this.hints.lane) {
        this.hints.lane = true
        this.callbacks.onToast('Pull into the kerb lane (far left) to open the door!', 'info')
      } else if (rel > 8 && rel < 50 && this.bus.speed > 12 && !this.hints.slow) {
        this.hints.slow = true
        this.callbacks.onToast(`${stop.name?.en} ahead — slow down!`, 'info')
      }
      if (rel < -9) {
        this.callbacks.onToast(`Missed ${stop.name?.en}! Passengers left fuming`, 'bad')
        this.placeNextStop(stop.z - rand(260, 420))
      }
    } else {
      if (Math.abs(this.bus.speed) > 3 || Math.abs(rel) > 8) {
        this.finishStop(true)
      } else {
        this.boardTimer -= dt
        if (this.boardTimer <= 0 && stop.waiting > 0) {
          stop.sendNext()
          this.boardTimer = 0.28
        }
        if (stop.waiting === 0 && stop.walking === 0) this.finishStop(false)
      }
    }
    stop.update(dt, this.bus.doorX, this.bus.doorZ, this.onBoard)
  }

  /** A pedestrian, biker or rickshaw puller killed. Three of them and the police come. */
  private registerKill(victim: string) {
    if (this.status !== 'playing') return
    if (this.chaseTimer > 0) {
      this.chaseTimer += CHASE_EXTENSION
      this.callbacks.onToast(`Another ${victim} killed! Police chase +${CHASE_EXTENSION}s`, 'bad')
      return
    }
    this.kills++
    if (this.kills >= KILLS_FOR_CHASE) {
      this.startChase()
    } else {
      const left = KILLS_FOR_CHASE - this.kills
      this.callbacks.onToast(`You killed a ${victim}! ${left} more and the police come for you`, 'bad')
    }
  }

  private startChase() {
    this.chaseTimer = CHASE_DURATION
    this.catchMeter = 0
    this.policeLineTimer = 2.5
    this.chasers.forEach((c, i) => c.spawn(this.bus, i === 0 ? 1 : -1, i === 0 ? 50 : 72))
    this.audio.whoop()
    this.callbacks.onToast(`Police chase! Don't get caught for ${CHASE_DURATION} seconds`, 'bad')
  }

  private nearestChaser() {
    let best = this.chasers[0]
    for (const c of this.chasers) if (c.active && c.distanceTo(this.bus) < best.distanceTo(this.bus)) best = c
    return best
  }

  private updatePolice(dt: number) {
    if (this.chaseTimer <= 0) return

    for (const c of this.chasers) {
      c.update(dt, this.groundBus, this.bus.uturnZone)
      this.traffic.shove(c.x, c.z, c.yaw, c.halfW, c.halfL)
    }
    const [a, b] = this.chasers
    a.keepApart(b)
    const chaser = this.nearestChaser()
    const dist = chaser.distanceTo(this.bus)
    this.audio.setSiren(1 - clamp((dist - 10) / 100, 0, 0.8))

    // alongside or on your tail: the longer they stay there, the closer you are to being pulled over
    const close = !this.onFlyover && dist < this.bus.halfL + chaser.halfL + 2.5
    if (close) this.catchMeter += dt / (Math.abs(this.bus.speed) < 6 ? 1.3 : 3.2)
    else this.catchMeter = Math.max(0, this.catchMeter - dt * 0.45)

    this.policeLineTimer -= dt
    if (this.policeLineTimer <= 0 && dist < 70) {
      this.policeLineTimer = rand(4, 6.5)
      const line = pick(POLICE_CHASE_LINES)
      this.bubbles.show(line.bn, chaser.x, 3.4, chaser.z)
      this.callbacks.onToast(`পুলিশ: ${line.bn}`, 'bad')
    }

    if (this.catchMeter >= 1) {
      this.catchMeter = 1
      this.bubbles.show(CHASE_CAUGHT_LINE.bn, chaser.x, 3.4, chaser.z)
      this.endGame('arrested')
      return
    }

    this.chaseTimer -= dt
    if (this.chaseTimer <= 0) {
      this.chaseTimer = 0
      this.catchMeter = 0
      this.kills = 0
      for (const c of this.chasers) c.despawn()
      this.audio.setSiren(0)
      this.stats.policeEscapes++
      this.stats.taka += ESCAPE_REWARD
      this.callbacks.onToast(`You lost the police! +৳${ESCAPE_REWARD}`, 'good')
    }
  }

  private updateAmbience(dt: number) {
    this.ambientTimer -= dt
    if (this.ambientTimer <= 0) {
      this.ambientTimer = rand(0.7, 2.2)
      this.audio.horn(true)
    }
    // somebody nearby is always on the horn in Dhaka traffic
    this.honkTimer -= dt
    if (this.honkTimer <= 0) {
      const jam = this.crossing.phase === 'closing' || this.crossing.phase === 'closed'
      this.honkTimer = jam ? rand(0.15, 0.5) : rand(0.3, 1.0)
      const honker = this.onFlyover
        ? this.flyoverTraffic.randomHonker(this.bus.x, this.bus.z, 60)
        : this.traffic.randomHonker(this.bus, 60)
      if (honker) {
        const d = Math.hypot(honker.x - this.bus.x, honker.z - this.bus.z)
        // the roar of the road below drifts up muffled
        const level = this.onFlyover ? 0.6 : 0.85
        this.audio.vehicleHorn(honker.kind, (1 - d / 65) * level, (honker.x - this.bus.x) / 18)
      }
    }
    this.bellTimer -= dt
    if (this.bellTimer <= 0 && this.traffic.nearbyRickshaw(this.groundBus)) {
      this.bellTimer = rand(2.5, 5)
      this.audio.bell()
    }
  }

  private endGame(reason: EndReason) {
    this.status = 'over'
    this.endReason = reason
    this.input = { ...NO_INPUT }
    this.audio.setSiren(0)
    this.emit()
  }

  private updateCamera(dt: number) {
    const bus = this.bus
    const speed = Math.abs(bus.speed)
    const yaw = bus.yaw
    // on the straight the camera only leans a little into turns; when the bus swings
    // right round at a U-turn it follows the heading fully
    const camYawTarget = Math.abs(yaw) < 0.6 ? yaw * 0.35 : yaw - Math.sign(yaw) * 0.39
    this.camYaw += normalizeAngle(camYawTarget - this.camYaw) * (1 - Math.exp(-dt * 3))
    const turning = clamp((Math.abs(yaw) - 0.4) / 0.6, 0, 1)

    if (this.cameraMode === 'cockpit') {
      bus.driverView(this.eye, this.eyeLook)
      this.camPos.copy(this.eye)
      this.camLook.copy(this.eyeLook)
    } else {
      const close = this.cameraMode === 'close'
      const back = close ? 8.8 + speed * 0.05 : 13.5 + speed * 0.08
      const height = close ? 4.4 + speed * 0.025 : 6.2 + speed * 0.04
      let camX = bus.x * (0.7 + 0.3 * turning) - Math.sin(this.camYaw) * back
      const camZ = bus.z + Math.cos(this.camYaw) * back
      if (!this.onFlyover && (this.world.rampAt(bus.z) || this.world.rampAt(camZ))) {
        // keep the camera out from under a low ramp deck when driving alongside it
        const edge = DECK_HALF + 0.8
        if (Math.abs(camX) < edge) camX = (bus.x > 0 ? 1 : -1) * edge
      }
      // the deck behind the bus may be lower on a ramp: follow the road, not just the bus
      const groundBehind = this.onFlyover ? deckHeight(this.world.flyoverAt(camZ) ?? 0) : 0
      const lift = this.onFlyover ? Math.max(bus.y, groundBehind) : 0
      this.tmp.set(camX, height + lift, camZ)
      this.camPos.lerp(this.tmp, 1 - Math.exp(-dt * (close ? 5 : 4)))
      const ahead = close ? 12 : 14
      const lookAhead = this.onFlyover ? deckHeight(this.world.flyoverAt(bus.z - ahead) ?? 0) : 0
      this.tmp.set(
        bus.x * (0.85 + 0.15 * turning) + Math.sin(yaw) * ahead * 0.72,
        (close ? 2.0 : 1.8) + (bus.y + lookAhead) / 2,
        bus.z - Math.cos(yaw) * ahead,
      )
      this.camLook.lerp(this.tmp, 1 - Math.exp(-dt * 6))
    }

    this.camera.position.copy(this.camPos)
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 2.2)
      const k = this.cameraMode === 'cockpit' ? 0.25 : 1
      this.camera.position.x += (Math.random() - 0.5) * this.shake * 0.8 * k
      this.camera.position.y += (Math.random() - 0.5) * this.shake * 0.6 * k
    }
    this.camera.lookAt(this.camLook)

    this.sun.position.set(bus.x - 35 * this.sunSign, 55, bus.z + 25 * this.sunSign)
    this.sun.target.position.set(bus.x, 0, bus.z - 10)

    const night = this.atmosphere.night
    this.headlight.intensity = night * 34
    this.headlight.visible = night > 0.02
    if (this.headlight.visible) {
      const fx = Math.sin(yaw)
      const fz = -Math.cos(yaw)
      this.headlight.position.set(bus.x + fx * bus.halfL, bus.y + 1.6, bus.z + fz * bus.halfL)
      this.headlight.target.position.set(bus.x + fx * (bus.halfL + 26), bus.y, bus.z + fz * (bus.halfL + 26))
    }
  }

  private emit() {
    const s = this.stats
    this.callbacks.onSnapshot({
      status: this.status,
      taka: s.taka,
      health: s.health,
      heat: this.kills / KILLS_FOR_CHASE,
      kills: this.kills,
      killsForChase: KILLS_FOR_CHASE,
      busModel: this.busModel,
      chaseTimeLeft: this.chaseTimer > 0 ? this.chaseTimer : null,
      catchProgress: this.catchMeter,
      policeDistance: this.chaseTimer > 0 ? Math.round(this.nearestChaser().distanceTo(this.bus)) : null,
      policeEscapes: s.policeEscapes,
      speedKmh: Math.round(Math.abs(this.bus.speed) * 2.2),
      passengers: s.passengers,
      stopsServed: s.stopsServed,
      nextStop: {
        en: this.stop.name?.en ?? '',
        bn: this.stop.name?.bn ?? '',
        distance: Math.round(this.bus.z - this.stop.z),
      },
      distanceKm: Math.max(0, (this.startZ - this.bus.z) / 1000) * 2.2,
      nearMisses: s.nearMisses,
      crashes: s.crashes,
      muted: this.audio.muted,
      endReason: this.endReason,
      cameraMode: this.cameraMode,
      uturnDistance: this.status === 'playing' ? this.uturnDistance() : null,
      wrongWay: this.wrongWay,
      hardBraking: this.bus.skidding,
      railCrossing: this.status === 'playing' ? this.crossing.status(this.bus.z) : null,
      onFlyover: this.onFlyover,
      flyoverAhead: this.status === 'playing' ? this.flyoverAhead() : null,
    })
  }
}
