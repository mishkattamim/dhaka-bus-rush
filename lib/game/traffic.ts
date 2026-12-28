import { cornerContact, overlap, type Box, type Collider } from './contacts'
import { driveToward, handling } from './driving'
import * as THREE from 'three'
import {
  clamp,
  damp,
  KERB_LANE_X,
  MEDIAN_HALF_WIDTH,
  ONCOMING_LANES,
  pick,
  rand,
  RIDER_FALL_SPEED,
  RIDER_FATAL_SPEED,
  ROAD_HALF_WIDTH,
  SAME_DIR_LANES,
} from './constants'
import { BIKE_RIDERS, type ModelLibrary, POLICE_HALF_L, POLICE_HALF_W, RICKSHAW_RIDERS } from './models'
import type { Mover, Obstacle, RiderHome } from './pedestrians'
import type { BusFleet } from './bus-fleet'
import type { PoliceKit } from './police'

export type VehicleKind = 'rickshaw' | 'cng' | 'car' | 'bike' | 'bus' | 'police'

interface KindSpec {
  halfW: number
  halfL: number
  speed: [number, number]
  /** max sideways speed while changing lanes (m/s) */
  lat: number
  /** comfortable acceleration and braking (m/s²) */
  accel: number
  brake: number
  /** time headway kept to the vehicle ahead (s) and minimum standstill gap (m) */
  headway: number
  minGap: number
  /** relative to the player bus */
  mass: number
  weight: number
}

const SPECS: Record<VehicleKind, KindSpec> = {
  rickshaw: { halfW: 0.64, halfL: 1.42, speed: [3.5, 5.5], lat: 0.8, accel: 0.9, brake: 2.5, headway: 0.9, minGap: 1.0, mass: 0.15, weight: 26 },
  cng: { halfW: 0.69, halfL: 1.33, speed: [9, 13], lat: 1.8, accel: 2.4, brake: 4, headway: 0.7, minGap: 1.0, mass: 0.3, weight: 24 },
  car: { halfW: 0.88, halfL: 2.3, speed: [11, 16], lat: 1.5, accel: 2.6, brake: 4.5, headway: 1.1, minGap: 1.6, mass: 0.6, weight: 22 },
  bike: { halfW: 0.35, halfL: 0.98, speed: [12, 18], lat: 2.4, accel: 3.2, brake: 5, headway: 0.6, minGap: 0.8, mass: 0.12, weight: 16 },
  bus: { halfW: 1.25, halfL: 5, speed: [9, 12], lat: 1.0, accel: 1.2, brake: 3.2, headway: 1.3, minGap: 2.0, mass: 1.1, weight: 12 },
  // rare: roughly one spawn in seventy, and never more than one patrol on screen
  police: { halfW: POLICE_HALF_W, halfL: POLICE_HALF_L, speed: [10, 14], lat: 1.4, accel: 2.4, brake: 4.5, headway: 1.1, minGap: 1.6, mass: 0.75, weight: 1.5 },
}
const KINDS = Object.keys(SPECS) as VehicleKind[]
const TOTAL_WEIGHT = KINDS.reduce((sum, k) => sum + SPECS[k].weight, 0)
/** Bikes filter along the lane lines and the edges, between the cars. */
const BIKE_SLOTS = [-1.9, -4.55, -8.05, -11.55, -14.5]
const SAME_DIR_TARGET = 30
const ONCOMING_TARGET = 20

interface Spring {
  value: number
  vel: number
}

interface Vehicle {
  yaw: number
  wheel: number
  kind: VehicleKind
  spec: KindSpec
  root: THREE.Group
  body: THREE.Mesh
  x: number
  z: number
  /** lateral velocity, world x */
  vx: number
  speed: number
  desiredSpeed: number
  dir: 1 | -1
  halfW: number
  halfL: number
  targetX: number
  laneTimer: number
  /** how long the vehicle has been stuck behind something slower */
  frustration: number
  hitCooldown: number
  /** seconds left spinning out after a crash */
  stunned: number
  spinRate: number
  spinAngle: number
  side: number
  boost: number
  phase: number
  accel: number
  latAccel: number
  pitch: Spring
  roll: Spring
  heave: Spring
  /** Rider was knocked off: the vehicle stands parked until they climb back on. */
  riderless: boolean
  removed: boolean
  fullGeometry: THREE.BufferGeometry
  emptyGeometry: THREE.BufferGeometry | null
  riderGeometry: THREE.BufferGeometry | null
  /** Seconds spent stuck behind the player bus, and time until the next honk. */
  blocked: number
  route?: { entered: boolean; turn: number; path: THREE.CatmullRomCurve3; distance: number; yaw: number; center: number }
  honkTimer: number
}

export interface BusState {
  x: number
  z: number
  speed: number
  yaw: number
  vx: number
  vz: number
  halfW: number
  halfL: number
  applyImpulse: (dvx: number, dSpeed: number, yawKick: number) => void
  nudge: (dx: number, dz: number) => void
}

export type TrafficEvent =
  | { type: 'crash'; kind: VehicleKind; damage: number; x: number; z: number }
  | { type: 'scrape'; kind: VehicleKind }
  | { type: 'nearMiss'; kind: VehicleKind }
  | { type: 'npcHorn'; kind: VehicleKind; x: number; z: number; angry: boolean }
  | {
      type: 'ejected'
      kind: 'rickshaw' | 'bike'
      fatal: boolean
      damage: number
      x: number
      z: number
      vx: number
      vz: number
      rider: THREE.BufferGeometry
      home: RiderHome
      bike?: { full: THREE.BufferGeometry; empty: THREE.BufferGeometry; yaw: number }
    }

function pickKind(): VehicleKind {
  let roll = Math.random() * TOTAL_WEIGHT
  for (const kind of KINDS) {
    roll -= SPECS[kind].weight
    if (roll <= 0) return kind
  }
  return 'car'
}

function laneRange(dir: 1 | -1, innerEdge = MEDIAN_HALF_WIDTH): [number, number] {
  const inner = innerEdge + 0.25
  const outer = ROAD_HALF_WIDTH - 0.2
  return dir < 0 ? [-outer, -inner] : [inner, outer]
}

/** How far ahead drivers start merging out of lanes that a flyover ramp is about to take up. */
const RAMP_LOOKAHEAD = 45

function stepSpring(s: Spring, target: number, stiffness: number, damping: number, dt: number) {
  s.vel += (-(s.value - target) * stiffness - s.vel * damping) * dt
  s.value += s.vel * dt
}

/** World heading (forward = (sin a, -cos a)) derived from the vehicle's velocity. */
function headingOf(v: Vehicle) {
  if (v.route) return v.route.yaw
  return v.yaw
}

export class Traffic {
  reservePursuer?: () => boolean
  readonly group = new THREE.Group()
  private vehicles: Vehicle[] = []
  private behindTimer = 3
  /**
   * Where the drivable ground lanes start, measured from the centre of the road, at world z.
   * Beside a flyover ramp the inner lanes climb away, so ground traffic keeps further out.
   */
  innerAt: (z: number) => number = () => MEDIAN_HALF_WIDTH

