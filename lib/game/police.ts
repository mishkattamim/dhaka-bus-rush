import * as THREE from 'three'
import { clamp, damp, MEDIAN_HALF_WIDTH, normalizeAngle, ROAD_HALF_WIDTH } from './constants'
import { POLICE_HALF_L, POLICE_HALF_W, POLICE_LIGHTBAR } from './models'
import { createLabelTexture } from './textures'
import type { BusState } from './traffic'

/** Shared lightbar and "পুলিশ POLICE" door decals for every police pickup in the scene. */
export class PoliceKit {
  private red = new THREE.MeshBasicMaterial({ color: '#ff1f2d' })
  private blue = new THREE.MeshBasicMaterial({ color: '#1f5bff' })
  private lampGeo = new THREE.BoxGeometry(0.62, 0.14, 0.26)
  private baseGeo = new THREE.BoxGeometry(1.5, 0.06, 0.3)
  private baseMat = new THREE.MeshLambertMaterial({ color: '#222222' })
  private decalGeo = new THREE.PlaneGeometry(1.7, 0.34)
  private decalMat: THREE.MeshBasicMaterial
  private label: ReturnType<typeof createLabelTexture>
  private time = 0

  constructor(font: string) {
    this.label = createLabelTexture(512, 104)
    const { ctx } = this.label
    ctx.fillStyle = '#1d3461'
    ctx.fillRect(0, 0, 512, 104)
    ctx.fillStyle = '#ffffff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = `700 60px ${font}`
    ctx.fillText('পুলিশ  POLICE', 256, 56)
    this.label.texture.needsUpdate = true
    this.decalMat = new THREE.MeshBasicMaterial({ map: this.label.texture })
  }

  decorate(root: THREE.Object3D) {
    const bar = new THREE.Group()
    bar.position.set(0, POLICE_LIGHTBAR.y, POLICE_LIGHTBAR.z)
    bar.add(new THREE.Mesh(this.baseGeo, this.baseMat))
    const left = new THREE.Mesh(this.lampGeo, this.red)
    left.position.set(-0.38, 0.09, 0)
    const right = new THREE.Mesh(this.lampGeo, this.blue)
    right.position.set(0.38, 0.09, 0)
    bar.add(left, right)
    root.add(bar)
    for (const side of [-1, 1]) {
      const decal = new THREE.Mesh(this.decalGeo, this.decalMat)
      decal.position.set(side * (POLICE_HALF_W + 0.012), 0.66, -0.5)
      decal.rotation.y = side * (Math.PI / 2)
      root.add(decal)
    }
  }

  /** Alternate red and blue flashes, in sync across every police vehicle. */
  update(dt: number) {
    this.time += dt
    const phase = Math.floor(this.time * 7) % 4
    const redOn = phase === 0 || phase === 1
    this.red.color.set(redOn ? '#ff1f2d' : '#4a0a0e')
    this.blue.color.set(redOn ? '#0c1a4a' : '#2f6bff')
  }

  dispose() {
    for (const thing of [this.red, this.blue, this.lampGeo, this.baseGeo, this.baseMat, this.decalGeo, this.decalMat]) {
      thing.dispose()
    }
    this.label.texture.dispose()
  }
}

