import * as THREE from 'three'
import { BUS_MODELS, type BusModelId, getBusModel } from './bus-catalog'
import { PartBuilder } from './geo'
import { busBodyGeometry, wheelGeometry } from './models'
import { createLabelTexture, drawFitted } from './textures'

const GLASS = '#22303b'
const HEADLIGHT = '#fff4c2'
const TAILLIGHT = '#d62828'
const BUMPER = '#c9c9c9'
const SIDE_X = 1.25 + 0.012

function addWheels(b: PartBuilder, id: BusModelId) {
  const m = getBusModel(id)
  for (const z of [-m.axleZ, m.axleZ]) {
    b.wheel(m.wheelRadius, 0.36, -1.13, m.wheelRadius, z)
    b.wheel(m.wheelRadius, 0.36, 1.13, m.wheelRadius, z)
  }
}

function mirrors(b: PartBuilder, frontZ: number, y: number) {
  for (const s of [-1, 1]) {
    b.box(0.4, 0.05, 0.05, '#222222', { x: s * 1.4, y: y + 0.1, z: frontZ + 0.1 })
    b.box(0.06, 0.34, 0.16, '#222222', { x: s * 1.62, y, z: frontZ + 0.1 })
  }
}

/** Short Dhaka minibus with the swirling flame paint job (see the green/orange local buses). */
function rainbowGeometry(withWheels: boolean) {
  const b = new PartBuilder()
  const green = '#3fae49'
  const dark = '#2f8f3a'
  const L = 8
  const F = -4
  b.box(2.5, 1.1, L, green, { y: 1.0 })
  b.box(2.52, 0.12, L + 0.02, dark, { y: 1.58 })
  b.box(2.46, 0.78, 7.2, GLASS, { y: 2.02, z: 0.35 })
  for (let i = 0; i < 7; i++) b.box(2.52, 0.78, 0.14, green, { y: 2.02, z: -2.55 + i * 1.08 })
  b.box(2.52, 0.78, 0.2, green, { y: 2.02, z: 3.9 })
  b.box(2.5, 0.42, L, green, { y: 2.62 })
  b.box(2.52, 0.08, L + 0.02, '#e8432c', { y: 2.45 })
  b.box(2.36, 0.12, L - 0.2, '#e9f2e4', { y: 2.89 })
  // front: big windscreen, painted nose in orange, yellow and blue bands
  b.box(2.3, 0.95, 0.06, GLASS, { y: 2.02, z: F - 0.01, rx: 0.06 })
  b.box(2.2, 0.3, 0.05, '#f4f1ea', { y: 2.64, z: F - 0.03 })
  b.box(2.52, 0.4, 0.08, '#e8432c', { y: 0.7, z: F - 0.03 })
  b.box(2.52, 0.4, 0.08, '#f6b21b', { y: 1.1, z: F - 0.03 })
  b.box(2.52, 0.2, 0.08, '#2f6fd6', { y: 1.42, z: F - 0.03 })
  b.box(0.15, 1.1, 0.09, '#2f6fd6', { x: -0.6, y: 1.0, z: F - 0.04 })
  b.box(0.8, 0.32, 0.05, '#2b2b2b', { y: 1.08, z: F - 0.08 })
  b.box(0.36, 0.2, 0.05, HEADLIGHT, { x: -0.85, y: 1.12, z: F - 0.08 })
  b.box(0.36, 0.2, 0.05, HEADLIGHT, { x: 0.85, y: 1.12, z: F - 0.08 })
  b.box(2.6, 0.3, 0.25, BUMPER, { y: 0.52, z: F - 0.1 })
  b.box(0.5, 0.14, 0.03, '#1f6b3a', { y: 0.75, z: F - 0.24 })
  // rear
  b.box(2.0, 0.6, 0.05, GLASS, { y: 2.1, z: -F + 0.01 })
  b.box(0.3, 0.3, 0.05, TAILLIGHT, { x: -0.95, y: 1.0, z: -F + 0.03 })
  b.box(0.3, 0.3, 0.05, TAILLIGHT, { x: 0.95, y: 1.0, z: -F + 0.03 })
  b.box(2.6, 0.3, 0.25, '#2b2b2b', { y: 0.52, z: -F + 0.1 })
  // open front door with the helper hanging out of it
  b.box(0.06, 1.95, 0.9, '#1a1a1a', { x: -1.27, y: 1.45, z: -3.05 })
  mirrors(b, F, 2.2)
  if (withWheels) addWheels(b, 'rainbow')
  return b.build()
}

