import { clamp, normalizeAngle } from './constants'

export interface Handling {
  wheelbase: number
  lock: number
  grip: number
  slew: number
  release: number
}

export const coach = { lock: .615, grip: 4.2, slew: .67, release: 1.12, wheelbase: 6.6 }
export const handling = {
  bus: coach,
  car: { wheelbase: 2.7, lock: .61, grip: 5.8, slew: 1.42, release: 1.9 },
  police: { wheelbase: 3.1, lock: .64, grip: 6.7, slew: 1.8, release: 2.4 },
  bike: { wheelbase: 1.3, lock: .56, grip: 6.3, slew: 2.1, release: 2.7 },
  rickshaw: { wheelbase: 1.65, lock: .69, grip: 3.1, slew: 1.2, release: 1.6 },
  cng: { wheelbase: 1.95, lock: .67, grip: 4.4, slew: 1.52, release: 2 },
}

export function steerRack(model: Handling, speed: number, wheel: number, input: number, dt: number) {
  const limit = Math.min(model.lock, Math.atan(model.grip*model.wheelbase/Math.max(1,speed*speed)))
  const target = clamp(input,-1,1)*limit
  const step = (input ? model.slew : model.release)*dt
  wheel += clamp(target-wheel,-step,step)
  const yawRate = speed*Math.tan(clamp(wheel,-limit,limit))/model.wheelbase
  return {wheel, yawRate}
}

/** The axle rolls along the heading. The body centre sweeps a larger arc. */
export function axleMotion(before:number, yaw:number, travel:number, rear:number) {
  const mid = before + normalizeAngle(yaw-before)*.5
  return {
    dx: travel*Math.sin(mid)+rear*(Math.sin(yaw)-Math.sin(before)),
    dz: -travel*Math.cos(mid)+rear*(Math.cos(before)-Math.cos(yaw)),
  }
}

/** AI requests a heading. Tyre grip and steering travel determine what it can actually achieve. */
export function driveToward(model: Handling, yaw:number, wheel:number, heading:number, speed:number, dt:number) {
  const error = normalizeAngle(heading-yaw)
  const rate = Math.min(model.grip/Math.max(.01,Math.abs(speed)),Math.abs(speed)*Math.tan(model.lock)/model.wheelbase)
  const input = (speed<0 ? -1 : 1)*clamp(error*4.5/Math.max(.01,rate),-1,1)
  const rack = steerRack(model,speed,wheel,input,dt)
  const next = yaw + rack.yawRate*dt
  return {yaw: normalizeAngle(next),wheel:rack.wheel,...axleMotion(yaw,next,speed*dt,model.wheelbase*.5)}
}
