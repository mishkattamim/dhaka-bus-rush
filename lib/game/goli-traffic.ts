import type { Collider } from './contacts'
import { driveToward, handling } from './driving'
import * as THREE from 'three'
import { clamp, pick, rand, ROAD_HALF_WIDTH, ROADSIDE_SHIFT } from './constants'
import type { ModelLibrary } from './models'
import type { Obstacle } from './pedestrians'
import type { BusState, Traffic, VehicleKind } from './traffic'
import { GOLI_DEPTH } from './world'

type SmallKind = 'rickshaw' | 'cng' | 'bike'
type Goli = { z: number; side: number }

const SIZE: Record<SmallKind, { halfW: number; halfL: number; speed: number }> = {
  rickshaw: { halfW: 0.62, halfL: 1.3, speed: 3.2 },
  cng: { halfW: 0.66, halfL: 1.33, speed: 5.5 },
  bike: { halfW: 0.35, halfL: 0.95, speed: 6 },
}
const KERB_LANE = 13.3
const MOUTH = ROAD_HALF_WIDTH + 1.2
const BUILDING_LINE = 11 + ROADSIDE_SHIFT
/** Each vehicle keeps to the left half of the lane. */
const KEEP_LEFT = 0.9
const MAX_CARS = 10

interface GoliCar {
  kind: SmallKind
  mesh: THREE.Mesh
  goliZ: number
  side: number
  /** out: driving to the mouth, wait: nosing at the kerb, turnOut / turnIn: on a curve, in: driving off */
  phase: 'out' | 'wait' | 'turnOut' | 'turnIn' | 'in'
  x: number
  z: number
  speed: number
  curve: [THREE.Vector2, THREE.Vector2, THREE.Vector2] | null
  t: number
  length: number
  wheel: number
  timer: number
}

/**
 * Rickshaws, CNGs and bikes that duck in and out of the golis. Buses and trucks never fit,
 * so the main-road traffic only hands its small vehicles over here, and takes them back.
 */
export class GoliTraffic {
  readonly group = new THREE.Group()
  private cars: GoliCar[] = []
  private timers = new Map<string, number>()

  constructor(private lib: ModelLibrary, private material: THREE.Material) {}

  clear() {
    for (const c of this.cars) this.group.remove(c.mesh)
    this.cars = []
    this.timers.clear()
  }

  colliders(): Collider[] {
    return this.cars.filter(c=>Math.abs(c.x)<ROAD_HALF_WIDTH+2).map(c=>{
      const a=-c.mesh.rotation.y
      return {
        x:c.x,y:0,z:c.z,a,hw:SIZE[c.kind].halfW,hl:SIZE[c.kind].halfL,
        mass:c.kind==='cng' ? .3 : .15,vx:c.speed*Math.sin(a),vz:-c.speed*Math.cos(a),
        move(dx,dz) {
          this.x=c.x+=dx
          this.z=c.z+=dz
          c.mesh.position.set(c.x,0,c.z)
        },
        strike(dx,dz) {
          this.vx+=dx
          this.vz+=dz
          c.speed=clamp(c.speed+dx*Math.sin(a)-dz*Math.cos(a),0,9)
        },
      }
    })
  }

  /** Vehicles currently out in the road, so main-road traffic brakes for them. */
  obstacles(): Obstacle[] {
    const out: Obstacle[] = []
    for (const c of this.cars) {
      if (Math.abs(c.x) < ROAD_HALF_WIDTH + 0.3) out.push({ x: c.x, z: c.z, halfW: 1.2, halfL: 1.4 })
    }
    return out
  }

  update(dt: number, golis: Goli[], bus: BusState, traffic: Traffic) {
    const live = new Set<string>()
    for (const g of golis) {
      const key = `${Math.round(g.z)}:${g.side}`
      live.add(key)
      const ahead = bus.z - g.z
      if (ahead < -25 || ahead > 170) continue
      // most golis are busy, a few stay quiet
      let timer = this.timers.get(key) ?? (Math.random() < 0.8 ? rand(0.5, 5) : Infinity)
      timer -= dt
      if (timer <= 0) {
        timer = rand(6, 13)
        const waiting = this.cars.filter((c) => c.goliZ === g.z && c.phase !== 'in' && c.phase !== 'turnIn').length
        if (waiting < 2 && this.cars.length < MAX_CARS) this.spawnOut(g)
      }
      this.timers.set(key, timer)
      if (ahead > 12 && this.cars.length < MAX_CARS && Math.random() < dt * 0.3) {
        const taken = traffic.takeForSide(g.z, g.side)
        if (taken) this.spawnIn(g, taken)
      }
    }
    for (const key of this.timers.keys()) if (!live.has(key)) this.timers.delete(key)

    this.cars = this.cars.filter((c) => {
      const still = golis.some((g) => g.side === c.side && Math.abs(g.z - c.goliZ) < 0.6)
      const done = !still || this.step(c, dt, bus, traffic)
      if (done) this.group.remove(c.mesh)
      return !done
    })
  }

  private geometryFor(kind: SmallKind) {
    return pick(kind === 'rickshaw' ? this.lib.rickshaws : kind === 'cng' ? this.lib.cngs : this.lib.bikes)
  }

