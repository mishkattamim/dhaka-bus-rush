import { ROAD_HALF_WIDTH } from './constants'

export interface Box {
  x: number
  z: number
  /** world heading: forward vector is (sin a, -cos a) */
  a: number
  hw: number
  hl: number
}

const axes: [number, number][] = [
  [0, 0],
  [0, 0],
  [0, 0],
  [0, 0],
]

/** Separating-axis test between two oriented rectangles. Returns push normal (from a to b) and depth. */
export function overlap(a: Box, b: Box) {
  const ca = Math.cos(a.a)
  const sa = Math.sin(a.a)
  const cb = Math.cos(b.a)
  const sb = Math.sin(b.a)
  axes[0] = [ca, sa]
  axes[1] = [sa, -ca]
  axes[2] = [cb, sb]
  axes[3] = [sb, -cb]
  const dx = b.x - a.x
  const dz = b.z - a.z
  let best = Infinity
  let nx = 0
  let nz = 0
  for (const [ax, az] of axes) {
    const ra = a.hw * Math.abs(ca * ax + sa * az) + a.hl * Math.abs(sa * ax - ca * az)
    const rb = b.hw * Math.abs(cb * ax + sb * az) + b.hl * Math.abs(sb * ax - cb * az)
    const dist = dx * ax + dz * az
    const depth = ra + rb - Math.abs(dist)
    if (depth <= 0) return null
    if (depth < best) {
      best = depth
      const sign = dist < 0 ? -1 : 1
      nx = ax * sign
      nz = az * sign
    }
  }
  return { nx, nz, depth: best }
}

export interface Collider extends Box {
  y: number
  vx: number
  vz: number
  mass: number
  move(dx:number,dz:number):void
  strike(dvx:number,dvz:number,closing:number):void
}

/** Resolve a contact with mass-weighted separation and a normal impulse.
 * A second pass can repair a chain of contacts without replaying a crash. */
export function resolve(a: Collider, b: Collider, impulse=true) {
  if (Math.abs(a.y-b.y)>1.65 || Math.abs(a.z-b.z)>a.hl+b.hl+1 ||
      Math.abs(a.x-b.x)>a.hl+b.hl+1) return 0
  const hit = overlap(a,b)
  if (!hit) return 0
  const {nx,nz,depth} = hit
  const share = b.mass/(a.mass+b.mass)
  const amount = depth+.025
  const dx = nx*amount, dz = nz*amount
  a.move(-dx*share,-dz*share)
  b.move(dx*(1-share),dz*(1-share))
  const closing = (a.vx-b.vx)*nx+(a.vz-b.vz)*nz
  if (!impulse || closing<=0) return 0
  const change = closing*(closing>3 ? 1.12 : 1)
  a.strike(-nx*change*share,-nz*change*share,closing)
  b.strike(nx*change*(1-share),nz*change*(1-share),closing)
  return closing
}

export function blockedByPier(body:Collider, piers:Box[]) {
  if (body.y>.65) return false
  let blocked = false
  for (const pier of piers) {
    if (Math.abs(body.z-pier.z)>body.hl+pier.hl+1 || Math.abs(body.x-pier.x)>body.hl+pier.hw+1) continue
    const hit = overlap(body,pier)
    if (!hit) continue
    body.move(-hit.nx*(hit.depth+.002),-hit.nz*(hit.depth+.002))
    blocked = true
  }
  return blocked
}

/** The four raised corners start at the intersection of the two kerb lines.
 * Extend each outer edge into the adjoining block so a long overhang can't
 * get pushed out through the far side during the road-axis handoff. */
export function cornerContact(box: Box, center: number) {
  const dz = box.z - center
  const edge = ROAD_HALF_WIDTH - .035
  const reach = Math.hypot(box.hw, box.hl)
  if (Math.abs(box.x) + reach <= edge || Math.abs(dz) + reach <= edge ||
      Math.abs(dz) > 34 || Math.abs(box.x) > 34) return null
  const half = 16
  return overlap(box, {
    x: Math.sign(box.x) * (edge + half), z: center + Math.sign(dz) * (edge + half),
    a: 0, hl: half, hw: half,
  })
}
