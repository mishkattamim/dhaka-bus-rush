import type { Box } from './contacts'
import * as THREE from 'three'
import { Divider } from './divider'
import { junction, metroSpan, metroTrain, stationAccess, JUNCTION_HALF } from './landmarks'
import { LANE_LINES, MEDIAN_HALF_WIDTH, pick, rand, randInt, ROAD_HALF_WIDTH, ROADSIDE_SHIFT } from './constants'
import { HALF_PI, PartBuilder, type Transform } from './geo'
import type { GameMaterials } from './materials'
import type { ModelLibrary } from './models'
import { MURAL_COUNT, muralUvRect, roadSignUvRect, SIGNS, signUvRect } from './textures'

export const CHUNK_LENGTH = 40
const CHUNK_COUNT = 13
/** Road kept behind the bus, so turning around still shows a street. */
const KEEP_BEHIND = 195
/** The U-turn opening in a U-turn chunk, in chunk-local z. */
const UTURN_FROM = -2
const UTURN_TO = -38
const ZEBRA_HALF = 1.6
const POLE_Z = [-1, -21]
const POLE_X = 8.6 + ROADSIDE_SHIFT
const BUILDING_LINE = 11 + ROADSIDE_SHIFT
const SIDEWALK_Y = 0.25
const MEDIAN_Y = 0.32

const BUILDING_TINTS = [
  '#e8dcc4', '#d9c7a7', '#c9d6cf', '#e3b5a4', '#b7c9d9',
  '#f0e3b2', '#d4d4cc', '#c7b8d6', '#e6c79c', '#a9c2a8',
]
const TOWER_TINTS = ['#cfd6d9', '#b9c4c9', '#e2dccf', '#a7b4bb', '#d8cbb5', '#c4cfc0']
const AWNINGS = ['#c8102e', '#0b6e4f', '#1f4e9c', '#f6b21b', '#e76f51', '#2a9d8f', '#6a4c93']
const GOODS = ['#f6b21b', '#c8102e', '#2a9d8f', '#f4f1ea', '#1f4e9c', '#e76f51', '#7cb342']
const LAUNDRY = ['#c8102e', '#f6b21b', '#1f4e9c', '#f4f1ea', '#2a9d8f', '#e2136e']

/**
 * A stretch of elevated flyover over one chunk. `t0` and `t1` are how far up the ramp the
 * deck is at chunk-local z = 0 and z = -CHUNK_LENGTH: 0 is level with the road, 1 is the
 * full deck height. A whole flyover goes 0 → 0.5 → 1, runs level, then 1 → 0.5 → 0.
 */
interface FlyoverPart {
  t0: number
  t1: number
}

type Feature = 'garden' | 'junction'
interface Chunk {
  piers?: {z:number; w:number; l:number}[]
  bend?: { amplitude:number; index:number }
  covers?: THREE.Mesh
  walkers?: THREE.Mesh[]
  feature?: Feature
  metro?: boolean
  station?: boolean
  stationApproach?: boolean
  median?: Divider[]
  deckMedian?: Divider[]
  group: THREE.Group
  /** World z of the end nearest +z; the chunk covers [top - CHUNK_LENGTH, top]. */
  top: number
  /** Rotated 180° after the player switched carriageways. */
  flipped: boolean
  uturn: boolean
  /** Chunk-local z of a zebra crossing, if any. */
  zebra: number | null
  /** Chunk-local z of a railway line crossing the road, if any. */
  rail: number | null
  /** The piece of elevated flyover running over this stretch, if any. */
  flyover: FlyoverPart | null
  /** Narrow side lanes (goli) opening off the road: chunk-local z and side of the road. */
  golis?: { z: number; s: number }[]
  /** Broken, potholed patches of road in chunk-local coordinates. */
  potholes?: { x: number; z: number; hw: number; hl: number }[]
  footbridge?: boolean
}

/** Half the width of a goli where it meets the main road. */
export const GOLI_HALF = 2.4
/** How deep a goli runs away from the kerb before it bends out of sight. */
export const GOLI_DEPTH = 48
const FOOTBRIDGE_Z = -11
const FOOTBRIDGE_Y = 8.6
/** The footbridge stairs take this stretch of pavement on both sides. */
const FOOTBRIDGE_BLOCK: [number, number] = [-8, -27]

export interface FlyoverPoint {
  x: number
  z: number
  y: number
}

/** Height of the flyover road surface. High enough to clear the chase camera underneath. */
export const DECK_Y = 10.6
/** Half the deck width: two lanes each way and a divider. */
export const DECK_HALF = 7
/** On a ramp, ground traffic keeps outside this distance from the centre of the road. */
export const RAMP_WALL_X = DECK_HALF + 0.3
/** Lane centres either side of the flyover divider. */
export const DECK_LANES = [1.9, 5.1]
const DECK_THICK = 0.9
const GIRDER_DROP = 0.8
/** Ramp progress per chunk: each ramp takes two chunks (80 m) to climb. */
const RAMP_STEP = 0.5
/** Below this deck height a ramp is a filled embankment between retaining walls. */
const SOLID_BELOW = 5
const PIER_W = 1.7
const PIER_L = 3.2
const FLYOVER_GREY = '#bdb6a9'
/** Overhead boards hang high enough for the chase camera to pass underneath. */
const GANTRY_CLEAR = 7.9

/** Height of the deck surface at ramp progress t, eased in and out so the climb feels smooth. */
export function deckHeight(t: number) {
  const c = Math.min(1, Math.max(0, t))
  return DECK_Y * c * c * (3 - 2 * c)
}

function partT(part: FlyoverPart, localZ: number) {
  return part.t0 + (part.t1 - part.t0) * (-localZ / CHUNK_LENGTH)
}

function isRamp(part: FlyoverPart | null) {
  return part !== null && (part.t0 < 1 || part.t1 < 1)
}

/** The flyover centre line inside one chunk, ordered from local z = 0 towards -CHUNK_LENGTH. */
function flyoverLocalPath(part: FlyoverPart): [number, number, number][] {
  const step = isRamp(part) ? 2.5 : 5
  const out: [number, number, number][] = []
  for (let z = 0; z >= -CHUNK_LENGTH - 0.01; z -= step) out.push([0, z, deckHeight(partT(part, z))])
  return out
}

/** Half-width of the strip kept clear of buildings and the divider around a railway line. */
export const RAIL_CLEAR_HALF = 7
const RAIL_MEDIAN_HALF = 4.5

function pushCatenary(
  out: number[],
  a: [number, number, number],
  b: [number, number, number],
  sag: number,
  segments = 8,
) {
  let [px, py, pz] = a
  for (let i = 1; i <= segments; i++) {
    const t = i / segments
    const x = a[0] + (b[0] - a[0]) * t
    const y = a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t)
    const z = a[2] + (b[2] - a[2]) * t
    out.push(px, py, pz, x, y, z)
    px = x
    py = y
    pz = z
  }
}

function buildingBox(depth: number, height: number, width: number, floors: number) {
  const geo = new THREE.BoxGeometry(depth, height, width)
  const uv = geo.attributes.uv as THREE.BufferAttribute
  const frontCols = Math.max(1, Math.round(width / 2.6))
  const sideCols = Math.max(1, Math.round(depth / 2.6))
  for (let face = 0; face < 6; face++) {
    for (let v = 0; v < 4; v++) {
      const i = face * 4 + v
      if (face === 2 || face === 3) {
        uv.setXY(i, 0.01, 0.01)
      } else {
        const cols = face < 2 ? frontCols : sideCols
        uv.setXY(i, (uv.getX(i) * cols) / 2, (uv.getY(i) * floors) / 2)
      }
    }
  }
  return geo
}

function atlasPlane(width: number, height: number, rect: { u0: number; v0: number; du: number; dv: number }) {
  const geo = new THREE.PlaneGeometry(width, height)
  const uv = geo.attributes.uv as THREE.BufferAttribute
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, rect.u0 + uv.getX(i) * rect.du, rect.v0 + uv.getY(i) * rect.dv)
  }
  return geo
}

const signPlane = (width: number, height: number, index: number) => atlasPlane(width, height, signUvRect(index))
const muralPlane = (width: number, height: number, index: number) => atlasPlane(width, height, muralUvRect(index))
const roadSignPlane = (width: number, height: number, index: number) =>
  atlasPlane(width, height, roadSignUvRect(index))

/** Builders for everything in one chunk that renders with its own material. */
interface ChunkParts {
  base: PartBuilder
  facade: PartBuilder
  signs: PartBuilder
  murals: PartBuilder
  roadSigns: PartBuilder
  lamps: PartBuilder
  wires: number[]
}

export class World {
  readonly group = new THREE.Group()
  private chunks: Chunk[] = []
  private ground: THREE.Mesh
  private uturnPending = false
  /** World z of the railway line, so chunks built later leave room for it. */
  private railZ: number | null = null
  /** Set when a freshly built chunk contains a U-turn, so the engine can announce it. */
  uturnBuilt = false
  /** Set when a fresh stretch of flyover starts ahead, so the engine can announce it. */
  flyoverBuilt = false
  /** World z positions (bus stops) that a new flyover must not be built over. */
  reserved: number[] = []
  /** Chunks of plain road to build before another flyover may start. */
  private flyoverCooldown = randInt(23, 39)
  // Junctions used for turns must come back even after the street has
  // streamed out. Keep route coordinates, without holding the road meshes.
  private turns: {x:number; z:number; garden:boolean}[] = []

  rememberedTurn(z:number, range:number) {
    return this.turns.find(t=>Math.abs(t.x)<.01 && Math.abs(t.z-z)<=range)
  }

  private junctionWait = randInt(19, 25)
  private metroWait = randInt(14, 20)
  private onMetro = false
  private stationWait = 0
  private train: THREE.Mesh
  private trainDirection = 1
  private trainCoordinate = -185
  private spacing = 0
  /** Chunks before another overhead direction board may go up. */
  private gantryCooldown = randInt(10, 16)
  private footbridgeCooldown = randInt(3, 8)
  private parkCooldown = randInt(4, 9)

  /** Every goli mouth on the main road, in world space. `side` is the sign of x. */
  golis() {
    const out: { z: number; side: number }[] = []
    for (const c of this.chunks) {
      for (const g of c.golis ?? []) out.push({ z: this.worldZ(c, g.z), side: c.flipped ? -g.s : g.s })
    }
    return out
  }

  /** Is world (x, z) on a broken, potholed patch of the main road? */
  roughAt(x: number, z: number) {
    const c = this.chunkAt(z)
    if (!c?.potholes) return false
    const lz = this.localZ(c, z)
    const lx = c.flipped ? -x : x
    return c.potholes.some((p) => Math.abs(lx - p.x) < p.hw && Math.abs(lz - p.z) < p.hl)
  }

  junctionNear(z: number, range: number) {
    const c = this.chunks.find(c => (c.feature === 'junction' || c.feature === 'garden') && Math.abs(z - c.top + 20) <= range)
    return c ? { center: c.top - 20, garden: c.feature === 'garden' } : null
  }

  private chooseFeature(chunk: Chunk) {
    this.junctionWait--
    if (!this.onMetro) this.metroWait--
    this.spacing--
    if (this.spacing > 0 || chunk.flyover || chunk.rail !== null || this.uturnPending) return
    // Only one intersection can own the streamed side street at a time.
    if (this.chunks.some(c => c !== chunk && c.feature)) return
    const center = chunk.top - 20
    if (this.railZ !== null && Math.abs(center - this.railZ) < 110) return
    if (this.reserved.some(z => Math.abs(center - z) < 50)) return
    if (this.rememberedTurn(center, CHUNK_COUNT*CHUNK_LENGTH)) return
    if (this.junctionWait <= 0 || (!this.onMetro && this.metroWait <= 0)) {
      if (this.chunks.some(c => c.uturn && Math.abs(c.top - chunk.top) < 200)) return
      // Every metro crossing is a regular signalized intersection.
      chunk.feature = this.onMetro || this.metroWait <= 0 ? 'junction' : 'garden'
      this.junctionWait = this.onMetro ? randInt(17, 25) : randInt(46, 68)
      if (chunk.feature === 'junction') this.metroWait = randInt(32, 52)
    } else return
    this.spacing = CHUNK_COUNT + 1
    this.flyoverCooldown = Math.max(6, this.flyoverCooldown)
  }

  // Physics uses distance along the road and lateral lane offset. The same
  // centreline maps static vertices, moving bodies and camera into world space.
  private curve(chunk:Chunk, localZ:number) {
    if (!chunk.bend) return 0
    const {amplitude,index}=chunk.bend
    return amplitude*Math.sin(Math.PI*(index-localZ/40)/4)**2
  }

  offset(z:number) {
    const chunk=this.chunkAt(z)
    if(!chunk?.bend) return 0
    return (chunk.flipped?-1:1)*this.curve(chunk,this.localZ(chunk,z))
  }

  private bendStreet(chunk:Chunk) {
    for(const child of chunk.group.children) {
      const geo=(child as THREE.Mesh).geometry
      const pos=geo.attributes.position
      if(!pos) continue
      for(let i=0;i<pos.count;i++) pos.setX(i,pos.getX(i)+this.curve(chunk,pos.getZ(i)))
      geo.computeBoundingSphere()
    }
  }

  private branch = new THREE.Group()
  private sideChunks: Chunk[] = []
  private streetVersion = -1
  private branchCenter: number|null = null

