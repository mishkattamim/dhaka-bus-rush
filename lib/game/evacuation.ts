import * as THREE from 'three'
import { clamp, rand, ROAD_HALF_WIDTH } from './constants'
import { PartBuilder } from './geo'
import type { PlayerBus } from './player-bus'
import { DECK_HALF } from './world'

type Runner = {
  root: THREE.Group
  limbs: THREE.Mesh[]
  delay: number
  speed: number
  spread: number
  direction: number
}

const SHIRTS = ['#df4634','#3986ab','#e6b745','#40966b','#b9477a','#e0dfcd','#524582','#508c93']

/** A shared set of low-poly body parts with swinging arms and legs. */
export class Evacuation {
  readonly group = new THREE.Group()
  private runners: Runner[] = []
  private time = 0
  private torsos = SHIRTS.map((shirt,i) => {
    const b = new PartBuilder()
    b.box(.43,.59,.26,shirt,{y:1.05})
    b.box(.32,.35,.31,i%2 ? '#a05d37' : '#bf8154',{y:1.51})
    b.box(.34,.11,.34,i===5 ? '#efeee5' : '#221a16',{y:1.68,z:.015})
    if (i===1) b.box(.36,.08,.44,'#143951',{y:1.73,z:-.05})
    return b.build()
  })
  private leg = new PartBuilder().box(.17,.72,.18,'#263448',{y:-.36})
    .box(.18,.11,.26,'#211d22',{y:-.716,z:-.03}).build()
  private arm = new PartBuilder().box(.13,.42,.14,'#ad7048',{y:-.21})
    .box(.13,.14,.27,'#ad7048',{y:-.39,z:-.08}).build()

  constructor(private material: THREE.Material) {}

  start(passengers: number, helperAboard = true) {
    this.clear()
    const count = passengers + (helperAboard ? 2 : 1)
    const interval = Math.min(.25,4/count)
    for (let i=0; i<count; i++) {
      const role = helperAboard ? i : i+1
      const root = new THREE.Group()
      root.name = role===0 ? 'Helper' : role===1 ? 'Driver' : 'Passenger'
      root.visible = false
      root.scale.setScalar(rand(.91,1.04))
      root.add(new THREE.Mesh(this.torsos[role%SHIRTS.length],this.material))
      const limbs: THREE.Mesh[] = []
      for (const side of [-1,1]) {
        const arm = new THREE.Mesh(this.arm,this.material)
        const leg = new THREE.Mesh(this.leg,this.material)
        arm.position.set(side*.274,1.28,0)
        leg.position.set(side*.105,.78,0)
        limbs.push(arm,leg)
      }
      root.add(...limbs)
      for (const part of root.children) part.castShadow = true
      this.group.add(root)
      this.runners.push({
        root, limbs, delay: .35+i*interval, speed:rand(3.6,4.6),
        spread:rand(-.6,.75), direction:i%3===2 ? 1 : -1,
      })
    }
    return this.runners[count-1].delay + .85
  }

  update(dt:number, bus:PlayerBus, deck:boolean, groundAt:(z:number)=>number) {
    this.time += dt
    const cos = Math.cos(bus.yaw), sin = Math.sin(bus.yaw)
    const edge = deck ? DECK_HALF-.85 : ROAD_HALF_WIDTH+1.25
    const side = Math.sign(bus.doorX) || -1
    for (const r of this.runners) {
      const age = this.time-r.delay
      if (age<0) continue
      const {root,limbs} = r
      const first = !root.visible
      root.visible = true
      // Step out perpendicular to the doorway before turning along the pavement.
      const run = age*r.speed
      const exit = Math.min(run,2.1)
      const clearX = bus.doorX - exit*cos
      const clearZ = bus.doorZ - exit*sin
      const travel = Math.max(0,run-2.1)
      const forward = Math.min(travel,5)
      const drift = Math.max(0, travel-5)
      const target = side*(edge-.8+r.spread)
      const startX = clearX - forward*sin*r.direction
      const x = clamp(startX + clamp(target-startX,-drift*.65,drift*.65), -edge, edge)
      const z = clearZ + r.direction*(forward*cos + drift*.84)
      const stride = Math.sin(age*16)
      const y = groundAt(z) + (Math.abs(x)>ROAD_HALF_WIDTH ? .25 : 0)
      if (!first && Math.hypot(x-root.position.x,z-root.position.z)>.001)
        root.rotation.y = Math.atan2(root.position.x-x,root.position.z-z)
      else if (first) root.rotation.y = Math.PI/2-bus.yaw
      root.position.set(x,y+.11*Math.abs(stride)+.46*Math.max(0,1-age*3),z)
      root.rotation.order = 'YXZ'
      root.rotation.x = -.1
      limbs[0].rotation.x = limbs[3].rotation.x = stride*.82
      limbs[1].rotation.x = limbs[2].rotation.x = -stride*.82
    }
  }

  clear() {
    this.group.clear()
    this.runners = []
    this.time = 0
  }

  dispose() {
    this.clear()
    for (const geometry of [...this.torsos,this.arm,this.leg]) geometry.dispose()
  }
}
