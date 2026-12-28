import type * as THREE from 'three'
import { HALF_PI, PartBuilder } from './geo'

const METAL = '#9aa3ab'
const GLASS = '#22303b'
const HEADLIGHT = '#fff4c2'
const TAILLIGHT = '#d62828'

const SKIN_TONES = ['#8a5a3c', '#6f4630', '#a06a45', '#5c3b28']
const SHIRTS = ['#f4f1ea', '#2f5d8a', '#c8102e', '#3a7d44', '#e9c46a', '#6a4c93', '#264653', '#f28482']
const BOTTOMS = ['#2b2d42', '#3d5a80', '#5f0f40', '#386641', '#6c584c', '#1d3557']
const HAIR = ['#15110f', '#2a211c', '#e8e4dc']

export function personGeometry(variant: number): THREE.BufferGeometry {
  const shirt = SHIRTS[variant % SHIRTS.length]
  const bottom = BOTTOMS[(variant * 3) % BOTTOMS.length]
  const skin = SKIN_TONES[variant % SKIN_TONES.length]
  const hair = HAIR[variant % 7 === 0 ? 2 : variant % 2]
  const b = new PartBuilder()
  b.cyl(0.2, 0.27, 0.85, 6, bottom, { y: 0.425 })
  b.box(0.5, 0.62, 0.3, shirt, { y: 1.16 })
  b.box(0.13, 0.52, 0.15, shirt, { x: -0.32, y: 1.14 })
  b.box(0.13, 0.52, 0.15, shirt, { x: 0.32, y: 1.14 })
  b.box(0.11, 0.12, 0.12, skin, { x: -0.32, y: 0.84 })
  b.box(0.11, 0.12, 0.12, skin, { x: 0.32, y: 0.84 })
  b.ico(0.17, skin, { y: 1.63 }, 1)
  if (variant % 5 === 0) {
    // white tupi cap
    b.cyl(0.16, 0.17, 0.12, 8, '#f4f1ea', { y: 1.77 })
  } else {
    b.box(0.3, 0.1, 0.32, hair, { y: 1.77 })
  }
  return b.build().scale(PERSON_SCALE, PERSON_SCALE, PERSON_SCALE)
}

/** Brings the 1.85 m modelled figure down to about 1.68 m, a typical Dhaka adult. */
const PERSON_SCALE = 0.91

export const UMBRELLA_COLORS = ['#1d1d1f', '#1f4e9c', '#c8102e', '#0b6e4f', '#6a4c93', '#f6b21b']

/** A long umbrella held in the right hand, sized to sit over a standing person. */
export function umbrellaGeometry(canopy: string): THREE.BufferGeometry {
  const b = new PartBuilder()
  const x = 0.3
  b.cyl(0.022, 0.022, 1.36, 5, '#2a2a2a', { x, y: 1.44 })
  b.box(0.05, 0.1, 0.12, '#5a3a22', { x, y: 0.78, z: -0.04 })
  b.cone(0.68, 0.32, 8, canopy, { x: x - 0.12, y: 2.2 })
  b.cyl(0.66, 0.68, 0.05, 8, canopy, { x: x - 0.12, y: 2.03 })
  b.cyl(0.015, 0.015, 0.14, 4, '#d8d8d8', { x: x - 0.12, y: 2.42 })
  return b.build()
}

/**
 * A rider sitting down with knees bent and arms reaching forward to the handlebars.
 * The origin is the seat surface, so place it at the saddle height. Front is -z.
 */
export function seatedPersonGeometry(variant: number, reach = 0.6): THREE.BufferGeometry {
  const shirt = SHIRTS[variant % SHIRTS.length]
  const bottom = BOTTOMS[(variant * 3) % BOTTOMS.length]
  const skin = SKIN_TONES[variant % SKIN_TONES.length]
  const hair = HAIR[variant % 7 === 0 ? 2 : variant % 2]
  const b = new PartBuilder()
  b.box(0.46, 0.18, 0.34, bottom, { y: 0.09 })
  for (const x of [-0.12, 0.12]) {
    b.box(0.17, 0.16, 0.46, bottom, { x, y: 0.09, z: -0.3 })
    b.box(0.14, 0.5, 0.14, bottom, { x, y: -0.17, z: -0.5 })
    b.box(0.14, 0.08, 0.24, '#2a2a2a', { x, y: -0.42, z: -0.56 })
  }
  b.box(0.5, 0.55, 0.3, shirt, { y: 0.45, z: -0.02, rx: -0.12 })
  const armZ = -0.2 - 0.25 * Math.cos(reach)
  const armY = 0.55 - 0.25 * Math.sin(reach)
  for (const x of [-0.3, 0.3]) {
    b.box(0.13, 0.13, 0.5, shirt, { x, y: 0.55, z: -0.2, rx: -reach })
    b.box(0.11, 0.11, 0.12, skin, { x, y: armY - 0.12 * Math.sin(reach), z: armZ - 0.1 })
  }
  b.ico(0.17, skin, { y: 0.9, z: -0.08 }, 1)
  if (variant % 5 === 0) b.cyl(0.16, 0.17, 0.12, 8, '#f4f1ea', { y: 1.04, z: -0.08 })
  else b.box(0.3, 0.1, 0.32, hair, { y: 1.04, z: -0.08 })
  return b.build().scale(PERSON_SCALE, PERSON_SCALE, PERSON_SCALE)
}

