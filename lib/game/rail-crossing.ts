import * as THREE from 'three'
import { damp, MEDIAN_HALF_WIDTH, pick, rand, ROAD_HALF_WIDTH } from './constants'
import { HALF_PI, PartBuilder } from './geo'
import type { GameMaterials } from './materials'
import { seatedPersonGeometry } from './models'
import type { Obstacle } from './pedestrians'
import { createLabelTexture, drawFitted } from './textures'

/** Distance from the middle of the track to each boom gate. */
const GATE_OFFSET = 7.5
const TRAIN_HALF_W = 1.55
const RAIL_TOP = 0.12
const BOOM_Y = 1.05
const BOOM_UP = 1.42
const BOOM_LENGTH = ROAD_HALF_WIDTH - MEDIAN_HALF_WIDTH + 0.2
const PIVOT_X = ROAD_HALF_WIDTH + 0.55
/** Seconds for the gateman to wind a boom fully down or up. */
const GATE_TIME = 3.2
const TRAIN_SPEED = 21
const TRAIN_START = 145
const LOCO_LENGTH = 17
const COACH_LENGTH = 15
const COACH_GAP = 0.8
const COACHES = 8
const TRAIN_LENGTH = LOCO_LENGTH + COACHES * (COACH_LENGTH + COACH_GAP)
/** How close the bus has to get before the gateman starts closing up. */
const TRIGGER_DISTANCE = 190

export type CrossingPhase = 'idle' | 'closing' | 'closed' | 'opening' | 'done'

export type CrossingEvent =
  | { type: 'warning' }
  | { type: 'bell'; volume: number }
  | { type: 'trainHorn'; volume: number }
  | { type: 'gateBlocked' }
  | { type: 'gateBroken'; x: number; z: number; speed: number }
  /** dirX is the train's direction of travel in world x. */
  | { type: 'trainHit'; x: number; z: number; dirX: number }

interface CrossingBus {
  x: number
  z: number
  yaw: number
  speed: number
  vx: number
  vz: number
  halfW: number
  halfL: number
  applyImpulse: (dvx: number, dSpeed: number, yawKick: number) => void
  nudge: (dx: number, dz: number) => void
}

interface Boom {
  /** -1: our carriageway (pivot on the left kerb), 1: the oncoming one. */
  side: -1 | 1
  pivot: THREE.Group
  arm: THREE.Group
  pole: THREE.Mesh
  broken: boolean
  debris: { pos: THREE.Vector3; vel: THREE.Vector3; spin: THREE.Vector3; resting: boolean } | null
}

/** The bit of boom nearest the pivot that survives when a bus smashes through. */
const STUB_LENGTH = 1.6
const POLE_LENGTH = BOOM_LENGTH - STUB_LENGTH

/** The long striped pole beyond the stub, centred on its own middle so it tumbles nicely. */
function poleGeometry() {
  const b = new PartBuilder()
  const seg = 0.9
  for (let i = 0; i * seg < POLE_LENGTH; i++) {
    const len = Math.min(seg, POLE_LENGTH - i * seg)
    b.box(len, 0.16, 0.14, i % 2 === 0 ? '#f4f1ea' : '#d7262e', { x: -POLE_LENGTH / 2 + i * seg + len / 2 })
  }
  // little hanging skirt tag at the tip
  b.box(0.08, 0.35, 0.05, '#d7262e', { x: POLE_LENGTH / 2 - 0.3, y: -0.25 })
  return b.build()
}

function stubGeometry() {
  const b = new PartBuilder()
  b.box(0.9, 0.42, 0.36, '#3a3a3a', { x: -0.55 })
  b.box(0.9, 0.16, 0.14, '#d7262e', { x: 0.45 })
  b.box(0.7, 0.16, 0.14, '#f4f1ea', { x: 1.25 })
  // splintered end
  b.box(0.1, 0.12, 0.1, '#c9b28a', { x: STUB_LENGTH - 0.02, rz: 0.5 })
  return b.build()
}