  /** The inner edge a vehicle at z heading in dir must respect, looking a little way ahead. */
  private innerFor(z: number, dir: 1 | -1) {
    return Math.max(this.innerAt(z), this.innerAt(z + dir * RAMP_LOOKAHEAD * 0.5), this.innerAt(z + dir * RAMP_LOOKAHEAD))
  }

  private range(v: Vehicle) {
    return laneRange(v.dir, this.innerFor(v.z, v.dir))
  }

  private laneOpen(v: Vehicle, x: number) {
    return Math.abs(x) - v.halfW > this.innerFor(v.z, v.dir)
  }

  constructor(
    private lib: ModelLibrary,
    private material: THREE.Material,
    private kit: PoliceKit,
    private fleet: BusFleet,
  ) {}

  /** Expose live, two-way contacts to the pursuit solver. Side traffic drives
   * in its own coordinate frame until it crosses onto the main road. */
  colliders(near?: number): (Collider & { brakeTo(speed: number): void })[] {
    const centre = this.crossCenter
    const side = centre !== null
    const vehicles = near === undefined ? this.vehicles :
      this.vehicles.filter(v => Math.abs(v.z - near) < 52)
    return vehicles.map(v => {
      const box = this.boxOf(v)
      const vx = v.route ? Math.sin(box.a)*v.speed : v.vx
      const vz = -Math.cos(box.a)*v.speed
      return {
        ...box, y:0, mass:v.spec.mass,
        x:side ? centre-v.z : v.x, z:side ? centre+v.x : v.z,
        a:box.a+(side ? Math.PI/2 : 0),
        vx:side ? -vz : vx, vz:side ? vx : vz,
        brakeTo(speed) {
          v.speed = Math.min(v.speed, Math.max(0, speed))
        },
        move(dx,dz) {
          this.x+=dx
          this.z+=dz
          const lx = side ? dz : dx, lz = side ? -dx : dz
          v.x += lx
          v.z += lz
          if (v.route) {
            const along = lx * Math.sin(v.route.yaw) - lz * Math.cos(v.route.yaw)
            v.route.distance = clamp(v.route.distance + along, 0, v.route.path.getLength())
          }
          v.root.position.set(v.x,0,v.z)
        },
        strike(dx,dz,closing) {
          this.vx+=dx
          this.vz+=dz
          const sx = side ? dz : dx, sz = side ? -dx : dz
          v.speed = Math.max(0,v.speed + sx*Math.sin(box.a) - sz*Math.cos(box.a))
          v.vx += sx
          if (closing<2.5 || v.hitCooldown>0) return
          v.hitCooldown=.65
          v.stunned=clamp(.2+closing*.04,.25,1)
          v.spinRate=clamp((sx+.13*sz)*.32,-2.1,2.1)
          v.roll.vel += clamp(sx*.2,-1,1)
          v.pitch.vel += clamp(sz*.1,-.55,.55)
          v.targetX=v.x
        },
      }
    })
  }

  /** Both approaches now share world coordinates. Include turning vehicles,
   * opposite traffic, and vehicles that just transferred to the exit road. */
  separateJunction(center: number) {
    if (!this.connectingStreet) return
    const cars = this.colliders(center).concat(this.connectingStreet.colliders(center))
    for (const car of cars) {
      car.hw += .07
      car.hl += .12
    }
    cars.sort((a, b) => a.z - b.z)
    for (let pass = 0; pass < 10; pass++) {
      let moved = false
      for (let i = 0; i < cars.length; i++) {
        const a = cars[i]
        for (let k = i + 1; k < cars.length; k++) {
          const b = cars[k]
          if (b.z - a.z > 16) break
          const reach = a.hl + b.hl + 1
          if (Math.abs(a.x - b.x) > reach || Math.abs(a.z - b.z) > reach) continue
          const hit = overlap(a,b)
          if (!hit) continue
          const { nx, nz, depth } = hit
          const intoA = Math.sin(a.a)*nx - Math.cos(a.a)*nz
          const intoB = -Math.sin(b.a)*nx + Math.cos(b.a)*nz
          // Yield to a car already crossing our nose. Don't shove the leader
          // forward into the next lane when the follower runs out of space.
          const share = intoA > .55 && intoB < .25 ? 1 :
            intoB > .55 && intoA < .25 ? 0 : b.mass/(a.mass+b.mass)
          const dx = nx*(depth+.012), dz = nz*(depth+.012)
          if (share > 0) a.move(-dx*share, -dz*share)
          if (share < 1) b.move(dx*(1-share), dz*(1-share))
          if (intoA > .55) a.brakeTo((b.vx*nx+b.vz*nz)/intoA)
          if (intoB > .55) b.brakeTo(-(a.vx*nx+a.vz*nz)/intoB)
          moved = true
        }
        const curb = cornerContact(a, center)
        if (curb) {
          a.move(-curb.nx*(curb.depth+.01), -curb.nz*(curb.depth+.01))
          moved = true
        }
      }
      if (!moved) break
    }
  }

  hasGarden = false
  connectingStreet?: Traffic
  private turns = [0, 0]

  // Paths are canonical (approach from the south); dir mirrors both coordinates.
  private enterCircle(v: Vehicle, center: number) {
    // With left-hand traffic, turn left from the outside lane and
    // right from the median. Keep through traffic in the middle lanes.
    const lane = Math.abs(v.x)
    const turn = lane > 11.6 ? -1 : lane < 4.9 ? 1 : 0
    const choice = turn && this.turns[v.dir < 0 ? 0 : 1]++ % 4 !== 3 ? turn : 0
    const r = this.hasGarden ? (lane < 4.9 ? 7 : lane < 8.1 ? 9.8 : 12.7) : lane
    const points = [[-lane, -v.dir*(v.z-center)],[-lane,18]]
    if (!this.hasGarden && choice === 0) {
      // No island on the metro road. Carry the incoming lane straight across.
      points.push([-lane, 0], [-lane, -24])
    } else if (choice < 0) points.push([-Math.min(lane,13.3),12],[-18,10.8],[-23,10.8])
    else {
      points.push([-r,9],[-r,0])
      if (choice === 0) points.push([-r,-10],[-r,-19],[-r,-24])
      else points.push([-6,-6],[0,-8],[13,-8],[23,-8])
    }
    const path = new THREE.CatmullRomCurve3(points.map(([x,z])=>new THREE.Vector3(x,0,z)))
    path.arcLengthDivisions = 36
    v.route = { path, distance:0, center, yaw:headingOf(v), entered:false, turn:choice }
    v.vx=0
  }

