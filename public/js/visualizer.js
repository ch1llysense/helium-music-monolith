const SECTION_PALETTES = {
  loop: { primary: '#22d3ee', secondary: '#e879f9', accent: '#fbbf24', wash: 'rgba(18, 22, 48, 0.36)' },
  intro: { primary: '#38bdf8', secondary: '#818cf8', accent: '#7dd3fc', wash: 'rgba(10, 20, 44, 0.42)' },
  build: { primary: '#fb923c', secondary: '#f43f5e', accent: '#fde047', wash: 'rgba(34, 14, 24, 0.38)' },
  breakdown: { primary: '#2dd4bf', secondary: '#60a5fa', accent: '#a7f3d0', wash: 'rgba(8, 26, 36, 0.42)' },
  drop: { primary: '#22d3ee', secondary: '#f472b6', accent: '#facc15', wash: 'rgba(28, 12, 38, 0.32)' },
  outro: { primary: '#94a3b8', secondary: '#38bdf8', accent: '#cbd5e1', wash: 'rgba(12, 16, 28, 0.48)' },
};

/**
 * Full-screen 3D-perspective Neon Tunnel Visualizer inspired by Google's Gemini Helium disco demo.
 * Renders concentric pulsing rings, cyan MIDI highway lane with live session notes,
 * floating slabs, gold disco discs, waveform horizon bars, and pulsing central Helium core.
 * Zero external dependencies — pure high-DPI Canvas projection.
 */
export class NeonVisualizer {
  constructor(canvas, audioEngine) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.audioEngine = audioEngine;
    this.session = null;
    this.rafId = null;
    this.time = 0;
    this.tunnelZ = 0;
    this.lastFrame = performance.now();
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.activeSection = 'loop';

    // Decorative floating slabs & gold discs in 3D space
    this.slabs = Array.from({ length: 24 }, (_, i) => ({
      x: (i % 2 === 0 ? -1 : 1) * (1.35 + (i % 5) * 0.42),
      y: ((i % 7) - 3) * 0.42,
      z: (i / 24) * 20,
      w: 0.45 + (i % 3) * 0.25,
      h: 0.14 + (i % 2) * 0.12,
      gold: i % 5 === 0,
    }));

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.floor(this.width * dpr);
    this.canvas.height = Math.floor(this.height * dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  setSession(session) {
    this.session = session;
  }

  setSection(section) {
    this.activeSection = section || 'loop';
  }

  start() {
    if (this.rafId) return;
    const loop = (now) => {
      const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
      this.lastFrame = now;
      this.draw(dt);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  _project(x, y, z, fov = 420) {
    const depth = Math.max(0.25, z);
    const scale = fov / depth;
    return {
      sx: this.width * 0.5 + x * scale,
      sy: this.height * 0.46 + y * scale,
      scale,
    };
  }

  draw(dt) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const cx = w * 0.5;
    const cy = h * 0.46;

    const metrics = this.audioEngine.getAudioMetrics();
    const isPlaying = this.audioEngine.playing;
    const bpm = this.session?.bpm || 122;
    const section = isPlaying ? this.audioEngine.getActiveSection() : (this.session?.activeSection || 'loop');
    const pal = SECTION_PALETTES[section] || SECTION_PALETTES.loop;

    this.time += dt;
    const speed = isPlaying ? (bpm / 120) * (5.2 + metrics.kickPulse * 3.2) : 1.1;
    this.tunnelZ = (this.tunnelZ + dt * speed) % 20;

    // Deep atmospheric backdrop with subtle radial stage glow
    const bgGrad = ctx.createRadialGradient(cx, cy, 12, cx, cy, Math.max(w, h) * 0.72);
    bgGrad.addColorStop(0, isPlaying ? '#131833' : '#0d111f');
    bgGrad.addColorStop(0.55, '#070a14');
    bgGrad.addColorStop(1, '#04060c');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle colored wash from section mood
    const wash = ctx.createRadialGradient(cx, cy, 20, cx, cy, Math.max(w, h) * 0.52);
    wash.addColorStop(0, this._alpha(pal.secondary, isPlaying ? 0.16 + metrics.kickPulse * 0.14 : 0.08));
    wash.addColorStop(0.5, this._alpha(pal.primary, isPlaying ? 0.08 : 0.04));
    wash.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, w, h);

    // 1. Perspective neon tunnel concentric rings
    const ringCount = 16;
    for (let i = 0; i < ringCount; i++) {
      let z = ((i * (20 / ringCount) - this.tunnelZ) + 20) % 20;
      if (z < 0.6) continue;
      const radiusBase = 2.6 + Math.sin(this.time * 1.4 + i * 0.4) * 0.08;
      const pulse = 1 + metrics.kickPulse * 0.12 + metrics.bass * 0.1;
      const p = this._project(radiusBase * pulse, 0, z, Math.min(w, h) * 0.58);
      const rx = Math.abs(p.sx - cx);
      const ry = rx * 0.62;
      const alpha = Math.max(0, Math.min(0.85, (1 - z / 20) * (isPlaying ? 0.72 : 0.36)));

      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, this.time * 0.08 + i * 0.05, 0, Math.PI * 2);
      ctx.lineWidth = Math.max(1, (1 - z / 20) * (2.6 + metrics.kickPulse * 2));
      ctx.strokeStyle = i % 2 === 0
        ? this._alpha(pal.primary, alpha)
        : this._alpha(pal.secondary, alpha * 0.8);
      ctx.stroke();
    }

    // 2. Side block clusters & floating slabs / gold disco discs
    for (const slab of this.slabs) {
      let z = ((slab.z - this.tunnelZ) + 20) % 20;
      if (z < 0.8) continue;
      const bob = Math.sin(this.time * 2.1 + slab.z) * 0.18;
      const p = this._project(slab.x * (1 + metrics.mid * 0.18), slab.y + bob, z, Math.min(w, h) * 0.58);
      const sw = slab.w * p.scale * 0.68;
      const sh = slab.h * p.scale * (1 + (slab.gold ? metrics.high * 0.9 : metrics.bass * 0.6));
      const alpha = Math.max(0, Math.min(0.92, (1 - z / 20) * 0.85));

      if (slab.gold) {
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, Math.max(2, sw * 0.36), 0, Math.PI * 2);
        ctx.fillStyle = this._alpha(pal.accent, alpha * 0.8);
        ctx.fill();
        ctx.strokeStyle = this._alpha('#ffffff', alpha * 0.45);
        ctx.lineWidth = 1;
        ctx.stroke();
      } else {
        ctx.fillStyle = this._alpha(slab.x < 0 ? pal.primary : pal.secondary, alpha * 0.32);
        ctx.strokeStyle = this._alpha(slab.x < 0 ? pal.primary : pal.secondary, alpha * 0.85);
        ctx.lineWidth = 1.2;
        ctx.fillRect(p.sx - sw * 0.5, p.sy - sh * 0.5, sw, sh);
        ctx.strokeRect(p.sx - sw * 0.5, p.sy - sh * 0.5, sw, sh);
      }
    }

