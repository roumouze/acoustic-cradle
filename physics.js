/**
 * Physics engine for the Acoustic Cradle (Newton's Cradle).
 * Uses sub-stepped angular pendulum integration with multi-pass elastic
 * impulse propagation so 1-, 2-, and 3-ball impacts transfer momentum cleanly.
 */

export class NewtonCradlePhysics {
  constructor(options = {}) {
    this.ballCount = options.ballCount ?? 5;
    this.gravity = options.gravity ?? 2600; // px/s^2 scaled for screen feel
    this.restitution = options.restitution ?? 0.996;
    this.damping = options.damping ?? 0.015; // air drag (per second)
    this.substeps = 24;
    this.solverPasses = 20;

    // Geometry (computed via resize)
    this.centerX = 400;
    this.pivotY = 120;
    this.stringLength = 280;
    this.ballRadius = 28;
    this.ballSpacing = 56;

    this.balls = [];
    this.dragIndex = -1;
    this.dragTargetAngle = 0;

    // Track per-pair cooldown & touching state to emit crisp single impact events
    this.pairCooldowns = [];
    this.pairWasColliding = [];

    this.onCollision = options.onCollision || (() => {});
    this.initBalls();
  }

  initBalls() {
    this.balls = [];
    this.pairCooldowns = [];
    this.pairWasColliding = [];
    const mid = (this.ballCount - 1) / 2;

    for (let i = 0; i < this.ballCount; i++) {
      this.balls.push({
        index: i,
        pivotX: this.centerX + (i - mid) * this.ballSpacing,
        angle: 0,
        omega: 0, // angular velocity (rad/s)
        x: 0,
        y: 0,
        impactGlow: 0, // visual glow intensity [0..1]
        noteFlash: 0,
      });
      if (i < this.ballCount - 1) {
        this.pairCooldowns.push(0);
        this.pairWasColliding.push(false);
      }
    }
    this.updatePositions();
  }

  resize(width, height) {
    this.centerX = width / 2;

    // Reserve clean clearance for top bar and bottom floating control dock
    const topClearance = 72;
    const bottomClearance = width < 980 ? 156 : 108;
    const availableHeight = Math.max(240, height - topClearance - bottomClearance);

    const maxCradleSpan = Math.min(width * 0.72, 640);
    const radiusFromWidth = maxCradleSpan / (this.ballCount * 2.4 + 3.2);
    const radiusFromHeight = availableHeight * 0.095;

    this.ballRadius = Math.max(16, Math.min(36, Math.min(radiusFromWidth, radiusFromHeight)));
    this.ballSpacing = this.ballRadius * 2;
    this.stringLength = Math.max(140, Math.min(availableHeight * 0.68, 340));

    // Center the full cradle assembly (pivot bar -> base plinth) inside available vertical space
    const fullCradleHeight = this.stringLength + this.ballRadius * 2.15;
    this.pivotY = topClearance + Math.max(8, (availableHeight - fullCradleHeight) / 2);

    const mid = (this.ballCount - 1) / 2;
    for (let i = 0; i < this.balls.length; i++) {
      this.balls[i].pivotX = this.centerX + (i - mid) * this.ballSpacing;
    }
    this.updatePositions();
  }

  setBallCount(count) {
    this.ballCount = Math.max(3, Math.min(9, count));
    this.dragIndex = -1;
    this.initBalls();
  }

  setDamping(damping) {
    this.damping = damping;
  }

  setRestitution(restitution) {
    this.restitution = restitution;
  }

  updatePositions() {
    for (let i = 0; i < this.balls.length; i++) {
      const b = this.balls[i];
      b.x = b.pivotX + this.stringLength * Math.sin(b.angle);
      b.y = this.pivotY + this.stringLength * Math.cos(b.angle);
    }
  }