/** Which person template rides each rickshaw and bike variant, so a thrown-off rider looks the same. */
export const RICKSHAW_RIDERS = [1, 3, 6, 8]
export const BIKE_RIDERS = [5, 7, 9]

function rickshawGeometry(hood: string, accent: string, art: [string, string, string], puller?: THREE.BufferGeometry) {
  const b = new PartBuilder()
  b.wheel(0.36, 0.08, 0, 0.36, -1.05)
  b.wheel(0.4, 0.08, -0.58, 0.4, 0.6)
  b.wheel(0.4, 0.08, 0.58, 0.4, 0.6)
  b.box(1.2, 0.06, 0.06, METAL, { y: 0.4, z: 0.6 })
  b.box(0.07, 0.07, 1.7, METAL, { y: 0.62, z: -0.25 })
  b.box(0.07, 0.62, 0.07, METAL, { y: 0.72, z: -1.05 })
  b.box(0.62, 0.05, 0.05, METAL, { y: 1.05, z: -1.0 })
  b.box(0.25, 0.08, 0.3, '#3a2a1f', { y: 0.95, z: -0.45 })
  b.box(1.1, 0.35, 0.7, accent, { y: 0.78, z: 0.55 })
  b.box(1.0, 0.12, 0.6, '#b3202b', { y: 1.02, z: 0.55 })
  b.box(1.0, 0.55, 0.1, accent, { y: 1.28, z: 0.88 })
  b.box(0.9, 0.05, 0.35, '#5b4636', { y: 0.55, z: 0.05 })
  // folding hood with painted rickshaw-art bands
  b.box(1.15, 0.06, 0.95, hood, { y: 2.05, z: 0.5, rx: -0.12 })
  b.box(0.06, 1.0, 0.9, hood, { x: -0.57, y: 1.55, z: 0.55 })
  b.box(0.06, 1.0, 0.9, hood, { x: 0.57, y: 1.55, z: 0.55 })
  b.box(1.15, 1.05, 0.06, hood, { y: 1.55, z: 0.98 })
  for (const side of [-1, 1]) {
    b.box(0.08, 0.12, 0.92, art[0], { x: side * 0.58, y: 1.25, z: 0.55 })
    b.box(0.08, 0.08, 0.92, art[1], { x: side * 0.58, y: 1.8, z: 0.55 })
  }
  b.box(1.2, 0.09, 0.06, art[1], { y: 2.0, z: 0.03 })
  b.box(0.9, 0.42, 0.04, art[2], { y: 0.78, z: 0.92 })
  b.box(0.5, 0.2, 0.05, art[0], { y: 0.78, z: 0.94 })
  b.box(0.12, 0.12, 0.06, art[1], { x: -0.32, y: 0.78, z: 0.95 })
  b.box(0.12, 0.12, 0.06, art[1], { x: 0.32, y: 0.78, z: 0.95 })
  if (puller) b.addTemplate(puller, { y: 1.0, z: -0.42 })
  return b.build()
}

/**
 * Bajaj RE "CNG" auto-rickshaw: about 2.65 m long, 1.3 m wide and 1.75 m tall,
 * with the green caged body and the driver sitting up front.
 */
function cngGeometry(body: string, driver: THREE.BufferGeometry) {
  const b = new PartBuilder()
  b.wheel(0.24, 0.14, 0, 0.24, -1.0)
  b.wheel(0.24, 0.14, -0.58, 0.24, 0.85)
  b.wheel(0.24, 0.14, 0.58, 0.24, 0.85)
  b.box(1.3, 0.42, 2.5, body, { y: 0.5, z: 0.05 })
  b.box(1.1, 0.75, 0.4, body, { y: 0.85, z: -1.05 })
  b.box(1.0, 0.45, 0.04, GLASS, { y: 1.42, z: -1.08, rx: -0.12 })
  b.box(1.36, 0.07, 2.4, '#18452a', { y: 1.75, z: 0.05 })
  b.box(1.36, 0.12, 2.4, body, { y: 1.68, z: 0.05 })
  for (let i = 0; i < 8; i++) {
    const z = -0.95 + i * 0.3
    b.box(0.04, 0.9, 0.04, '#1a1a1a', { x: -0.66, y: 1.17, z })
    b.box(0.04, 0.9, 0.04, '#1a1a1a', { x: 0.66, y: 1.17, z })
  }
  b.box(0.04, 0.06, 2.2, '#1a1a1a', { x: -0.66, y: 1.17, z: 0.05 })
  b.box(0.04, 0.06, 2.2, '#1a1a1a', { x: 0.66, y: 1.17, z: 0.05 })
  b.box(1.3, 0.95, 0.06, body, { y: 1.18, z: 1.27 })
  b.box(0.8, 0.12, 0.03, '#f6c343', { y: 0.62, z: 1.31 })
  b.box(0.18, 0.1, 0.03, TAILLIGHT, { x: -0.5, y: 0.55, z: 1.31 })
  b.box(0.18, 0.1, 0.03, TAILLIGHT, { x: 0.5, y: 0.55, z: 1.31 })
  b.box(0.22, 0.14, 0.04, HEADLIGHT, { y: 0.95, z: -1.27 })
  // passenger bench at the back
  b.box(1.1, 0.25, 0.55, '#2a2a2a', { y: 0.84, z: 0.75 })
  b.box(1.1, 0.5, 0.08, '#2a2a2a', { y: 1.12, z: 1.05 })
  b.addTemplate(driver, { y: 0.6, z: -0.35 })
  return b.build()
}