/** Patrol pickup chasing the bus. Ignores lanes and shoves traffic out of its way. */
export class PoliceChaser {
  readonly root = new THREE.Group()
  readonly halfW = POLICE_HALF_W
  readonly halfL = POLICE_HALF_L
  active = false
  x = 0
  z = 0
  /** Heading: forward is (sin yaw, -cos yaw), same convention as the bus. */
  yaw = 0
  speed = 0
  private time = 0
  private wobble = 0

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, kit: PoliceKit) {
    const body = new THREE.Mesh(geometry, material)
    body.castShadow = true
    this.root.add(body)
    kit.decorate(this.root)
    this.root.visible = false
  }

  /** Come up from behind the bus, `back` metres away, on the given side of it (-1 left, 1 right). */
  spawn(bus: BusState, side = 1, back = 55) {
    this.active = true
    this.root.visible = true
    const minX = bus.x < 0 ? -ROAD_HALF_WIDTH + 1.2 : MEDIAN_HALF_WIDTH + 1.2
    const maxX = bus.x < 0 ? -MEDIAN_HALF_WIDTH - 1.2 : ROAD_HALF_WIDTH - 1.2
    this.x = clamp(bus.x + side * 3, minX, maxX)
    this.z = bus.z + back
    this.yaw = bus.yaw
    this.speed = Math.max(10, Math.abs(bus.speed))
    this.sync()
  }

  /** Two pickups chasing together shouldn't drive through each other. */
  keepApart(other: PoliceChaser) {
    if (!this.active || !other.active) return
    const dx = other.x - this.x
    const dz = other.z - this.z
    const overlapX = this.halfW * 2 + 0.3 - Math.abs(dx)
    const overlapZ = this.halfL * 2 + 0.3 - Math.abs(dz)
    if (overlapX <= 0 || overlapZ <= 0) return
    if (overlapX < overlapZ) {
      const push = (Math.sign(dx) || 1) * overlapX * 0.5
      this.x -= push
      other.x += push
    } else {
      const push = (Math.sign(dz) || 1) * overlapZ * 0.5
      this.z -= push
      other.z += push
    }
    this.sync()
    other.sync()
  }

  despawn() {
    this.active = false
    this.root.visible = false
  }

  get vx() {
    return this.speed * Math.sin(this.yaw)
  }

  get vz() {
    return -this.speed * Math.cos(this.yaw)
  }

  distanceTo(bus: BusState) {
    return Math.hypot(this.x - bus.x, this.z - bus.z)
  }

  /** Flip with the world when the bus switches carriageways. */
  flip(zc: number) {
    this.x = -this.x
    this.z = 2 * zc - this.z
    this.yaw = normalizeAngle(this.yaw + Math.PI)
    this.sync()
  }

  update(dt: number, bus: BusState, uturnOpen: boolean) {
    if (!this.active) return
    this.time += dt
    let dist = this.distanceTo(bus)

    // never fall hopelessly behind: dispatch sends another unit up the road
    if (dist > 110) {
      this.z = bus.z + 80
      this.x = bus.x
      this.yaw = bus.yaw
      this.speed = Math.max(this.speed, Math.abs(bus.speed))
      dist = this.distanceTo(bus)
    }

    // aim at a point just behind the bus's tail, swinging out to come alongside
    const busFwdX = Math.sin(bus.yaw)
    const busFwdZ = -Math.cos(bus.yaw)
    const tail = bus.halfL + this.halfL - 1.5
    const side = this.x < bus.x ? -1 : 1
    const tx = bus.x - busFwdX * tail + -busFwdZ * side * 1.8
    const tz = bus.z - busFwdZ * tail + busFwdX * side * 1.8
    const desired = Math.atan2(tx - this.x, -(tz - this.z))
    const turnRate = 2.4 * clamp(this.speed / 6, 0.25, 1)
    const err = normalizeAngle(desired - this.yaw)
    this.yaw = normalizeAngle(this.yaw + clamp(err, -turnRate * dt, turnRate * dt))

    // rubber band: flat out when far, match the bus when close
    const busSpeed = Math.abs(bus.speed)
    const maxSpeed = dist > 55 ? 30 : 24.5
    const want = dist > 14 ? maxSpeed : busSpeed + clamp(dist - 5, -4, 6)
    const accel = want > this.speed ? 7.5 : 11
    this.speed += clamp(want - this.speed, -accel * dt, accel * dt)
    this.speed = clamp(this.speed, 0, maxSpeed)

    this.x += this.vx * dt
    this.z += this.vz * dt

    // stay on the bus's carriageway unless the divider is open
    const minX = uturnOpen ? -ROAD_HALF_WIDTH + this.halfW : bus.x < 0 ? -ROAD_HALF_WIDTH + this.halfW : MEDIAN_HALF_WIDTH + this.halfW
    const maxX = uturnOpen ? ROAD_HALF_WIDTH - this.halfW : bus.x < 0 ? -MEDIAN_HALF_WIDTH - this.halfW : ROAD_HALF_WIDTH - this.halfW
    this.x = clamp(this.x, minX, maxX)

    // don't drive through the bus: keep the two bodies apart
    const dx = this.x - bus.x
    const dz = this.z - bus.z
    const minDist = Math.min(bus.halfW + this.halfW, bus.halfL + this.halfL) + 0.2
    const overlapX = bus.halfW + this.halfW + 0.15 - Math.abs(dx)
    const overlapZ = bus.halfL + this.halfL + 0.15 - Math.abs(dz)
    if (overlapX > 0 && overlapZ > 0 && Math.abs(bus.yaw) < 0.6) {
      if (overlapX < overlapZ) this.x += Math.sign(dx || 1) * overlapX
      else {
        this.z += Math.sign(dz || 1) * overlapZ
        this.speed = Math.min(this.speed, busSpeed)
      }
    } else if (Math.hypot(dx, dz) < minDist) {
      const d = Math.hypot(dx, dz) || 1
      this.x = bus.x + (dx / d) * minDist
      this.z = bus.z + (dz / d) * minDist
    }

    this.wobble = damp(this.wobble, clamp(err, -0.4, 0.4) * 0.08, 6, dt)
    this.sync()
  }

  sync() {
    this.root.position.set(this.x, 0, this.z)
    this.root.rotation.set(0, -this.yaw, 0)
    this.root.rotation.z = this.wobble + Math.sin(this.time * 18) * 0.004
  }
}
