import { driveToward, handling } from './driving'
import type { Collider } from './contacts'
import * as THREE from 'three'
import type { BusFleet } from './bus-fleet'
import { clamp, damp, pick, rand } from './constants'
import type { ModelLibrary } from './models'
import type { TrafficEvent } from './traffic'
import { DECK_LANES, type FlyoverPoint } from './world'

const SPAWN_INTERVAL = 0.7
const SPACING = 24
const MAX_VEHICLES = 36
const CAR_HALF_L = 2.22
const CAR_HALF_W = 0.86
const BUS_HALF_W = 1.25
export interface DeckVehicle {
  kind: 'car' | 'bus'
  root: THREE.Group
  x: number
  y: number
  z: number
  /** World heading, unit length. */
  hx: number
  hz: number
  lane: number
  speed: number
  desiredSpeed: number
  /** Speed allowed by the gap to the vehicle ahead. */
  limit: number
  halfL: number
  halfW: number
  /** Metres driven since leaving the flyover, or -1 while still on it. */
  exited: number
  hitCooldown: number
  /** Sideways shove from a collision with the player. */
  wheel: number
  shoveX: number
}

interface Projection {
  run: number
  seg: number
  u: number
  px: number
  py: number
  pz: number
  tx: number
  tz: number
  slope: number
  dist: number
}

/** The player's bus as the deck traffic sees it. Only solid while it is up on the flyover. */
export interface DeckPlayer {
  x: number
  z: number
  yaw: number
  speed: number
  vx: number
  vz: number
  halfW: number
  halfL: number
  onFlyover: boolean
  applyImpulse: (dvx: number, dSpeed: number, yawKick: number) => void
  nudge: (dx: number, dz: number) => void
}

/**
 * Only cars and buses are allowed up on the flyover: rickshaws, CNGs and bikes stay on the
 * road below. These vehicles follow the deck and its ramps, queue behind the player's bus
 * when it comes up, and get rammed like anyone else.
 */
export class FlyoverTraffic {
  readonly group = new THREE.Group()
  private vehicles: DeckVehicle[] = []
  private spawnTimer = 0

  constructor(
    private lib: ModelLibrary,
    private material: THREE.Material,
    private fleet: BusFleet,
  ) {}

  flip(zc: number) {
    for (const v of this.vehicles) {
      v.x = -v.x
      v.z = 2 * zc - v.z
      v.hx = -v.hx
      v.hz = -v.hz
      this.place(v, 0)
    }
  }

  clear() {
    for (const v of this.vehicles) this.group.remove(v.root)
    this.vehicles = []
  }

  /** A deck vehicle nearby, for the ambient horns while driving up on the flyover. */
  randomHonker(x: number, z: number, range: number) {
    const near = this.vehicles.filter((v) => v.exited < 0 && Math.hypot(v.x - x, v.z - z) < range)
    if (near.length === 0) return null
    const v = pick(near)
    return { kind: v.kind, x: v.x, z: v.z }
  }

  update(dt: number, runs: FlyoverPoint[][], player: DeckPlayer, events: TrafficEvent[], street: import('./traffic').Traffic) {
    const lengths = runs.map(runLength)
    const total = lengths.reduce((a, b) => a + b, 0)
    const target = Math.min(MAX_VEHICLES, Math.floor(total / SPACING))
    const onDeck = this.vehicles.filter((v) => v.exited < 0).length

    if (onDeck === 0 && target > 0) {
      // a brand new flyover: fill it up at once
      for (let i = 0; i < target; i++) this.spawnAlong(runs, lengths, player, 30)
    } else {
      this.spawnTimer -= dt
      if (this.spawnTimer <= 0 && onDeck < target) {
        this.spawnTimer = SPAWN_INTERVAL
        if (Math.random() < 0.6) this.spawnAtEnd(runs, player)
        else this.spawnAlong(runs, lengths, player, 150)
      }
    }

    for (const v of this.vehicles) {
      v.hitCooldown = Math.max(0, v.hitCooldown - dt)
      this.follow(v, player)
    }
    this.vehicles = this.vehicles.filter((v) => {
      const keep = this.drive(v, dt, runs)
      if (v.exited >= 0) {
        street.mergeFromRamp(v)
        return false
      }
      if (!keep) this.group.remove(v.root)
      return keep
    })
    for (const v of this.vehicles) {
      if (player.onFlyover || v.y <= 0.65) this.collide(v, player, events)
    }
  }