/** Toyota Axio / Allion style sedan, the car Dhaka is full of: 4.4 m × 1.7 m × 1.46 m. */
function carGeometry(body: string) {
  const b = new PartBuilder()
  b.box(1.7, 0.5, 4.4, body, { y: 0.58 })
  b.box(1.54, 0.5, 2.15, body, { y: 1.08, z: 0.2 })
  b.box(1.56, 0.34, 2.17, GLASS, { y: 1.1, z: 0.2 })
  b.box(1.5, 0.05, 1.9, body, { y: 1.36, z: 0.25 })
  b.box(1.74, 0.18, 0.16, '#2b2b2b', { y: 0.42, z: -2.21 })
  b.box(1.74, 0.18, 0.16, '#2b2b2b', { y: 0.42, z: 2.21 })
  b.box(0.36, 0.13, 0.04, HEADLIGHT, { x: -0.56, y: 0.68, z: -2.21 })
  b.box(0.36, 0.13, 0.04, HEADLIGHT, { x: 0.56, y: 0.68, z: -2.21 })
  b.box(0.32, 0.13, 0.04, TAILLIGHT, { x: -0.58, y: 0.7, z: 2.21 })
  b.box(0.32, 0.13, 0.04, TAILLIGHT, { x: 0.58, y: 0.7, z: 2.21 })
  b.wheel(0.31, 0.2, -0.76, 0.31, -1.35)
  b.wheel(0.31, 0.2, 0.76, 0.31, -1.35)
  b.wheel(0.31, 0.2, -0.76, 0.31, 1.35)
  b.wheel(0.31, 0.2, 0.76, 0.31, 1.35)
  return b.build()
}

/** Bangladesh Police officer: navy uniform, beret-style cap and a black belt. */
function policeOfficerGeometry(skin: string) {
  const b = new PartBuilder()
  const uniform = '#26375a'
  const trousers = '#1b2740'
  b.cyl(0.2, 0.27, 0.85, 6, trousers, { y: 0.425 })
  b.box(0.5, 0.62, 0.3, uniform, { y: 1.16 })
  b.box(0.52, 0.07, 0.32, '#111111', { y: 0.88 })
  b.box(0.13, 0.52, 0.15, uniform, { x: -0.32, y: 1.14 })
  b.box(0.13, 0.52, 0.15, uniform, { x: 0.32, y: 1.14 })
  b.box(0.11, 0.12, 0.12, skin, { x: -0.32, y: 0.84 })
  b.box(0.11, 0.12, 0.12, skin, { x: 0.32, y: 0.84 })
  b.box(0.1, 0.06, 0.02, '#c9a227', { x: 0.14, y: 1.32, z: -0.16 })
  b.ico(0.17, skin, { y: 1.63 }, 1)
  b.cyl(0.19, 0.19, 0.1, 8, '#1b2740', { y: 1.78 })
  b.box(0.3, 0.03, 0.14, '#111111', { y: 1.74, z: -0.18 })
  b.box(0.08, 0.06, 0.02, '#c9a227', { y: 1.8, z: -0.19 })
  return b.build().scale(PERSON_SCALE, PERSON_SCALE, PERSON_SCALE)
}

export const POLICE_HALF_W = 0.95
export const POLICE_HALF_L = 2.55
/** Lightbar position on the cab roof, in the pickup's local frame. */
export const POLICE_LIGHTBAR = { y: 1.83, z: -0.55 }

/**
 * The double-cab pickup Dhaka Metropolitan Police patrols in: navy blue with a white band,
 * an open bed with a bench of officers, push bar on the front and a roof lightbar.
 */
