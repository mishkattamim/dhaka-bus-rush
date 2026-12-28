import * as THREE from 'three'
import { clamp, pick, rand, ROAD_HALF_WIDTH } from './constants'
import { BIKE_RIDERS, type ModelLibrary } from './models'
import { CrowdAttacks, attacks, type Fighter } from './crowd'
import type { PedEvent } from './pedestrians'
import type { PlayerBus } from './player-bus'
import { RoadChaser } from './police'
import type { Traffic, TrafficEvent } from './traffic'

type Impact = Extract<TrafficEvent, {type:'ejected'}>
type Recovery = {
  rider: THREE.Mesh
  bike: THREE.Mesh
  age: number
  slide: number
  skid: number
  dx: number
  dz: number
}

interface Walker {
  body: THREE.Group
  fighter: Fighter
  helper: boolean
  side: number
  slot: number
  age: number
  mounting: number
  returning: boolean
  full: THREE.BufferGeometry
}

const REMOUNT = 3.2
const DURATION = 16
const MAX_RIDERS = 3
const SHOUTS = ['ওই শালা, বাস থামা!', 'রাস্তা কি তোর বাপের?', 'হারামজাদা, চোখ কই তোর?', 'ওই ব্যাটা, নাম বাস থেকে!']

export class BikePursuit {
  readonly group = new THREE.Group()
  readonly riders = new Set<RoadChaser>()
  private recovering = new Map<RoadChaser, Recovery>()
  private walking = new Map<RoadChaser, Walker>()
  private melee: CrowdAttacks
  private runaway?: {body:THREE.Mesh; age:number; yaw:number; floor:number}
  private stopped = 0

  get availableSlots() {
    return this.remaining<=0 && this.riders.size ? 0 : MAX_RIDERS-this.riders.size
  }
  private backup = 0
  private lineTimer = 0
  private line = 0
  private policeDelay = 0
  remaining = 0
  inView = false

  constructor(private lib: ModelLibrary, private material: THREE.Material) {
    this.melee = new CrowdAttacks(this.group, material)
  }

  private add(geometry: THREE.BufferGeometry) {
    const rider = new RoadChaser(geometry, this.material, undefined, this.riders.size + 1)
    this.group.add(rider.root)
    this.riders.add(rider)
    return rider
  }

  knockDown(event: Impact, bus: PlayerBus) {
    if (!event.bike || event.fatal || this.availableSlots<=0) return
    if (this.remaining <= 0) {
      this.policeDelay = 30
      this.lineTimer = REMOUNT
      this.backup = MAX_RIDERS-1
      this.remaining = DURATION
    }
    const c = this.add(event.bike.full)
    c.active = c.root.visible = true
    c.root.children[0].visible = false
    c.x = event.x
    c.z = event.z
    c.yaw = event.bike.yaw
    c.sync()
    const bike = new THREE.Mesh(event.bike.empty, this.material)
    const rider = new THREE.Mesh(event.rider, this.material)
    bike.castShadow = rider.castShadow = true
    c.root.add(bike,rider)
    const cos = Math.cos(c.yaw), sin = Math.sin(c.yaw)
    const lateral = event.vx*cos + event.vz*sin
    // Skid away from the bus while falling. Store the motion in bike
    // coordinates so a street rotation during the fall preserves its path.
    const offset = (c.x-bus.x)*Math.cos(bus.yaw)+(c.z-bus.z)*Math.sin(bus.yaw)
    const side = Math.sign(offset) || (bus.x<0 ? 1 : -1)
    const slide = side*Math.max(0, bus.halfW+1.25-Math.abs(offset))
    const forward = clamp((event.vx*Math.sin(bus.yaw)-event.vz*Math.cos(bus.yaw))*.36,-3,3)
    const angle = bus.yaw-c.yaw
    this.recovering.set(c, {
      slide: slide*Math.cos(angle) + forward*Math.sin(angle),
      skid: slide*Math.sin(angle) - forward*Math.cos(angle),
      rider, bike, age: 0,
      dx: (Math.sign(lateral) || 1) * clamp(Math.abs(lateral)*.35,1.35,3),
      dz: clamp((event.vz*cos-event.vx*sin)*.4,-3.5,3.5),
    })
  }

