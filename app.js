import { NewtonCradlePhysics } from './physics.js';
import { AcousticSynth } from './audio.js';

const canvas = document.getElementById('cradle-canvas');
const ctx = canvas.getContext('2d');

// UI Elements
const readoutEl = document.getElementById('live-readout');
const readoutNoteEl = document.getElementById('readout-note');
const readoutVelEl = document.getElementById('readout-vel');
const muteBtn = document.getElementById('mute-btn');
const muteLabel = document.getElementById('mute-label');
const iconSoundOn = document.getElementById('icon-sound-on');
const iconSoundOff = document.getElementById('icon-sound-off');

const btnDrop1 = document.getElementById('btn-drop-1');
const btnDrop2 = document.getElementById('btn-drop-2');
const btnCascade = document.getElementById('btn-cascade');
const btnReset = document.getElementById('btn-reset');
const selectInstrument = document.getElementById('select-instrument');
const selectScale = document.getElementById('select-scale');
const selectPitchMode = document.getElementById('select-pitch-mode');
const selectBalls = document.getElementById('select-balls');
const sliderReverb = document.getElementById('slider-reverb');

const synth = new AcousticSynth();

// Visual FX pools
const ripples = [];
const floatingNotes = [];
let hoverIndex = -1;
let readoutTimer = null;

let width = window.innerWidth;
let height = window.innerHeight;
let dpr = Math.min(window.devicePixelRatio || 1, 2);

const physics = new NewtonCradlePhysics({
  ballCount: 5,
  onCollision: handleCollision,
});

function handleCollision(event) {
  const { pairIndex, x, y, velocity, speed, clusterSize } = event;
  const panX = ((x - width * 0.5) / Math.max(160, physics.ballCount * physics.ballRadius * 2)) * 0.8;

  const result = synth.triggerCollision({
    pairIndex,
    ballCount: physics.ballCount,
    velocity,
    panX,
    clusterSize,
  });

  // Color shifts from warm amber on soft strikes to bright gold/cyan-white on fast strikes
  const hue = 36 + velocity * 14;
  const lightness = 60 + velocity * 22;

  ripples.push({
    x,
    y,
    radius: physics.ballRadius * 0.45,
    maxRadius: physics.ballRadius * (2.2 + velocity * 3.4),
    alpha: 0.65 + velocity * 0.35,
    hue,
    lightness,
    lineWidth: 1.5 + velocity * 2.5,
  });

  floatingNotes.push({
    x,
    y: y - physics.ballRadius * 1.15,
    vy: -36 - velocity * 34,
    alpha: 1,
    noteName: result.noteName,
    velocity,
    clusterSize,
    hue,
    lightness,
  });

  // Update top live readout
  const pct = Math.round(velocity * 100);
  const speedDisplay = Math.round(speed);
  readoutNoteEl.textContent = `♪ ${result.noteName}${clusterSize > 1 ? ` ×${clusterSize}` : ''}`;
  readoutVelEl.textContent = `${pct}% (${speedDisplay} px/s)`;
  readoutEl.classList.add('active');
  clearTimeout(readoutTimer);
  readoutTimer = setTimeout(() => readoutEl.classList.remove('active'), 900);
}

function resizeCanvas() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  width = window.innerWidth;
  height = window.innerHeight;
  canvas.width = Math.floor(width * dpr);
  canvas.height = Math.floor(height * dpr);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  physics.resize(width, height);
}

window.addEventListener('resize', resizeCanvas);
resizeCanvas();

// Pointer interactions (mouse & touch)
function getPointerPos(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: e.clientX - rect.left,
    y: e.clientY - rect.top,
  };
}

canvas.addEventListener('pointerdown', (e) => {
  synth.ensureContext();
  const pos = getPointerPos(e);
  const idx = physics.findBallAt(pos.x, pos.y);
  if (idx >= 0) {
    canvas.setPointerCapture(e.pointerId);
    physics.startDrag(idx, pos.x, pos.y);
    canvas.style.cursor = 'grabbing';
  }
});

canvas.addEventListener('pointermove', (e) => {
  const pos = getPointerPos(e);
  if (physics.dragIndex >= 0) {
    physics.dragTo(pos.x, pos.y);
    canvas.style.cursor = 'grabbing';
    return;
  }
  hoverIndex = physics.findBallAt(pos.x, pos.y);
  canvas.style.cursor = hoverIndex >= 0 ? 'grab' : 'default';
});

