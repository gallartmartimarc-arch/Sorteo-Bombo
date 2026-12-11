/**
 * LotteryDrum — 60 FPS HTML5 Canvas 2D/3D-Shaded Lottery Drum & Physics Engine
 * Features:
 * - Virtual coordinate space (600x564) scaled sharply to any viewport & DPR (<= 2)
 * - 3D-shaded glossy lottery balls with rolling numbers & specular reflections
 * - Gravity + rotating drum wall drag + 4 internal mixing paddles + elastic collisions
 * - Full draw choreography: IDLE -> MIXING -> EXTRACTING -> REVEALING -> SHOWN
 */
(function (global) {
  'use strict';

  const VIRTUAL_W = 600;
  const VIRTUAL_H = 564;
  const CX = 300;
  const CY = 252;
  const DRUM_RADIUS = 176;
  const OUTER_RIM_RADIUS = 192;

  const BALL_PALETTE = [
    { light: '#fca5a5', main: '#ef4444', dark: '#991b1b' }, // Ruby Red
    { light: '#93c5fd', main: '#3b82f6', dark: '#1e3a8a' }, // Royal Blue
    { light: '#6ee7b7', main: '#10b981', dark: '#065f46' }, // Emerald
    { light: '#d8b4fe', main: '#a855f7', dark: '#581c87' }, // Amethyst
    { light: '#fdba74', main: '#f97316', dark: '#9a3412' }, // Tangerine
    { light: '#67e8f9', main: '#06b6d4', dark: '#155e75' }, // Cyan
    { light: '#f9a8d4', main: '#ec4899', dark: '#831843' }, // Magenta
    { light: '#fde68a', main: '#f59e0b', dark: '#92400e' }, // Gala Gold
  ];

  const GOLD_WINNER_COLOR = {
    light: '#fffbeb',
    main: '#fbbf24',
    dark: '#92400e',
  };

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function easeOutBack(t) {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }

  class LotteryDrum {
    constructor(canvas, callbacks = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: true });
      this.callbacks = callbacks;

      // State machine: 'IDLE' | 'MIXING' | 'EXTRACTING' | 'REVEALING' | 'SHOWN'
      this.state = 'IDLE';
      this.drumAngle = 0;
      this.drumOmega = 0.28; // Gentle idle spin
      this.gateOpen = 0; // 0 = closed, 1 = fully open

      // Phase timers
      this.phaseElapsed = 0;
      this.mixDuration = 5;
      this.extractDuration = 1.25;
      this.revealDuration = 0.85;

      // Active draw payload
      this.currentResult = null;
      this.winningBall = null;
      this.sparkles = [];

      // Physics entities
      this.balls = [];
      this.participantCount = 0;

      // Timing & rendering
      this.rafId = null;
      this.lastTimestamp = 0;
      this.scale = 1;
      this.offsetX = 0;
      this.offsetY = 0;
      this.dpr = 1;

      this._initBalls(34);
      this._setupResizeObserver();
      this._startLoop();
    }

    _setupResizeObserver() {
      this._resize();
      if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
        this.resizeObserver = new ResizeObserver(() => this._resize());
        this.resizeObserver.observe(this.canvas.parentElement);
      } else {
        global.addEventListener('resize', () => this._resize());
      }
    }

    _resize() {
      const parent = this.canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      const cssW = Math.max(240, rect.width);
      const cssH = Math.max(225, rect.height);

      this.dpr = Math.min(global.devicePixelRatio || 1, 2);
      this.canvas.width = Math.round(cssW * this.dpr);
      this.canvas.height = Math.round(cssH * this.dpr);

      const scaleX = cssW / VIRTUAL_W;
      const scaleY = cssH / VIRTUAL_H;
      this.scale = Math.min(scaleX, scaleY);
      this.offsetX = (cssW - VIRTUAL_W * this.scale) * 0.5;
      this.offsetY = (cssH - VIRTUAL_H * this.scale) * 0.5;
    }

    /**
     * Updates visual ball population smoothly when participant count changes.
     */
    setParticipantCount(count) {
      this.participantCount = count;
      if (this.state !== 'IDLE') return;

      const targetBalls = count > 0 ? clamp(count, 16, 42) : 30;
      if (Math.abs(this.balls.length - targetBalls) >= 2 || this.balls.length === 0) {
        this._initBalls(targetBalls, count);
      } else {
        // Relabel existing balls neatly
        this.balls.forEach((b, i) => {
          b.label = count > 0 ? String((i % count) + 1) : String(i + 1);
        });
      }
    }

    _initBalls(ballCount, maxLabel = 0) {
      this.balls = [];
      const radius = ballCount > 36 ? 15.5 : ballCount > 28 ? 16.8 : 18.2;

      for (let i = 0; i < ballCount; i++) {
        const angle = global.CryptoRNG.getVisualRange(0, Math.PI * 2);
        const dist = global.CryptoRNG.getVisualRange(10, DRUM_RADIUS - radius - 18);
        const palette = BALL_PALETTE[i % BALL_PALETTE.length];
        const num = maxLabel > 0 ? ((i % maxLabel) + 1) : (i + 1);

        this.balls.push({
          x: CX + Math.cos(angle) * dist,
          y: CY + Math.sin(angle) * dist * 0.85 + 20,
          vx: global.CryptoRNG.getVisualRange(-35, 35),
          vy: global.CryptoRNG.getVisualRange(-20, 20),
          r: radius,
          color: palette,
          label: String(num),
          spinAngle: global.CryptoRNG.getVisualRange(0, Math.PI * 2),
          spinVel: global.CryptoRNG.getVisualRange(-2, 2),
          trail: [],
        });
      }
    }

    /**
     * Triggers a full draw sequence with a pre-selected CSPRNG result.
     */
    startDraw(result, durationSeconds = 5) {
      if (this.state !== 'IDLE' && this.state !== 'SHOWN') return false;

      this.currentResult = result;
      this.mixDuration = clamp(Number(durationSeconds) || 5, 3, 8);
      this.phaseElapsed = 0;
      this.gateOpen = 0;
      this.winningBall = null;
      this.sparkles = [];
      this.state = 'MIXING';

      // Initial energetic kick to scatter settled balls immediately
      for (const b of this.balls) {
        b.vx += global.CryptoRNG.getVisualRange(-260, 260);
        b.vy += global.CryptoRNG.getVisualRange(-360, -140);
        b.spinVel += global.CryptoRNG.getVisualRange(-10, 10);
      }

      if (this.callbacks.onPhaseChange) {
        this.callbacks.onPhaseChange('MIXING');
      }
      return true;
    }

    /**
     * Returns the drum cleanly to idle after winner modal is dismissed.
     */
    resetToIdle() {
      this.state = 'IDLE';
      this.phaseElapsed = 0;
      this.winningBall = null;
      this.currentResult = null;
      if (this.callbacks.onPhaseChange) {
        this.callbacks.onPhaseChange('IDLE');
      }
    }

    _startLoop() {
      this.lastTimestamp = performance.now();
      const tick = (now) => {
        // Clamp dt so tab-switching never causes physics explosions
        const dt = Math.min((now - this.lastTimestamp) / 1000, 0.05);
        this.lastTimestamp = now;

        this._update(dt);
        this._render();

        this.rafId = global.requestAnimationFrame(tick);
      };
      this.rafId = global.requestAnimationFrame(tick);
    }

    _update(dt) {
      // Smoothly close gate during IDLE
      if (this.state === 'IDLE') {
        this.drumOmega = lerp(this.drumOmega, 0.3, Math.min(1, dt * 3));
        this.gateOpen = lerp(this.gateOpen, 0, Math.min(1, dt * 5));
        this.drumAngle += this.drumOmega * dt;
        this._stepPhysics(dt, false);
        this._updateSparkles(dt);
        return;
      }

      this.phaseElapsed += dt;

      if (this.state === 'MIXING') {
        const progress = clamp(this.phaseElapsed / this.mixDuration, 0, 1);

        // Smooth bell-shaped angular velocity profile: accelerate -> vigorous spin -> smooth brake
        let targetOmega;
        if (progress < 0.16) {
          targetOmega = lerp(0.5, 8.6, easeOutCubic(progress / 0.16));
        } else if (progress < 0.78) {
          // Slight rhythmic modulation for organic mechanical feel
          targetOmega = 8.4 + Math.sin(this.phaseElapsed * 4.2) * 0.7;
        } else {
          const decelT = (progress - 0.78) / 0.22;
          targetOmega = lerp(8.4, 0.65, easeInOutCubic(decelT));
        }

        this.drumOmega = lerp(this.drumOmega, targetOmega, Math.min(1, dt * 8));
        this.drumAngle += this.drumOmega * dt;
        this._stepPhysics(dt, true, progress);

        if (progress >= 1) {
          this._enterExtractingPhase();
        }
      } else if (this.state === 'EXTRACTING') {
        const progress = clamp(this.phaseElapsed / this.extractDuration, 0, 1);

        // Brake drum to gentle rest
        this.drumOmega = lerp(this.drumOmega, 0, Math.min(1, dt * 6));
        this.drumAngle += this.drumOmega * dt;

        // Open metallic trapdoor smoothly
        this.gateOpen = easeOutCubic(clamp(progress / 0.35, 0, 1));

        // Update interior balls gently settling
        this._stepPhysics(dt, false);

        // Animate winning ball dropping from bottom chute onto the golden extraction tray
        if (this.winningBall) {
          const dropT = clamp((progress - 0.22) / 0.78, 0, 1);
          if (dropT > 0) {
            const eased = easeOutBack(Math.min(dropT, 1));
            this.winningBall.x = CX;
            this.winningBall.y = lerp(CY + DRUM_RADIUS - 14, CY + DRUM_RADIUS + 66, clamp(eased, 0, 1.06));
            this.winningBall.r = lerp(18, 25, easeOutCubic(dropT));
            this.winningBall.spinAngle += dt * 5 * (1 - dropT * 0.6);
            this.winningBall.visible = true;

            if (global.CryptoRNG.getVisualFloat() < 0.45) {
              this._spawnSparkle(this.winningBall.x, this.winningBall.y, 1);
            }
          }
        }

        if (progress >= 1) {
          this._enterRevealingPhase();
        }
      } else if (this.state === 'REVEALING') {
        const progress = clamp(this.phaseElapsed / this.revealDuration, 0, 1);
        this.drumOmega = lerp(this.drumOmega, 0, Math.min(1, dt * 5));
        this.gateOpen = lerp(this.gateOpen, 0.85, Math.min(1, dt * 3));
        this._stepPhysics(dt, false);

        if (this.winningBall) {
          const eased = easeOutBack(progress);
          this.winningBall.x = CX;
          this.winningBall.y = lerp(CY + DRUM_RADIUS + 66, CY + 6, eased);
          this.winningBall.r = lerp(25, 112, easeOutCubic(progress));
          this.winningBall.glowAlpha = easeOutCubic(progress);
          this.winningBall.spinAngle += dt * 3 * (1 - progress);

          if (global.CryptoRNG.getVisualFloat() < 0.65) {
            this._spawnSparkle(this.winningBall.x, this.winningBall.y, 2);
          }
        }

        if (progress >= 1) {
          this.state = 'SHOWN';
          this.phaseElapsed = 0;
          if (this.callbacks.onPhaseChange) {
            this.callbacks.onPhaseChange('SHOWN');
          }
          if (this.callbacks.onRevealComplete && this.currentResult) {
            this.callbacks.onRevealComplete(this.currentResult);
          }
        }
      } else if (this.state === 'SHOWN') {
        this._stepPhysics(dt, false);
        if (this.winningBall) {
          // Subtle floating gleam while modal is shown
          this.winningBall.y = CY + 6 + Math.sin(performance.now() * 0.003) * 4;
        }
      }

      this._updateSparkles(dt);
    }

    _enterExtractingPhase() {
      this.state = 'EXTRACTING';
      this.phaseElapsed = 0;
      const ticketNumber = this.currentResult ? String(this.currentResult.index + 1) : '★';

      this.winningBall = {
        x: CX,
        y: CY + DRUM_RADIUS - 14,
        r: 18,
        label: ticketNumber,
        winnerName: this.currentResult ? this.currentResult.winner.name : '',
        spinAngle: 0,
        visible: false,
        glowAlpha: 0,
      };

      if (global.AudioEngine) {
        global.AudioEngine.playGateOpen();
      }
      if (this.callbacks.onPhaseChange) {
        this.callbacks.onPhaseChange('EXTRACTING');
      }
    }

    _enterRevealingPhase() {
      this.state = 'REVEALING';
      this.phaseElapsed = 0;
      this._spawnSparkle(CX, CY + DRUM_RADIUS + 55, 22);

      if (global.AudioEngine) {
        global.AudioEngine.playBallExtract();
      }
      if (this.callbacks.onPhaseChange) {
        this.callbacks.onPhaseChange('REVEALING');
      }
    }

    _spawnSparkle(x, y, count = 1) {
      for (let i = 0; i < count; i++) {
        const angle = global.CryptoRNG.getVisualRange(0, Math.PI * 2);
        const speed = global.CryptoRNG.getVisualRange(35, 175);
        this.sparkles.push({
          x: x + global.CryptoRNG.getVisualRange(-12, 12),
          y: y + global.CryptoRNG.getVisualRange(-12, 12),
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 35,
          size: global.CryptoRNG.getVisualRange(2.2, 5.4),
          life: 1,
          decay: global.CryptoRNG.getVisualRange(0.9, 1.8),
          hue: global.CryptoRNG.getVisualFloat() > 0.3 ? '#fde68a' : '#38bdf8',
        });
      }
    }

    _updateSparkles(dt) {
      for (let i = this.sparkles.length - 1; i >= 0; i--) {
        const s = this.sparkles[i];
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vy += 180 * dt;
        s.life -= s.decay * dt;
        if (s.life <= 0) {
          this.sparkles.splice(i, 1);
        }
      }
    }

    /**
     * Sub-stepped 2D lottery drum physics:
     * Gravity + Drum Wall Tangential Friction + 4 Rotating Mixing Paddles + Elastic Ball Collisions
     */
    _stepPhysics(dt, isMixing, mixProgress = 0) {
      const subSteps = 2;
      const subDt = dt / subSteps;
      const gravity = isMixing ? 780 : 680;
      const numBalls = this.balls.length;
      const speedFactor = clamp(Math.abs(this.drumOmega) / 8, 0, 1);

      for (let step = 0; step < subSteps; step++) {
        // 1. Apply forces & integrate velocities
        for (let i = 0; i < numBalls; i++) {
          const b = this.balls[i];

          // Gravity
          b.vy += gravity * subDt;

          // Subtle aerodynamic air drag
          const drag = isMixing ? 0.996 : 0.99;
          b.vx *= drag;
          b.vy *= drag;

          // During intense mixing, add organic air-vortex turbulence so balls fly across the drum
          if (isMixing && speedFactor > 0.35 && mixProgress < 0.85) {
            const dx = b.x - CX;
            const dy = b.y - CY;
            const dist = Math.hypot(dx, dy) || 1;

            // Tangential swirl boost + slight upward lift at bottom of drum
            const tx = -dy / dist;
            const ty = dx / dist;
            const swirlForce = 240 * speedFactor;
            b.vx += tx * swirlForce * subDt;
            b.vy += ty * swirlForce * subDt;

            // Random chaotic air-jet puffs when balls reach the bottom
            if (dy > DRUM_RADIUS * 0.45 && global.CryptoRNG.getVisualFloat() < 0.14) {
              b.vy -= global.CryptoRNG.getVisualRange(220, 480) * speedFactor;
              b.vx += global.CryptoRNG.getVisualRange(-240, 240) * speedFactor;
            }
          }

          // Integrate position
          b.x += b.vx * subDt;
          b.y += b.vy * subDt;
          b.spinAngle += b.spinVel * subDt;
          b.spinVel *= 0.985;

          // 2. Internal rotating mixing paddles (4 fins attached to inner drum wall)
          const dx = b.x - CX;
          const dy = b.y - CY;
          const dist = Math.hypot(dx, dy);

          if (dist > DRUM_RADIUS * 0.44 && Math.abs(this.drumOmega) > 0.15) {
            const ballAngle = Math.atan2(dy, dx);
            for (let p = 0; p < 4; p++) {
              const paddleAngle = this.drumAngle + p * (Math.PI * 0.5);
              let diff = ballAngle - paddleAngle;
              // Normalize to [-PI, PI]
              while (diff > Math.PI) diff -= Math.PI * 2;
              while (diff < -Math.PI) diff += Math.PI * 2;

              if (Math.abs(diff) < 0.16) {
                const tx = -Math.sin(paddleAngle);
                const ty = Math.cos(paddleAngle);
                const paddleSpeed = this.drumOmega * dist;

                // Scoop ball along paddle motion & flick slightly inward toward center
                b.vx = lerp(b.vx, tx * paddleSpeed * 0.85 - (dx / dist) * 110 * speedFactor, 0.32);
                b.vy = lerp(b.vy, ty * paddleSpeed * 0.85 - (dy / dist) * 110 * speedFactor, 0.32);
                b.spinVel += this.drumOmega * 0.65;
              }
            }
          }

          // 3. Drum circular boundary collision + wall friction
          const maxDist = DRUM_RADIUS - b.r - 3;
          if (dist > maxDist) {
            const nx = dx / (dist || 1);
            const ny = dy / (dist || 1);

            // Clamp inside drum wall
            b.x = CX + nx * maxDist;
            b.y = CY + ny * maxDist;

            // Radial velocity reflection
            const vDotN = b.vx * nx + b.vy * ny;
            if (vDotN > 0) {
              const restitution = isMixing ? 0.74 : 0.42;
              b.vx -= (1 + restitution) * vDotN * nx;
              b.vy -= (1 + restitution) * vDotN * ny;

              // Trigger acoustic lottery ball clack on impactful wall hits during spin
              if (isMixing && vDotN > 160 && global.AudioEngine) {
                global.AudioEngine.playBallClack(clamp(vDotN / 550, 0.18, 0.9));
              }
            }

            // Wall tangential grip (drum drags balls upward along its spinning surface)
            const tx = -ny;
            const ty = nx;
            const wallSpeed = this.drumOmega * maxDist;
            const vDotT = b.vx * tx + b.vy * ty;
            const grip = isMixing ? 0.24 : 0.16;
            const deltaT = (wallSpeed - vDotT) * grip;
            b.vx += tx * deltaT;
            b.vy += ty * deltaT;
            b.spinVel = clamp(b.spinVel + deltaT * 0.04, -18, 18);
          }
        }

        // 4. Pairwise ball-to-ball elastic collisions
        for (let i = 0; i < numBalls; i++) {
          const a = this.balls[i];
          for (let j = i + 1; j < numBalls; j++) {
            const b = this.balls[j];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const minDist = a.r + b.r;
            const distSq = dx * dx + dy * dy;

            if (distSq < minDist * minDist && distSq > 0.0001) {
              const dist = Math.sqrt(distSq);
              const nx = dx / dist;
              const ny = dy / dist;
              const overlap = (minDist - dist) * 0.5;

              // Positional correction
              a.x -= nx * overlap;
              a.y -= ny * overlap;
              b.x += nx * overlap;
              b.y += ny * overlap;

              // Relative velocity along normal
              const rvx = b.vx - a.vx;
              const rvy = b.vy - a.vy;
              const relNormal = rvx * nx + rvy * ny;

              if (relNormal < 0) {
                const restitution = isMixing ? 0.8 : 0.45;
                const impulse = -(1 + restitution) * relNormal * 0.5;
                a.vx -= impulse * nx;
                a.vy -= impulse * ny;
                b.vx += impulse * nx;
                b.vy += impulse * ny;

                // Subtle acoustic ball-on-ball clack during mixing
                if (isMixing && -relNormal > 190 && global.AudioEngine) {
                  global.AudioEngine.playBallClack(clamp(-relNormal / 600, 0.15, 0.75));
                }
              }
            }
          }
        }
      }

      // 5. Update motion trails for high-speed visual polish
      for (let i = 0; i < numBalls; i++) {
        const b = this.balls[i];
        const speed = Math.hypot(b.vx, b.vy);
        if (isMixing && speed > 210) {
          b.trail.push({ x: b.x, y: b.y });
          if (b.trail.length > 4) b.trail.shift();
        } else if (b.trail.length > 0) {
          b.trail.shift();
        }
      }
    }

    /* ========================================================================
       RENDERING PIPELINE (Layered 2D/3D Gala Visuals)
       ======================================================================== */

    _render() {
      const ctx = this.ctx;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

      // Apply uniform virtual coordinate transform
      ctx.scale(this.dpr, this.dpr);
      ctx.translate(this.offsetX, this.offsetY);
      ctx.scale(this.scale, this.scale);

      // 1. Ambient Gala Spotlight & Floor Shadow
      this._drawAmbientBackdrop(ctx);

      // 2. Metallic A-Frame Pedestal Stand (Behind Drum)
      this._drawStandBack(ctx);

      // 3. Drum Back Glass Interior & Depth Shading
      this._drawDrumInteriorBack(ctx);

      // 4. Internal Rotating Gold Mixing Paddles (Back Layer)
      this._drawInternalPaddles(ctx);

      // 5. Lottery Balls (Clipped cleanly to inner drum cavity)
      ctx.save();
      ctx.beginPath();
      ctx.arc(CX, CY, DRUM_RADIUS - 1, 0, Math.PI * 2);
      ctx.clip();
      this._drawBalls(ctx);
      ctx.restore();

      // 6. Front Glass Specular Reflections & Octagonal Rotating Gold Cage
      this._drawDrumFrontGlassAndCage(ctx);

      // 7. Bottom Extraction Chute & Animated Golden Trapdoor
      this._drawExtractionChute(ctx);

      // 8. Center Axle Hub & Front Stand Mounts
      this._drawCenterHubAndFrontMounts(ctx);

      // 9. Progress Ring around Bezel during Mixing
      if (this.state === 'MIXING') {
        this._drawMixingProgressArc(ctx);
      }

      // 10. Sparkles Layer
      this._drawSparkles(ctx);

      // 11. Extracted / Zooming Winning Ball Overlay
      if (this.winningBall && this.winningBall.visible) {
        this._drawWinningBallOverlay(ctx);
      }

      ctx.restore();
    }

    _drawAmbientBackdrop(ctx) {
      const isEnergized = this.state === 'MIXING' || this.state === 'EXTRACTING' || this.state === 'REVEALING';
      const glowRadius = isEnergized ? 275 : 235;
      const glowAlpha = isEnergized ? 0.24 : 0.12;

      const radial = ctx.createRadialGradient(CX, CY, 35, CX, CY, glowRadius);
      radial.addColorStop(0, `rgba(251, 191, 36, ${glowAlpha})`);
      radial.addColorStop(0.55, `rgba(56, 189, 248, ${glowAlpha * 0.35})`);
      radial.addColorStop(1, 'rgba(6, 9, 19, 0)');
      ctx.fillStyle = radial;
      ctx.beginPath();
      ctx.arc(CX, CY, glowRadius, 0, Math.PI * 2);
      ctx.fill();

      // Stage floor shadow beneath pedestal
      const floorShadow = ctx.createRadialGradient(CX, 528, 12, CX, 528, 185);
      floorShadow.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
      floorShadow.addColorStop(0.6, 'rgba(0, 0, 0, 0.32)');
      floorShadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = floorShadow;
      ctx.beginPath();
      ctx.ellipse(CX, 528, 185, 22, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    _drawStandBack(ctx) {
      ctx.save();

      // Metallic gold-gunmetal gradient for A-frame legs
      const legGrad = ctx.createLinearGradient(110, 260, 490, 525);
      legGrad.addColorStop(0, '#92400e');
      legGrad.addColorStop(0.25, '#fbbf24');
      legGrad.addColorStop(0.5, '#78350f');
      legGrad.addColorStop(0.75, '#f59e0b');
      legGrad.addColorStop(1, '#451a03');

      ctx.strokeStyle = legGrad;
      ctx.lineWidth = 14;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Left support arm from axle to floor base
      ctx.beginPath();
      ctx.moveTo(CX - OUTER_RIM_RADIUS - 18, CY);
      ctx.lineTo(CX - OUTER_RIM_RADIUS - 26, CY + 40);
      ctx.lineTo(138, 514);
      ctx.stroke();

      // Right support arm from axle to floor base
      ctx.beginPath();
      ctx.moveTo(CX + OUTER_RIM_RADIUS + 18, CY);
      ctx.lineTo(CX + OUTER_RIM_RADIUS + 26, CY + 40);
      ctx.lineTo(462, 514);
      ctx.stroke();

      // Sleek base bar connecting legs
      const baseGrad = ctx.createLinearGradient(115, 505, 485, 528);
      baseGrad.addColorStop(0, '#1e293b');
      baseGrad.addColorStop(0.5, '#334155');
      baseGrad.addColorStop(1, '#0f172a');

      ctx.fillStyle = baseGrad;
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
      ctx.lineWidth = 2;
      this._roundRect(ctx, 118, 504, 364, 22, 11);
      ctx.fill();
      ctx.stroke();

      // Horizontal axle shaft behind drum
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(CX - OUTER_RIM_RADIUS - 22, CY);
      ctx.lineTo(CX + OUTER_RIM_RADIUS + 22, CY);
      ctx.stroke();

      ctx.restore();
    }

    _drawDrumInteriorBack(ctx) {
      ctx.save();

      // Deep crystal sphere interior gradient
      const bgGrad = ctx.createRadialGradient(
        CX - 48,
        CY - 58,
        18,
        CX,
        CY,
        DRUM_RADIUS
      );
      bgGrad.addColorStop(0, 'rgba(30, 58, 138, 0.34)');
      bgGrad.addColorStop(0.55, 'rgba(15, 23, 42, 0.68)');
      bgGrad.addColorStop(1, 'rgba(2, 6, 23, 0.92)');

      ctx.beginPath();
      ctx.arc(CX, CY, DRUM_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = bgGrad;
      ctx.fill();

      // Subtle back-side rotating octagonal wireframe for 3D parallax depth
      ctx.save();
      ctx.translate(CX, CY);
      ctx.rotate(-this.drumAngle * 0.35);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.11)';
      ctx.lineWidth = 1.5;
      this._tracePolygon(ctx, 0, 0, DRUM_RADIUS * 0.86, 8);
      ctx.stroke();
      ctx.restore();

      ctx.restore();
    }

    _drawInternalPaddles(ctx) {
      ctx.save();
      ctx.translate(CX, CY);
      ctx.rotate(this.drumAngle);

      for (let i = 0; i < 4; i++) {
        ctx.save();
        ctx.rotate((i * Math.PI) / 2);

        const paddleGrad = ctx.createLinearGradient(DRUM_RADIUS * 0.45, -6, DRUM_RADIUS - 4, 6);
        paddleGrad.addColorStop(0, 'rgba(253, 230, 138, 0.35)');
        paddleGrad.addColorStop(0.5, 'rgba(245, 158, 11, 0.65)');
        paddleGrad.addColorStop(1, 'rgba(146, 64, 14, 0.8)');

        ctx.fillStyle = paddleGrad;
        ctx.strokeStyle = 'rgba(254, 243, 199, 0.45)';
        ctx.lineWidth = 1.2;

        this._roundRect(ctx, DRUM_RADIUS * 0.48, -5, DRUM_RADIUS * 0.49, 10, 5);
        ctx.fill();
        ctx.stroke();

        ctx.restore();
      }
      ctx.restore();
    }

    _drawBalls(ctx) {
      // Draw motion trails first
      for (const b of this.balls) {
        if (b.trail.length > 0) {
          for (let t = 0; t < b.trail.length; t++) {
            const pt = b.trail[t];
            const alpha = ((t + 1) / (b.trail.length + 1)) * 0.18;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, b.r * 0.86, 0, Math.PI * 2);
            ctx.fillStyle = b.color.main;
            ctx.globalAlpha = alpha;
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        }
      }

      // Draw each 3D-shaded lottery ball
      for (const b of this.balls) {
        this._drawSingle3DBall(ctx, b.x, b.y, b.r, b.color, b.label, b.spinAngle, false);
      }
    }

    _drawSingle3DBall(ctx, x, y, r, color, label, spinAngle, isHeroGold) {
      ctx.save();

      // Subtle ambient drop shadow
      ctx.beginPath();
      ctx.arc(x + r * 0.08, y + r * 0.14, r * 0.98, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
      ctx.fill();

      // Main 3D spherical body gradient
      const bodyGrad = ctx.createRadialGradient(
        x - r * 0.34,
        y - r * 0.34,
        r * 0.08,
        x,
        y,
        r
      );
      bodyGrad.addColorStop(0, color.light);
      bodyGrad.addColorStop(0.42, color.main);
      bodyGrad.addColorStop(1, color.dark);

      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = bodyGrad;
      ctx.fill();

      // Inner white lottery circle (moves subtly with spinAngle for 3D tumbling illusion)
      const wobbleX = isHeroGold ? 0 : Math.cos(spinAngle) * r * 0.16;
      const wobbleY = isHeroGold ? 0 : Math.sin(spinAngle) * r * 0.16;
      const badgeR = isHeroGold ? r * 0.56 : r * 0.52;

      ctx.beginPath();
      ctx.arc(x + wobbleX, y + wobbleY, badgeR, 0, Math.PI * 2);
      ctx.fillStyle = isHeroGold ? 'rgba(255, 251, 235, 0.96)' : 'rgba(255, 255, 255, 0.92)';
      ctx.fill();

      if (isHeroGold) {
        ctx.strokeStyle = 'rgba(217, 119, 6, 0.45)';
        ctx.lineWidth = Math.max(1.5, r * 0.035);
        ctx.stroke();
      }

      // Crisp ball number / label
      ctx.fillStyle = isHeroGold ? '#78350f' : '#0f172a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const fontScale =
        label.length >= 4
          ? 0.34
          : label.length === 3
            ? 0.44
            : label.length === 2
              ? 0.56
              : 0.64;
      const fontSize = Math.max(8, Math.round(r * fontScale));
      ctx.font = `700 ${fontSize}px Poppins, Inter, sans-serif`;
      ctx.fillText(label, x + wobbleX, y + wobbleY + 0.5);

      // Glossy top-left acrylic specular highlight
      ctx.save();
      ctx.translate(x - r * 0.3, y - r * 0.34);
      ctx.rotate(-0.55);
      const specGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 0.42);
      specGrad.addColorStop(0, 'rgba(255, 255, 255, 0.78)');
      specGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0.18)');
      specGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = specGrad;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.42, r * 0.24, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Subtle rim reflection at bottom-right
      ctx.beginPath();
      ctx.arc(x, y, r - 0.6, 0.15 * Math.PI, 0.45 * Math.PI);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.lineWidth = Math.max(1, r * 0.08);
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.restore();
    }

    _drawDrumFrontGlassAndCage(ctx) {
      ctx.save();

      // Rotating metallic octagonal cage ribs & spokes
      ctx.save();
      ctx.translate(CX, CY);
      ctx.rotate(this.drumAngle);

      // Subtle thin spokes radiating from hub
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.26)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 26, Math.sin(a) * 26);
        ctx.lineTo(Math.cos(a) * (OUTER_RIM_RADIUS - 6), Math.sin(a) * (OUTER_RIM_RADIUS - 6));
        ctx.stroke();
      }

      // Rotating octagonal brushed-gold faceted cage frame
      const octGrad = ctx.createLinearGradient(-OUTER_RIM_RADIUS, -OUTER_RIM_RADIUS, OUTER_RIM_RADIUS, OUTER_RIM_RADIUS);
      octGrad.addColorStop(0, '#fef3c7');
      octGrad.addColorStop(0.3, '#f59e0b');
      octGrad.addColorStop(0.6, '#b45309');
      octGrad.addColorStop(0.85, '#fbbf24');
      octGrad.addColorStop(1, '#78350f');

      ctx.strokeStyle = octGrad;
      ctx.lineWidth = 6.5;
      ctx.lineJoin = 'round';
      this._tracePolygon(ctx, 0, 0, OUTER_RIM_RADIUS - 3, 8);
      ctx.stroke();

      // Decorative gold bolts on each octagon vertex
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const bx = Math.cos(a) * (OUTER_RIM_RADIUS - 3);
        const by = Math.sin(a) * (OUTER_RIM_RADIUS - 3);
        ctx.beginPath();
        ctx.arc(bx, by, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#fef3c7';
        ctx.fill();
        ctx.strokeStyle = '#92400e';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      ctx.restore();

      // Outer stationary precision circular gold bezel
      const rimGrad = ctx.createLinearGradient(
        CX - OUTER_RIM_RADIUS,
        CY - OUTER_RIM_RADIUS,
        CX + OUTER_RIM_RADIUS,
        CY + OUTER_RIM_RADIUS
      );
      rimGrad.addColorStop(0, '#fef3c7');
      rimGrad.addColorStop(0.28, '#f59e0b');
      rimGrad.addColorStop(0.55, '#92400e');
      rimGrad.addColorStop(0.8, '#fbbf24');
      rimGrad.addColorStop(1, '#78350f');

      ctx.beginPath();
      ctx.arc(CX, CY, DRUM_RADIUS + 5, 0, Math.PI * 2);
      ctx.strokeStyle = rimGrad;
      ctx.lineWidth = 11;
      ctx.stroke();

      // Inner crystal bevel highlight
      ctx.beginPath();
      ctx.arc(CX, CY, DRUM_RADIUS - 1, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Stationary curved glass dome specular reflection (top-left)
      ctx.save();
      ctx.beginPath();
      ctx.arc(CX, CY, DRUM_RADIUS - 6, Math.PI * 1.08, Math.PI * 1.44);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 12;
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(CX, CY, DRUM_RADIUS - 22, Math.PI * 1.13, Math.PI * 1.35);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();

      ctx.restore();
    }

    _drawExtractionChute(ctx) {
      ctx.save();
      const gateY = CY + DRUM_RADIUS + 4;

      // Golden light glow pouring out when hatch opens
      if (this.gateOpen > 0.02) {
        const beamGrad = ctx.createRadialGradient(CX, gateY + 12, 4, CX, gateY + 34, 72);
        beamGrad.addColorStop(0, `rgba(253, 230, 138, ${0.65 * this.gateOpen})`);
        beamGrad.addColorStop(0.5, `rgba(245, 158, 11, ${0.28 * this.gateOpen})`);
        beamGrad.addColorStop(1, 'rgba(245, 158, 11, 0)');
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.arc(CX, gateY + 26, 72, 0, Math.PI * 2);
        ctx.fill();
      }

      // Chute metallic housing funnel
      const chuteGrad = ctx.createLinearGradient(CX - 38, gateY, CX + 38, gateY + 54);
      chuteGrad.addColorStop(0, '#1e293b');
      chuteGrad.addColorStop(0.5, '#0f172a');
      chuteGrad.addColorStop(1, '#1e293b');

      ctx.fillStyle = chuteGrad;
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2.5;

      ctx.beginPath();
      ctx.moveTo(CX - 34, gateY - 4);
      ctx.lineTo(CX + 34, gateY - 4);
      ctx.lineTo(CX + 26, gateY + 56);
      ctx.lineTo(CX - 26, gateY + 56);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Animated sliding double golden trapdoor leaves
      const slideOffset = this.gateOpen * 24;
      ctx.fillStyle = '#fbbf24';
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1.5;

      // Left door leaf
      this._roundRect(ctx, CX - 28 - slideOffset, gateY - 3, 28, 12, 3);
      ctx.fill();
      ctx.stroke();

      // Right door leaf
      this._roundRect(ctx, CX + slideOffset, gateY - 3, 28, 12, 3);
      ctx.fill();
      ctx.stroke();

      // Bottom curved collector tray
      const trayGrad = ctx.createLinearGradient(CX - 56, gateY + 62, CX + 56, gateY + 84);
      trayGrad.addColorStop(0, '#92400e');
      trayGrad.addColorStop(0.5, '#fbbf24');
      trayGrad.addColorStop(1, '#92400e');

      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = trayGrad;
      ctx.lineWidth = 3;
      this._roundRect(ctx, CX - 56, gateY + 58, 112, 22, 11);
      ctx.fill();
      ctx.stroke();

      ctx.restore();
    }

    _drawCenterHubAndFrontMounts(ctx) {
      ctx.save();

      // Left & Right side hub bearings
      [CX - OUTER_RIM_RADIUS - 18, CX + OUTER_RIM_RADIUS + 18].forEach((hx) => {
        const bearingGrad = ctx.createRadialGradient(hx - 3, CY - 3, 2, hx, CY, 14);
        bearingGrad.addColorStop(0, '#fef3c7');
        bearingGrad.addColorStop(0.5, '#f59e0b');
        bearingGrad.addColorStop(1, '#78350f');
        ctx.beginPath();
        ctx.arc(hx, CY, 13, 0, Math.PI * 2);
        ctx.fillStyle = bearingGrad;
        ctx.fill();
        ctx.strokeStyle = '#451a03';
        ctx.lineWidth = 2;
        ctx.stroke();
      });

      // Center drum hub medallion
      const hubGrad = ctx.createRadialGradient(CX - 8, CY - 8, 3, CX, CY, 26);
      hubGrad.addColorStop(0, '#fffbeb');
      hubGrad.addColorStop(0.35, '#fbbf24');
      hubGrad.addColorStop(0.8, '#b45309');
      hubGrad.addColorStop(1, '#451a03');

      ctx.beginPath();
      ctx.arc(CX, CY, 25, 0, Math.PI * 2);
      ctx.fillStyle = hubGrad;
      ctx.fill();
      ctx.strokeStyle = 'rgba(254, 243, 199, 0.7)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Inner dark emblem disc with rotating star
      ctx.save();
      ctx.translate(CX, CY);
      ctx.rotate(this.drumAngle);
      ctx.beginPath();
      ctx.arc(0, 0, 15, 0, Math.PI * 2);
      ctx.fillStyle = '#0f172a';
      ctx.fill();

      ctx.fillStyle = '#fbbf24';
      this._drawStar(ctx, 0, 0, 5, 9, 4);
      ctx.fill();
      ctx.restore();

      ctx.restore();
    }

    _drawMixingProgressArc(ctx) {
      const progress = clamp(this.phaseElapsed / this.mixDuration, 0, 1);
      ctx.save();
      ctx.beginPath();
      ctx.arc(
        CX,
        CY,
        OUTER_RIM_RADIUS + 14,
        -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * progress
      );
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 12;
      ctx.stroke();
      ctx.restore();
    }

    _drawSparkles(ctx) {
      ctx.save();
      for (const s of this.sparkles) {
        ctx.globalAlpha = clamp(s.life, 0, 1);
        ctx.fillStyle = s.hue;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size * s.life, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _drawWinningBallOverlay(ctx) {
      const wb = this.winningBall;
      ctx.save();

      // Subtle dark spotlight vignette & rotating golden sunburst behind zooming ball
      if (wb.glowAlpha > 0.01) {
        ctx.fillStyle = `rgba(6, 9, 19, ${0.52 * wb.glowAlpha})`;
        ctx.fillRect(-100, -100, VIRTUAL_W + 200, VIRTUAL_H + 200);

        // Rotating sunburst rays
        ctx.save();
        ctx.translate(wb.x, wb.y);
        ctx.rotate(performance.now() * 0.0008);
        const rayCount = 12;
        for (let i = 0; i < rayCount; i++) {
          ctx.rotate((Math.PI * 2) / rayCount);
          const rayGrad = ctx.createLinearGradient(0, 0, 0, -wb.r * 2.4);
          rayGrad.addColorStop(0, `rgba(253, 230, 138, ${0.34 * wb.glowAlpha})`);
          rayGrad.addColorStop(1, 'rgba(251, 191, 36, 0)');
          ctx.fillStyle = rayGrad;
          ctx.beginPath();
          ctx.moveTo(-wb.r * 0.14, 0);
          ctx.lineTo(wb.r * 0.14, 0);
          ctx.lineTo(wb.r * 0.36, -wb.r * 2.4);
          ctx.lineTo(-wb.r * 0.36, -wb.r * 2.4);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      // Golden outer halo around winning ball
      const halo = ctx.createRadialGradient(wb.x, wb.y, wb.r * 0.7, wb.x, wb.y, wb.r * 1.65);
      halo.addColorStop(0, 'rgba(251, 191, 36, 0.55)');
      halo.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(wb.x, wb.y, wb.r * 1.65, 0, Math.PI * 2);
      ctx.fill();

      // Draw hero 3D golden winning ball
      this._drawSingle3DBall(
        ctx,
        wb.x,
        wb.y,
        wb.r,
        GOLD_WINNER_COLOR,
        wb.label,
        wb.spinAngle,
        true
      );

      ctx.restore();
    }

    _tracePolygon(ctx, cx, cy, r, sides) {
      ctx.beginPath();
      for (let i = 0; i < sides; i++) {
        const a = (i * Math.PI * 2) / sides;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    }

    _roundRect(ctx, x, y, w, h, r) {
      const radius = Math.min(r, w * 0.5, h * 0.5);
      ctx.beginPath();
      ctx.moveTo(x + radius, y);
      ctx.arcTo(x + w, y, x + w, y + h, radius);
      ctx.arcTo(x + w, y + h, x, y + h, radius);
      ctx.arcTo(x, y + h, x, y, radius);
      ctx.arcTo(x, y, x + w, y, radius);
      ctx.closePath();
    }

    _drawStar(ctx, cx, cy, spikes, outerR, innerR) {
      let rot = (Math.PI / 2) * 3;
      const step = Math.PI / spikes;
      ctx.beginPath();
      ctx.moveTo(cx, cy - outerR);
      for (let i = 0; i < spikes; i++) {
        ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
        rot += step;
        ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
        rot += step;
      }
      ctx.closePath();
    }

    destroy() {
      if (this.rafId) global.cancelAnimationFrame(this.rafId);
      if (this.resizeObserver) this.resizeObserver.disconnect();
    }
  }

  global.LotteryDrum = LotteryDrum;
})(window);