function policePickupGeometry(officers: THREE.BufferGeometry[]) {
  const b = new PartBuilder()
  const navy = '#1d3461'
  const white = '#f4f6f8'
  b.box(1.9, 0.6, 5.0, navy, { y: 0.68 })
  b.box(1.92, 0.16, 5.02, white, { y: 0.86 })
  b.box(1.92, 0.06, 5.02, '#c8102e', { y: 0.76 })
  // double cab
  b.box(1.78, 0.78, 2.3, navy, { y: 1.37, z: -0.55 })
  b.box(1.8, 0.44, 2.1, GLASS, { y: 1.42, z: -0.55 })
  b.box(1.7, 0.4, 0.06, GLASS, { y: 1.42, z: -1.72, rx: -0.35 })
  b.box(1.8, 0.06, 2.32, white, { y: 1.77, z: -0.55 })
  b.box(1.82, 0.12, 1.0, navy, { y: 1.02, z: -2.0 })
  // open load bed with a bench for the officers
  b.box(0.08, 0.38, 1.9, navy, { x: -0.91, y: 1.16, z: 1.55 })
  b.box(0.08, 0.38, 1.9, navy, { x: 0.91, y: 1.16, z: 1.55 })
  b.box(1.9, 0.38, 0.08, navy, { y: 1.16, z: 2.48 })
  b.box(1.76, 0.04, 1.86, '#2a2a2a', { y: 0.99, z: 1.55 })
  b.box(0.3, 0.1, 1.7, '#3a3a3a', { y: 1.2, z: 1.55 })
  // roll bar behind the cab
  b.box(0.06, 0.6, 0.06, '#bfc5ca', { x: -0.85, y: 1.6, z: 0.62 })
  b.box(0.06, 0.6, 0.06, '#bfc5ca', { x: 0.85, y: 1.6, z: 0.62 })
  b.box(1.76, 0.06, 0.06, '#bfc5ca', { y: 1.9, z: 0.62 })
  // push bar and lights
  b.box(1.5, 0.08, 0.08, '#1a1a1a', { y: 0.95, z: -2.62 })
  b.box(0.08, 0.5, 0.08, '#1a1a1a', { x: -0.55, y: 0.75, z: -2.62 })
  b.box(0.08, 0.5, 0.08, '#1a1a1a', { x: 0.55, y: 0.75, z: -2.62 })
  b.box(1.95, 0.22, 0.16, '#2b2b2b', { y: 0.48, z: -2.56 })
  b.box(1.95, 0.22, 0.16, '#2b2b2b', { y: 0.48, z: 2.56 })
  b.box(0.36, 0.16, 0.04, HEADLIGHT, { x: -0.62, y: 0.82, z: -2.51 })
  b.box(0.36, 0.16, 0.04, HEADLIGHT, { x: 0.62, y: 0.82, z: -2.51 })
  b.box(0.2, 0.3, 0.04, TAILLIGHT, { x: -0.8, y: 1.05, z: 2.53 })
  b.box(0.2, 0.3, 0.04, TAILLIGHT, { x: 0.8, y: 1.05, z: 2.53 })
  b.wheel(0.4, 0.28, -0.88, 0.4, -1.6)
  b.wheel(0.4, 0.28, 0.88, 0.4, -1.6)
  b.wheel(0.4, 0.28, -0.88, 0.4, 1.6)
  b.wheel(0.4, 0.28, 0.88, 0.4, 1.6)
  // officers sit on the bench facing outwards
  b.addTemplate(officers[0], { x: -0.3, y: 0.62, z: 1.15, ry: HALF_PI, sy: 0.82 })
  b.addTemplate(officers[1], { x: 0.3, y: 0.62, z: 1.95, ry: -HALF_PI, sy: 0.82 })
  b.addTemplate(officers[2], { x: 0.3, y: 0.62, z: 1.1, ry: -HALF_PI, sy: 0.82 })
  return b.build()
}

function bikeGeometry(body: string, helmet: string, rider?: THREE.BufferGeometry) {
  const b = new PartBuilder()
  b.wheel(0.32, 0.1, 0, 0.32, -0.65)
  b.wheel(0.32, 0.1, 0, 0.32, 0.65)
  b.box(0.28, 0.32, 0.9, body, { y: 0.62, z: -0.05 })
  b.box(0.26, 0.1, 0.6, '#1a1a1a', { y: 0.82, z: 0.28 })
  b.box(0.06, 0.55, 0.06, METAL, { y: 0.72, z: -0.62, rx: 0.3 })
  b.box(0.62, 0.04, 0.04, '#222222', { y: 1.0, z: -0.52 })
  b.box(0.16, 0.12, 0.06, HEADLIGHT, { y: 0.92, z: -0.72 })
  b.box(0.12, 0.08, 0.05, TAILLIGHT, { y: 0.8, z: 0.62 })
  if (rider) {
    b.addTemplate(rider, { y: 0.8, z: 0.22 })
    b.ico(0.2, helmet, { y: 0.8 + 0.92 * 0.91, z: 0.15 }, 1)
  } else {
    // the helmet rolled off next to the fallen bike
    b.ico(0.21, helmet, { x: 0.45, y: 0.21, z: 0.5 }, 1)
  }
  return b.build()
}