  private add(kind: SmallKind, geometry: THREE.BufferGeometry, g: Goli, x: number, z: number, phase: GoliCar['phase'], speed: number) {
    const mesh = new THREE.Mesh(geometry, this.material)
    mesh.castShadow = true
    this.group.add(mesh)
    const car: GoliCar = { kind, mesh, goliZ: g.z, side: g.side, phase, x, z, speed, wheel:0, curve: null, t: 0, length: 1, timer: 0 }
    this.cars.push(car)
    return car
  }

  private spawnOut(g: Goli) {
    const r = Math.random()
    const kind: SmallKind = r < 0.45 ? 'rickshaw' : r < 0.78 ? 'cng' : 'bike'
    const x = g.side * (BUILDING_LINE + rand(16, 34))
    const z = g.z + g.side * KEEP_LEFT
    if (this.cars.some((c) => c.goliZ === g.z && Math.abs(c.x - x) < 4)) return
    this.add(kind, this.geometryFor(kind), g, x, z, 'out', SIZE[kind].speed)
  }

  private spawnIn(g: Goli, v: { kind: VehicleKind; x: number; z: number; speed: number; geometry: THREE.BufferGeometry }) {
    const kind = v.kind as SmallKind
    const car = this.add(kind, v.geometry, g, v.x, v.z, 'turnIn', Math.max(2.5, Math.min(v.speed, 6)))
    const laneZ = g.z - g.side * KEEP_LEFT
    this.setCurve(car, [new THREE.Vector2(v.x, v.z), new THREE.Vector2(v.x, laneZ), new THREE.Vector2(g.side * (MOUTH + 2), laneZ)])
    this.pose(car, 0, g.side)
  }

  private setCurve(car: GoliCar, curve: [THREE.Vector2, THREE.Vector2, THREE.Vector2]) {
    car.curve = curve
    car.t = 0
    car.length = curve[0].distanceTo(curve[1]) * 0.8 + curve[1].distanceTo(curve[2]) * 0.8 + 0.5
  }

  /** Returns true once the vehicle has left this system. */
  private step(c: GoliCar, dt: number, bus: BusState, traffic: Traffic): boolean {
    const s = c.side
    const cruise=SIZE[c.kind].speed
    const desired=c.phase==='wait' ? 0 : c.phase==='out' ? Math.sqrt(7*Math.max(.05,Math.abs(c.x)-MOUTH)) :
      c.phase==='in' ? cruise : Math.min(3.3,cruise)
    c.speed+=clamp(Math.min(cruise,desired)-c.speed,-4.5*dt,handling[c.kind].grip*.5*dt)
    if (c.phase === 'out') {
      c.x -= s * c.speed * dt
      if (Math.abs(c.x) <= MOUTH) {
        c.x = s * MOUTH
        c.phase = 'wait'
        c.speed = 0
        c.timer = rand(0.6, 2.2)
      }
      this.pose(c, -s, 0)
    } else if (c.phase === 'wait') {
      c.timer -= dt
      const busClear = Math.hypot(bus.x - s * KERB_LANE, bus.z - (c.goliZ + s * 4)) > 14
      if (c.timer <= 0 && busClear) {
        c.phase = 'turnOut'
        this.setCurve(c, [new THREE.Vector2(c.x, c.z), new THREE.Vector2(s * KERB_LANE, c.z), new THREE.Vector2(s * KERB_LANE, c.goliZ + s * 6)])
      }
      this.pose(c, -s, 0)
    } else if (c.phase === 'turnOut' || c.phase === 'turnIn') {
      const [p0, p1, p2] = c.curve!
      c.t = Math.min(1, c.t + (c.speed * dt) / c.length)
      const t = Math.min(1,c.t+2.2/c.length)
      const u = 1-t
      const extra = Math.max(0,c.t*c.length+2.2-c.length)
      const x = u*u*p0.x+2*u*t*p1.x+t*t*p2.x+(c.phase==='turnIn'?s*extra:0)
      const z = u*u*p0.y+2*u*t*p1.y+t*t*p2.y+(c.phase==='turnOut'?s*extra:0)
      const step=driveToward(handling[c.kind],-c.mesh.rotation.y,c.wheel,Math.atan2(x-c.x,c.z-z),c.speed,dt)
      c.wheel=step.wheel
      c.x+=step.dx
      c.z+=step.dz
      this.pose(c,Math.sin(step.yaw),-Math.cos(step.yaw))
      if (c.t >= 1) {
        if (c.phase === 'turnIn') {
          c.phase = 'in'
        } else {
          // into the kerb lane: hand over to the main-road traffic when there is room
          const dir = s < 0 ? -1 : 1
          if (traffic.joinFromSide(c.kind, c.x, c.z, dir, c.speed + 1)) return true
          c.speed=0
          c.timer += dt
          if (c.timer > 5) return true
        }
      }
    } else {
      c.x += s * c.speed * dt
      this.pose(c, s, 0)
      if (Math.abs(c.x) > BUILDING_LINE + GOLI_DEPTH - 6) return true
    }
    return false
  }

  /** Place the mesh and face it along (dx, dz). Forward for traffic models is (sin a, -cos a). */
  private pose(c: GoliCar, dx: number, dz: number) {
    c.mesh.position.set(c.x, 0, c.z)
    if (dx !== 0 || dz !== 0) c.mesh.rotation.y = -Math.atan2(dx, -dz)
    if (c.kind === 'rickshaw') c.mesh.rotation.z = Math.sin(c.x * 0.9 + c.z) * 0.04
  }
}
