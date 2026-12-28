import { driveToward, handling } from './driving'
import { resolve, type Collider } from './contacts'
import * as THREE from 'three'
import { clamp, damp, MEDIAN_HALF_WIDTH, normalizeAngle, ROAD_HALF_WIDTH } from './constants'
import { POLICE_HALF_L, POLICE_HALF_W, POLICE_LIGHTBAR } from './models'
import { createLabelTexture } from './textures'
import type { BusState } from './traffic'

/** Shared lightbar and "পুলিশ POLICE" door decals for every police pickup in the scene. */
export class PoliceKit {
  private red = new THREE.MeshBasicMaterial({ color: '#ff1f2d' })
  private blue = new THREE.MeshBasicMaterial({ color: '#1f5bff' })
  private lampGeo = new THREE.BoxGeometry(0.62, 0.14, 0.26)
  private baseGeo = new THREE.BoxGeometry(1.5, 0.06, 0.3)
  private baseMat = new THREE.MeshLambertMaterial({ color: '#222222' })
  private decalGeo = new THREE.PlaneGeometry(1.7, 0.34)
  private decalMat: THREE.MeshBasicMaterial
  private label: ReturnType<typeof createLabelTexture>
  private time = 0

  constructor(font: string) {
    this.label = createLabelTexture(512, 104)
    const { ctx } = this.label
    ctx.fillStyle = '#1d3461'
    ctx.fillRect(0, 0, 512, 104)
    ctx.fillStyle = '#ffffff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = `700 60px ${font}`
    ctx.fillText('পুলিশ  POLICE', 256, 56)
    this.label.texture.needsUpdate = true
    this.decalMat = new THREE.MeshBasicMaterial({ map: this.label.texture })
  }

  decorate(root: THREE.Object3D) {
    const bar = new THREE.Group()
    bar.position.set(0, POLICE_LIGHTBAR.y, POLICE_LIGHTBAR.z)
    bar.add(new THREE.Mesh(this.baseGeo, this.baseMat))
    const left = new THREE.Mesh(this.lampGeo, this.red)
    left.position.set(-0.38, 0.09, 0)
    const right = new THREE.Mesh(this.lampGeo, this.blue)
    right.position.set(0.38, 0.09, 0)
    bar.add(left, right)
    root.add(bar)
    for (const side of [-1, 1]) {
      const decal = new THREE.Mesh(this.decalGeo, this.decalMat)
      decal.position.set(side * (POLICE_HALF_W + 0.012), 0.66, -0.5)
      decal.rotation.y = side * (Math.PI / 2)
      root.add(decal)
    }
  }

  /** Alternate red and blue flashes, in sync across every police vehicle. */
  update(dt: number) {
    this.time += dt
    const phase = Math.floor(this.time * 7) % 4
    const redOn = phase === 0 || phase === 1
    this.red.color.set(redOn ? '#ff1f2d' : '#4a0a0e')
    this.blue.color.set(redOn ? '#0c1a4a' : '#2f6bff')
  }

  dispose() {
    for (const thing of [this.red, this.blue, this.lampGeo, this.baseGeo, this.baseMat, this.decalGeo, this.decalMat]) {
      thing.dispose()
    }
    this.label.texture.dispose()
  }
}

/** Police and pursuing bikes share the same road coordinates and traffic avoidance. */
export class RoadChaser {
  readonly root = new THREE.Group()
  readonly halfW: number
  readonly halfL: number
  active = false
  x = 0
  z = 0
  /** Heading: forward is (sin yaw, -cos yaw), same convention as the bus. */
  yaw = 0
  speed = 0
  private time = 0
  private wobble = 0
  private wheel = 0
  private slide = 0
  private spin = 0
  private passSide = 0
  stunned = 0
  intercept = false
  blocking = false
  onDeck = false

  get isBike() { return this.slot !== 0 }

  private resetMotion() {
    this.spin=this.slide=this.wheel=this.stunned=this.passSide=0
    this.blocking=this.onDeck=false
    this.root.position.y=0
  }

