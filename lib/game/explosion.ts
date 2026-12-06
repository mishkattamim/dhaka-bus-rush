import * as THREE from 'three'
import { rand } from './constants'

interface Particle {
  mesh: THREE.Mesh
  material: THREE.MeshBasicMaterial | THREE.MeshLambertMaterial
  life: number
  maxLife: number
  vel: THREE.Vector3
  spin: THREE.Vector3
  grow: number
  kind: 'fire' | 'smoke' | 'debris'
}

const FIRE_COLORS = ['#fff1a8', '#ffc23d', '#ff8a1f', '#f2541b']
const DEBRIS_COLORS = ['#1d1d1f', '#3a3a3a', '#c8102e', '#7a5236', '#22303b']

/** Fireball, black smoke, flying wreckage and a flash of light when the train hits the bus. */
export class Explosion {
  readonly group = new THREE.Group()
  private particles: Particle[] = []
  private ball = new THREE.IcosahedronGeometry(1, 1)
  private chunk = new THREE.BoxGeometry(0.5, 0.25, 0.7)
  private ringGeometry = new THREE.RingGeometry(0.8, 1.2, 40)
  private ring: THREE.Mesh
  private ringMaterial: THREE.MeshBasicMaterial
  private light = new THREE.PointLight('#ffb347', 0, 70, 1.6)
  private origin = new THREE.Vector3()
  private time = 0
  private burning = 0
  private emitTimer = 0

