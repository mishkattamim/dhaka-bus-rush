import { blockedByPier, cornerContact, resolve, type Collider } from './contacts'
import { JunctionControl, type SignalColor } from './junction-control'
import { GoliTraffic } from './goli-traffic'
import * as THREE from 'three'
import { Atmosphere, type AtmosphereEvent } from './atmosphere'
import { GameAudio } from './audio'
import type { BusModelId } from './bus-catalog'
import { BusFleet } from './bus-fleet'
import { BusStop } from './bus-stop'
import {
  clamp,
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
import { BikePursuit } from './bikers'
import { Rubble } from './divider'
import { Evacuation } from './evacuation'
import { Explosion } from './explosion'
import { type DeckPlayer, FlyoverTraffic } from './flyover-traffic'
import { createMaterials, type GameMaterials } from './materials'
import { createModelLibrary, type ModelLibrary } from './models'
import { type PedEvent, Pedestrians } from './pedestrians'
import { type BusInput, PlayerBus } from './player-bus'
import { RoadChaser, PoliceKit } from './police'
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
 * the ground systems (traffic, pedestrians, the railgate) get a ghost far off to the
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

export type Graphics = 'Low' | 'Medium' | 'High'
export type GameStatus = 'ready' | 'playing' | 'paused' | 'over'
export type ToastTone = 'good' | 'bad' | 'info'
export type EndReason = 'wrecked' | 'arrested' | 'train'
export type CameraMode = 'chase' | 'close' | 'cockpit'

const CHASE_DURATION = 60
/** Every extra kill during a chase keeps the police on you for longer. */
const CHASE_EXTENSION = 10
const ESCAPE_REWARD = 100
/** How long H must be held before the driver starts shouting along with the horn. */
const HORN_HOLD_DELAY = 0.35
const TRAIN_HIT_LINE = { bn: 'আল্লাহ! ট্রেন!', roman: 'Allah! Train!' }

const CAMERA_ORDER: CameraMode[] = ['chase', 'close', 'cockpit']
const NO_INPUT = { up: false, down: false, left: false, right: false, brake: false }

export interface GameSnapshot {
  graphics: Graphics
  status: GameStatus
  taka: number
  health: number
  /** 0..1, how close the police are to being called (kills / kills needed). */
  heat: number
  kills: number
  killsForChase: number
  busModel: BusModelId
  /** Remaining time out of view needed to lose each pursuit. */
  chaseTimeLeft: number | null
  policeVisible: boolean
  bikersVisible: boolean
  crowdVisible: boolean
  bikeTimeLeft: number
  crowdTime: number
  /** 0..1, how close the police are to pulling you over. */
  catchProgress: number
  roadblock: boolean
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
  junction: { distance: number; stop: boolean; light: SignalColor } | null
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
  private junctions: JunctionControl
  private goli: GoliTraffic
  /** Seconds before the police can have another go at the helper. */
  private pursuitHitCooldown = 0
  private pierCooldown = 0
  private crashSoundCooldown = 0
  private crowdToast = 0
  private traffic: Traffic
  private bus: PlayerBus
  private stop: BusStop
  private otherStops: BusStop[] = []
  private peds: Pedestrians
  private bubbles: SpeechBubbles
  private policeKit: PoliceKit
  private fleet: BusFleet
  private crossing: RailCrossing
  private explosion = new Explosion()
  /** Up on the flyover deck (or on one of its ramps). */
  private onFlyover = false
  /** What ground systems see of the bus: a ghost while it is up on the flyover. */
  private groundBus = new BusView(() => this.bus, () => this.onFlyover && this.bus.y > 0.65, true)
  private deckBus = new BusView(() => this.bus, () => this.onFlyover, false)
  private blastTimer = 0
  private wreckReason: 'train' | 'wrecked' = 'wrecked'
  private evacuation: Evacuation
  private bikers: BikePursuit
  private rubble = new Rubble()
  private medianCooldown = 0
  private view = new THREE.Frustum()
  private viewMatrix = new THREE.Matrix4()
  private bounds = new THREE.Sphere()
  private honkTimer = 1
  private busModel: BusModelId = 'classic'
  /** Two patrol pickups come after you, one on each side. */
  private chasers: RoadChaser[]
  private kills = 0
  private hornHeld = false
  private hornHoldTime = 0
  private chaseTimer = 0
  private policeVisible = false
  private catchMeter = 0
  private policeLineTimer = 0
  private playTime = 0
  private audio = new GameAudio()
  private scrapeTimer = 0
  private kerbDamage = 0
  private input: BusInput = { ...NO_INPUT }
  private cameraMode: CameraMode = 'chase'
  private camYaw = 0
  /** Flips with the world so shadows don't jump when the road is switched. */
  private sunOffset = new THREE.Vector3(-35,55,35)
  private driveTimer = 0
  private wrongWay = false
  private npcHornCooldown = 0
  private brakeLineTimer = 0
  private eye = new THREE.Vector3()
  private eyeLook = new THREE.Vector3()
  private status: GameStatus = 'ready'
  private endReason: EndReason | null = null
  private stats = this.freshStats()
  private stopIndex = randInt(0, STOPS.length - 1)
  private hints = { lane: false }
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
    const mobile = window.matchMedia('(pointer: coarse)').matches
    this.graphics = mobile ? 'Medium' : 'High'
    try {
      const saved = localStorage.getItem('dhaka-graphics')
      if (saved === 'Low' || saved === 'Medium' || saved === 'High') this.graphics = saved
    } catch { /* Storage can be disabled. */ }
    this.renderer = new THREE.WebGLRenderer({ antialias:true, powerPreference:'high-performance' })
    this.renderer.shadowMap.enabled = this.graphics !== 'Low'
    this.renderer.shadowMap.type = THREE.PCFShadowMap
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
    this.sun.shadow.mapSize.setScalar(this.graphics === 'High' ? 2048 : 1024)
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
    this.junctions = new JunctionControl(this.traffic, new Traffic(this.lib, this.mats.vertex, this.policeKit, this.fleet), this.mats.vertex, this.lib.umbrellas[0])
    this.scene.add(this.junctions.group)
    this.goli = new GoliTraffic(this.lib, this.mats.vertex)
    this.scene.add(this.goli.group)
    this.traffic.innerAt = (z) => this.world.groundInner(z)
    this.evacuation = new Evacuation(this.mats.vertex)
    this.bikers = new BikePursuit(this.lib, this.mats.vertex)
    this.chasers = [0, 1].map(() => new RoadChaser(this.lib.police[0], this.mats.vertex, this.policeKit))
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
      this.bikers.group,
      this.rubble.group,
      this.evacuation.group,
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
    this.placeCrossing(this.bus.z - rand(810, 1550))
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
    this.audio.stopChannel('train')
    this.input = { ...NO_INPUT }
    this.bus.roadOffset = z => this.world.offset(z)
    for (const stop of this.otherStops) {
      stop.group.removeFromParent()
      stop.dispose()
    }
    this.otherStops = []
    this.stats = this.freshStats()
    this.endReason = null
    if (this.status !== 'ready') this.world.resetRoute()
    this.flyoverTraffic.clear()
    this.junctions.reset()
    this.goli.clear()
    this.pursuitHitCooldown = this.pierCooldown = this.crashSoundCooldown = this.crowdToast = 0
    this.bus.reset()
    this.bus.setCockpit(this.cameraMode === 'cockpit')
    this.bus.z = 0
    this.onFlyover = false
    this.updateFlyover()
    this.bus.syncContact()
    this.startZ = this.bus.z
    this.traffic.reset(this.bus.z)
    this.peds.reset()
    this.kerbDamage = 0
    this.driveTimer = 0
    this.wrongWay = false
    this.camYaw = 0
    this.shake = 0
    this.camPos.set(this.bus.x*.7,6.2,this.bus.z+13.5)
    this.camLook.set(this.bus.x*.85,1.8,this.bus.z-14)
    this.playTime = 0
    this.kills = 0
    this.chaseTimer = 0
    this.policeVisible = false
    this.catchMeter = 0
    for (const c of this.chasers) c.despawn()
    this.hornHeld = false
    this.audio.setSiren(0)
    this.blastTimer = 0
    this.explosion.clear()
    this.bikers.clear()
    this.bubbles.clear()
    this.evacuation.clear()
    this.rubble.clear()
    this.medianCooldown = 0
    this.applyLens()
    this.atmosphere.reset()
    this.placeNextStop(this.bus.z - 140)
    this.placeCrossing(this.bus.z - rand(810, 1550))
    this.status = 'playing'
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
    if (this.blastTimer > 0) return
    const next = CAMERA_ORDER[(CAMERA_ORDER.indexOf(this.cameraMode) + 1) % CAMERA_ORDER.length]
    this.cameraMode = next
    this.bus.setCockpit(next === 'cockpit')
    this.applyLens()
    this.emit()
  }

  /** Tap H for the horn; keep holding it and the driver shouts out of the window too. */
  hornDown() {
    if (this.hornHeld || this.blastTimer > 0) return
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
      this.traffic.honk(this.groundBus)
      this.peds.honk(this.groundBus)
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
    this.junctions.dispose()
    this.world.dispose()
    this.atmosphere.dispose()
    this.crossing.dispose()
    this.explosion.dispose()
    this.bikers.dispose()
    this.rubble.dispose()
    this.evacuation.dispose()
    this.stop.dispose()
    for (const stop of this.otherStops) stop.dispose()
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

  private approach() {
    const j = this.bus.junction
    if (this.status !== 'playing' || !j) return null
    const gap = this.bus.z - j.center - 28 - this.bus.halfL
    return gap > -0.2 && gap < 95
      ? { distance: Math.max(0, Math.round(gap)), stop: j.stop, light: this.junctions.light }
      : null
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement ||
        (e.code === 'Enter' && e.target instanceof HTMLButtonElement)) return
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

  private graphics: Graphics

  setGraphics(quality: Graphics) {
    if (quality === this.graphics) return
    this.graphics = quality
    try { localStorage.setItem('dhaka-graphics', quality) } catch { /* session only */ }
    this.renderer.shadowMap.enabled = quality !== 'Low'
    const shadow = this.sun.shadow
    shadow.map?.dispose()
    shadow.map = null
    shadow.mapSize.setScalar(quality === 'High' ? 2048 : 1024)
    this.resize()
    this.emit()
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.container
    if (w === 0 || h === 0) return
    const dpr = window.devicePixelRatio || 1
    const scale = this.graphics === 'High' ? clamp(dpr,1.5,3) :
      this.graphics === 'Medium' ? Math.min(dpr,1.5) : .8
    const pixels = this.graphics === 'High' ? 9000000 : 4200000
    this.renderer.setPixelRatio(Math.min(scale, Math.sqrt(pixels/(w*h))))
    this.renderer.setSize(w, h, false)
    this.renderer.domElement.style.width = '100%'
    this.renderer.domElement.style.height = '100%'
    this.camera.aspect = w / h
    this.applyLens()
  }

  /** The driver's seat needs a wider lens and a near plane close enough for the dashboard. */
  private applyLens() {
    const portrait = this.camera.aspect < 1
    const cockpit = this.cameraMode === 'cockpit' && this.blastTimer <= 0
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
    if ((passed > 70 && quiet) || passed > 200) this.placeCrossing(this.bus.z - rand(1500, 2700))
  }

  private handleCrossingEvents(events: CrossingEvent[], playing: boolean) {
    for (const event of events) {
      if (event.type === 'bell') {
        this.audio.crossingBell(event.volume)
      } else if (event.type === 'trainHorn') {
        this.audio.trainHorn(event.volume)
      } else if (!playing) {
        continue
      } else if (event.type === 'gateBroken') {
        this.audio.gateSmash()
        this.shake = Math.max(this.shake, 0.5)
        this.stats.crashes++
        const line = pickGatemanLine()
        const g = this.crossing.gatemanPosition()
        this.bubbles.show(line.bn, g.x, g.y, g.z)
        this.stats.taka = Math.max(0, this.stats.taka - 50)
        this.damage(3)
      } else if (event.type === 'trainHit') {
        this.startWreck('train')
        return
      }
    }
  }

  private startWreck(reason: 'wrecked' | 'train') {
    if (this.blastTimer > 0) return
    const bus = this.bus
    const train = reason === 'train'
    this.wreckReason = reason
    this.blastTimer = train ? 4 : this.evacuation.start(this.stats.passengers, bus.helperAboard)
    this.input = { ...NO_INPUT }
    this.hornHeld = false
    this.audio.stopChannel('horn', 0.05)
    this.audio.stopChannel('dialogue', 0.05)
    this.audio.setEngine(0,false)
    this.audio.setSiren(0)
    this.audio.setSkid(0)
    this.audio.explosion()
    this.stats.health = 0
    this.stop.interrupt()
    bus.immobilize()
    this.applyLens()
    this.shake = train ? 1 : .48
    if (train) {
      this.stats.crashes++
      this.explosion.start(bus.x, bus.z)
      this.bubbles.show(TRAIN_HIT_LINE.bn, bus.x, 4.2, bus.z)
    }
    const rear = bus.halfL * .56
    this.explosion.ignite(bus.x-rear*Math.sin(bus.yaw), bus.y, bus.z+rear*Math.cos(bus.yaw),
      bus.yaw, this.blastTimer+1)
  }

  private updateBlast(dt: number) {
    this.blastTimer = Math.max(0,this.blastTimer-dt)
    this.explosion.update(dt)
    this.bubbles.update(dt)
    this.rubble.update(dt)
    this.crossing.update(dt,this.groundBus,false,[])
    if (this.wreckReason === 'wrecked') {
      this.evacuation.update(dt,this.bus,this.onFlyover,z=>deckHeight(this.world.flyoverAt(z) ?? 0))
    }
    if (!this.blastTimer) this.endGame(this.wreckReason)
  }

  private rotateStops(center: number, angle: number) {
    this.stop.interrupt()
    const stops = [this.stop, ...this.otherStops]
    for (const stop of stops) stop.rotate(center, angle)
    const current = stops.find(s => s.onStreet)
    this.otherStops = stops.filter(s => s !== current)
    if (current) {
      this.stop = current
      current.group.visible = true
      this.world.reserved = [current.z]
      this.hints = { lane: false }
    } else {
      this.stop = new BusStop(this.lib, this.mats, this.font)
      this.scene.add(this.stop.group)
      this.placeNextStop(this.bus.z-(rand(170,230)))
    }
  }

  private placeNextStop(z: number) {
    // no bus stops up on (or underneath) a flyover: the bay goes past where it comes down
    for (let pass = 0; pass < 20; pass++) {
      let moved = false
      const junction = this.world.junctionNear(z,45)?.center ?? this.world.rememberedTurn(z,45)?.z
      if (junction !== undefined) {
        z = junction - 65
        moved = true
      }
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
    this.stop.group.visible = true
    this.stop.place(z, STOPS[this.stopIndex], randInt(3, 5) + extra)
    this.hints = { lane: false }
  }

  private tick = (time: number) => {
    this.timer.update(time)
    const dt = Math.min(this.timer.getDelta(), 0.05)
    this.hornCooldown = Math.max(0, this.hornCooldown - dt)
    this.npcHornCooldown = Math.max(0, this.npcHornCooldown - dt)
    this.updateHorn(dt)

    if (this.status === 'playing' && this.blastTimer > 0) {
      this.updateBlast(dt)
    } else if (this.status !== 'paused' && this.status !== 'over') {
      const playing = this.status === 'playing'
      const driving = playing
      this.pierCooldown -= dt
      this.pursuitHitCooldown -= dt
      this.crashSoundCooldown -= dt
      this.crowdToast -= dt
      this.updateFlyover()
      this.bus.uturnZone =
        !this.onFlyover && this.world.uturnGaps().some((g) => this.bus.z > g.min - 2 && this.bus.z < g.max + 2)
      const j = this.junctions.update(this.world.junctionNear(this.bus.z, 330), dt, this.bus)
      this.bus.junction = j
      this.bus.passengerCount = this.stats.passengers
      const front = this.bus.z-this.bus.halfL*Math.cos(this.bus.yaw)
      this.bus.rough = !this.onFlyover && this.world.roughAt(this.bus.x, this.bus.z)
      if (this.bus.rough && Math.abs(this.bus.speed) > 4) this.shake = Math.max(this.shake, 0.06 + Math.abs(this.bus.speed) * 0.006)
      this.bus.update(dt, driving ? this.input : NO_INPUT, driving)
      this.rubble.update(dt)
      this.medianCooldown -= dt
      if (driving && !this.bus.inSquare && Math.abs(this.bus.speed)>.05) {
        const hit = this.world.breakMedian(this.bus,this.onFlyover)
        if (hit !== null) {
          this.rubble.hit(hit,this.bus.y,Math.sign(this.bus.vx) || 1)
          if (this.medianCooldown <= 0) {
            this.medianCooldown = 1.2
            this.audio.gateSmash()
            this.shake = Math.max(this.shake,.34)
            this.bus.speed *= .87
          }
        }
      }
      if (j && driving && !this.onFlyover) {
        const result = this.junctions.enforce(dt,this.bus,front)
        if (result==='caught') {
          this.junctions.giveUp()
          this.beatHelper(this.bus.doorX, this.bus.doorZ)
        }
        if (result==='violation') {
          // a patrol pulls out of the side road after you; the officer runs for your door
          if (this.chaseTimer <= 0) {
            if (!this.chasers[0].active) this.chasers[0].dispatch(j.center)
            this.catchMeter = 0
            this.policeLineTimer = 2.5
          }
          this.chaseTimer = Math.max(this.chaseTimer, CHASE_DURATION)
          this.audio.whoop()
        }
        if (result==='hit') {
          if (!this.chasers[0].active) this.chasers[0].dispatch(j.center)
          this.chaseTimer=Math.max(this.chaseTimer,CHASE_DURATION)
          this.catchMeter=0
          this.policeLineTimer=2.5
          this.audio.whoop()
        }
      }
      const dir = Math.sign(this.bus.x)
      if (j && Math.abs(this.bus.z-j.center) < 15 && Math.abs(this.bus.x) >= 24 && Math.sin(this.bus.yaw)*dir > .55) {
        const {center} = j
        this.bus.changeAxis(center, dir)
        this.world.changeAxis(center, dir)
        this.junctions.exchange(center, dir)
        this.sunOffset.applyAxisAngle(THREE.Object3D.DEFAULT_UP,dir*Math.PI/2)
        for (const v of [this.camPos,this.camLook]) {
          const x = v.x
          v.x = dir*(v.z-center)
          v.z = center-dir*x
        }
        this.camYaw = normalizeAngle(this.camYaw-dir*Math.PI/2)
        this.placeCrossing(center - rand(1500,2700))
        this.peds.changeAxis(center,dir)
        for (const c of this.chasers) if (c.active) c.changeAxis(center,dir)
        for (const c of this.bikers.riders) c.changeAxis(center,dir)
        this.bikers.rotateWalkers(center,dir*Math.PI/2)
        this.rubble.clear()
        this.rotateStops(center, dir*Math.PI/2)
      }
      // turned round to face back down the road: switch carriageways
      if (!this.bus.inSquare && Math.abs(this.bus.yaw) > Math.PI / 2 + 0.2) this.switchCarriageway()

      const crossingEvents: CrossingEvent[] = []
      this.crossing.update(dt, this.groundBus, driving, crossingEvents)
      this.explosion.update(dt)

      const events: TrafficEvent[] = []
      let slots = this.chaseTimer>0 || this.chasers.some(c=>c.active) ? 0 : this.bikers.availableSlots
      this.traffic.reservePursuer = () => slots-- > 0
      this.flyoverTraffic.update(dt, this.world.flyoverRuns(), this.deckBus, events, this.traffic)
      this.traffic.update(dt, this.groundBus, [...this.peds.obstacles(), ...this.crossing.obstacles(), ...this.goli.obstacles()], events)
      this.goli.update(dt, this.world.golis(), this.groundBus, this.traffic)
      this.junctions.simulate(dt, this.groundBus, events)
      const pedEvents: PedEvent[] = []
      this.peds.update(dt, this.groundBus, this.traffic.movers(), this.world.crossings(), playing, pedEvents)
      this.policeKit.update(dt)
      const skyEvents: AtmosphereEvent[] = []
      this.atmosphere.update(dt, driving, this.camera.position, skyEvents)

      const raining = this.atmosphere.raining
      this.peds.raining = raining
      this.stop.setRain(raining)
      for (const stop of this.otherStops) {
        const j = this.world.junctionNear(stop.z, .1)
        stop.group.visible = !!j && Math.abs(stop.group.position.x) < 245
        if (stop.group.visible) stop.setRain(raining)
      }
      this.junctions.setRain(raining)
      this.audio.setRain(this.atmosphere.rain)
      if (playing) {
        this.handleCrossingEvents(crossingEvents, driving)
        if (!this.blastTimer) {
          this.updateCrossingPlacement()
          this.playTime += dt
          this.handleTrafficEvents(events)
        }
        if (!this.blastTimer) this.handlePedEvents(pedEvents)
        if (!this.blastTimer) this.handleKerb(dt)
        if (!this.blastTimer) {
          this.updatePursuits(dt)
        }
        if (this.status==='playing' && !this.blastTimer) {
          this.updateStop(dt)
          this.updateAmbience(dt)
          this.updateUturns(dt)
          this.updateWrongWay()
          this.updateHardBrake(dt)
        }
      } else {
        this.stop.update(dt, this.bus.doorX, this.bus.doorZ, () => {})
      }
      this.bubbles.update(dt)
      this.world.update(this.bus.z, dt, raining, this.atmosphere.night)
      this.audio.setEngine(Math.abs(this.bus.speed) / this.bus.maxSpeed, driving && this.status==='playing' && !this.blastTimer)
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

    this.renderStreet(this.status === 'playing' && !this.blastTimer ? dt : 0)
  }

  private renderStreet(dt = 0) {
    // Leave the simulation in road coordinates, including during pauses and retries.
    const adjusted: [THREE.Object3D,number,number][]=[]
    const project=(body:THREE.Object3D, player = false)=>{
      if(!body.visible) return
      const {x,z}=body.position
      const shift=this.world.offset(player ? this.bus.z : z)
      if(!shift) return
      adjusted.push([body,x,body.rotation.y])
      body.position.x+=shift
      if (!player) body.rotation.y+=Math.atan((this.world.offset(z+2)-this.world.offset(z-2))/4)
    }
    for(const group of [this.traffic.group,this.peds.group,this.bus.effects,this.bubbles.group,this.explosion.group,
      this.evacuation.group,this.rubble.group,this.bikers.group]) {
      for(const child of group.children) project(child)
    }
    for(const c of this.chasers) project(c.root)
    project(this.bus.group, true)
    project(this.stop.group)
    project(this.headlight, true)
    project(this.headlight.target, true)
    try {
      this.renderer.render(this.scene, this.camera)
      // The renderer just updated the camera matrices. Test each vehicle in its
      // actual rendered position, including the street bend, before restoring it.
      this.view.setFromProjectionMatrix(this.viewMatrix.multiplyMatrices(
        this.camera.projectionMatrix,this.camera.matrixWorldInverse))
      if (dt > 0) {
        this.updateEscape(dt)
        this.bikers.updateEscape(dt, this.view, this.bounds)
        this.peds.updateEscape(dt, this.view, this.bounds)
      }
    }
    finally {
      for(const [body,x,yaw] of adjusted) {
        body.position.x=x
        body.rotation.y=yaw
      }
    }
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
      // The concrete parapets form the outer edges. The centre barrier breaks.
      const outer = DECK_HALF - 0.4
      bus.bounds = { min: -outer, max: outer }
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
  private switchCarriageway() {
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
    this.sunOffset.applyAxisAngle(THREE.Object3D.DEFAULT_UP,Math.PI)
    this.driveTimer = 0
    for (const c of this.bikers.riders) c.flip(zc)
    this.bikers.rotateWalkers(zc,Math.PI)
    this.rubble.clear()
    this.rotateStops(zc, Math.PI)
  }

  private updateUturns(dt: number) {
    if (Math.abs(this.bus.speed) > 1) this.driveTimer += dt
    if (this.driveTimer >= UTURN_INTERVAL) {
      this.driveTimer = 0
      this.world.requestUturn()
    }
    this.world.flyoverBuilt = this.world.uturnBuilt = false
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

  /** Driving on the oncoming carriageway is allowed. */
  private updateWrongWay() {
    this.wrongWay = this.bus.x > MEDIAN_HALF_WIDTH && !this.bus.uturnZone && !this.bus.inSquare
  }

  private updateHardBrake(dt: number) {
    this.brakeLineTimer -= dt
    if (this.bus.skidding && Math.abs(this.bus.speed) > 15 && this.stats.passengers > 0 && this.brakeLineTimer <= 0) {
      this.brakeLineTimer = 15
    }
  }

  private damage(amount: number) {
    if (this.blastTimer > 0) return false
    const hit = Math.max(1, Math.round(amount * this.bus.model.armor))
    this.stats.health = Math.max(0, this.stats.health - hit)
    if (this.stats.health <= 0) {
      this.startWreck('wrecked')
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
        if (event.bike && !event.fatal) this.bikers.knockDown(event,this.bus)
        else this.peds.spawnRider(event.rider, event.x, event.z, event.vx, event.vz, event.fatal, event.home)
        this.stats.crashes++
        this.audio.crash()
        this.audio.thud()
        this.shake = Math.max(this.shake, event.fatal ? 0.6 : 0.35)
        const fine = event.fatal ? RIDER_KILL_PENALTY : RIDER_FALL_PENALTY
        this.stats.taka = Math.max(0, this.stats.taka - fine)
        if (event.fatal) {
          const line = pick(RIDER_KILLED_LINES)
          this.bubbles.show(line.bn, event.x, 2.8, event.z)
          this.registerKill(event.x, event.z)
        } else {
          const line = pick(RIDER_FALL_LINES[event.kind])
          this.bubbles.show(line.bn, event.x, 2.8, event.z)
        }
        if (this.damage(event.damage)) return
      } else {
        this.stats.nearMisses++
        this.stats.taka += NEAR_MISS_REWARD
      }
    }
  }

  private handlePedEvents(events: PedEvent[]) {
    for (const event of events) {
      if (event.type==='crowdHit') {
        this.audio.thud()
        this.shake=Math.max(this.shake,.11+event.damage*.025)
        if (this.crowdToast<=0) {
          this.crowdToast=1.35
          if (!event.fromBiker) this.bubbles.show('বাস থামা!',event.x,this.bus.y+2.75,event.z)
        }
        if (this.damage(event.damage)) return
        continue
      }
      if (event.type === 'riderBang') {
        // the knocked-off rider caught up and is pounding on the bus
        this.audio.thud()
        this.audio.scrape(0.4)
        this.shake = Math.max(this.shake, 0.15)
        const line = pick(RIDER_BANG_LINES)
        this.bubbles.show(line.bn, event.x, 2.8, event.z)
        this.stats.taka = Math.max(0, this.stats.taka - 5)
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
        if (event.fatal) this.registerKill(event.x, event.z)
        if (event.hard && this.damage(4)) return
      } else {
        const line = pick(PED_NEAR_MISS_LINES)
        this.bubbles.show(line.bn, event.x, 2.6, event.z)
      }
    }
  }

  /** Grinding along the kerb or a structural wall costs a little health. */
  private handleKerb(dt: number) {
    this.scrapeTimer -= dt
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
  }

  private onBoard = () => {
    this.stats.passengers++
    this.stats.taka += FARE
    this.audio.coin()
  }

  private finishStop() {
    const boarded = this.stop.boardedHere
    if (boarded > 0) {
      this.stats.stopsServed++
      this.callbacks.onToast(`${boarded} aboard · +৳${boarded * FARE}`, 'good')
    }
    this.placeNextStop(this.stop.z - (rand(260, 420)))
  }

  private inPickupZone() {
    return Math.abs(this.bus.z - this.stop.z) < 6 &&
      !this.onFlyover && Math.abs(this.bus.speed) < 2.5 && this.bus.x * this.stop.side > -KERB_LANE_X - 1.4
  }

  private updateStop(dt: number) {
    const stop = this.stop
    const rel = this.bus.z - stop.z
    if (rel <= -300) {
      stop.interrupt()
      this.placeNextStop(this.bus.z - 180)
      return
    }
    const slow = Math.abs(this.bus.speed) < 2.5
    const inZone = Math.abs(rel) < 6

    if (stop.state === 'waiting') {
      if (this.inPickupZone()) {
        stop.state = 'boarding'
        this.boardTimer = 0.6
        if (stop.name && stop.waiting > 0) {
          this.bubbles.show(`${stop.name.bn}! উঠেন উঠেন!`, this.bus.doorX - 0.6, 3.6, this.bus.doorZ, 'call')
        }
      } else if (inZone && slow && !this.hints.lane) {
        this.hints.lane = true
        this.callbacks.onToast(this.stop.side < 0 ? 'Pull up to the left curb.' : 'Turn back for pickup.', 'info')
      }
    } else {
      if (Math.abs(this.bus.speed) > 3 || Math.abs(rel) > 8 ||
          this.bus.x * stop.side < 11 || this.onFlyover) {
        stop.interrupt()
      } else {
        this.boardTimer -= dt
        if (this.boardTimer <= 0 && stop.waiting > 0) {
          stop.sendNext()
          this.boardTimer = 0.28
        }
      }
    }
    stop.update(dt, this.bus.doorX, this.bus.doorZ, this.onBoard)
    if (stop.state === 'boarding' && !stop.waiting && !stop.walking) this.finishStop()
  }

  /** A pedestrian, biker or rickshaw puller killed. Three of them and the police come. */
  private registerKill(x: number, z: number) {
    if (this.status !== 'playing') return
    this.peds.rally(this.world.takeWitnesses(x, z, Math.min(3, this.peds.crowdSpace)))
    this.bubbles.show('ধর! বাস থামা!',this.bus.x,4.25,this.bus.z-3)
    if (this.chaseTimer > 0) {
      this.chaseTimer += CHASE_EXTENSION
      return
    }
    this.kills++
    if (this.kills >= KILLS_FOR_CHASE) {
      this.startChase()
    }
  }

  private startChase() {
    this.chaseTimer = Math.max(CHASE_DURATION,this.chaseTimer)
    this.catchMeter = 0
    this.policeLineTimer = 2.5
    this.chasers.forEach((c,i) => {
      if (!c.active) c.spawn(this.bus,i===0 ? 1 : -1,i===0 ? 50 : 72)
    })
    this.audio.whoop()
  }

  /**
   * The police caught up: they whack the helper hanging off the door and take a fine, but the
   * run goes on and so does the chase.
   */
  private beatHelper(x: number, z: number) {
    const fine = 60
    this.catchMeter = 0
    this.stats.taka = Math.max(0, this.stats.taka - fine)
    this.shake = Math.max(this.shake, 0.4)
    this.audio.whoop()
    if (this.bus.helperAboard) this.bubbles.show('আহ! মাইরেন না স্যার!', x, 3.2, z)
  }

  private nearestChaser() {
    let best = this.chasers.find(c=>c.active) ?? this.chasers[0]
    for (const c of this.chasers) if (c.active && c.distanceTo(this.bus) < best.distanceTo(this.bus)) best = c
    return best
  }

  private updatePursuits(dt: number) {
    const police = this.chasers.filter(c=>c.active)
    const lead = police.find(c=>c.intercept && c.stunned<=0) ?? police.find(c=>c.stunned<=0)
    const movers = this.traffic.movers()
    for (const c of police) {
      c.intercept=c===lead
      if (this.chaseTimer<=0) c.retire(dt,this.bus)
      else c.update(dt,this.bus,this.bus.uturnZone,movers,this.bus.junction?.garden ? this.bus.junction.center : undefined)
    }
    const strikes: PedEvent[] = []
    this.bikers.update(dt,this.bus,this.traffic,this.chasers,
      () => this.startChase(),
      (line,c,speaker) => {
        this.bubbles.show(line,c.x,2.6,c.z,'angry',speaker)
        if (speaker === c.root) this.audio.vehicleHorn('bike',.75,clamp((c.x-this.bus.x)/15,-1,1))
      }, strikes)
    if (strikes.length) this.handlePedEvents(strikes)
    if (this.blastTimer) return
    const active = [...this.chasers.filter(c=>c.active), ...this.bikers.mounted()]
    for (const c of active) {
      const t = this.world.flyoverAt(c.z)
      if (t===null) c.onDeck=false
      else if (t<.08 || c.root.position.y===0 && this.onFlyover && c.distanceTo(this.bus)>24) {
        c.onDeck=Math.abs(c.x)<RAMP_WALL_X && this.onFlyover
      }
      if (c.onDeck && t!==null) {
        const limit=DECK_HALF-.4-c.halfW
        c.x=clamp(c.x,-limit,limit)
        c.root.position.y=deckHeight(t)
      } else c.root.position.y=0
    }
    this.solveContacts(active)
    if (this.chaseTimer>0 && !this.blastTimer) this.updatePolice(dt)
  }

  private playerCollider(): Collider {
    const b=this.bus
    return {
      x:b.x,y:b.y,z:b.z,a:b.yaw,hw:b.halfW,hl:b.halfL,
      vx:b.vx,vz:b.vz,mass:1+Math.min(1,b.passengerCount/45)*.35,
      move(dx,dz) {
        b.nudge(dx,dz)
        this.x=b.x
        this.z=b.z
      },
      strike(dx,dz) {
        this.vx+=dx
        this.vz+=dz
        const forward=dx*Math.sin(b.yaw)-dz*Math.cos(b.yaw)
        b.applyImpulse(dx-forward*Math.sin(b.yaw),forward,clamp(dx*.015,-.11,.11))
      },
    }
  }

  private solveContacts(active:RoadChaser[]) {
    const piers=this.world.pillars()
    if (!active.length && !piers.length) return
    const bus=this.playerCollider()
    const units=active.map(c=>c.collider())
    const traffic=[
      ...this.traffic.colliders(), ...(this.traffic.connectingStreet?.colliders() ?? []),
      ...this.flyoverTraffic.colliders(), ...this.goli.colliders(),
    ]
    const speed=Math.hypot(bus.vx,bus.vz)
    let pierHit=false, playerImpact=0, trafficImpact=0
    // Resolve the whole cluster. A pickup pushed by another pickup can
    // otherwise end the frame inside a third vehicle, pillar or the bus.
    for (let pass=0;pass<(units.length ? 5 : 1);pass++) {
      for (let i=0;i<units.length;i++) {
        const c=active[i], body=units[i]
        for (const v of traffic) {
          const closing=resolve(body,v,pass===0)
          if (closing>trafficImpact && c.distanceTo(this.bus)<50) trafficImpact=closing
        }
        const closing=resolve(body,bus,pass===0)
        if (closing>0) {
          playerImpact=Math.max(playerImpact,closing*(c.isBike ? .46 : 1))
          // A braked patrol can pin the front bumper, but reversing or
          // driving around the truck immediately releases the bus.
          if (c.blocking && !c.isBike && c.speed>=0 && c.speed<4 && this.bus.speed>0 &&
              this.bus.z-c.z>this.bus.halfL && Math.abs(c.x-this.bus.x)<1.6) {
            this.bus.stopAtImpact()
            c.speed=0
          }
        }
        const corner = this.bus.junction && cornerContact(body, this.bus.junction.center)
        if (corner) {
          body.move(-corner.nx*(corner.depth+.01), -corner.nz*(corner.depth+.01))
          if (pass === 0) c.speed *= .8
        }
        if (blockedByPier(body,piers)) {
          if (Math.abs(c.speed)>2) {
            c.stunned=1.25
            if (c.distanceTo(this.bus)<50) trafficImpact=Math.max(trafficImpact,Math.abs(c.speed))
          }
          c.speed=0
        }
        for (let k=0;k<i;k++) resolve(body,units[k],pass===0)
      }
      // Include traffic knocked out of its lane, even after the chase ends.
      if (piers.length && (pass===0 || pass===4)) {
        for (const v of traffic) {
          if (blockedByPier(v,piers)) v.strike(-v.vx,-v.vz,Math.hypot(v.vx,v.vz))
        }
      }
      if (blockedByPier(bus,piers)) pierHit=true
    }
    // A pursuit impact can push a civilian sideways after the junction tick.
    if (active.length && this.bus.junction && Math.abs(this.bus.junction.center-this.bus.z) < 95) {
      this.traffic.separateJunction(this.bus.junction.center)
    }
    for (const c of active) c.sync()
    if (pierHit) {
      this.bus.stopAtImpact()
      if (this.pierCooldown<=0 && speed>.35) {
        this.pierCooldown=.95
        const cost=Math.round(clamp(4+speed*1.3,5,42))
        this.audio.crash()
        this.stats.crashes++
        this.shake=Math.min(1,.25+speed/22)
        this.damage(cost)
      }
    } else if (active.length) this.bus.syncContact()
    if (!this.blastTimer && playerImpact>1.8 && this.pursuitHitCooldown<=0) {
      this.pursuitHitCooldown=.72
      this.audio.crash()
      this.stats.crashes++
      this.shake=Math.min(.9,.14+playerImpact*.04)
      this.damage(clamp(playerImpact*.85,1,22))
    } else if (trafficImpact>3.8 && this.crashSoundCooldown<=0) {
      this.crashSoundCooldown=.7
      this.audio.crash()
    }
  }

  private updatePolice(dt: number) {
    const chaser = this.nearestChaser()
    const dist = chaser.distanceTo(this.bus)
    this.audio.setSiren(1 - clamp((dist - 10) / 100, 0, 0.8))

    // Chasing, ramming from behind or sitting in the adjacent lane cannot
    // force surrender. Both vehicles must stay stopped at the roadblock.
    const blocker=this.chasers.find(c=>c.onDeck===this.onFlyover && c.stops(this.bus))
    this.catchMeter=blocker ? Math.min(1,this.catchMeter+dt/2) : 0

    this.policeLineTimer -= dt
    if (this.policeLineTimer <= 0 && dist < 70) {
      this.policeLineTimer = rand(4, 6.5)
      const line = pick(POLICE_CHASE_LINES)
      this.bubbles.show(line.bn, chaser.x, 3.4, chaser.z, 'angry', chaser.root)
    }

    if (blocker && this.catchMeter >= 1) {
      this.bubbles.show(CHASE_CAUGHT_LINE.bn,blocker.x,blocker.root.position.y+3.4,blocker.z)
      this.endGame('arrested')
    }
  }

  // Check the current camera after rendering, while the models are still
  // positioned on the curved road. The dispatch delay runs independently.
  private updateEscape(dt: number) {
    if (this.chaseTimer <= 0) return
    this.policeVisible = this.chasers.some(c => c.active && !c.outside(this.view, this.bounds))
    if (this.policeVisible) return
    this.chaseTimer = Math.max(0, this.chaseTimer - dt)
    if (this.chaseTimer === 0) {
      for (const c of this.chasers) c.despawn()
      this.catchMeter = 0
      this.kills = 0
      this.audio.setSiren(0)
      this.stats.policeEscapes++
      this.stats.taka += ESCAPE_REWARD
      this.callbacks.onToast(`Escaped · +৳${ESCAPE_REWARD}`, 'good')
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
    this.audio.setEngine(0,false)
    this.emit()
  }

  private updateCamera(dt: number) {
    const bus = this.bus
    const speed = Math.abs(bus.speed)
    const yaw = bus.yaw
    // on the straight the camera only leans a little into turns; when the bus swings
    // right round at a U-turn it follows the heading fully
    const camYawTarget = bus.inSquare ? yaw : Math.abs(yaw) < 0.6 ? yaw * 0.35 : yaw - Math.sign(yaw) * 0.39
    this.camYaw += normalizeAngle(camYawTarget - this.camYaw) * (1 - Math.exp(-dt * 3))
    const turning = bus.inSquare ? 1 : clamp((Math.abs(yaw) - 0.4) / 0.6, 0, 1)

    if (this.blastTimer > 0 || (this.status === 'over' && this.endReason !== 'arrested')) {
      // Frame the door and the rear fire together, including when leaving cockpit view.
      const cos = Math.cos(yaw), sin = Math.sin(yaw)
      // At the curb the rear fire would sit between the camera and door.
      // Approach from the front there, staying on the street side of shops.
      const tight = Math.abs(bus.x-cos*10-sin*7)>16
      const back = tight ? -12 : 7
      const side = tight ? -7 : -10
      this.tmp.set(clamp(bus.x+cos*side-sin*back,-16,16),bus.y+(tight ? 6.7 : 5.75),
        bus.z+sin*side+cos*back)
      this.camPos.lerp(this.tmp,1-Math.exp(-dt*4.5))
      this.tmp.set(bus.x-cos+sin, bus.y+1.45, bus.z-sin-cos)
      this.camLook.lerp(this.tmp,1-Math.exp(-dt*6))
    } else if (this.cameraMode === 'cockpit') {
      bus.driverView(this.eye, this.eyeLook)
      this.camPos.copy(this.eye)
      this.camLook.copy(this.eyeLook)
    } else if (this.cameraMode !== 'close' && this.bikers.onFootCount && speed < .5) {
      // Show the door and the parked motorcycles. Stay on the open side
      // when stopped against the kerb, and release the view on pull-away.
      const sin = Math.sin(yaw), cos = Math.cos(yaw)
      const side = bus.x-8*cos-11*sin < -16 ? 8 : -8
      this.tmp.set(clamp(bus.x+side*cos-11*sin,-16,16),bus.y+6.2,bus.z+side*sin+11*cos)
      this.camPos.lerp(this.tmp,1-Math.exp(-dt*2.5))
      this.tmp.set(bus.x, bus.y+1.25, bus.z)
      this.camLook.lerp(this.tmp,1-Math.exp(-dt*3))
    } else {
      const close = this.cameraMode === 'close'
      // Give the flanks and rear bumper more screen space during a pursuit.
      const crowd = this.peds.crowdTime > 0 || this.bikers.onFootCount > 0
      const pursuit = this.chaseTimer > 0 || this.bikers.remaining > 0
      const back = close ? 8.8 + speed * 0.05 : crowd ? 14.7 + speed * 0.08 :
        pursuit ? 17 + speed * 0.05 : 13.5 + speed * 0.08
      const height = close ? 4.4 + speed * 0.025 : crowd || pursuit ?
        7.35 + speed * 0.012 : 6.2 + speed * 0.04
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
      const ahead = close ? 12 : crowd ? 5 : pursuit ? 9 : 14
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
    this.camera.position.x+=this.world.offset(bus.z)
    this.tmp.copy(this.camLook)
    this.tmp.x+=this.world.offset(bus.z)
    this.camera.lookAt(this.tmp)

    this.sun.target.position.set(bus.x + this.world.offset(bus.z), 0, bus.z - 10)
    this.sun.position.copy(this.sun.target.position).add(this.sunOffset)

    const night = this.atmosphere.night
    this.headlight.intensity = night * 56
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
      graphics: this.graphics,
      status: this.status,
      taka: s.taka,
      health: s.health,
      heat: this.kills / KILLS_FOR_CHASE,
      kills: this.kills,
      killsForChase: KILLS_FOR_CHASE,
      busModel: this.busModel,
      crowdTime: this.peds.crowdTime,
      bikeTimeLeft: this.bikers.remaining,
      policeVisible: this.policeVisible,
      bikersVisible: this.bikers.inView,
      crowdVisible: this.peds.inView,
      chaseTimeLeft: this.chaseTimer > 0 ? this.chaseTimer : null,
      catchProgress: this.catchMeter,
      roadblock: this.chaseTimer>0 && this.chasers.some(c=>c.active && c.blocking),
      policeDistance: this.chaseTimer > 0 ? Math.round(this.nearestChaser().distanceTo(this.bus)) : null,
      policeEscapes: s.policeEscapes,
      speedKmh: Math.round(Math.abs(this.bus.speed) * 3.6),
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
      junction: this.approach(),
      uturnDistance: this.status === 'playing' ? this.uturnDistance() : null,
      wrongWay: this.wrongWay,
      hardBraking: this.bus.skidding,
      railCrossing: this.status === 'playing' ? this.crossing.status(this.bus.z) : null,
      onFlyover: this.onFlyover,
      flyoverAhead: this.status === 'playing' ? this.flyoverAhead() : null,
    })
  }
}
