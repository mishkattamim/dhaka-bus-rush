import * as THREE from 'three'

interface Bubble {
  sprite: THREE.Sprite
  material: THREE.SpriteMaterial
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  texture: THREE.CanvasTexture
  life: number
  follow?: THREE.Object3D
  x: number
  y: number
  z: number
}

const BUBBLE_LIFE = 2.6
const BUBBLE_W = 640
const BUBBLE_H = 200

/** Comic speech bubbles in the 3D scene, so players see the Bangla line being shouted. */
export class SpeechBubbles {
  readonly group = new THREE.Group()
  private bubbles: Bubble[] = []
  private compact = typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse), (max-width: 820px)").matches

  constructor(private font: string) {
    for (let i = 0; i < (this.compact ? 1 : 3); i++) {
      const canvas = document.createElement('canvas')
      canvas.width = BUBBLE_W
      canvas.height = BUBBLE_H
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('2D canvas unavailable')
      const texture = new THREE.CanvasTexture(canvas)
      texture.colorSpace = THREE.SRGBColorSpace
      const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false })
      const sprite = new THREE.Sprite(material)
      sprite.renderOrder = 10
      sprite.visible = false
      this.group.add(sprite)
      this.bubbles.push({ sprite, material, canvas, ctx, texture, life: 0, x: 0, y: 0, z: 0 })
    }
  }

  show(text: string, x: number, y: number, z: number, tone: 'angry' | 'call' = 'angry', follow?: THREE.Object3D) {
    const bubble = this.bubbles.reduce((a, b) => (a.life < b.life ? a : b))
    const { ctx } = bubble
    ctx.clearRect(0, 0, BUBBLE_W, BUBBLE_H)

    const pad = 14
    const bodyH = BUBBLE_H - 52
    const fill = tone === 'call' ? '#f6b21b' : '#fffaf0'
    const ink = '#1a1423'
    ctx.lineJoin = 'round'
    ctx.lineWidth = 8
    ctx.fillStyle = fill
    ctx.strokeStyle = ink
    ctx.beginPath()
    ctx.roundRect(pad, pad, BUBBLE_W - pad * 2, bodyH, 36)
    ctx.moveTo(BUBBLE_W / 2 - 30, pad + bodyH - 2)
    ctx.lineTo(BUBBLE_W / 2 - 4, BUBBLE_H - 10)
    ctx.lineTo(BUBBLE_W / 2 + 18, pad + bodyH - 2)
    ctx.fill()
    ctx.stroke()
    // cover the stroke where the tail meets the body
    ctx.fillRect(BUBBLE_W / 2 - 26, pad + bodyH - 10, 40, 10)

    ctx.fillStyle = ink
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    let size = 58
    ctx.font = `700 ${size}px ${this.font}`
    while (ctx.measureText(text).width > BUBBLE_W - pad * 2 - 40 && size > 22) {
      size -= 2
      ctx.font = `700 ${size}px ${this.font}`
    }
    ctx.fillText(text, BUBBLE_W / 2, pad + bodyH / 2 + 4)
    bubble.texture.needsUpdate = true

    bubble.follow = follow
    bubble.life = BUBBLE_LIFE
    bubble.x = x
    bubble.y = y
    bubble.z = z
    bubble.sprite.visible = true
  }

  clear() {
    for (const b of this.bubbles) {
      b.sprite.visible = false
      b.life = 0
      b.follow = undefined
    }
  }

  flip(zc: number) {
    for (const b of this.bubbles) {
      b.x = -b.x
      b.z = 2 * zc - b.z
    }
  }

  update(dt: number) {
    for (const b of this.bubbles) {
      if (b.life <= 0) continue
      b.life -= dt
      const age = BUBBLE_LIFE - b.life
      const pop = age < 0.18 ? 0.6 + (age / 0.18) * 0.4 + Math.sin((age / 0.18) * Math.PI) * 0.15 : 1
      const scale = (this.compact ? 2.6 : 4.2) * pop
      b.sprite.scale.set(scale, scale * (BUBBLE_H / BUBBLE_W), 1)
      if (b.follow) {
        const p = b.follow.position
        b.sprite.position.set(p.x, p.y+b.y+age*.25, p.z)
      } else b.sprite.position.set(b.x, b.y + age * 0.25, b.z)
      b.material.opacity = Math.min(1, b.life / 0.35)
      if (b.life <= 0) {
        b.sprite.visible = false
        b.follow = undefined
      }
    }
  }

  dispose() {
    for (const b of this.bubbles) {
      b.texture.dispose()
      b.material.dispose()
    }
  }
}