  private followCircle(v: Vehicle, dt: number, bus:BusState) {
    const route=v.route!
    if (!route.entered) {
      // A late driver can still be clearing the box when the signal changes.
      // Reserve the crossing before moving in, never in the middle of a turn.
      const crossing = this.connectingStreet?.vehicles.some(o => o.route?.entered &&
        !o.riderless && o.route.distance + 6 < o.route.path.getLength())
      const opposing = route.turn >= 0 && this.vehicles.some(o => {
        if (o.dir === v.dir || !o.route?.entered || o.riderless) return false
        // Opposite right turns use separate arcs. Through traffic only
        // conflicts until its rear has cleared the turning lane.
        if (route.turn > 0 && o.route.turn === 0) return o.route.distance < 19 + o.halfL
        if (route.turn === 0 && o.route.turn > 0) return o.route.distance + 12 < o.route.path.getLength()
        return false
      })
      if (crossing || opposing) {
        const room = Math.max(0, (route.center-v.z)*v.dir - ROAD_HALF_WIDTH - v.halfL - .5)
        v.speed = Math.max(0, v.speed - 8*dt)
        const travel = Math.min(room, v.speed*dt)
        v.z += v.dir * travel
        route.distance += travel
        if (travel >= room) v.speed = 0
        return
      }
      route.entered = true
    }
    const sign=-v.dir
    const length=route.path.getLength()
    const position=(d:number)=>route.path.getPointAt(Math.min(1,d/length))
    const p=position(route.distance+v.halfL+1.3)
    const x=p.x*sign,z=route.center+p.z*sign
    // Check the whole front bumper against the other vehicle's full
    // length, even when that vehicle is broadside across this lane.
    const probe = {x, z, a:route.yaw, hw:v.halfW+.12, hl:.75}
    const blocked = this.vehicles.some(o => {
      if (o === v || Math.abs(o.x-x)>8 || Math.abs(o.z-z)>8) return false
      const ahead = (o.x-v.x)*Math.sin(route.yaw) - (o.z-v.z)*Math.cos(route.yaw)
      return ahead > v.halfL && !!overlap(probe, this.boxOf(o))
    })
    const dx=x-bus.x,dz=z-bus.z,s=Math.sin(bus.yaw),c=Math.cos(bus.yaw)
    const yieldBus=Math.abs(dx*c+dz*s)<bus.halfW+v.halfW+.4 && Math.abs(dz*c-dx*s)<bus.halfL+v.halfW+.4
    const model = handling[v.kind]
    const ahead = v.kind==='bus' ? 6.4 : Math.max(2.6,model.wheelbase*1.4)
    const point = position(route.distance+ahead)
    const end = route.path.getTangentAt(1)
    const extra = Math.max(0,route.distance+ahead-length)
    const heading = Math.atan2(sign*(point.x+extra*end.x)-v.x,
      v.z-route.center-sign*(point.z+extra*end.z))
    const bend = Math.abs(Math.sin(heading-route.yaw))
    const limit = Math.sqrt(model.grip*ahead/Math.max(.1,2*bend))
    const target = blocked||yieldBus ? 0 : Math.min(v.desiredSpeed,8.5,limit)
    v.speed+=clamp(target-v.speed,-Math.min(v.spec.brake*2,9)*dt,v.spec.accel*dt)
    const step = driveToward(model,route.yaw,v.wheel,heading,v.speed,dt)
    route.distance=Math.min(length,route.distance+v.speed*dt)
    v.x+=step.dx
    v.z+=step.dz
    v.wheel=step.wheel
    route.yaw=v.yaw=step.yaw
  }

  // Transfer after BOTH streets step, so no driver moves twice on the handoff frame.
  finishRoutes() {
    const other=this.connectingStreet
    if(!other) return
    this.vehicles=this.vehicles.filter(v=>{
      const route=v.route
      if(!route || v.riderless || route.distance<route.path.getLength()) return true
      v.route=undefined
      v.vx=0
      v.side=0
      v.laneTimer=1.5
      if(Math.abs(route.path.getPoint(1).x)<20) {
        v.targetX=this.nearestLane(v,v.x)
        return true
      }
      const axis=this.crossCenter===null ? 1 : -1
      const dz=axis*v.x
      v.targetX=v.x=axis*(v.z-route.center)
      v.z=route.center-dz
      v.dir=dz>0 ? -1 : 1
      v.yaw=route.yaw-axis*Math.PI/2
      v.targetX=other.nearestLane(v,v.x)
      other.vehicles.push(v)
      other.group.add(v.root)
      v.root.position.set(v.x,0,v.z)
      v.root.rotation.y=-(headingOf(v)+v.spinAngle)
      return false
    })
  }

  junctionCenter: number | null = null
  crossCenter: number | null = null
  closedAt: number | null = null

  clear() {
    for (const v of this.vehicles) this.group.remove(v.root)
    this.vehicles = []
    this.closedAt = this.crossCenter = null
  }

  seedStreet(center: number) {
    this.clear()
    this.crossCenter = center
    for (const dir of [-1, 1] as const) {
      for (let i = 0; i < 11; i++) {
        this.trySpawn(dir, center - dir * (35 + i * 17 + rand(0, 4)))
        if(i<8) this.trySpawn(dir,center + dir*(34+i*22+rand(0,5)))
      }
    }
  }

  exchange(other: Traffic, center: number, dir: number) {
    if (dir < 0) other.flip(center)
    else this.flip(center)
    ;[this.vehicles, other.vehicles] = [other.vehicles, this.vehicles]
    for (const v of this.vehicles) this.group.add(v.root)
    for (const v of other.vehicles) other.group.add(v.root)
  }

  occupied(center: number) {
    return this.vehicles.some(v => !v.riderless && (v.route || Math.abs(v.z-center) < 26 + v.halfL))
  }

  reset(busZ: number) {
    this.clear()
    for (let i = 0; i < SAME_DIR_TARGET; i++) this.trySpawn(-1, busZ - 25 - rand(0, 230))
    for (let i = 0; i < ONCOMING_TARGET; i++) this.trySpawn(1, busZ - 30 - rand(0, 230))
  }

  /** Every vehicle with its signed velocity, for pedestrians judging whether it is safe to cross. */
  movers(): Mover[] {
    return this.vehicles.map((v) => ({ x: v.x, z: v.z, vz: v.dir * v.speed, halfW: v.halfW, halfL: v.halfL }))
  }

  /** Rotate everything 180° around (0, zc) when the player switches carriageways. */
  flip(zc: number) {
    for (const v of this.vehicles) {
      v.yaw+=Math.PI
      if(v.route) v.route.yaw+=Math.PI
      v.x = -v.x
      v.z = 2 * zc - v.z
      v.vx = -v.vx
      v.targetX = -v.targetX
      v.dir = v.dir > 0 ? -1 : 1
      v.side = -v.side
      v.root.position.set(v.x, 0, v.z)
      v.root.rotation.y = -(headingOf(v) + v.spinAngle)
    }
  }

