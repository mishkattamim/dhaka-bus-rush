import * as THREE from 'three'
import { PartBuilder, type Transform } from './geo'
import { clamp, rand } from './constants'

interface Range { first: number; count: number }
interface Post {
  z: number
  floor: number
  height: number
  sign?: string
  shaft: Range
  bulbs: Range
  lights: Divider
  broken: boolean
}

function lampModel(sign?: string) {
  const pole = new PartBuilder(), lamps = new PartBuilder()
  if (sign) {
    pole.cyl(.1,.16,6.4,6,'#b8b2a7',{y:3.2})
    pole.box(.5,.7,.04,sign,{y:4.2,z:.12})
    for (const s of [-1,1]) {
      pole.box(1.7,.08,.08,'#8d877c',{x:s*.85,y:6.3,rz:s*-.12})
      lamps.box(.5,.12,.26,'#fff',{x:s*1.65,y:6.12})
    }
  } else {
    pole.cyl(.07,.09,4.2,6,'#8d877c',{y:2.1})
    for (const s of [-1,1]) {
      pole.box(1.4,.07,.07,'#8d877c',{x:s*.7,y:4.15})
      lamps.box(.45,.12,.25,'#fff',{x:s*1.35,y:4.05})
    }
  }
  return { pole, lamps }
}

const vertical = new THREE.Vector3(0,1,0)
const lateral = new THREE.Vector3(1,0,0)
const turn = new THREE.Quaternion()

/** A broken shaft pivots at the mounting bolts, then bounces and skids.
 * Its parent is the road chunk, so it survives turns and world flips. */
class FallingPost {
  private angle = 0
  private omega: number
  private age = 0
  private yaw: number
  private landing: number
  private slide = 0
  private slip = 0
  private mesh: THREE.Mesh

  constructor(private post: Post, parent: THREE.Object3D, material: THREE.Material | THREE.Material[],
    private x: number, vx: number, vz: number, grade: number) {
    const { pole, lamps } = lampModel(post.sign)
    const lenses = lamps.build()
    lenses.getAttribute('color').array.fill(.19)
    pole.addTemplate(lenses)
    lenses.dispose()
    pole.cyl(.16,.14,.17,6,'#40382d',{y:.08})
    this.mesh = new THREE.Mesh(pole.build(),material)
    this.mesh.castShadow = this.mesh.receiveShadow = true
    this.mesh.position.set(x,post.floor+post.height,post.z)
    parent.add(this.mesh)

    // Deflect to the side of the lane even if the bus struck dead centre.
    this.yaw = Math.atan2((Math.sign(vx)||1)*Math.max(2,Math.abs(vx)), clamp(vz*.32,-3,3))
    this.omega = 1.2 + Math.min(1.7, Math.hypot(vx,vz)*.075)
    this.landing = Math.PI/2 - Math.atan(grade*Math.cos(this.yaw))
  }

  step(dt: number) {
    this.age += dt
    const length = this.post.sign ? 6.4 : 4.2
    this.omega += (1.5*9.81/length)*Math.sin(this.angle)*dt
    this.angle += this.omega*dt
    if (this.angle >= this.landing) {
      this.angle = this.landing
      if (!this.slide) this.slip = 1.7
      this.omega = this.omega > .45 ? -this.omega*.21 : 0
    }
    this.slide += this.slip*dt
    this.slip *= Math.exp(-3.8*dt)
    const t = this.angle/this.landing
    const drop = THREE.MathUtils.smoothstep(t,.22,1)
    this.mesh.position.set(this.x + Math.sin(this.yaw)*this.slide,
      this.post.floor + THREE.MathUtils.lerp(this.post.height,.19,drop),
      this.post.z + Math.cos(this.yaw)*this.slide)
    // Twist as the mounting breaks, so both arms settle flat on the asphalt.
    this.mesh.quaternion.setFromAxisAngle(vertical,this.yaw)
      .multiply(turn.setFromAxisAngle(lateral,this.angle))
      .multiply(turn.setFromAxisAngle(vertical,-this.yaw*(1-drop)))
    return this.age < 3
  }
}

/** Keep the divider batched, but remember the vertex range of each breakable piece. */
export class Divider extends PartBuilder {
  private pieces: {z: number; first: number; count: number}[] = []
  private count = 0
  readonly posts: Post[] = []
  private falling: FallingPost[] = []

  // Keep poles separate from the curb pieces. A scrape may break the
  // surrounding railing without touching the actual lamp post.
  private addRange(geometry: THREE.BufferGeometry, z: number, y: number) {
    const range = {first: this.count, count: geometry.attributes.position.count}
    this.count += range.count
    super.addTemplate(geometry, {z,y})
    geometry.dispose()
    return range
  }

