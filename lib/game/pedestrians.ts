import { CrowdAttacks, type Attack, type Fighter } from './crowd'
import * as THREE from 'three'
import { clamp, damp, MEDIAN_HALF_WIDTH, PED_FATAL_SPEED, pick, rand, randInt, ROAD_HALF_WIDTH } from './constants'
import { PartBuilder } from './geo'
import type { GameMaterials } from './materials'
import type { ModelLibrary } from './models'

type PedState =
  | 'waiting'
  | 'crossing'
  | 'hesitating'
  | 'flying'
  | 'down'
  | 'stumble'
  | 'angry'
  | 'leaving'
  | 'chasing'
  | 'returning'
  | 'dead'

/** The vehicle a thrown-off rider belongs to. Traffic owns it; the rider sets `riderless` back to false. */
export interface RiderHome {
  x: number
  z: number
  riderless: boolean
  removed: boolean
}

interface Ped {
  root: THREE.Group
  body: THREE.Group
  hand: THREE.Mesh
  umbrella: THREE.Mesh
  state: PedState
  x: number
  z: number
  y: number
  vx: number
  vy: number
  vz: number
  /** +1 walks towards +x, -1 towards -x. */
  heading: 1 | -1
  targetX: number
  /** Remaining x waypoints of the crossing: the divider, then the far kerb. */
  path: number[]
  walkSpeed: number
  timer: number
  phase: number
  spin: number
  fall: number
  hitCooldown: number
  nearMissCooldown: number
  runner: boolean
  /** Crossing at a zebra: bolder, because traffic is expected to stop. */
  zebra: boolean
  rider: RiderHome | null
  fatal: boolean
  bangCooldown: number
  crowdOffset?: number
  fighter?: Fighter
  blood: THREE.Mesh | null
  gone: boolean
}

export interface BusLike {
  x: number
  z: number
  yaw: number
  speed: number
  vx: number
  vz: number
  halfW: number
  halfL: number
}

export interface Mover {
  x: number
  z: number
  /** Velocity along z, signed. */
  vz: number
  halfW: number
  halfL: number
}

export interface Obstacle {
  x: number
  z: number
  halfW: number
  halfL: number
}

export type PedEvent =
  | { type: 'pedHit'; hard: boolean; fatal: boolean; x: number; z: number }
  | { type: 'pedNearMiss'; x: number; z: number }
  | { type:'crowdHit'; fromBiker?:boolean; kind:Attack; damage:number; x:number; z:number }
  | { type: 'riderBang'; x: number; z: number }

/** Standing spot on the pavement, and on the divider, either side of the road. */
const KERB_X = ROAD_HALF_WIDTH + 0.7
const MEDIAN_STAND = 0.35
const GRAVITY = 14
const PED_RADIUS = 0.32
const CHASE_SPEED = 6.2
const MAX_WALKERS = 7

function groundY(x: number) {
  const ax = Math.abs(x)
  if (ax > ROAD_HALF_WIDTH) return 0.25
  if (ax < MEDIAN_HALF_WIDTH) return 0.32
  return 0
}

function onCarriageway(x: number) {
  const ax = Math.abs(x)
  return ax > MEDIAN_HALF_WIDTH && ax < ROAD_HALF_WIDTH
}

export class Pedestrians {
  readonly group = new THREE.Group()
  private peds: Ped[] = []
  private attacks: CrowdAttacks
  private serial=0
  crowdTime=0
  inView = false
  private spawnTimer = 5
  private handGeometry: THREE.BufferGeometry
  private bloodGeometry = new THREE.CircleGeometry(1, 14)
  private bloodMaterial = new THREE.MeshBasicMaterial({
    color: '#4a0808',
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  })
  private time = 0
  /** While it rains, everyone on foot walks under an umbrella. */
  raining = false

  constructor(
    private lib: ModelLibrary,
    private mats: GameMaterials,
  ) {
    this.attacks=new CrowdAttacks(this.group,this.mats.vertex)
    const b = new PartBuilder()
    b.box(0.11, 0.5, 0.13, '#8a5a3c', { x: 0.34, y: 1.62, rz: -0.25 })
    b.box(0.14, 0.14, 0.08, '#8a5a3c', { x: 0.4, y: 1.92, rz: -0.25 })
    this.handGeometry = b.build()
  }