  nearbyRickshaw(bus: BusState) {
    return this.vehicles.some(
      (v) => v.kind === 'rickshaw' && Math.abs(v.z - bus.z) < 14 && Math.abs(v.x - bus.x) < 4,
    )
  }

  /** A random driver within earshot who feels like leaning on the horn, the way Dhaka does. */
  randomHonker(bus: BusState, range: number) {
    const near = this.vehicles.filter(
      (v) => v.stunned <= 0 && !v.riderless && Math.abs(v.z - bus.z) < range && Math.abs(v.x - bus.x) < range,
    )
    if (near.length === 0) return null
    const v = pick(near)
    return { kind: v.kind, x: v.x, z: v.z }
  }

  honk(bus: BusState) {
    let moved = 0
    for (const v of this.vehicles) {
      if (v.dir > 0 || v.stunned > 0) continue
      const ahead = bus.z - v.z
      if (ahead < 0 || ahead > 40 || Math.abs(v.x - bus.x) > bus.halfW + v.halfW + 0.6) continue
      v.boost = 2.5
      v.frustration = 10
      if (!this.tryLaneChange(v, bus, [], Math.sign(v.x - bus.x) || -1)) {
        // nowhere to go: squeeze over within the lane
        const [min, max] = this.range(v)
        const away = v.x <= bus.x ? -1 : 1
        v.targetX = clamp(v.x + away * 0.7, min + v.halfW, max - v.halfW)
      }
      moved++
    }
    return moved
  }

  update(dt: number, bus: BusState, obstacles: Obstacle[], events: TrafficEvent[]) {
    this.maintainPopulation(dt, bus)

    for (const v of this.vehicles) {
      v.hitCooldown = Math.max(0, v.hitCooldown - dt)
      v.boost = Math.max(0, v.boost - dt)
      v.honkTimer = Math.max(0, v.honkTimer - dt)
      if (v.stunned > 0) this.updateStunned(v, dt)
      else if (v.riderless) this.coast(v, dt)
      else if(v.route) this.followCircle(v,dt,bus)
      else {
        this.drive(v, dt, bus, obstacles, events)
        const center=this.crossCenter ?? this.junctionCenter
        if(center!==null && this.connectingStreet) {
          const approach=(center-v.z)*v.dir
          if(approach>22 && approach<=25) this.enterCircle(v,center)
        }
      }
    }

    this.separate()
    for (const v of this.vehicles) this.handleBus(v, bus, events)
    for (const v of this.vehicles) this.animate(v, dt)

    this.vehicles = this.vehicles.filter((v) => {
      if (v.removed) {
        this.group.remove(v.root)
        return false
      }
      const rear = this.junctionCenter !== null && Math.abs(bus.z-this.junctionCenter)<110 ? 225 : 65
      const keep = this.crossCenter === null ? v.z < bus.z + rear && v.z > bus.z - 320 : Math.abs(v.z-this.crossCenter) < 218
      if (!keep) {
        v.removed = true
        this.group.remove(v.root)
      }
      return keep
    })
  }

  /** A vehicle whose rider was thrown off rolls to a stop and waits. */
  private coast(v: Vehicle, dt: number) {
    v.speed = Math.max(0, v.speed - 6 * dt)
    v.z += v.dir * v.speed * dt
    v.vx = damp(v.vx, 0, 3, dt)
    v.x += v.vx * dt
    v.targetX = v.x
    v.accel = 0
  }

  /** Gap and speed of the nearest thing ahead in the corridor around x. */
  private leaderAt(v: Vehicle, x: number, halfW: number, bus: BusState | null, obstacles: Obstacle[]) {
    let gap = Infinity
    let leadSpeed = v.desiredSpeed
    let isBus = false
    const consider = (ox: number, oz: number, ohw: number, ohl: number, speedInDir: number, bus = false) => {
      if (Math.abs(ox - x) > ohw + halfW + 0.3) return
      const ahead = v.dir < 0 ? v.z - oz : oz - v.z
      if (ahead <= 0) return
      const g = ahead - v.halfL - ohl
      if (g < gap) {
        gap = g
        leadSpeed = speedInDir
        isBus = bus
      }
    }
    for (const o of this.vehicles) {
      if (o === v || o.dir !== v.dir) continue
      consider(o.x, o.z, o.halfW, o.halfL, o.stunned > 0 || o.riderless ? 0 : o.speed)
    }
    if (bus) {
      // the bus can be turning across the road or driving the wrong way, so measure its footprint
      const s = Math.abs(Math.sin(bus.yaw))
      const c = Math.abs(Math.cos(bus.yaw))
      const hw = bus.halfW * c + bus.halfL * s
      const hl = bus.halfL * c + bus.halfW * s
      consider(bus.x, bus.z, hw, hl, Math.max(0, v.dir * bus.vz), true)
    }
    if (this.closedAt !== null && (this.closedAt - v.z) * v.dir >= 28 + v.halfL) {
      consider(x, this.closedAt - v.dir * 28, 16, 0, 0)
    }
    for (const p of obstacles) consider(p.x, p.z, p.halfW, p.halfL, 0)
    return { gap, leadSpeed, isBus }
  }

  /** Gap to whatever is coming up from behind in the corridor around x. */
  private followerAt(v: Vehicle, x: number, bus: BusState | null) {
    let gap = Infinity
    let followSpeed = 0
    const consider = (ox: number, oz: number, ohw: number, ohl: number, speedInDir: number) => {
      if (Math.abs(ox - x) > ohw + v.halfW + 0.3) return
      const behind = v.dir < 0 ? oz - v.z : v.z - oz
      if (behind < -(ohl + v.halfL)) return
      const g = behind - v.halfL - ohl
      if (g < gap) {
        gap = g
        followSpeed = speedInDir
      }
    }
    for (const o of this.vehicles) {
      if (o === v || o.dir !== v.dir) continue
      consider(o.x, o.z, o.halfW, o.halfL, o.speed)
    }
    if (bus) consider(bus.x, bus.z, bus.halfW + 0.4, bus.halfL, Math.max(0, v.dir * bus.vz))
    return { gap, followSpeed }
  }

  /** Intelligent Driver Model acceleration. */
  private idm(v: Vehicle, gap: number, leadSpeed: number) {
    const s = v.spec
    const v0 = v.desiredSpeed * (v.boost > 0 ? 1.3 : 1)
    const free = 1 - (v.speed / Math.max(v0, 0.1)) ** 4
    if (!Number.isFinite(gap)) return s.accel * free
    const dv = v.speed - leadSpeed
    const desiredGap = s.minGap + Math.max(0, v.speed * s.headway + (v.speed * dv) / (2 * Math.sqrt(s.accel * s.brake)))
    const g = Math.max(gap, 0.05)
    return s.accel * (free - (desiredGap / g) ** 2)
  }

