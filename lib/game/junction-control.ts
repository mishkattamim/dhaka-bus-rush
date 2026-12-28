import * as THREE from 'three'
import { officerGeometry } from './landmarks'
import { Traffic, type BusState, type TrafficEvent } from './traffic'
import { MEDIAN_HALF_WIDTH } from './constants'

type Junction = {center:number; garden:boolean}
export type SignalColor = 'green' | 'amber' | 'red' | 'ready'
const BULB_COLORS = ['#ff2b1c', '#ffb21a', '#2bff6a']

export class JunctionControl {
  readonly group = new THREE.Group()
  private geometry = officerGeometry()
  private resting = officerGeometry('rest')
  private runner: THREE.Mesh | null = null
  private dispatched = false
  private crossed = false
  private stride = 0
  private officers: THREE.Mesh[] = []
  private center: number|null = null
  private elapsed = 0
  private mainGreen = true
  private clearing = false
  private walking = 0
  /** What the signal facing the player's approach shows. */
  light: SignalColor = 'green'
  private signals: THREE.Group[] = []
  /** Bulb materials per road axis: [main, side] × [red, amber, green]. */
  private bulbs = [0, 1].map(() => BULB_COLORS.map(() => new THREE.MeshBasicMaterial({ color: '#222222' })))
  private signalGeometry: THREE.BufferGeometry[] = []

  constructor(private main:Traffic, private side:Traffic, material:THREE.Material, umbrella: THREE.BufferGeometry) {
    main.connectingStreet=side
    side.connectingStreet=main
    this.group.add(side.group)
    side.group.rotation.y = -Math.PI/2
    for(let i=0;i<4;i++) {
      const officer = new THREE.Mesh(this.geometry, material)
      officer.rotation.y = i*Math.PI/2
      officer.castShadow = true
      this.group.add(officer)
      const cover = new THREE.Mesh(umbrella, material)
      cover.position.y = .4
      cover.visible = false
      officer.add(cover)
      this.officers.push(officer)
    }
    this.buildSignals(material)
    this.reset()
  }

  /** A signal post at the kerb of each approach, beside the stop line, plus a head on the median. */
  private buildSignals(material: THREE.Material) {
    const pole = new THREE.CylinderGeometry(0.11, 0.14, 5.6, 6)
    pole.translate(0, 2.8, 0)
    const arm = new THREE.BoxGeometry(3.2, 0.12, 0.12)
    arm.translate(1.6, 5.4, 0)
    const housing = new THREE.BoxGeometry(0.62, 1.75, 0.45)
    const visor = new THREE.BoxGeometry(0.66, 0.06, 0.32)
    const bulb = new THREE.SphereGeometry(0.21, 10, 8)
    this.signalGeometry.push(pole, arm, housing, visor, bulb)
    const dark = new THREE.MeshLambertMaterial({ color: '#1c1c1e' })
    for (let i = 0; i < 4; i++) {
      const post = new THREE.Group()
      post.add(new THREE.Mesh(pole, material), new THREE.Mesh(arm, dark))
      // one head on the post at eye level, one hanging off the arm over the lanes
      for (const [hx, hy] of [[0.45, 3.6], [3.0, 4.55]]) {
        const head = new THREE.Mesh(housing, dark)
        head.position.set(hx, hy, 0)
        post.add(head)
        BULB_COLORS.forEach((_, k) => {
          const lamp = new THREE.Mesh(bulb, this.bulbs[i % 2][k])
          lamp.position.set(hx, hy + 0.55 - k * 0.55, 0.2)
          const shade = new THREE.Mesh(visor, dark)
          shade.position.set(hx, hy + 0.78 - k * 0.55, 0.32)
          post.add(lamp, shade)
        })
      }
      this.group.add(post)
      this.signals.push(post)
    }
  }

  reset() {
    this.group.visible = false
    this.center = this.main.junctionCenter = this.main.closedAt = null
    this.runner=null
    this.side.clear()
  }

  setRain(raining: boolean) {
    for (const officer of this.officers) officer.children[0].visible = raining
  }

  dispose() {
    this.geometry.dispose()
    this.resting.dispose()
    for (const g of this.signalGeometry) g.dispose()
    for (const set of this.bulbs) for (const m of set) m.dispose()
  }

  /** The running officer has had his go at the helper and walks off. */
  giveUp() {
    if (this.runner) this.runner.geometry = this.resting
    this.runner = null
    this.dispatched = true
  }

  exchange(center:number, dir:number) {
    this.main.exchange(this.side,center,dir)
    for (const officer of this.officers) {
      const {x,z}=officer.position
      officer.position.set(dir*(z-center),officer.position.y,center-dir*x)
      officer.rotation.y+=dir*Math.PI/2
    }
    this.officers=this.officers.map((_,i)=>this.officers[(i-dir+4)%4])
    this.mainGreen = !this.mainGreen
    this.walking = 1-this.walking
    this.setGates(center)
  }