  // The side street has its own live chunks. Both road axes use the same z origin.
  private streamStreets() {
    if (this.streetVersion === this.layoutVersion) return
    this.streetVersion = this.layoutVersion
    const j = this.junctionNear(this.ground.position.z, 500)
    if (!j) { this.hideExit(); return }
    const {center} = j
    if (this.branchCenter !== center) {
      this.hideExit()
      this.branchCenter = center
      this.branch.rotation.y = -HALF_PI
      this.branch.position.set(center,0,center)
      this.group.add(this.branch)
    }
    for (const c of this.chunks) this.apron(c,center)
    // Build one pair at each streaming step while the crossing is still in the fog.
    const count = Math.min(6, Math.max(1, Math.ceil((390-(this.ground.position.z+120-center))/40)))
    for (let i=this.sideChunks.length/2+1;i<=count;i++) {
      for(const sign of [-1,1]) {
        const c:Chunk = {group:new THREE.Group(),top:center+20+sign*i*40,flipped:false,uturn:false,zebra:null,rail:null,flyover:null}
        c.metro = !j.garden && !this.onMetro
        const rail=this.railZ
        this.railZ=null
        this.populate(c,true)
        this.railZ=rail
        this.place(c)
        this.apron(c,center)
        this.sideChunks.push(c)
        this.branch.add(c.group)
      }
    }
  }

  private apron(c:Chunk, center:number) {
    const d=c.top-20-center
    if(Math.abs(Math.abs(d)-40)>.01) return
    c.zebra=null
    this.place(c)
    const inset = JUNCTION_HALF - CHUNK_LENGTH / 2
    c.group.scale.z = 1 - inset / CHUNK_LENGTH
    if ((d > 0) === c.flipped) c.group.position.z += Math.sign(d) * inset
  }

  changeAxis(center:number,dir:number) {
    const square=this.chunks.find(c=>Math.abs(c.top-center-20)<.01)!
    if (!this.rememberedTurn(center,.01)) {
      this.turns.push({x:0,z:center,garden:square.feature==='garden'})
    }
    for (const t of this.turns) {
      const x = t.x
      t.x = dir*(t.z-center)
      t.z = center-dir*x
    }
    if (square.feature === 'junction') {
      // Project train travel onto the new street, preserving its location.
      const sign = this.onMetro ? dir : -dir
      this.trainCoordinate = this.onMetro
        ? sign * (this.trainCoordinate - center)
        : center + sign * this.trainCoordinate
      this.trainDirection *= sign
      this.onMetro = !this.onMetro
      square.metro = this.onMetro
      this.stationWait = randInt(5, 11)
      this.junctionWait = this.onMetro ? randInt(13, 20) : randInt(19, 25)
      this.metroWait = randInt(34, 52)
      this.spacing = CHUNK_COUNT + 1
    }
    square.group.rotation.y+=dir*HALF_PI
    square.group.position.set(-Math.sin(square.group.rotation.y)*-20,0,center+20*Math.cos(square.group.rotation.y))
    const old=this.chunks.filter(c=>c!==square)
    for (const [street,sign,root] of [[this.sideChunks,dir,this.group],[old,-dir,this.branch]] as const) {
      for(const c of street) {
        if(sign<0) {
          c.top=2*center-c.top+40
          c.flipped=!c.flipped
        }
        root.add(c.group)
        this.place(c)
        this.apron(c,center)
      }
    }
    this.chunks=[square,...this.sideChunks]
    this.sideChunks=old
    this.railZ=null
    this.flyoverMidsLeft=0
    this.flyoverCooldown=randInt(23,39)
    this.layoutVersion++
  }

  private hideExit() {
    this.branch.removeFromParent()
    for(const c of this.sideChunks) this.clear(c)
    this.sideChunks=[]
    this.branch.clear()
    this.branchCenter=null
  }

  resetRoute() {
    this.turns = []
    this.hideExit()
    this.railZ = null
    this.reserved = []
    this.junctionWait = randInt(19, 25)
    this.metroWait = randInt(14, 20)
    this.onMetro = false
    this.train.visible = false
    this.trainDirection = 1
    this.trainCoordinate = -185
    this.flyoverCooldown = randInt(23, 39)
    this.spacing = 0
    this.uturnPending = this.uturnBuilt = this.flyoverBuilt = false
    for (const c of this.chunks) c.feature = undefined
    this.chunks.forEach((chunk, i) => {
      this.clear(chunk)
      chunk.top = 200 - i * CHUNK_LENGTH
      chunk.flipped = false
      this.place(chunk)
      this.populate(chunk, false, this.chunks[i-1])
    })
    this.layoutVersion++
  }
  private flyoverMidsLeft = 0
  /** Bumped whenever chunks move, so the flyover paths are only rebuilt when needed. */
  private layoutVersion = 0
  private runsVersion = -1
  private runsCache: FlyoverPoint[][] = []