export function busBodyGeometry(main: string, stripe: string, trim: string, withWheels: boolean) {
  const b = new PartBuilder()
  const cream = '#efe6cf'
  b.box(2.5, 1.1, 10, main, { y: 0.95 })
  b.box(2.52, 0.16, 10.02, stripe, { y: 1.45 })
  b.box(2.5, 1.4, 10, cream, { y: 2.2 })
  b.box(2.54, 0.75, 8.4, '#1e2b36', { y: 2.25, z: 0.5 })
  for (let i = 0; i < 8; i++) {
    b.box(2.56, 0.75, 0.12, cream, { y: 2.25, z: -3.4 + i * 1.15 })
  }
  b.box(2.3, 0.95, 0.06, '#2a3a48', { y: 2.05, z: -5.01 })
  b.box(2.52, 0.14, 10.02, trim, { y: 2.9 })
  b.box(2.4, 0.14, 9.8, '#d9d3c4', { y: 3.0 })
  b.box(2.6, 0.35, 0.3, '#2b2b2b', { y: 0.55, z: -5.1 })
  b.box(2.6, 0.35, 0.3, '#2b2b2b', { y: 0.55, z: 5.1 })
  b.box(1.0, 0.35, 0.05, '#2b2b2b', { y: 1.0, z: -5.02 })
  b.box(0.4, 0.25, 0.06, HEADLIGHT, { x: -0.85, y: 0.95, z: -5.03 })
  b.box(0.4, 0.25, 0.06, HEADLIGHT, { x: 0.85, y: 0.95, z: -5.03 })
  b.box(2.0, 0.6, 0.05, GLASS, { y: 2.3, z: 5.01 })
  b.box(0.3, 0.3, 0.05, TAILLIGHT, { x: -0.95, y: 1.0, z: 5.03 })
  b.box(0.3, 0.3, 0.05, TAILLIGHT, { x: 0.95, y: 1.0, z: 5.03 })
  // kerb-side door, near the front on the left
  b.box(0.06, 2.1, 1.0, '#202020', { x: -1.27, y: 1.45, z: -3.95 })
  // dents and rust patches every Dhaka bus earns
  b.box(2.53, 0.3, 0.7, '#7a2e1e', { y: 0.8, z: 2.2 })
  b.box(2.53, 0.22, 0.5, '#8c8c8c', { y: 1.1, z: -1.4 })
  b.box(2.53, 0.18, 0.9, '#5c4a3a', { y: 0.6, z: 3.9 })
  // roof rack with luggage
  b.box(1.8, 0.08, 3, '#4a4a4a', { y: 3.12, z: 1 })
  b.box(0.8, 0.45, 0.9, '#7a5c3a', { x: -0.4, y: 3.38, z: 0.5 })
  b.box(0.6, 0.35, 0.7, '#2f5d8a', { x: 0.45, y: 3.33, z: 1.6 })
  b.box(0.5, 0.3, 0.5, '#c8102e', { x: 0.3, y: 3.31, z: 0.2 })
  b.box(0.4, 0.05, 0.05, '#222222', { x: -1.4, y: 2.3, z: -4.9 })
  b.box(0.06, 0.32, 0.16, '#222222', { x: -1.62, y: 2.2, z: -4.9 })
  b.box(0.4, 0.05, 0.05, '#222222', { x: 1.4, y: 2.3, z: -4.9 })
  b.box(0.06, 0.32, 0.16, '#222222', { x: 1.62, y: 2.2, z: -4.9 })
  if (withWheels) {
    b.wheel(0.55, 0.4, -1.15, 0.55, -3.3)
    b.wheel(0.55, 0.4, 1.15, 0.55, -3.3)
    b.wheel(0.55, 0.4, -1.15, 0.55, 3.3)
    b.wheel(0.55, 0.4, 1.15, 0.55, 3.3)
  }
  return b.build()
}

/** Driver sits on the right in Bangladesh. Positions are in the bus body's local frame (front is -z). */
export const DRIVER_EYE = { x: 0.66, y: 2.14, z: -4.02 }
/** Sits low and forward so only the top of the rim shows at the bottom of the driver's view. */
export const STEERING_WHEEL = { x: 0.66, y: 1.6, z: -4.5, radius: 0.25 }

/**
 * Inside of a Dhaka local bus: maroon velvet dashboard with gold fringe, a jute-covered
 * engine hump beside the driver, red rexine benches, chrome grab rails and tube lights.
 */