/** Red BRTC double decker with green stripes and a sun-faded roof. */
function brtcGeometry(withWheels: boolean, pink = false) {
  const b = new PartBuilder()
  const red = pink ? '#f68bbb' : '#c62a33'
  const green = pink ? '#398561' : '#1d6b45'
  const L = 10
  const F = -5
  b.box(2.5, 0.92, L, red, { y: 0.91 })
  b.box(2.46, 0.8, 9.6, GLASS, { y: 1.77 })
  for (let i = 0; i < 9; i++) b.box(2.52, 0.8, 0.14, red, { y: 1.77, z: -4.2 + i * 1.08 })
  b.box(2.52, 0.8, 0.3, red, { y: 1.77, z: 4.85 })
  b.box(2.5, 0.5, L, red, { y: 2.42 })
  b.box(2.46, 0.8, 9.6, GLASS, { y: 3.07 })
  for (let i = 0; i < 10; i++) b.box(2.52, 0.8, 0.14, red, { y: 3.07, z: -4.6 + i * 1.03 })
  b.box(2.5, 0.42, L, red, { y: 3.68 })
  b.box(2.42, 0.32, L - 0.2, pink ? '#ef79ad' : '#d24f6c', { y: 4.02 })
  b.box(2.2, 0.1, L - 0.7, pink ? '#ffc2d8' : '#e07a90', { y: 4.22 })
  for (const y of [1.33, 2.2, 2.64, 3.5]) b.box(2.53, 0.07, L + 0.03, green, { y })
  // front: two windscreens stacked, destination board between them
  b.box(2.3, 0.82, 0.06, GLASS, { y: 1.77, z: F - 0.01 })
  b.box(2.3, 0.75, 0.06, GLASS, { y: 3.07, z: F - 0.01 })
  b.box(1.7, 0.28, 0.05, '#111111', { y: 2.42, z: F - 0.03 })
  b.box(1.5, 0.1, 0.03, '#f6b21b', { y: 2.42, z: F - 0.06 })
  b.box(0.9, 0.3, 0.05, '#2b2b2b', { y: 0.95, z: F - 0.03 })
  b.box(0.38, 0.22, 0.05, HEADLIGHT, { x: -0.85, y: 0.95, z: F - 0.04 })
  b.box(0.38, 0.22, 0.05, HEADLIGHT, { x: 0.85, y: 0.95, z: F - 0.04 })
  b.box(2.6, 0.32, 0.28, '#2b2b2b', { y: 0.55, z: F - 0.1 })
  // rear
  b.box(2.0, 0.6, 0.05, GLASS, { y: 1.8, z: -F + 0.01 })
  b.box(2.0, 0.6, 0.05, GLASS, { y: 3.1, z: -F + 0.01 })
  b.box(0.3, 0.3, 0.05, TAILLIGHT, { x: -0.95, y: 1.0, z: -F + 0.03 })
  b.box(0.3, 0.3, 0.05, TAILLIGHT, { x: 0.95, y: 1.0, z: -F + 0.03 })
  b.box(2.6, 0.32, 0.28, '#2b2b2b', { y: 0.55, z: -F + 0.1 })
  // front and middle doors on the kerb side, both jammed open
  b.box(0.06, 1.75, 1.0, '#1a1a1a', { x: -1.27, y: 1.32, z: -3.95 })
  b.box(0.06, 1.75, 1.0, '#1a1a1a', { x: -1.27, y: 1.32, z: 2.3 })
  b.box(2.53, 0.25, 0.9, '#8c2a2a', { y: 0.7, z: 0.9 })
  if (pink) {
    for (let i=0;i<5;i++) b.box(1.02-i*.07,.032,.06,BUMPER,{y:1.12-i*.077,z:F-.1})
    for (const side of [-1,1]) {
      b.box(.48,.28,.08,'#303642',{x:side*.88,y:.94,z:F-.105})
      for (const x of [.77,.98]) b.cyl(.085,.085,.055,10,HEADLIGHT,{x:side*x,y:.94,z:F-.16,rx:Math.PI/2})
      for (const y of [1.77,3.07]) b.box(.025,.035,9.45,'#272732',{x:side*1.26,y:y+.13})
    }
  }
  mirrors(b, F, 2.0)
  if (withWheels) addWheels(b, 'brtc')
  return b.build()
}