  constructor(
    private mats: GameMaterials,
    private lib: ModelLibrary,
  ) {
    this.train = metroTrain(mats.vertex)
    this.train.visible = false
    this.group.add(this.train)
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), mats.ground)
    this.ground.rotation.x = -HALF_PI
    this.ground.position.y = -0.08
    this.ground.receiveShadow = true
    this.group.add(this.ground, ...this.streetLights)

    for (let i = 0; i < CHUNK_COUNT; i++) {
      const chunk: Chunk = {
        group: new THREE.Group(),
        top: 200 - i * CHUNK_LENGTH,
        flipped: false,
        uturn: false,
        zebra: null,
        rail: null,
        flyover: null,
      }
      this.place(chunk)
      this.populate(chunk, false, this.chunks[this.chunks.length - 1])
      this.chunks.push(chunk)
      this.group.add(chunk.group)
    }
  }

  /** Ramp progress at the end of the chunk nearest -z (the direction of travel). */
  private tFront(chunk: Chunk) {
    const f = chunk.flyover
    if (!f) return 0
    return chunk.flipped ? f.t0 : f.t1
  }

  private tBack(chunk: Chunk) {
    const f = chunk.flyover
    if (!f) return 0
    return chunk.flipped ? f.t1 : f.t0
  }

  /** Does the flyover in this chunk carry on into the chunk ahead (towards -z)? */
  private flyoverConnectsFront(chunk: Chunk) {
    return this.tFront(chunk) > 0
  }

  /** Does the flyover in this chunk carry on into the chunk behind (towards +z)? */
  private flyoverConnectsBack(chunk: Chunk) {
    return this.tBack(chunk) > 0
  }

  private frontChunk() {
    let best = this.chunks[0]
    for (const c of this.chunks) if (c.top < best.top) best = c
    return best
  }

  /** Chunks still to be built before the flyover running off the front of the road comes down. */
  private chunksLeftInOpenFlyover(front: Chunk) {
    const tf = this.tFront(front)
    if (tf <= 0) return 0
    const tb = this.tBack(front)
    if (tf < 1 && tf < tb) return Math.round(tf / RAMP_STEP)
    const climbLeft = tf < 1 ? Math.round((1 - tf) / RAMP_STEP) : 0
    return climbLeft + this.flyoverMidsLeft + Math.round(1 / RAMP_STEP)
  }

  /** World z where the flyover being built off the front of the road will touch down, if any. */
  private openFlyoverEnd() {
    if (this.chunks.length === 0) return null
    const front = this.frontChunk()
    const left = this.chunksLeftInOpenFlyover(front)
    if (left === 0) return null
    return front.top - CHUNK_LENGTH - left * CHUNK_LENGTH
  }

  /** Pick the flyover piece for a freshly built chunk so it joins up with the one in front. */
  private chooseFlyover(chunk: Chunk, front: Chunk | undefined) {
    const tf = front ? this.tFront(front) : 0
    if (front && tf > 0) {
      const tb = this.tBack(front)
      let next: number
      if (tf < 1) {
        next = tf > tb ? Math.min(1, tf + RAMP_STEP) : Math.max(0, tf - RAMP_STEP)
      } else if (this.flyoverMidsLeft > 0) {
        this.flyoverMidsLeft--
        next = 1
      } else {
        next = 1 - RAMP_STEP
      }
      chunk.flyover = { t0: tf, t1: next }
      if (next <= 0) {
        this.flyoverCooldown = randInt(32, 57)
        this.spacing = 5
      }
      return
    }
    chunk.flyover = null
    this.flyoverCooldown--
    if (this.flyoverCooldown > 0 || chunk.rail !== null || Math.random() > 0.4) return

    const mids = randInt(5, 9)
    const length = (mids + 4) * CHUNK_LENGTH
    const from = chunk.top + 30
    const to = chunk.top - length - 30
    const blocked = [...this.reserved, ...(this.railZ === null ? [] : [this.railZ])].some((z) => z < from && z > to)
    if (blocked || this.rememberedTurn((from+to)/2, (from-to)/2+40)) return
    chunk.flyover = { t0: 0, t1: RAMP_STEP }
    this.flyoverMidsLeft = mids
    this.flyoverBuilt = true
  }

  /** Connect a chunk placed behind the road (+z) to any open flyover edge, ramping it smoothly down. */
  private chooseFlyoverBack(chunk: Chunk, back: Chunk) {
    const tb = this.tBack(back)
    if (tb <= 0) {
      chunk.flyover = null
      return
    }
    chunk.flyover = { t0: Math.max(0, tb - RAMP_STEP), t1: tb }
  }

  /**
   * Centre lines of every continuous stretch of flyover, in world space, ramps included.
   * Each runs from one end to the other; the open end at the front of the road is in the fog.
   */
  flyoverRuns(): FlyoverPoint[][] {
    if (this.runsVersion === this.layoutVersion) return this.runsCache
    this.runsVersion = this.layoutVersion
    const sorted = [...this.chunks].sort((a, b) => b.top - a.top)
    const runs: FlyoverPoint[][] = []
    let current: FlyoverPoint[] | null = null
    let prev: Chunk | null = null
    for (const chunk of sorted) {
      if (!chunk.flyover) {
        current = null
        prev = chunk
        continue
      }
      const points = flyoverLocalPath(chunk.flyover).map(([x, lz, y]) => this.toWorld(chunk, x, lz, y))
      if (chunk.flipped) points.reverse()
      if (current && prev && this.flyoverConnectsFront(prev) && this.flyoverConnectsBack(chunk)) {
        current.push(...points.slice(1))
      } else {
        current = points
        runs.push(current)
      }
      prev = chunk
    }
    this.runsCache = runs
    return runs
  }

  /** World z ranges covered by flyovers, including the part still to be built off the front. */
  flyoverSpans() {
    const spans: { min: number; max: number }[] = []
    const sorted = [...this.chunks].sort((a, b) => b.top - a.top)
    let current: { min: number; max: number } | null = null
    for (const chunk of sorted) {
      if (!chunk.flyover) {
        current = null
        continue
      }
      if (current && Math.abs(current.min - chunk.top) < 0.01) {
        current.min = chunk.top - CHUNK_LENGTH
      } else {
        current = { min: chunk.top - CHUNK_LENGTH, max: chunk.top }
        spans.push(current)
      }
    }
    const end = this.openFlyoverEnd()
    if (end !== null && current) current.min = Math.min(current.min, end)
    return spans
  }

  /** Ramp progress of the flyover above world z (0 = road level, 1 = full deck), or null. */
  flyoverAt(z: number) {
    const chunk = this.chunkAt(z)
    if (!chunk?.flyover) return null
    return partT(chunk.flyover, this.localZ(chunk, z))
  }

  /** Is world z beside a low ramp (below pier height), where the inner lanes are taken up by the climb? */
  rampAt(z: number) {
    const t = this.flyoverAt(z)
    return t !== null && deckHeight(t) < SOLID_BELOW
  }

  /** How far from the centre line the ground lanes start at world z. */
  groundInner(z: number) {
    const crossing = this.junctionNear(z, 16)
    if (crossing?.garden) return 5.1
    return this.rampAt(z) ? RAMP_WALL_X : MEDIAN_HALF_WIDTH
  }

  /** Footprints are registered by the builders, so gaps, flipped segments
   * and shortened junction approaches match the rendered support columns. */
  pillars(): Box[] {
    const out: Box[] = []
    for (const c of [...this.chunks,...this.sideChunks]) {
      if (!c.piers) continue
      for (const p of c.piers) {
        const z = c.group.position.z+(c.flipped ? -1 : 1)*c.group.scale.z*p.z
        const hl = p.l*c.group.scale.z*.5
        if (c.group.parent === this.branch && this.branchCenter !== null) {
          out.push({x:this.branchCenter-z,z:this.branchCenter,hw:hl,hl:p.w*.5,a:0})
        } else out.push({x:0,z,hw:p.w*.5,hl,a:0})
      }
    }
    return out
  }

  takeWitnesses(x: number, z: number, limit: number) {
    const nearby: { x: number; z: number; distance: number; walker: THREE.Mesh; walkers: THREE.Mesh[] }[] = []
    for (const c of this.chunks) {
      if (!c.walkers) continue
      const sign = c.flipped ? -1 : 1
      for (const walker of c.walkers) {
        const wx = sign * walker.userData.x
        const wz = c.group.position.z + sign * walker.position.z * c.group.scale.z
        const distance = Math.hypot(wx - x, wz - z)
        if (distance <= 20) nearby.push({ x: wx, z: wz, distance, walker, walkers: c.walkers })
      }
    }
    return nearby.sort((a, b) => a.distance - b.distance).slice(0, limit).map(({ x, z, walker, walkers }) => {
      walkers.splice(walkers.indexOf(walker), 1)
      walker.removeFromParent()
      return { x, z, geometry: walker.geometry }
    })
  }

  // Sample the bus footprint, including its overhang, against the actual
  // chunk transform (junction aprons are shortened and U-turns flip them).
  breakMedian(bus: {x:number; z:number; yaw:number; halfL:number; halfW:number; vx:number; vz:number}, deck:boolean) {
    const sin = Math.sin(bus.yaw), cos = Math.cos(bus.yaw)
    const width = (deck ? .26 : MEDIAN_HALF_WIDTH) + Math.abs(cos)*bus.halfW
    if (Math.abs(bus.x) > width + Math.abs(sin)*bus.halfL) return null
    let impact: number | null = null
    // Test the lamp itself against the rotated bus, independently of the
    // wider breach made in the railing. Work in the chunk's original frame.
    for (const c of this.chunks) {
      const divider = (deck ? c.deckMedian : c.median)?.[0]
      if (!divider || Math.abs(c.top-20-bus.z)>30) continue
      const sign = c.flipped ? -1 : 1
      for (const post of divider.posts) {
        if (post.broken) continue
        const z = c.group.position.z + sign * post.z * c.group.scale.z
        const dz = z - bus.z
        if (Math.abs(-bus.x*cos + dz*sin) > bus.halfW + .18 ||
            Math.abs(bus.x*sin + dz*cos) > bus.halfL + .18) continue
        const part = deck && c.flyover
        const grade = part ? deckHeight(partT(part,post.z+.5)) - deckHeight(partT(part,post.z-.5)) : 0
        divider.knockDown(post, this.curve(c,post.z), sign*bus.vx, sign*bus.vz, grade)
        impact = z
      }
    }
    for (let d=bus.halfL; d>=-bus.halfL; d-=.5) {
      if (Math.abs(bus.x + d*sin) > width) continue
      const z = bus.z - d*cos
      for (const c of this.chunks) {
        const parts = deck ? c.deckMedian : c.median
        if (!parts || Math.abs(c.top-20-z)>24) continue
        const local = (z-c.group.position.z)*(c.flipped ? -1 : 1)/c.group.scale.z
        for (const part of parts) if (part.breach(local, deck ? 4 : 2.6)) impact ??= z
      }
    }
    return impact
  }

  private chunkAt(z: number) {
    return this.chunks.find((c) => z <= c.top && z > c.top - CHUNK_LENGTH)
  }

  private toWorld(chunk: Chunk, x: number, localZ: number, y: number): FlyoverPoint {
    return chunk.flipped ? { x: -x, z: chunk.top - CHUNK_LENGTH - localZ, y } : { x, z: chunk.top + localZ, y }
  }

  /** Ask for a U-turn opening in the next stretch of road that gets built. */
  requestUturn() {
    this.uturnPending = true
  }

  /**
   * Lay a railway line across the road near world z and return where it actually went:
   * the middle of a stretch of road with no U-turn opening and no flyover. Chunks already
   * built there are rebuilt with a gap in the divider and the buildings.
   */
  placeRail(near: number) {
    const front = Math.min(...this.chunks.map((c) => c.top - CHUNK_LENGTH))
    let z = front + Math.round((near - front) / CHUNK_LENGTH) * CHUNK_LENGTH - CHUNK_LENGTH / 2
    const openEnd = this.openFlyoverEnd()
    for (let tries = 0; tries < 24; tries++) {
      const host = this.chunks.find((c) => z < c.top && z > c.top - CHUNK_LENGTH)
      const underOpen = openEnd !== null && z > openEnd - 25 && z < front + 5
      if (!this.rememberedTurn(z,110) && !this.junctionNear(z,110) && !host?.feature && !host?.bend && !host?.uturn && !host?.flyover && !underOpen) break
      z -= CHUNK_LENGTH
    }
    this.railZ = z
    for (const chunk of this.chunks) {
      if (chunk.rail !== null || this.railLocal(chunk) !== null) {
        this.clear(chunk)
        this.populate(chunk, true)
      }
    }
    return z
  }

  /** The railway has flipped with everything else after a U-turn. */
  flipRail(zc: number) {
    if (this.railZ !== null) this.railZ = 2 * zc - this.railZ
  }

  private localZ(chunk: Chunk, z: number) {
    return chunk.flipped ? chunk.top - CHUNK_LENGTH - z : z - chunk.top
  }

  private railLocal(chunk: Chunk) {
    if (this.railZ === null) return null
    const local = this.localZ(chunk, this.railZ)
    if (local > -RAIL_CLEAR_HALF - 1 || local < -CHUNK_LENGTH + RAIL_CLEAR_HALF + 1) return null
    return local
  }

  // A fixed pool keeps the shader cost independent of the number of lamp posts.
  private streetLights = Array.from({ length: 4 }, () => new THREE.PointLight('#ffd394', 0, 23, 2))
  private lightPosition = new THREE.Vector3()

  private lightStreet(busZ: number, night: number) {
    const sources: { x: number; y: number; z: number; distance: number }[] = []
    if (night > 0) for (const c of this.chunks) {
      if (Math.abs(c.top - 20 - busZ) > 85 || c.feature === 'garden' || c.feature === 'junction') continue
      c.group.updateMatrix()
      const add = (lx: number, ly: number, lz: number) => {
        const { x, y, z } = this.lightPosition.set(lx + this.curve(c, lz), ly, lz).applyMatrix4(c.group.matrix)
        sources.push({ x, y, z, distance: Math.abs(z - busZ + 10) })
      }
      for (const post of c.median?.[0].posts ?? []) {
        if (!post.broken) add(0, 6.2, post.z)
      }
      if (!c.feature) for (const z of POLE_Z) {
        if (c.rail === null || Math.abs(z - c.rail) > RAIL_CLEAR_HALF) {
          add((c.flipped ? 1 : -1) * (POLE_X - 1.55), 7, z)
        }
      }
    }
    sources.sort((a, b) => a.distance - b.distance)
    this.streetLights.forEach((light, i) => {
      const source = sources[i]
      light.intensity = source ? night * 145 * THREE.MathUtils.clamp((20 - source.distance) / 8, 0, 1) : 0
      if (source) light.position.set(source.x, source.y, source.z)
    })
  }

  private raining = false

  update(busZ: number, dt: number, raining = false, night = 0) {
    this.raining = raining
    for (const c of [...this.chunks,...this.sideChunks]) {
      c.median?.[0].updatePosts(dt)
      c.deckMedian?.[0].updatePosts(dt)
      if (c.covers) c.covers.visible = raining
      if (c.walkers) for (const walker of c.walkers) walker.children[0].visible = raining
      if (c.walkers && (c.group.parent===this.branch ? Math.abs(c.top-20-(this.branchCenter??0))<125 : Math.abs(c.top-20-busZ)<125)) {
        for (const walker of c.walkers) {
          const data=walker.userData
          data.phase+=dt*data.speed
          walker.position.z=data.z+3.6*Math.sin(data.phase)
          walker.position.x=data.x+this.curve(c,walker.position.z)
          walker.position.y=SIDEWALK_Y+.045*Math.abs(Math.sin(24*data.phase))
          walker.rotation.y=Math.cos(data.phase)>0 ? 0 : Math.PI
        }
      }
    }
    for (;;) {
      const behind = this.chunks.find((c) => c.top - CHUNK_LENGTH > busZ + KEEP_BEHIND)
      if (!behind) break
      const front = Math.min(...this.chunks.map((c) => c.top - CHUNK_LENGTH))
      const frontChunk = this.chunks.find((c) => Math.abs(c.top - CHUNK_LENGTH - front) < 0.01)
      behind.top = front
      behind.flipped = false
      this.place(behind)
      this.clear(behind)
      this.populate(behind, false, frontChunk)
      this.layoutVersion++
    }
    for (;;) {
      const back = Math.max(...this.chunks.map((c) => c.top))
      if (back >= busZ + KEEP_BEHIND) break
      const front = Math.min(...this.chunks.map((c) => c.top))
      const ahead = this.chunks.find((c) => Math.abs(c.top - front) < 0.01)
      if (!ahead) break
      const backChunk = this.chunks.find((c) => Math.abs(c.top - back) < 0.01)
      ahead.top = back + CHUNK_LENGTH
      ahead.flipped = false
      this.place(ahead)
      this.clear(ahead)
      this.populate(ahead, false, undefined, backChunk)
      this.layoutVersion++
    }
    this.ground.position.z = Math.round(busZ / 20) * 20 - 120
    this.streamStreets()
    this.lightStreet(busZ, night)
    this.moveMetroTrain(busZ, dt)
  }

  /**
   * Rotate the whole street 180° around the vertical line through (0, zc): what was the
   * oncoming carriageway becomes ours, so the player keeps driving towards -z after a U-turn.
   */
  flip(zc: number) {
    for (const t of this.turns) {
      t.x = -t.x
      t.z = 2*zc-t.z
    }
    this.trainDirection *= -1
    this.trainCoordinate = (this.onMetro ? 2 * zc : 0) - this.trainCoordinate
    for (const chunk of this.chunks) {
      const bottom = chunk.top - CHUNK_LENGTH
      chunk.top = 2 * zc - bottom
      chunk.flipped = !chunk.flipped
      if (chunk.feature === 'junction' || chunk.feature === 'garden') {
        // Keep the quarter turn already applied to this intersection.
        chunk.group.rotation.y += Math.PI
        chunk.group.position.x *= -1
        chunk.group.position.z = 2 * zc - chunk.group.position.z
      } else this.place(chunk)
    }
    this.layoutVersion++
  }

  /** World z of every zebra crossing currently built. */
  crossings() {
    const out: number[] = []
    for (const chunk of this.chunks) if (chunk.zebra !== null) out.push(this.worldZ(chunk, chunk.zebra))
    return out
  }

  /** World z range of every U-turn opening in the divider. */
  uturnGaps() {
    const out: { min: number; max: number }[] = []
    for (const chunk of this.chunks) {
      if (!chunk.uturn) continue
      const a = this.worldZ(chunk, UTURN_FROM)
      const b = this.worldZ(chunk, UTURN_TO)
      out.push({ min: Math.min(a, b), max: Math.max(a, b) })
    }
    return out
  }

  private worldZ(chunk: Chunk, localZ: number) {
    return chunk.flipped ? chunk.top - CHUNK_LENGTH - localZ : chunk.top + localZ
  }

  private place(chunk: Chunk) {
    chunk.group.scale.z=1
    chunk.group.rotation.y = chunk.flipped ? Math.PI : 0
    // A rotated junction pivots around local z=-20. Recycled sections must
    // return to the centreline on both axes, including after a route reset.
    chunk.group.position.set(0, 0, chunk.flipped ? chunk.top - CHUNK_LENGTH : chunk.top)
  }

  dispose() {
    for (const chunk of this.chunks) this.clear(chunk)
    this.hideExit()
    this.train.geometry.dispose()
    this.ground.geometry.dispose()
  }

  private clear(chunk: Chunk) {
    for (const walker of chunk.walkers??[]) walker.removeFromParent()
    chunk.walkers=undefined
    chunk.piers=undefined
    chunk.median = chunk.deckMedian = undefined
    chunk.covers=undefined
    for (const child of chunk.group.children) {
      ;(child as THREE.Mesh).geometry.dispose()
    }
    chunk.group.clear()
  }

  private attachCovers(chunk: Chunk, street: StreetBuilder) {
    if (street.covers.isEmpty) return
    chunk.covers = new THREE.Mesh(street.covers.build(), this.mats.vertex)
    chunk.covers.visible = this.raining
    chunk.group.add(chunk.covers)
  }

  private populate(chunk: Chunk, rebuild = false, front?: Chunk, back?: Chunk) {
    const street = new StreetBuilder(this.lib)
    const parts: ChunkParts = {
      base: street,
      facade: new PartBuilder(),
      signs: new PartBuilder(),
      murals: new PartBuilder(),
      roadSigns: new PartBuilder(),
      lamps: new PartBuilder(),
      wires: [],
    }
    const { base, facade, signs, lamps, wires } = parts

    chunk.rail = this.railLocal(chunk)
    chunk.zebra = null
    chunk.golis = []
    chunk.potholes = []
    chunk.footbridge = false
    if (!rebuild) {
      this.gantryCooldown--
      this.footbridgeCooldown--
      this.parkCooldown--
      chunk.metro = this.onMetro
      chunk.station = false
      chunk.stationApproach = false
      chunk.feature = undefined
      chunk.bend = undefined
      const turn = this.rememberedTurn(chunk.top-20,.01)
      if (turn) {
        chunk.feature = turn.garden ? 'garden' : 'junction'
        chunk.flyover = null
        this.spacing = CHUNK_COUNT+1
      } else if (back) this.chooseFlyoverBack(chunk, back)
      else {
        const previous=front?.bend
        if(previous && !front?.flipped && previous.index<3) {
          chunk.bend={amplitude:previous.amplitude,index:previous.index+1}
          chunk.flyover=null
        } else {
          if (chunk.metro) chunk.flyover = null
          else this.chooseFlyover(chunk, front)
          this.chooseFeature(chunk)
          if (!chunk.metro && !chunk.feature && !chunk.flyover && !previous && this.spacing<=0 && !this.uturnPending &&
            this.junctionWait>3 && !this.rememberedTurn(chunk.top-20,200) && (this.railZ===null || Math.abs(this.railZ-chunk.top)>200) &&
            chunk.top<=-40 && (chunk.top===-40 || Math.random()<.23)) {
            // a gentle kink, so the shophouses on the inside never swing across the road ahead
            chunk.bend={amplitude:rand(3.5,6)*(Math.random()<.5?-1:1),index:0}
          }
        }
      }
    }
    if (chunk.feature) {
      chunk.uturn = false
      junction(base, chunk.feature === 'garden', street.covers, this.lib.umbrellas[0])
      const corners = new PartBuilder()
      this.buildJunctionCorners(base, corners, parts.signs)
      chunk.group.add(new THREE.Mesh(corners.build(), this.mats.facade))
      chunk.group.add(new THREE.Mesh(parts.signs.build(), this.mats.signs))
      if (chunk.feature === 'junction') {
        const span = new PartBuilder(), lights = new PartBuilder()
        metroSpan(span, lights, 2 * JUNCTION_HALF, true, false, false)
        const t = chunk.metro ? {} : { x: 20, z: -20, ry: HALF_PI }
        const deck = span.build(), bulbs = lights.build()
        base.addTemplate(deck, t)
        lamps.addTemplate(bulbs, t)
        deck.dispose()
        bulbs.dispose()
      }
      this.attachCovers(chunk, street)
      const mesh = new THREE.Mesh(base.build(), this.mats.vertex)
      mesh.castShadow = mesh.receiveShadow = true
      chunk.group.add(mesh)
      if (!lamps.isEmpty) chunk.group.add(new THREE.Mesh(lamps.build(), this.mats.lamp))
      return
    }
    const ramp = isRamp(chunk.flyover)
    if (chunk.rail !== null || ramp || back) {
      // a U-turn never shares a stretch of road with a level crossing or a flyover ramp
      chunk.uturn = false
    } else if (!rebuild) {
      chunk.uturn = this.uturnPending && !this.junctionNear(chunk.top-20, 199)
      if (chunk.uturn) {
        this.uturnPending = false
        this.uturnBuilt = true
      }
    }
    if (chunk.uturn || ramp) {
      // the opening is already set up, and nobody crosses beside a ramp wall
    } else if (chunk.rail === null && Math.random() < 0.4) {
      // keep clear of the median lamp posts at -10 and -30 (and the flyover pillars at 0 and -20)
      chunk.zebra = Math.random() < 0.5 && !chunk.flyover ? -rand(14, 26) : -rand(33, 37)
    }

    if (chunk.metro) {
      chunk.zebra = null
      if (!rebuild && !back && --this.stationWait <= 0 && chunk.rail === null && !chunk.uturn &&
          this.junctionWait > 2 && !this.rememberedTurn(chunk.top-20,100) && !this.junctionNear(chunk.top - 20, 100) &&
          !this.reserved.some(z => Math.abs(z - chunk.top + 20) < 35)) {
        chunk.station = true
        this.stationWait = randInt(34, 52)
      }
      if (!rebuild) {
        // Reserve a less dense block on either side before the player can see the station.
        chunk.stationApproach = !!front?.station || !!back?.station || (!back && this.stationWait === 1)
      }
      if (chunk.rail !== null) chunk.station = false
      metroSpan(base, lamps, CHUNK_LENGTH, false, !chunk.uturn && chunk.rail === null, !!chunk.station,
        (z,w,l) => (chunk.piers ??= []).push({z,w,l}))
    }
    this.planExtras(chunk, ramp)
    this.buildRoad(base, chunk)
    const divider = new Divider(), bulbs = new Divider()
    chunk.median = [divider, bulbs]
    if (chunk.uturn) this.buildUturnMedian(divider)
    else this.buildMedian(divider, bulbs, chunk.zebra, chunk.rail, ramp)
    divider.attach(chunk.group, this.mats.vertex)
    bulbs.attach(chunk.group, this.mats.lamp)
    const elevated = chunk.flyover !== null
    // Mostly shophouse frontage; a park on one side only now and then, never back to back.
    let district = 0
    if (chunk.rail === null) {
      const roll = Math.random()
      // no green fields: busy bazaar frontage with extra stalls instead
      if (roll > 0.72) district = 3
    }
    const parkSide = Math.random() < 0.5 ? -1 : 1
    const block = chunk.footbridge ? FOOTBRIDGE_BLOCK : null
    for (const side of [-1, 1]) {
      const goliZ = chunk.golis.find((g) => g.s === side)?.z ?? null
      this.buildSidewalk(base, side, goliZ)
      if (chunk.rail === null && (chunk.station || chunk.stationApproach)) {
        this.stationGrounds(street, facade, lamps, side, !!chunk.station)
        continue
      }
      const park = district === 2 && side === parkSide
      if (park) this.buildPark(base, side, Math.random() < 0.35)
      else {
        this.buildPoles(base, lamps, wires, side, chunk.rail)
        this.buildBuildings(base, facade, signs, lamps, wires, side, chunk.rail, goliZ)
      }
      this.buildBackRow(base, facade, signs, side, chunk.rail, elevated, goliZ)
      if (goliZ !== null) this.buildGoli(base, facade, signs, wires, side, goliZ)
      this.buildStreetLife(base, side, chunk.rail, elevated, district === 3, goliZ, block, park)
    }
    for (const p of chunk.potholes) this.buildPothole(base, p)
    if (chunk.footbridge) this.buildFootbridge(base)
    if (chunk.flyover) {
      this.buildFlyover(parts, chunk)
    } else {
      if (!chunk.metro && district !== 2) for (const zp of POLE_Z) {
        pushCatenary(wires, [-POLE_X, 8.2, zp], [POLE_X, 8.2, zp], rand(0.5, 0.9), 16)
        if (Math.random() < 0.6) {
          pushCatenary(wires, [-POLE_X, 7.9, zp], [POLE_X, 8.0, zp - rand(-3, 3)], rand(0.6, 1.0), 16)
        }
      }
      const zebraClear = chunk.zebra === null || Math.abs(chunk.zebra + 16) > 6
      const clearOfExtras = !chunk.golis.length && !chunk.footbridge
      if (!chunk.metro && !chunk.uturn && chunk.rail === null && zebraClear && clearOfExtras && this.gantryCooldown <= 0 && Math.random() < 0.3) {
        this.gantryCooldown = randInt(16, 26)
        this.buildRoadGantry(base, parts.roadSigns, -16)
      }
    }

    const baseMesh = new THREE.Mesh(base.build(), this.mats.vertex)
    baseMesh.castShadow = true
    baseMesh.receiveShadow = true
    const facadeMesh = new THREE.Mesh(facade.build(), this.mats.facade)
    facadeMesh.castShadow = true
    facadeMesh.receiveShadow = true
    chunk.group.add(baseMesh, facadeMesh)
    if (!signs.isEmpty) chunk.group.add(new THREE.Mesh(signs.build(), this.mats.signs))
    if (wires.length) {
      const wireGeo = new THREE.BufferGeometry()
      wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3))
      wireGeo.computeBoundingSphere()
      chunk.group.add(new THREE.LineSegments(wireGeo, this.mats.wire))
    }
    if (!lamps.isEmpty) chunk.group.add(new THREE.Mesh(lamps.build(), this.mats.lamp))
    if (!parts.murals.isEmpty) {
      const muralMesh = new THREE.Mesh(parts.murals.build(), this.mats.murals)
      muralMesh.receiveShadow = true
      chunk.group.add(muralMesh)
    }
    if (!parts.roadSigns.isEmpty) chunk.group.add(new THREE.Mesh(parts.roadSigns.build(), this.mats.roadSigns))
    this.attachCovers(chunk, street)
    if(chunk.bend) this.bendStreet(chunk)
    if(chunk.rail===null) {
      chunk.walkers=[]
      for(const sign of [-1,1]) {
        const walker=new THREE.Mesh(pick(this.lib.people),this.mats.vertex)
        const x=sign*(ROAD_HALF_WIDTH+.62), z=-rand(7,33)
        const umbrella = new THREE.Mesh(pick(this.lib.umbrellas), this.mats.vertex)
        umbrella.visible = this.raining
        walker.add(umbrella)
        walker.userData={x,z,phase:rand(0,6),speed:rand(.33,.55)}
        walker.position.set(x+this.curve(chunk,z),SIDEWALK_Y,z)
        chunk.group.add(walker)
        chunk.walkers.push(walker)
      }
    }
  }

  /**
   * The four corners of a junction: a raised pavement with a small corner shophouse, tea and
   * fruit stalls and a crowd, instead of an empty patch of tarmac.
   */
  private buildJunctionCorners(b: PartBuilder, facade: PartBuilder, signs: PartBuilder) {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const at = (x: number, dz: number) => ({ x: sx * x, z: -20 + sz * dz })
        const span = JUNCTION_HALF - ROAD_HALF_WIDTH
        const mid = ROAD_HALF_WIDTH + span / 2
        b.box(span, SIDEWALK_Y, span, '#9a948a', { ...at(mid, mid), y: SIDEWALK_Y / 2 })
        const edge = ROAD_HALF_WIDTH + 0.1
        const start = edge + 0.125
        b.box(.25, .3, .25, '#f2c230', { ...at(edge, edge), y: .15 })
        const stripe = (JUNCTION_HALF - start) / Math.round(span)
        for (let i = 0; i < Math.round(span); i++) {
          const c = i % 2 ? '#f2c230' : '#1d1d1f'
          const along = start + (i + .5) * stripe
          b.box(.25, .3, stripe, c, { ...at(edge, along), y: .15 })
          b.box(stripe, .3, .25, c, { ...at(along, edge), y: .15 })
        }
        const floors = randInt(2, 4)
        const h = floors * 3.2
        facade.add(buildingBox(5.5, h, 5.5, floors), pick(BUILDING_TINTS), { ...at(23.8, 23.8), y: h / 2 })
        b.box(1.4, 0.08, 5.5, pick(AWNINGS), { ...at(20.6, 23.8), y: 3.05, rz: sx * 0.25 })
        b.box(5.5, 0.08, 1.4, pick(AWNINGS), { ...at(23.8, 20.6), y: 3.05, rx: -sz * 0.25 })
        signs.add(signPlane(5, 1.25, randInt(0, SIGNS.length - 1)), '#ffffff', {
          ...at(20.99, 23.8),
          y: 3.9,
          ry: sx < 0 ? HALF_PI : -HALF_PI,
        })
        const stalls = [this.lib.teaStall, pick([this.lib.fruitCart, this.lib.jhalmuri])]
        stalls.forEach((stall, i) => {
          b.addTemplate(stall, { ...at(i ? 19.2 : 18.4, i ? 18.4 : 19.6), y: SIDEWALK_Y, ry: rand(0, Math.PI * 2) })
        })
        for (let k = 0; k < randInt(4, 7); k++) {
          b.addTemplate(pick(this.lib.people), { ...at(rand(17.2, 20.5), rand(17.2, 20.5)), y: SIDEWALK_Y, ry: rand(0, Math.PI * 2) })
        }
      }
    }
  }

  /**
   * Decide the occasional golis, footbridge and broken road for a plain stretch. Golis keep
   * well away from four-way junctions, and nothing here goes on a bend, ramp, rail or U-turn.
   */
  private planExtras(chunk: Chunk, ramp: boolean) {
    const golis: { z: number; s: number }[] = []
    const potholes: { x: number; z: number; hw: number; hl: number }[] = []
    chunk.golis = golis
    chunk.potholes = potholes
    const plain = !chunk.metro && !chunk.uturn && !ramp && chunk.rail === null && !chunk.bend
    if (!plain) return
    const mid = this.worldZ(chunk, -CHUNK_LENGTH / 2)
    const nearJunction = this.junctionWait <= 5 || !!this.junctionNear(mid, 160)
    const nearStop = this.reserved.some((z) => Math.abs(z - mid) < 40)
    const pickZ = () => (Math.random() < 0.5 ? -rand(8, 15) : -rand(27, 34))

    if (!chunk.flyover && !nearJunction && !nearStop && this.footbridgeCooldown <= 0 && Math.random() < 0.14) {
      chunk.footbridge = true
      chunk.zebra = null
      this.footbridgeCooldown = randInt(12, 22)
    } else if (!nearJunction && !nearStop && Math.random() < 0.32) {
      const sides = Math.random() < 0.3 ? [-1, 1] : [Math.random() < 0.5 ? -1 : 1]
      for (const s of sides) {
        let z = pickZ()
        if (chunk.zebra !== null && Math.abs(z - chunk.zebra) < GOLI_HALF + 3) z = chunk.zebra < -20 ? -rand(8, 13) : -rand(29, 34)
        golis.push({ z, s })
      }
    }

    if (Math.random() < 0.09) {
      const count = Math.random() < 0.3 ? 2 : 1
      for (let i = 0; i < count; i++) {
        const z = -rand(5, CHUNK_LENGTH - 5)
        if (chunk.zebra !== null && Math.abs(z - chunk.zebra) < 5) continue
        const s = Math.random() < 0.7 ? -1 : 1
        potholes.push({ x: s * rand(MEDIAN_HALF_WIDTH + 3, ROAD_HALF_WIDTH - 3), z, hw: rand(1.6, 3.2), hl: rand(2.2, 4.5) })
      }
    }
  }

  /** Broken tarmac: a crumbled patch with rubble, dark holes and a muddy puddle. */
  private buildPothole(b: PartBuilder, p: { x: number; z: number; hw: number; hl: number }) {
    b.box(p.hw * 2, 0.012, p.hl * 2, '#4b4640', { x: p.x, y: 0.006, z: p.z, ry: rand(-0.15, 0.15) })
    b.box(p.hw * 1.3, 0.014, p.hl * 1.2, '#57514a', { x: p.x + rand(-0.4, 0.4), y: 0.008, z: p.z + rand(-0.6, 0.6), ry: rand(0, Math.PI) })
    const holes = randInt(3, 6)
    for (let i = 0; i < holes; i++) {
      const r = rand(0.3, 0.75)
      b.cyl(r, r * 0.8, 0.02, 8, '#1e1c1a', {
        x: p.x + rand(-p.hw + r, p.hw - r),
        y: 0.012,
        z: p.z + rand(-p.hl + r, p.hl - r),
        sx: rand(0.7, 1.4),
      })
    }
    if (Math.random() < 0.6) {
      b.cyl(rand(0.6, 1.1), rand(0.6, 1.1), 0.02, 10, '#6b6152', { x: p.x + rand(-0.6, 0.6), y: 0.014, z: p.z + rand(-1, 1), sx: 1.5 })
    }
    const rubble = randInt(6, 12)
    for (let i = 0; i < rubble; i++) {
      const s = rand(0.08, 0.22)
      b.box(s, s * 0.6, s, pick(['#3a3a3e', '#6e6a62', '#8a8274']), {
        x: p.x + rand(-p.hw, p.hw),
        y: s * 0.3,
        z: p.z + rand(-p.hl, p.hl),
        ry: rand(0, Math.PI),
      })
    }
  }

  /**
   * A goli: a narrow lane between the shophouses, too tight for buses and trucks, with an
   * open drain on each side, wires criss-crossing overhead and a few rickshaws parked up.
   */
  private buildGoli(b: PartBuilder, facade: PartBuilder, signs: PartBuilder, wires: number[], s: number, lz: number) {
    const x0 = ROAD_HALF_WIDTH + 0.1
    const mid = x0 + GOLI_DEPTH / 2
    b.box(GOLI_DEPTH, 0.06, GOLI_HALF * 2, '#58544c', { x: s * mid, y: 0.0, z: lz })
    b.box(GOLI_DEPTH, 0.062, 1.3, '#625d54', { x: s * mid, y: 0.001, z: lz + rand(-0.4, 0.4) })
    for (const d of [-1, 1]) {
      const ez = lz + d * (GOLI_HALF - 0.18)
      b.box(GOLI_DEPTH - 3, 0.07, 0.34, '#2a2723', { x: s * (mid + 1.5), y: 0.005, z: ez })
      b.box(GOLI_DEPTH - 3, 0.12, 0.08, '#8b857a', { x: s * (mid + 1.5), y: 0.06, z: ez - d * 0.2 })
      // painted kerb noses where the lane meets the road
      b.box(0.3, 0.3, 0.9, '#f2c230', { x: s * (x0 + 0.3), y: 0.15, z: lz + d * (GOLI_HALF + 0.45) })
    }
    // a lane-name board on a little arch over the mouth, facing the road
    const archX = s * (BUILDING_LINE + 1.2)
    for (const d of [-1, 1]) b.box(0.14, 4.6, 0.14, '#3d5a48', { x: archX, y: 2.3, z: lz + d * (GOLI_HALF - 0.1) })
    b.box(0.12, 0.12, GOLI_HALF * 2, '#3d5a48', { x: archX, y: 4.6, z: lz })
    signs.add(signPlane(GOLI_HALF * 1.7, GOLI_HALF * 0.42, randInt(0, SIGNS.length - 1)), '#ffffff', {
      x: archX - s * 0.1,
      y: 4.05,
      z: lz,
      ry: s < 0 ? HALF_PI : -HALF_PI,
    })
    // the lane bends away at the far end behind an old building
    const endFloors = randInt(3, 5)
    facade.add(buildingBox(9, endFloors * 3.2, 13, endFloors), pick(BUILDING_TINTS), {
      x: s * (x0 + GOLI_DEPTH + 4.5),
      y: (endFloors * 3.2) / 2,
      z: lz,
    })
    for (let k = 0; k < 6; k++) {
      const wx = s * (BUILDING_LINE + 2 + k * rand(3.5, 6))
      pushCatenary(wires, [wx, rand(5.2, 7.5), lz + GOLI_HALF + 0.2], [wx + s * rand(-2, 2), rand(5.2, 7.5), lz - GOLI_HALF - 0.2], rand(0.3, 0.7), 6)
    }
    const parked = randInt(1, 2)
    for (let i = 0; i < parked; i++) {
      const d = i % 2 ? 1 : -1
      b.addTemplate(pick(this.lib.rickshawsEmpty), {
        x: s * (BUILDING_LINE + rand(6, 20)),
        y: 0,
        z: lz + d * (GOLI_HALF - 0.75),
        ry: s < 0 ? -HALF_PI : HALF_PI,
      })
    }
    const people = randInt(2, 4)
    for (let i = 0; i < people; i++) {
      b.addTemplate(pick(this.lib.people), {
        x: s * (BUILDING_LINE + rand(2, 24)),
        y: 0.03,
        z: lz + rand(-GOLI_HALF + 0.6, GOLI_HALF - 0.6),
        ry: rand(0, Math.PI * 2),
      })
    }
  }

  /**
   * A pedestrian footbridge like the ones over Mirpur Road: painted railings and a long flight of stairs down onto each pavement.
   */
  private buildFootbridge(b: PartBuilder) {
    const lz = FOOTBRIDGE_Z
    const y = FOOTBRIDGE_Y
    const stairX = ROAD_HALF_WIDTH + 1.75
    const half = stairX + 0.8
    const paint = pick(['#b3322c', '#2f6b4f', '#2c5c9a'])
    const concrete = '#a8a196'
    b.box(half * 2, 0.5, 2.6, concrete, { y: y - 0.25, z: lz })
    b.box(half * 2, 0.04, 2.4, '#7d776d', { y: y + 0.02, z: lz })
    for (const d of [-1, 1]) {
      const rz = lz + d * 1.25
      b.box(half * 2, 0.08, 0.08, paint, { y: y + 1.15, z: rz })
      b.box(half * 2, 0.05, 0.05, paint, { y: y + 0.6, z: rz })
      b.box(half * 2, 0.55, 0.06, paint, { y: y - 0.2, z: lz + d * 1.33 })
      for (let x = -half + 0.3; x < half; x += 1.6) b.box(0.07, 1.15, 0.07, paint, { x, y: y + 0.58, z: rz })
    }
    // columns at both kerbs and on the divider
    for (const x of [-half + 0.5, half - 0.5]) b.box(0.55, y - 0.5, 0.55, concrete, { x, y: (y - 0.5) / 2, z: lz })
    b.box(0.6, y - 0.5 - MEDIAN_Y, 0.6, concrete, { y: MEDIAN_Y + (y - 0.5 - MEDIAN_Y) / 2, z: lz })

    const steps = 26
    const run = 13.5
    const top = lz - 1.3
    for (const s of [-1, 1]) {
      const x = s * stairX
      b.box(1.7, 0.4, 2.6, concrete, { x, y: y - 0.2, z: lz })
      for (let k = 0; k < steps; k++) {
        const sy = y * (1 - (k + 0.5) / steps)
        b.box(1.5, 0.32, run / steps + 0.02, k % 2 ? '#9c958a' : concrete, { x, y: sy - 0.16, z: top - (k + 0.5) * (run / steps) })
      }
      const slope = Math.atan2(y, run)
      const len = Math.hypot(y, run)
      for (const d of [-1, 1]) {
        b.box(0.07, 0.07, len, paint, { x: x + d * 0.78, y: y / 2 + 1.0, z: top - run / 2, rx: -slope })
        b.box(0.12, 0.5, len, paint, { x: x + d * 0.8, y: y / 2 - 0.1, z: top - run / 2, rx: -slope })
      }
      b.box(0.4, y / 2, 0.4, concrete, { x, y: y / 4, z: top - run * 0.45 })
      for (let i = 0; i < 2; i++) {
        const k = randInt(3, steps - 3)
        b.addTemplate(pick(this.lib.people), { x: x + rand(-0.4, 0.4), y: y * (1 - (k + 0.5) / steps), z: top - (k + 0.5) * (run / steps), ry: Math.random() < 0.5 ? 0 : Math.PI })
      }
    }
    const walkers = randInt(3, 6)
    for (let i = 0; i < walkers; i++) {
      b.addTemplate(pick(this.lib.people), { x: rand(-half + 2, half - 2), y: y + 0.04, z: lz + rand(-0.7, 0.7), ry: Math.random() < 0.5 ? HALF_PI : -HALF_PI })
    }
  }

  /**
   * An elevated flyover like the ones over Moghbazar or Mayor Hanif: a concrete deck on
   * mural-painted piers standing in the divider. Each end climbs out of the middle lanes of
   * the road: a filled ramp between retaining walls first, then piers once it is high enough.
   */
  private buildFlyover(parts: ChunkParts, chunk: Chunk) {
    const { base: b, lamps, murals, roadSigns } = parts
    const divider = new Divider(), bulbs = new Divider()
    chunk.deckMedian = [divider, bulbs]
    const part = chunk.flyover as FlyoverPart
    const ramp = isRamp(part)
    const step = ramp ? 2.5 : 5
    const yAt = (lz: number) => deckHeight(partT(part, lz))

    for (let lz = 0; lz > -CHUNK_LENGTH + 0.01; lz -= step) {
      const z0 = lz
      const z1 = lz - step
      const y0 = yAt(z0)
      const y1 = yAt(z1)
      const mz = (z0 + z1) / 2
      const my = (y0 + y1) / 2
      const len = Math.hypot(step, y1 - y0)
      const rx = Math.asin((y1 - y0) / len)
      const seg = len + 0.06
      const at = { z: mz, rx }

      b.box(DECK_HALF * 2, DECK_THICK, seg, FLYOVER_GREY, { ...at, y: my - DECK_THICK / 2 })
      b.box(DECK_HALF * 2 - 0.9, 0.04, seg, '#3c3c42', { ...at, y: my + 0.02 })
      for (const side of [-1, 1]) {
        b.box(0.4, 1.0, seg, '#d4cdbf', { ...at, x: side * (DECK_HALF - 0.2), y: my + 0.5 })
        // a dark weathering streak down the outside face, like every Dhaka flyover
        if (my > 1.5) b.box(0.02, 0.7, seg, '#8a8478', { ...at, x: side * (DECK_HALF + 0.01), y: my - 0.5 })
        b.box(0.12, 0.02, seg, '#e8e4da', { ...at, x: side * (DECK_HALF - 0.75), y: my + 0.045 })
        b.box(0.12, 0.02, seg, '#e8b71a', { ...at, x: side * 0.5, y: my + 0.045 })
        if (Math.round(-lz) % 5 === 0) {
          b.box(0.15, 0.02, 2.4, '#e8e4da', { ...at, x: side * 3.5, y: my + 0.05 })
        }
      }
      // concrete divider with a painted top
      divider.box(0.5, 0.8, seg, '#d4cdbf', { ...at, y: my + 0.4 })
      divider.box(0.52, 0.06, seg, '#f2c230', { ...at, y: my + 0.82 })

      if (!ramp || my >= SOLID_BELOW) {
        b.box(DECK_HALF * 1.1, GIRDER_DROP, seg, '#a8a194', { ...at, y: my - DECK_THICK - GIRDER_DROP / 2 })
      } else {
        // the low part of a ramp: an earth-filled embankment between painted retaining walls
        const fillH = Math.min(y0, y1) - DECK_THICK + 0.05
        if (fillH < 0.9) {
          // low kerb along the foot of the ramp where the deck meets the road
          for (const side of [-1, 1]) {
            b.box(0.5, 0.9, step + 0.04, '#cfc8bb', { x: side * (DECK_HALF + 0.05), y: 0.45, z: mz })
          }
        }
        if (fillH > 0.05) {
          b.box(DECK_HALF * 2 - 0.1, fillH, step + 0.02, '#a39c8e', { y: fillH / 2, z: mz })
          if (fillH > 1.4) {
            for (const side of [-1, 1]) {
              murals.add(muralPlane(step - 0.12, fillH - 0.4, randInt(0, MURAL_COUNT - 1)), '#ffffff', {
                x: side * (DECK_HALF - 0.03),
                y: 0.2 + (fillH - 0.4) / 2,
                z: mz,
                ry: side > 0 ? HALF_PI : -HALF_PI,
              })
            }
          }
        }
      }
    }

    // lamp posts on the divider, and under the deck to light the road below
    for (const lz of [-10, -30]) {
      const y = yAt(lz)
      divider.addPost(lz, y, .8, bulbs)
      for (const side of [-1, 1]) {
        if (!ramp || y >= SOLID_BELOW) {
          lamps.box(1.2, 0.08, 0.35, '#ffffff', { x: side * 3.5, y: y - DECK_THICK - GIRDER_DROP - 0.05, z: lz })
        }
      }
    }

    divider.attach(chunk.group, this.mats.vertex)
    bulbs.attach(chunk.group, this.mats.lamp)
    this.buildPiers(b, murals, chunk, yAt)

    if (ramp) {
      // where the ramp leaves the road: traffic drives in from +z on the x < 0 side at local
      // z = 0, and from -z on the x > 0 side at local z = -CHUNK_LENGTH
      if (part.t0 === 0) this.buildRampMouth(b, roadSigns, 0, -1)
      if (part.t1 === 0) this.buildRampMouth(b, roadSigns, -CHUNK_LENGTH, 1)
    } else if (this.gantryCooldown <= 0 && Math.random() < 0.3) {
      this.gantryCooldown = randInt(16, 26)
      this.buildDeckGantry(b, roadSigns, -22)
    }
  }

  /** Piers stand in the divider every 20 m, painted with murals on every face. */
  private buildPiers(b: PartBuilder, murals: PartBuilder, chunk: Chunk, yAt: (lz: number) => number) {
    if (chunk.uturn) return
    for (const lz of [0, -20]) {
      if (chunk.rail !== null && Math.abs(lz - chunk.rail) < RAIL_CLEAR_HALF + 2) continue
      const deck = yAt(lz)
      if (deck < SOLID_BELOW) continue
      const capY = deck - DECK_THICK - GIRDER_DROP - 0.45
      const h = capY - 0.45 - MEDIAN_Y
      ;(chunk.piers ??= []).push({z:lz,w:PIER_W+.4,l:PIER_L+.4})
      b.box(PIER_W, h, PIER_L, FLYOVER_GREY, { y: MEDIAN_Y + h / 2, z: lz })
      b.box(PIER_W + 0.4, 0.4, PIER_L + 0.4, '#a8a194', { y: MEDIAN_Y + 0.2, z: lz })
      // the T-shaped pier cap the deck sits on
      b.box(DECK_HALF * 1.6, 0.9, PIER_L * 0.7, '#b0a99c', { y: capY, z: lz })
      const muralH = h - 1.0
      if (muralH < 1.5) continue
      const my = MEDIAN_Y + 0.6 + muralH / 2
      const first = randInt(0, MURAL_COUNT - 1)
      for (const side of [-1, 1]) {
        murals.add(muralPlane(PIER_L - 0.2, muralH, (first + (side > 0 ? 0 : 1)) % MURAL_COUNT), '#ffffff', {
          x: side * (PIER_W / 2 + 0.012),
          y: my,
          z: lz,
          ry: side > 0 ? HALF_PI : -HALF_PI,
        })
        murals.add(muralPlane(PIER_W - 0.15, muralH, (first + (side > 0 ? 2 : 3)) % MURAL_COUNT), '#ffffff', {
          y: my,
          z: lz + side * (PIER_L / 2 + 0.012),
          ry: side > 0 ? 0 : Math.PI,
        })
      }
    }
  }

  /**
   * Where a ramp meets the road. `approachSide` is the side of the road (sign of x) whose
   * traffic drives into the ramp here: striped noses, painted chevrons and the entry signs.
   */
  private buildRampMouth(b: PartBuilder, roadSigns: PartBuilder, lz: number, approachSide: 1 | -1) {
    // x < 0 traffic heads towards -z, so it arrives from +z; x > 0 traffic the other way
    const toward = -approachSide
    for (const s of [-1, 1]) {
      b.cyl(0.45, 0.45, 1.0, 10, '#f2c230', { x: s * (DECK_HALF + 0.05), y: 0.5, z: lz })
      for (let k = 0; k < 3; k++) {
        b.cyl(0.47, 0.47, 0.12, 10, '#1d1d1f', { x: s * (DECK_HALF + 0.05), y: 0.2 + k * 0.3, z: lz })
      }
    }
    // chevrons painted on the road in the climbing lanes
    for (let k = 0; k < 3; k++) {
      const cz = lz + toward * (4 + k * 3)
      for (const s of [-1, 1]) {
        b.box(0.35, 0.02, 2.2, '#f1eee6', {
          x: approachSide * 3.5 + s * 0.7,
          y: 0.015,
          z: cz,
          ry: s * 0.6 * toward,
        })
      }
    }
    const signX = approachSide * (RAMP_WALL_X + 0.7)
    const signZ = lz + toward * 3
    b.cyl(0.08, 0.08, 5.6, 6, '#b8b2a7', { x: signX, y: 2.8, z: signZ })
    const ry = toward > 0 ? 0 : Math.PI
    roadSigns.add(roadSignPlane(2.6, 1.3, 6), '#ffffff', { x: signX, y: 4.9, z: signZ + toward * 0.06, ry })
    roadSigns.add(roadSignPlane(2.6, 1.3, 7), '#ffffff', { x: signX, y: 3.45, z: signZ + toward * 0.06, ry })
    b.box(2.7, 2.95, 0.06, '#5b5b5b', { x: signX, y: 4.17, z: signZ })
  }

  /** Green direction boards over the deck, facing traffic on both halves. */
  private buildDeckGantry(b: PartBuilder, roadSigns: PartBuilder, lz: number) {
    const top = DECK_Y + GANTRY_CLEAR
    for (const s of [-1, 1]) {
      b.box(0.3, top + 1.9 - DECK_Y, 0.3, '#9aa0a3', { x: s * (DECK_HALF - 0.25), y: (DECK_Y + top + 1.9) / 2, z: lz })
    }
    b.box(DECK_HALF * 2 - 0.2, 0.35, 0.35, '#9aa0a3', { y: top + 1.75, z: lz })
    const picks = [0, 1, 2, 3, 4, 5].sort(() => Math.random() - 0.5)
    const boards: [number, number][] = [[-1.9, 1], [-5.1, 1], [1.9, -1], [5.1, -1]]
    boards.forEach(([x, face], i) => {
      b.box(3.2, 1.65, 0.08, '#6f7477', { x, y: top + 0.8, z: lz + face * 0.15 })
      roadSigns.add(roadSignPlane(3.1, 1.55, picks[i]), '#ffffff', {
        x,
        y: top + 0.8,
        z: lz + face * 0.22,
        ry: face > 0 ? 0 : Math.PI,
      })
    })
  }

  /** The same green boards over the ground road, high enough for the chase camera. */
  private buildRoadGantry(b: PartBuilder, roadSigns: PartBuilder, lz: number) {
    const top = GANTRY_CLEAR
    for (const s of [-1, 1]) {
      b.box(0.3, top + 1.9, 0.3, '#9aa0a3', { x: s * (ROAD_HALF_WIDTH + 0.6), y: (top + 1.9) / 2, z: lz })
    }
    b.cyl(0.18, 0.18, top + 1.9, 8, '#9aa0a3', { y: (top + 1.9) / 2 + MEDIAN_Y, z: lz })
    b.box(ROAD_HALF_WIDTH * 2 + 1.2, 0.35, 0.35, '#9aa0a3', { y: top + 1.75, z: lz })
    const picks = [0, 1, 2, 3, 4, 5].sort(() => Math.random() - 0.5)
    const boards: [number, number][] = [[-4.2, 1], [-8.4, 1], [-12.6, 1], [4.2, -1], [8.4, -1], [12.6, -1]]
    boards.forEach(([x, face], i) => {
      if (i % 3 === 2 && Math.random() < 0.5) return
      b.box(3.7, 1.9, 0.08, '#6f7477', { x, y: top + 0.75, z: lz + face * 0.15 })
      roadSigns.add(roadSignPlane(3.6, 1.8, picks[i]), '#ffffff', {
        x,
        y: top + 0.75,
        z: lz + face * 0.22,
        ry: face > 0 ? 0 : Math.PI,
      })
    })
  }

  private buildRoad(b: PartBuilder, chunk: Chunk) {
    b.box(ROAD_HALF_WIDTH * 2, 0.1, CHUNK_LENGTH, '#3b3b40', { y: -0.05, z: -CHUNK_LENGTH / 2 })
    const zebra = chunk.zebra
    for (const s of [-1, 1]) {
      for (let z = -2; z > -CHUNK_LENGTH; z -= 8) {
        if (zebra !== null && Math.abs(z - 1.5 - zebra) < ZEBRA_HALF + 3) continue
        if (chunk.rail !== null && Math.abs(z - 1.5 - chunk.rail) < 5) continue
        for (const lx of LANE_LINES) {
          b.box(0.16, 0.02, 3, '#e8e4da', { x: s * lx, y: 0.012, z: z - 1.5 })
        }
      }
      // solid edge lines along the kerb and the median
      b.box(0.14, 0.02, CHUNK_LENGTH, '#e8e4da', { x: s * (ROAD_HALF_WIDTH - 0.35), y: 0.011, z: -CHUNK_LENGTH / 2 })
      if (chunk.uturn) {
        b.box(0.14, 0.02, -UTURN_FROM, '#e8b71a', { x: s * (MEDIAN_HALF_WIDTH + 0.25), y: 0.011, z: UTURN_FROM / 2 })
        const tail = CHUNK_LENGTH + UTURN_TO
        b.box(0.14, 0.02, tail, '#e8b71a', { x: s * (MEDIAN_HALF_WIDTH + 0.25), y: 0.011, z: UTURN_TO - tail / 2 })
      } else {
        b.box(0.14, 0.02, CHUNK_LENGTH, '#e8b71a', { x: s * (MEDIAN_HALF_WIDTH + 0.25), y: 0.011, z: -CHUNK_LENGTH / 2 })
      }
    }

    if (zebra !== null) {
      // stripes run along the traffic, across both carriageways; stop lines before them
      for (const s of [-1, 1]) {
        for (let x = MEDIAN_HALF_WIDTH + 0.6; x < ROAD_HALF_WIDTH - 0.4; x += 1) {
          b.box(0.5, 0.02, ZEBRA_HALF * 2, '#f1eee6', { x: s * x, y: 0.014, z: zebra })
        }
        b.box(ROAD_HALF_WIDTH - MEDIAN_HALF_WIDTH - 0.4, 0.02, 0.4, '#f1eee6', {
          x: s * (MEDIAN_HALF_WIDTH + ROAD_HALF_WIDTH) / 2,
          y: 0.014,
          z: zebra - s * (ZEBRA_HALF + 2.2),
        })
      }
    }

    if (chunk.uturn) {
      // painted U-turn arrows in the inside lane, and the turning lane in our carriageway
      for (const s of [-1, 1]) {
        const lz = s < 0 ? -24 : -16
        const x0 = s * 2.5
        b.box(0.3, 0.02, 3.2, '#f1eee6', { x: x0 - s * 0.6, y: 0.014, z: lz })
        b.box(0.3, 0.02, 2.2, '#f1eee6', { x: x0 + s * 0.6, y: 0.014, z: lz - s * 0.5 })
        b.box(1.5, 0.02, 0.3, '#f1eee6', { x: x0, y: 0.014, z: lz - s * 1.6 })
        b.cone(0.55, 0.9, 3, '#f1eee6', { x: x0 + s * 0.6, y: 0.014, z: lz + s * 0.9, rx: s * HALF_PI, sy: 1, sz: 0.04 })
      }
    }
    const patches = randInt(3, 6)
    for (let i = 0; i < patches; i++) {
      const s = Math.random() < 0.5 ? -1 : 1
      b.box(rand(1, 3), 0.01, rand(1, 4), pick(['#323237', '#45454b', '#2c2c30']), {
        x: s * rand(MEDIAN_HALF_WIDTH + 1, ROAD_HALF_WIDTH - 1),
        y: 0.003,
        z: -rand(1, CHUNK_LENGTH - 1),
        ry: rand(0, Math.PI),
      })
    }
    if (Math.random() < 0.5) {
      const s = Math.random() < 0.5 ? -1 : 1
      b.cyl(0.45, 0.45, 0.02, 10, '#26262a', {
        x: s * rand(MEDIAN_HALF_WIDTH + 1.5, ROAD_HALF_WIDTH - 1.5),
        y: 0.006,
        z: -rand(2, CHUNK_LENGTH - 2),
      })
    }
  }

  /**
   * Raised concrete divider like on Airport Road or Mirpur Road: yellow/black
   * painted kerbs, a dusty strip of shrubs, an iron railing and tall twin lamps.
   */
  /**
   * The divider opens up for U-turns, with painted noses at each end and a blue sign.
   */
  private buildUturnMedian(b: PartBuilder) {
    const w = MEDIAN_HALF_WIDTH * 2
    for (const [from, to] of [[0, UTURN_FROM], [UTURN_TO, -CHUNK_LENGTH]]) {
      const len = from - to
      b.box(w, MEDIAN_Y, len, '#a8a196', { y: MEDIAN_Y / 2, z: (from + to) / 2 })
      for (let i = 0; i < len; i++) {
        const color = i % 2 === 0 ? '#f2c230' : '#1d1d1f'
        for (const s of [-1, 1]) {
          b.box(0.22, MEDIAN_Y + 0.04, 1, color, { x: s * (MEDIAN_HALF_WIDTH - 0.1), y: (MEDIAN_Y + 0.04) / 2, z: from - i - 0.5 })
        }
      }
    }
    for (const z of [UTURN_FROM, UTURN_TO]) {
      b.cyl(MEDIAN_HALF_WIDTH, MEDIAN_HALF_WIDTH, MEDIAN_Y + 0.04, 10, '#f2c230', { y: (MEDIAN_Y + 0.04) / 2, z })
      b.box(0.5, 0.5, 0.5, '#e8e4da', { y: MEDIAN_Y + 0.25, z, ry: Math.PI / 4 })
    }
    // blue U-turn sign on a pole at both ends, visible from both carriageways
    for (const [z, face] of [[UTURN_FROM - 0.6, 1], [UTURN_TO + 0.6, -1]]) {
      b.cyl(0.06, 0.06, 3.2, 6, '#b8b2a7', { y: MEDIAN_Y + 1.6, z })
      b.box(1.3, 1.3, 0.06, '#1f4e9c', { y: MEDIAN_Y + 3.0, z })
      b.box(1.36, 1.36, 0.04, '#f1eee6', { y: MEDIAN_Y + 3.0, z: z - face * 0.02 })
      const fz = z + face * 0.05
      b.box(0.14, 0.7, 0.03, '#f1eee6', { x: -0.25, y: MEDIAN_Y + 2.95, z: fz })
      b.box(0.14, 0.5, 0.03, '#f1eee6', { x: 0.25, y: MEDIAN_Y + 2.85, z: fz })
      b.box(0.64, 0.14, 0.03, '#f1eee6', { y: MEDIAN_Y + 3.3, z: fz })
      b.cone(0.2, 0.25, 3, '#f1eee6', { x: 0.25, y: MEDIAN_Y + 2.55, z: fz, rx: Math.PI, sz: 0.15 })
    }
  }

  private buildMedian(
    b: Divider,
    lamps: Divider,
    zebra: number | null,
    rail: number | null = null,
    ramp = false,
  ) {
    const w = MEDIAN_HALF_WIDTH * 2
    const inRail = (z: number, pad = 0) => rail !== null && Math.abs(z - rail) < RAIL_MEDIAN_HALF + pad
    const spans: [number, number][] =
      rail === null ? [[0, -CHUNK_LENGTH]] : [[0, rail + RAIL_MEDIAN_HALF], [rail - RAIL_MEDIAN_HALF, -CHUNK_LENGTH]]
    for (const [from, to] of spans) {
      const len = from - to
      b.box(w, MEDIAN_Y, len, '#a8a196', { y: MEDIAN_Y / 2, z: (from + to) / 2 })
      b.box(w - 0.5, 0.06, len, '#7d6a4f', { y: MEDIAN_Y + 0.02, z: (from + to) / 2 })
    }
    if (rail !== null) {
      // painted noses where the divider stops for the railway
      for (const z of [rail + RAIL_MEDIAN_HALF, rail - RAIL_MEDIAN_HALF]) {
        b.cyl(MEDIAN_HALF_WIDTH, MEDIAN_HALF_WIDTH, MEDIAN_Y + 0.04, 10, '#f2c230', { y: (MEDIAN_Y + 0.04) / 2, z })
      }
    }
    for (let i = 0; i < CHUNK_LENGTH; i++) {
      if (inRail(-i - 0.5, 0.5)) continue
      const color = i % 2 === 0 ? '#f2c230' : '#1d1d1f'
      for (const s of [-1, 1]) {
        b.box(0.22, MEDIAN_Y + 0.04, 1, color, { x: s * (MEDIAN_HALF_WIDTH - 0.1), y: (MEDIAN_Y + 0.04) / 2, z: -i - 0.5 })
      }
    }
    // knee-high iron railing that people still climb over
    const railY = MEDIAN_Y + 0.05
    // the railing opens at the zebra, otherwise there is a broken gap everybody squeezes through
    const gapZ = zebra ?? -rand(6, CHUNK_LENGTH - 6)
    const gapHalf = zebra !== null ? ZEBRA_HALF : 0.9
    for (let z = -0.5; z > -CHUNK_LENGTH; z -= 2.5) {
      if (Math.abs(z - gapZ) < gapHalf + 0.3 || inRail(z, 0.5)) continue
      b.box(0.06, 1.0, 0.06, '#2f5d4a', { y: railY + 0.5, z })
    }
    const railSpans: [number, number][] =
      rail === null
        ? [[0, gapZ + gapHalf], [gapZ - gapHalf, -CHUNK_LENGTH]]
        : [[0, rail + RAIL_MEDIAN_HALF + 0.5], [rail - RAIL_MEDIAN_HALF - 0.5, -CHUNK_LENGTH]]
    for (const [from, to] of railSpans) {
      const len = from - to
      if (len <= 0) continue
      b.box(0.05, 0.05, len, '#2f5d4a', { y: railY + 0.95, z: (from + to) / 2 })
      b.box(0.04, 0.04, len, '#2f5d4a', { y: railY + 0.5, z: (from + to) / 2 })
    }

    const shrubs = randInt(5, 9)
    for (let i = 0; i < shrubs; i++) {
      const z = -rand(1, CHUNK_LENGTH - 1)
      if (Math.abs(z - gapZ) < gapHalf + 0.3 || inRail(z, 0.6)) continue
      b.ico(rand(0.32, 0.5), pick(['#4f7d3a', '#5d8a44', '#3e6b33', '#7a8a3a']), {
        x: rand(-0.3, 0.3),
        y: MEDIAN_Y + 0.25,
        z,
        sy: rand(0.6, 0.9),
      })
    }
    // twin-arm median lamp posts (a ramp has its own lamps up on the deck)
    for (const z of [-10, -30]) {
      if (ramp || inRail(z, 1.5)) continue
      b.addPost(z, 0, MEDIAN_Y, lamps, pick(['#c8102e', '#0b6e4f', '#1f4e9c']))
    }
  }

  private moveMetroTrain(busZ: number, dt: number) {
    const j = this.junctionNear(busZ, 350)
    const along = this.onMetro
    this.train.visible = along || !!(j && !j.garden)
    if (!this.train.visible) return
    const origin = along ? busZ : 0
    this.trainCoordinate += this.trainDirection * dt * 29
    if (Math.abs(this.trainCoordinate - origin) > 300) {
      this.trainCoordinate = origin - this.trainDirection * 300
    }
    const lateral = this.trainDirection * 2.2
    this.train.rotation.y = along ? -HALF_PI : 0
    this.train.position.set(along ? -lateral : this.trainCoordinate, 13.48,
      along ? this.trainCoordinate : j!.center + lateral)
  }

  /** Clear the normal shop rows, utility cables and stalls from the station approaches. */
  private stationGrounds(b: StreetBuilder, facade: PartBuilder, lamps: PartBuilder, s: number, station: boolean) {
    const curb = ROAD_HALF_WIDTH + 3.2
    const paving = station ? 28 : 22
    b.box(paving-curb, SIDEWALK_Y, CHUNK_LENGTH, '#c5bfb2',
      { x: s*(paving+curb)/2, y: SIDEWALK_Y/2, z: -20 })
    b.box(70-paving, .28, CHUNK_LENGTH, '#799551', { x: s*(70+paving)/2, y: .06, z: -20 })
    for (const z of POLE_Z) {
      const x = s*POLE_X
      b.cyl(.075, .13, 7.1, 8, '#677273', { x, y: 3.8, z })
      b.box(1.7, .1, .13, '#677273', { x: x-s*.82, y: 7.34, z })
      lamps.box(.68, .12, .3, '#ffffff', { x: x-s*1.55, y: 7.26, z })
    }
    if (station) {
      stationAccess(b, lamps, s, SIDEWALK_Y, (x, y, z, ry) => b.shelteredPerson({ x, y, z, ry }))
      // Keep the route from the curb to the entrance open.
      for (const z of [-11, -23, -32]) {
        b.box(1.3, .42, 3.8, '#d3cec1', { x: s*19, y: .46, z })
        for (const dz of [-1.25, 0, 1.25]) {
          b.ico(.75, '#487c43', { x: s*19, y: .87, z: z+dz, sy: .72 })
        }
      }
    }
    // Low hedges frame the plaza and keep sightlines to the stairs open.
    for (let row = 0; row < 4; row++) {
      const z = -5-row*10
      b.box(.94, .33, 7.6, '#d6cbb3', { x: s*(paving+.5), y: .34, z })
      for (let i = -3; i <= 3; i++) {
        b.ico(.67, pick(['#506e37', '#547e40', '#659449']),
          { x: s*(paving+.5), y: .68, z: z+i, sy: rand(.66, .96), sz: 1.25 })
      }
    }
    for (const z of [-6, -18, -30]) {
      const x = s*(paving-1.2)
      b.box(.65, .1, 2.6, '#965832', { x, y: .72, z })
      for (const dz of [-.95, .95]) b.box(.52, .45, .16, '#645f58', { x, y: .47, z: z+dz })
    }
    for (let i = 0; i < 6; i++) {
      const x = s*rand(16.96, station ? 17.9 : 20.25)
      b.addTemplate(pick(this.lib.people), { x, y: SIDEWALK_Y, z: -3-i*6+rand(-1, 1), ry: rand(0, 2*Math.PI) })
    }
    for (let i = 0; i < 12; i++) {
      const x = s*(paving+3+Math.floor(i/6)*9+rand(-1, 1))
      const z = -3.6-(i%6)*6.5+rand(-.8, .8)
      const k = rand(1, 1.85)
      b.addTemplate(this.lib.tree, { x, y: .2, z, sx: k, sy: k, sz: k, ry: rand(0, Math.PI) })
    }
    // Keep the skyline behind the tree line instead of putting towers at the curb.
    for (const [distance, z] of [[52, -10], [61, -30]]) {
      const floors = randInt(3, 7), h = floors*3.2
      const x = s*distance
      facade.add(buildingBox(13, h, 15, floors), pick(BUILDING_TINTS), { x, y: h/2, z })
      b.box(13.2, .36, 15.2, '#e1d6c4', { x, y: h+.18, z })
      b.cyl(.85, .85, 1.5, 8, '#34343b', { x, y: h+1, z: z+4 })
    }
  }

  private buildSidewalk(b: PartBuilder, s: number, goliZ: number | null = null) {
    const spans: [number, number][] =
      goliZ === null ? [[0, -CHUNK_LENGTH]] : [[0, goliZ + GOLI_HALF], [goliZ - GOLI_HALF, -CHUNK_LENGTH]]
    for (const [from, to] of spans) {
      b.box(3.2, SIDEWALK_Y, from - to, '#9a948a', {
        x: s * (9.6 + ROADSIDE_SHIFT),
        y: SIDEWALK_Y / 2,
        z: (from + to) / 2,
      })
    }
    for (let i = 0; i < CHUNK_LENGTH; i++) {
      if (goliZ !== null && Math.abs(-i - 0.5 - goliZ) < GOLI_HALF) continue
      b.box(0.25, 0.3, 1, i % 2 === 0 ? '#f2c230' : '#1d1d1f', {
        x: s * (ROAD_HALF_WIDTH + 0.1),
        y: 0.15,
        z: -i - 0.5,
      })
    }
  }

  private buildPoles(b: PartBuilder, lamps: PartBuilder, wires: number[], s: number, rail: number | null) {
    const x = s * POLE_X
    for (const zp of POLE_Z) {
      if (rail !== null && Math.abs(zp - rail) < RAIL_CLEAR_HALF) continue
      b.cyl(0.11, 0.16, 8.6, 6, '#b8b2a7', { x, y: 4.3, z: zp })
      b.box(1.9, 0.12, 0.12, '#8d877c', { x, y: 8.1, z: zp })
      b.cyl(0.36, 0.36, 0.7, 7, '#1a1a1a', { x, y: 6.6, z: zp })
      if (Math.random() < 0.35) b.box(0.6, 0.9, 0.6, '#6e7377', { x: x + s * 0.4, y: 5.6, z: zp })
      // street lamp arm
      b.box(1.6, 0.08, 0.08, '#8d877c', { x: x - s * 0.8, y: 7.4, z: zp })
      lamps.box(0.4, 0.12, 0.25, '#ffffff', { x: x - s * 1.55, y: 7.32, z: zp })

      const next = zp - 20
      for (let k = 0; k < 5; k++) {
        const ax = s * (7.95 + ROADSIDE_SHIFT + k * 0.32)
        const ay = 8.05 - (k % 2) * 0.25
        pushCatenary(wires, [ax, ay, zp], [ax, ay, next], rand(0.4, 1.2))
      }
      // the famous tangle of cables around every pole
      let px = x + rand(-0.4, 0.4)
      let py = 6.6 + rand(-0.4, 0.4)
      let pz = zp + rand(-0.4, 0.4)
      for (let i = 0; i < 16; i++) {
        const nx = x + rand(-0.55, 0.55)
        const ny = 6.6 + rand(-0.5, 0.5)
        const nz = zp + rand(-0.55, 0.55)
        wires.push(px, py, pz, nx, ny, nz)
        px = nx
        py = ny
        pz = nz
      }
    }
  }

  private buildBuildings(
    base: PartBuilder,
    facade: PartBuilder,
    signs: PartBuilder,
    lamps: PartBuilder,
    wires: number[],
    s: number,
    rail: number | null,
    goliZ: number | null = null,
  ) {
    const faceX = s * BUILDING_LINE
    const facing = s < 0 ? HALF_PI : -HALF_PI
    // the railway and a goli both run through a gap between the buildings
    const gap = rail !== null ? { mid: rail, half: RAIL_CLEAR_HALF } : goliZ !== null ? { mid: goliZ, half: GOLI_HALF + 0.15 } : null
    let z = -rand(0, 1.5)
    while (z > -CHUNK_LENGTH + 3) {
      const gapTop = gap === null ? -Infinity : gap.mid + gap.half
      const limit = gap !== null && z > gapTop ? gapTop : -CHUNK_LENGTH
      if (gap !== null && z <= gapTop && z > gap.mid - gap.half) {
        z = gap.mid - gap.half
        continue
      }
      const w = Math.min(rand(7, 12.5), z - limit)
      if (w < 4) {
        if (gap !== null && limit === gapTop) {
          z = gap.mid - gap.half
          continue
        }
        break
      }
      const depth = rand(8, 12)
      const floors = randInt(3, 8)
      const h = floors * 3.2
      const zc = z - w / 2
      const tint = pick(BUILDING_TINTS)

      facade.add(buildingBox(depth, h, w, floors), tint, {
        x: s * (BUILDING_LINE + depth / 2),
        y: h / 2,
        z: zc,
      })
      base.box(0.25, 0.6, w, '#cfc6b4', { x: s * (BUILDING_LINE + 0.12), y: h + 0.3, z: zc })

      // Fluorescent tubes just under the shop awnings.
      lamps.box(.12, .1, w * .55, '#ffffff', { x: faceX - s * 1.1, y: 2.76, z: zc })
      // ground floor shop
      base.box(0.25, 3.2, w, '#cfc8bb', { x: faceX - s * 0.12, y: 1.6, z: zc })
      base.box(0.1, 2.3, w - 1.2, '#2a2420', { x: faceX - s * 0.26, y: 1.25, z: zc })
      base.box(0.12, 0.7, w - 1.2, '#8c9399', { x: faceX - s * 0.28, y: 2.05, z: zc })
      const goods = randInt(3, 6)
      for (let i = 0; i < goods; i++) {
        const gh = rand(0.3, 0.8)
        base.box(rand(0.3, 0.6), gh, rand(0.4, 1.0), pick(GOODS), {
          x: faceX - s * rand(0.35, 0.7),
          y: SIDEWALK_Y + gh / 2,
          z: zc + rand(-w / 2 + 1, w / 2 - 1),
        })
      }
      base.box(1.5, 0.08, w - 0.4, pick(AWNINGS), { x: faceX - s * 0.75, y: 3.05, z: zc, rz: s * 0.25 })

      const signH = Math.min(1.3, (w - 1.2) / 4)
      signs.add(signPlane(signH * 4, signH, randInt(0, SIGNS.length - 1)), '#ffffff', {
        x: faceX - s * 0.04,
        y: 3.55 + signH / 2,
        z: zc,
        ry: facing,
      })

      // balconies with drying laundry
      if (Math.random() < 0.55) {
        const bw = w * 0.45
        const bz = zc + rand(-w / 4, w / 4)
        for (let f = 2; f < floors; f++) {
          const y = f * 3.2
          base.box(0.9, 0.12, bw, '#bdb5a6', { x: faceX - s * 0.45, y: y + 0.05, z: bz })
          base.box(0.05, 0.9, bw, '#4a4a4a', { x: faceX - s * 0.88, y: y + 0.55, z: bz })
          if (Math.random() < 0.6) {
            base.box(0.04, 0.55, rand(0.3, 0.6), pick(LAUNDRY), {
              x: faceX - s * 0.92,
              y: y + 0.75,
              z: bz + rand(-bw / 3, bw / 3),
            })
          }
        }
      }
      // AC units
      for (let f = 1; f < floors; f++) {
        if (Math.random() < 0.3) {
          base.box(0.4, 0.4, 0.65, '#e8e8e8', {
            x: faceX - s * 0.2,
            y: f * 3.2 + 0.6,
            z: zc + rand(-w / 2 + 0.6, w / 2 - 0.6),
          })
        }
      }
      // black rooftop water tanks
      base.cyl(0.65, 0.65, 1.2, 8, '#1d1d1f', {
        x: s * (BUILDING_LINE + depth * rand(0.3, 0.8)),
        y: h + 0.6,
        z: zc + rand(-w / 3, w / 3),
      })
      if (Math.random() < 0.3) {
        base.box(0.05, 2.2, 0.05, '#777777', { x: s * (BUILDING_LINE + depth * 0.5), y: h + 1.1, z: zc })
      }
      // rooftop billboard
      if (Math.random() < 0.22 && floors <= 6) {
        const bw = Math.min(w - 1, 8)
        const bh = bw / 4
        base.box(0.15, 2.4, 0.15, '#444444', { x: s * (BUILDING_LINE + 1), y: h + 1.2, z: zc - bw / 3 })
        base.box(0.15, 2.4, 0.15, '#444444', { x: s * (BUILDING_LINE + 1), y: h + 1.2, z: zc + bw / 3 })
        base.box(0.1, bh + 0.2, bw + 0.2, '#2b2b2b', { x: s * (BUILDING_LINE + 1.05), y: h + 2.4 + bh / 2, z: zc })
        signs.add(signPlane(bw, bh, randInt(0, SIGNS.length - 1)), '#ffffff', {
          x: s * (BUILDING_LINE + 0.98),
          y: h + 2.4 + bh / 2,
          z: zc,
          ry: facing,
        })
      }
      // service drop from the nearest pole
      if (Math.random() < 0.6) {
        const zp = POLE_Z.reduce((best, p) => (Math.abs(p - zc) < Math.abs(best - zc) ? p : best))
        pushCatenary(wires, [s * POLE_X, 7.6, zp], [faceX, rand(4.5, 7), zc + rand(-2, 2)], rand(0.3, 0.8), 6)
      }

      z -= w + rand(0, 1.2)
    }
  }

  /**
   * A second, taller row of apartment blocks and office towers behind the shophouses, so
   * the skyline looks like Dhaka from up on the flyover instead of a single street front.
   */
  private buildBackRow(
    base: PartBuilder,
    facade: PartBuilder,
    signs: PartBuilder,
    s: number,
    rail: number | null,
    elevated: boolean,
    goliZ: number | null = null,
  ) {
    const facing = s < 0 ? HALF_PI : -HALF_PI
    const lineX = BUILDING_LINE + 13.5
    let z = -rand(0, 3)
    while (z > -CHUNK_LENGTH + 4) {
      if (goliZ !== null && z <= goliZ + GOLI_HALF + 0.2 && z > goliZ - GOLI_HALF - 0.2) {
        z = goliZ - GOLI_HALF - 0.2
        continue
      }
      const goliTop = goliZ !== null && z > goliZ ? goliZ + GOLI_HALF + 0.2 : -CHUNK_LENGTH
      let w = Math.min(rand(9, 16), z + CHUNK_LENGTH, z - goliTop)
      if (w < 5 && goliZ !== null && goliTop > -CHUNK_LENGTH && z - goliTop >= 2.5) w = z - goliTop
      else if (w < 5) {
        if (goliTop > -CHUNK_LENGTH) {
          z = goliZ! - GOLI_HALF - 0.2
          continue
        }
        break
      }
      const zc = z - w / 2
      if (rail !== null && Math.abs(zc - rail) < RAIL_CLEAR_HALF + w / 2) {
        z -= w + 2
        continue
      }
      const depth = rand(10, 16)
      const tower = Math.random() < (elevated ? 0.35 : 0.2)
      const floors = tower ? randInt(14, 22) : randInt(6, 12)
      const h = floors * 3.2
      const x = s * (lineX + rand(0, 4) + depth / 2)
      facade.add(buildingBox(depth, h, w, floors), pick(tower ? TOWER_TINTS : BUILDING_TINTS), { x, y: h / 2, z: zc })
      base.box(depth + 0.3, 0.5, w + 0.3, '#cfc6b4', { x, y: h + 0.25, z: zc })
      // rooftop clutter seen from the deck: tanks, a stair hut, sometimes a dish or garden
      base.cyl(0.8, 0.8, 1.5, 8, '#1d1d1f', { x: x + s * rand(-2, 2), y: h + 1.2, z: zc + rand(-w / 3, w / 3) })
      base.box(2.6, 2.4, 2.8, '#d8d0c0', { x: x - s * rand(0, 2), y: h + 1.7, z: zc + rand(-w / 4, w / 4) })
      if (Math.random() < 0.4) {
        base.box(depth * 0.5, 0.4, w * 0.4, '#5d8a44', { x, y: h + 0.7, z: zc - w / 5 })
      }
      if (Math.random() < 0.3) {
        base.cyl(0.6, 0.6, 0.08, 10, '#e8e8e8', { x: x + s * 1.5, y: h + 1.4, z: zc, rz: s * 0.8 })
      }
      if (tower && Math.random() < 0.5) {
        // a lit rooftop sign on a tower, facing the road
        const bw = Math.min(w - 2, 9)
        const bh = bw / 4
        base.box(0.2, bh + 0.3, bw + 0.3, '#2b2b2b', { x: s * (lineX + 0.6), y: h + 1 + bh / 2, z: zc })
        signs.add(signPlane(bw, bh, randInt(0, SIGNS.length - 1)), '#ffffff', {
          x: s * (lineX + 0.45),
          y: h + 1 + bh / 2,
          z: zc,
          ry: facing,
        })
      }
      z -= w + rand(0.5, 2.5)
    }
  }

  private buildPark(b:PartBuilder, s:number, flowering:boolean) {
    b.box(14,.25,40,'#75904b',{x:s*(BUILDING_LINE+7),y:.1,z:-20})
    // a small fenced green with a few scattered trees, not a wall of canopy
    const benches=randInt(1,2)
    for(let i=0;i<benches;i++) b.box(.5,.45,1.8,'#7a5a3c',{x:s*(BUILDING_LINE+rand(2,6)),y:.45,z:-rand(5,35)})
    for(let i=0;i<5;i++) {
      const x=s*(BUILDING_LINE+rand(.7,2)), z=-4-i*8
      if(i%2===0) {
        const tx=x+s*rand(1.5,6), h=rand(3.8,5.2)
        b.cyl(.16,.3,h,7,'#604937',{x:tx,y:h/2,z:z+rand(-1.5,1.5)})
        const cy=h+rand(.6,1.4)
        b.ico(rand(1.8,2.6),pick(['#2b6844','#3c7944','#497836','#5d7d3a']),{x:tx,y:cy,z,sy:.75},1)
        if(flowering) for(let k=0;k<4;k++) b.ico(rand(.35,.7),pick(['#e74522','#f66c29','#c83224']),{x:tx+rand(-1.2,1.2),y:cy+rand(-.3,1),z:z+rand(-1.2,1.2),sy:.7})
      }
      const fx=s*BUILDING_LINE
      b.box(.18,.42,8,'#d9cebb',{x:fx,y:.42,z})
      b.box(.11,.1,8,'#254940',{x:fx,y:1.41,z})
      for(let k=0;k<20;k++) b.box(.07,.85,.07,'#254940',{x:fx,y:1,z:z-4+k*.4})
    }
  }

  private buildStreetLife(
    b: PartBuilder,
    s: number,
    rail: number | null,
    elevated: boolean,
    bazaar: boolean,
    goliZ: number | null = null,
    block: [number, number] | null = null,
    park = false,
  ) {
    const occupied: number[] = [...POLE_Z]
    const isFree = (z: number, r: number) =>
      occupied.every((o) => Math.abs(o - z) > r) &&
      (rail === null || Math.abs(z - rail) > RAIL_CLEAR_HALF + r) &&
      (goliZ === null || Math.abs(z - goliZ) > GOLI_HALF + r) &&
      (block === null || z > block[0] + r || z < block[1] - r)
    // a tea stall or two always gathers at the corner of a goli
    if (goliZ !== null && Math.random() < 0.75) {
      const d = Math.random() < 0.5 ? 1 : -1
      const z = goliZ + d * (GOLI_HALF + 1.4)
      if (occupied.every((o) => Math.abs(o - z) > 1.5)) {
        occupied.push(z)
        b.addTemplate(this.lib.teaStall, { x: s * (10.2 + ROADSIDE_SHIFT), y: SIDEWALK_Y, z, ry: s < 0 ? 0 : Math.PI })
        for (let k = 0; k < randInt(2, 3); k++) {
          b.addTemplate(pick(this.lib.people), { x: s * rand(9.1 + ROADSIDE_SHIFT, 9.6 + ROADSIDE_SHIFT), y: SIDEWALK_Y, z: z + rand(-1.2, 1.2), ry: rand(0, Math.PI * 2) })
        }
      }
    }
    const ry = s < 0 ? 0 : Math.PI

    for (let i = 0; i < (bazaar?10:4); i++) {
      if (!bazaar && Math.random() > 0.68) continue
      const z = -rand(3, CHUNK_LENGTH - 3)
      if (!isFree(z, 3.2)) continue
      occupied.push(z)
      for (const d of [-1,1]) b.addTemplate(pick(this.lib.people),{x:s*(ROAD_HALF_WIDTH+1.3),y:SIDEWALK_Y,z:z+d*1.48,ry:d>0?Math.PI:0})
      const r = Math.random()
      if (r < 0.4) b.addTemplate(this.lib.teaStall, { x: s * (10.2 + ROADSIDE_SHIFT), y: SIDEWALK_Y, z, ry })
      else if (r < 0.75) b.addTemplate(this.lib.fruitCart, { x: s * (9.5 + ROADSIDE_SHIFT), y: SIDEWALK_Y, z, ry })
      else b.addTemplate(this.lib.jhalmuri, { x: s * (9.3 + ROADSIDE_SHIFT), y: SIDEWALK_Y, z, ry })
    }

    const walkers = bazaar ? randInt(13,19) : randInt(5,10)
    for (let i = 0; i < walkers; i++) {
      const z = -rand(1, CHUNK_LENGTH - 1)
      if (!isFree(z, 1.1)) continue
      occupied.push(z)
      b.addTemplate(pick(this.lib.people), {
        x: s * rand(9.2 + ROADSIDE_SHIFT, 10.6 + ROADSIDE_SHIFT),
        y: SIDEWALK_Y,
        z,
        ry: rand(0, Math.PI * 2),
      })
    }

    // only the odd street tree; most of Dhaka's frontage is shops right up to the pavement
    if (!park && Math.random() < (elevated ? 0.28 : 0.14)) {
      const z = -rand(3, CHUNK_LENGTH - 3)
      if (isFree(z, 2.5)) {
        occupied.push(z)
        const k = rand(1, elevated ? 1.7 : 1.25)
        b.addTemplate(this.lib.tree, { x: s * (10.6 + ROADSIDE_SHIFT), y: SIDEWALK_Y, z, sx: k, sy: k, sz: k })
      }
    }


  }
}

// Keep the scenery crowd batched. Its rain gear uses the exact same
// transforms and bends, with one visibility toggle per street section.
class StreetBuilder extends PartBuilder {
  readonly covers = new PartBuilder()
  constructor(private lib: ModelLibrary) { super() }

  shelteredPerson(t: Transform) {
    super.addTemplate(pick(this.lib.people), t)
  }

  override addTemplate(template: THREE.BufferGeometry, t: Transform = {}) {
    if (this.lib.people.includes(template)) {
      this.covers.addTemplate(pick(this.lib.umbrellas), t)
    }
    return super.addTemplate(template, t)
  }
}