function releasePointer(e) {
  if (physics.dragIndex >= 0) {
    physics.endDrag();
    if (canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }
    canvas.style.cursor = hoverIndex >= 0 ? 'grab' : 'default';
  }
}

canvas.addEventListener('pointerup', releasePointer);
canvas.addEventListener('pointercancel', releasePointer);

// UI controls
function updateMuteUI() {
  muteBtn.classList.toggle('muted', synth.muted);
  muteBtn.setAttribute('aria-pressed', String(synth.muted));
  iconSoundOn.classList.toggle('hidden', synth.muted);
  iconSoundOff.classList.toggle('hidden', !synth.muted);
  muteLabel.textContent = synth.muted ? 'Muted' : 'Sound On';
}

muteBtn.addEventListener('click', () => {
  synth.ensureContext();
  synth.setMuted(!synth.muted);
  updateMuteUI();
});

btnDrop1.addEventListener('click', () => {
  synth.ensureContext();
  physics.triggerDrop(1, 'left', 48);
});

btnDrop2.addEventListener('click', () => {
  synth.ensureContext();
  physics.triggerDrop(2, 'left', 46);
});

btnCascade.addEventListener('click', () => {
  synth.ensureContext();
  physics.triggerCascade();
});

btnReset.addEventListener('click', () => {
  physics.reset();
});

selectInstrument.addEventListener('change', (e) => {
  synth.ensureContext();
  synth.setInstrument(e.target.value);
});

selectScale.addEventListener('change', (e) => {
  synth.ensureContext();
  synth.setScale(e.target.value);
});

selectPitchMode.addEventListener('change', (e) => {
  synth.ensureContext();
  synth.setPitchMode(e.target.value);
});

selectBalls.addEventListener('change', (e) => {
  physics.setBallCount(Number(e.target.value));
  physics.resize(width, height);
});

sliderReverb.addEventListener('input', (e) => {
  synth.setReverb(Number(e.target.value));
});

// Rendering helpers
function drawStageFrame() {
  const { pivotY, stringLength, ballRadius, ballSpacing, ballCount, centerX } = physics;
  const spanHalf = ((ballCount - 1) * ballSpacing) / 2 + ballRadius * 2.3;
  const barLeft = centerX - spanHalf;
  const barRight = centerX + spanHalf;
  const baseY = pivotY + stringLength + ballRadius * 2.15;

  // Ambient spotlight behind cradle
  const spot = ctx.createRadialGradient(
    centerX,
    pivotY + stringLength * 0.65,
    ballRadius,
    centerX,
    pivotY + stringLength * 0.65,
    stringLength * 1.4
  );
  spot.addColorStop(0, 'rgba(234, 179, 100, 0.06)');
  spot.addColorStop(0.5, 'rgba(130, 160, 210, 0.03)');
  spot.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = spot;
  ctx.fillRect(0, 0, width, height);

  // Architectural side frame pillars (minimal sleek studio cradle)
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';

  // Left & right support legs
  ctx.beginPath();
  ctx.moveTo(barLeft + 10, pivotY);
  ctx.lineTo(barLeft - 14, baseY);
  ctx.moveTo(barRight - 10, pivotY);
  ctx.lineTo(barRight + 14, baseY);
  ctx.stroke();

  // Subtle base plinth line
  const plinthGrad = ctx.createLinearGradient(barLeft - 36, baseY, barRight + 36, baseY);
  plinthGrad.addColorStop(0, 'rgba(255,255,255,0)');
  plinthGrad.addColorStop(0.15, 'rgba(255,255,255,0.14)');
  plinthGrad.addColorStop(0.5, 'rgba(234,179,100,0.22)');
  plinthGrad.addColorStop(0.85, 'rgba(255,255,255,0.14)');
  plinthGrad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.strokeStyle = plinthGrad;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(barLeft - 36, baseY);
  ctx.lineTo(barRight + 36, baseY);
  ctx.stroke();

  // Top suspension crossbar
  const barGrad = ctx.createLinearGradient(0, pivotY - 7, 0, pivotY + 7);
  barGrad.addColorStop(0, '#505868');
  barGrad.addColorStop(0.45, '#2b313c');
  barGrad.addColorStop(1, '#181c23');
  ctx.fillStyle = barGrad;
  ctx.beginPath();
  ctx.roundRect(barLeft, pivotY - 6, barRight - barLeft, 12, 6);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  return baseY;
}