/** Faded pink "VIP" sitting-service bus with tinted windows and a blue Bangla name band. */
function vipGeometry(withWheels: boolean) {
  const b = new PartBuilder()
  const pink = '#d8679e'
  const pinkDark = '#b84f84'
  const blue = '#2b4a9e'
  const L = 9.5
  const F = -4.75
  b.box(2.5, 1.05, L, pink, { y: 0.97 })
  b.box(2.52, 0.1, L + 0.02, pinkDark, { y: 1.53 })
  b.box(2.46, 0.86, 8.7, '#151a20', { y: 2.0, z: 0.3 })
  b.box(2.5, 0.42, L, pink, { y: 2.64 })
  b.box(2.4, 0.1, L - 0.2, '#c9c3bd', { y: 2.9 })
  b.box(2.42, 0.12, 2.0, blue, { y: 2.98, z: -3.4 })
  // front
  b.box(2.3, 0.95, 0.06, GLASS, { y: 2.02, z: F - 0.01, rx: 0.05 })
  b.box(0.42, 0.42, 0.12, '#1f8f6a', { x: -1.0, y: 2.62, z: F - 0.04 })
  b.box(1.5, 0.28, 0.05, '#f4f1ea', { x: 0.35, y: 2.62, z: F - 0.03 })
  b.box(2.52, 0.4, 0.08, blue, { y: 1.0, z: F - 0.03 })
  b.box(0.8, 0.3, 0.05, '#2b2b2b', { y: 1.02, z: F - 0.08 })
  b.box(0.38, 0.22, 0.05, HEADLIGHT, { x: -0.85, y: 1.05, z: F - 0.08 })
  b.box(0.38, 0.22, 0.05, HEADLIGHT, { x: 0.85, y: 1.05, z: F - 0.08 })
  b.box(2.6, 0.3, 0.25, '#2b2b2b', { y: 0.52, z: F - 0.1 })
  // rear
  b.box(2.0, 0.6, 0.05, '#151a20', { y: 2.1, z: -F + 0.01 })
  b.box(0.3, 0.3, 0.05, TAILLIGHT, { x: -0.95, y: 1.0, z: -F + 0.03 })
  b.box(0.3, 0.3, 0.05, TAILLIGHT, { x: 0.95, y: 1.0, z: -F + 0.03 })
  b.box(2.6, 0.3, 0.25, '#2b2b2b', { y: 0.52, z: -F + 0.1 })
  b.box(0.06, 1.95, 0.95, '#1a1a1a', { x: -1.27, y: 1.45, z: -3.7 })
  // peeling paint and rust, years of Dhaka traffic
  b.box(2.53, 0.2, 0.6, '#ecb3cf', { y: 0.62, z: -2.2 })
  b.box(2.53, 0.16, 0.8, '#8a4b3a', { y: 0.55, z: 3.6 })
  b.box(2.53, 0.12, 0.5, '#ecb3cf', { y: 2.5, z: 1.4 })
  mirrors(b, F, 2.2)
  if (withWheels) addWheels(b, 'vip')
  return b.build()
}

