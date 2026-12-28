import * as THREE from 'three'
import { rand } from './constants'
import type { GameMaterials } from './materials'

export type AtmosphereEvent = 'nightFalls' | 'dayBreaks' | 'rainStarts' | 'rainStops'

const DAY_SKY = new THREE.Color('#e6c9a8')
const NIGHT_SKY = new THREE.Color('#202d48')
const RAIN_DAY_SKY = new THREE.Color('#a3a7a8')
const RAIN_NIGHT_SKY = new THREE.Color('#1a253a')

const HEMI_DAY = new THREE.Color('#fff1d6')
const HEMI_NIGHT = new THREE.Color('#a9bcea')
const GROUND_DAY = new THREE.Color('#6b5a45')
const GROUND_NIGHT = new THREE.Color('#74625b')
const SUN_DAY = new THREE.Color('#ffdcaa')
const MOON = new THREE.Color('#aebcff')
const LAMP_DAY = new THREE.Color('#e9e4cf')
const LAMP_NIGHT = new THREE.Color('#ffe3a0')

/** Seconds for dusk or dawn to roll in, and for a shower to build up or ease off. */
const NIGHT_FADE = 14
const RAIN_FADE = 6

const DROPS = 1500
const BOX_X = 34
const BOX_Z = 40
const BOX_Y = 24
const FALL_SPEED = 27
const STREAK = 0.95

const approach = (value: number, target: number, step: number) =>
  value < target ? Math.min(target, value + step) : Math.max(target, value - step)

/**
 * Dhaka weather: long stretches of hazy day, the occasional night drive and the odd
 * monsoon shower. Both change rarely and fade in slowly.
 */
export class Atmosphere {
  readonly rainMesh: THREE.LineSegments
  /** 0 = full day, 1 = full night. */
  night = 0
  /** 0 = dry, 1 = pouring. */
  rain = 0

  private nightTarget = 0
  private rainTarget = 0
  private cycleTimer = 0
  private rainTimer = 0
  private drops = new Float32Array(DROPS * 3)
  private positions: Float32Array
  private rainMaterial = new THREE.LineBasicMaterial({
    color: '#c6d2df',
    transparent: true,
    opacity: 0,
    depthWrite: false,
  })
  private sky = new THREE.Color()
  private wetSky = new THREE.Color()

  constructor(
    private scene: THREE.Scene,
    private fog: THREE.Fog,
    private hemi: THREE.HemisphereLight,
    private sun: THREE.DirectionalLight,
    private mats: GameMaterials,
  ) {
    this.positions = new Float32Array(DROPS * 6)
    for (let i = 0; i < DROPS; i++) {
      this.drops[i * 3] = rand(-BOX_X, BOX_X)
      this.drops[i * 3 + 1] = rand(0, BOX_Y)
      this.drops[i * 3 + 2] = rand(-BOX_Z, BOX_Z)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3))
    this.rainMesh = new THREE.LineSegments(geometry, this.rainMaterial)
    this.rainMesh.frustumCulled = false
    this.rainMesh.visible = false
    this.reset()
  }

  get raining() {
    return this.rain > 0.01
  }

  reset() {
    this.night = 0
    this.nightTarget = 0
    this.rain = 0
    this.rainTarget = 0
    this.cycleTimer = rand(150, 260)
    this.rainTimer = rand(120, 260)
    this.apply()
  }

  update(dt: number, playing: boolean, camera: THREE.Vector3, events: AtmosphereEvent[]) {
    if (playing) {
      this.cycleTimer -= dt
      if (this.cycleTimer <= 0) {
        this.nightTarget = this.nightTarget > 0.5 ? 0 : 1
        // nights are a little shorter than days
        this.cycleTimer = this.nightTarget ? rand(120, 200) : rand(180, 300)
        events.push(this.nightTarget ? 'nightFalls' : 'dayBreaks')
      }
      this.rainTimer -= dt
      if (this.rainTimer <= 0) {
        this.rainTarget = this.rainTarget > 0.5 ? 0 : 1
        this.rainTimer = this.rainTarget ? rand(45, 90) : rand(170, 340)
        events.push(this.rainTarget ? 'rainStarts' : 'rainStops')
      }
    }
    this.night = approach(this.night, this.nightTarget, dt / NIGHT_FADE)
    this.rain = approach(this.rain, this.rainTarget, dt / RAIN_FADE)
    this.apply()
    this.updateRain(dt, camera)
  }

  private apply() {
    const n = this.night
    const r = this.rain
    this.sky.copy(DAY_SKY).lerp(NIGHT_SKY, n)
    this.wetSky.copy(RAIN_DAY_SKY).lerp(RAIN_NIGHT_SKY, n)
    this.sky.lerp(this.wetSky, r * 0.85)
    if (this.scene.background instanceof THREE.Color) this.scene.background.copy(this.sky)
    this.fog.color.copy(this.sky)
    this.fog.near = 55 - 15 * n - 25 * r
    this.fog.far = (230 - 30 * n) * (1 - 0.32 * r)

    this.hemi.intensity = (1.7 - 0.32 * n) * (1 - 0.25 * r)
    this.hemi.color.copy(HEMI_DAY).lerp(HEMI_NIGHT, n)
    this.hemi.groundColor.copy(GROUND_DAY).lerp(GROUND_NIGHT, n)
    this.sun.intensity = (2.4 - 1.65 * n) * (1 - 0.6 * r)
    this.sun.color.copy(SUN_DAY).lerp(MOON, n)

    this.mats.facade.emissiveIntensity = n * .74
    this.mats.signs.emissiveIntensity = n * .98
    this.mats.roadSigns.emissiveIntensity = .15 + n * .55
    this.mats.lamp.color.copy(LAMP_DAY).lerp(LAMP_NIGHT, n)
    this.rainMaterial.opacity = r * (0.5 - 0.15 * n)
  }

  private updateRain(dt: number, camera: THREE.Vector3) {
    const visible = this.rain > 0.01
    this.rainMesh.visible = visible
    if (!visible) return
    const d = this.drops
    const p = this.positions
    const slant = 0.12
    for (let i = 0; i < DROPS; i++) {
      const k = i * 3
      d[k + 1] -= FALL_SPEED * dt
      if (d[k + 1] < 0) d[k + 1] += BOX_Y
      // drops live in world space so the bus drives through them, wrapped into a box around the camera
      let x = d[k] - camera.x
      let z = d[k + 2] - camera.z
      if (x < -BOX_X) d[k] += BOX_X * 2
      else if (x > BOX_X) d[k] -= BOX_X * 2
      if (z < -BOX_Z) d[k + 2] += BOX_Z * 2
      else if (z > BOX_Z) d[k + 2] -= BOX_Z * 2
      x = d[k]
      z = d[k + 2]
      const y = camera.y - 8 + d[k + 1]
      const j = i * 6
      p[j] = x
      p[j + 1] = y
      p[j + 2] = z
      p[j + 3] = x + slant
      p[j + 4] = y + STREAK
      p[j + 5] = z
    }
    const attr = this.rainMesh.geometry.attributes.position as THREE.BufferAttribute
    attr.needsUpdate = true
  }

  dispose() {
    this.rainMesh.geometry.dispose()
    this.rainMaterial.dispose()
  }
}