  reset() {
    this.attacks.clear()
    this.crowdTime=this.serial=0
    this.inView=false
    for (const p of this.peds) this.removePed(p)
    this.peds = []
    this.spawnTimer = rand(4, 6)
  }

  changeAxis(center: number, dir: number) {
    this.attacks.rotate(center,dir*Math.PI/2)
    // Keep the witnesses in pursuit through a turn. The other walkers
    // belong to crossings and vehicles on the previous road.
    this.peds = this.peds.filter(p => {
      if (p.state !== 'chasing' || p.crowdOffset === undefined) {
        this.removePed(p)
        return false
      }
      const x = p.x
      p.x = dir*(p.z-center)
      p.z = center-dir*x
      p.root.position.set(p.x,p.y,p.z)
      return true
    })
  }

  /** Rotate everyone 180° around (0, zc) when the player switches carriageways. */
  flip(zc: number) {
    this.attacks.rotate(zc,Math.PI)
    for (const p of this.peds) {
      p.x = -p.x
      p.z = 2 * zc - p.z
      p.vx = -p.vx
      p.vz = -p.vz
      p.targetX = -p.targetX
      p.path = p.path.map((x) => -x)
      p.heading = p.heading > 0 ? -1 : 1
      p.root.rotation.y += Math.PI
      p.root.position.set(p.x, p.y, p.z)
    }
  }

  /** Pedestrians standing or lying on either carriageway, so traffic brakes for them. */
  obstacles(): Obstacle[] {
    const out: Obstacle[] = []
    for (const p of this.peds) {
      if (!onCarriageway(p.x)) continue
      const lying = p.state === 'down' || p.state === 'flying' || p.state === 'dead'
      out.push({ x: p.x, z: p.z, halfW: lying ? 0.9 : 0.45, halfL: lying ? 0.9 : 0.45 })
    }
    return out
  }

  /** A biker or rickshaw puller knocked off their vehicle by the bus. */
  spawnRider(geometry: THREE.BufferGeometry, x: number, z: number, vx: number, vz: number, fatal: boolean, home: RiderHome) {
    const p = this.createPed(geometry, x, z)
    p.state = 'flying'
    p.y = 0.9
    p.vx = vx
    p.vz = vz
    p.vy = fatal ? 5.5 : 4.2
    p.spin = (Math.random() < 0.5 ? -1 : 1) * rand(8, 13)
    p.rider = home
    p.fatal = fatal
    p.hitCooldown = 1.2
    p.path = []
  }

  /** Honking makes anyone crossing close ahead of the bus break into a run. */
  honk(bus: BusLike) {
    let scared = 0
    for (const p of this.peds) {
      if (p.state !== 'crossing' && p.state !== 'hesitating' && p.state !== 'waiting') continue
      const ahead = bus.z - p.z
      if (ahead < 0 || ahead > 40) continue
      if (p.state === 'waiting') {
        p.timer += 1.2
        continue
      }
      p.state = 'crossing'
      p.walkSpeed = Math.max(p.walkSpeed, rand(2.6, 3.4))
      p.vy = 2.2
      scared++
    }
    return scared
  }

  update(
    dt: number,
    bus: BusLike,
    movers: Mover[],
    crossings: number[],
    playing: boolean,
    events: PedEvent[],
  ) {
    this.time += dt
    if (playing) {
      this.maintain(dt, bus, crossings)
      this.attacks.update(dt,bus,events)
    }

    for (const p of this.peds) {
      p.hitCooldown = Math.max(0, p.hitCooldown - dt)
      p.nearMissCooldown = Math.max(0, p.nearMissCooldown - dt)
      p.bangCooldown = Math.max(0, p.bangCooldown - dt)
      this.think(p, dt, bus, movers, playing, events)
      this.move(p, dt, bus)
      if (playing) this.checkBus(p, bus, events)
      this.animate(p, dt)
    }

    this.peds = this.peds.filter((p) => {
      // Ordinary walkers are streamed by distance. A witness already in
      // pursuit gets the full off-camera timeout, even on a fast getaway.
      const pursuing = p.fighter && p.state === 'chasing'
      const keep = !p.gone && (pursuing || (p.z < bus.z + 40 && p.z > bus.z - 220))
      if (!keep) {
        // a rider who wandered out of view gets back on anyway
        if (p.rider && !p.fatal && !p.gone) p.rider.riderless = false
        this.removePed(p)
      }
      return keep
    })
    if (this.crowdTime > 0 && !this.peds.some(p => p.fighter && p.state === 'chasing')) {
      this.crowdTime = 0
    }
  }