function romjanGeometry(withWheels: boolean) {
  const b = new PartBuilder(), cream = '#edd79b'
  b.box(2.5,1.16,9.8,cream,{y:1})
  b.box(2.52,.18,9.82,'#b32e2b',{y:.53})
  b.box(2.46,.99,9.65,'#243438',{y:2.03})
  b.box(2.5,.5,9.8,cream,{y:2.77})
  b.box(2.42,.14,9.68,'#ebdfb1',{y:3.07})
  for (let i=0;i<11;i++) b.box(2.52,1,.08,'#49483e',{z:-4.73+i*.946,y:2.03})
  b.box(2.51,.04,9.6,'#9caaa6',{y:2.26})
  b.box(.07,2.03,.89,'#182525',{x:-1.28,z:-3.9,y:1.45})
  for (const s of [-1,1]) {
    b.box(2.51,2.48,.15,cream,{y:1.72,z:s*4.84})
    b.box(2.58,.24,.22,'#505252',{y:.49,z:s*4.96})
    b.box(.57,.15,.035,'#178b73',{y:.58,z:s*5.08})
  }

  // Front windshield, wipers and painted nose.
  b.box(2.33,1.49,.06,'#243438',{y:2.15,z:-4.93})
  b.box(1.15,.29,.06,'#202224',{y:.94,z:-4.94})
  b.cyl(.1,.1,.04,12,'#bebdb6',{y:1,z:-5.06,rx:Math.PI/2})
  for (const k of [-1,1]) {
    b.box(.47,.21,.05,'#323234',{x:k*.98,y:.78,z:-4.96})
    for (const x of [.87,1.08]) b.cyl(.073,.073,.05,10,HEADLIGHT,{x:k*x,y:.78,z:-5.01,rx:Math.PI/2})
    b.box(.94,.107,.05,k<0?'#bc302a':'#166340',{x:k*.52,y:1.12,z:-5.02,rz:k*.18})
    b.box(.106,1.35,.08,cream,{x:k*1.13,y:2.2,z:-4.974,rz:k*.065})
    b.box(.025,.8,.03,'#16171b',{x:k*.44,y:1.87,z:-4.98,rz:-.62})
  }

  // High rear window with guard rails above the vented engine hatch.
  b.box(2.08,.74,.05,'#363831',{y:2.06,z:4.93})
  b.box(1.96,.62,.03,GLASS,{y:2.06,z:4.96})
  for (const y of [1.91,2.08]) b.box(2.06,.035,.04,'#969d94',{y,z:4.99})
  b.box(2.5,.16,.04,'#126043',{y:1.55,z:4.93})
  b.box(.56,.08,.04,TAILLIGHT,{y:1.55,z:4.96})
  b.box(1.43,.71,.04,'#786944',{y:1.04,z:4.93})
  b.box(1.39,.67,.03,cream,{y:1.04,z:4.96})
  for (let i=0;i<5;i++) b.box(1.16,.055,.025,'#484534',{y:.84+i*.1,z:4.98})
  for (const x of [-.95,.95]) {
    b.box(.4,.79,.05,'#313331',{x,y:1.04,z:4.93})
    b.box(.32,.16,.04,'#ff991c',{x,y:1.31,z:4.96})
    b.box(.32,.32,.04,TAILLIGHT,{x,y:1,z:4.96})
    b.box(.32,.11,.04,'#eee9d8',{x,y:.74,z:4.96})
  }
  mirrors(b,-4.9,2.25)
  if (withWheels) addWheels(b,'romjan')
  return b.build()
}

interface LiveryPanel {
  width: number
  height: number
  y: number
  z: number
  px: [number, number]
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number, font: string) => void
}

function scratches(ctx: CanvasRenderingContext2D, w: number, h: number, color: string, count: number) {
  ctx.strokeStyle = color
  for (let i = 0; i < count; i++) {
    const x = Math.random() * w
    const y = Math.random() * h
    ctx.lineWidth = 1 + Math.random() * 3
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + (Math.random() - 0.3) * 60, y + (Math.random() - 0.5) * 10)
    ctx.stroke()
  }
}