  private recover(c: RoadChaser, r: Recovery, dt: number) {
    r.age += dt
    const t = r.age
    const phase = (start:number, span:number) => THREE.MathUtils.smoothstep(t,start,start+span)
    const motion = Math.max(0,1-(t-dt)/.86)**2 - Math.max(0,1-t/.86)**2
    if (motion>0) {
      const cos = Math.cos(c.yaw), sin = Math.sin(c.yaw)
      c.x += motion*(r.slide*cos-r.skid*sin)
      c.z += motion*(r.slide*sin+r.skid*cos)
      c.sync()
    }
    const fall = phase(0,.72)
    const returnToBike = phase(1.8,.93)
    const mount = phase(2.73,.47)
    const side = Math.sign(r.dx)
    const tilt = fall-phase(1.05,.8)
    r.bike.rotation.z = side*1.3*(fall-phase(2.19,.65))
    r.bike.position.y = .23*Math.abs(r.bike.rotation.z)
    r.rider.rotation.z = -side*1.48*tilt
    r.rider.rotation.y = side*1.5*returnToBike*(1-mount)
    const step = .09*Math.abs(Math.sin(17*t))*(returnToBike>0 && returnToBike<1 ? 1 : 0)
    r.rider.position.set(
      r.dx*(fall-returnToBike) + side*.59*(returnToBike-mount),
      .35*(1-fall) + Math.sin(Math.PI*fall)*.86 + .23*tilt + step + .32*mount,
      r.dz*(fall-returnToBike),
    )
    if (t >= REMOUNT) {
      c.root.remove(r.bike,r.rider)
      c.root.children[0].visible = true
      this.recovering.delete(c)
    }
  }

  private dismount(c: RoadChaser, bus: PlayerBus) {
    const bike = c.root.children[0] as THREE.Mesh
    const full = bike.geometry
    const variant = Math.max(0, this.lib.bikes.indexOf(full))
    bike.geometry = this.lib.bikesEmpty[variant]
    const body = new THREE.Group()
    const person = new THREE.Mesh(this.lib.people[BIKE_RIDERS[variant]], this.material)
    person.castShadow = true
    body.add(person)
    body.position.copy(c.root.position)
    this.group.add(body)
    const side = Math.sign((c.x-bus.x)*Math.cos(bus.yaw)+(c.z-bus.z)*Math.sin(bus.yaw)) || -1
    const others = [...this.walking.values()]
    const helper = bus.helperAboard && !others.some(o => o.helper)
    if (helper) {
      bus.releaseHelper()
      const runner = new THREE.Mesh(this.lib.people[0],this.material)
      runner.castShadow = true
      runner.position.set(bus.doorX,bus.y+.45,bus.doorZ)
      this.group.add(runner)
      this.runaway = {body:runner,age:0,yaw:bus.yaw,floor:bus.y}
    }
    const n = others.filter(o => !o.helper && o.side === side).length
    const slot = [-.4, -3.5, 1.6, -2][n % 4]
    const kind = helper || others.length % 2 === 0 ? 'fist' : 'kick'
    const fighter = this.melee.equip(body, attacks.indexOf(kind))
    fighter.tool.visible = false
    c.speed = 0
    c.blocking = c.intercept = false
    this.walking.set(c, {body, fighter, helper, side, slot, age:0, mounting:0, returning:false, full})
  }