  reset() {
    this.dragIndex = -1;
    for (let i = 0; i < this.balls.length; i++) {
      this.balls[i].angle = 0;
      this.balls[i].omega = 0;
      this.balls[i].impactGlow = 0;
    }
    for (let i = 0; i < this.pairCooldowns.length; i++) {
      this.pairCooldowns[i] = 0;
      this.pairWasColliding[i] = false;
    }
    this.updatePositions();
  }

  /**
   * Pull N balls from one side ("left" or "right") to a starting angle and release.
   */
  triggerDrop(count = 1, side = 'left', angleDeg = 46) {
    this.reset();
    const rad = (angleDeg * Math.PI) / 180;
    const clampedCount = Math.min(count, this.ballCount - 1);
    if (side === 'left') {
      for (let i = 0; i < clampedCount; i++) {
        this.balls[i].angle = -rad;
      }
    } else {
      for (let i = 0; i < clampedCount; i++) {
        this.balls[this.ballCount - 1 - i].angle = rad;
      }
    }
    this.updatePositions();
  }

  /**
   * Symmetric or cascading musical drop.
   */
  triggerCascade() {
    this.reset();
    const mid = (this.ballCount - 1) / 2;
    for (let i = 0; i < this.ballCount; i++) {
      if (i < mid) {
        this.balls[i].angle = -((0.68 - i * 0.14));
      } else if (i > mid) {
        this.balls[i].angle = ((0.35 + (i - mid) * 0.12));
      }
    }
    this.updatePositions();
  }

