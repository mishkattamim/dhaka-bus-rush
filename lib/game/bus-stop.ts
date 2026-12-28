import * as THREE from 'three'
import { KERB_LANE_X, pick, rand, ROAD_HALF_WIDTH, ROADSIDE_SHIFT, type StopName } from './constants'
import { HALF_PI, PartBuilder } from './geo'
import type { GameMaterials } from './materials'
import type { ModelLibrary } from './models'
import { createLabelTexture, drawStopSign } from './textures'

type RiderState = 'waiting' | 'walking' | 'gone'

interface Rider {
  mesh: THREE.Mesh
  state: RiderState
  phase: number
}

const YELLOW = '#f6b21b'

export class BusStop {
  readonly group = new THREE.Group()
  z = 0
  name: StopName | null = null
  state: 'waiting' | 'boarding' = 'waiting'
  boardedHere = 0

  private riders: Rider[] = []
  // Keep the stop in the same physical bay when the driving axes rotate.
  get side() { return this.group.rotation.y === 0 ? -1 : 1 }

  rotate(center: number, angle: number) {
    const p = this.group.position
    p.z -= center
    p.applyAxisAngle(THREE.Object3D.DEFAULT_UP, angle)
    this.z = p.z += center
    this.group.rotation.y = ((Math.round((this.group.rotation.y+angle)/(Math.PI/2)) + 4) % 4) * Math.PI/2
  }

  get onStreet() {
    return Math.abs(this.group.position.x) < .01 && (this.group.rotation.y === 0 || this.group.rotation.y === Math.PI)
  }

  private structure: THREE.Mesh
  private marker: THREE.Mesh
  private sign: ReturnType<typeof createLabelTexture>
  private signMesh: THREE.Mesh
  private time = 0
  private raining = false