  private removePed(p: Ped) {
    this.group.remove(p.root)
    if (p.blood) this.group.remove(p.blood)
  }

  private maintain(dt: number, bus: BusLike, crossings: number[]) {
    this.spawnTimer -= dt
    if (this.spawnTimer > 0) return
    let walkers = 0
    for (const p of this.peds) if (!p.rider) walkers++
    if (walkers > MAX_WALKERS) return
    this.spawnTimer = rand(5, 9.5)

    const nearZebras = crossings.filter((z) => z < bus.z - 45 && z > bus.z - 140)
    if (nearZebras.length > 0 && Math.random() < 0.8) {
      const z = pick(nearZebras)
      const count = randInt(1, 4)
      for (let i = 0; i < count; i++) {
        const fromLeft = Math.random() < 0.55
        this.spawnWalker(fromLeft, z + rand(-1.2, 1.2), i * rand(0.2, 0.7), false, true)
      }
    } else if (Math.random() < 0.5) {
      // the occasional jaywalker, nowhere near a zebra
      const z = bus.z - rand(60, 125)
      const fromLeft = Math.random() < 0.55
      const count = Math.random() < 0.25 ? 2 : 1
      const runner = Math.random() < 0.2
      for (let i = 0; i < count; i++) {
        this.spawnWalker(fromLeft, z + i * rand(0.7, 1.1), i * rand(0.15, 0.4), runner, false)
      }
    }
  }

  private createPed(geometry: THREE.BufferGeometry, x: number, z: number): Ped {
    const root = new THREE.Group()
    const body = new THREE.Group()
    const mesh = new THREE.Mesh(geometry, this.mats.vertex)
    mesh.castShadow = true
    const hand = new THREE.Mesh(this.handGeometry, this.mats.vertex)
    hand.castShadow = true
    hand.visible = false
    const umbrella = new THREE.Mesh(pick(this.lib.umbrellas), this.mats.vertex)
    umbrella.castShadow = true
    umbrella.visible = false
    body.add(mesh, hand, umbrella)
    root.add(body)
    this.group.add(root)

    const ped: Ped = {
      root,
      body,
      hand,
      umbrella,
      state: 'waiting',
      x,
      z,
      y: groundY(x),
      vx: 0,
      vy: 0,
      vz: 0,
      heading: 1,
      targetX: x,
      path: [],
      walkSpeed: rand(1.1, 1.6),
      timer: 0,
      phase: rand(0, 6),
      spin: 0,
      fall: 0,
      hitCooldown: 0,
      nearMissCooldown: 0,
      runner: false,
      zebra: false,
      rider: null,
      fatal: false,
      bangCooldown: 0,
      blood: null,
      gone: false,
    }
    this.peds.push(ped)
    return ped
  }

  /** Everyone crosses the whole road: kerb, a pause on the divider, then the far kerb. */
  private spawnWalker(fromLeft: boolean, z: number, delay: number, runner: boolean, zebra: boolean) {
    const side = fromLeft ? -1 : 1
    const x = side * KERB_X + rand(-0.2, 0.3) * side
    const p = this.createPed(pick(this.lib.people), x, z)
    p.path = [side * MEDIAN_STAND, -side * (KERB_X + 0.4)]
    p.targetX = p.path.shift() ?? x
    p.heading = p.targetX > x ? 1 : -1
    p.runner = runner
    p.zebra = zebra
    p.walkSpeed = runner ? rand(2.8, 3.4) : rand(1.1, 1.6)
    p.timer = rand(0.4, 1.8) + delay
    p.root.rotation.y = p.heading > 0 ? -Math.PI / 2 : Math.PI / 2
  }

