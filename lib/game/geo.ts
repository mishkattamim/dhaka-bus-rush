import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export interface Transform {
  x?: number
  y?: number
  z?: number
  rx?: number
  ry?: number
  rz?: number
  sx?: number
  sy?: number
  sz?: number
}

const tmpMatrix = new THREE.Matrix4()
const tmpQuat = new THREE.Quaternion()
const tmpEuler = new THREE.Euler()
const tmpPos = new THREE.Vector3()
const tmpScale = new THREE.Vector3()
const tmpColor = new THREE.Color()

export const HALF_PI = Math.PI / 2

function paint(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation) {
  tmpColor.set(color)
  const count = geo.attributes.position.count
  const colors = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    colors[i * 3] = tmpColor.r
    colors[i * 3 + 1] = tmpColor.g
    colors[i * 3 + 2] = tmpColor.b
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
}

function applyTransform(geo: THREE.BufferGeometry, t: Transform) {
  tmpEuler.set(t.rx ?? 0, t.ry ?? 0, t.rz ?? 0)
  tmpQuat.setFromEuler(tmpEuler)
  tmpPos.set(t.x ?? 0, t.y ?? 0, t.z ?? 0)
  tmpScale.set(t.sx ?? 1, t.sy ?? 1, t.sz ?? 1)
  tmpMatrix.compose(tmpPos, tmpQuat, tmpScale)
  geo.applyMatrix4(tmpMatrix)
}

/**
 * Collects many small vertex-coloured primitives and merges them into a single
 * geometry, so a whole street chunk or vehicle renders in one draw call.
 */
export class PartBuilder {
  private parts: THREE.BufferGeometry[] = []

  add(source: THREE.BufferGeometry, color: THREE.ColorRepresentation, t: Transform = {}) {
    const geo = source.index ? source.toNonIndexed() : source
    if (geo !== source) source.dispose()
    paint(geo, color)
    applyTransform(geo, t)
    this.parts.push(geo)
    return this
  }

  addTemplate(template: THREE.BufferGeometry, t: Transform = {}) {
    const geo = template.clone()
    applyTransform(geo, t)
    this.parts.push(geo)
    return this
  }

  box(w: number, h: number, d: number, color: THREE.ColorRepresentation, t?: Transform) {
    return this.add(new THREE.BoxGeometry(w, h, d, 1, 1, Math.max(1,Math.ceil(d/5))), color, t)
  }

  cyl(
    rTop: number,
    rBottom: number,
    h: number,
    segments: number,
    color: THREE.ColorRepresentation,
    t?: Transform,
  ) {
    return this.add(new THREE.CylinderGeometry(rTop, rBottom, h, segments), color, t)
  }

  cone(r: number, h: number, segments: number, color: THREE.ColorRepresentation, t?: Transform) {
    return this.add(new THREE.ConeGeometry(r, h, segments), color, t)
  }

  ico(r: number, color: THREE.ColorRepresentation, t?: Transform, detail = 0) {
    return this.add(new THREE.IcosahedronGeometry(r, detail), color, t)
  }

  wheel(r: number, width: number, x: number, y: number, z: number) {
    this.cyl(r, r, width, 12, '#1b1b1d', { x, y, z, rz: HALF_PI })
    this.cyl(r * 0.45, r * 0.45, width + 0.02, 8, '#9aa3ab', { x, y, z, rz: HALF_PI })
    return this
  }

  get isEmpty() {
    return this.parts.length === 0
  }

  build(): THREE.BufferGeometry {
    if (this.parts.length === 0) return new THREE.BufferGeometry()
    const merged = mergeGeometries(this.parts, false)
    for (const part of this.parts) part.dispose()
    this.parts = []
    if (!merged) throw new Error('Failed to merge geometry parts')
    merged.computeBoundingSphere()
    return merged
  }
}