function gatemanBody() {
  const b = new PartBuilder()
  const khaki = '#b59a5b'
  const skin = '#7a4e33'
  b.cyl(0.2, 0.26, 0.85, 6, '#3f3a2c', { y: 0.425 })
  b.box(0.5, 0.62, 0.3, khaki, { y: 1.16 })
  b.box(0.52, 0.06, 0.32, '#4a2f1a', { y: 0.88 })
  b.box(0.13, 0.52, 0.15, khaki, { x: -0.32, y: 1.14 })
  b.box(0.11, 0.12, 0.12, skin, { x: -0.32, y: 0.84 })
  b.ico(0.17, skin, { y: 1.63 }, 1)
  // white moustache and the railway cap
  b.box(0.16, 0.03, 0.04, '#e8e4dc', { y: 1.58, z: -0.16 })
  b.cyl(0.19, 0.18, 0.12, 8, '#26375a', { y: 1.78 })
  b.box(0.3, 0.03, 0.14, '#111111', { y: 1.74, z: -0.18 })
  return b.build().scale(0.91, 0.91, 0.91)
}

/** Right arm hanging from the shoulder (origin), holding a red flag. */
function gatemanArm() {
  const b = new PartBuilder()
  b.box(0.13, 0.52, 0.15, '#b59a5b', { y: -0.26 })
  b.box(0.11, 0.12, 0.12, '#7a4e33', { y: -0.56 })
  b.cyl(0.015, 0.015, 0.9, 4, '#6b4a32', { y: -0.6, z: -0.3, rx: HALF_PI })
  b.box(0.02, 0.42, 0.5, '#d7262e', { y: -0.42, z: -0.62 })
  return b.build().scale(0.91, 0.91, 0.91)
}

function trackGeometry() {
  const b = new PartBuilder()
  const far = 280
  // concrete crossing slab across the road and footpaths
  b.box((ROAD_HALF_WIDTH + 3.4) * 2, 0.05, 4.4, '#77726a', { y: 0.025 })
  b.box((ROAD_HALF_WIDTH + 3.4) * 2, 0.02, 0.18, '#2a2a2a', { y: 0.055, z: 2.2 })
  b.box((ROAD_HALF_WIDTH + 3.4) * 2, 0.02, 0.18, '#2a2a2a', { y: 0.055, z: -2.2 })
  for (const s of [-1, 1]) {
    const inner = ROAD_HALF_WIDTH + 3.4
    const len = far - inner
    const cx = s * (inner + len / 2)
    b.box(len, 0.14, 3.6, '#7d7468', { x: cx, y: -0.03 })
    for (let x = inner + 0.3; x < 140; x += 0.7) {
      b.box(0.26, 0.08, 2.6, '#5b4636', { x: s * x, y: 0.04 })
    }
  }
  for (const z of [-0.84, 0.84]) {
    b.box(far * 2, 0.1, 0.09, '#8e9399', { y: RAIL_TOP - 0.05, z })
  }
  // painted stop lines before both gates, and the yellow box over the track
  b.box(ROAD_HALF_WIDTH - MEDIAN_HALF_WIDTH - 0.4, 0.02, 0.45, '#f1eee6', {
    x: -(ROAD_HALF_WIDTH + MEDIAN_HALF_WIDTH) / 2,
    y: 0.014,
    z: GATE_OFFSET + 1.4,
  })
  b.box(ROAD_HALF_WIDTH - MEDIAN_HALF_WIDTH - 0.4, 0.02, 0.45, '#f1eee6', {
    x: (ROAD_HALF_WIDTH + MEDIAN_HALF_WIDTH) / 2,
    y: 0.014,
    z: -GATE_OFFSET - 1.4,
  })
  for (let i = 0; i < 12; i++) {
    const x = -ROAD_HALF_WIDTH + 1.2 + i * 2.5
    b.box(0.3, 0.02, 7, '#e8b71a', { x, y: 0.013, ry: 0.6 })
  }

  // boom posts with warning lamps, and the gateman's winch
  for (const s of [-1, 1]) {
    const z = -s * GATE_OFFSET
    const x = s * PIVOT_X
    b.box(0.32, BOOM_Y + 0.3, 0.32, '#e8e4da', { x, y: (BOOM_Y + 0.3) / 2, z })
    b.box(0.34, 0.12, 0.34, '#d7262e', { x, y: BOOM_Y * 0.5, z })
    // lamp post facing the approaching traffic
    const lz = z - s * 0.9
    b.cyl(0.07, 0.07, 3.4, 6, '#2b2b2b', { x: x + s * 0.5, y: 1.7, z: lz })
    b.box(1.2, 0.5, 0.12, '#1a1a1a', { x: x + s * 0.5, y: 3.0, z: lz })
    // X shaped crossbuck sign
    b.box(1.5, 0.22, 0.05, '#f4f1ea', { x: x + s * 0.5, y: 3.75, z: lz, rz: 0.6 })
    b.box(1.5, 0.22, 0.05, '#f4f1ea', { x: x + s * 0.5, y: 3.75, z: lz, rz: -0.6 })
  }
  // winch on our side, next to the gateman
  b.box(0.2, 1.0, 0.2, '#4a4a4a', { x: -PIVOT_X - 0.8, y: 0.75, z: GATE_OFFSET + 0.8 })
  b.cyl(0.32, 0.32, 0.08, 12, '#2f5d4a', { x: -PIVOT_X - 0.8, y: 1.2, z: GATE_OFFSET + 0.65, rx: HALF_PI })

  // gateman's hut
  const hx = -ROAD_HALF_WIDTH - 5.2
  const hz = GATE_OFFSET - 2.2
  b.box(2.4, 2.4, 2.6, '#e9d9a6', { x: hx, y: 1.2, z: hz })
  b.box(2.42, 0.35, 2.62, '#c8102e', { x: hx, y: 0.4, z: hz })
  b.box(0.9, 1.8, 0.06, '#3b2a1f', { x: hx + 0.4, y: 0.9, z: hz + 1.31 })
  b.box(0.06, 0.6, 0.8, '#22303b', { x: hx + 1.21, y: 1.6, z: hz })
  b.box(2.9, 0.08, 3.1, '#8e9399', { x: hx, y: 2.5, z: hz, rz: 0.08 })
  // a bench and a kettle on the hut step
  b.box(1.2, 0.08, 0.4, '#7a5236', { x: hx + 1.6, y: 0.45, z: hz + 1.8 })
  b.cyl(0.1, 0.12, 0.2, 8, '#bfc5ca', { x: hx + 1.9, y: 0.59, z: hz + 1.8 })
  return b.build()
}

