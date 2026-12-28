import * as THREE from 'three'
import { PartBuilder, HALF_PI } from './geo'
export const JUNCTION_HALF = 26

const asphalt = '#3b3b40', white = '#fff9e6', yellow = '#ffca24', ink = '#192939'
const concrete = '#b9b6ad', green = '#008464'

function sergeant(b: PartBuilder, x: number, z: number, pose: 'stop'|'rest'|'sit') {
  const box = (w:number,h:number,d:number,c:string, dx:number,y:number,dz=0,rz=0) => b.box(w,h,d,c,{x:x+dx,y,z:z+dz,rz})

  for(const s of [-1,1]) {
    if (pose === 'sit') {
      box(.2,.22,.66,ink,s*.14,1.48,.2)
      box(.2,.53,.22,ink,s*.14,1.17,.42)
      box(.21,.14,.36,'#171719',s*.14,.92,.49)
    } else {
      box(.2,.97,.24,ink,s*.14,1.04)
      box(.21,.14,.36,'#171719',s*.14,.61,.04)
    }
    box(.08,.55,.39,'#ceee46',s*.16,1.94)
  }
  box(.55,.76,.36,'#147d83',0,1.9)
  box(.56,.1,.4,ink,0,1.58)
  box(.56,.09,.41,white,0,1.84)
  box(.38,.43,.37,'#ad6c47',0,2.46)
  box(.4,.09,.39,ink,0,2.51)
  b.cyl(.27,.22,.16,10,white,{x,y:2.73,z})
  box(.42,.05,.45,ink,0,2.65,.11)
  if (pose !== 'stop') {
    for (const s of [-1,1]) {
      box(.17,.56,.2,'#147d83',s*.36,1.92)
      box(.16,.2,.17,white,s*.36,1.56,.05)
    }
    if (pose === 'rest') box(.08,.56,.08,'#ff4532',.41,1.24,.06,.15)
    return
  }
  box(.66,.19,.2,'#147d83',-.54,2.15)
  box(.23,.17,.18,white,-.94,2.15)
  box(.21,.6,.2,'#147d83',.43,2.35,0,-.55)
  box(.19,.24,.14,white,.61,2.68)
  box(.05,.8,.05,ink,.76,2.94,0,-.38)
  box(.09,.52,.09,'#ff4532',.82,3.11,0,-.38)
}

export function junction(b: PartBuilder, garden: boolean, covers: PartBuilder, umbrella: THREE.BufferGeometry) {
  b.box(2*JUNCTION_HALF,.1,2*JUNCTION_HALF,asphalt,{z:-20,y:-.05})
  for(const side of [-1,1]) {
    
    for(const s of [-1,1]) {
      b.cyl(1.8,1.9,.24,20,concrete,{x:s*24,z:-20+side*24,y:.12})
    }
    for(let i=-14;i<=14;i++) {
      if (Math.abs(i)<2) continue
      b.box(.5,.03,2,white,{x:i,z:-20+side*24,y:.02})
      b.box(2,.03,.5,white,{x:side*24,z:-20+i,y:.02})
    }
    b.box(14,.03,.32,white,{x:-side*7.6,z:-20+side*28,y:.04})
    b.box(.32,.03,14,white,{x:side*28,z:-20-side*7.6,y:.04})
  }
  if(garden) {
    b.cyl(4.8,4.9,.28,48,white,{z:-20,y:.14})
    b.cyl(4.55,4.55,.32,48,'#68a339',{z:-20,y:.2})
    for(let i=0;i<32;i++) {
      const a=i*Math.PI/16,x=Math.sin(a),z=Math.cos(a)
      b.box(.93,.24,.17,i%2?ink:yellow,{x:x*4.86,z:z*4.86-20,ry:a,y:.17})
      if(z<.8) {
        b.ico(.51,'#287844',{x:x*3.91,z:z*3.91-20,y:.57})
        b.ico(.22,i%2?'#ee4745':'#ffbc27',{x:x*3.91,z:z*3.91-20,y:.97})
      }
    }
    b.cyl(2.99,3.12,.42,48,'#208eae',{y:.53,z:-20})
    b.cyl(3,3,.08,48,yellow,{y:.76,z:-20})
    b.cyl(2.86,2.86,.06,48,'#57c4cd',{y:.79,z:-20})
    b.cyl(.25,.43,1.26,12,'#295c46',{y:1.44,z:-20})
    b.cyl(.85,.24,.38,16,green,{y:2.05,z:-20})
    b.ico(.53,yellow,{y:3.22,z:-20,sy:1.52},1)
    // Curved, pointed petals in staggered whorls around the central stem.
    for (let tier=0;tier<3;tier++) {
      const count=12-tier*2
      for (let i=0;i<count;i++) {
        const petal=new THREE.SphereGeometry(1,8,8)
        const p=petal.attributes.position
        for(let k=0;k<p.count;k++) {
          const t=(p.getY(k)+1)/2
          p.setXYZ(k,p.getX(k)*(.62-tier*.1)*(1-t*.6),2.08+t*(1.46+tier*.47),
            .14+t*(2.24-tier*.7)+.3*Math.sin(Math.PI*t)+p.getZ(k)*.14)
        }
        petal.computeVertexNormals()
        b.add(petal,i%2?'#f4f6ff':'#ffffff',{ry:(i+tier*.5)*2*Math.PI/count,z:-20})
      }
    }
    const seated=Math.random()<.5 ? 0 : Math.random()<.5 ? 1 : 2
    for(let i=0;i<seated;i++) {
      const x=i===0?-.75:.75
      b.ico(.78,concrete,{x,y:.58,z:-16.34,sy:1.08,sz:.74},1)
      sergeant(b,x,-16.1,'sit')
      covers.addTemplate(umbrella, { x, y: .9, z: -16.1 })
    }
    for(let i=-3;i<=3;i++) {
      const a=i*.19,x=4.25*Math.sin(a),z=-20+4.25*Math.cos(a)
      b.ico(.29,'#287844',{x,y:.51,z})
      b.ico(.12,i%2?'#ee4745':yellow,{x,y:.78,z})
    }
  }
}