const LIVERIES: Record<BusModelId, LiveryPanel[]> = {
  classic: [],
  mohila: [{
    width:9.55,height:.37,y:2.42,z:0,px:[1536,72],
    draw(ctx,w,h,font) {
      ctx.fillStyle='#ef80ae'
      ctx.fillRect(0,0,w,h)
      ctx.fillStyle='#fff'
      ctx.textAlign='center'
      ctx.textBaseline='middle'
      drawFitted(ctx,'BRTC',w*.5,h*.53,w*.32,h*.87,900,font)
    },
  }],
  romjan: [{
    width:8.2,height:1.04,y:1.05,z:.73,px:[1536,200],
    draw(ctx,w,h,font) {
      ctx.fillStyle='#edd79b'
      ctx.fillRect(0,0,w,h)
      for (const [i,color] of ['#165739','#6b8a44','#f1bf5c','#b93028'].entries()) {
        ctx.fillStyle=color
        ctx.beginPath()
        ctx.moveTo(0,130+i*18)
        ctx.bezierCurveTo(w*.43,245+i*14,w*.69,5+i*25,w,18+i*26)
        ctx.lineTo(w,h)
        ctx.lineTo(0,h)
        ctx.fill()
      }
      ctx.fillStyle='#aa2c25'
      ctx.textAlign='center'
      ctx.textBaseline='middle'
      drawFitted(ctx,'রমজান',w*.36,66,w*.35,94,800,font)
      scratches(ctx,w,h,'#44392c40',75)
    },
  }],
  rainbow: [
    {
      // lower body behind the door: red, orange and yellow flames swirling over green
      width: 6.3,
      height: 0.98,
      y: 1.02,
      z: 0.7,
      px: [1024, 160],
      draw(ctx, w, h) {
        ctx.fillStyle = '#3fae49'
        ctx.fillRect(0, 0, w, h)
        const bands: [string, number, number][] = [
          ['#f6b21b', 0.25, 0.22],
          ['#e8432c', 0.5, 0.2],
          ['#f08a24', 0.72, 0.14],
          ['#2f6fd6', 0.9, 0.08],
        ]
        ctx.lineCap = 'round'
        for (const [color, y, width] of bands) {
          ctx.strokeStyle = color
          ctx.lineWidth = h * width
          ctx.beginPath()
          ctx.moveTo(-20, h * (y + 0.2))
          ctx.bezierCurveTo(w * 0.25, h * (y - 0.55), w * 0.45, h * (y + 0.65), w * 0.7, h * (y - 0.1))
          ctx.bezierCurveTo(w * 0.82, h * (y - 0.4), w * 0.92, h * (y + 0.3), w + 20, h * (y - 0.15))
          ctx.stroke()
        }
        // flame tongues licking backwards
        for (let i = 0; i < 9; i++) {
          const x = w * (0.08 + i * 0.11)
          const y = h * (0.35 + (i % 3) * 0.18)
          ctx.fillStyle = i % 2 ? '#e8432c' : '#f6b21b'
          ctx.beginPath()
          ctx.moveTo(x, y)
          ctx.quadraticCurveTo(x + 40, y - h * 0.3, x + 90, y - h * 0.05)
          ctx.quadraticCurveTo(x + 40, y + h * 0.05, x, y)
          ctx.fill()
        }
      },
    },
  ],
  brtc: [
    {
      // band between the decks with the white BRTC lettering
      width: 9.6,
      height: 0.37,
      y: 2.42,
      z: 0,
      px: [1536, 60],
      draw(ctx, w, h, font) {
        ctx.fillStyle = '#c62a33'
        ctx.fillRect(0, 0, w, h)
        ctx.fillStyle = '#ffffff'
        ctx.textBaseline = 'middle'
        ctx.textAlign = 'center'
        ctx.font = `800 ${Math.round(h * 0.86)}px ${font}`
        ctx.fillText('B R T C', w * 0.5, h * 0.56)
        scratches(ctx, w, h, 'rgba(255,255,255,0.12)', 40)
      },
    },
  ],
  vip: [
    {
      // scratched blue name band on the lower body
      width: 7.6,
      height: 0.5,
      y: 1.0,
      z: 0.75,
      px: [1024, 68],
      draw(ctx, w, h, font) {
        ctx.fillStyle = '#d8679e'
        ctx.fillRect(0, 0, w, h)
        ctx.fillStyle = '#2b4a9e'
        ctx.fillRect(0, h * 0.06, w, h * 0.88)
        scratches(ctx, w, h, 'rgba(236,179,207,0.75)', 70)
        ctx.fillStyle = '#ffffff'
        ctx.textBaseline = 'middle'
        ctx.textAlign = 'center'
        ctx.font = `800 ${Math.round(h * 0.66)}px ${font}`
        ctx.fillText('ভিক্টর ক্লাসিক', w * 0.62, h * 0.55)
        ctx.fillStyle = '#9fe0b4'
        ctx.font = `600 ${Math.round(h * 0.42)}px ${font}`
        ctx.fillText('গাজীপুর - মিরপুর', w * 0.17, h * 0.55)
      },
    },
    {
      // tinted windows with the white seat-number stickers
      width: 7.6,
      height: 0.86,
      y: 2.0,
      z: 0.75,
      px: [1024, 116],
      draw(ctx, w, h) {
        ctx.fillStyle = '#d8679e'
        ctx.fillRect(0, 0, w, h)
        const count = 7
        const pillar = w * 0.018
        const winW = (w - pillar * (count + 1)) / count
        for (let i = 0; i < count; i++) {
          const x = pillar + i * (winW + pillar)
          ctx.fillStyle = '#151a20'
          ctx.fillRect(x, h * 0.06, winW, h * 0.88)
          ctx.fillStyle = 'rgba(120,150,170,0.18)'
          ctx.fillRect(x, h * 0.06, winW * 0.35, h * 0.88)
          // round white sticker high up in each window
          const cx = x + winW * 0.5
          const cy = h * 0.3
          ctx.fillStyle = '#f4f1ea'
          ctx.beginPath()
          ctx.arc(cx, cy, h * 0.15, 0, Math.PI * 2)
          ctx.fill()
          ctx.fillStyle = '#151a20'
          ctx.fillRect(cx - h * 0.08, cy - h * 0.08, h * 0.16, h * 0.16)
          ctx.fillStyle = '#f4f1ea'
          ctx.fillRect(cx - h * 0.04, cy - h * 0.04, h * 0.08, h * 0.08)
        }
      },
    },
  ],
}