  /** Only a stopped vehicle covering the lane in front can force surrender. */
  stops(bus: BusState) {
    if (!this.active || this.isBike || this.stunned>0 || Math.hypot(this.speed,this.slide)>.85 ||
        Math.abs(bus.speed)>.85 || Math.hypot(bus.vx,bus.vz)>1) return false
    const dx=this.x-bus.x, dz=this.z-bus.z
    const forward=dx*Math.sin(bus.yaw)-dz*Math.cos(bus.yaw)
    const side=dx*Math.cos(bus.yaw)+dz*Math.sin(bus.yaw)
    const angle=this.yaw-bus.yaw
    const w=Math.abs(Math.cos(angle))*this.halfW+Math.abs(Math.sin(angle))*this.halfL
    const l=Math.abs(Math.cos(angle))*this.halfL+Math.abs(Math.sin(angle))*this.halfW
    const gap=forward-bus.halfL-l
    return forward>bus.halfL && gap<3.4 && Math.abs(side)<bus.halfW+w-.55
  }

  collider(): Collider {
    const c=this
    return {
      x:c.x,y:c.root.position.y,z:c.z,a:c.yaw,hw:c.halfW+.045,hl:c.halfL+.06,
      mass:c.isBike ? .12 : c.blocking && c.speed<1 ? 2.6 : .75,
      vx:c.vx,vz:c.vz,
      move(dx,dz) {
        this.x=c.x+=dx
        this.z=c.z+=dz
      },
      strike(dx,dz,closing) {
        this.vx+=dx
        this.vz+=dz
        const lateral=dx*Math.cos(c.yaw)+dz*Math.sin(c.yaw)
        c.slide=clamp(c.slide+lateral,-8,8)
        c.speed=clamp(c.speed+dx*Math.sin(c.yaw)-dz*Math.cos(c.yaw),-3,34)
        if (closing<3 || c.stunned>0) return
        c.stunned=clamp(closing*(c.isBike?.115:.07),.3,2.2)
        c.spin=clamp(lateral*.23+(Math.sign(lateral)||1)*closing*.025,-1.8,1.8)
        c.wobble=(Math.sign(lateral)||1)*(c.isBike?.68:.14)
        c.wheel=0
      },
    }
  }


  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, kit?: PoliceKit, private slot = 0) {
    this.halfW = kit ? POLICE_HALF_W : .35
    this.halfL = kit ? POLICE_HALF_L : .98
    const body = new THREE.Mesh(geometry, material)
    body.castShadow = true
    this.root.add(body)
    kit?.decorate(this.root)
    this.root.visible = false
  }

  private entry: {x:number;z:number} | null = null

  dispatch(center:number) {
    this.resetMotion()
    const side=Math.random()<.5 ? -1 : 1
    this.active=this.root.visible=true
    this.x=side*52
    this.z=center+side*9
    this.yaw=-side*Math.PI/2
    this.speed=16
    this.entry={x:side*19,z:this.z}
    this.sync()
  }

  changeAxis(center:number,dir:number) {
    const rotate=(p:{x:number;z:number})=>{
      const x=p.x
      p.x=dir*(p.z-center)
      p.z=center-dir*x
    }
    rotate(this)
    this.passSide=0
    this.blocking=false
    if(this.entry) rotate(this.entry)
    else if(Math.abs(this.x)>ROAD_HALF_WIDTH) this.entry={x:Math.sign(this.x)*10,z:this.z}
    this.yaw=normalizeAngle(this.yaw-dir*Math.PI/2)
    this.sync()
  }

  /** Come up from behind the bus, `back` metres away, on the given side of it (-1 left, 1 right). */
  spawn(bus: BusState, side = 1, back = 55) {
    this.resetMotion()
    this.entry=null
    this.active = true
    this.root.visible = true
    const minX = bus.x < 0 ? -ROAD_HALF_WIDTH + 1.2 : MEDIAN_HALF_WIDTH + 1.2
    const maxX = bus.x < 0 ? -MEDIAN_HALF_WIDTH - 1.2 : ROAD_HALF_WIDTH - 1.2
    this.x = clamp(bus.x + side * 3, minX, maxX)
    this.z = bus.z + back
    this.yaw = bus.yaw
    this.speed = Math.max(10, Math.abs(bus.speed))
    this.sync()
  }

  keepApart(other:RoadChaser) {
    if (!this.active || !other.active) return
    resolve(this.collider(),other.collider())
    this.sync()
    other.sync()
  }

  despawn() {
    this.entry=null
    this.active = false
    this.blocking=false
    this.root.visible = false
  }

  /** Drop back without vanishing. Removal is decided after the camera is updated. */
  retire(dt: number, bus: BusState) {
    if (!this.active) return
    this.blocking=false
    this.stunned=Math.max(0,this.stunned-dt)
    this.slide=damp(this.slide,0,5,dt)
    this.speed = Math.max(0, this.speed - 5*dt)
    const space = this.z-bus.z-bus.halfL-this.halfL-.35
    if (space >= -.5 && Math.abs(this.x-bus.x) < this.halfW+bus.halfW+.2) {
      this.speed = Math.min(this.speed, Math.max(0,-bus.vz+space))
    }
    this.x += this.vx*dt
    this.z += this.vz*dt
    this.sync()
  }

  outside(view: THREE.Frustum, bounds: THREE.Sphere) {
    bounds.center.copy(this.root.position)
    bounds.center.y += 1.25
    bounds.radius = this.halfL + 1.1
    return !view.intersectsSphere(bounds)
  }

  get vx() {
    return this.speed * Math.sin(this.yaw)+this.slide*Math.cos(this.yaw)
  }

  get vz() {
    return -this.speed * Math.cos(this.yaw)+this.slide*Math.sin(this.yaw)
  }

  distanceTo(bus: BusState) {
    return Math.hypot(this.x - bus.x, this.z - bus.z)
  }

  /** Flip with the world when the bus switches carriageways. */
  flip(zc: number) {
    if(this.entry) this.entry={x:-this.entry.x,z:2*zc-this.entry.z}
    this.passSide=0
    this.blocking=false
    this.x = -this.x
    this.z = 2 * zc - this.z
    this.yaw = normalizeAngle(this.yaw + Math.PI)
    this.sync()
  }

  update(dt:number, bus:BusState, uturnOpen:boolean,
    traffic: {x:number;z:number;vz:number;halfL:number;halfW:number}[], center?:number) {
    if (!this.active) return
    this.time += dt
    const dist=this.distanceTo(bus), busSpeed=Math.abs(bus.speed)
    const inSquare=center!==undefined && Math.abs(this.z-center)<25
    const edge=(this.onDeck ? 6.6 : ROAD_HALF_WIDTH)-this.halfW-.25
    const inner=(this.onDeck ? .26 : MEDIAN_HALF_WIDTH)+this.halfW+.25
    const left=bus.x<0
    const minX=left ? -edge : inner, maxX=left ? -inner : edge
    if (this.stunned>0) {
      this.stunned=Math.max(0,this.stunned-dt)
      this.speed=damp(this.speed,0,1.35,dt)
      this.slide=damp(this.slide,0,3,dt)
      this.yaw=normalizeAngle(this.yaw+this.spin*dt)
      this.spin=damp(this.spin,0,3,dt)
      this.x+=this.vx*dt
      this.z+=this.vz*dt
      if (!this.entry && !inSquare) this.x=clamp(this.x,-edge,edge)
      this.wobble=damp(this.wobble,0,2,dt)
      this.sync()
      return
    }
    const lead=clamp((dist-12)/40,0,.85)
    const tail=bus.halfL+this.halfL+.45
    let tx=clamp(bus.x+bus.vx*lead,minX,maxX)
    let tz=bus.z+bus.vz*lead+tail
    let want=clamp(busSpeed+(dist-tail)*.52,0,31)
    const aheadBy=bus.z-this.z
    const pace=Math.max(0,-bus.vz)
    const corridor=bus.halfW+this.halfW+.96
    const interceptor=this.intercept && !this.entry && !inSquare && Math.abs(bus.yaw)<.75
    if (!interceptor) this.blocking=false
    if (interceptor) {
      if (this.blocking && (aheadBy<tail-1.5 || aheadBy>42 || Math.abs(bus.x-this.x)>5)) {
        this.blocking=false
        this.passSide=0
      }
      if (!this.passSide || bus.x+this.passSide*corridor<minX || bus.x+this.passSide*corridor>maxX) {
        this.passSide=bus.x-minX>maxX-bus.x ? -1 : 1
      }
      // Stay parallel until the back bumper is clear. Only then cut across and brake.
      if (aheadBy>tail+3+pace*.32 && aheadBy<42) this.blocking=true
      const look=clamp(3.4+this.speed*.33,4,15)
      if (this.blocking) {
        tx=clamp(bus.x+bus.vx*.35,minX,maxX)
        tz=this.z-look
        const miss=Math.abs(tx-this.x)
        want=miss>1.25 ? Math.max(5,pace*.82) : 0
        // If the driver stops early, back up the last few metres to close the gap.
        if (aheadBy>tail+2 && pace<2 && this.speed<1 && miss<4.75) {
          want=-Math.min(3,(aheadBy-tail-1)*.8)
        }
      } else {
        tx=clamp(bus.x+this.passSide*corridor,minX,maxX)
        tz=this.z-look
        want=clamp(pace+4+Math.max(0,this.z-bus.z)*.12,9,31)
        if (aheadBy>42) want=0
      }
    } else if (!this.isBike && !this.entry && !inSquare) {
      // Cover the escape lane from behind, instead of aiming both pickups
      // at the same point or pushing the player into the lead vehicle.
      const side = bus.x-minX>maxX-bus.x ? 1 : -1
      tx=clamp(bus.x+side*2.85,minX,maxX)
      tz=this.z-Math.max(5,this.speed*.5)
      want=clamp(pace+(this.z-bus.z-tail-4)*.78,0,32)
    }
    // Riders pull alongside in pairs, falling into single file at a curb.
    if (this.slot && !interceptor) {
      const side = this.slot % 2 ? 1 : -1
      const offset = (bus.halfW + 1.1) * side
      const room = bus.x + offset >= minX && bus.x + offset <= maxX
      tx = clamp(bus.x + (room ? offset : -offset), minX, maxX)
      tz = bus.z - 2 + Math.floor((this.slot-1)/2)*3.5 + (room ? 0 : 8)
      want = clamp(-bus.vz + (this.z-tz)*.8, 0, 34)
      if (this.z < tz - 4) want = Math.max(want, 8)
    }
    // After a turn, clear the approach waypoint as soon as the vehicle
    // enters the street. A fast bike can cut the corner by several metres.
    if (this.entry && (Math.abs(this.x) <= edge ||
      Math.hypot(this.entry.x-this.x,this.entry.z-this.z)<4)) this.entry=null
    // A U-turn can put a pursuer nose to nose with the bus. Leave room
    // for the bus to pass before settling back into the chase.
    const ahead = this.z < bus.z-bus.halfL && Math.abs(bus.yaw)<.7
    if (ahead && !interceptor && !this.entry && !inSquare) {
      const side = bus.x-minX > maxX-bus.x ? -1 : 1
      tx = clamp(bus.x+side*(bus.halfW+this.halfW+1), minX, maxX)
      if (bus.vz < -3) {
        tz = this.z-5
        want = -bus.vz*.55
      } else {
        // In stopped traffic turn back towards the front corner. A moving
        // overtaking target here would carry the rider away indefinitely.
        tz = bus.z-bus.halfL-1
        want = clamp(Math.hypot(tx-this.x,tz-this.z)*.85,0,8)
      }
    }
    if(this.entry) {
      tx=this.entry.x
      tz=this.entry.z
      want=clamp(Math.hypot(tx-this.x,tz-this.z),5,14)
    } else if(inSquare) {
      // Clockwise circulation, keeping the island on the pickup's right.
      const dz=this.z-center, angle=Math.atan2(dz,this.x)
      const exit=left ? -Math.PI*.68 : -Math.PI*.32
      const remaining=(exit-angle+Math.PI*2)%(Math.PI*2)
      if(dist>11 && remaining>.32 && remaining<5.7 && dz>-12) {
        const next=angle+Math.min(remaining,.74)
        tx=10.5*Math.cos(next)
        tz=center+10.5*Math.sin(next)
        want=10
      }
    } else if(!this.blocking && dist>11 && this.z>bus.z && Math.abs(this.yaw)<.9) {
      const look=Math.max(14,this.speed*1.35)
      let nearest=look
      let pace=0
      for(const car of traffic) {
        const gap=this.z-car.z-this.halfL-car.halfL
        if(gap<0 || gap>=nearest || Math.abs(car.x-this.x)>car.halfW+this.halfW+.45) continue
        nearest=gap; pace=Math.max(0,-car.vz)
      }
      if(nearest<look) {
        const pass=[this.x-3.6,this.x+3.6].filter(x=>x>=minX && x<=maxX)
          .find(x=>traffic.every(o=>Math.abs(o.x-x)>o.halfW+this.halfW+.25 || o.z>this.z+8 || o.z<this.z-look-4))
        if(pass!==undefined) { tx=pass; tz=this.z-Math.max(7,nearest*.65) }
        if(pass===undefined || nearest<7) want=Math.min(want,pace+Math.max(0,nearest-3)*.65)
      }
    }
    const heading = !this.entry && Math.hypot(tx-this.x,tz-this.z)<1.3 ? bus.yaw : Math.atan2(tx-this.x,this.z-tz)
    const err=normalizeAngle(heading-this.yaw)
    const model=this.isBike ? handling.bike : handling.police
    // Gain a few m/s on a clear straight. Ease off near the bus, and
    // keep enough top speed to pass even the fastest coach (28 m/s).
    const top = this.isBike ? 26 : 31
    const gain = (this.isBike ? 1.8 : 4) + clamp((dist-12)*.065, 0, 2.5)
    const pursuitSpeed = Math.max(11, busSpeed + gain)
    want = Math.min(want, top/(1+Math.abs(err)*1.1), pursuitSpeed)
    this.speed+=clamp(want-this.speed,-(this.blocking?9.5:8.4)*dt,(this.isBike?5:4.2)*dt)
    const desiredYaw = this.speed<0 ? -heading : heading
    const step=driveToward(model,this.yaw,this.wheel,desiredYaw,this.speed,dt)
    this.wheel=step.wheel
    this.yaw=step.yaw
    this.x+=step.dx+this.slide*Math.cos(this.yaw)*dt
    this.z+=step.dz+this.slide*Math.sin(this.yaw)*dt
    this.slide=damp(this.slide,0,4,dt)
    if(inSquare) {
      const radius=Math.hypot(this.x,this.z-center)
      if(radius<6.6) {
        const a=Math.atan2(this.z-center,this.x)
        this.x=6.6*Math.cos(a); this.z=center+6.6*Math.sin(a)
      }
    } else if(!this.entry) {
      // Steer through the breach if the bus crosses the centre line. Never teleport across it.
      const crossing = uturnOpen || (left ? this.x>maxX : this.x<minX)
      this.x=clamp(this.x,crossing?-edge:minX,crossing?edge:maxX)
    }

    this.wobble = damp(this.wobble, clamp(err, -0.4, 0.4) * 0.08, 6, dt)
    this.sync()
  }

  sync() {
    this.root.position.set(this.x, this.root.position.y, this.z)
    this.root.rotation.set(0, -this.yaw, 0)
    this.root.rotation.z = this.wobble + Math.sin(this.time * 18) * 0.004
  }
}
