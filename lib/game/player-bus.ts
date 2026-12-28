import { cornerContact } from './contacts'
import { axleMotion, coach, steerRack } from './driving'
import * as THREE from 'three'
import { type BusModelId, type BusModelSpec, getBusModel } from './bus-catalog'
import type { BusFleet } from './bus-fleet'
import {
  BUS_HALF_WIDTH,
  BUS_START_X,
  clamp,
  damp,
  DOOR_OFFSET,
  normalizeAngle,
  rand,
  ROAD_HALF_WIDTH,
} from './constants'
import type { GameMaterials } from './materials'
import { DRIVER_EYE, type ModelLibrary, STEERING_WHEEL } from './models'
import { createLabelTexture, drawCockpitBanner, drawRouteBoard } from './textures'

export interface BusInput {
  up: boolean
  down: boolean
  left: boolean
  right: boolean
  /** Hard brake: locks the wheels. */
  brake: boolean
}

interface Puff {
  mesh: THREE.Mesh
  material: THREE.MeshLambertMaterial
  life: number
  vx: number
  vy: number
  vz: number
}

interface Spring {
  value: number
  vel: number
}

const PUFF_LIFE = 1.4
const CENTER_OF_MASS_Y = 1.2

function stepSpring(s: Spring, target: number, stiffness: number, damping: number, dt: number) {
  s.vel += (-(s.value - target) * stiffness - s.vel * damping) * dt
  s.value += s.vel * dt
}

export class PlayerBus {
  readonly group = new THREE.Group()
  readonly effects = new THREE.Group()
  readonly halfW = BUS_HALF_WIDTH
  readonly halfL: number
  readonly model: BusModelSpec
  readonly maxSpeed: number
  x = BUS_START_X
  z = 0
  speed = 0
  /** Heading relative to straight down the road; positive turns towards +x. */
  yaw = 0
  /** Sideways velocity from collisions, separate from steering. */
  impactVx = 0
  throttle = 0
  braking = false
  /** True while the body is grinding along a kerb or a wall. */
  scraping = false
  /** Hard braking above walking pace: wheels locked and squealing. */
  skidding = false
  /** A signed opening where traffic can follow without hitting a divider. */
  uturnZone = false
  /** Set each frame while the wheels are on broken, potholed road. */
  rough = false
  /** Height of the road surface under the bus: above zero on a flyover. */
  y = 0
  /** Grade of the road (radians), positive where it climbs towards -z. */
  slope = 0
  /**
   * Walls the body must stay between (world x), replacing the usual kerb and divider:
   * set on a flyover deck and beside its ramps.
   */
  bounds: { min: number; max: number } | null = null

  private exterior: THREE.Object3D[] = []
  private interior = new THREE.Group()
  private steeringSpin = new THREE.Group()
  private interiorMaterials: THREE.Material[] = []
  private interiorGeometries: THREE.BufferGeometry[] = []
  private banner: ReturnType<typeof createLabelTexture>
  private bannerMaterial: THREE.MeshBasicMaterial

  private steerInput = 0
  private wheelAngle = 0
  private yawRate = 0
  private accel = 0
  private prevSpeed = 0
  private yawKick = 0
  private roll: Spring = { value: 0, vel: 0 }
  private pitch: Spring = { value: 0, vel: 0 }
  private heave: Spring = { value: 0, vel: 0 }
  private suspension = new THREE.Group()
  private body = new THREE.Group()
  private frontPivots: THREE.Group[] = []
  private wheels: THREE.Mesh[] = []
  private conductor: THREE.Mesh
  helperAboard = true

  releaseHelper() {
    this.helperAboard = false
    this.conductor.visible = false
  }
  private brakeMaterial: THREE.MeshBasicMaterial
  private brakeLights: THREE.Group
  private route: ReturnType<typeof createLabelTexture>
  private routeMesh: THREE.Mesh
  private puffs: Puff[] = []
  private puffGeometry = new THREE.IcosahedronGeometry(0.35, 0)
  private puffTimer = 0
  private time = 0