export function busInteriorGeometry(people: THREE.BufferGeometry[]) {
  const b = new PartBuilder()
  const wall = '#d8c9a3'
  const trim = '#0b6e4f'
  const chrome = '#b9c0c6'
  const seatRed = '#8b1e2d'

  b.box(2.4, 0.08, 9.8, '#3d3a36', { y: 0.72 })
  for (let z = -4.4; z < 4.8; z += 0.45) b.box(0.6, 0.02, 0.06, '#2a2724', { y: 0.77, z })

  // side walls under the windows; the left wall leaves the front door open
  b.box(0.06, 1.15, 9.8, wall, { x: 1.2, y: 1.32 })
  b.box(0.06, 1.15, 8.35, wall, { x: -1.2, y: 1.32, z: 0.725 })
  b.box(0.06, 1.15, 0.5, wall, { x: -1.2, y: 1.32, z: -4.7 })
  b.box(0.08, 0.1, 9.8, trim, { x: 1.18, y: 1.9 })
  b.box(0.08, 0.1, 8.35, trim, { x: -1.18, y: 1.9, z: 0.725 })
  for (let i = 0; i < 8; i++) {
    const z = -3.4 + i * 1.15
    b.box(0.1, 0.8, 0.14, '#cfc4a8', { x: 1.19, y: 2.28, z })
    if (i > 0) b.box(0.1, 0.8, 0.14, '#cfc4a8', { x: -1.19, y: 2.28, z })
  }
  b.box(0.1, 0.8, 0.14, '#cfc4a8', { x: -1.19, y: 2.28, z: -4.5 })
  b.box(0.06, 0.32, 9.8, wall, { x: 1.2, y: 2.84 })
  b.box(0.06, 0.32, 9.8, wall, { x: -1.2, y: 2.84 })
  b.box(2.46, 0.06, 9.8, '#ece4cf', { y: 3.0 })
  b.box(2.4, 2.3, 0.06, wall, { y: 1.85, z: 4.92 })

  for (const z of [-2.6, 0, 2.6]) b.box(0.1, 0.05, 1.2, '#fffbe0', { y: 2.96, z })
  for (const x of [-0.5, 0.5]) {
    b.cyl(0.025, 0.025, 8.2, 6, chrome, { x, y: 2.74, z: 0.6, rx: HALF_PI })
    for (let z = -2.8; z < 4.4; z += 0.9) {
      b.box(0.02, 0.2, 0.02, chrome, { x, y: 2.63, z })
      b.box(0.1, 0.08, 0.02, '#c8102e', { x, y: 2.5, z })
    }
  }

  // windscreen frame, split by a centre bar
  b.box(2.4, 0.85, 0.06, '#2a2522', { y: 1.15, z: -4.97 })
  b.box(0.07, 0.98, 0.07, '#1a1a1a', { y: 2.06, z: -4.96 })
  b.box(0.14, 1.0, 0.14, '#cfc4a8', { x: 1.17, y: 2.06, z: -4.94 })
  b.box(0.14, 1.0, 0.14, '#cfc4a8', { x: -1.17, y: 2.06, z: -4.94 })
  b.box(2.4, 0.44, 0.08, trim, { y: 2.79, z: -4.94 })
  // jhalar fringe hanging along the top of the windscreen
  for (let i = 0; i < 46; i++) {
    const x = -1.12 + i * 0.05
    b.box(0.03, 0.1 + (i % 3) * 0.03, 0.015, ['#f6b21b', '#c8102e', '#e2136e', '#2a9d8f'][i % 4], {
      x,
      y: 2.52 - (i % 3) * 0.015,
      z: -4.885,
    })
  }

  // dashboard with maroon velvet cover and gold tassels
  b.box(2.4, 0.32, 0.45, '#2b2623', { y: 1.44, z: -4.74 })
  b.box(2.42, 0.04, 0.48, '#7a1020', { y: 1.62, z: -4.74 })
  for (let i = 0; i < 40; i++) {
    b.box(0.03, 0.09, 0.02, i % 2 ? '#f6b21b' : '#c8102e', { x: -1.17 + i * 0.06, y: 1.56, z: -4.505 })
  }
  // plastic flower garland and a little desk fan on the dash
  for (let i = 0; i < 7; i++) {
    b.ico(0.045, ['#e2136e', '#f6b21b', '#f4f1ea'][i % 3], { x: -1.0 + i * 0.12, y: 1.67, z: -4.8 + (i % 2) * 0.06 })
  }
  b.cyl(0.06, 0.08, 0.05, 8, '#f4f1ea', { x: -0.35, y: 1.665, z: -4.78 })
  b.cyl(0.015, 0.015, 0.14, 4, '#f4f1ea', { x: -0.35, y: 1.75, z: -4.78 })
  b.cyl(0.12, 0.12, 0.03, 10, '#4aa3df', { x: -0.35, y: 1.86, z: -4.76, rx: HALF_PI })
  // steering column and speedometer housing
  b.cyl(0.04, 0.05, 0.55, 6, '#1a1a1a', { x: STEERING_WHEEL.x, y: STEERING_WHEEL.y - 0.2, z: STEERING_WHEEL.z - 0.12, rx: -0.6 })
  b.box(0.36, 0.14, 0.12, '#151515', { x: STEERING_WHEEL.x, y: 1.6, z: -4.66 })

  // rear-view mirror with a hanging charm
  b.box(0.02, 0.12, 0.02, '#222222', { x: 0.2, y: 2.52, z: -4.82 })
  b.box(0.38, 0.12, 0.04, '#222222', { x: 0.2, y: 2.42, z: -4.82 })
  b.box(0.34, 0.09, 0.01, '#8fa7b5', { x: 0.2, y: 2.42, z: -4.795 })
  for (let i = 0; i < 6; i++) b.ico(0.018, i % 2 ? '#f6b21b' : '#c8102e', { x: 0.2, y: 2.34 - i * 0.04, z: -4.8 })
  b.ico(0.04, '#e2136e', { x: 0.2, y: 2.08, z: -4.8 })

  // jute-covered engine hump next to the driver, with the gear lever
  b.box(0.75, 0.5, 1.1, '#5b4a36', { x: 0.0, y: 1.0, z: -4.2 })
  b.box(0.77, 0.04, 1.12, '#a08a5a', { x: 0.0, y: 1.27, z: -4.2 })
  b.cyl(0.018, 0.018, 0.55, 5, '#6d6d6d', { x: 0.28, y: 1.52, z: -3.92, rx: -0.35 })
  b.ico(0.055, '#111111', { x: 0.28, y: 1.79, z: -3.83 }, 1)

  // driver's seat
  b.box(0.55, 0.12, 0.5, '#2f4f3a', { x: DRIVER_EYE.x, y: 1.2, z: -3.5 })
  b.box(0.55, 0.75, 0.1, '#2f4f3a', { x: DRIVER_EYE.x, y: 1.62, z: -3.22 })

  // side mirror arms, seen through the side windows
  for (const s of [-1, 1]) {
    b.box(0.4, 0.05, 0.05, '#222222', { x: s * 1.4, y: 2.3, z: -4.9 })
    b.box(0.06, 0.32, 0.16, '#222222', { x: s * 1.62, y: 2.2, z: -4.9 })
  }

  // red rexine benches, ladies' seats up front on the door side
  for (let z = -2.6; z < 4.4; z += 0.85) {
    for (const x of [-0.72, 0.72]) {
      b.box(0.85, 0.1, 0.42, seatRed, { x, y: 1.18, z })
      b.box(0.85, 0.55, 0.08, seatRed, { x, y: 1.5, z: z + 0.22 })
      b.cyl(0.02, 0.02, 0.85, 5, chrome, { x, y: 1.8, z: z + 0.22, rz: HALF_PI })
    }
  }
  const seated: [number, number, number][] = [[-0.92, -2.6, 0], [0.5, -1.75, 3], [-0.5, -0.9, 6], [0.92, 0.8, 8], [-0.9, 1.65, 4]]
  for (const [x, z, p] of seated) {
    b.addTemplate(people[p], { x, y: 0.62, z: z - 0.05, sy: 0.82 })
  }
  b.addTemplate(people[7], { x: -0.35, y: 0.76, z: -3.1, ry: HALF_PI * 0.6 })
  b.addTemplate(people[2], { x: 0.05, y: 0.76, z: -1.2, ry: Math.PI })
  return b.build()
}

