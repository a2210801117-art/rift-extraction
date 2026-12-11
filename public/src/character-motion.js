// Lightweight kinematic capsule: horizontal collision stays with the map solver.
// Feet height is physical state, never an animation offset or an invulnerability flag.
export class CharacterMotion {
  constructor() { this.height = 0; this.vy = 0; this.grounded = true; this.cooldown = 0; this.speed = 0; this.jumpsUsed = 0; }
  update(dt, jump, allowed) {
    dt = Math.max(0, Math.min(dt, .1));
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (jump && allowed && this.grounded && this.cooldown === 0) {
      this.vy = 7; this.grounded = false; this.jumpsUsed = 1; this.cooldown = .85;
    } else if (jump && allowed && !this.grounded && this.jumpsUsed === 1) {
      this.vy = 7.1; this.jumpsUsed = 2;
    }
    // Substeps preserve the same gravity arc across different frame rates.
    let left = dt;
    while (left > 1e-7 && !this.grounded) {
      const step = Math.min(left, 1 / 120);
      this.height += this.vy * step - 11 * step * step;
      this.vy -= 22 * step;
      if (this.height <= 0) { this.height = 0; this.vy = 0; this.grounded = true; this.jumpsUsed = 0; }
      left -= step;
    }
    return this.height;
  }
}