  private setGates(center:number) {
    this.main.closedAt = this.mainGreen && !this.clearing ? null : center
    this.side.closedAt = !this.mainGreen && !this.clearing ? null : center
    for (const [axis, green] of [[0, this.mainGreen], [1, !this.mainGreen]] as const) {
      const lit = [!green, this.clearing, green && !this.clearing]
      this.bulbs[axis].forEach((m, k) => m.color.set(lit[k] ? BULB_COLORS[k] : '#2a2522'))
    }
    this.light = this.mainGreen ? (this.clearing ? 'amber' : 'green') : this.clearing ? 'ready' : 'red'
    this.signals.forEach((post, i) => {
      const a = i * Math.PI / 2
      const x = -15.8, z = 27.2
      post.rotation.y = a
      post.position.set(x * Math.cos(a) + z * Math.sin(a), 0, center + z * Math.cos(a) - x * Math.sin(a))
    })
    for(const [i,officer] of this.officers.entries()) {
      if (officer===this.runner || !officer.visible) continue
      const t = i%2 ? 1-this.walking : this.walking
      const closed = i%2 ? this.side.closedAt : this.main.closedAt
      officer.geometry = closed!==null && t>.45 ? this.geometry : this.resting
      const x = -17 + 10*t, z = 26.7
      const a = officer.rotation.y = i*Math.PI/2
      officer.position.set(x*Math.cos(a)+z*Math.sin(a), .25*(1-t)+.08*Math.abs(Math.sin(t*Math.PI*8)), center+z*Math.cos(a)-x*Math.sin(a))
    }
  }

  update(j:Junction|null, dt:number, bus:BusState) {
    if (!j) {
      if(this.center!==null) this.reset()
      return null
    }
    const {center,garden} = j
    if(this.center!==center) {
      this.center=this.main.junctionCenter=center
      this.group.visible=true
      this.side.group.position.set(center,0,center)
      this.side.innerAt = z => garden && Math.abs(z-center)<16 ? 5.1 : MEDIAN_HALF_WIDTH
      this.main.hasGarden = this.side.hasGarden = garden
      this.side.seedStreet(center)
      this.runner=null
      this.crossed=this.dispatched=false
      for(const officer of this.officers) officer.visible=true
      this.mainGreen=Math.random()<.5
      this.elapsed=Math.random()*13
      this.walking=Number(!this.mainGreen)
      this.clearing=false
    }
    this.elapsed+=dt
    if(!this.clearing && this.elapsed>=13) {
      this.clearing=true
      this.elapsed=0
    }
    if(this.clearing) {
      const outgoing=this.mainGreen ? this.main : this.side
      const playerInside=Math.max(Math.abs(bus.z-center), Math.abs(bus.x))<24
      if(this.elapsed>=3 && ((!outgoing.occupied(center) && !playerInside) || this.elapsed>11)) {
        this.mainGreen=!this.mainGreen
        this.elapsed=0
        this.clearing=false
      }
    }
    const target=Number(this.clearing ? this.mainGreen : !this.mainGreen)
    this.walking+=THREE.MathUtils.clamp(target-this.walking,-dt/2.8,dt/2.8)
    this.setGates(center)
    return {...j,stop:this.main.closedAt!==null}
  }

  enforce(dt:number,bus:BusState & {doorX:number;doorZ:number},previousFront:number) {
    const center=this.center
    if(center===null || this.dispatched) return
    const sin=Math.sin(bus.yaw), cos=Math.cos(bus.yaw)
    const line=center+28
    let violation=false
    if(!this.crossed && previousFront>=line && bus.z-bus.halfL*cos<line) {
      this.crossed=true
      if(this.main.closedAt!==null) {
        this.runner=this.officers[0]
        this.runner.geometry=this.resting
        violation=true
      }
    }
    for(const officer of this.officers) {
      const dx=officer.position.x-bus.x, dz=officer.position.z-bus.z
      const lateral=dx*cos+dz*sin, along=dz*cos-dx*sin
      const door=Math.hypot(officer.position.x-bus.doorX,officer.position.z-bus.doorZ)
      if(officer===this.runner && door<.85) return 'caught'
      if(Math.abs(bus.speed)>.35 && Math.abs(lateral)<bus.halfW+.16 && Math.abs(along)<bus.halfL+.16) {
        officer.visible=false
        this.runner=null
        this.dispatched=true
        return 'hit'
      }
      if(officer!==this.runner) continue
      // Approach the door along the left flank, passing around the nearest bumper first.
      const outside=-bus.halfW-.45
      let tx=bus.doorX-.32*cos, tz=bus.doorZ-.32*sin
      if(lateral>outside+.14) {
        const end=(along>=0?1:-1)*(bus.halfL+.58)
        const side=lateral>bus.halfW && Math.abs(along)<bus.halfL+.35 ? bus.halfW+.5 : outside
        tx=bus.x+side*cos-end*sin
        tz=bus.z+side*sin+end*cos
      }
      const angle=Math.atan2(tx-officer.position.x,tz-officer.position.z)
      const step=Math.min(6.5*dt,Math.hypot(tx-officer.position.x,tz-officer.position.z))
      this.stride+=dt*14
      officer.rotation.y=angle
      officer.position.x+=Math.sin(angle)*step
      officer.position.z+=Math.cos(angle)*step
      officer.position.y=.12*Math.abs(Math.sin(this.stride))
    }
    if(violation) return 'violation'
  }

  simulate(dt:number,bus:BusState,events:TrafficEvent[]) {
    const c=this.center
    if(c===null) return
    const local:TrafficEvent[]=[]
    this.side.reservePursuer = this.main.reservePursuer
    this.side.update(dt,{
      x:bus.z-c,z:c-bus.x,yaw:bus.yaw-Math.PI/2,speed:bus.speed,
      vx:bus.vz,vz:-bus.vx,halfW:bus.halfW,halfL:bus.halfL,
      nudge:(x,z)=>bus.nudge(-z,x),applyImpulse:(x,s,k)=>bus.applyImpulse(s,-x,k)
    },[],local)
    this.main.finishRoutes()
    this.side.finishRoutes()
    this.main.separateJunction(c)
    for(const event of local) {
      if('x' in event) [event.x,event.z]=[c-event.z,c+event.x]
      if (event.type === 'ejected') {
        [event.vx,event.vz]=[-event.vz,event.vx]
        if (event.bike) event.bike.yaw += Math.PI/2
      }
      events.push(event)
    }
  }
}