function trainGeometry() {
  const b = new PartBuilder()
  const axle = (x: number) => {
    for (const z of [-1.2, 1.2]) {
      b.cyl(0.5, 0.5, 0.14, 10, '#1b1b1d', { x, y: RAIL_TOP + 0.5, z, rx: HALF_PI })
    }
  }
  // locomotive: head at x = 0, body back towards -x
  const red = '#d4501f'
  const yellow = '#f2c230'
  b.box(LOCO_LENGTH - 0.4, 0.5, 2.7, '#2a2a2a', { x: -LOCO_LENGTH / 2, y: RAIL_TOP + 1.0 })
  b.box(1.6, 1.8, 2.9, yellow, { x: -0.8, y: RAIL_TOP + 2.0 })
  b.box(3.2, 3.0, 3.0, red, { x: -3.2, y: RAIL_TOP + 2.75 })
  b.box(0.06, 0.8, 2.6, '#22303b', { x: -1.57, y: RAIL_TOP + 3.55 })
  b.box(0.06, 0.5, 2.0, '#22303b', { x: 0.01, y: RAIL_TOP + 2.45 })
  b.box(LOCO_LENGTH - 4.8, 2.6, 2.7, red, { x: -4.8 - (LOCO_LENGTH - 4.8) / 2, y: RAIL_TOP + 2.55 })
  b.box(LOCO_LENGTH - 4.8, 0.3, 2.74, yellow, { x: -4.8 - (LOCO_LENGTH - 4.8) / 2, y: RAIL_TOP + 1.75 })
  b.box(3.24, 0.3, 3.04, yellow, { x: -3.2, y: RAIL_TOP + 1.75 })
  b.box(LOCO_LENGTH - 6, 0.25, 2.0, '#6d6d6d', { x: -5 - (LOCO_LENGTH - 6) / 2, y: RAIL_TOP + 4.0 })
  b.ico(0.22, '#fff4c2', { x: 0.05, y: RAIL_TOP + 2.75 }, 1)
  b.box(0.1, 0.25, 2.9, '#1a1a1a', { x: 0.02, y: RAIL_TOP + 1.25 })
  for (const x of [-2.2, -3.6, -5.0, -12.0, -13.4, -14.8]) axle(x)

  // passenger coaches in Bangladesh Railway green with a yellow stripe
  const green = '#2f6b45'
  const cream = '#e9e2c8'
  const riders = [0, 2, 4, 5, 7].map((v) => seatedPersonGeometry(v * 3 + 1))
  for (let i = 0; i < COACHES; i++) {
    const end = -LOCO_LENGTH - COACH_GAP - i * (COACH_LENGTH + COACH_GAP)
    const cx = end - COACH_LENGTH / 2
    b.box(COACH_LENGTH - 1, 0.4, 2.5, '#2a2a2a', { x: cx, y: RAIL_TOP + 1.0 })
    b.box(COACH_LENGTH, 2.7, 3.0, green, { x: cx, y: RAIL_TOP + 2.55 })
    b.box(COACH_LENGTH - 1.6, 0.8, 3.04, '#1e2b36', { x: cx, y: RAIL_TOP + 2.75 })
    for (let k = 0; k < 11; k++) {
      b.box(0.3, 0.8, 3.06, cream, { x: end - 1.1 - k * 1.28, y: RAIL_TOP + 2.75 })
    }
    b.box(COACH_LENGTH + 0.02, 0.16, 3.04, yellow, { x: cx, y: RAIL_TOP + 1.8 })
    b.box(COACH_LENGTH - 0.2, 0.28, 2.7, '#8f948f', { x: cx, y: RAIL_TOP + 4.0 })
    for (const dx of [0.5, COACH_LENGTH - 0.5]) {
      b.box(0.9, 1.9, 3.06, '#1a1f1c', { x: end - dx, y: RAIL_TOP + 2.2 })
    }
    b.box(COACH_GAP + 0.2, 2.2, 1.6, '#2a2a2a', { x: end + COACH_GAP / 2, y: RAIL_TOP + 2.3 })
    for (const dx of [2.0, 3.2, COACH_LENGTH - 3.2, COACH_LENGTH - 2.0]) axle(end - dx)
    // Dhaka trains always carry a few people on the roof
    if (i % 2 === 1 || i === COACHES - 2) {
      const count = 3 + (i % 3)
      for (let r = 0; r < count; r++) {
        b.addTemplate(riders[(i + r) % riders.length], {
          x: end - 1.5 - r * ((COACH_LENGTH - 3) / count),
          y: RAIL_TOP + 4.15,
          z: (r % 2 === 0 ? -1 : 1) * rand(0.3, 0.9),
          ry: (r % 2 === 0 ? -1 : 1) * HALF_PI + rand(-0.4, 0.4),
        })
      }
    }
  }
  for (const g of riders) g.dispose()
  return b.build()
}