  constructor() {
    this.ringMaterial = new THREE.MeshBasicMaterial({
      color: '#ffd27a',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    this.ring = new THREE.Mesh(this.ringGeometry, this.ringMaterial)
    this.ring.rotation.x = -Math.PI / 2
    this.ring.visible = false
    this.group.add(this.ring, this.light)
  }

  get active() {
    return this.burning > 0 || this.particles.length > 0
  }

  start(x: number, z: number) {
    this.clear()
    this.origin.set(x, 1.6, z)
    this.time = 0
    this.burning = 6
    this.light.position.set(x, 4, z)
    this.light.intensity = 260
    this.ring.position.set(x, 0.08, z)
    this.ring.scale.setScalar(1)
    this.ring.visible = true
    this.ringMaterial.opacity = 0.85

    for (let i = 0; i < 26; i++) this.spawnFire(1.6, 9)
    for (let i = 0; i < 14; i++) this.spawnSmoke(1.2)
    for (let i = 0; i < 26; i++) {
      const material = new THREE.MeshLambertMaterial({ color: DEBRIS_COLORS[i % DEBRIS_COLORS.length] })
      const mesh = new THREE.Mesh(this.chunk, material)
      mesh.scale.setScalar(rand(0.5, 1.6))
      mesh.position.copy(this.origin).add(new THREE.Vector3(rand(-1.5, 1.5), rand(0, 1.5), rand(-3, 3)))
      mesh.castShadow = true
      this.add({
        mesh,
        material,
        life: rand(2.5, 4),
        maxLife: 4,
        vel: new THREE.Vector3(rand(-14, 14), rand(7, 18), rand(-14, 14)),
        spin: new THREE.Vector3(rand(-9, 9), rand(-9, 9), rand(-9, 9)),
        grow: 0,
        kind: 'debris',
      })
    }
  }

  private add(p: Particle) {
    this.particles.push(p)
    this.group.add(p.mesh)
  }

  private spawnFire(size: number, speed: number) {
    const material = new THREE.MeshBasicMaterial({
      color: FIRE_COLORS[Math.floor(Math.random() * FIRE_COLORS.length)],
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    const mesh = new THREE.Mesh(this.ball, material)
    mesh.position.copy(this.origin).add(new THREE.Vector3(rand(-1.4, 1.4), rand(-0.6, 1.2), rand(-3.5, 3.5)))
    mesh.scale.setScalar(size * rand(0.6, 1.3))
    const life = rand(0.6, 1.3)
    this.add({
      mesh,
      material,
      life,
      maxLife: life,
      vel: new THREE.Vector3(rand(-1, 1) * speed, rand(0.4, 1) * speed, rand(-1, 1) * speed),
      spin: new THREE.Vector3(),
      grow: rand(2.5, 4.5),
      kind: 'fire',
    })
  }

  private spawnSmoke(size: number) {
    const material = new THREE.MeshLambertMaterial({
      color: Math.random() < 0.5 ? '#1c1a19' : '#3b3633',
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      flatShading: true,
    })
    const mesh = new THREE.Mesh(this.ball, material)
    mesh.position.copy(this.origin).add(new THREE.Vector3(rand(-1.2, 1.2), rand(0, 1.5), rand(-3, 3)))
    mesh.scale.setScalar(size * rand(0.7, 1.2))
    const life = rand(2.5, 4.5)
    this.add({
      mesh,
      material,
      life,
      maxLife: life,
      vel: new THREE.Vector3(rand(-1.2, 1.2), rand(2.5, 4.5), rand(-1.2, 1.2)),
      spin: new THREE.Vector3(),
      grow: rand(0.9, 1.6),
      kind: 'smoke',
    })
  }

  /** Keep the fire centred on the burning wreck as it slides along. */
  follow(x: number, z: number) {
    this.origin.set(x, 1.6, z)
    this.light.position.set(x, 4, z)
  }

  update(dt: number) {
    this.time += dt
    if (this.burning > 0) {
      this.burning -= dt
      this.emitTimer -= dt
      if (this.emitTimer <= 0) {
        this.emitTimer = 0.06
        this.spawnFire(0.9, 2.5)
        if (Math.random() < 0.6) this.spawnSmoke(0.9)
      }
      const flicker = 0.75 + Math.random() * 0.5
      this.light.intensity = Math.max(this.light.intensity * Math.exp(-dt * 3), 40 * flicker)
    } else {
      this.light.intensity = Math.max(0, this.light.intensity - dt * 60)
    }

    if (this.ring.visible) {
      this.ring.scale.addScalar(dt * 34)
      this.ringMaterial.opacity = Math.max(0, this.ringMaterial.opacity - dt * 1.6)
      if (this.ringMaterial.opacity <= 0) this.ring.visible = false
    }

    for (const p of this.particles) {
      p.life -= dt
      const t = 1 - p.life / p.maxLife
      if (p.kind === 'debris') {
        p.vel.y -= 20 * dt
        p.mesh.position.addScaledVector(p.vel, dt)
        if (p.mesh.position.y < 0.15) {
          p.mesh.position.y = 0.15
          p.vel.multiplyScalar(0.4)
          p.vel.y = Math.abs(p.vel.y) * 0.3
          p.spin.multiplyScalar(0.5)
        }
        p.mesh.rotation.x += p.spin.x * dt
        p.mesh.rotation.y += p.spin.y * dt
        p.mesh.rotation.z += p.spin.z * dt
        // wreckage stays on the road until the run is restarted
        p.life = Math.max(p.life, 0.01)
      } else {
        p.vel.multiplyScalar(Math.exp(-dt * (p.kind === 'fire' ? 2.5 : 0.6)))
        p.mesh.position.addScaledVector(p.vel, dt)
        p.mesh.scale.multiplyScalar(1 + p.grow * dt * (p.kind === 'fire' ? 1 - t : 0.5))
        p.material.opacity = p.kind === 'fire' ? Math.max(0, 1 - t * t) : Math.max(0, 0.85 * (1 - t))
      }
    }
    const alive: Particle[] = []
    for (const p of this.particles) {
      if (p.life > 0) {
        alive.push(p)
      } else {
        this.group.remove(p.mesh)
        p.material.dispose()
      }
    }
    this.particles = alive
  }

  clear() {
    for (const p of this.particles) {
      this.group.remove(p.mesh)
      p.material.dispose()
    }
    this.particles = []
    this.burning = 0
    this.light.intensity = 0
    this.ring.visible = false
  }

  dispose() {
    this.clear()
    this.ball.dispose()
    this.chunk.dispose()
    this.ringGeometry.dispose()
    this.ringMaterial.dispose()
    this.light.dispose()
  }
}
