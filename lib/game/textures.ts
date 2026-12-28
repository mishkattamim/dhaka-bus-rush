import * as THREE from 'three'

export const SIGN_COLS = 2
export const SIGN_ROWS = 8

export const SIGNS = [
  { text: 'মায়ের দোয়া হোটেল', sub: 'MAYER DOA HOTEL', bg: '#c8102e', fg: '#fff6d5' },
  { text: 'রহমান স্টোর', sub: 'RAHMAN STORE', bg: '#0b6e4f', fg: '#fff6d5' },
  { text: 'চা স্টল', sub: 'TEA STALL', bg: '#f6b21b', fg: '#1a1423' },
  { text: 'নিউ ফার্মেসী', sub: 'NEW PHARMACY', bg: '#1f4e9c', fg: '#ffffff' },
  { text: 'মোবাইল সার্ভিসিং', sub: 'MOBILE SERVICING', bg: '#1a1423', fg: '#f6b21b' },
  { text: 'বিরিয়ানি হাউস', sub: 'BIRYANI HOUSE', bg: '#e76f51', fg: '#ffffff' },
  { text: 'জেনারেল স্টোর', sub: 'GENERAL STORE', bg: '#2a9d8f', fg: '#ffffff' },
  { text: 'নিউ টেইলার্স', sub: 'NEW TAILORS', bg: '#6a4c93', fg: '#ffffff' },
  { text: 'কাচ্চি ঘর', sub: 'KACCHI GHOR', bg: '#9b2226', fg: '#ffd166' },
  { text: 'ফ্লেক্সিলোড', sub: 'FLEXILOAD • MOBILE BANKING', bg: '#d81b60', fg: '#ffffff' },
  { text: 'মিষ্টি ভান্ডার', sub: 'SWEETS', bg: '#ffd166', fg: '#9b2226' },
  { text: 'লন্ড্রি', sub: 'LAUNDRY', bg: '#457b9d', fg: '#ffffff' },
  { text: 'জেন্টস পার্লার', sub: 'GENTS PARLOUR', bg: '#264653', fg: '#e9c46a' },
  { text: 'ইলেকট্রনিক্স', sub: 'ELECTRONICS', bg: '#1d3557', fg: '#a8dadc' },
  { text: 'বই ঘর', sub: 'BOOK HOUSE', bg: '#606c38', fg: '#fefae0' },
  { text: 'ডায়াগনস্টিক সেন্টার', sub: 'DIAGNOSTIC CENTRE', bg: '#f4f1ea', fg: '#c8102e' },
]

export function signUvRect(index: number) {
  const col = index % SIGN_COLS
  const row = Math.floor(index / SIGN_COLS)
  const inset = 0.002
  return {
    u0: col / SIGN_COLS + inset,
    v0: 1 - (row + 1) / SIGN_ROWS + inset,
    du: 1 / SIGN_COLS - inset * 2,
    dv: 1 / SIGN_ROWS - inset * 2,
  }
}

export function drawFitted(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  size: number,
  weight: number,
  font: string,
) {
  let current = size
  ctx.font = `${weight} ${current}px ${font}`
  while (ctx.measureText(text).width > maxWidth && current > 10) {
    current -= 2
    ctx.font = `${weight} ${current}px ${font}`
  }
  ctx.fillText(text, x, y)
}