/**
 * A level crossing over the road: broad-gauge track, red and white boom gates on both
 * carriageways, an old gateman winding them up and down, and the intercity thundering past.
 * Everything is built in a local frame centred on the track; after a U-turn the whole
 * crossing is turned round with the rest of the street.
 */
export class RailCrossing {
  readonly group = new THREE.Group()
  z = 0
  phase: CrossingPhase = 'idle'
  placed = false
  /** 0 = boom down across the road, 1 = fully up. */
  private gate = 1
  private flipped = false
  private booms: Boom[] = []
  private track: THREE.Mesh
  private train: THREE.Mesh
  private trainX = 0
  private trainDir: 1 | -1 = 1
  private trainRunning = false
  private hornsPlayed = 0
  private bellTimer = 0
  private hitDone = false
  private time = 0
  private gateman: THREE.Group
  private gatemanArm: THREE.Mesh
  private lampA: THREE.MeshBasicMaterial
  private lampB: THREE.MeshBasicMaterial
  private signTexture: ReturnType<typeof createLabelTexture>
  private signMaterial: THREE.MeshLambertMaterial
  private geometries: THREE.BufferGeometry[] = []

  constructor(
    mats: GameMaterials,
    font: string,
  ) {
    const trackGeo = trackGeometry()
    this.track = new THREE.Mesh(trackGeo, mats.vertex)
    this.track.receiveShadow = true
    this.track.castShadow = true
    this.group.add(this.track)

    const trainGeo = trainGeometry()
    this.train = new THREE.Mesh(trainGeo, mats.vertex)
    this.train.castShadow = true
    this.train.visible = false
    this.group.add(this.train)

    const boomGeo = poleGeometry()
    const stubGeo = stubGeometry()
    this.geometries.push(trackGeo, trainGeo, boomGeo, stubGeo)
    for (const side of [-1, 1] as const) {
      const pivot = new THREE.Group()
      pivot.position.set(side * PIVOT_X, BOOM_Y, -side * GATE_OFFSET)
      pivot.rotation.y = side < 0 ? 0 : Math.PI
      const arm = new THREE.Group()
      const stub = new THREE.Mesh(stubGeo, mats.vertex)
      const pole = new THREE.Mesh(boomGeo, mats.vertex)
      stub.castShadow = true
      pole.castShadow = true
      arm.add(stub, pole)
      pivot.add(arm)
      this.group.add(pivot)
      this.booms.push({ side, pivot, arm, pole, broken: false, debris: null })
    }

    // lamps flash alternately while a train is due
    this.lampA = new THREE.MeshBasicMaterial({ color: '#3a0d0d' })
    this.lampB = new THREE.MeshBasicMaterial({ color: '#3a0d0d' })
    const lampGeo = new THREE.CircleGeometry(0.17, 14)
    this.geometries.push(lampGeo)
    for (const s of [-1, 1]) {
      const x = s * PIVOT_X + s * 0.5
      const z = -s * GATE_OFFSET - s * 0.9 - s * 0.07
      for (const [dx, mat] of [[-0.3, this.lampA], [0.3, this.lampB]] as const) {
        const lamp = new THREE.Mesh(lampGeo, mat)
        lamp.position.set(x + dx * (s < 0 ? 1 : -1), 3.0, z)
        lamp.rotation.y = s < 0 ? 0 : Math.PI
        this.group.add(lamp)
      }
    }

    this.signTexture = createLabelTexture(512, 160)
    const { ctx } = this.signTexture
    ctx.fillStyle = '#f6b21b'
    ctx.fillRect(0, 0, 512, 160)
    ctx.strokeStyle = '#1a1a1a'
    ctx.lineWidth = 10
    ctx.strokeRect(6, 6, 500, 148)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#1a1a1a'
    drawFitted(ctx, 'সাবধান! রেলক্রসিং', 256, 66, 470, 64, 800, font)
    drawFitted(ctx, 'RAILWAY CROSSING', 256, 124, 440, 32, 700, font)
    this.signTexture.texture.needsUpdate = true
    this.signMaterial = new THREE.MeshLambertMaterial({ map: this.signTexture.texture })
    const signGeo = new THREE.PlaneGeometry(2.6, 0.8)
    this.geometries.push(signGeo)
    for (const s of [-1, 1]) {
      const sign = new THREE.Mesh(signGeo, this.signMaterial)
      sign.position.set(s * (PIVOT_X + 0.5), 2.3, -s * (GATE_OFFSET + 0.97))
      sign.rotation.y = s < 0 ? 0 : Math.PI
      this.group.add(sign)
    }

    this.gateman = new THREE.Group()
    const bodyGeo = gatemanBody()
    const armGeo = gatemanArm()
    this.geometries.push(bodyGeo, armGeo)
    const body = new THREE.Mesh(bodyGeo, mats.vertex)
    body.castShadow = true
    this.gatemanArm = new THREE.Mesh(armGeo, mats.vertex)
    this.gatemanArm.position.set(0.32 * 0.91, 1.4 * 0.91, 0)
    this.gateman.add(body, this.gatemanArm)
    this.gateman.position.set(-PIVOT_X - 1.1, 0.25, GATE_OFFSET + 1.5)
    this.gateman.rotation.y = -HALF_PI * 0.6
    this.group.add(this.gateman)

    this.group.visible = false
  }