export function officerGeometry(pose: 'stop'|'rest' = 'stop') {
  const b = new PartBuilder()
  sergeant(b, 0, 0, pose)
  return b.build().translate(0, -.54, 0)
}

const PLATFORM_Y = 12.2
const ENTRY_BAY = 9.3
const STAIR_X = 23
const STAIR_HALF = 1.75
const steel = '#537377'
const canopyGreen = '#07996f'

/** A shallow barrel roof. Shear each panel so consecutive flights and
 * level landings share the same arch at their joint. */
function canopy(b: PartBuilder, x: number, y: number, z: number, length: number,
  rise: number, across = false) {
  const segments = 8
  for (let i = 0; i < segments; i++) {
    const u = 2*i/segments - 1, v = 2*(i+1)/segments - 1
    const panel = new THREE.BoxGeometry(2.18*(v-u), .12, length)
    const p = panel.attributes.position
    for (let k = 0; k < p.count; k++) {
      const t = p.getX(k) < 0 ? u : v
      p.setY(k, p.getY(k) + .63*(1-t*t) + rise*p.getZ(k)/length)
    }
    panel.computeVertexNormals()
    const offset = 2.18*(u+v)/2
    b.add(panel, canopyGreen, {
      x: across ? x : x+offset, y: y+2.84, z: across ? z-offset : z, ry: across ? HALF_PI : 0,
    })
  }
}