export function wheelGeometry(r: number, width: number) {
  return new PartBuilder().wheel(r, width, 0, 0, 0).build()
}

function treeGeometry() {
  const b = new PartBuilder()
  b.cyl(0.15, 0.22, 2.6, 6, '#6b4a32', { y: 1.3 })
  b.ico(1.3, '#3f7d3a', { y: 3.3 })
  b.ico(0.9, '#4f9445', { x: 0.5, y: 4.0, z: 0.3 })
  b.ico(0.8, '#356b31', { x: -0.6, y: 3.6, z: -0.4 })
  return b.build()
}

/** Stall templates face +x (towards the road when placed on the left kerb). */
function teaStallGeometry(people: THREE.BufferGeometry[]) {
  const b = new PartBuilder()
  b.box(1.4, 1.0, 2.0, '#7a5236', { y: 0.5 })
  b.box(1.5, 0.06, 2.1, '#a77b52', { y: 1.03 })
  for (const [x, z] of [[-0.65, -0.95], [-0.65, 0.95], [0.65, -0.95], [0.65, 0.95]]) {
    b.box(0.08, 1.5, 0.08, '#5a3d28', { x, y: 1.8, z })
  }
  b.box(3.35, 0.06, 2.5, '#9aa1a6', { x: .32, y: 2.58, rz: -0.1 })
  b.cyl(0.2, 0.2, 0.15, 8, '#333333', { x: 0.3, y: 1.13, z: -0.5 })
  b.cyl(0.13, 0.18, 0.28, 8, '#c9a227', { x: 0.3, y: 1.35, z: -0.5 })
  b.cyl(0.03, 0.03, 0.16, 4, '#c9a227', { x: 0.47, y: 1.4, z: -0.5, rz: -0.9 })
  for (let i = 0; i < 4; i++) {
    b.cyl(0.1, 0.1, 0.26, 6, '#d9e4e8', { x: -0.3, y: 1.19, z: -0.25 + i * 0.32 })
    b.cyl(0.1, 0.1, 0.05, 6, '#c8102e', { x: -0.3, y: 1.34, z: -0.25 + i * 0.32 })
  }
  b.box(0.14, 0.42, 0.26, '#e5c33a', { x: 0.6, y: 2.05, z: 0.6 })
  b.box(0.12, 0.3, 0.22, '#d4a92a', { x: 0.6, y: 2.0, z: 0.3 })
  b.box(0.42, 0.08, 1.8, '#6b4a32', { x: 1.45, y: 0.45 })
  b.box(0.08, 0.42, 0.08, '#5a3d28', { x: 1.45, y: 0.21, z: -0.8 })
  b.box(0.08, 0.42, 0.08, '#5a3d28', { x: 1.45, y: 0.21, z: 0.8 })
  b.addTemplate(people[0], { x: -0.95, ry: HALF_PI })
  b.addTemplate(people[1], { x: 1.55, y: -0.35, z: 0.45, ry: -HALF_PI })
  return b.build()
}

function fruitCartGeometry(vendor: THREE.BufferGeometry) {
  const b = new PartBuilder()
  b.box(1.2, 0.08, 2.2, '#7a5236', { y: 0.72 })
  b.box(1.24, 0.18, 0.06, '#5a3d28', { y: 0.82, z: -1.1 })
  b.box(1.24, 0.18, 0.06, '#5a3d28', { y: 0.82, z: 1.1 })
  b.wheel(0.35, 0.06, -0.64, 0.35, 0.4)
  b.wheel(0.35, 0.06, 0.64, 0.35, 0.4)
  b.box(0.06, 0.6, 0.06, '#5a3d28', { y: 0.4, z: -0.9 })
  const fruit = ['#f08a24', '#7cb342', '#c62828', '#f2c230']
  for (let i = 0; i < 20; i++) {
    const color = fruit[i % fruit.length]
    const row = Math.floor(i / 5)
    b.ico(0.14, color, { x: -0.4 + (i % 5) * 0.2, y: 0.86 + (row % 2) * 0.12, z: -0.8 + row * 0.42 })
  }
  b.cyl(0.03, 0.03, 1.7, 5, '#dddddd', { y: 1.6 })
  b.cone(1.32, 0.5, 8, '#d62828', { x: -.2, y: 2.55 })
  b.cone(1.34, 0.12, 8, '#f6b21b', { x: -.2, y: 2.3 })
  b.addTemplate(vendor, { x: -0.95, ry: HALF_PI })
  return b.build()
}

