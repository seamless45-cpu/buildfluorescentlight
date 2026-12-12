import * as T from 'three'
import type { Session } from '../game/session'
import type { Part } from '../game/catalog'

export interface Collider {
  o: Part
  bounds: T.Box3
}
export class Movement {
  heading = new T.Vector3()
  velocity = new T.Vector3()
  vertical = 0
  eye = 1.63
  grounded = true
  step = 0
  previousYaw = 0
  lean = 0
  walk = false
  walls: Collider[] = []
  constructor(
    public game: Session,
    public camera: T.PerspectiveCamera,
  ) {
    camera.rotation.order = 'YXZ'
  }
  look(dx: number, dy: number) {
    const { w, settings } = this.game
    const scale = ((settings.sensitivity * this.camera.fov) / 64) * 0.0038
    w.player.yaw -= dx * scale
    w.player.pitch = T.MathUtils.clamp(w.player.pitch - dy * scale, -1.553, 1.553)
  }
  update(dt: number) {
    const game = this.game,
      { keys, settings, w } = game,
      player = w.player,
      camera = this.camera
    const active = (key: string) => Number(keys.has(key) || game.steps.has(key))
    const forward = active('KeyW') - active('KeyS') - game.joystick[1]
    const right = active('KeyD') - active('KeyA') + game.joystick[0]
    game.steps.clear()
    const crouch = keys.has('KeyC') || keys.has('ControlLeft') || game.crouch
    const run = keys.has('ShiftLeft') || keys.has('ShiftRight') || game.running
    const pace = crouch ? 1.53 : run ? 5.83 : 3.12
    this.heading
      .set(right, 0, -forward)
      .clampLength(0, 1)
      .applyAxisAngle(new T.Vector3(0, 1, 0), player.yaw)
    this.walk = this.heading.lengthSq() > 0.01
    this.velocity.lerp(this.heading.multiplyScalar(pace), 1 - Math.exp(-21 * dt))
    if (game.jump && this.grounded) {
      this.vertical = 5.04
      this.grounded = false
    }
    game.jump = false
    this.eye = T.MathUtils.damp(this.eye, crouch ? 0.96 : 1.63, 15, dt)
    let floor = -0.17,
      ceiling = Infinity
    const radius = 0.225,
      feet = player.y
    const steps = Math.max(1, Math.ceil(dt * 60))
    for (let tick = 0; tick < steps; tick++) {
      for (const axis of ['x', 'z'] as const) {
        const other = axis === 'x' ? 'z' : 'x'
        let next = player[axis] + (this.velocity[axis] * dt) / steps
        for (const { bounds, o } of this.walls) {
          const { min, max } = bounds
          if (max.y <= feet + 0.189 || min.y > feet + this.eye + 0.065) continue
          const margin = o.sku === 'window' ? 0.104 : radius
          if (player[other] < min[other] - margin || player[other] > max[other] + margin) continue
          if (player[axis] <= min[axis] - margin && next > min[axis] - margin) next = min[axis] - margin
          if (player[axis] >= max[axis] + margin && next < max[axis] + margin) next = max[axis] + margin
        }
        player[axis] = T.MathUtils.clamp(next, -34, 34)
      }
    }
    for (const { bounds } of this.walls) {
      const { min, max } = bounds
      if (
        player.x < min.x - radius * 0.5 ||
        player.x > max.x + radius * 0.5 ||
        player.z < min.z - radius * 0.5 ||
        player.z > max.z + radius * 0.5
      )
        continue
      if (max.y <= feet + 0.189) floor = Math.max(floor, max.y)
      if (min.y > feet + 0.23) ceiling = Math.min(ceiling, min.y)
    }
    this.vertical -= 12.7 * dt
    player.y += this.vertical * dt
    if (player.y + this.eye + 0.065 > ceiling && this.vertical > 0) this.vertical = 0
    if (player.y <= floor) {
      this.grounded = true
      player.y = floor
      this.vertical = 0
    }
    const speed = this.velocity.length()
    this.step += dt * speed * 3.56
    const bob = settings.motion && this.grounded ? Math.sin(this.step) * Math.min(0.025, speed * 0.005) : 0
    camera.position.set(player.x, Math.min(ceiling - 0.065, player.y + this.eye + bob), player.z)
    camera.rotation.set(player.pitch, player.yaw, bob * 0.058, 'YXZ')
    const desired = game.zoom ? settings.fov * 0.45 : settings.fov + (run && this.walk ? 4 : 0)
    const target = camera.aspect < 1 ? Math.min(85, desired + 9) : desired
    if (Math.abs(camera.fov - target) > 0.05) {
      camera.fov = T.MathUtils.damp(camera.fov, target, 18, dt)
      camera.updateProjectionMatrix()
    }
    camera.updateMatrixWorld()
    const hand = document.getElementById('carry')
    if (hand && settings.motion) {
      this.lean = T.MathUtils.damp(this.lean, T.MathUtils.clamp((this.previousYaw - player.yaw) * 260, -19, 19), 14, dt)
      hand.style.transform = `translate3d(${this.lean + Math.cos(this.step * 0.5) * speed * 1.6}px,${bob * 315 + Math.abs(this.lean) * 0.53}px,0)`
    }
    this.previousYaw = player.yaw
  }
}