/** Mirrored street entrances. The landing, passage and platform share one floor height. */
export function stationAccess(
  b: PartBuilder, lamps: PartBuilder, side: number, pavement: number,
  commuter: (x: number, y: number, z: number, ry: number) => void,
) {
  const x = side*STAIR_X
  const doorZ = -20 + side*ENTRY_BAY
  const flights = 4, steps = 17, tread = .29, rest = 1.35
  const run = steps*tread, rise = (PLATFORM_Y-pavement)/flights
  const topZ = doorZ - side*2
  const footZ = topZ - side*(flights*run + (flights-1)*rest)
  const support = (y: number, z: number) => {
    const h = y-pavement-.42
    if (h > 0) {
      b.box(.78, h, .85, concrete, { x, y: pavement+h/2, z })
      b.box(3.6, .34, .9, concrete, { x, y: y-.53, z })
    }
    for (const d of [-1, 1]) {
      b.box(.11, 2.95, .11, white, { x: x+d*STAIR_HALF, y: y+1.46, z })
    }
    b.box(3.65, .13, .14, steel, { x, y: y+2.84, z })
    lamps.box(2.2, .07, .13, white, { x, y: y+2.73, z })
  }

  // Four flights with intermediate rest areas and a continuous pair of handrails.
  for (let i = 0; i < flights; i++) {
    const y0 = pavement+i*rise, z0 = footZ + side*i*(run+rest)
    const y = y0+rise/2, z = z0+side*run/2
    const rx = -side*Math.atan2(rise, run), slope = Math.hypot(run, rise)
    for (let k = 0; k < steps; k++) {
      const sy = y0+(k+1)*rise/steps, sz = z0+side*(k+.5)*tread
      b.box(3.5, .22, tread, k%2 ? '#bdbdb6' : '#d9d7cf', { x, y: sy-.11, z: sz })
      if (!k || k === steps-1) b.box(3.4, .018, .075, yellow, { x, y: sy+.01, z: sz })
    }
    b.box(3.55, .29, slope, concrete, { x, y: y-.24, z, rx })
    canopy(b, x, y, z, run, side*rise)
    support(y0, z0)
    for (const d of [-1, 1]) {
      const edge = x+d*STAIR_HALF
      b.box(.14, .55, slope, white, { x: edge, y, z, rx })
      b.box(.1, .12, slope, steel, { x: edge, y: y+1.12, z, rx })
      b.box(.08, .08, slope, steel, { x: edge, y: y+.66, z, rx })
      for (let k = 1; k <= 4; k++) b.box(.07, 1.1, .07, steel,
        { x: edge, y: y0+.56+rise*k/4, z: z0+side*run*k/4 })
      b.box(.12, .18, slope, green, { x: x+d*2.13, y: y+2.82, z, rx })
    }
    if (i < flights-1) {
      const lz = z0+side*(run+rest/2), ly = y0+rise
      b.box(3.6, .4, rest, concrete, { x, y: ly-.2, z: lz })
      canopy(b, x, ly, lz, rest, 0)
      if (i !== 1) commuter(x + (i-1)*.78, ly, lz, i ? Math.PI : 0)
      for (const d of [-1, 1]) {
        for (const h of [.66, 1.12]) b.box(.1, .1, rest, steel, { x: x+d*STAIR_HALF, y: ly+h, z: lz })
      }
    }
  }
  // Level entrance hood and tactile strip at the foot of the stairs.
  canopy(b, x, pavement, footZ-side*.86, 1.72, 0)
  b.box(3.55, .025, .5, yellow, { x, y: pavement+.014, z: footZ-side*.48 })
  b.box(4.2, .26, .16, green, { x, y: pavement+2.8, z: footZ-side*1.72 })

  // An open-sided truss walkway leads through a gap in the brick platform wall.
  const from = 14.6, to = STAIR_X+2, length = to-from, mid = side*(from+to)/2
  b.box(length, .48, 4, concrete, { x: mid, y: PLATFORM_Y-.24, z: doorZ })
  canopy(b, mid, PLATFORM_Y, doorZ, length, 0, true)
  commuter(mid, PLATFORM_Y, doorZ-.8, side*HALF_PI)
  commuter(mid+side*1.7, PLATFORM_Y, doorZ+.8, -side*HALF_PI)
  support(PLATFORM_Y, topZ)
  support(PLATFORM_Y, doorZ+side*1.8)
  for (const d of [-1, 1]) {
    const edgeZ = doorZ+d*1.94
    const span = d === side ? length : STAIR_X-STAIR_HALF-from
    const cx = side*(from+span/2)
    for (const h of [.55, 1.06, 2.8]) b.box(span, .11, .12, steel, { x: cx, y: PLATFORM_Y+h, z: edgeZ })
    const bays = d === side ? 5 : 3
    const step = span/bays
    for (let i = 0; i <= bays; i++) {
      b.box(.115, 2.85, .115, white, { x: side*(from+i*step), y: PLATFORM_Y+1.42, z: edgeZ })
      if (i < bays) b.box(Math.hypot(step, 2.65), .12, .12, steel, {
        x: side*(from+(i+.5)*step), y: PLATFORM_Y+1.4, z: edgeZ,
        rz: side*(i%2 ? -1 : 1)*Math.atan2(2.65, step),
      })
    }
  }
  for (const h of [.55, 1.06, 2.8]) b.box(.12, .12, 4, steel, { x: side*to, y: PLATFORM_Y+h, z: doorZ })
  lamps.box(length-.5, .09, .2, white, { x: mid, y: PLATFORM_Y+2.92, z: doorZ })
}