  /**
   * Hit-test pointer coordinates against balls. Returns index or -1.
   */
  findBallAt(px, py) {
    let bestIdx = -1;
    let bestDist = this.ballRadius * 1.55; // generous grab target
    for (let i = 0; i < this.balls.length; i++) {
      const b = this.balls[i];
      const dx = px - b.x;
      const dy = py - b.y;
      const dist = Math.hypot(dx, dy);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  startDrag(index, px, py) {
    if (index < 0 || index >= this.balls.length) return;
    this.dragIndex = index;
    this.dragTo(px, py);
  }

  dragTo(px, py) {
    if (this.dragIndex < 0) return;
    const b = this.balls[this.dragIndex];
    const dx = px - b.pivotX;
    const dy = Math.max(16, py - this.pivotY);
    const maxAngle = 1.32; // ~75 deg
    const rawAngle = Math.atan2(dx, dy);
    this.dragTargetAngle = Math.max(-maxAngle, Math.min(maxAngle, rawAngle));
  }

  endDrag() {
    if (this.dragIndex < 0) return;
    // Release cleanly from rest so Newton's cradle swings predictably
    this.balls[this.dragIndex].omega = 0;
    this.dragIndex = -1;
  }

  /**
   * Enforce non-overlapping constraints while dragging a ball so pulling ball 1
   * outward smoothly lifts ball 0 along with it (just like a physical cradle).
   */
  applyDragConstraint() {
    if (this.dragIndex < 0) return;
    const dragged = this.balls[this.dragIndex];
    dragged.angle = this.dragTargetAngle;
    dragged.omega = 0;

    // Push neighbors to the left if needed
    for (let i = this.dragIndex - 1; i >= 0; i--) {
      const right = this.balls[i + 1];
      const left = this.balls[i];
      const minAngleDiff = (2 * this.ballRadius - this.ballSpacing) / this.stringLength;
      if (left.angle > right.angle + minAngleDiff) {
        left.angle = right.angle + minAngleDiff;
        left.omega = 0;
      }
    }
    // Push neighbors to the right if needed
    for (let i = this.dragIndex + 1; i < this.ballCount; i++) {
      const left = this.balls[i - 1];
      const right = this.balls[i];
      const minAngleDiff = (2 * this.ballRadius - this.ballSpacing) / this.stringLength;
      if (right.angle < left.angle - minAngleDiff) {
        right.angle = left.angle - minAngleDiff;
        right.omega = 0;
      }
    }
    this.updatePositions();
  }

  step(frameDt) {
    const dt = Math.min(frameDt, 0.033);
    const subDt = dt / this.substeps;
    const gOverL = this.gravity / this.stringLength;
    const minDist = this.ballRadius * 2;
    const minDistSq = minDist * minDist;

    // Decay visual glow and pair cooldowns
    for (let i = 0; i < this.ballCount; i++) {
      this.balls[i].impactGlow = Math.max(0, this.balls[i].impactGlow - dt * 2.8);
    }
    for (let i = 0; i < this.pairCooldowns.length; i++) {
      if (this.pairCooldowns[i] > 0) {
        this.pairCooldowns[i] = Math.max(0, this.pairCooldowns[i] - dt);
      }
    }

    // Track strongest genuine collision per pair in this frame
    const frameImpacts = new Float32Array(Math.max(0, this.ballCount - 1));
    const frameClusters = new Uint8Array(Math.max(0, this.ballCount - 1));

    for (let s = 0; s < this.substeps; s++) {
      // 1. Integrate free balls
      const dampFactor = Math.exp(-this.damping * subDt);
      for (let i = 0; i < this.ballCount; i++) {
        if (i === this.dragIndex) continue;
        const b = this.balls[i];
        const alpha = -gOverL * Math.sin(b.angle);
        b.omega = (b.omega + alpha * subDt) * dampFactor;
        b.angle += b.omega * subDt;

        // Keep angles physically sane
        if (b.angle > 1.45) {
          b.angle = 1.45;
          b.omega *= -0.5;
        } else if (b.angle < -1.45) {
          b.angle = -1.45;
          b.omega *= -0.5;
        }
      }

      if (this.dragIndex >= 0) {
        this.applyDragConstraint();
      } else {
        this.updatePositions();
      }

      // 2. Pre-propagation genuine approach velocity detection for audio triggers
      for (let i = 0; i < this.ballCount - 1; i++) {
        const a = this.balls[i];
        const b = this.balls[i + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distSq = dx * dx + dy * dy;

        if (distSq < minDistSq) {
          const dist = Math.sqrt(distSq) || 0.0001;
          const nx = dx / dist;
          const ny = dy / dist;

          // Linear velocities along each ball's tangent direction
          const vax = a.omega * this.stringLength * Math.cos(a.angle);
          const vay = -a.omega * this.stringLength * Math.sin(a.angle);
          const vbx = b.omega * this.stringLength * Math.cos(b.angle);
          const vby = -b.omega * this.stringLength * Math.sin(b.angle);

          // Relative velocity along normal (positive = approaching)
          const approachSpeed = (vax - vbx) * nx + (vay - vby) * ny;
          if (approachSpeed > frameImpacts[i]) {
            frameImpacts[i] = approachSpeed;

            let clusterSize = 1;
            if (Math.abs(a.omega) >= Math.abs(b.omega)) {
              for (let k = i - 1; k >= 0; k--) {
                if (Math.abs(this.balls[k].omega - a.omega) < 0.25 && Math.abs(a.omega) > 0.2) clusterSize++;
                else break;
              }
            } else {
              for (let k = i + 2; k < this.ballCount; k++) {
                if (Math.abs(this.balls[k].omega - b.omega) < 0.25 && Math.abs(b.omega) > 0.2) clusterSize++;
                else break;
              }
            }
            frameClusters[i] = clusterSize;
          }
        }
      }

      // 3. Multi-pass elastic collision resolution (propagates impulse across chains)
      for (let pass = 0; pass < this.solverPasses; pass++) {
        const forward = pass % 2 === 0;
        for (let stepIdx = 0; stepIdx < this.ballCount - 1; stepIdx++) {
          const i = forward ? stepIdx : this.ballCount - 2 - stepIdx;
          const a = this.balls[i];
          const b = this.balls[i + 1];

          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const distSq = dx * dx + dy * dy;

          if (distSq < minDistSq) {
            const dist = Math.sqrt(distSq) || 0.0001;
            const overlap = minDist - dist;
            const nx = dx / dist;
            const ny = dy / dist;

            // Positional correction projected onto tangent angles
            const tax = Math.cos(a.angle);
            const tay = -Math.sin(a.angle);
            const tbx = Math.cos(b.angle);
            const tby = -Math.sin(b.angle);

            const projA = tax * nx + tay * ny;
            const projB = tbx * nx + tby * ny;

            if (i === this.dragIndex) {
              const corrB = overlap / (this.stringLength * (Math.abs(projB) > 0.1 ? projB : 1));
              b.angle += corrB;
            } else if (i + 1 === this.dragIndex) {
              const corrA = -overlap / (this.stringLength * (Math.abs(projA) > 0.1 ? projA : 1));
              a.angle += corrA;
            } else {
              const half = overlap * 0.5;
              a.angle -= half / (this.stringLength * (Math.abs(projA) > 0.1 ? projA : 1));
              b.angle += half / (this.stringLength * (Math.abs(projB) > 0.1 ? projB : 1));
            }

            // Recompute positions for this pair
            a.x = a.pivotX + this.stringLength * Math.sin(a.angle);
            a.y = this.pivotY + this.stringLength * Math.cos(a.angle);
            b.x = b.pivotX + this.stringLength * Math.sin(b.angle);
            b.y = this.pivotY + this.stringLength * Math.cos(b.angle);

            // Velocity impulse along normal
            const vax = a.omega * this.stringLength * Math.cos(a.angle);
            const vay = -a.omega * this.stringLength * Math.sin(a.angle);
            const vbx = b.omega * this.stringLength * Math.cos(b.angle);
            const vby = -b.omega * this.stringLength * Math.sin(b.angle);

            const relNormalVel = (vax - vbx) * nx + (vay - vby) * ny;
            if (relNormalVel > 0) {
              const e = this.restitution;
              if (i === this.dragIndex) {
                const j = (1 + e) * relNormalVel;
                b.omega += (j * (tbx * nx + tby * ny)) / this.stringLength;
              } else if (i + 1 === this.dragIndex) {
                const j = (1 + e) * relNormalVel;
                a.omega -= (j * (tax * nx + tay * ny)) / this.stringLength;
              } else {
                const j = ((1 + e) * relNormalVel) * 0.5;
                a.omega -= (j * (tax * nx + tay * ny)) / this.stringLength;
                b.omega += (j * (tbx * nx + tby * ny)) / this.stringLength;
              }
            }
          }
        }
      }
    }

    // 4. Emit clean audio/visual collision events for genuine impacts
    const minImpactPxPerSec = 36; // suppresses resting micro-chatter
    const maxImpactPxPerSec = Math.sqrt(2 * this.gravity * this.stringLength * (1 - Math.cos(1.3)));

    for (let i = 0; i < this.ballCount - 1; i++) {
      const speed = frameImpacts[i];
      if (speed > minImpactPxPerSec && this.pairCooldowns[i] <= 0) {
        const normVel = Math.min(1, Math.max(0.04, (speed - minImpactPxPerSec) / (maxImpactPxPerSec - minImpactPxPerSec)));
        const a = this.balls[i];
        const b = this.balls[i + 1];
        const clusterSize = frameClusters[i] || 1;

        a.impactGlow = Math.max(a.impactGlow, Math.min(1, 0.35 + normVel * 0.65));
        b.impactGlow = Math.max(b.impactGlow, Math.min(1, 0.35 + normVel * 0.65));

        this.pairCooldowns[i] = 0.055; // 55ms debounce per gap

        this.onCollision({
          pairIndex: i,
          ballA: i,
          ballB: i + 1,
          x: (a.x + b.x) * 0.5,
          y: (a.y + b.y) * 0.5,
          speed,
          velocity: normVel, // [0.04..1]
          clusterSize,
        });
      }
    }
  }
}