function drawWaveform(baseY) {
  const data = synth.getWaveformData();
  if (!data) return;

  const { centerX, ballCount, ballSpacing, ballRadius } = physics;
  const span = Math.min(width * 0.72, (ballCount + 2) * ballSpacing + ballRadius * 2);
  const startX = centerX - span / 2;
  const waveY = baseY + 26;

  ctx.save();
  ctx.beginPath();
  let energy = 0;
  for (let i = 0; i < data.length; i++) {
    const v = (data[i] - 128) / 128;
    energy += Math.abs(v);
    const x = startX + (i / (data.length - 1)) * span;
    const envelope = Math.sin((i / (data.length - 1)) * Math.PI);
    const y = waveY + v * 32 * envelope;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  const avgEnergy = energy / data.length;
  ctx.strokeStyle = `rgba(234, 179, 100, ${Math.min(0.7, 0.12 + avgEnergy * 6)})`;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();
}

function drawDragGuide() {
  if (physics.dragIndex < 0) return;
  const b = physics.balls[physics.dragIndex];
  const { pivotY, stringLength } = physics;

  // Arc showing pull angle and estimated velocity intensity
  const angle = b.angle;
  const normStrength = Math.min(1, Math.abs(angle) / 1.25);

  ctx.save();
  ctx.setLineDash([4, 5]);
  ctx.strokeStyle = 'rgba(234, 179, 100, 0.38)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  const startA = Math.PI / 2;
  const endA = Math.PI / 2 - angle;
  ctx.arc(b.pivotX, pivotY, stringLength, Math.min(startA, endA), Math.max(startA, endA));
  ctx.stroke();
  ctx.setLineDash([]);

  // Predicted intensity label near dragged ball
  const deg = Math.round((Math.abs(angle) * 180) / Math.PI);
  const tier = normStrength < 0.3 ? 'Soft' : normStrength < 0.62 ? 'Medium' : normStrength < 0.85 ? 'Bright' : 'Fortissimo';
  ctx.font = '500 11px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(255, 224, 172, 0.9)';
  ctx.textAlign = 'center';
  ctx.fillText(`${deg}° · ${tier}`, b.x, b.y + physics.ballRadius + 22);
  ctx.restore();
}

function drawBallsAndWires(baseY) {
  const { pivotY, ballRadius, balls, dragIndex } = physics;

  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    const isHovered = i === hoverIndex && dragIndex < 0;
    const isDragged = i === dragIndex;

    // 1. Floor shadow directly below ball
    const heightRatio = Math.max(0.25, 1 - (baseY - b.y) / (physics.stringLength * 1.1));
    const shadowRx = ballRadius * (0.72 + (1 - heightRatio) * 0.35);
    const shadowAlpha = 0.36 * heightRatio;
    ctx.save();
    ctx.fillStyle = `rgba(0, 0, 0, ${shadowAlpha})`;
    ctx.beginPath();
    ctx.ellipse(b.x, baseY, shadowRx, ballRadius * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 2. Dual V-suspension steel wires (slight horizontal offset on top bar for 3D depth)
    ctx.save();
    ctx.strokeStyle = isDragged
      ? 'rgba(234, 179, 100, 0.75)'
      : `rgba(210, 220, 236, ${0.32 + b.impactGlow * 0.35})`;
    ctx.lineWidth = 1.25;

    ctx.beginPath();
    ctx.moveTo(b.pivotX - 4.5, pivotY + 3);
    ctx.lineTo(b.x, b.y - ballRadius * 0.88);
    ctx.moveTo(b.pivotX + 4.5, pivotY + 3);
    ctx.lineTo(b.x, b.y - ballRadius * 0.88);
    ctx.stroke();

    // Tiny brass anchor pin on top bar
    ctx.fillStyle = '#c59d5f';
    ctx.beginPath();
    ctx.arc(b.pivotX, pivotY, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 3. Impact bloom halo around sphere
    if (b.impactGlow > 0.01) {
      ctx.save();
      const glowGrad = ctx.createRadialGradient(b.x, b.y, ballRadius * 0.6, b.x, b.y, ballRadius * 2.1);
      glowGrad.addColorStop(0, `rgba(245, 190, 105, ${b.impactGlow * 0.45})`);
      glowGrad.addColorStop(1, 'rgba(245, 190, 105, 0)');
      ctx.fillStyle = glowGrad;
      ctx.beginPath();
      ctx.arc(b.x, b.y, ballRadius * 2.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 4. Metallic chrome / warm studio sphere
    ctx.save();
    const grad = ctx.createRadialGradient(
      b.x - ballRadius * 0.34,
      b.y - ballRadius * 0.36,
      ballRadius * 0.08,
      b.x,
      b.y,
      ballRadius
    );
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.18, '#dbe2ed');
    grad.addColorStop(0.55, '#6c7689');
    grad.addColorStop(0.86, '#2b313c');
    grad.addColorStop(1, '#14171d');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(b.x, b.y, ballRadius, 0, Math.PI * 2);
    ctx.fill();

    // Warm rim bounce light + hover/drag outline
    if (b.impactGlow > 0.02 || isHovered || isDragged) {
      ctx.strokeStyle = isDragged
        ? 'rgba(234, 179, 100, 0.9)'
        : isHovered
          ? 'rgba(255, 255, 255, 0.5)'
          : `rgba(245, 194, 112, ${b.impactGlow * 0.85})`;
      ctx.lineWidth = isDragged || isHovered ? 1.8 : 1.4;
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }

    // Top eyelet collar
    ctx.fillStyle = '#9aa3b2';
    ctx.beginPath();
    ctx.arc(b.x, b.y - ballRadius * 0.92, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function updateAndDrawFX(dt) {
  // Expanding acoustic ripples
  for (let i = ripples.length - 1; i >= 0; i--) {
    const r = ripples[i];
    r.radius += (r.maxRadius - r.radius) * Math.min(1, dt * 7.5);
    r.alpha -= dt * 1.45;
    if (r.alpha <= 0.01) {
      ripples.splice(i, 1);
      continue;
    }
    ctx.save();
    ctx.strokeStyle = `hsla(${r.hue}, 82%, ${r.lightness}%, ${r.alpha})`;
    ctx.lineWidth = r.lineWidth * r.alpha;
    ctx.beginPath();
    ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Floating musical notes
  for (let i = floatingNotes.length - 1; i >= 0; i--) {
    const n = floatingNotes[i];
    n.y += n.vy * dt;
    n.vy *= 0.97;
    n.alpha -= dt * 0.95;
    if (n.alpha <= 0.01) {
      floatingNotes.splice(i, 1);
      continue;
    }
    ctx.save();
    ctx.globalAlpha = n.alpha;
    ctx.font = '600 13px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = `hsl(${n.hue}, 86%, ${n.lightness}%)`;
    const label = n.clusterSize > 1 ? `♪ ${n.noteName} +` : `♪ ${n.noteName}`;
    ctx.fillText(label, n.x, n.y);
    ctx.restore();
  }
}

// Idle hint when cradle is completely still
function drawSubtleHint() {
  const totalMotion = physics.balls.reduce((acc, b) => acc + Math.abs(b.angle) + Math.abs(b.omega), 0);
  if (totalMotion > 0.04 || physics.dragIndex >= 0) return;

  ctx.save();
  ctx.font = '400 13px "Instrument Sans", sans-serif';
  ctx.fillStyle = 'rgba(200, 208, 222, 0.5)';
  ctx.textAlign = 'center';
  ctx.fillText(
    'Click & drag any ball outward, then release to strike a note',
    physics.centerX,
    physics.pivotY + physics.stringLength + physics.ballRadius * 3.5
  );
  ctx.restore();
}

// Main animation loop
let lastTime = performance.now();
function animate(now) {
  const dt = Math.min(0.033, (now - lastTime) / 1000);
  lastTime = now;

  physics.step(dt);

  ctx.clearRect(0, 0, width, height);
  const baseY = drawStageFrame();
  drawWaveform(baseY);
  drawDragGuide();
  drawBallsAndWires(baseY);
  updateAndDrawFX(dt);
  drawSubtleHint();

  requestAnimationFrame(animate);
}

requestAnimationFrame(animate);