export interface BusVariant {
  model: BusModelId
  geometry: THREE.BufferGeometry
  halfL: number
}

interface PanelResources {
  panel: LiveryPanel
  geometry: THREE.PlaneGeometry
  material: THREE.MeshLambertMaterial
  texture: THREE.Texture
}

/** Every bus model: bodies for the player and traffic, plus the painted side panels. */
export class BusFleet {
  readonly npcVariants: BusVariant[]
  private playerBodies = new Map<BusModelId, THREE.BufferGeometry>()
  private wheels = new Map<BusModelId, THREE.BufferGeometry>()
  private panels = new Map<BusModelId, PanelResources[]>()
  private rearBoards = new Map<BusModelId, Omit<PanelResources, 'panel'>>()

  constructor(font: string) {
    const classic = (main: string, stripe: string, trim: string): BusVariant => ({
      model: 'classic',
      geometry: busBodyGeometry(main, stripe, trim, true),
      halfL: 5,
    })
    const make = (model: BusModelId): BusVariant => ({
      model,
      geometry: buildBus(model, true),
      halfL: getBusModel(model).halfL,
    })
    this.npcVariants = [
      classic('#1f4e9c', '#f6b21b', '#c8102e'),
      classic('#0b6e4f', '#f4f1ea', '#f6b21b'),
      classic('#e76f51', '#1d3557', '#2a9d8f'),
      make('rainbow'),
      make('brtc'),
      make('vip'),
      make('mohila'),
      make('romjan'),
    ]

    for (const m of BUS_MODELS) {
      this.playerBodies.set(m.id, buildBus(m.id, false))
      this.wheels.set(m.id, wheelGeometry(m.wheelRadius, 0.36))
      this.panels.set(
        m.id,
        LIVERIES[m.id].map((panel) => {
          const label = createLabelTexture(panel.px[0], panel.px[1])
          panel.draw(label.ctx, panel.px[0], panel.px[1], font)
          label.texture.needsUpdate = true
          return {
            panel,
            geometry: new THREE.PlaneGeometry(panel.width, panel.height),
            material: new THREE.MeshLambertMaterial({ map: label.texture }),
            texture: label.texture,
          }
        }),
      )
      this.rearBoards.set(m.id, createRearBoard(m.id, font))
    }
  }