    // 3. Cyan MIDI highway lane extending toward the viewer
    const laneY = 1.38;
    const laneHalfW = 1.15;
    const farLeft = this._project(-laneHalfW, laneY, 18, Math.min(w, h) * 0.62);
    const farRight = this._project(laneHalfW, laneY, 18, Math.min(w, h) * 0.62);
    const nearLeft = this._project(-laneHalfW, laneY, 1.0, Math.min(w, h) * 0.62);
    const nearRight = this._project(laneHalfW, laneY, 1.0, Math.min(w, h) * 0.62);

    const laneGrad = ctx.createLinearGradient(cx, farLeft.sy, cx, nearLeft.sy);
    laneGrad.addColorStop(0, this._alpha(pal.primary, 0.04));
    laneGrad.addColorStop(1, this._alpha(pal.primary, 0.22));
    ctx.beginPath();
    ctx.moveTo(farLeft.sx, farLeft.sy);
    ctx.lineTo(farRight.sx, farRight.sy);
    ctx.lineTo(nearRight.sx, nearRight.sy);
    ctx.lineTo(nearLeft.sx, nearLeft.sy);
    ctx.closePath();
    ctx.fillStyle = laneGrad;
    ctx.fill();

    // Lane rails & track dividers
    const trackNames = ['drums', 'bass', 'chords', 'arp', 'topLine'];
    for (let i = 0; i <= trackNames.length; i++) {
      const lx = -laneHalfW + (laneHalfW * 2 * i) / trackNames.length;
      const pFar = this._project(lx, laneY, 18, Math.min(w, h) * 0.62);
      const pNear = this._project(lx, laneY, 1.0, Math.min(w, h) * 0.62);
      ctx.beginPath();
      ctx.moveTo(pFar.sx, pFar.sy);
      ctx.lineTo(pNear.sx, pNear.sy);
      ctx.strokeStyle = this._alpha(pal.primary, i === 0 || i === trackNames.length ? 0.65 : 0.22);
      ctx.lineWidth = i === 0 || i === trackNames.length ? 2 : 1;
      ctx.stroke();
    }