  /** Time until the nearest vehicle reaches the strip of road just ahead of this pedestrian. */
  private threat(p: Ped, bus: BusLike, movers: Mover[]) {
    // covers where they stand and the next stride or two
    const probeX = p.x + p.heading * 0.9
    if (!onCarriageway(probeX) && !onCarriageway(p.x)) return Infinity
    let soonest = Infinity
    const check = (x: number, z: number, vz: number, halfW: number, halfL: number) => {
      if (Math.abs(x - probeX) > halfW + 1.3 || Math.abs(vz) < 0.5) return
      // positive while the vehicle is still coming towards the pedestrian
      const rel = (p.z - z) * Math.sign(vz)
      if (rel < -halfL) return
      const t = Math.max(0, rel - halfL) / Math.abs(vz)
      if (t < soonest) soonest = t
    }
    check(bus.x, bus.z, bus.vz, bus.halfW, bus.halfL)
    for (const m of movers) check(m.x, m.z, m.vz, m.halfW, m.halfL)
    return soonest
  }

  private think(p: Ped, dt: number, bus: BusLike, movers: Mover[], playing: boolean, events: PedEvent[]) {
    switch (p.state) {
      case 'waiting': {
        p.timer -= dt
        if (p.timer <= 0) {
          const needed = p.zebra ? 1.3 : 2.4
          if (this.threat(p, bus, movers) > needed) p.state = 'crossing'
          else p.timer = rand(0.3, 0.8)
        }
        break
      }
      case 'crossing': {
        const t = this.threat(p, bus, movers)
        if (t < (p.runner ? 0.8 : p.zebra ? 0.9 : 1.6)) {
          // freeze in place with a hand up, the way people do mid-road in Dhaka
          p.state = 'hesitating'
          p.timer = rand(0.6, 1.4)
        }
        if (Math.abs(p.targetX - p.x) < 0.1) this.nextWaypoint(p)
        break
      }
      case 'hesitating': {
        p.timer -= dt
        if (p.timer <= 0 && this.threat(p, bus, movers) > 2) p.state = 'crossing'
        break
      }
      case 'stumble':
      case 'down': {
        p.timer -= dt
        if (p.timer <= 0) {
          if (p.rider) this.startChase(p)
          else this.becomeAngry(p)
        }
        break
      }
      case 'angry': {
        p.timer -= dt
        if (p.timer <= 0) this.walkOff(p)
        break
      }
      case 'chasing': {
        if (!p.fighter) p.timer -= dt
        const dist = Math.hypot(bus.x-p.x,bus.z-p.z)
        if (p.timer<=0 || (!p.fighter && dist>40) || !playing) {
          p.state='returning'
          break
        }
        if (p.fighter) {
          // Swing towards the closest panel, even on a bus parked at an angle.
          const {lateral,forward,c,s}=this.busGaps(p,bus)
          const across=lateral-clamp(lateral,-bus.halfW,bus.halfW)
          const along=forward-clamp(forward,-bus.halfL,bus.halfL)
          const attacking=this.attacks.attack(p.fighter,p,bus,Math.hypot(across,along),dt,events)
          if (attacking) p.root.rotation.y = p.fighter.kind==='stone' ?
            Math.atan2(p.x-bus.x,p.z-bus.z) : Math.atan2(across*c+along*s,across*s-along*c)
          break
        }
        if (p.bangCooldown <= 0 && Math.abs(bus.speed) < 4 && this.touchingBus(p, bus, 0.6)) {
          p.bangCooldown = 1.6
          p.vy = 2.4
          events.push({ type: 'riderBang', x: p.x, z: p.z })
        }
        break
      }
      case 'returning': {
        const home = p.rider
        if (!home || home.removed) {
          this.walkOff(p)
          break
        }
        if (Math.hypot(home.x - p.x, home.z - p.z) < 1.3) {
          home.riderless = false
          p.gone = true
        }
        break
      }
      default:
        break
    }
  }

  private nextWaypoint(p: Ped) {
    const next = p.path.shift()
    if (next === undefined) {
      p.state = 'leaving'
      p.timer = rand(3, 6)
      return
    }
    // catch breath on the divider and look out for the other carriageway
    p.targetX = next
    p.heading = next > p.x ? 1 : -1
    p.state = 'waiting'
    p.timer = rand(0.2, 0.9)
  }