  private onFoot(c: RoadChaser, w: Walker, bus: PlayerBus, dt: number, events: PedEvent[]) {
    const p = w.body.position
    const sin = Math.sin(bus.yaw), cos = Math.cos(bus.yaw)
    const floor = c.root.position.y
    const active = this.remaining>0 && (w.helper ? !!this.runaway && this.runaway.age<5 :
      this.stopped > .4 && Math.abs(floor-bus.y) < 1.6)
    w.age += dt
    if (!active) w.returning = true
    if (w.age < .48 || w.mounting > 0) {
      if (w.mounting > 0) w.mounting += dt
      const t = THREE.MathUtils.smoothstep(w.mounting || w.age, 0, .48)
      const off = w.mounting ? 1-t : t
      p.set(c.x + w.side*.56*off*Math.cos(c.yaw), floor+.37*(1-off)+.12*Math.sin(t*Math.PI),
        c.z + w.side*.56*off*Math.sin(c.yaw))
      w.body.rotation.y = -c.yaw
      w.body.rotation.z = w.side*.32*Math.sin(t*Math.PI)
      if (w.mounting >= .48) {
        const bike = c.root.children[0] as THREE.Mesh
        bike.geometry = w.full
        w.body.removeFromParent()
        this.walking.delete(c)
      }
      return
    }

    // Walk around the closest bumper to reach the helper on the left.
    // Work in bus coordinates so this also works when parked mid-turn.
    const across = (p.x-bus.x)*cos + (p.z-bus.z)*sin
    const along = (p.x-bus.x)*sin - (p.z-bus.z)*cos
    const width = bus.halfW + .52
    const end = bus.halfL + .65
    const side = w.helper ? -1 : w.side
    let x = w.helper ? bus.doorX-.58*cos : bus.x+side*width*cos+w.slot*sin
    let z = w.helper ? bus.doorZ-.58*sin : bus.z+side*width*sin-w.slot*cos
    if (w.returning) {
      x = c.x
      z = c.z
    } else if (w.helper && this.runaway && (across <= -width+.1 || along >= end-.1)) {
      x = this.runaway.body.position.x
      z = this.runaway.body.position.z
    } else if (across*side < width-.08) {
      const bumper = w.helper ? end : (Math.sign(along) || 1)*end
      const leg = Math.abs(along) < end-.05 && across*side < 0 ? -side : side
      x = bus.x+leg*width*cos+bumper*sin
      z = bus.z+leg*width*sin-bumper*cos
    }
    const dx = x-p.x, dz = z-p.z, distance = Math.hypot(dx,dz)
    w.fighter.tool.visible = false
    if (w.returning && distance < .55) {
      w.mounting = dt
      return
    }
    if (distance > .08) {
      const step = Math.min(distance,dt*5.6)
      p.x += step*dx/distance
      p.z += step*dz/distance
      p.y = floor+.08*Math.abs(Math.sin(w.age*14))
      w.body.rotation.set(0, Math.atan2(-dx,-dz), .07*Math.sin(w.age*14))
      return
    }
    if (w.helper) return
    const gap = Math.hypot(Math.max(0,Math.abs(across)-bus.halfW),Math.max(0,Math.abs(along)-bus.halfL))
    p.y = bus.y
    w.body.rotation.set(0, side*Math.PI/2-bus.yaw, 0)
    w.fighter.tool.visible = true
    const before = events.length
    this.melee.attack(w.fighter,p,bus,gap,dt,events)
    const hit = events[before]
    if (hit?.type === 'crowdHit') {
      hit.fromBiker = true
      hit.damage *= 3
    }
  }

  rotateWalkers(center: number, angle: number) {
    const bodies:THREE.Object3D[] = [...this.walking.values()].map(w=>w.body)
    if (this.runaway) {
      bodies.push(this.runaway.body)
      this.runaway.yaw -= angle
    }
    for (const body of bodies) {
      const p = body.position, x = p.x, z = p.z-center
      p.x = x*Math.cos(angle)+z*Math.sin(angle)
      p.z = center+z*Math.cos(angle)-x*Math.sin(angle)
      body.rotation.y += angle
    }
  }

