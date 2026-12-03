/**
 * Interactive 2D Windshield Splatter Overlay (raindrops, mud splashes, snow)
 * that physically gets wiped clean in real time when the Co-Driver switches Wipers ON!
 */
export function createWindshieldEffect(canvas) {
  const ctx = canvas.getContext('2d');
  let width = 1;
  let height = 1;
  const drops = [];
  const MAX_DROPS = 95;
  let spawnAcc = 0;

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    width = Math.max(1, Math.floor(window.innerWidth * dpr));
    height = Math.max(1, Math.floor(window.innerHeight * dpr));
    canvas.width = width;
    canvas.height = height;
  }
  resize();
  window.addEventListener('resize', resize);

  function clear() {
    drops.length = 0;
    ctx.clearRect(0, 0, width, height);
  }

  function update(dt, { active, weather, theme, speed, offRoad, inSplash, surfaceMudRate, wipersOn, wiperSweep }) {
    if (!active) {
      canvas.classList.add('hidden');
      return;
    }
    canvas.classList.remove('hidden');

    // Strictly separate falling rain/snow, mud splatter, and water splashes so dry Clear/Fog/Night NEVER spawn rain!
    const absSpeed = Math.abs(speed);
    const speedFactor = Math.min(1.6, 0.35 + absSpeed / 22);
    const isRaining = (weather.rain || 0) > 0.2;
    const isSnowBiome = theme.id === 'snow';

    const rainRate = isRaining ? weather.rain * 10.5 * speedFactor : 0;
    const mudBoost = offRoad && absSpeed > 6 ? 13 : 0;
    const surfaceBoost = (surfaceMudRate || 0) > 0 && absSpeed > 8 ? surfaceMudRate * 9.5 * speedFactor : 0;
    const rainMudSpray = isRaining && !isSnowBiome && absSpeed > 9 ? 2.6 * speedFactor : 0;
    const splashBoost = inSplash && absSpeed > 5 ? 46 : 0;
    const totalRate = rainRate + mudBoost + surfaceBoost + rainMudSpray + splashBoost;

    spawnAcc += totalRate * dt;
    while (spawnAcc >= 1) {
      spawnAcc -= 1;
      if (drops.length < MAX_DROPS && totalRate > 0) {
        const roll = Math.random() * totalRate;
        let kind = 'mud';
        if (roll < splashBoost) {
          kind = 'splash';
        } else if (roll < splashBoost + rainRate) {
          kind = isSnowBiome ? 'snow' : 'rain';
        } else {
          kind = isSnowBiome && !offRoad && (surfaceMudRate || 0) < 0.2 ? 'snow' : 'mud';
        }

        const isWaterSplash = kind === 'splash';
        const isMud = kind === 'mud';
        const isSnow = kind === 'snow';
        drops.push({
          x: Math.random() * width,
          y: Math.random() * height * 0.92,
          r: isWaterSplash ? 12 + Math.random() * 22 : isMud ? 10 + Math.random() * 24 : isSnow ? 5 + Math.random() * 10 : 4 + Math.random() * 9,
          kind: isWaterSplash ? 'rain' : kind,
          alpha: isWaterSplash ? 0.65 + Math.random() * 0.2 : isMud ? 0.72 + Math.random() * 0.2 : 0.45 + Math.random() * 0.3,
        });
      }
    }

    // Wiper blade sweep erasure! Two blades sweeping arcs across the glass
    if (wipersOn && drops.length > 0) {
      const bladeAngle = -Math.PI * 0.92 + wiperSweep * Math.PI * 0.84;
      const pivots = [
        { px: width * 0.30, py: height * 1.02, len: height * 0.88 },
        { px: width * 0.72, py: height * 1.02, len: height * 0.88 },
      ];
      for (let i = drops.length - 1; i >= 0; i--) {
        const d = drops[i];
        let wiped = false;
        for (const p of pivots) {
          const dx = d.x - p.px;
          const dy = d.y - p.py;
          const dist = Math.hypot(dx, dy);
          if (dist < p.len) {
            const ang = Math.atan2(dy, dx);
            if (Math.abs(ang - bladeAngle) < 0.24) {
              wiped = true;
              break;
            }
          }
        }
        if (wiped) drops.splice(i, 1);
      }
    }

    // Render drops
    ctx.clearRect(0, 0, width, height);
    for (const d of drops) {
      if (d.kind === 'rain') {
        d.y += (30 + Math.abs(speed) * 2) * dt;
        if (d.y > height + 20) d.y = -10;
        ctx.fillStyle = `rgba(195, 225, 255, ${d.alpha})`;
        ctx.beginPath();
        ctx.ellipse(d.x, d.y, d.r * 0.7, d.r * 1.45, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (d.kind === 'snow') {
        ctx.fillStyle = `rgba(245, 250, 255, ${d.alpha})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Mud / sand splatter
        ctx.fillStyle =
          theme.id === 'desert'
            ? `rgba(176, 106, 56, ${d.alpha})`
            : `rgba(88, 63, 41, ${d.alpha})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(d.x + d.r * 0.65, d.y - d.r * 0.35, d.r * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  return { update, clear };
}