  get trainCrossing() {
    return this.trainRunning
  }

  /** Lay the crossing across the road at world z, gates up and no train yet. */
  place(z: number) {
    this.z = z
    this.flipped = false
    this.placed = true
    this.phase = 'idle'
    this.gate = 1
    this.trainRunning = false
    this.train.visible = false
    this.hitDone = false
    this.hornsPlayed = 0
    for (const boom of this.booms) this.repair(boom)
    this.group.visible = true
    this.syncTransform()
  }

  hide() {
    this.placed = false
    this.group.visible = false
    this.trainRunning = false
  }

  flip(zc: number) {
    this.z = 2 * zc - this.z
    this.flipped = !this.flipped
    this.syncTransform()
  }

  private syncTransform() {
    this.group.position.set(0, 0, this.z)
    this.group.rotation.y = this.flipped ? Math.PI : 0
  }

  private toLocal(x: number, z: number) {
    return this.flipped ? { x: -x, z: this.z - z } : { x, z: z - this.z }
  }

  private toWorld(x: number, z: number) {
    return this.flipped ? { x: -x, z: this.z - z } : { x, z: this.z + z }
  }

  /** World position of the gateman's head, for his speech bubble. */
  gatemanPosition() {
    const p = this.toWorld(this.gateman.position.x, this.gateman.position.z)
    return { x: p.x, y: 2.6, z: p.z }
  }

