import * as THREE from 'three'
import { clamp, rand } from './constants'
import { PartBuilder } from './geo'
import type { BusLike, PedEvent } from './pedestrians'

export const attacks = ['stone','stick','fist','umbrella','kick'] as const
export type Attack = (typeof attacks)[number]
export interface Fighter {
  kind: Attack
  tool: THREE.Mesh
  age: number
  cooldown: number
}
interface Target {x:number; y:number; z:number}
interface Stone {mesh:THREE.Mesh; vx:number; vy:number; vz:number; life:number}
const reach = { stone:24, stick:1.45, umbrella:1.5, fist:.76, kick:.89 }
const damage = { stone:2, stick:4, umbrella:3, fist:2, kick:3 }
const gravity = 15

function implement(kind: Attack) {
  const b=new PartBuilder()
  if (kind==='kick') {
    b.box(.17,.18,.67,'#26394c',{z:-.32})
    b.box(.18,.29,.18,'#302723',{z:-.68,y:.05})
  } else {
    b.box(.14,.16,.48,'#a46843',{z:-.22})
    b.box(.18,.19,.21,'#b97c50',{z:-.51})
    if (kind==='stick') {
      b.cyl(.05,.064,1.32,6,'#966139',{z:-.88,rx:-Math.PI/2})
      b.cyl(.053,.05,.1,6,'#e1bd74',{z:-1.52,rx:-Math.PI/2})
    } else if (kind==='umbrella') {
      b.cyl(.03,.03,1.38,6,'#343338',{z:-.97,rx:-Math.PI/2})
      b.cyl(.04,.195,.88,8,'#da3136',{z:-1.08,rx:-Math.PI/2})
      b.cyl(.155,.17,.09,8,'#ffcb48',{z:-.82,rx:-Math.PI/2})
    }
  }
  return b.build()
}

/** Wind-up, contact and follow-through use the same clock as the pedestrian. */
export class CrowdAttacks {
  private shapes = attacks.map(implement)
  private rock = new THREE.DodecahedronGeometry(.145)
  private rockMat = new THREE.MeshLambertMaterial({color:'#998570',flatShading:true})
  private stones: Stone[] = []

  constructor(private group: THREE.Group, private material: THREE.Material) {}

  equip(body:THREE.Group, index:number): Fighter {
    const n=index%attacks.length
    const kind=attacks[n]
    const tool=new THREE.Mesh(this.shapes[n],this.material)
    tool.position.set(kind==='kick'?.15:.29,kind==='kick'?.67:1.21,-.09)
    tool.castShadow=true
    body.add(tool)
    return {kind,tool,age:-1,cooldown:rand(.08,.5)}
  }

  attack(f:Fighter, p:Target, bus:BusLike, distance:number, dt:number, events:PedEvent[]) {
    const range=reach[f.kind]
    f.cooldown-=dt
    if (f.age<0 && distance<=range && f.cooldown<=0) f.age=0
    if (f.age<0) {
      f.tool.rotation.x = f.kind==='kick' ? -1.52 : f.kind==='fist' ? -.58 : 1.03
      return false
    }
    const before=f.age
    f.age+=dt
    const t=clamp(f.age/.58,0,1)
    const swing=Math.sin(Math.PI*t)
    f.tool.rotation.x = f.kind==='kick' ? -1.48+1.58*swing : f.kind==='fist' ?
      -1.35+1.51*swing : 1.85-2.12*swing
    if (before<.245 && f.age>=.245) {
      if (f.kind==='stone') this.throwStone(p,bus)
      else if (distance<=range) events.push({type:'crowdHit',kind:f.kind,damage:damage[f.kind],x:p.x,z:p.z})
    }
    if (t>=1) {
      f.age=-1
      f.cooldown=f.kind==='stone' ? rand(2,3.2) : rand(.94,1.72)
    }
    return true
  }

  private throwStone(p:Target,bus:BusLike) {
    const flight=clamp(Math.hypot(p.x-bus.x,p.z-bus.z)/24,.33,1.18)
    const tx=bus.x+bus.vx*flight+rand(-.72,.72)
    const tz=bus.z+bus.vz*flight+rand(-1.5,1.5)
    const vx=(tx-p.x)/flight, vz=(tz-p.z)/flight
    if (Math.hypot(vx,vz)>31) return
    const mesh=new THREE.Mesh(this.rock,this.rockMat)
    mesh.position.set(p.x,p.y+1.48,p.z)
    mesh.castShadow=true
    this.group.add(mesh)
    this.stones.push({mesh,vx,vy:gravity*flight*.5,vz,life:flight+.42})
  }

  update(dt:number,bus:BusLike,events:PedEvent[]) {
    if (!this.stones.length) return
    const sin=Math.sin(bus.yaw), cos=Math.cos(bus.yaw)
    this.stones=this.stones.filter(stone=>{
      stone.life-=dt
      const p=stone.mesh.position
      stone.mesh.rotation.x+=dt*13
      // Substeps keep a fast throw from skipping a side panel at low frame rates.
      const n=Math.max(1,Math.ceil(dt*100)), h=dt/n
      for (let i=0;i<n;i++) {
        p.x+=stone.vx*h
        p.z+=stone.vz*h
        p.y+=stone.vy*h-gravity*h*h*.5
        stone.vy-=gravity*h
        const dx=p.x-bus.x+bus.vx*(dt-(i+1)*h), dz=p.z-bus.z+bus.vz*(dt-(i+1)*h)
        if (p.y<.1 || stone.life<=0) break
        if (p.y<3.1 && Math.abs(dx*cos+dz*sin)<bus.halfW+.1 && Math.abs(dx*sin-dz*cos)<bus.halfL+.1) {
          events.push({type:'crowdHit',kind:'stone',damage:damage.stone,x:p.x,z:p.z})
          break
        }
        if (i===n-1) return true
      }
      stone.mesh.removeFromParent()
      return false
    })
  }

  rotate(center:number,angle:number) {
    const sin=Math.sin(angle),cos=Math.cos(angle)
    for (const s of this.stones) {
      const p=s.mesh.position
      p.set(p.x*cos+(p.z-center)*sin,p.y,center-p.x*sin+(p.z-center)*cos)
      ;[s.vx,s.vz]=[s.vx*cos+s.vz*sin,-s.vx*sin+s.vz*cos]
    }
  }

  clear() {
    for (const s of this.stones) s.mesh.removeFromParent()
    this.stones=[]
  }

  dispose() {
    this.clear()
    for (const geo of this.shapes) geo.dispose()
    this.rock.dispose()
    this.rockMat.dispose()
  }
}