/** One continuous double track. Local -Z is the road direction. */
export function metroSpan(b: PartBuilder, lamps: PartBuilder, length: number, crossing: boolean,
  pier: boolean, station: boolean, register?: (z:number,w:number,l:number)=>void) {
  const z = -20
  b.box(9.2, 1.25, length, concrete, { y: 10.6, z })
  for (const s of [-1, 1]) {
    b.box(.27, .62, length, '#e2e0d5', { x: s*4.5, y: 11.5, z })
    b.box(.06, .06, length, ink, { x: s*2.2, y: 16.8, z })
    for (const r of [-1, 1]) b.box(.14, .2, length, ink, { x: s*2.2+r*.74, y: 11.32, z })
    for (const d of [-1, 1]) lamps.box(.22, .09, 3, white, { x: s*3.8, y: 9.91, z: z+d*9 })
  }
  // The entire intersection stays clear, including the turning paths.
  if (crossing) return
  if (pier) {
    const width = 1.38, depth = 2
    register?.(z,width,depth)
    b.box(width, 8.6, depth, concrete, { y: 4.3, z })
    b.cyl(3.2, 1, 1.65, 4, concrete, { y: 8.67, z, ry: Math.PI/4, sx: 1.78, sz: .53 })
    b.box(8.8, .85, 2.6, concrete, { y: 9.6, z })
  }
  if (!station) {
    b.box(.18, 6, .18, ink, { x: 4.5, y: 14, z })
    b.box(9.1, .17, .18, ink, { y: 17, z })
    return
  }

  // Brick infill, white concrete bays and an open-ended barrel vault.
  // The platforms sit outside the train envelope on both sides.
  b.box(29, 1.1, 38, '#c3bfb1', { y: 9.35, z })
  for (const s of [-1, 1]) {
    b.box(10, 2.3, 38, concrete, { x: s*9.6, y: PLATFORM_Y-1.15, z })
    b.box(1, .18, 38, yellow, { x: s*5.1, y: 12.24, z })
    const door = z + s*ENTRY_BAY
    for (const [start, end] of [[z-19, door-2], [door+2, z+19]]) {
      b.box(.32, 4.6, end-start, '#ad5036', { x: s*14.3, y: 13.5, z: (start+end)/2 })
    }
    b.box(.38, .56, 4, white, { x: s*14.3, y: 15.52, z: door })
    b.box(.3, 1.8, 38, '#355664', { x: s*14.3, y: 16.6, z })
    for (let i = -3; i <= 3; i++) {
      const bay = z + i*6.2
      b.box(.55, 8.5, .46, white, { x: s*14.4, y: 13.4, z: bay })
      b.box(13.8, .56, .55, concrete, { x: s*7, y: 8.55, z: bay })
      lamps.box(5, .1, .25, white, { x: s*8, y: 8.23, z: bay })
    }
    for (const end of [-1, 1]) {
      const face = z + end*18.9
      b.box(9.75, 5.4, .38, '#b65436', { x: s*9.55, y: 14, z: face })
      for (const x of [4.8, 9.6, 14.3]) b.box(.46, 7.6, .6, white, { x: s*x, y: 13.5, z: face })
      for (const y of [10.6, 13.5, 16.65]) b.box(9.9, .28, .54, white, { x: s*9.55, y, z: face })
      b.box(8, 1.1, .24, '#145c54', { x: s*9.6, y: 11.5, z: face+end*.38 })
      for (let k = -1; k <= 1; k++) b.box(.32, .64, .12, k ? white : '#ed3049',
        { x: s*9.6 + k*.52, y: 11.5, z: face+end*.55, rz: -.4 })
    }
  }
  const segments = 16
  for (let i = 0; i < segments; i++) {
    const a = Math.PI*i/segments, bAngle = Math.PI*(i+1)/segments
    const x1 = 15*Math.cos(a), x2 = 15*Math.cos(bAngle)
    const y1 = 17+6*Math.sin(a), y2 = 17+6*Math.sin(bAngle)
    const t = { x: (x1+x2)/2, y: (y1+y2)/2, rz: Math.atan2(y2-y1, x2-x1) }
    const w = Math.hypot(x2-x1, y2-y1)+.08
    b.box(w, .3, 39.6, '#078665', { ...t, z })
    for (let k = -3; k <= 3; k++) b.box(w, .46, .36, k % 2 ? '#c52d38' : white, { ...t, z: z+k*6.5 })
  }
}

export function metroTrain(material: THREE.Material) {
  const cars=new PartBuilder()
  for(let i=-2;i<=2;i++) {
    const x=i*15
    cars.box(14.75,3.2,3.2,'#e3e7e6',{x})
    cars.box(15,.6,2.7,ink,{x,y:-1.73})
    cars.box(14.8,.4,3.26,green,{x,y:-.85})
    cars.box(14.8,.11,3.27,'#e43239',{x,y:-.53})
    cars.box(14.84,1.16,3.23,ink,{x,y:.54})
    for(let k=-6;k<=6;k+=2) cars.box(.17,1.2,3.25,white,{x:x+k,y:.54})
    for(const s of [-1,1]) {
      cars.box(1.5,2.83,3.28,green,{x:x+s*4.8,y:-.1})
      cars.box(1.25,1.15,3.3,ink,{x:x+s*4.8,y:.5})
      cars.box(.07,2.83,3.31,white,{x:x+s*4.8,y:-.1})
      cars.box(2,.25,2,concrete,{x:x+s*3,y:1.7})
    }
  }
  for(const s of [-1,1]) {
    cars.box(.55,3,3.22,green,{x:s*37.44})
    cars.box(.57,1.53,2.92,ink,{x:s*37.46,y:.47})
    for(const t of [-1,1]) cars.cyl(.2,.2,.12,8,white,{x:s*37.72,z:t,y:-.8,rz:HALF_PI})
  }
  const train=new THREE.Mesh(cars.build(),material)
  train.position.set(-185,13.48,2.2)
  return train
}