  private repair(boom: Boom) {
    boom.broken = false
    boom.debris = null
    boom.arm.add(boom.pole)
    boom.pole.position.set(STUB_LENGTH + POLE_LENGTH / 2, 0, 0)
    boom.pole.rotation.set(0, 0, 0)
  }

  /** Where traffic has to stop: the lowered booms, and the edge of the track while a train is due. */
  obstacles(): Obstacle[] {
    if (!this.placed || this.phase === 'idle' || this.phase === 'done') return []
    const out: Obstacle[] = []
    const halfW = (ROAD_HALF_WIDTH - MEDIAN_HALF_WIDTH) / 2
    const cx = (ROAD_HALF_WIDTH + MEDIAN_HALF_WIDTH) / 2
    const gateShut = this.gate < 0.75
    for (const boom of this.booms) {
      const lx = boom.side * cx
      if (gateShut && !boom.broken) {
        const p = this.toWorld(lx, -boom.side * (GATE_OFFSET + 0.5))
        out.push({ x: p.x, z: p.z, halfW, halfL: 0.3 })
      }
      if (this.phase !== 'opening' || this.trainRunning) {
        const p = this.toWorld(lx, -boom.side * (TRAIN_HALF_W + 1.4))
        out.push({ x: p.x, z: p.z, halfW, halfL: 0.3 })
      }
    }
    return out
  }