  private walkOff(p: Ped) {
    p.state = 'leaving'
    p.path = []
    p.targetX = (Math.sign(p.x) || -1) * (KERB_X + 0.4)
    p.heading = p.targetX > p.x ? 1 : -1
    p.walkSpeed = 2.2
    p.timer = 6
  }

  updateEscape(dt: number, view: THREE.Frustum, bounds: THREE.Sphere) {
    this.inView = false
    if (this.crowdTime <= 0) return
    this.crowdTime = 0
    for (const p of this.peds) {
      if (p.state !== 'chasing' || !p.fighter) continue
      bounds.center.copy(p.root.position)
      bounds.center.y += 1
      bounds.radius = 1.65
      if (view.intersectsSphere(bounds)) this.inView = true
      else p.timer = Math.max(0, p.timer - dt)
      this.crowdTime = Math.max(this.crowdTime, p.timer)
    }
  }

  get crowdSpace() {
    return Math.max(0,16-this.peds.filter(p=>p.fighter && p.state==='chasing').length)
  }

  /** Only walkers present at the impact can join this chase. */
  rally(witnesses: { x: number; z: number; geometry: THREE.BufferGeometry }[]) {
    for (const w of witnesses) {
      const p = this.createPed(w.geometry, w.x, w.z)
      p.root.position.set(w.x, p.y, w.z)
      this.startChase(p)
      p.timer = this.crowdTime = 24
      p.crowdOffset = ((this.serial % 7) - 3) * 1.07
      p.fighter = this.attacks.equip(p.body, this.serial++)
    }
  }

  private startChase(p: Ped) {
    p.state = 'chasing'
    p.timer = rand(7, 10)
    p.vx = 0
    p.vz = 0
  }

  private becomeAngry(p: Ped) {
    p.state = 'angry'
    p.timer = rand(1.6, 2.4)
    p.vx = 0
    p.vz = 0
  }

  private busRear(bus: BusLike) {
    const back = bus.halfL + 0.7
    return { x: bus.x - Math.sin(bus.yaw) * back, z: bus.z + Math.cos(bus.yaw) * back }
  }

  /** Gaps from the pedestrian to the bus outline, in the bus's own frame. */
  private busGaps(p: Ped, bus: BusLike) {
    const dx = p.x - bus.x
    const dz = p.z - bus.z
    const c = Math.cos(bus.yaw)
    const s = Math.sin(bus.yaw)
    const lateral = dx * c + dz * s
    const forward = dx * s - dz * c
    return {
      lateral, forward,
      latGap: Math.abs(lateral) - bus.halfW - PED_RADIUS,
      lonGap: Math.abs(forward) - bus.halfL - PED_RADIUS,
      c,
      s,
    }
  }

  private touchingBus(p: Ped, bus: BusLike, margin: number) {
    const g = this.busGaps(p, bus)
    return g.latGap < margin && g.lonGap < margin
  }

  private runTowards(p: Ped, x: number, z: number, speed: number, dt: number) {
    const dx = x - p.x
    const dz = z - p.z
    const d = Math.hypot(dx, dz)
    if (d < 0.05) return
    const step = Math.min(d, speed * dt)
    p.x += (dx / d) * step
    p.z += (dz / d) * step
    p.root.rotation.y = Math.atan2(-dx, -dz)
  }