  private drive(v: Vehicle, dt: number, bus: BusState, obstacles: Obstacle[], events: TrafficEvent[]) {
    // while changing lanes, look out in both the old and the new lane
    const lead = this.leaderAt(v, v.x, v.halfW, bus, obstacles)
    if (Math.abs(v.targetX - v.x) > 0.4) {
      const next = this.leaderAt(v, v.targetX, v.halfW, bus, obstacles)
      if (next.gap < lead.gap) {
        lead.gap = next.gap
        lead.leadSpeed = next.leadSpeed
        lead.isBus = next.isBus
      }
    }
    this.honkAtBus(v, dt, lead, bus, events)

    let accel = this.idm(v, lead.gap, lead.leadSpeed)
    const center = this.crossCenter ?? this.junctionCenter
    if (center !== null) {
      // Brake on the approach so a late conflict can be handled in
      // the space between the stop line and the first crossing lane.
      const distance = (center - v.z)*v.dir - 25
      if (distance > 0 && distance < 55 && v.speed > 8) {
        accel = Math.min(accel, (64-v.speed*v.speed)/(2*distance))
      }
    }
    if (lead.gap < 0.4) accel = Math.min(accel, -v.spec.brake * 2.5)
    this.yieldToBus(v, bus, dt)
    accel = clamp(accel, -9, v.spec.accel)
    v.accel = damp(v.accel, accel, 10, dt)
    v.speed = Math.max(0, v.speed + accel * dt)
    if (this.closedAt !== null) {
      const gap = (this.closedAt-v.z)*v.dir-28-v.halfL
      if (gap>=0) v.speed=Math.min(v.speed,gap/Math.max(.001,dt))
    }
    // Never spend more space than is available this frame, even when a
    // barrier drops or the vehicle ahead brakes harder than the IDM predicts.
    if (Number.isFinite(lead.gap)) {
      const available = Math.max(0, lead.gap - .55)
      v.speed = Math.min(v.speed, Math.max(0, lead.leadSpeed) + available / Math.max(dt, .001))
    }
    // getting stuck behind something slow makes Dhaka drivers impatient
    const held = lead.gap < 18 && lead.leadSpeed < v.desiredSpeed * 0.8
    v.frustration = held ? v.frustration + dt : Math.max(0, v.frustration - dt * 2)
    v.laneTimer -= dt
    const impatient = v.kind === 'bike' || v.kind === 'cng' ? 0.6 : v.kind === 'rickshaw' ? 6 : 1.4
    if (v.laneTimer <= 0 && !this.laneOpen(v, v.targetX)) {
      // the lane ahead climbs up a flyover ramp: rickshaws and bikes can't go up, so merge out
      v.laneTimer = 0.4
      this.tryLaneChange(v, bus, obstacles, v.dir < 0 ? -1 : 1)
    } else if (v.speed > 1 && v.laneTimer <= 0 && v.frustration > impatient) {
      v.laneTimer = rand(1.2, 2.5)
      this.tryLaneChange(v, bus, obstacles, 0)
    } else if (v.laneTimer <= 0) {
      v.laneTimer = rand(1, 2)
    }

    // abort a merge if someone has filled the gap
    if (Math.abs(v.targetX - v.x) > 0.5) {
      const rear = this.followerAt(v, v.targetX, bus)
      if (rear.gap < 0.5 + Math.max(0, rear.followSpeed - v.speed) * 0.6) {
        v.targetX = this.nearestLane(v, v.x - Math.sign(v.targetX - v.x) * 0.5)
      }
    }

    this.steer(v, dt)
  }

  /**
   * Stuck behind a crawling bus, or facing one coming head-on in their own lane:
   * Dhaka drivers lean on the horn.
   */
  private honkAtBus(
    v: Vehicle,
    dt: number,
    lead: { gap: number; isBus: boolean },
    bus: BusState,
    events: TrafficEvent[],
  ) {
    const headOn = lead.isBus && v.dir * bus.vz < -1 && lead.gap < 35
    const stuck = lead.isBus && lead.gap < 14 && Math.abs(bus.speed) < 3 && v.speed < 3
    v.blocked = stuck ? v.blocked + dt : Math.max(0, v.blocked - dt * 2)
    if (v.honkTimer > 0) return
    if (headOn || v.blocked > 0.9) {
      v.honkTimer = headOn ? rand(0.6, 1.2) : rand(1.4, 3)
      events.push({ type: 'npcHorn', kind: v.kind, x: v.x, z: v.z, angry: headOn || v.blocked > 4 })
    }
  }

  /** Drivers next to the bus give way when it drifts into them, instead of waiting to be hit. */
  private yieldToBus(v: Vehicle, bus: BusState, dt: number) {
    if (v.dir * bus.vz < 0) return
    const lonGap = Math.abs(v.z - bus.z) - v.halfL - bus.halfL
    if (lonGap > 2.5) return
    const away = Math.sign(v.x - bus.x) || 1
    const latGap = Math.abs(v.x - bus.x) - v.halfW - bus.halfW - Math.abs(Math.sin(bus.yaw)) * bus.halfL
    const closing = bus.vx * away
    if (latGap < 1.4 && closing > 0.4) {
      const [min, max] = this.range(v)
      v.targetX = clamp(v.x + away * 1.2, min + v.halfW, max - v.halfW)
      // ahead of the bus: speed up to clear it; alongside the rear: drop back
      if (v.z < bus.z - bus.halfL * 0.3) v.boost = Math.max(v.boost, 1)
      else v.speed = Math.max(0, v.speed - v.spec.brake * dt)
    }
  }

  private steer(v: Vehicle, dt: number) {
    const [min, max] = this.range(v)
    v.targetX = clamp(v.targetX, min + v.halfW, max - v.halfW)
    const model = handling[v.kind]
    const err = v.targetX-v.x
    const desired = clamp(err*1.2,-v.spec.lat,v.spec.lat)
    const along = v.dir<0 ? 0 : Math.PI
    const heading = along - v.dir*Math.atan2(desired,Math.max(4,v.speed))
    let next = driveToward(model,v.yaw,v.wheel,heading,v.speed,dt)
    // A lane change requires space for the nose and the rear overhang.
    if (Math.abs(next.dx)>.0001 && this.vehicles.some(o => o!==v && o.dir===v.dir &&
      (o.x-v.x)*next.dx>0 && Math.abs(o.z-v.z)<v.halfL+o.halfL+.75 &&
      Math.abs(o.x-v.x-next.dx)<o.halfW+v.halfW+.15+
        v.halfL*Math.abs(Math.sin(next.yaw))+o.halfL*Math.abs(Math.sin(headingOf(o))))) {
      v.targetX=v.x
      next=driveToward(model,v.yaw,v.wheel,along,v.speed,dt)
    }
    const vx = dt>0 && v.speed>.05 ? next.dx/dt : 0
    v.latAccel = damp(v.latAccel,clamp((vx-v.vx)/Math.max(.001,dt),-model.grip,model.grip),10,dt)
    v.vx = vx
    v.yaw = next.yaw
    v.wheel = next.wheel
    v.x = clamp(v.x+next.dx,-ROAD_HALF_WIDTH+v.halfW,ROAD_HALF_WIDTH-v.halfW)
    v.z += next.dz
  }