  colliders(): Collider[] {
    return this.vehicles.map(v=>({
      x:v.x,y:v.y,z:v.z,a:Math.atan2(v.hx,-v.hz),hw:v.halfW,hl:v.halfL,
      vx:v.speed*v.hx+v.shoveX,vz:v.speed*v.hz,mass:v.kind==='bus' ? 1.1 : .6,
      move(dx,dz) {
        this.x=v.x+=dx
        this.z=v.z+=dz
        v.root.position.set(v.x,v.y,v.z)
      },
      strike(dx,dz) {
        this.vx+=dx
        this.vz+=dz
        v.shoveX+=dx
        v.speed=Math.max(0,v.speed+dx*v.hx+dz*v.hz)
      },
    }))
  }

  /** Slow down behind whoever is ahead in the same lane, the player's bus included. */
  private follow(v: DeckVehicle, player: DeckPlayer) {
    let gap = Infinity
    const consider = (ox: number, oz: number, ohalfL: number, ohx: number, ohz: number) => {
      if (ohx * v.hx + ohz * v.hz < 0.5) return
      const dx = ox - v.x
      const dz = oz - v.z
      const ahead = dx * v.hx + dz * v.hz
      if (ahead <= 0 || ahead > 45) return
      const lateral = Math.abs(dx * v.hz - dz * v.hx)
      if (lateral > 2) return
      gap = Math.min(gap, ahead - v.halfL - ohalfL)
    }
    for (const o of this.vehicles) {
      if (o !== v && (o.exited < 0) === (v.exited < 0)) consider(o.x, o.z, o.halfL, o.hx, o.hz)
    }
    if (player.onFlyover && v.exited < 0) {
      const fx = Math.sin(player.yaw)
      const fz = -Math.cos(player.yaw)
      // a stopped bus still blocks the lane, so judge it by its facing, not its velocity
      consider(player.x, player.z, player.halfL, fx, fz)
    }
    v.limit = Math.min(v.desiredSpeed, Math.max(0, (gap - 3) * 0.9))
  }

  /** Ram a deck vehicle and it shunts forward, spins a little and costs the bus some health. */
  private collide(v: DeckVehicle, player: DeckPlayer, events: TrafficEvent[]) {
    const dx = v.x - player.x
    const dz = v.z - player.z
    const ox = v.halfW + player.halfW - Math.abs(dx)
    const oz = v.halfL + player.halfL - Math.abs(dz)
    if (ox <= 0 || oz <= 0) return
    const mass = v.kind === 'bus' ? 1.1 : 0.6
    const share = mass / (mass + 1)
    if (ox < oz) {
      const sign = Math.sign(dx) || 1
      v.x += sign * ox * (1 - share)
      v.shoveX += sign * 2.5
      player.nudge(-sign * ox * share, 0)
    } else {
      const sign = Math.sign(dz) || 1
      v.z += sign * oz * (1 - share)
      player.nudge(0, -sign * oz * share)
    }
    const closing = Math.abs(player.vz - v.hz * v.speed) + Math.abs(player.vx) * 0.5
    if (closing < 1.6) {
      if (v.hitCooldown <= 0) {
        v.hitCooldown = 0.6
        events.push({ type: 'scrape', kind: v.kind })
      }
      return
    }
    // the slower one in front gets punted along; the bus loses some of its speed
    v.speed = Math.max(v.speed, Math.abs(player.speed) * (1 - share * 0.5))
    player.applyImpulse(-Math.sign(dx) * closing * 0.15, -player.speed * share * 0.6, rand(-0.08, 0.08))
    if (v.hitCooldown <= 0) {
      v.hitCooldown = 1.5
      const damage = Math.round(clamp(closing * 1.5 * (v.kind === 'bus' ? 1.3 : 1), 3, 30))
      events.push({ type: 'crash', kind: v.kind, damage, x: v.x, z: v.z })
    }
  }