  private move(p: Ped, dt: number, bus: BusLike) {
    if (p.state === 'dead') return
    if (p.state === 'flying') {
      p.vy -= GRAVITY * dt
      p.x += p.vx * dt
      p.z += p.vz * dt
      p.y += p.vy * dt
      p.x = clamp(p.x, -ROAD_HALF_WIDTH - 1.5, ROAD_HALF_WIDTH + 1.5)
      const floor = groundY(p.x)
      if (p.y <= floor && p.vy < 0) {
        p.y = floor
        if (p.vy < -3) {
          p.vy *= -0.3
          p.vx *= 0.5
          p.vz *= 0.5
        } else if (p.fatal) {
          p.state = 'dead'
          p.vx = 0
          p.vz = 0
          p.vy = 0
          this.spill(p)
        } else {
          p.state = 'down'
          p.timer = rand(1.1, 1.6)
          p.vx = 0
          p.vz = 0
          p.vy = 0
        }
      }
      return
    }

    if (p.state === 'stumble') {
      p.x += p.vx * dt
      p.z += p.vz * dt
      p.vx = damp(p.vx, 0, 5, dt)
      p.vz = damp(p.vz, 0, 5, dt)
    } else if (p.state === 'crossing' || p.state === 'leaving') {
      const dx = p.targetX - p.x
      if (Math.abs(dx) > 0.05) {
        p.x += Math.sign(dx) * Math.min(Math.abs(dx), p.walkSpeed * dt)
      } else if (p.state === 'leaving') {
        // wander off along the pavement
        p.z += -p.walkSpeed * 0.7 * dt
      }
    } else if (p.state === 'chasing') {
      if (p.fighter) {
        if (p.fighter.age<0) {
          // Run beside the bus before closing on its rear bumper.
          const {lateral,forward,c,s}=this.busGaps(p,bus)
          const side=Math.sign(lateral)||1
          const stone=p.fighter.kind==='stone'
          const offset=p.crowdOffset ?? 0
          const rear=!stone && offset<-.8
          const slot=rear ? -bus.halfL-.55 : offset
          const ahead=clamp((Math.abs(lateral)-2)/8,0,1.4)
          const width=side*(rear && forward < -bus.halfL-.35 ? .7 : bus.halfW+(stone ? 4.4 : .52))
          const x=bus.x+width*c+slot*s+ahead*bus.vx
          const z=bus.z+width*s-slot*c+ahead*bus.vz
          this.runTowards(p,clamp(x,-KERB_X,KERB_X),z,7.2,dt)
        }
      } else {
        const rear=this.busRear(bus)
        this.runTowards(p,rear.x,rear.z,CHASE_SPEED,dt)
      }
    } else if (p.state === 'returning' && p.rider) {
      this.runTowards(p, p.rider.x, p.rider.z, 2.6, dt)
    }

    // small hop when scared, otherwise stay on the ground
    if (p.vy !== 0 || p.y > groundY(p.x) + 0.01) {
      p.vy -= GRAVITY * dt
      p.y += p.vy * dt
      if (p.y <= groundY(p.x)) {
        p.y = groundY(p.x)
        p.vy = 0
      }
    } else {
      p.y = damp(p.y, groundY(p.x), 18, dt)
    }
  }

  private spill(p: Ped) {
    const blood = new THREE.Mesh(this.bloodGeometry, this.bloodMaterial)
    blood.rotation.x = -Math.PI / 2
    blood.position.set(p.x, p.y + 0.015, p.z)
    blood.scale.setScalar(0.1)
    p.blood = blood
    this.group.add(blood)
  }

  private checkBus(p: Ped, bus: BusLike, events: PedEvent[]) {
    if (p.state === 'flying' || p.state === 'down' || p.state === 'dead' || p.hitCooldown > 0) return
    const { lateral, latGap, lonGap, c, s } = this.busGaps(p, bus)
    const speed = Math.abs(bus.speed)

    if (latGap < 0 && lonGap < 0) {
      p.hitCooldown = 3
      const side = Math.sign(lateral) || (p.x < bus.x ? -1 : 1)
      if (speed < 3.5) {
        p.state = 'stumble'
        p.timer = 0.7
        p.vx = side * 2.2 * c + bus.vx * 0.5
        p.vz = side * 2.2 * s + bus.vz * 0.6
        p.vy = 1.5
        p.x += side * -latGap * c
        p.z += side * -latGap * s
        events.push({ type: 'pedHit', hard: false, fatal: false, x: p.x, z: p.z })
      } else {
        p.state = 'flying'
        p.vx = side * (3 + speed * 0.28) * c + bus.vx * 0.4
        p.vz = side * (3 + speed * 0.28) * s + bus.vz * 0.45
        p.vy = 3.4 + speed * 0.12
        p.spin = side * rand(9, 14)
        p.fatal = speed >= PED_FATAL_SPEED
        events.push({ type: 'pedHit', hard: true, fatal: p.fatal, x: p.x, z: p.z })
      }
      p.hand.visible = false
      return
    }

    const onRoad = p.state === 'crossing' || p.state === 'hesitating'
    if (onRoad && p.nearMissCooldown <= 0 && speed > 5 && latGap >= 0 && latGap < 1.3 && lonGap < 0) {
      p.nearMissCooldown = 4
      p.vy = 2.6
      p.state = 'hesitating'
      p.timer = 0.9
      events.push({ type: 'pedNearMiss', x: p.x, z: p.z })
    }
  }