  addPost(z: number, floor: number, height: number, lights: Divider, sign?: string) {
    const {pole, lamps} = lampModel(sign)
    const foot = new PartBuilder()
    foot.box(.34,height,.34,'#77736b',{y:height/2})
    foot.cyl(.1,.14,.11,6,'#433d35',{y:height,rz:.2})
    this.addRange(foot.build(),z,floor)
    const shaft = this.addRange(pole.build(),z,floor+height)
    const bulbs = lights.addRange(lamps.build(),z,floor+height)
    this.posts.push({z,floor,height,lights,shaft,bulbs,sign,broken:false})
  }

  private removeRange(range: Range) {
    if (!this.mesh) return
    const p = this.mesh.geometry.attributes.position
    for (let i=range.first; i<range.first+range.count; i++) p.setXYZ(i,0,0,0)
    p.needsUpdate = true
  }

  knockDown(post: Post, x: number, vx: number, vz: number, grade: number) {
    if (post.broken || !this.mesh?.parent) return
    post.broken = true
    this.removeRange(post.shaft)
    post.lights.removeRange(post.bulbs)
    this.falling.push(new FallingPost(post,this.mesh.parent,this.mesh.material,x,vx,vz,grade))
  }

  updatePosts(dt: number) {
    if (this.falling.length) this.falling = this.falling.filter(p => p.step(dt))
  }
  private mesh?: THREE.Mesh

  override add(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, t: Transform = {}) {
    const count = geo.index?.count ?? geo.attributes.position.count
    this.pieces.push({ z: t.z ?? 0, first: this.count, count })
    this.count += count
    return super.add(geo, color, t)
  }

  override box(w: number, h: number, d: number, color: THREE.ColorRepresentation, t: Transform = {}) {
    const n = t.rx ? 1 : Math.ceil(d / 2)
    for (let i = 0; i < n; i++) super.box(w, h, d/n, color, {
      ...t, z: (t.z ?? 0) + d*((i+.5)/n-.5),
    })
    return this
  }

  attach(parent: THREE.Group, material: THREE.Material) {
    if (this.isEmpty) return
    this.mesh = new THREE.Mesh(this.build(), material)
    this.mesh.castShadow = this.mesh.receiveShadow = true
    parent.add(this.mesh)
  }

  breach(z: number, radius: number) {
    if (!this.mesh) return false
    const p = this.mesh.geometry.attributes.position
    let changed = false
    for (const piece of this.pieces) {
      if (!piece.count || Math.abs(piece.z-z) > radius) continue
      // Collapse every triangle of this piece, preserving the other offsets.
      for (let i=piece.first; i<piece.first+piece.count; i++) p.setXYZ(i,0,0,0)
      piece.count = 0
      changed = true
    }
    if (changed) p.needsUpdate = true
    return changed
  }
}

export class Rubble {
  readonly group = new THREE.Group()
  private block = new THREE.BoxGeometry(.38,.22,.28)
  private materials = ['#efbc27','#393838','#9e998c'].map(color => new THREE.MeshLambertMaterial({color}))
  private pieces = Array.from({length:48}, (_,i) => {
    const mesh = new THREE.Mesh(this.block,this.materials[i%3])
    mesh.visible = false
    this.group.add(mesh)
    return { mesh, v:new THREE.Vector3(), floor:0, age:0 }
  })
  private index = 0

  hit(z:number, floor:number, direction:number) {
    for(let i=0;i<12;i++) {
      const p = this.pieces[this.index++ % this.pieces.length]
      p.mesh.visible = true
      p.mesh.position.set(0,floor+.5,z+rand(-1.5,1.5))
      p.v.set(direction*rand(1,5),rand(1,4),rand(-4,4))
      p.age = 0
      p.floor = floor
      p.mesh.scale.setScalar(rand(.65,1.3))
    }
  }

  update(dt:number) {
    for(const p of this.pieces) {
      if(!p.mesh.visible) continue
      p.age += dt
      p.v.y -= 12*dt
      p.mesh.position.addScaledVector(p.v,dt)
      if (p.mesh.position.y < p.floor+.12) {
        p.mesh.position.y = p.floor+.12
        p.v.y = Math.abs(p.v.y)*.23
        p.v.x *= .6
        p.v.z *= .6
      } else {
        p.mesh.rotation.x += dt*7
        p.mesh.rotation.y += dt*5
      }
      if(p.age>3) p.mesh.scale.multiplyScalar(Math.exp(-dt*5))
      if(p.age>4) p.mesh.visible=false
    }
  }

  clear() { for(const p of this.pieces) p.mesh.visible=false }
  dispose() {
    this.block.dispose()
    for(const m of this.materials) m.dispose()
  }
}