  constructor(
    private lib: ModelLibrary,
    private mats: GameMaterials,
    private font: string,
  ) {
    const S = -ROADSIDE_SHIFT
    const b = new PartBuilder()
    for (const [x, z] of [[-9.3, -2.8], [-9.3, 2.8], [-11, -2.8], [-11, 2.8]]) {
      b.box(0.1, 2.6, 0.1, '#4a4a4a', { x: x + S, y: 1.55, z })
    }
    b.box(2.4, 0.22, 6.5, YELLOW, { x: -10.15 + S, y: 2.8 })
    b.box(2.3, 0.12, 6.4, '#0b6e4f', { x: -10.15 + S, y: 2.96 })
    b.box(0.08, 1.6, 6, '#d9d2c3', { x: -11.0 + S, y: 1.45 })
    b.box(0.5, 0.08, 4, '#7a5236', { x: -10.6 + S, y: 0.75 })
    b.box(0.06, 0.5, 0.06, '#4a4a4a', { x: -10.6 + S, y: 0.5, z: -1.8 })
    b.box(0.06, 0.5, 0.06, '#4a4a4a', { x: -10.6 + S, y: 0.5, z: 1.8 })
    b.box(0.12, 3.4, 0.12, '#555555', { x: -8.5 + S, y: 1.7, z: -6.2 })
    // painted stopping bay over the kerb lane
    const bayInner = KERB_LANE_X + 1.6
    const bayWidth = ROAD_HALF_WIDTH + bayInner
    b.box(bayWidth, 0.02, 0.2, YELLOW, { x: KERB_LANE_X, y: 0.014, z: 6 })
    b.box(bayWidth, 0.02, 0.2, YELLOW, { x: KERB_LANE_X, y: 0.014, z: -6 })
    b.box(0.2, 0.02, 12, YELLOW, { x: bayInner, y: 0.014 })
    for (let i = 0; i < 5; i++) {
      b.box(0.15, 0.02, 2.2, YELLOW, { x: KERB_LANE_X, y: 0.014, z: -4 + i * 2, ry: 0.6 })
    }
    this.structure = new THREE.Mesh(b.build(), mats.vertex)
    this.structure.castShadow = true
    this.structure.receiveShadow = true

    this.sign = createLabelTexture(512, 256)
    this.signMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 1.3),
      new THREE.MeshLambertMaterial({ map: this.sign.texture }),
    )
    this.signMesh.position.set(-8.42 + S, 3.0, -6.2)
    this.signMesh.rotation.y = HALF_PI

    this.marker = new THREE.Mesh(
      new THREE.ConeGeometry(0.55, 1.1, 4),
      new THREE.MeshBasicMaterial({ color: YELLOW }),
    )
    this.marker.rotation.x = Math.PI
    this.marker.position.set(KERB_LANE_X, 5, 0)

    this.group.add(this.structure, this.signMesh, this.marker)
  }

  place(z: number, name: StopName, count: number) {
    this.z = z
    this.name = name
    this.state = 'waiting'
    this.boardedHere = 0
    this.group.position.set(0, 0, z)
    this.group.rotation.y = 0
    drawStopSign(this.sign.ctx, this.font, name.bn, name.en)
    this.sign.texture.needsUpdate = true

    for (const rider of this.riders) this.group.remove(rider.mesh)
    this.riders = Array.from({ length: count }, () => {
      const mesh = new THREE.Mesh(pick(this.lib.people), this.mats.vertex)
      mesh.castShadow = true
      mesh.position.set(-10.1 - ROADSIDE_SHIFT + rand(-0.6, 0.9), 0.25, rand(-2.4, 2.4))
      mesh.rotation.y = rand(0, Math.PI * 2)
      const umbrella = new THREE.Mesh(pick(this.lib.umbrellas), this.mats.vertex)
      umbrella.castShadow = true
      umbrella.visible = this.raining
      umbrella.name = 'umbrella'
      mesh.add(umbrella)
      this.group.add(mesh)
      return { mesh, state: 'waiting' as RiderState, phase: rand(0, 6) }
    })
  }

  /** Open or fold the umbrellas of everyone at the stop. */
  setRain(raining: boolean) {
    if (raining === this.raining) return
    this.raining = raining
    for (const rider of this.riders) {
      const umbrella = rider.mesh.getObjectByName('umbrella')
      if (umbrella) umbrella.visible = raining
    }
  }

  get waiting() {
    return this.riders.filter((r) => r.state === 'waiting').length
  }

  get walking() {
    return this.riders.filter((r) => r.state === 'walking').length
  }

  sendNext() {
    const rider = this.riders.find((r) => r.state === 'waiting')
    if (rider) rider.state = 'walking'
  }

  // A passenger only counts after reaching the door. Interrupted pickups
  // keep their remaining queue instead of crediting everyone at once.
  interrupt() {
    this.state = 'waiting'
    for (const rider of this.riders) if (rider.state === 'walking') {
      rider.state = 'waiting'
      rider.mesh.position.set(-10.1-ROADSIDE_SHIFT, .25, rand(-2.4, 2.4))
    }
  }

  update(dt: number, doorX: number, doorZ: number, onBoard: () => void) {
    this.time += dt
    this.marker.visible = this.waiting > 0
    this.marker.position.y = 5 + Math.sin(this.time * 3) * 0.35
    this.marker.rotation.y += dt * 2

    const localDoorZ = (doorZ - this.z) * -this.side
    doorX *= -this.side
    for (const rider of this.riders) {
      const m = rider.mesh
      if (rider.state === 'waiting') {
        m.position.y = 0.25 + Math.max(0, Math.sin(this.time * 2 + rider.phase)) * 0.04
      } else if (rider.state === 'walking') {
        const dx = doorX - m.position.x
        const dz = localDoorZ - m.position.z
        const dist = Math.hypot(dx, dz)
        if (dist < 0.4) {
          rider.state = 'gone'
          m.visible = false
          this.boardedHere++
          onBoard()
          continue
        }
        const step = Math.min(dist, 4.5 * dt)
        m.position.x += (dx / dist) * step
        m.position.z += (dz / dist) * step
        m.rotation.y = Math.atan2(-dx, -dz)
        const onKerb = m.position.x < -ROAD_HALF_WIDTH
        m.position.y = (onKerb ? 0.25 : 0) + Math.abs(Math.sin(this.time * 14 + rider.phase)) * 0.12
      }
    }
  }

  dispose() {
    this.structure.geometry.dispose()
    this.signMesh.geometry.dispose()
    ;(this.signMesh.material as THREE.Material).dispose()
    this.sign.texture.dispose()
    this.marker.geometry.dispose()
    ;(this.marker.material as THREE.Material).dispose()
  }
}