  private updateStunned(v: Vehicle, dt: number) {
    v.stunned -= dt
    v.spinAngle += v.spinRate * dt
    v.spinRate = damp(v.spinRate, 0, 2.4, dt)
    v.speed = Math.max(0, v.speed - 7 * dt)
    v.z -= Math.cos(headingOf(v)) * v.speed * dt
    v.x += (v.vx + (v.route ? Math.sin(v.route.yaw)*v.speed : 0)) * dt
    v.vx = damp(v.vx, 0, 2.5, dt)
    const [min, max] = this.range(v)
    if (!v.route && (v.x < min + v.halfW || v.x > max - v.halfW)) {
      v.x = clamp(v.x, min + v.halfW, max - v.halfW)
      v.vx *= -0.3
    }
    if (v.stunned <= 0) {
      v.stunned = 0
      v.targetX = this.nearestLane(v, v.x)
      v.laneTimer = rand(1, 2)
    }
  }

  /** Resolve each queue from its head, so moving one follower cannot
   * invalidate a previously solved gap farther back in the same frame. */
  private separate() {
    for (const dir of [-1, 1]) {
      const queue = this.vehicles.filter(v => !v.route && v.dir === dir)
        .sort((a, b) => dir * (b.z - a.z))
      const footprints = queue.map(v => {
        const angle = headingOf(v) + v.spinAngle
        const s = Math.abs(Math.sin(angle)), c = Math.abs(Math.cos(angle))
        return { w: v.halfW*c + v.halfL*s, l: v.halfL*c + v.halfW*s }
      })
      for (let i = 1; i < queue.length; i++) {
        const back = queue[i]
        for (let j = 0; j < i; j++) {
          const front = queue[j]
          if (Math.abs(front.x - back.x) >= footprints[i].w + footprints[j].w + .12) continue
          const limit = front.z - dir * (footprints[i].l + footprints[j].l + .65)
          if ((back.z - limit) * dir <= 0) continue
          back.z = limit
          back.speed = Math.min(back.speed, front.speed)
        }
      }
    }
  }

  private boxOf(v: Vehicle): Box {
    return { x: v.x, z: v.z, a: headingOf(v) + v.spinAngle, hw: v.halfW, hl: v.halfL }
  }

  private handleBus(v: Vehicle, bus: BusState, events: TrafficEvent[]) {
    const dzQuick = Math.abs(v.z - bus.z)
    if (dzQuick < v.halfL + bus.halfL + 3 && Math.abs(v.x - bus.x) < v.halfL + bus.halfW + 3) {
      const hit = overlap({ x: bus.x, z: bus.z, a: bus.yaw, hw: bus.halfW, hl: bus.halfL }, this.boxOf(v))
      if (hit) this.resolveHit(v, bus, hit, events)
    }

    const dx = v.x - bus.x
    const side = Math.sign(v.z - bus.z)
    if (v.side !== 0 && side !== 0 && side !== v.side) {
      const lateralGap = Math.abs(dx) - (v.halfW + bus.halfW)
      if (lateralGap > 0 && lateralGap < 0.9 && v.hitCooldown <= 0 && Math.abs(bus.speed) > 6) {
        events.push({ type: 'nearMiss', kind: v.kind })
        v.hitCooldown = 0.5
      }
    }
    v.side = side
  }

  private resolveHit(
    v: Vehicle,
    bus: BusState,
    hit: { nx: number; nz: number; depth: number },
    events: TrafficEvent[],
  ) {
    const { nx, nz, depth } = hit
    const busMass = 1
    const share = v.spec.mass / (v.spec.mass + busMass)
    // the lighter vehicle gets shoved out of the way
    v.x += nx * depth * (1 - share)
    v.z += nz * depth * (1 - share)
    bus.nudge(-nx * depth * share, -nz * depth * share)

    const vvx = v.route ? Math.sin(v.route.yaw)*v.speed : v.vx
    const vvz = v.route ? -Math.cos(v.route.yaw)*v.speed : v.dir * v.speed
    const closing = (bus.vx - vvx) * nx + (bus.vz - vvz) * nz
    if (closing <= 0) return

    const restitution = 0.25
    const impulse = ((1 + restitution) * closing) / (1 / busMass + 1 / v.spec.mass)
    const dvVehicle = impulse / v.spec.mass
    const dvBus = impulse / busMass

    if (closing < 1.6) {
      // a gentle rub: keep it physical but don't punish the player
      v.vx += nx * dvVehicle * 0.5
      v.speed = Math.max(0, v.speed + v.dir * nz * dvVehicle * 0.5)
      bus.applyImpulse(-nx * dvBus * 0.5, nz * dvBus * 0.5, 0)
      if (v.hitCooldown <= 0) {
        v.hitCooldown = 0.6
        events.push({ type: 'scrape', kind: v.kind })
      }
      return
    }

    if (
      (v.kind === 'bike' || v.kind === 'rickshaw') &&
      !v.riderless &&
      v.riderGeometry &&
      v.emptyGeometry &&
      (v.kind === 'bike' || closing >= RIDER_FALL_SPEED)
    ) {
      // the rider goes flying off; the empty vehicle skids away and waits for them
      v.riderless = true
      v.body.geometry = v.emptyGeometry
      v.stunned = 0.9
      v.vx += nx * dvVehicle * 0.6
      v.speed = Math.max(0, v.speed + v.dir * nz * dvVehicle * 0.6)
      v.spinRate += rand(-1, 1) * 4
      bus.applyImpulse(-nx * dvBus * 0.6, nz * dvBus * 0.6, 0)
      v.hitCooldown = 2
      // Transfer this bike to the pursuit simulation so traffic recycling can't delete it.
      const remount = v.kind === 'bike' && closing < RIDER_FATAL_SPEED && (this.reservePursuer?.() ?? true)
      if (remount) v.removed = true
      events.push({
        type: 'ejected',
        bike: remount ? { full: v.fullGeometry, empty: v.emptyGeometry, yaw: headingOf(v) } : undefined,
        kind: v.kind,
        fatal: closing >= RIDER_FATAL_SPEED,
        damage: Math.round(clamp(closing * 0.6, 2, 10)),
        x: v.x,
        z: v.z,
        vx: nx * closing * 0.55 + bus.vx * 0.35,
        vz: nz * closing * 0.55 + bus.vz * 0.35,
        rider: v.riderGeometry,
        home: v,
      })
      return
    }

    v.vx += nx * dvVehicle
    v.speed = Math.max(0, v.speed + v.dir * nz * dvVehicle)
    const lever = (v.z - bus.z) * nx - (v.x - bus.x) * nz
    v.spinRate += clamp(lever * dvVehicle * 0.35, -6, 6) + rand(-1, 1) * (v.kind === 'bus' ? 0.3 : 1.5)
    v.stunned = v.kind === 'bus' ? 0.8 : rand(1.2, 1.8)
    bus.applyImpulse(-nx * dvBus, nz * dvBus, clamp(-lever * dvBus * 0.01, -0.25, 0.25))
    v.roll.vel += nx * dvVehicle * 0.3
    v.heave.vel += Math.min(3, dvVehicle * 0.2)

    if (v.hitCooldown <= 0) {
      const scale = v.kind === 'bus' ? 1.3 : v.kind === 'bike' ? 0.7 : 1
      const damage = Math.round(clamp(closing * 1.5 * scale, 3, 30))
      events.push({ type: 'crash', kind: v.kind, damage, x: v.x, z: v.z })
      v.hitCooldown = 1.5
    }
  }