  update(dt: number, bus: CrossingBus, playing: boolean, events: CrossingEvent[]) {
    if (!this.placed) return
    this.time += dt
    const ahead = bus.z - this.z

    if (this.phase === 'idle' && playing && ahead > 0 && ahead < TRIGGER_DISTANCE) {
      this.phase = 'closing'
      this.trainDir = Math.random() < 0.5 ? 1 : -1
      this.trainX = -this.trainDir * TRAIN_START
      this.trainRunning = true
      this.train.visible = true
      this.train.rotation.y = this.trainDir > 0 ? 0 : Math.PI
      this.hornsPlayed = 0
      this.bellTimer = 0
      events.push({ type: 'warning' })
    }

    if (this.phase === 'closing') {
      this.gate = Math.max(0, this.gate - dt / GATE_TIME)
      if (this.gate === 0) this.phase = 'closed'
    } else if (this.phase === 'opening') {
      this.gate = Math.min(1, this.gate + dt / GATE_TIME)
      if (this.gate === 1) this.phase = 'done'
    }

    const nearness = Math.max(0, 1 - Math.abs(ahead) / 220)
    this.updateTrain(dt, nearness, events)
    if (this.phase === 'closed' && !this.trainRunning) this.phase = 'opening'
    if (this.phase === 'closed' || this.phase === 'closing') {
      // keep the gates down until the last coach is clear of the road
      const tail = this.trainX - this.trainDir * TRAIN_LENGTH
      if (this.phase === 'closed' && this.trainDir * tail > ROAD_HALF_WIDTH + 25) this.phase = 'opening'
    }

    const warning = this.phase === 'closing' || this.phase === 'closed'
    if (warning) {
      this.bellTimer -= dt
      if (this.bellTimer <= 0) {
        this.bellTimer = 0.55
        if (nearness > 0.05) events.push({ type: 'bell', volume: nearness })
      }
    }
    const flash = (warning || this.phase === 'opening') && Math.floor(this.time * 2.4) % 2 === 0
    const lit = warning || this.phase === 'opening'
    this.lampA.color.set(lit && flash ? '#ff2a1a' : '#3a0d0d')
    this.lampB.color.set(lit && !flash ? '#ff2a1a' : '#3a0d0d')

    for (const boom of this.booms) {
      boom.arm.rotation.z = BOOM_UP * this.gate
      if (playing) this.checkBoom(boom, bus, events)
      this.updateDebris(boom, dt)
    }
    if (playing) this.checkTrain(bus, events)
    this.animateGateman(dt)
  }

  private updateTrain(dt: number, nearness: number, events: CrossingEvent[]) {
    if (!this.trainRunning) return
    this.trainX += this.trainDir * TRAIN_SPEED * dt
    this.train.position.set(this.trainX, 0, 0)
    const headDist = -this.trainDir * this.trainX
    // two long blasts on the approach, like every Bangladesh Railway driver
    if (this.hornsPlayed === 0 && headDist < 120) {
      this.hornsPlayed = 1
      events.push({ type: 'trainHorn', volume: 0.5 + nearness * 0.5 })
    } else if (this.hornsPlayed === 1 && headDist < 45) {
      this.hornsPlayed = 2
      events.push({ type: 'trainHorn', volume: 0.6 + nearness * 0.4 })
    }
    const tail = this.trainX - this.trainDir * TRAIN_LENGTH
    if (this.trainDir * tail > 300) {
      this.trainRunning = false
      this.train.visible = false
    }
  }

  private busBox(bus: CrossingBus) {
    const local = this.toLocal(bus.x, bus.z)
    const c = Math.abs(Math.cos(bus.yaw))
    const s = Math.abs(Math.sin(bus.yaw))
    return {
      x: local.x,
      z: local.z,
      hx: bus.halfW * c + bus.halfL * s,
      hz: bus.halfL * c + bus.halfW * s,
    }
  }

  private checkBoom(boom: Boom, bus: CrossingBus, events: CrossingEvent[]) {
    if (boom.broken || this.gate > 0.45) return
    const box = this.busBox(bus)
    const gz = -boom.side * GATE_OFFSET
    if (Math.abs(box.z - gz) > box.hz + 0.15) return
    const reach = BOOM_LENGTH * Math.cos(BOOM_UP * this.gate)
    const x0 = boom.side < 0 ? -PIVOT_X : PIVOT_X - reach
    const x1 = boom.side < 0 ? -PIVOT_X + reach : PIVOT_X
    if (box.x + box.hx < x0 || box.x - box.hx > x1) return

    const speed = Math.abs(bus.speed)
    if (speed < 3.5) {
      // a gentle nudge: the boom holds and the bus stops against it
      const localVz = this.flipped ? -bus.vz : bus.vz
      const fromAbove = box.z > gz
      const overlap = box.hz + 0.15 - Math.abs(box.z - gz)
      const pushLocal = fromAbove ? overlap : -overlap
      bus.nudge(0, this.flipped ? -pushLocal : pushLocal)
      if ((fromAbove && localVz < 0) || (!fromAbove && localVz > 0)) bus.applyImpulse(0, -bus.speed, 0)
      events.push({ type: 'gateBlocked' })
      return
    }

    boom.broken = true
    // the pole snaps off and goes flying in the direction the bus was driving
    this.group.updateWorldMatrix(true, true)
    this.group.attach(boom.pole)
    const lv = this.flipped ? { x: -bus.vx, z: -bus.vz } : { x: bus.vx, z: bus.vz }
    boom.debris = {
      pos: boom.pole.position.clone(),
      vel: new THREE.Vector3(lv.x * 0.6 + rand(-2, 2), rand(4, 7), lv.z * 0.75),
      spin: new THREE.Vector3(rand(-3, 3), rand(-6, 6), rand(-4, 4)),
      resting: false,
    }
    const hit = this.toWorld(box.x, gz)
    events.push({ type: 'gateBroken', x: hit.x, z: hit.z, speed })
  }