    // Live MIDI note blocks flying down the cyan highway
    if (this.session) {
      const totalBeats = (this.session.barCount || 4) * 4;
      const playBeat = isPlaying ? this.audioEngine.getBeatPosition() : (this.time * 0.5) % totalBeats;

      trackNames.forEach((tid, laneIdx) => {
        const track = this.session.tracks?.[tid];
        if (!track || track.mute) return;
        const lxCenter = -laneHalfW + ((laneIdx + 0.5) / trackNames.length) * laneHalfW * 2;
        const laneUnitW = (laneHalfW * 2) / trackNames.length;

        for (const note of track.notes || []) {
          let ahead = (note.startBeat - playBeat + totalBeats) % totalBeats;
          if (ahead > 8) continue; // Show next 8 beats approaching
          const z = 1.2 + (ahead / 8) * 16.5;
          const p = this._project(lxCenter, laneY - 0.04, z, Math.min(w, h) * 0.62);
          const bw = laneUnitW * 0.72 * p.scale * 0.55;
          const bh = Math.max(3, Math.min(18, (note.duration || 0.25) * 0.55 * p.scale * 0.35));
          const alpha = Math.max(0.15, Math.min(0.95, 1 - z / 19));

          ctx.fillStyle = this._alpha(track.color || pal.primary, alpha * 0.9);
          ctx.fillRect(p.sx - bw * 0.5, p.sy - bh, bw, bh);
          if (ahead < 0.35 && isPlaying) {
            ctx.fillStyle = this._alpha('#ffffff', 0.85);
            ctx.fillRect(p.sx - bw * 0.5, p.sy - bh, bw, Math.max(2, bh * 0.35));
          }
        }
      });
    }

    // Playhead hit bar on highway
    const hitL = this._project(-laneHalfW, laneY, 1.45, Math.min(w, h) * 0.62);
    const hitR = this._project(laneHalfW, laneY, 1.45, Math.min(w, h) * 0.62);
    ctx.beginPath();
    ctx.moveTo(hitL.sx, hitL.sy);
    ctx.lineTo(hitR.sx, hitR.sy);
    ctx.strokeStyle = this._alpha('#ffffff', 0.5 + metrics.kickPulse * 0.45);
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // 4. Radial waveform dashes around the central Helium core
    const coreRadius = Math.min(w, h) * (0.095 + metrics.kickPulse * 0.025 + metrics.bass * 0.028);
    const bars = 48;
    for (let i = 0; i < bars; i++) {
      const ang = (i / bars) * Math.PI * 2 + this.time * 0.25;
      const bin = metrics.freq[i % metrics.freq.length] || 0;
      const amp = isPlaying ? (bin / 255) * 44 : (Math.sin(this.time * 2 + i * 0.5) * 0.5 + 0.5) * 8;
      const r1 = coreRadius + 10;
      const r2 = r1 + 4 + amp;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
      ctx.lineTo(cx + Math.cos(ang) * r2, cy + Math.sin(ang) * r2);
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = i % 3 === 0
        ? this._alpha(pal.accent, 0.78)
        : this._alpha(pal.primary, 0.72);
      ctx.stroke();
    }

    // 5. Glowing central Helium ring core
    const coreGlow = ctx.createRadialGradient(cx, cy, coreRadius * 0.2, cx, cy, coreRadius * 2.2);
    coreGlow.addColorStop(0, this._alpha(pal.primary, 0.35 + metrics.kickPulse * 0.35));
    coreGlow.addColorStop(0.5, this._alpha(pal.secondary, 0.14));
    coreGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = coreGlow;
    ctx.beginPath();
    ctx.arc(cx, cy, coreRadius * 2.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, coreRadius, 0, Math.PI * 2);
    ctx.strokeStyle = this._alpha('#f8fafc', 0.82);
    ctx.lineWidth = 3 + metrics.kickPulse * 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, coreRadius * 0.78, 0, Math.PI * 2);
    ctx.strokeStyle = this._alpha(pal.primary, 0.75);
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  _alpha(hex, a) {
    const clean = hex.replace('#', '');
    if (clean.length !== 6) return hex;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
  }
}
