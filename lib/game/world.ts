import * as THREE from 'three'
import { LANE_LINES, MEDIAN_HALF_WIDTH, pick, rand, randInt, ROAD_HALF_WIDTH, ROADSIDE_SHIFT } from './constants'
import { HALF_PI, PartBuilder } from './geo'
import type { GameMaterials } from './materials'
import type { ModelLibrary } from './models'
import { MURAL_COUNT, muralUvRect, roadSignUvRect, SIGNS, signUvRect } from './textures'

export const CHUNK_LENGTH = 40
const CHUNK_COUNT = 11
/** Road kept behind the bus, so turning around still shows a street. */
const KEEP_BEHIND = 110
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

interface Chunk {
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
}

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
  private flyoverCooldown = randInt(6, 9)
  private flyoverMidsLeft = 0
  /** Bumped whenever chunks move, so the flyover paths are only rebuilt when needed. */
  private layoutVersion = 0
  private runsVersion = -1
  private runsCache: FlyoverPoint[][] = []

  constructor(
    private mats: GameMaterials,
    private lib: ModelLibrary,
  ) {
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), mats.ground)
    this.ground.rotation.x = -HALF_PI
    this.ground.position.y = -0.08
    this.ground.receiveShadow = true
    this.group.add(this.ground)

    for (let i = 0; i < CHUNK_COUNT; i++) {
      const chunk: Chunk = {
        group: new THREE.Group(),
        top: 120 - i * CHUNK_LENGTH,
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
      if (next <= 0) this.flyoverCooldown = randInt(10, 20)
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
    if (blocked) return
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
    return this.rampAt(z) ? RAMP_WALL_X : MEDIAN_HALF_WIDTH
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
      if (!host?.uturn && !host?.flyover && !underOpen) break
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

  update(busZ: number) {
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
  }

  /**
   * Rotate the whole street 180° around the vertical line through (0, zc): what was the
   * oncoming carriageway becomes ours, so the player keeps driving towards -z after a U-turn.
   */
  flip(zc: number) {
    for (const chunk of this.chunks) {
      const bottom = chunk.top - CHUNK_LENGTH
      chunk.top = 2 * zc - bottom
      chunk.flipped = !chunk.flipped
      this.place(chunk)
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
    chunk.group.rotation.y = chunk.flipped ? Math.PI : 0
    chunk.group.position.z = chunk.flipped ? chunk.top - CHUNK_LENGTH : chunk.top
  }

  dispose() {
    for (const chunk of this.chunks) this.clear(chunk)
    this.ground.geometry.dispose()
  }

  private clear(chunk: Chunk) {
    for (const child of chunk.group.children) {
      ;(child as THREE.Mesh).geometry.dispose()
    }
    chunk.group.clear()
  }

  private populate(chunk: Chunk, rebuild = false, front?: Chunk, back?: Chunk) {
    const parts: ChunkParts = {
      base: new PartBuilder(),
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
    if (!rebuild) {
      if (back) this.chooseFlyoverBack(chunk, back)
      else this.chooseFlyover(chunk, front)
    }
    const ramp = isRamp(chunk.flyover)
    if (chunk.rail !== null || ramp || back) {
      // a U-turn never shares a stretch of road with a level crossing or a flyover ramp
      chunk.uturn = false
    } else if (!rebuild) {
      chunk.uturn = this.uturnPending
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

    this.buildRoad(base, chunk)
    if (chunk.uturn) this.buildUturnMedian(base)
    else this.buildMedian(base, lamps, chunk.zebra, chunk.rail, ramp)
    const elevated = chunk.flyover !== null
    for (const side of [-1, 1]) {
      this.buildSidewalk(base, side)
      this.buildPoles(base, lamps, wires, side, chunk.rail)
      this.buildBuildings(base, facade, signs, wires, side, chunk.rail)
      this.buildBackRow(base, facade, signs, side, chunk.rail, elevated)
      this.buildStreetLife(base, signs, side, chunk.rail, elevated)
    }
    if (chunk.flyover) {
      this.buildFlyover(parts, chunk)
    } else {
      for (const zp of POLE_Z) {
        pushCatenary(wires, [-POLE_X, 8.2, zp], [POLE_X, 8.2, zp], rand(0.5, 0.9), 16)
        if (Math.random() < 0.6) {
          pushCatenary(wires, [-POLE_X, 7.9, zp], [POLE_X, 8.0, zp - rand(-3, 3)], rand(0.6, 1.0), 16)
        }
      }
      const zebraClear = chunk.zebra === null || Math.abs(chunk.zebra + 16) > 6
      if (!chunk.uturn && chunk.rail === null && zebraClear && Math.random() < 0.14) {
        this.buildRoadGantry(base, parts.roadSigns, -16)
      }
    }

    const baseMesh = new THREE.Mesh(base.build(), this.mats.vertex)
    baseMesh.castShadow = true
    baseMesh.receiveShadow = true
    const facadeMesh = new THREE.Mesh(facade.build(), this.mats.facade)
    facadeMesh.castShadow = true
    facadeMesh.receiveShadow = true
    const signMesh = new THREE.Mesh(signs.build(), this.mats.signs)
    const wireGeo = new THREE.BufferGeometry()
    wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3))
    wireGeo.computeBoundingSphere()
    const wireMesh = new THREE.LineSegments(wireGeo, this.mats.wire)
    const lampMesh = new THREE.Mesh(lamps.build(), this.mats.lamp)
    chunk.group.add(baseMesh, facadeMesh, signMesh, wireMesh, lampMesh)
    if (!parts.murals.isEmpty) {
      const muralMesh = new THREE.Mesh(parts.murals.build(), this.mats.murals)
      muralMesh.receiveShadow = true
      chunk.group.add(muralMesh)
    }
    if (!parts.roadSigns.isEmpty) chunk.group.add(new THREE.Mesh(parts.roadSigns.build(), this.mats.roadSigns))
  }

  /**
   * An elevated flyover like the ones over Moghbazar or Mayor Hanif: a concrete deck on
   * mural-painted piers standing in the divider. Each end climbs out of the middle lanes of
   * the road: a filled ramp between retaining walls first, then piers once it is high enough.
   */
  private buildFlyover(parts: ChunkParts, chunk: Chunk) {
    const { base: b, lamps, murals, roadSigns } = parts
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
      b.box(0.5, 0.8, seg, '#d4cdbf', { ...at, y: my + 0.4 })
      b.box(0.52, 0.06, seg, '#f2c230', { ...at, y: my + 0.82 })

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
      b.cyl(0.07, 0.09, 4.2, 6, '#8d877c', { y: y + 2.9, z: lz })
      for (const side of [-1, 1]) {
        b.box(1.4, 0.07, 0.07, '#8d877c', { x: side * 0.7, y: y + 4.95, z: lz })
        lamps.box(0.45, 0.12, 0.25, '#ffffff', { x: side * 1.35, y: y + 4.85, z: lz })
        if (!ramp || y >= SOLID_BELOW) {
          lamps.box(1.2, 0.08, 0.35, '#ffffff', { x: side * 3.5, y: y - DECK_THICK - GIRDER_DROP - 0.05, z: lz })
        }
      }
    }

    this.buildPiers(b, murals, chunk, yAt)

    if (ramp) {
      // where the ramp leaves the road: traffic drives in from +z on the x < 0 side at local
      // z = 0, and from -z on the x > 0 side at local z = -CHUNK_LENGTH
      if (part.t0 === 0) this.buildRampMouth(b, roadSigns, 0, -1)
      if (part.t1 === 0) this.buildRampMouth(b, roadSigns, -CHUNK_LENGTH, 1)
    } else if (Math.random() < 0.45) {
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
    b: PartBuilder,
    lamps: PartBuilder,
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
      b.cyl(0.1, 0.16, 6.4, 6, '#b8b2a7', { y: MEDIAN_Y + 3.2, z })
      for (const s of [-1, 1]) {
        b.box(1.7, 0.08, 0.08, '#8d877c', { x: s * 0.85, y: MEDIAN_Y + 6.3, z, rz: s * -0.12 })
        lamps.box(0.5, 0.12, 0.26, '#ffffff', { x: s * 1.65, y: MEDIAN_Y + 6.12, z })
      }
      b.box(0.5, 0.7, 0.04, pick(['#c8102e', '#0b6e4f', '#1f4e9c']), { y: MEDIAN_Y + 4.2, z: z + 0.12 })
    }
  }

  private buildSidewalk(b: PartBuilder, s: number) {
    b.box(3.2, SIDEWALK_Y, CHUNK_LENGTH, '#9a948a', {
      x: s * (9.6 + ROADSIDE_SHIFT),
      y: SIDEWALK_Y / 2,
      z: -CHUNK_LENGTH / 2,
    })
    for (let i = 0; i < CHUNK_LENGTH; i++) {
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
    wires: number[],
    s: number,
    rail: number | null,
  ) {
    const faceX = s * BUILDING_LINE
    const facing = s < 0 ? HALF_PI : -HALF_PI
    let z = -rand(0, 1.5)
    while (z > -CHUNK_LENGTH + 3) {
      // the railway runs through a gap between the buildings
      const railTop = rail === null ? -Infinity : rail + RAIL_CLEAR_HALF
      const limit = rail !== null && z > railTop ? railTop : -CHUNK_LENGTH
      if (rail !== null && z <= railTop && z > rail - RAIL_CLEAR_HALF) {
        z = rail - RAIL_CLEAR_HALF
        continue
      }
      const w = Math.min(rand(7, 12.5), z - limit)
      if (w < 4) {
        if (rail !== null && limit === railTop) {
          z = rail - RAIL_CLEAR_HALF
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
  ) {
    const facing = s < 0 ? HALF_PI : -HALF_PI
    const lineX = BUILDING_LINE + 13.5
    let z = -rand(0, 3)
    while (z > -CHUNK_LENGTH + 4) {
      const w = Math.min(rand(9, 16), z + CHUNK_LENGTH)
      if (w < 5) break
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

  private buildStreetLife(b: PartBuilder, signs: PartBuilder, s: number, rail: number | null, elevated: boolean) {
    const occupied: number[] = [...POLE_Z]
    const isFree = (z: number, r: number) =>
      occupied.every((o) => Math.abs(o - z) > r) && (rail === null || Math.abs(z - rail) > RAIL_CLEAR_HALF + r)
    const ry = s < 0 ? 0 : Math.PI

    for (let i = 0; i < 3; i++) {
      if (Math.random() > 0.6) continue
      const z = -rand(3, CHUNK_LENGTH - 3)
      if (!isFree(z, 3.2)) continue
      occupied.push(z)
      const r = Math.random()
      if (r < 0.4) b.addTemplate(this.lib.teaStall, { x: s * (10.2 + ROADSIDE_SHIFT), y: SIDEWALK_Y, z, ry })
      else if (r < 0.75) b.addTemplate(this.lib.fruitCart, { x: s * (9.5 + ROADSIDE_SHIFT), y: SIDEWALK_Y, z, ry })
      else b.addTemplate(this.lib.jhalmuri, { x: s * (9.3 + ROADSIDE_SHIFT), y: SIDEWALK_Y, z, ry })
    }

    const walkers = randInt(2, 5)
    for (let i = 0; i < walkers; i++) {
      const z = -rand(1, CHUNK_LENGTH - 1)
      if (!isFree(z, 0.5)) continue
      b.addTemplate(pick(this.lib.people), {
        x: s * rand(8.5 + ROADSIDE_SHIFT, 10.6 + ROADSIDE_SHIFT),
        y: SIDEWALK_Y,
        z,
        ry: rand(0, Math.PI * 2),
      })
    }

    const trees = elevated ? 2 : 1
    for (let i = 0; i < trees; i++) {
      if (Math.random() > (elevated ? 0.6 : 0.35)) continue
      const z = -rand(3, CHUNK_LENGTH - 3)
      if (!isFree(z, 2.5)) continue
      occupied.push(z)
      const k = rand(1, elevated ? 1.9 : 1.3)
      b.addTemplate(this.lib.tree, { x: s * (10.6 + ROADSIDE_SHIFT), y: SIDEWALK_Y, z, sx: k, sy: k, sz: k })
    }

    // tall unipole billboards: at eye level for anyone up on the flyover
    if (Math.random() < (elevated ? 0.55 : 0.2)) {
      const z = -rand(6, CHUNK_LENGTH - 6)
      if (isFree(z, 2)) {
        const px = s * (BUILDING_LINE - 0.9)
        const bw = 8
        const bh = 2.6
        const by = elevated ? 15.5 : 11.5
        const face = Math.random() < 0.5 ? 1 : -1
        b.cyl(0.32, 0.4, by, 8, '#7c7f82', { x: px, y: by / 2, z })
        b.box(bw + 0.4, bh + 0.4, 0.3, '#2b2b2b', { x: px - s * (bw / 2 - 1), y: by + bh / 2, z })
        b.box(bw, 0.12, 0.8, '#5b5b5b', { x: px - s * (bw / 2 - 1), y: by - 0.1, z: z + face * 0.4 })
        signs.add(signPlane(bw, bh, randInt(0, SIGNS.length - 1)), '#ffffff', {
          x: px - s * (bw / 2 - 1),
          y: by + bh / 2,
          z: z + face * 0.17,
          ry: face > 0 ? 0 : Math.PI,
        })
      }
    }
  }
}