  private drive(v: DeckVehicle, dt: number, runs: FlyoverPoint[][]) {
    const proj = project(runs, v.x, v.z)
    if (!proj || proj.dist > v.lane + 4) return false
    const run = runs[proj.run]
    const forward = proj.tx * v.hx + proj.tz * v.hz >= 0 ? 1 : -1
    const atEnd =
      (forward > 0 && proj.seg === run.length - 2 && proj.u > 0.97) || (forward < 0 && proj.seg === 0 && proj.u < 0.03)
    if (atEnd) {
      // the bottom of a ramp sits at road level: drive on instead of vanishing in plain view
      if (proj.py < 0.5) {
        v.exited = 0
        v.y = 0
        return true
      }
      return false
    }

    const limit = v.limit
    v.speed += clamp(limit-v.speed,-(v.kind==='bus' ? 5.7 : 8)*dt,(v.kind==='bus' ? 1.4 : 2.8)*dt)
    const tx = proj.tx * forward
    const tz = proj.tz * forward
    const yaw = Math.atan2(v.hx,-v.hz)
    const target = Math.atan2(tx*10+proj.px+tz*v.lane-v.x, v.z-(tz*10+proj.pz-tx*v.lane))
    const step = driveToward(handling[v.kind],yaw,v.wheel,target,v.speed,dt)
    v.wheel = step.wheel
    v.hx = Math.sin(step.yaw)
    v.hz = -Math.cos(step.yaw)
    v.shoveX = damp(v.shoveX, 0, 3, dt)
    v.x += step.dx + v.shoveX*dt
    v.z += step.dz
    v.y = proj.py
    this.place(v, proj.slope * forward)
    return true
  }

  private place(v: DeckVehicle, pitch: number) {
    v.root.position.set(v.x, v.y, v.z)
    v.root.rotation.set(pitch, Math.atan2(-v.hx, -v.hz), 0, 'YXZ')
  }

  /** Enter from one of the ends of a stretch, out of sight beyond the rooftops or in the fog. */
  private spawnAtEnd(runs: FlyoverPoint[][], player: DeckPlayer) {
    const candidates: { p: FlyoverPoint; q: FlyoverPoint }[] = []
    for (const run of runs) {
      if (run.length < 2) continue
      candidates.push({ p: run[0], q: run[1] }, { p: run[run.length - 1], q: run[run.length - 2] })
    }
    const far = candidates.filter(({ p }) => Math.hypot(p.x - player.x, p.z - player.z) > 90)
    if (far.length === 0) return
    const { p, q } = pick(far)
    const len = Math.hypot(q.x - p.x, q.z - p.z) || 1
    this.spawn(p.x + (q.x - p.x) * 0.3, p.z + (q.z - p.z) * 0.3, p.y, (q.x - p.x) / len, (q.z - p.z) / len, player)
  }