function jhalmuriGeometry(vendor: THREE.BufferGeometry) {
  const b = new PartBuilder()
  b.box(0.06, 0.8, 0.06, '#5a3d28', { x: -0.25, y: 0.4, z: -0.25 })
  b.box(0.06, 0.8, 0.06, '#5a3d28', { x: 0.25, y: 0.4, z: -0.25 })
  b.box(0.06, 0.8, 0.06, '#5a3d28', { x: -0.25, y: 0.4, z: 0.25 })
  b.box(0.06, 0.8, 0.06, '#5a3d28', { x: 0.25, y: 0.4, z: 0.25 })
  b.cyl(0.38, 0.32, 0.4, 8, '#c0c4c8', { y: 1.0 })
  b.cyl(0.39, 0.39, 0.05, 8, '#c8102e', { y: 1.2 })
  for (let i = 0; i < 4; i++) {
    b.cone(0.06, 0.2, 5, '#f4f1ea', { x: -0.15 + i * 0.1, y: 1.35, z: 0.1, rx: Math.PI })
  }
  b.cyl(.035, .035, 2.4, 6, '#696863', { x: -.32, y: 1.2, z: -.31 })
  b.cone(1.02, .35, 8, '#168474', { x: -.32, y: 2.38, z: -.15 })
  b.addTemplate(vendor, { x: -0.6, ry: HALF_PI })
  return b.build()
}

export interface ModelLibrary {
  rickshaws: THREE.BufferGeometry[]
  rickshawsEmpty: THREE.BufferGeometry[]
  cngs: THREE.BufferGeometry[]
  cars: THREE.BufferGeometry[]
  bikes: THREE.BufferGeometry[]
  bikesEmpty: THREE.BufferGeometry[]
  busInterior: THREE.BufferGeometry
  police: THREE.BufferGeometry[]
  people: THREE.BufferGeometry[]
  umbrellas: THREE.BufferGeometry[]
  tree: THREE.BufferGeometry
  teaStall: THREE.BufferGeometry
  fruitCart: THREE.BufferGeometry
  jhalmuri: THREE.BufferGeometry
  dispose: () => void
}

export function createModelLibrary(): ModelLibrary {
  const people = Array.from({ length: 10 }, (_, i) => personGeometry(i))
  const officers = ['#8a5a3c', '#6f4630', '#a06a45'].map(policeOfficerGeometry)
  const police = policePickupGeometry(officers)
  for (const officer of officers) officer.dispose()
  const rickshawLooks: [string, string, [string, string, string]][] = [
    ['#1d3557', '#e63946', ['#f6b21b', '#2a9d8f', '#e63946']],
    ['#2b2b2e', '#2a9d8f', ['#e63946', '#f6b21b', '#1f4e9c']],
    ['#7a1020', '#f6b21b', ['#2a9d8f', '#f4f1ea', '#6a4c93']],
    ['#0b6e4f', '#e76f51', ['#f6b21b', '#e63946', '#1d3557']],
  ]
  const bikeLooks: [string, string][] = [
    ['#c8102e', '#f6b21b'],
    ['#1a1a1a', '#e63946'],
    ['#1f4e9c', '#2a9d8f'],
  ]

  const pullers = RICKSHAW_RIDERS.map((v) => seatedPersonGeometry(v, 0.25))
  const bikers = BIKE_RIDERS.map((v) => seatedPersonGeometry(v, 0.55))
  const cngDrivers = [seatedPersonGeometry(2, 0.45), seatedPersonGeometry(4, 0.45)]
  const library: ModelLibrary = {
    rickshaws: rickshawLooks.map(([h, a, art], i) => rickshawGeometry(h, a, art, pullers[i])),
    rickshawsEmpty: rickshawLooks.map(([h, a, art]) => rickshawGeometry(h, a, art)),
    cngs: [cngGeometry('#1f8b3b', cngDrivers[0]), cngGeometry('#2e9e48', cngDrivers[1])],
    cars: ['#eeeeee', '#b8bec6', '#2a2a2e', '#2f5d8a', '#9b2226', '#f2c230'].map(carGeometry),
    bikes: bikeLooks.map(([body, helmet], i) => bikeGeometry(body, helmet, bikers[i])),
    bikesEmpty: bikeLooks.map(([body, helmet]) => bikeGeometry(body, helmet)),
    busInterior: busInteriorGeometry(people),
    police: [police],
    people,
    umbrellas: UMBRELLA_COLORS.map(umbrellaGeometry),
    tree: treeGeometry(),
    teaStall: teaStallGeometry([people[0], people[4]]),
    fruitCart: fruitCartGeometry(people[6]),
    jhalmuri: jhalmuriGeometry(people[2]),
    dispose() {
      const all = [
        ...this.rickshaws,
        ...this.rickshawsEmpty,
        ...this.cngs,
        ...this.cars,
        ...this.bikes,
        ...this.bikesEmpty,
        this.busInterior,
        ...this.police,
        ...this.people,
        ...this.umbrellas,
        this.tree,
        this.teaStall,
        this.fruitCart,
        this.jhalmuri,
      ]
      for (const geo of all) geo.dispose()
    },
  }
  for (const geo of [...pullers, ...bikers, ...cngDrivers]) geo.dispose()
  return library
}