  private animate(p: Ped, dt: number) {
    const root = p.root
    const body = p.body
    root.position.set(p.x, p.y, p.z)
    // knocked-off riders never carry one, and nobody keeps hold of it when they go flying
    if (p.fighter) p.fighter.tool.visible=p.state==='chasing'
    const upright = p.state !== 'flying' && p.state !== 'dead' && p.state !== 'down' && p.state !== 'chasing'
    p.umbrella.visible = this.raining && !p.rider && upright

    if (p.state === 'flying') {
      body.rotation.z += p.spin * dt
      body.rotation.x = damp(body.rotation.x, -0.6, 4, dt)
      body.position.y = 0.6
      return
    }
    if (p.state === 'dead') {
      p.fall = damp(p.fall, 1, 12, dt)
      body.rotation.z = damp(body.rotation.z, 0.4, 6, dt)
      body.rotation.x = (-Math.PI / 2) * p.fall
      body.rotation.y = 0
      body.position.y = 0.16 * p.fall
      p.hand.visible = false
      if (p.blood) {
        p.blood.position.set(p.x, p.y + 0.015, p.z)
        p.blood.scale.setScalar(damp(p.blood.scale.x, 1.1, 0.6, dt))
      }
      return
    }
    if (p.state === 'down') {
      p.fall = damp(p.fall, 1, 12, dt)
      body.rotation.z = damp(body.rotation.z, 0, 10, dt)
      body.rotation.x = (-Math.PI / 2) * p.fall
      body.position.y = 0.18 * p.fall
      // legs kicking in outrage
      body.rotation.y = Math.sin(this.time * 18 + p.phase) * 0.12
      return
    }
    p.fall = damp(p.fall, 0, 7, dt)
    body.rotation.x = (-Math.PI / 2) * p.fall
    body.position.y = 0.18 * p.fall
    body.rotation.y = 0

    const running = (p.state==='chasing' && (!p.fighter || p.fighter.age<0)) || p.state==='returning'
    const walking =
      running ||
      ((p.state === 'crossing' || p.state === 'leaving') &&
        (Math.abs(p.targetX - p.x) > 0.05 || p.state === 'leaving'))
    if (walking) {
      const fast = running || p.walkSpeed > 2.2
      const cadence = p.state === 'chasing' ? 18 : fast ? 15 : 9
      root.position.y += Math.abs(Math.sin(this.time * cadence + p.phase)) * (fast ? 0.12 : 0.06)
      body.rotation.z = Math.sin(this.time * cadence * 0.5 + p.phase) * 0.07
      body.rotation.x += fast ? 0.2 : 0.06
      if (!running) {
        const atTarget = Math.abs(p.targetX - p.x) <= 0.05
        root.rotation.y = atTarget ? 0 : p.targetX > p.x ? -Math.PI / 2 : Math.PI / 2
      }
    } else {
      body.rotation.z = damp(body.rotation.z, 0, 8, dt)
    }

    if (p.state === 'angry') {
      // turn to face the bus and shake a fist
      root.rotation.y = damp(root.rotation.y, 0, 6, dt)
      body.rotation.z = Math.sin(this.time * 14 + p.phase) * 0.12
      root.position.y += Math.abs(Math.sin(this.time * 10)) * 0.1
    }

    // the classic Dhaka "hand up, cars please stop" gesture, or a fist shaken at the bus
    p.hand.visible =
      (!p.umbrella.visible && (p.state === 'crossing' || p.state === 'hesitating')) ||
      p.state === 'angry' ||
      (p.state === 'chasing' && !p.fighter)
    if (p.hand.visible) {
      p.hand.rotation.z = p.state === 'angry' || p.state === 'chasing' ? Math.sin(this.time * 16) * 0.25 : 0
    }
  }

  dispose() {
    this.attacks.dispose()
    this.handGeometry.dispose()
    this.bloodGeometry.dispose()
    this.bloodMaterial.dispose()
  }
}