  /** The cockpit interior is modelled for a 10 m bus; shorter buses squeeze it lengthways. */
  private interiorScale: number
  private wheelRadius: number

  constructor(lib: ModelLibrary, mats: GameMaterials, fleet: BusFleet, font: string, modelId: BusModelId = 'classic') {
    this.model = getBusModel(modelId)
    this.halfL = this.model.halfL
    this.maxSpeed = this.model.maxSpeed
    this.interiorScale = this.halfL / 5
    this.wheelRadius = this.model.wheelRadius
    const { halfL, boardY } = this.model

    const bodyMesh = new THREE.Mesh(fleet.playerBody(modelId), mats.vertex)
    bodyMesh.castShadow = true
    bodyMesh.receiveShadow = true
    this.body.add(bodyMesh)

    this.route = createLabelTexture(512, 96)
    if (modelId === 'romjan' || modelId === 'mohila') {
      const ctx = this.route.ctx
      ctx.fillStyle = modelId === 'romjan' ? '#144d3a' : '#c94e83'
      ctx.fillRect(0,0,512,96)
      ctx.fillStyle = '#fff'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = '800 76px ' + font
      ctx.fillText(this.model.rearName,256,51)
    } else drawRouteBoard(this.route.ctx, font)
    this.route.texture.needsUpdate = true
    this.routeMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.1, 0.4),
      new THREE.MeshBasicMaterial({ map: this.route.texture }),
    )
    this.routeMesh.position.set(0, boardY, -halfL - (modelId === 'romjan' ? .09 : .04))
    this.routeMesh.rotation.y = Math.PI
    this.body.add(this.routeMesh)
    const livery = fleet.decorate(this.body, modelId, true)

    this.brakeMaterial = new THREE.MeshBasicMaterial({ color: '#5a0d0d' })
    const lightGeo = new THREE.PlaneGeometry(0.32, 0.32)
    this.brakeLights = new THREE.Group()
    for (const x of [-0.95, 0.95]) {
      const light = new THREE.Mesh(lightGeo, this.brakeMaterial)
      light.position.set(x, 1.0, halfL + (modelId === 'romjan' ? .09 : .065))
      this.brakeLights.add(light)
    }
    this.body.add(this.brakeLights)

    this.exterior = [bodyMesh, this.routeMesh, this.brakeLights, ...livery]

    const interiorMesh = new THREE.Mesh(lib.busInterior, mats.vertex)
    this.interior.add(interiorMesh)
    this.banner = createLabelTexture(512, 96)
    drawCockpitBanner(this.banner.ctx, font)
    this.banner.texture.needsUpdate = true
    this.bannerMaterial = new THREE.MeshBasicMaterial({ map: this.banner.texture })
    const bannerGeometry = new THREE.PlaneGeometry(2.3, 0.42)
    const bannerMesh = new THREE.Mesh(bannerGeometry, this.bannerMaterial)
    bannerMesh.position.set(0, 2.79, -4.895)
    this.interior.add(bannerMesh)
    this.interior.add(this.buildSteeringWheel())
    this.interiorGeometries.push(bannerGeometry)
    this.interior.visible = false
    this.interior.scale.z = this.interiorScale
    this.body.add(this.interior)

    this.conductor = new THREE.Mesh(lib.people[0], mats.vertex)
    this.conductor.castShadow = true
    this.conductor.position.set(DOOR_OFFSET.x + 0.05, 0.45, this.model.doorZ)
    this.conductor.rotation.y = Math.PI / 2
    this.body.add(this.conductor)

    this.body.position.y = -CENTER_OF_MASS_Y
    this.suspension.position.y = CENTER_OF_MASS_Y
    this.suspension.add(this.body)
    this.group.add(this.suspension)

    const axle = this.model.axleZ
    for (const [x, z] of [[-1.13, -axle], [1.13, -axle], [-1.13, axle], [1.13, axle]]) {
      const wheel = new THREE.Mesh(fleet.playerWheel(modelId), mats.vertex)
      wheel.castShadow = true
      this.wheels.push(wheel)
      if (z < 0) {
        const pivot = new THREE.Group()
        pivot.position.set(x, this.wheelRadius, z)
        pivot.add(wheel)
        this.frontPivots.push(pivot)
        this.group.add(pivot)
      } else {
        wheel.position.set(x, this.wheelRadius, z)
        this.group.add(wheel)
      }
    }

    for (let i = 0; i < 18; i++) {
      const material = new THREE.MeshLambertMaterial({
        color: '#3a3a3a',
        transparent: true,
        opacity: 0,
        flatShading: true,
        depthWrite: false,
      })
      const mesh = new THREE.Mesh(this.puffGeometry, material)
      mesh.visible = false
      this.effects.add(mesh)
      this.puffs.push({ mesh, material, life: 0, vx: 0, vy: 0, vz: 0 })
    }
  }

  /** Big, nearly flat bus steering wheel with the white fur cover drivers love. */
  private buildSteeringWheel() {
    const { x, y, z, radius } = STEERING_WHEEL
    const pivot = new THREE.Group()
    pivot.position.set(x, y, z)
    // tilt the wheel so it faces up and back towards the driver
    pivot.rotation.x = -0.96
    const material = (color: string) => {
      const m = new THREE.MeshLambertMaterial({ color })
      this.interiorMaterials.push(m)
      return m
    }
    const rimGeo = new THREE.TorusGeometry(radius, 0.04, 8, 28)
    const spokeGeo = new THREE.BoxGeometry(radius * 2, 0.045, 0.025)
    const hubGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.05, 12)
    this.interiorGeometries.push(rimGeo, spokeGeo, hubGeo)
    this.steeringSpin.add(new THREE.Mesh(rimGeo, material('#ebe3d2')))
    const dark = material('#1c1c1c')
    // a full horizontal spoke and a half spoke down to the bottom of the rim
    this.steeringSpin.add(new THREE.Mesh(spokeGeo, dark))
    const lower = new THREE.Mesh(spokeGeo, dark)
    lower.rotation.z = Math.PI / 2
    lower.scale.x = 0.5
    lower.position.y = -radius / 2
    this.steeringSpin.add(lower)
    const hub = new THREE.Mesh(hubGeo, material('#c8102e'))
    hub.rotation.x = Math.PI / 2
    this.steeringSpin.add(hub)
    pivot.add(this.steeringSpin)
    return pivot
  }

  /** Switch between the outside model and the driver's-seat interior. */
  setCockpit(enabled: boolean) {
    for (const part of this.exterior) part.visible = !enabled
    this.interior.visible = enabled
  }

  /** Driver's eye position and a point straight ahead, both in world space. */
  driverView(eye: THREE.Vector3, look: THREE.Vector3) {
    this.body.updateWorldMatrix(true, false)
    const k = this.interiorScale
    eye.set(DRIVER_EYE.x, DRIVER_EYE.y, DRIVER_EYE.z * k)
    this.body.localToWorld(eye)
    look.set(DRIVER_EYE.x - 0.15, DRIVER_EYE.y - 1.5, DRIVER_EYE.z * k - 12)
    this.body.localToWorld(look)
  }

  /** Rotate the bus 180° around (0, zc), matching the world after a U-turn. */
  flip(zc: number) {
    this.x = -this.x
    this.z = 2 * zc - this.z
    this.yaw = normalizeAngle(this.yaw + Math.PI)
    this.impactVx = -this.impactVx
    this.slope = -this.slope
    if (this.bounds) this.bounds = { min: -this.bounds.max, max: -this.bounds.min }
    for (const puff of this.puffs) {
      puff.mesh.position.x = -puff.mesh.position.x
      puff.mesh.position.z = 2 * zc - puff.mesh.position.z
      puff.vx = -puff.vx
      puff.vz = -puff.vz
    }
    this.updateVisuals(0)
  }

  /** World-space sideways velocity, used by traffic to see the bus drifting towards them. */
  get vx() {
    return this.speed * Math.sin(this.yaw) + this.model.axleZ * this.yawRate * Math.cos(this.yaw) + this.impactVx
  }

  get vz() {
    return -this.speed * Math.cos(this.yaw) + this.model.axleZ * this.yawRate * Math.sin(this.yaw)
  }

  get doorX() {
    return this.x + DOOR_OFFSET.x * Math.cos(this.yaw) - this.model.doorZ * Math.sin(this.yaw)
  }

  get doorZ() {
    return this.z + DOOR_OFFSET.x * Math.sin(this.yaw) + this.model.doorZ * Math.cos(this.yaw)
  }

  reset() {
    this.passengerCount = 0
    this.helperAboard = true
    this.conductor.visible = true
    this.junction = null
    this.x = BUS_START_X
    this.speed = 0
    this.prevSpeed = this.accel = 0
    this.braking = this.scraping = false
    this.yaw = 0
    this.yawRate = 0
    this.yawKick = 0
    this.impactVx = 0
    this.steerInput = 0
    this.wheelAngle = 0
    this.throttle = 0
    this.skidding = false
    this.uturnZone = false
    this.y = 0
    this.slope = 0
    this.bounds = null
    this.roll = { value: 0, vel: 0 }
    this.pitch = { value: 0, vel: 0 }
    this.heave = { value: 0, vel: 0 }
  }

  /** Apply a collision impulse: sideways push, change in forward speed and a twist. */
  applyImpulse(dvx: number, dSpeed: number, yawKick: number) {
    this.impactVx += dvx
    this.speed += dSpeed
    this.yawKick += yawKick
    this.roll.vel += dvx * 0.25
    this.pitch.vel += dSpeed * 0.04
    this.heave.vel += Math.abs(dSpeed) * 0.04
  }

  nudge(dx: number, dz: number) {
    this.x += dx
    this.z += dz
    this.constrainCorner()
  }

  private constrainCorner() {
    if (!this.junction) return
    const hit = cornerContact({
      x: this.x, z: this.z, a: this.yaw, hw: BUS_HALF_WIDTH, hl: this.halfL,
    }, this.junction.center)
    if (!hit) return
    const {nx, nz, depth} = hit
    this.x -= nx * (depth + .002)
    this.z -= nz * (depth + .002)
    if (this.impactVx * nx > 0) this.impactVx = 0
    const into = Math.sign(this.speed) * (Math.sin(this.yaw) * nx - Math.cos(this.yaw) * nz)
    if (into <= 0) return
    this.scraping = Math.abs(this.speed) > .6
    // Stop head-on hits, but allow a glancing contact to slide along the kerb.
    if (into > .72) this.speed = 0
    else this.speed *= Math.max(0, 1 - depth * (1 + into))
  }

  roadOffset: (z: number) => number = () => 0
  passengerCount = 0
  private get load() { return Math.min(1, this.passengerCount / 45) }

  stopAtImpact() {
    this.speed = this.impactVx = this.yawKick = this.yawRate = this.throttle = 0
    this.prevSpeed = 0
    this.skidding = false
    this.braking = true
    this.updateVisuals(0)
  }

  syncContact() { this.updateVisuals(0) }

  immobilize() {
    this.speed = this.impactVx = this.yawKick = this.yawRate = this.throttle = 0
    this.braking = this.skidding = false
    this.conductor.visible = false
    this.setCockpit(false)
    this.updateVisuals(0)
  }
  junction: { center: number; garden: boolean; stop: boolean } | null = null

  changeAxis(center: number, dir: number) {
    const x = this.x
    this.x = dir * (this.z - center)
    this.z = center - dir * x
    this.yaw = normalizeAngle(this.yaw - dir * Math.PI / 2)
    this.impactVx = 0
    for (const p of this.puffs) {
      const pos = p.mesh.position
      pos.set(dir * (pos.z-center), pos.y, center-dir*pos.x)
      ;[p.vx,p.vz] = [dir*p.vz,-dir*p.vx]
    }
    this.updateVisuals(0)
  }

  update(dt: number, input: BusInput, enabled: boolean) {
    this.time += dt
    const up = enabled && input.up
    const down = enabled && input.down
    const hard = enabled && input.brake

    if (hard) {
      const decel = (9 - this.load) * dt
      this.speed = Math.abs(this.speed) < decel ? 0 : this.speed - Math.sign(this.speed) * decel
    } else if (up) {
      const accel = this.speed < 0 ? 6 : this.model.accel * .3 / (1 + .35*this.load) * (1 - (this.speed / this.maxSpeed) ** 1.6 * 0.75)
      this.speed += accel * dt
    } else if (down) {
      this.speed = this.speed > 0 ? Math.max(0, this.speed - (5.7 - this.load) * dt) : this.speed - 1.65 * dt
    } else {
      const drag = (.48 + Math.abs(this.speed) * .035) * dt
      this.speed = Math.abs(this.speed) < drag ? 0 : this.speed - Math.sign(this.speed) * drag
    }
    // a loaded bus slows on the climb and runs on down the other side
    const grade = this.slope * Math.cos(this.yaw)
    if (grade !== 0 && !hard) this.speed -= 9.8 * Math.sin(grade) * 0.55 * dt
    this.speed = clamp(this.speed, -5, this.maxSpeed)
    this.throttle = damp(this.throttle, up && !hard ? 1 : 0, 5, dt)
    this.braking = (down && this.speed > 0.3) || (hard && Math.abs(this.speed) > 0.3)
    this.skidding = hard && Math.abs(this.speed) > 4

    const rawAccel = (this.speed - this.prevSpeed) / Math.max(dt, 1e-4)
    this.prevSpeed = this.speed
    this.accel = damp(this.accel, rawAccel, 8, dt)

    // locked wheels barely steer
    const steer = enabled ? (input.right ? 1 : 0) - (input.left ? 1 : 0) : 0
    this.updateSteering(dt, this.skidding ? steer * 0.4 : steer)
    this.integratePosition(dt)
    this.updateSuspension(dt)
    this.updateVisuals(dt)
    this.updateSmoke(dt)
  }

  private updateSteering(dt: number, steerTarget: number) {
    // Rate-limited steering rack. The wheels unwind without aiming the bus
    // down a lane. Limit cornering force as speed and passenger load rise.
    const model = {
      ...coach, wheelbase: this.model.wheelbase,
      grip: (coach.grip-.6*this.load)*(this.skidding ? .45 : 1),
    }
    const rack = steerRack(model,this.speed,this.wheelAngle,steerTarget,dt)
    this.wheelAngle = rack.wheel
    this.steerInput = this.wheelAngle/model.lock
    this.yawRate = rack.yawRate
    this.yaw += this.yawRate * dt
    if (this.yawKick !== 0) {
      this.yaw += this.yawKick * dt
      this.yawKick = damp(this.yawKick, 0, 4, dt)
      if (Math.abs(this.yawKick) < 0.01) this.yawKick = 0
    }
    this.yaw = normalizeAngle(this.yaw)
  }

  get inSquare() {
    return this.junction !== null && Math.abs(this.z - this.junction.center) < 26
  }

  private integratePosition(dt: number) {
    const j = this.junction
    // x is relative to the road. Subtract the bend's displacement so
    // holding a heading travels straight in the rendered world.
    // Advance the rear axle, then recover the body centre. The overhang
    // swings out while the back wheels cut inside the front wheels' arc.
    const before = this.yaw - this.yawRate * dt
    const {dx,dz} = axleMotion(before,this.yaw,this.speed*dt,this.model.axleZ)
    const nextZ = this.z + dz
    this.x += dx + this.impactVx*dt + this.roadOffset(this.z) - this.roadOffset(nextZ)
    this.z = nextZ
    this.impactVx = damp(this.impactVx, 0, 3.5, dt)

    if (j && this.inSquare) {
      const dz = this.z - j.center
      const radius = Math.hypot(this.x, dz)
      this.scraping = false
      if (j.garden && radius < 6.4) {
        const angle = Math.atan2(dz, this.x)
        this.x = 6.4 * Math.cos(angle)
        this.z = j.center + 6.4 * Math.sin(angle)
        this.scraping = true
      }
      if (Math.abs(this.x)>24 && Math.sign(this.x)*Math.sin(this.yaw)<=.55) {
        this.x=Math.sign(this.x)*24
      }
      this.constrainCorner()
      return
    }

    // corners stick out further when the bus is angled
    const sin = Math.abs(Math.sin(this.yaw))
    const cos = Math.abs(Math.cos(this.yaw))
    let minX: number
    let maxX: number
    if (this.bounds) {
      const extra = sin * this.halfL * 0.85
      minX = this.bounds.min + cos * BUS_HALF_WIDTH + extra
      maxX = this.bounds.max - cos * BUS_HALF_WIDTH - extra
      if (minX > maxX) minX = maxX = (minX + maxX) / 2
    } else {
      // Only the outside kerbs constrain the bus. World handles median impacts.
      const ext = sin * this.halfL + cos * BUS_HALF_WIDTH
      minX = -ROAD_HALF_WIDTH + .15 + ext
      maxX = -minX
    }
    this.scraping = false
    if (this.x < minX || this.x > maxX) {
      const wall = this.x < minX ? -1 : 1
      const target = clamp(this.x, minX, maxX)
      // ease out of a big overlap (leaving a U-turn opening) instead of teleporting
      this.x = Math.abs(target - this.x) > 0.5 ? damp(this.x, target, 6, dt) : target
      this.scraping = Math.abs(this.speed) > 2
      if (this.impactVx * wall > 0) this.impactVx *= -0.3
      // Friction slows a scrape without steering the bus.
      this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), 3.5 * dt)
      this.roll.vel += wall * 0.4 * dt * Math.abs(this.speed)
    }
  }

  private updateSuspension(dt: number) {
    const lateralAccel = this.speed * this.yawRate + this.impactVx * 2
    stepSpring(this.roll, clamp(lateralAccel * 0.014, -0.09, 0.09), 55, 6.5, dt)
    stepSpring(this.pitch, clamp(this.accel * 0.0065, -0.1, 0.05), 48, 7, dt)

    // potholes and patched tarmac
    const speed = Math.abs(this.speed)
    if (speed > 1 && Math.random() < dt * (1 + speed * 0.12)) {
      this.heave.vel += rand(-1, 1) * (0.18 + speed * 0.012)
      this.roll.vel += rand(-1, 1) * 0.08
    }
    // a broken stretch of road: the whole bus bangs and rocks, and it scrubs off speed
    if (this.rough && speed > 1.5 && Math.random() < dt * (5 + speed * 0.4)) {
      this.heave.vel += rand(-1, 1) * (0.9 + speed * 0.06)
      this.roll.vel += rand(-1, 1) * (0.35 + speed * 0.02)
      this.pitch.vel += rand(-1, 1) * 0.25
    }
    if (this.rough && speed > 6) this.speed -= Math.sign(this.speed) * dt * speed * 0.35
    stepSpring(this.heave, 0, 90, 9, dt)
  }

  private updateVisuals(dt: number) {
    this.group.position.set(this.x, this.y, this.z)
    this.group.rotation.set(this.slope * Math.cos(this.yaw), -this.yaw, 0, 'YXZ')
    this.suspension.position.y = CENTER_OF_MASS_Y + this.heave.value
    this.suspension.rotation.set(this.pitch.value, 0, this.roll.value)

    // idling diesel shudder
    const idle = Math.max(0, 1 - Math.abs(this.speed) / 4)
    this.body.position.x = Math.sin(this.time * 47) * 0.006 * idle
    this.body.position.y = -CENTER_OF_MASS_Y + Math.sin(this.time * 31) * 0.008 * idle

    const spin = (this.speed * dt) / this.wheelRadius
    for (const wheel of this.wheels) wheel.rotation.x -= spin
    // The inner front tyre follows a tighter arc than the outer tyre.
    const tangent = Math.tan(this.wheelAngle)
    for (const pivot of this.frontPivots) {
      pivot.rotation.y = -Math.atan2(this.model.wheelbase*tangent, this.model.wheelbase-pivot.position.x*tangent)
    }
    this.steeringSpin.rotation.z = -this.steerInput * 2.6

    this.brakeMaterial.color.set(this.braking ? '#ff2a1a' : '#5a0d0d')
    this.conductor.rotation.z = -0.25 - this.roll.value * 2.5 - Math.sin(this.time * 2.2) * 0.06
    this.conductor.rotation.x = this.pitch.value * 2
    this.conductor.position.x = DOOR_OFFSET.x + .05
  }

  private updateSmoke(dt: number) {
    this.puffTimer -= dt
    const hardPull = this.throttle > 0.5 && this.speed < 10
    const rate = hardPull ? 0.035 : 0.06 + (1 - this.throttle) * 0.25
    if (this.puffTimer <= 0 && (this.throttle > 0.2 || Math.random() < 0.02)) {
      this.puffTimer = rate
      const puff = this.puffs.find((p) => p.life <= 0)
      if (puff) {
        const c = Math.cos(this.yaw)
        const s = Math.sin(this.yaw)
        puff.life = PUFF_LIFE
        puff.vx = rand(-0.3, 0.3) + this.vx * 0.2
        puff.vy = rand(0.6, 1.1)
        puff.vz = this.vz * 0.15
        puff.mesh.visible = true
        const tail = this.halfL + 0.2
        puff.mesh.position.set(this.x + 0.8 * c - tail * s, this.y + 0.45, this.z + 0.8 * s + tail * c)
        puff.mesh.scale.setScalar(0.5)
        puff.material.color.set(hardPull ? '#1f1f1f' : '#3a3a3a')
      }
    }
    for (const puff of this.puffs) {
      if (puff.life <= 0) continue
      puff.life -= dt
      const t = 1 - puff.life / PUFF_LIFE
      puff.mesh.position.x += puff.vx * dt
      puff.mesh.position.y += puff.vy * dt
      puff.mesh.position.z += puff.vz * dt
      puff.mesh.scale.setScalar(0.5 + t * 2.2)
      puff.material.opacity = Math.max(0, 0.55 * (1 - t)) * (0.4 + this.throttle * 0.6)
      if (puff.life <= 0) puff.mesh.visible = false
    }
  }

  dispose() {
    this.routeMesh.geometry.dispose()
    ;(this.routeMesh.material as THREE.Material).dispose()
    this.route.texture.dispose()
    this.brakeMaterial.dispose()
    ;(this.brakeLights.children[0] as THREE.Mesh).geometry.dispose()
    this.puffGeometry.dispose()
    for (const puff of this.puffs) puff.material.dispose()
    for (const geo of this.interiorGeometries) geo.dispose()
    for (const material of this.interiorMaterials) material.dispose()
    this.bannerMaterial.dispose()
    this.banner.texture.dispose()
  }
}