  update(dt:number, bus:PlayerBus, traffic:Traffic, police:RoadChaser[],
    dispatch:()=>void, shout:(line:string, rider:RoadChaser, speaker:THREE.Object3D)=>void, events:PedEvent[] = []) {
    const runner = this.runaway
    if (runner) {
      runner.age += dt
      const p = runner.body.position
      const a = runner.yaw - Math.max(0,1-runner.age/1.8)*.85
      p.x = clamp(p.x+dt*5.9*Math.sin(a),-ROAD_HALF_WIDTH-1.25,ROAD_HALF_WIDTH+1.25)
      p.z -= dt*5.9*Math.cos(a)
      p.y = runner.floor+Math.max(0,.45-runner.age*1.8)+.105*Math.abs(Math.sin(16*runner.age))
        +(Math.abs(p.x)>ROAD_HALF_WIDTH ? .24 : 0)
      runner.body.rotation.set(-.16,-a,.065*Math.sin(16*runner.age))
    }
    if (this.remaining>0 && !police.some(c=>c.active)) {
      this.policeDelay -= dt
      if (this.policeDelay<=0) {
        dispatch()
        this.standDown()
      }
    } else if (this.remaining>0) this.standDown()
    if (this.remaining<=0 && !this.riders.size) return
    if (this.backup && this.policeDelay <= 30-REMOUNT) {
      for (let i=0; i<this.backup && this.availableSlots>0; i++) this.add(pick(this.lib.bikes)).spawn(bus,i%2 ? -1 : 1,26+11*i)
      this.backup = 0
    }
    this.stopped = Math.hypot(bus.vx,bus.vz) < .5 ? this.stopped+dt : 0
    const speakers: RoadChaser[] = []
    const available = this.mounted().filter(c => !this.walking.has(c) && c.stunned <= 0)
    // Leave space for the police roadblock when one is already forming.
    const lead = police.some(c => c.active && c.blocking) ? undefined :
      available.find(c => c.intercept) ?? available[0]
    const cars = traffic.movers()
    for (const c of this.riders) {
      const recovery = this.recovering.get(c)
      if (recovery) {
        this.recover(c,recovery,dt)
        continue
      }
      speakers.push(c)
      const walker = this.walking.get(c)
      if (walker) {
        // Parked bikes stay in the collision solver and can be knocked away.
        // A bumper can shove an empty bike aside. Don't carry it along
        // the road indefinitely while its rider is trying to remount.
        if (c.speed > 3 && c.distanceTo(bus) < bus.halfL + 2) {
          const side = Math.sign((c.x-bus.x)*Math.cos(bus.yaw)+(c.z-bus.z)*Math.sin(bus.yaw)) || walker.side
          c.x += side*Math.cos(bus.yaw)*dt*7
          c.z += side*Math.sin(bus.yaw)*dt*7
          c.speed = Math.min(c.speed,3)
        }
        c.retire(dt,bus)
        this.onFoot(c,walker,bus,dt,events)
        continue
      }
      if (this.remaining<=0) {
        c.intercept = c.blocking = false
        // Ease down to ordinary traffic speed before handing the model back.
        if (c.speed>14 || c.onDeck) {
          c.retire(dt,bus)
          if (c.onDeck) c.speed = Math.max(9,c.speed)
        } else {
          traffic.resumeBike(c.root,c.speed,c.yaw)
          this.riders.delete(c)
        }
        continue
      }
      c.intercept = c === lead
      const parkRange = Math.max(8.5, 5.5 + c.speed*c.speed/18)
      if (this.stopped > .4 && c.distanceTo(bus) < Math.min(14,parkRange) && c.stunned <= 0 &&
          Math.abs(c.root.position.y - bus.y) < 1.6) {
        c.retire(dt,bus)
        c.speed = Math.max(0, c.speed - dt*4)
        if (c.speed < .6) this.dismount(c,bus)
      } else {
        c.update(dt,bus,bus.uturnZone,cars,bus.junction?.garden ? bus.junction.center : undefined)
      }
    }
    if (this.remaining<=0) return
    this.lineTimer -= dt
    if (speakers.length && this.lineTimer <= 0) {
      this.lineTimer = this.walking.size ? rand(2.7,3.3) : rand(3,4.5)
      speakers.sort((a,b) => a.distanceTo(bus)-b.distanceTo(bus))
      const c = speakers[this.line % speakers.length]
      shout(SHOUTS[this.line++ % SHOUTS.length], c, this.walking.get(c)?.body ?? c.root)
    }
  }

  private standDown() {
    this.remaining = this.backup = this.policeDelay = this.stopped = 0
    this.inView = false
    for (const c of this.riders) c.blocking = c.intercept = false
    for (const w of this.walking.values()) w.returning = true
  }

  get onFootCount() { return this.walking.size }

  mounted() {
    return [...this.riders].filter(c=>!this.recovering.has(c))
  }

  updateEscape(dt: number, view: THREE.Frustum, bounds: THREE.Sphere) {
    if (this.runaway && this.runaway.age>6) {
      bounds.center.copy(this.runaway.body.position)
      bounds.radius = 2
      if (!view.intersectsSphere(bounds)) {
        this.runaway.body.removeFromParent()
        this.runaway = undefined
      }
    }
    if (this.remaining <= 0) return
    this.inView = this.recovering.size > 0 || [...this.riders].some(c => !c.outside(view, bounds))
    for (const w of this.walking.values()) {
      bounds.center.copy(w.body.position)
      bounds.center.y += 1
      bounds.radius = 1.5
      if (view.intersectsSphere(bounds)) this.inView = true
    }
    if (this.inView) return
    this.remaining = Math.max(0, this.remaining - dt)
    if (this.remaining === 0) this.standDown()
  }

  dispose() {
    this.clear()
    this.melee.dispose()
  }

  clear() {
    this.runaway = undefined
    this.walking.clear()
    this.stopped = this.lineTimer = 0
    this.inView = false
    this.group.clear()
    this.riders.clear()
    this.recovering.clear()
    this.backup = this.remaining = this.policeDelay = 0
  }
}