  private updateDebris(boom: Boom, dt: number) {
    const d = boom.debris
    if (!d || d.resting) return
    d.vel.y -= 18 * dt
    d.pos.addScaledVector(d.vel, dt)
    boom.pole.rotation.x += d.spin.x * dt
    boom.pole.rotation.y += d.spin.y * dt
    boom.pole.rotation.z += d.spin.z * dt
    if (d.pos.y < 0.1) {
      d.pos.y = 0.1
      d.vel.multiplyScalar(0.35)
      d.vel.y = Math.abs(d.vel.y) * 0.3
      d.spin.multiplyScalar(0.4)
      if (d.vel.lengthSq() < 0.6) {
        d.resting = true
        boom.pole.rotation.x = 0
        boom.pole.rotation.z = 0
      }
    }
    boom.pole.position.copy(d.pos)
  }

  private checkTrain(bus: CrossingBus, events: CrossingEvent[]) {
    if (!this.trainRunning || this.hitDone) return
    const box = this.busBox(bus)
    if (Math.abs(box.z) > box.hz + TRAIN_HALF_W) return
    const head = this.trainX
    const tail = head - this.trainDir * TRAIN_LENGTH
    const x0 = Math.min(head, tail)
    const x1 = Math.max(head, tail)
    if (box.x + box.hx < x0 || box.x - box.hx > x1) return
    this.hitDone = true
    events.push({ type: 'trainHit', x: bus.x, z: bus.z, dirX: this.flipped ? -this.trainDir : this.trainDir })
  }

  private animateGateman(dt: number) {
    const arm = this.gatemanArm
    if (this.phase === 'closing' || this.phase === 'opening') {
      // winding the winch round and round
      arm.rotation.x = -1.1 + Math.sin(this.time * 7) * 0.7
      arm.rotation.z = 0.2
      this.gateman.position.y = 0.25 + Math.abs(Math.sin(this.time * 7)) * 0.03
    } else if (this.phase === 'closed') {
      // red flag held high at the approaching traffic
      arm.rotation.x = damp(arm.rotation.x, 0, 6, dt)
      arm.rotation.z = damp(arm.rotation.z, 2.7 + Math.sin(this.time * 5) * 0.25, 6, dt)
      this.gateman.position.y = 0.25
    } else {
      arm.rotation.x = damp(arm.rotation.x, 0, 4, dt)
      arm.rotation.z = damp(arm.rotation.z, 0.05, 4, dt)
      this.gateman.position.y = 0.25
    }
  }

  /** Phrase for the HUD: what the crossing ahead is doing. */
  status(busZ: number) {
    if (!this.placed) return null
    const distance = busZ - this.z
    if (distance < -20 || distance > 260) return null
    return { distance: Math.max(0, Math.round(distance)), closed: this.phase === 'closing' || this.phase === 'closed' }
  }

  dispose() {
    for (const g of this.geometries) g.dispose()
    this.lampA.dispose()
    this.lampB.dispose()
    this.signMaterial.dispose()
    this.signTexture.texture.dispose()
  }
}

export const GATEMAN_LINES = [
  { bn: 'আরে আরে! গেট ভাঙলেন ক্যান?!', roman: 'Are are! Gate bhanglen keno?!' },
  { bn: 'থামেন! ট্রেন আসতেছে!', roman: 'Thamen! Train ashtese!' },
  { bn: 'পাগল নাকি? গেট আমার!', roman: 'Pagol naki? Gate amar!' },
]
export const pickGatemanLine = () => pick(GATEMAN_LINES)