  /** Bus traffic picks one of these: the new models turn up as often as the classic colours combined. */
  pickNpcVariant() {
    const roll = Math.random()
    if (roll < 0.4) return this.npcVariants[Math.floor(Math.random() * 3)]
    return this.npcVariants[3 + Math.floor(Math.random() * (this.npcVariants.length-3))]
  }

  playerBody(id: BusModelId) {
    return this.playerBodies.get(id) as THREE.BufferGeometry
  }

  playerWheel(id: BusModelId) {
    return this.wheels.get(id) as THREE.BufferGeometry
  }

  /** Stick the painted livery panels on both sides of a bus. Returns the added meshes. */
  decorate(root: THREE.Object3D, id: BusModelId, hasFrontBoard = false) {
    const added: THREE.Mesh[] = []
    for (const { panel, geometry, material } of this.panels.get(id) ?? []) {
      for (const side of [-1, 1]) {
        const mesh = new THREE.Mesh(geometry, material)
        mesh.position.set(side * SIDE_X, panel.y, panel.z)
        mesh.rotation.y = side * (Math.PI / 2)
        root.add(mesh)
        added.push(mesh)
      }
    }
    const rear = this.rearBoards.get(id)
    if (rear) {
      const m = getBusModel(id)
      const mesh = new THREE.Mesh(rear.geometry, rear.material)
      mesh.position.set(0, m.rearY, m.halfL + (id === 'romjan' ? .09 : .07))
      root.add(mesh)
      added.push(mesh)
      if (id === 'romjan' && !hasFrontBoard) {
        const front = new THREE.Mesh(rear.geometry, rear.material)
        front.rotation.y = Math.PI
        front.position.set(0, m.boardY, -m.halfL - .09)
        root.add(front)
        added.push(front)
      }
    }
    return added
  }

  dispose() {
    for (const v of this.npcVariants) v.geometry.dispose()
    for (const g of this.playerBodies.values()) g.dispose()
    for (const g of this.wheels.values()) g.dispose()
    for (const r of this.rearBoards.values()) {
      r.geometry.dispose()
      r.material.dispose()
      r.texture.dispose()
    }
    for (const list of this.panels.values()) {
      for (const p of list) {
        p.geometry.dispose()
        p.material.dispose()
        p.texture.dispose()
      }
    }
  }
}

function buildBus(id: BusModelId, withWheels: boolean) {
  if (id === 'rainbow') return rainbowGeometry(withWheels)
  if (id === 'mohila') return brtcGeometry(withWheels,true)
  if (id === 'romjan') return romjanGeometry(withWheels)
  if (id === 'brtc') return brtcGeometry(withWheels)
  if (id === 'vip') return vipGeometry(withWheels)
  return busBodyGeometry('#c8102e', '#f6b21b', '#0b6e4f', withWheels)
}

/** The company name painted on a board across the back of every bus. */
function createRearBoard(id: BusModelId, font: string) {
  const m = getBusModel(id)
  const label = createLabelTexture(512, 112)
  const { ctx } = label
  const { width, height } = ctx.canvas
  ctx.fillStyle = m.rearColors.board
  ctx.fillRect(0, 0, width, height)
  ctx.strokeStyle = m.rearColors.edge
  ctx.lineWidth = 8
  ctx.strokeRect(6, 6, width - 12, height - 12)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = m.rearColors.text
  const latin = /^[A-Za-z ]+$/.test(m.rearName)
  drawFitted(ctx, m.rearName, width / 2, height / 2 + (latin ? 2 : 6), width - 50, latin ? 80 : 70, 800, font)
  label.texture.needsUpdate = true
  return {
    geometry: new THREE.PlaneGeometry(2.0, 0.44),
    material: new THREE.MeshLambertMaterial({ map: label.texture }),
    texture: label.texture,
  }
}