  private nearestLane(v: Vehicle, x: number) {
    if (v.kind === 'bike') {
      const [min, max] = this.range(v)
      return clamp(x, min + v.halfW, max - v.halfW)
    }
    const all = v.dir < 0 ? SAME_DIR_LANES : ONCOMING_LANES
    const open = all.filter((lane) => this.laneOpen(v, lane))
    const lanes = open.length > 0 ? open : all
    return lanes.reduce((a, b) => (Math.abs(a - x) < Math.abs(b - x) ? a : b))
  }

  /**
   * Look at the neighbouring lanes and move into one with a safe gap both ahead and behind.
   * `prefer` biases the choice to one side (e.g. away from a honking bus).
   */
  private tryLaneChange(v: Vehicle, bus: BusState, obstacles: Obstacle[], prefer: number) {
    let options: number[]
    if (v.kind === 'bike') {
      options = BIKE_SLOTS.map((s) => (v.dir < 0 ? s : -s))
    } else {
      options = v.dir < 0 ? SAME_DIR_LANES : ONCOMING_LANES
    }
    if (v.kind === 'rickshaw') options = options.filter((x) => Math.abs(Math.abs(x) - Math.abs(KERB_LANE_X)) < 3.5)
    options = options.filter((x) => this.laneOpen(v, x))

    const here = this.leaderAt(v, v.x, v.halfW, bus, obstacles)
    let bestX: number | null = null
    let bestScore = 0
    // squeezed out by a ramp, a driver will cut across two lanes at once
    const maxShift = !this.laneOpen(v, v.x) ? 8 : v.kind === 'bike' ? 3.8 : 4.0
    for (const x of options) {
      const shift = x - v.x
      if (Math.abs(shift) < 0.8 || Math.abs(shift) > maxShift) continue
      const ahead = this.leaderAt(v, x, v.halfW, bus, obstacles)
      const behind = this.followerAt(v, x, bus)
      const safeAhead = ahead.gap > 2.5 + Math.max(0, v.speed - ahead.leadSpeed) * 1.1
      const safeBehind = behind.gap > 2 + Math.max(0, behind.followSpeed - v.speed) * 1.3
      if (!safeAhead || !safeBehind) continue
      const gain = Math.min(ahead.gap, 60) - Math.min(here.gap, 60) + (ahead.leadSpeed - here.leadSpeed) * 2
      const forced = maxShift > 4 ? 100 : 0
      const score = gain + forced + (prefer !== 0 && Math.sign(shift) === prefer ? 25 : 0)
      if (score > bestScore) {
        bestScore = score
        bestX = x
      }
    }
    if (bestX === null) return false
    v.targetX = v.kind === 'cng' ? bestX + rand(-0.4, 0.4) : bestX
    v.frustration = 0
    return true
  }

  private animate(v: Vehicle, dt: number) {
    // the rider climbed back on
    if (!v.riderless && v.body.geometry !== v.fullGeometry) {
      v.body.geometry = v.fullGeometry
      v.laneTimer = rand(0.5, 1.5)
    }
    v.root.position.set(v.x, 0, v.z)
    if (v.stunned <= 0) v.spinAngle = damp(v.spinAngle, 0, 1.5, dt)
    v.root.rotation.y = -(headingOf(v) + v.spinAngle)

    // sideways acceleration in the vehicle's own frame (+ = towards its right)
    const latAccel = v.latAccel * -v.dir
    const isBike = v.kind === 'bike'
    const rollTarget = isBike ? clamp(-latAccel * 0.09, -0.35, 0.35) : clamp(latAccel * 0.02, -0.07, 0.07)
    stepSpring(v.roll, rollTarget, isBike ? 30 : 50, isBike ? 9 : 6, dt)
    stepSpring(v.pitch, clamp(v.accel * 0.012, -0.07, 0.05), 45, 7, dt)

    if (v.speed > 1 && Math.random() < dt * (0.8 + v.speed * 0.1)) {
      v.heave.vel += rand(-1, 1) * (v.kind === 'rickshaw' ? 0.35 : 0.2)
    }
    stepSpring(v.heave, 0, 80, 8, dt)

    let shake = 0
    let wobble = 0
    if (v.kind === 'cng') shake = Math.sin(performance.now() * 0.06 + v.phase) * 0.012
    if (v.kind === 'rickshaw') wobble = Math.sin(v.phase + v.z * 0.9) * 0.045
    const moving = clamp((v.speed - .25) / 1.75, 0, 1)
    v.body.position.y = moving * (v.heave.value + shake)
    v.body.rotation.set(moving * v.pitch.value, 0, moving * (v.roll.value + wobble))
  }

  private maintainPopulation(dt: number, bus: BusState) {
    let same = 0
    for (const v of this.vehicles) if (v.dir < 0) same++
    const oncoming = this.vehicles.length - same
    if (this.crossCenter !== null) {
      if (same < 22) this.trySpawn(-1, this.crossCenter + rand(185,210))
      if (oncoming < 22) this.trySpawn(1, this.crossCenter - rand(185,210))
      return
    }
    if(this.junctionCenter!==null && Math.abs(bus.z-this.junctionCenter)<105) {
      const center=this.junctionCenter
      if(same<22) this.trySpawn(-1,Math.min(bus.z+165,center+200)-rand(0,12))
      if(oncoming<22) this.trySpawn(1,center-rand(200,230))
      return
    }
    if (same < SAME_DIR_TARGET) this.trySpawn(-1, bus.z - 200 - rand(0, 80))
    if (oncoming < ONCOMING_TARGET) this.trySpawn(1, bus.z - 200 - rand(0, 80))

    this.behindTimer -= dt
    if (this.behindTimer <= 0) {
      this.behindTimer = rand(3, 6)
      const kind: VehicleKind = Math.random() < 0.7 ? 'bike' : 'car'
      const lanes = kind === 'bike' ? BIKE_SLOTS : SAME_DIR_LANES
      const clear = lanes.filter((x) => Math.abs(x - bus.x) > bus.halfW + SPECS[kind].halfW + 1)
      if (clear.length > 0) {
        this.trySpawn(-1, bus.z + 32, kind, pick(clear), Math.max(bus.speed + 4, SPECS[kind].speed[1]))
      }
    }
  }