  private spawnAlong(runs: FlyoverPoint[][], lengths: number[], player: DeckPlayer, minDist: number) {
    const total = lengths.reduce((a, b) => a + b, 0)
    if (total <= 0) return
    for (let tries = 0; tries < 6; tries++) {
      let d = rand(0, total)
      let r = 0
      while (r < runs.length - 1 && d > lengths[r]) d -= lengths[r++]
      const run = runs[r]
      for (let i = 0; i < run.length - 1; i++) {
        const a = run[i]
        const b = run[i + 1]
        const seg = Math.hypot(b.x - a.x, b.z - a.z)
        if (d > seg) {
          d -= seg
          continue
        }
        const t = seg > 0 ? d / seg : 0
        const x = a.x + (b.x - a.x) * t
        const z = a.z + (b.z - a.z) * t
        const y = a.y + (b.y - a.y) * t
        if (Math.hypot(x - player.x, z - player.z) < minDist) break
        const dir = Math.random() < 0.5 ? 1 : -1
        const hx = ((b.x - a.x) / (seg || 1)) * dir
        const hz = ((b.z - a.z) / (seg || 1)) * dir
        if (this.spawn(x, z, y, hx, hz, player)) return
        break
      }
    }
  }

  /** (cx, cz) is on the centre line; the vehicle is placed in a lane on its left. */
  private spawn(cx: number, cz: number, y: number, hx: number, hz: number, player: DeckPlayer) {
    const lane = pick(DECK_LANES)
    const x = cx + hz * lane
    const z = cz - hx * lane
    if (this.vehicles.some((o) => Math.hypot(o.x - x, o.z - z) < 14)) return false
    if ((player.onFlyover || y < 1) && Math.hypot(player.x - x, player.z - z) < 25) return false

    const root = new THREE.Group()
    const bus = Math.random() < 0.3
    let halfL = CAR_HALF_L
    let desiredSpeed = rand(13, 18)
    if (bus) {
      const variant = this.fleet.pickNpcVariant()
      const body = new THREE.Mesh(variant.geometry, this.material)
      body.castShadow = true
      root.add(body)
      this.fleet.decorate(root, variant.model)
      halfL = variant.halfL
      desiredSpeed = rand(10, 13)
    } else {
      const body = new THREE.Mesh(pick(this.lib.cars), this.material)
      body.castShadow = true
      root.add(body)
    }
    const v: DeckVehicle = {
      kind: bus ? 'bus' : 'car',
      root,
      x,
      y,
      z,
      hx,
      hz,
      lane,
      speed: desiredSpeed * 0.8,
      desiredSpeed,
      limit: desiredSpeed,
      halfL,
      halfW: bus ? BUS_HALF_W : CAR_HALF_W,
      exited: -1,
      hitCooldown: 0,
      shoveX: 0, wheel:0,
    }
    this.place(v, 0)
    this.group.add(root)
    this.vehicles.push(v)
    return true
  }
}

function runLength(run: FlyoverPoint[]) {
  let len = 0
  for (let i = 0; i < run.length - 1; i++) len += Math.hypot(run[i + 1].x - run[i].x, run[i + 1].z - run[i].z)
  return len
}

function project(runs: FlyoverPoint[][], x: number, z: number): Projection | null {
  let best: Projection | null = null
  for (let r = 0; r < runs.length; r++) {
    const run = runs[r]
    for (let i = 0; i < run.length - 1; i++) {
      const a = run[i]
      const b = run[i + 1]
      const dx = b.x - a.x
      const dz = b.z - a.z
      const len2 = dx * dx + dz * dz
      if (len2 < 1e-6) continue
      // cheap reject before the exact distance
      if (Math.abs(x - a.x) > 60 && Math.abs(x - b.x) > 60) continue
      if (Math.abs(z - a.z) > 60 && Math.abs(z - b.z) > 60) continue
      const u = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / len2))
      const px = a.x + dx * u
      const pz = a.z + dz * u
      const dist = Math.hypot(x - px, z - pz)
      if (!best || dist < best.dist) {
        const len = Math.sqrt(len2)
        best = {
          run: r,
          seg: i,
          u,
          px,
          py: a.y + (b.y - a.y) * u,
          pz,
          tx: dx / len,
          tz: dz / len,
          slope: Math.atan2(b.y - a.y, len),
          dist,
        }
      }
    }
  }
  return best
}