function toTexture(canvas: HTMLCanvasElement) {
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

export function createSignAtlas(font: string) {
  const cellW = 512
  const cellH = 128
  const canvas = document.createElement('canvas')
  canvas.width = cellW * SIGN_COLS
  canvas.height = cellH * SIGN_ROWS
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas unavailable')
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  SIGNS.forEach((sign, i) => {
    const x = (i % SIGN_COLS) * cellW
    const y = Math.floor(i / SIGN_COLS) * cellH
    ctx.fillStyle = sign.bg
    ctx.fillRect(x, y, cellW, cellH)
    ctx.strokeStyle = sign.fg
    ctx.lineWidth = 6
    ctx.strokeRect(x + 9, y + 9, cellW - 18, cellH - 18)
    ctx.fillStyle = sign.fg
    drawFitted(ctx, sign.text, x + cellW / 2, y + 56, cellW - 50, 58, 700, font)
    drawFitted(ctx, sign.sub, x + cellW / 2, y + 100, cellW - 60, 20, 600, font)
  })
  return toTexture(canvas)
}

/** A 2x2 grid of window cells; tinted per building through vertex colours. */
export function createFacadeTexture(emission = false) {
  const size = 256
  const cell = size / 2
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas unavailable')

  ctx.fillStyle = emission ? '#000000' : '#f2f0ec'
  ctx.fillRect(0, 0, size, size)

  const variants = [
    { glass: '#3b4a57', extra: 'grill' },
    { glass: '#46525c', extra: 'ac' },
    { glass: '#d9b56a', extra: 'lit' },
    { glass: '#5f8a6b', extra: 'shutter' },
  ]

  variants.forEach((variant, i) => {
    const ox = (i % 2) * cell
    const oy = Math.floor(i / 2) * cell
    if (emission) {
      if (variant.extra === 'lit') {
        ctx.fillStyle = '#ffcd83'
        ctx.fillRect(ox + 26, oy + 24, 76, 60)
        ctx.fillStyle = '#161412'
        for (let x = 36; x < 100; x += 12) ctx.fillRect(ox + x - 1, oy + 24, 3, 60)
      }
      return
    }
    // grime streak at the slab line
    ctx.fillStyle = 'rgba(80, 70, 60, 0.18)'
    ctx.fillRect(ox, oy + cell - 14, cell, 14)
    ctx.fillStyle = 'rgba(80, 70, 60, 0.08)'
    ctx.fillRect(ox + 20, oy + 92, 6, 30)

    ctx.fillStyle = '#ffffff'
    ctx.fillRect(ox + 20, oy + 18, 88, 72)
    ctx.fillStyle = variant.glass
    ctx.fillRect(ox + 26, oy + 24, 76, 60)

    ctx.strokeStyle = '#3d3d3d'
    ctx.lineWidth = 3
    if (variant.extra === 'grill' || variant.extra === 'lit') {
      for (let gx = ox + 36; gx < ox + 100; gx += 12) {
        ctx.beginPath()
        ctx.moveTo(gx, oy + 24)
        ctx.lineTo(gx, oy + 84)
        ctx.stroke()
      }
    }
    if (variant.extra === 'shutter') {
      ctx.strokeStyle = 'rgba(20, 40, 25, 0.5)'
      for (let gy = oy + 30; gy < oy + 84; gy += 7) {
        ctx.beginPath()
        ctx.moveTo(ox + 26, gy)
        ctx.lineTo(ox + 102, gy)
        ctx.stroke()
      }
    }
    if (variant.extra === 'ac') {
      ctx.fillStyle = '#e6e6e6'
      ctx.fillRect(ox + 70, oy + 64, 36, 26)
      ctx.strokeStyle = '#9a9a9a'
      ctx.strokeRect(ox + 70, oy + 64, 36, 26)
    }
    // ledge below the window
    ctx.fillStyle = '#d6d2ca'
    ctx.fillRect(ox + 14, oy + 90, 100, 6)
  })

  const texture = toTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  return texture
}

export function createLabelTexture(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas unavailable')
  const texture = toTexture(canvas)
  return { canvas, ctx, texture }
}

export function drawRouteBoard(ctx: CanvasRenderingContext2D, font: string) {
  const { width, height } = ctx.canvas
  ctx.fillStyle = '#1a1423'
  ctx.fillRect(0, 0, width, height)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#ff9f1c'
  drawFitted(ctx, 'মিরপুর ⇄ মতিঝিল', width / 2, height / 2 + 2, width - 30, 64, 700, font)
}

/** The painted banner above every Dhaka bus windscreen. */
export function drawCockpitBanner(ctx: CanvasRenderingContext2D, font: string) {
  const { width, height } = ctx.canvas
  ctx.fillStyle = '#0b6e4f'
  ctx.fillRect(0, 0, width, height)
  ctx.strokeStyle = '#f6b21b'
  ctx.lineWidth = 6
  ctx.strokeRect(5, 5, width - 10, height - 10)
  for (const cx of [44, width - 44]) {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2
      ctx.fillStyle = '#e2136e'
      ctx.beginPath()
      ctx.arc(cx + Math.cos(a) * 13, height / 2 + Math.sin(a) * 13, 9, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.fillStyle = '#f6b21b'
    ctx.beginPath()
    ctx.arc(cx, height / 2, 8, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#fff6d5'
  drawFitted(ctx, 'আল্লাহ ভরসা · মিরপুর ⇄ মতিঝিল', width / 2, height / 2 + 2, width - 140, 52, 700, font)
}

export const MURAL_COLS = 4
export const MURAL_ROWS = 2
export const MURAL_COUNT = MURAL_COLS * MURAL_ROWS

export function muralUvRect(index: number) {
  const col = index % MURAL_COLS
  const row = Math.floor(index / MURAL_COLS)
  const inset = 0.003
  return {
    u0: col / MURAL_COLS + inset,
    v0: 1 - (row + 1) / MURAL_ROWS + inset,
    du: 1 / MURAL_COLS - inset * 2,
    dv: 1 / MURAL_ROWS - inset * 2,
  }
}

type Ctx = CanvasRenderingContext2D

function shapla(ctx: Ctx, cx: number, cy: number, r: number, petal: string, heart: string) {
  for (let ring = 0; ring < 2; ring++) {
    const n = ring === 0 ? 10 : 7
    const rr = ring === 0 ? r : r * 0.62
    ctx.fillStyle = ring === 0 ? petal : '#fff6e0'
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + ring * 0.3
      ctx.save()
      ctx.translate(cx + Math.cos(a) * rr * 0.55, cy + Math.sin(a) * rr * 0.55)
      ctx.rotate(a)
      ctx.beginPath()
      ctx.ellipse(0, 0, rr * 0.5, rr * 0.2, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }
  }
  ctx.fillStyle = heart
  ctx.beginPath()
  ctx.arc(cx, cy, r * 0.22, 0, Math.PI * 2)
  ctx.fill()
}

function zigzagBand(ctx: Ctx, x: number, y: number, w: number, h: number, a: string, b: string) {
  ctx.fillStyle = a
  ctx.fillRect(x, y, w, h)
  ctx.fillStyle = b
  const step = h
  for (let i = 0; i < w / step; i++) {
    ctx.beginPath()
    ctx.moveTo(x + i * step, y + h)
    ctx.lineTo(x + i * step + step / 2, y)
    ctx.lineTo(x + (i + 1) * step, y + h)
    ctx.fill()
  }
}

function dots(ctx: Ctx, x: number, y: number, w: number, h: number, color: string, gap: number) {
  ctx.fillStyle = color
  for (let yy = y + gap / 2; yy < y + h; yy += gap) {
    for (let xx = x + gap / 2 + ((yy / gap) % 2) * (gap / 2); xx < x + w; xx += gap) {
      ctx.beginPath()
      ctx.arc(xx, yy, gap * 0.14, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

function boat(ctx: Ctx, cx: number, cy: number, s: number, hull: string, sail: string) {
  ctx.fillStyle = hull
  ctx.beginPath()
  ctx.moveTo(cx - s, cy)
  ctx.quadraticCurveTo(cx, cy + s * 0.45, cx + s, cy)
  ctx.lineTo(cx + s * 0.7, cy + s * 0.12)
  ctx.lineTo(cx - s * 0.7, cy + s * 0.12)
  ctx.fill()
  ctx.fillStyle = sail
  ctx.beginPath()
  ctx.moveTo(cx - s * 0.05, cy - s * 0.05)
  ctx.lineTo(cx - s * 0.05, cy - s * 1.1)
  ctx.lineTo(cx + s * 0.65, cy - s * 0.1)
  ctx.fill()
}

function waves(ctx: Ctx, x: number, y: number, w: number, color: string, amp: number) {
  ctx.strokeStyle = color
  ctx.lineWidth = 5
  ctx.beginPath()
  for (let xx = 0; xx <= w; xx += 4) ctx.lineTo(x + xx, y + Math.sin(xx / 14) * amp)
  ctx.stroke()
}

function sun(ctx: Ctx, cx: number, cy: number, r: number, color: string) {
  ctx.fillStyle = color
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(a) * r * 0.9, cy + Math.sin(a) * r * 0.9)
    ctx.lineTo(cx + Math.cos(a + 0.12) * r * 1.5, cy + Math.sin(a + 0.12) * r * 1.5)
    ctx.lineTo(cx + Math.cos(a + 0.24) * r * 0.9, cy + Math.sin(a + 0.24) * r * 0.9)
    ctx.fill()
  }
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fill()
}

function fish(ctx: Ctx, cx: number, cy: number, s: number, color: string, eye: string) {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.ellipse(cx, cy, s, s * 0.42, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.moveTo(cx + s * 0.85, cy)
  ctx.lineTo(cx + s * 1.45, cy - s * 0.45)
  ctx.lineTo(cx + s * 1.45, cy + s * 0.45)
  ctx.fill()
  ctx.fillStyle = eye
  ctx.beginPath()
  ctx.arc(cx - s * 0.55, cy - s * 0.08, s * 0.1, 0, Math.PI * 2)
  ctx.fill()
}

function peacock(ctx: Ctx, cx: number, cy: number, s: number) {
  const fan = ['#0b6e4f', '#1f9e89', '#2f6bff', '#0b6e4f', '#1f9e89']
  for (let i = 0; i < 11; i++) {
    const a = Math.PI + (i / 10) * Math.PI
    const fx = cx + Math.cos(a) * s
    const fy = cy + Math.sin(a) * s
    ctx.strokeStyle = '#0b6e4f'
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.moveTo(cx, cy)
    ctx.lineTo(fx, fy)
    ctx.stroke()
    ctx.fillStyle = fan[i % fan.length]
    ctx.beginPath()
    ctx.ellipse(fx, fy, s * 0.17, s * 0.24, a + Math.PI / 2, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#f6b21b'
    ctx.beginPath()
    ctx.arc(fx, fy, s * 0.08, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#17121f'
    ctx.beginPath()
    ctx.arc(fx, fy, s * 0.035, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.fillStyle = '#1f4e9c'
  ctx.beginPath()
  ctx.ellipse(cx, cy + s * 0.15, s * 0.22, s * 0.36, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.arc(cx, cy - s * 0.32, s * 0.12, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#f6b21b'
  ctx.beginPath()
  ctx.moveTo(cx - s * 0.12, cy - s * 0.32)
  ctx.lineTo(cx - s * 0.28, cy - s * 0.28)
  ctx.lineTo(cx - s * 0.12, cy - s * 0.25)
  ctx.fill()
}

function tigerStripes(ctx: Ctx, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = '#ef8a17'
  ctx.fillRect(x, y, w, h)
  ctx.fillStyle = '#17121f'
  for (let i = 0; i < 9; i++) {
    const yy = y + (i + 0.5) * (h / 9)
    ctx.beginPath()
    ctx.moveTo(x, yy - 10)
    ctx.quadraticCurveTo(x + w * 0.35, yy + 6, x + w * 0.55, yy - 2)
    ctx.quadraticCurveTo(x + w * 0.3, yy + 18, x, yy + 10)
    ctx.fill()
    ctx.beginPath()
    ctx.moveTo(x + w, yy + 4)
    ctx.quadraticCurveTo(x + w * 0.62, yy + 20, x + w * 0.45, yy + 12)
    ctx.quadraticCurveTo(x + w * 0.7, yy, x + w, yy - 8)
    ctx.fill()
  }
}

function alpana(ctx: Ctx, cx: number, cy: number, r: number) {
  ctx.strokeStyle = '#fff6e0'
  ctx.lineWidth = 5
  for (let k = 1; k <= 3; k++) {
    ctx.beginPath()
    ctx.arc(cx, cy, (r * k) / 3, 0, Math.PI * 2)
    ctx.stroke()
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    ctx.beginPath()
    ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, r * 0.22, a + Math.PI * 0.5, a + Math.PI * 1.5)
    ctx.stroke()
  }
}

function muralText(ctx: Ctx, text: string, x: number, y: number, w: number, size: number, fill: string, stroke: string, font: string) {
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  let current = size
  ctx.font = `700 ${current}px ${font}`
  while (ctx.measureText(text).width > w && current > 12) {
    current -= 2
    ctx.font = `700 ${current}px ${font}`
  }
  ctx.strokeStyle = stroke
  ctx.lineWidth = Math.max(4, current * 0.14)
  ctx.strokeText(text, x, y)
  ctx.fillStyle = fill
  ctx.fillText(text, x, y)
}

/**
 * Hand-painted murals like the ones on the Moghbazar and Mayor Hanif flyover pillars:
 * rickshaw-art borders, shapla flowers, boats on the river, peacocks and Bangla slogans.
 */
export function createMuralAtlas(font: string) {
  const cw = 256
  const ch = 640
  const canvas = document.createElement('canvas')
  canvas.width = cw * MURAL_COLS
  canvas.height = ch * MURAL_ROWS
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas unavailable')

  const painters: ((x: number, y: number) => void)[] = [
    // shapla and "আমার ঢাকা"
    (x, y) => {
      ctx.fillStyle = '#e2136e'
      ctx.fillRect(x, y, cw, ch)
      zigzagBand(ctx, x, y, cw, 34, '#f6b21b', '#0b6e4f')
      zigzagBand(ctx, x, y + ch - 34, cw, 34, '#f6b21b', '#0b6e4f')
      dots(ctx, x, y + 34, cw, ch - 68, 'rgba(255,246,224,0.25)', 26)
      shapla(ctx, x + cw / 2, y + 210, 96, '#f6b21b', '#c8102e')
      shapla(ctx, x + 60, y + 430, 48, '#fff6e0', '#0b6e4f')
      shapla(ctx, x + 196, y + 470, 52, '#2f6bff', '#f6b21b')
      muralText(ctx, 'আমার ঢাকা', x + cw / 2, y + 560, cw - 30, 54, '#fff6e0', '#17121f', font)
    },
    // river, boat and sun
    (x, y) => {
      const sky = ctx.createLinearGradient(x, y, x, y + ch)
      sky.addColorStop(0, '#f6b21b')
      sky.addColorStop(0.55, '#e76f51')
      sky.addColorStop(0.56, '#1f4e9c')
      sky.addColorStop(1, '#0b3d6b')
      ctx.fillStyle = sky
      ctx.fillRect(x, y, cw, ch)
      sun(ctx, x + cw / 2, y + 170, 56, '#fff1b8')
      boat(ctx, x + cw / 2, y + 360, 92, '#5b2a12', '#fff6e0')
      for (let i = 0; i < 6; i++) waves(ctx, x, y + 400 + i * 38, cw, i % 2 ? '#a8dadc' : '#fff6e0', 6)
      muralText(ctx, 'নদীমাতৃক দেশ', x + cw / 2, y + 70, cw - 30, 40, '#17121f', '#fff6e0', font)
    },
    // peacock on bottle green
    (x, y) => {
      ctx.fillStyle = '#f4f1ea'
      ctx.fillRect(x, y, cw, ch)
      ctx.fillStyle = '#0b6e4f'
      ctx.fillRect(x + 14, y + 14, cw - 28, ch - 28)
      zigzagBand(ctx, x + 14, y + 14, cw - 28, 28, '#c8102e', '#f6b21b')
      peacock(ctx, x + cw / 2, y + 340, 110)
      muralText(ctx, 'সোনার বাংলা', x + cw / 2, y + 540, cw - 40, 50, '#f6b21b', '#17121f', font)
    },
    // royal bengal tiger stripes
    (x, y) => {
      tigerStripes(ctx, x, y, cw, ch)
      ctx.fillStyle = '#fff6e0'
      ctx.fillRect(x + 20, y + 250, cw - 40, 140)
      ctx.strokeStyle = '#17121f'
      ctx.lineWidth = 6
      ctx.strokeRect(x + 20, y + 250, cw - 40, 140)
      muralText(ctx, 'বাঘের দেশ', x + cw / 2, y + 300, cw - 60, 46, '#c8102e', '#fff6e0', font)
      muralText(ctx, 'ROYAL BENGAL', x + cw / 2, y + 352, cw - 60, 26, '#17121f', '#fff6e0', font)
    },
    // fish and alpana on teal
    (x, y) => {
      ctx.fillStyle = '#1f9e89'
      ctx.fillRect(x, y, cw, ch)
      alpana(ctx, x + cw / 2, y + 160, 80)
      fish(ctx, x + 110, y + 340, 60, '#f6b21b', '#17121f')
      fish(ctx, x + 140, y + 440, 46, '#e2136e', '#fff6e0')
      fish(ctx, x + 90, y + 520, 36, '#fff6e0', '#17121f')
      zigzagBand(ctx, x, y + ch - 40, cw, 40, '#17121f', '#f6b21b')
      muralText(ctx, 'মাছে ভাতে বাঙালি', x + cw / 2, y + 40, cw - 24, 36, '#fff6e0', '#17121f', font)
    },
    // red and yellow rickshaw-art panel
    (x, y) => {
      ctx.fillStyle = '#c8102e'
      ctx.fillRect(x, y, cw, ch)
      for (let i = 0; i < 6; i++) {
        zigzagBand(ctx, x, y + i * 110, cw, 22, '#f6b21b', '#2f6bff')
      }
      for (let i = 0; i < 5; i++) {
        const cy = y + 66 + i * 110
        shapla(ctx, x + cw / 2, cy, 36, '#fff6e0', '#0b6e4f')
        shapla(ctx, x + 50, cy, 20, '#f6b21b', '#c8102e')
        shapla(ctx, x + cw - 50, cy, 20, '#f6b21b', '#c8102e')
      }
    },
    // "পরিচ্ছন্ন ঢাকা" with leaves
    (x, y) => {
      ctx.fillStyle = '#f6b21b'
      ctx.fillRect(x, y, cw, ch)
      ctx.fillStyle = '#0b6e4f'
      for (let i = 0; i < 18; i++) {
        const lx = x + 30 + (i % 3) * 98
        const ly = y + 60 + Math.floor(i / 3) * 96
        ctx.save()
        ctx.translate(lx, ly)
        ctx.rotate((i % 2 ? 1 : -1) * 0.7)
        ctx.beginPath()
        ctx.ellipse(0, 0, 34, 14, 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      }
      ctx.fillStyle = '#17121f'
      ctx.fillRect(x, y + 230, cw, 180)
      muralText(ctx, 'পরিচ্ছন্ন', x + cw / 2, y + 290, cw - 30, 54, '#f6b21b', '#17121f', font)
      muralText(ctx, 'ঢাকা', x + cw / 2, y + 360, cw - 30, 64, '#fff6e0', '#17121f', font)
    },
    // blue city skyline with a rickshaw wheel
    (x, y) => {
      ctx.fillStyle = '#2f6bff'
      ctx.fillRect(x, y, cw, ch)
      ctx.fillStyle = '#1d3557'
      const heights = [220, 300, 180, 340, 260, 200]
      heights.forEach((h, i) => ctx.fillRect(x + i * 43, y + ch - h - 60, 40, h))
      ctx.fillStyle = '#f6b21b'
      for (let i = 0; i < 40; i++) {
        ctx.fillRect(x + 6 + (i % 6) * 43 + 10, y + ch - 100 - Math.floor(i / 6) * 34, 10, 14)
      }
      const wx = x + cw / 2
      const wy = y + 190
      ctx.strokeStyle = '#fff6e0'
      ctx.lineWidth = 10
      ctx.beginPath()
      ctx.arc(wx, wy, 84, 0, Math.PI * 2)
      ctx.stroke()
      ctx.lineWidth = 3
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2
        ctx.beginPath()
        ctx.moveTo(wx, wy)
        ctx.lineTo(wx + Math.cos(a) * 84, wy + Math.sin(a) * 84)
        ctx.stroke()
      }
      ctx.fillStyle = '#e2136e'
      ctx.beginPath()
      ctx.arc(wx, wy, 18, 0, Math.PI * 2)
      ctx.fill()
      zigzagBand(ctx, x, y + ch - 60, cw, 60, '#e2136e', '#f6b21b')
      muralText(ctx, 'রিকশা শহর', x + cw / 2, y + 330, cw - 30, 46, '#fff6e0', '#17121f', font)
    },
  ]

  painters.forEach((paint, i) => {
    const x = (i % MURAL_COLS) * cw
    const y = Math.floor(i / MURAL_COLS) * ch
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y, cw, ch)
    ctx.clip()
    paint(x, y)
    // weathering: dust and rain streaks over every mural
    ctx.fillStyle = 'rgba(70, 60, 50, 0.12)'
    for (let s = 0; s < 14; s++) ctx.fillRect(x + Math.random() * cw, y, 3 + Math.random() * 5, ch * (0.3 + Math.random() * 0.6))
    ctx.restore()
  })
  return toTexture(canvas)
}

export const ROAD_SIGN_COLS = 2
export const ROAD_SIGN_ROWS = 4

export const ROAD_SIGNS = [
  { bn: 'স্টাফ রোড', en: 'STAFF ROAD', arrow: '↖' },
  { bn: 'ফার্মগেট', en: 'FARMGATE', arrow: '↑' },
  { bn: 'গুলশান', en: 'GULSHAN', arrow: '↗' },
  { bn: 'বনানী', en: 'BANANI', arrow: '↖' },
  { bn: 'মহাখালী', en: 'MOHAKHALI', arrow: '↑' },
  { bn: 'এয়ারপোর্ট', en: 'AIRPORT', arrow: '↗' },
  { bn: 'ফ্লাইওভার', en: 'FLYOVER · BUS & CAR ONLY', arrow: '↗', flyover: true },
  { bn: 'রিকশা নিষেধ', en: 'NO RICKSHAW · CNG · BIKE', arrow: '', ban: true },
] as const

export function roadSignUvRect(index: number) {
  const col = index % ROAD_SIGN_COLS
  const row = Math.floor(index / ROAD_SIGN_COLS)
  const inset = 0.003
  return {
    u0: col / ROAD_SIGN_COLS + inset,
    v0: 1 - (row + 1) / ROAD_SIGN_ROWS + inset,
    du: 1 / ROAD_SIGN_COLS - inset * 2,
    dv: 1 / ROAD_SIGN_ROWS - inset * 2,
  }
}

/** Green overhead direction boards, as on Airport Road, plus the flyover entry signs. */
export function createRoadSignAtlas(font: string) {
  const cw = 512
  const ch = 256
  const canvas = document.createElement('canvas')
  canvas.width = cw * ROAD_SIGN_COLS
  canvas.height = ch * ROAD_SIGN_ROWS
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas unavailable')
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ROAD_SIGNS.forEach((sign, i) => {
    const x = (i % ROAD_SIGN_COLS) * cw
    const y = Math.floor(i / ROAD_SIGN_COLS) * ch
    const ban = 'ban' in sign && sign.ban
    const flyover = 'flyover' in sign && sign.flyover
    ctx.fillStyle = ban ? '#f4f1ea' : flyover ? '#1f4e9c' : '#0b7a4b'
    ctx.fillRect(x, y, cw, ch)
    ctx.strokeStyle = ban ? '#c8102e' : '#f4f1ea'
    ctx.lineWidth = 10
    ctx.strokeRect(x + 12, y + 12, cw - 24, ch - 24)
    if (ban) {
      // a red no-entry roundel over a rickshaw wheel
      const cx = x + 110
      const cy = y + ch / 2
      ctx.strokeStyle = '#17121f'
      ctx.lineWidth = 6
      ctx.beginPath()
      ctx.arc(cx, cy + 10, 38, 0, Math.PI * 2)
      ctx.stroke()
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2
        ctx.beginPath()
        ctx.moveTo(cx, cy + 10)
        ctx.lineTo(cx + Math.cos(a) * 38, cy + 10 + Math.sin(a) * 38)
        ctx.stroke()
      }
      ctx.strokeStyle = '#c8102e'
      ctx.lineWidth = 16
      ctx.beginPath()
      ctx.arc(cx, cy, 72, 0, Math.PI * 2)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(cx - 50, cy - 50)
      ctx.lineTo(cx + 50, cy + 50)
      ctx.stroke()
      ctx.fillStyle = '#c8102e'
      drawFitted(ctx, sign.bn, x + 345, y + 100, 280, 56, 700, font)
      ctx.fillStyle = '#17121f'
      drawFitted(ctx, sign.en, x + 345, y + 170, 280, 26, 700, font)
      return
    }
    ctx.fillStyle = '#f4f1ea'
    const textX = sign.arrow ? x + cw / 2 - 40 : x + cw / 2
    drawFitted(ctx, sign.bn, textX, y + 98, cw - 160, 76, 700, font)
    drawFitted(ctx, sign.en, textX, y + 178, cw - 160, 38, 700, font)
    if (sign.arrow) {
      ctx.font = `700 120px ${font}`
      ctx.fillText(sign.arrow, x + cw - 90, y + ch / 2 + 6)
    }
  })
  return toTexture(canvas)
}

export function drawStopSign(
  ctx: CanvasRenderingContext2D,
  font: string,
  bn: string,
  en: string,
) {
  const { width, height } = ctx.canvas
  ctx.fillStyle = '#0b6e4f'
  ctx.fillRect(0, 0, width, height)
  ctx.strokeStyle = '#f6b21b'
  ctx.lineWidth = 12
  ctx.strokeRect(10, 10, width - 20, height - 20)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#f6b21b'
  drawFitted(ctx, 'বাস স্টপ  •  BUS STOP', width / 2, 52, width - 60, 30, 700, font)
  ctx.fillStyle = '#fff6e0'
  drawFitted(ctx, bn, width / 2, 128, width - 60, 76, 700, font)
  drawFitted(ctx, en.toUpperCase(), width / 2, 200, width - 60, 34, 600, font)
}