  /** A small vehicle pulling out of a goli joins the kerb lane. Fails if the lane is not clear. */
  joinFromSide(kind: VehicleKind, x: number, z: number, dir: 1 | -1, speed: number) {
    return this.trySpawn(dir, z, kind, x, Math.max(speed, SPECS[kind].speed[0])) === true
  }

  /**
   * Hand over a rickshaw, CNG or bike in the kerb lanes that is just short of a goli mouth on
   * `side`, so it can turn in. It leaves the main-road simulation.
   */
  takeForSide(mouthZ: number, side: number) {
    const dir = side < 0 ? -1 : 1
    const v = this.vehicles.find(
      (o) =>
        o.dir === dir &&
        (o.kind === 'rickshaw' || o.kind === 'cng' || o.kind === 'bike') &&
        !o.route && !o.riderless && o.stunned <= 0 &&
        Math.abs(o.x) > 10.5 &&
        (mouthZ - o.z) * dir > 4 && (mouthZ - o.z) * dir < 13,
    )
    if (!v) return null
    v.removed = true
    this.group.remove(v.root)
    this.vehicles = this.vehicles.filter((o) => o !== v)
    return { kind: v.kind, x: v.x, z: v.z, speed: v.speed, geometry: v.body.geometry }
  }

  mergeFromRamp(v: import('./flyover-traffic').DeckVehicle) {
    const dir = v.hz < 0 ? -1 : 1
    this.trySpawn(dir, v.z + dir * 0.8, v.kind, v.x, v.desiredSpeed, v)
  }

  // Transfer the actual bike and its rider without respawning at a lane centre.
  resumeBike(root: THREE.Group, speed:number, yaw:number) {
    const {x,z} = root.position
    this.trySpawn(x>0 ? 1 : -1,z,'bike',x,rand(10,14),undefined,{root,speed,yaw})
  }

  private trySpawn(dir: 1 | -1, z: number, forcedKind?: VehicleKind, forcedX?: number, forcedSpeed?: number, incoming?: import('./flyover-traffic').DeckVehicle, bike?: {root:THREE.Group;speed:number;yaw:number}) {
    let kind = forcedKind ?? pickKind()
    if (kind === 'police' && this.vehicles.some((v) => v.kind === 'police')) kind = 'car'
    const spec = SPECS[kind]
    const circle=this.crossCenter ?? this.junctionCenter
    if(!bike && circle!==null && Math.abs(z-circle)<32) return
    const lanes = dir < 0 ? SAME_DIR_LANES : ONCOMING_LANES
    let x: number
    if (forcedX !== undefined) {
      x = forcedX
    } else if (kind === 'bike') {
      x = dir * -pick(BIKE_SLOTS)
    } else if (kind === 'rickshaw') {
      x = Math.random() < 0.8 ? lanes[3] : lanes[2]
    } else if (kind === 'bus') {
      x = Math.random() < 0.55 ? lanes[3] : Math.random() < 0.7 ? lanes[2] : lanes[1]
    } else {
      x = pick(lanes)
    }
    const inner = this.innerFor(z, dir)
    if (Math.abs(x) - spec.halfW <= inner) {
      // spawning beside a flyover ramp: take the outermost lanes instead
      x = kind === 'bike' ? dir * (ROAD_HALF_WIDTH - 0.7) : lanes[Math.random() < 0.5 ? 3 : 2]
    }
    const [min, max] = laneRange(dir, inner)
    x = clamp(x, min + spec.halfW, max - spec.halfW)
    const busVariant = !incoming && kind === 'bus' ? this.fleet.pickNpcVariant() : null
    const halfL = incoming?.halfL ?? busVariant?.halfL ?? spec.halfL

    const clear = this.vehicles.every(
      (o) => Math.abs(o.x - x) > o.halfW + spec.halfW + 0.4 || Math.abs(o.z - z) > o.halfL + halfL + 6,
    )
    if (!bike && !incoming && !clear) return false

    const templates = {
      rickshaw: this.lib.rickshaws,
      cng: this.lib.cngs,
      car: this.lib.cars,
      bike: this.lib.bikes,
      bus: [],
      police: this.lib.police,
    }[kind]
    const variant = bike ? Math.max(0, this.lib.bikes.indexOf((bike.root.children[0] as THREE.Mesh).geometry)) :
      Math.floor(Math.random() * templates.length)
    const existing = (bike?.root ?? incoming?.root)?.children[0] as THREE.Mesh | undefined
    const fullGeometry = existing?.geometry ?? busVariant?.geometry ?? templates[variant]
    let emptyGeometry: THREE.BufferGeometry | null = null
    let riderGeometry: THREE.BufferGeometry | null = null
    if (kind === 'rickshaw') {
      emptyGeometry = this.lib.rickshawsEmpty[variant]
      riderGeometry = this.lib.people[RICKSHAW_RIDERS[variant]]
    } else if (kind === 'bike') {
      emptyGeometry = this.lib.bikesEmpty[variant]
      riderGeometry = this.lib.people[BIKE_RIDERS[variant]]
    }
    const root = bike?.root ?? incoming?.root ?? new THREE.Group()
    const body = existing ?? new THREE.Mesh(fullGeometry, this.material)
    body.castShadow = true
    if (!existing) root.add(body)
    root.rotation.set(0, 0, 0)
    if (kind === 'police') this.kit.decorate(root)
    if (busVariant) this.fleet.decorate(root, busVariant.model)
    const desiredSpeed = forcedSpeed ?? rand(spec.speed[0], spec.speed[1])
    const vehicle: Vehicle = {
      kind,
      yaw: dir===1 ? Math.PI : 0,
      wheel: 0,
      spec,
      root,
      body,
      x,
      z,
      vx: 0,
      speed: incoming?.speed ?? desiredSpeed * rand(0.7, 1),
      desiredSpeed,
      dir,
      halfW: spec.halfW,
      halfL,
      targetX: x,
      laneTimer: rand(0.5, 3),
      frustration: 0,
      hitCooldown: incoming?.hitCooldown ?? 0,
      stunned: 0,
      spinRate: 0,
      spinAngle: 0,
      side: 0,
      boost: 0,
      phase: rand(0, 6),
      accel: 0,
      latAccel: 0,
      pitch: { value: 0, vel: 0 },
      roll: { value: 0, vel: 0 },
      heave: { value: 0, vel: 0 },
      riderless: false,
      removed: false,
      fullGeometry,
      emptyGeometry,
      riderGeometry,
      blocked: 0,
      honkTimer: rand(0, 1),
    }
    if (bike) {
      vehicle.x = bike.root.position.x
      vehicle.yaw = bike.yaw
      vehicle.speed = Math.max(0,bike.speed)
      vehicle.hitCooldown = 2
    }
    root.position.set(vehicle.x, 0, z)
    root.rotation.y = -vehicle.yaw
    this.group.add(root)
    this.vehicles.push(vehicle)
    return true
  }
}
