/**
 * Анимированный фон в стиле Края: мерцающие звёзды, восходящие частицы портала
 * и редкие «падающие эндер-жемчуги». Рисуется на canvas внутри [data-backdrop-canvas].
 * Учитывает prefers-reduced-motion и скрытие окна.
 */
(() => {
  "use strict";

  const canvas = document.querySelector("canvas[data-backdrop-canvas]");
  if (!canvas) return;

  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return;

  const reduceMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const STAR_COLORS = [
    [233, 220, 255],
    [196, 167, 255],
    [240, 171, 252],
    [167, 139, 250],
    [255, 255, 255],
    [94, 234, 212],
    [245, 208, 254],
  ];

  const SPARK_COLORS = [
    [196, 167, 255],
    [167, 139, 250],
    [240, 171, 252],
    [232, 121, 249],
    [139, 92, 246],
    [94, 234, 212],
  ];

  let width = 0;
  let height = 0;
  let dpr = 1;
  let stars = [];
  let sparks = [];
  let streaks = [];
  let rafId = 0;
  let lastTs = 0;
  let elapsed = 0;
  let nextStreak = 0.55;
  let resizeTimer = 0;

  const rand = (min, max) => min + Math.random() * (max - min);
  const pick = (list) => list[(Math.random() * list.length) | 0];
  const rgba = (rgb, alpha) => `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha.toFixed(3)})`;

  function makeStar() {
    const color = pick(STAR_COLORS);
    return {
      x: Math.random() * width,
      y: Math.random() * height,
      size: Math.random() < 0.84 ? rand(0.9, 1.8) : rand(1.8, 2.7),
      color,
      alpha: rand(0.22, 0.8),
      speed: rand(0.35, 1.6),
      phase: rand(0, Math.PI * 2),
      driftX: rand(-4.5, 4.5),
      driftY: rand(-3, 2.4),
      pixel: Math.random() < 0.4,
    };
  }

  function makeSpark(initial = false) {
    const color = pick(SPARK_COLORS);
    const size = Math.random() < 0.72 ? rand(1.4, 2.6) : rand(2.6, 4);
    const maxLife = rand(6, 13);
    return {
      x: Math.random() * width,
      y: initial ? Math.random() * height : height + rand(4, 40),
      baseX: 0,
      size,
      color,
      vy: rand(8, 22) * (size / 2.4),
      swayAmp: rand(8, 26),
      swayFreq: rand(0.25, 0.7),
      swayPhase: rand(0, Math.PI * 2),
      life: initial ? rand(0, maxLife) : 0,
      maxLife,
      twinkle: rand(0.8, 2.2),
    };
  }

  function fillSparks(initial = false) {
    const target = Math.max(10, Math.min(34, Math.round((width * height) / 46000)));
    while (sparks.length < target) {
      const spark = makeSpark(initial);
      spark.baseX = spark.x;
      sparks.push(spark);
    }
    if (sparks.length > target) sparks.length = target;
  }

  function fillStars() {
    const target = Math.max(46, Math.min(190, Math.round((width * height) / 8400)));
    stars = Array.from({ length: target }, makeStar);
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const nextW = Math.max(1, Math.round(rect.width || window.innerWidth));
    const nextH = Math.max(1, Math.round(rect.height || window.innerHeight));
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2);

    width = nextW;
    height = nextH;
    dpr = nextDpr;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    fillStars();
    sparks = [];
    fillSparks(true);
    streaks = [];

    if (reduceMotion) drawStatic();
  }

  function drawStars(dt) {
    for (const star of stars) {
      if (dt > 0) {
        star.x += star.driftX * dt;
        star.y += star.driftY * dt;
        if (star.x < -4) star.x = width + 4;
        if (star.x > width + 4) star.x = -4;
        if (star.y < -4) star.y = height + 4;
        if (star.y > height + 4) star.y = -4;
      }
      const twinkle = 0.62 + 0.38 * Math.sin(elapsed * star.speed + star.phase);
      const alpha = star.alpha * twinkle;
      ctx.fillStyle = rgba(star.color, alpha);
      const s = star.size;
      if (star.pixel) {
        ctx.fillRect(Math.round(star.x), Math.round(star.y), Math.ceil(s), Math.ceil(s));
      } else {
        ctx.beginPath();
        ctx.arc(star.x, star.y, s * 0.62, 0, Math.PI * 2);
        ctx.fill();
      }
      if (s > 1.9) {
        ctx.fillStyle = rgba(star.color, alpha * 0.16);
        ctx.fillRect(star.x - s * 2.2, star.y - 0.5, s * 4.4, 1);
        ctx.fillRect(star.x - 0.5, star.y - s * 2.2, 1, s * 4.4);
      }
    }
  }

  function drawSparks(dt) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const spark of sparks) {
      if (dt > 0) {
        spark.life += dt;
        spark.y -= spark.vy * dt;
        spark.x = spark.baseX + Math.sin(elapsed * spark.swayFreq + spark.swayPhase) * spark.swayAmp;
        if (spark.life >= spark.maxLife || spark.y < -20) {
          const fresh = makeSpark(false);
          fresh.baseX = Math.random() * width;
          fresh.x = fresh.baseX + Math.sin(elapsed * fresh.swayFreq + fresh.swayPhase) * fresh.swayAmp;
          Object.assign(spark, fresh);
        }
      }
      const t = Math.max(0, Math.min(1, spark.life / spark.maxLife));
      const fade = Math.sin(Math.PI * t);
      const pulse = 0.72 + 0.28 * Math.sin(elapsed * spark.twinkle + spark.swayPhase);
      const alpha = fade * pulse;
      if (alpha <= 0.01) continue;

      const s = spark.size;
      ctx.fillStyle = rgba(spark.color, alpha * 0.16);
      ctx.fillRect(spark.x - s * 2.1, spark.y - s * 2.1, s * 4.2, s * 4.2);
      ctx.fillStyle = rgba(spark.color, alpha * 0.34);
      ctx.fillRect(spark.x - s, spark.y - s, s * 2, s * 2);
      ctx.fillStyle = rgba([255, 255, 255], alpha * 0.72);
      ctx.fillRect(spark.x - s * 0.42, spark.y - s * 0.42, s * 0.84, s * 0.84);
    }
    ctx.restore();
  }

  function spawnStreak() {
    const fromLeft = Math.random() < 0.5;
    const color = Math.random() < 0.6 ? [94, 234, 212] : [216, 180, 254];
    const angle = fromLeft ? rand(0.32, 0.55) : Math.PI - rand(0.32, 0.55);
    const speed = rand(300, 460);
    streaks.push({
      x: fromLeft ? rand(-40, width * 0.35) : rand(width * 0.65, width + 40),
      y: rand(height * 0.04, height * 0.42),
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed * 0.62,
      color,
      life: 0,
      maxLife: rand(0.85, 1.35),
      size: rand(2.2, 3.4),
    });
    nextStreak = elapsed + rand(3.2, 7.5);
  }

  function drawStreaks(dt) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = streaks.length - 1; i >= 0; i -= 1) {
      const streak = streaks[i];
      streak.life += dt;
      if (streak.life >= streak.maxLife) {
        streaks.splice(i, 1);
        continue;
      }
      streak.x += streak.vx * dt;
      streak.y += streak.vy * dt;

      const t = streak.life / streak.maxLife;
      const fade = Math.sin(Math.PI * Math.min(1, t * 1.08));
      const len = 0.11;
      const tailX = streak.x - streak.vx * len;
      const tailY = streak.y - streak.vy * len;

      const gradient = ctx.createLinearGradient(tailX, tailY, streak.x, streak.y);
      gradient.addColorStop(0, rgba(streak.color, 0));
      gradient.addColorStop(1, rgba(streak.color, 0.75 * fade));
      ctx.strokeStyle = gradient;
      ctx.lineWidth = streak.size * 0.9;
      ctx.lineCap = "butt";
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.lineTo(streak.x, streak.y);
      ctx.stroke();

      const s = streak.size;
      ctx.fillStyle = rgba(streak.color, 0.3 * fade);
      ctx.fillRect(streak.x - s * 1.9, streak.y - s * 1.9, s * 3.8, s * 3.8);
      ctx.fillStyle = rgba([255, 255, 255], 0.92 * fade);
      ctx.fillRect(streak.x - s * 0.5, streak.y - s * 0.5, s, s);
    }
    ctx.restore();
  }

  function drawStatic() {
    ctx.clearRect(0, 0, width, height);
    elapsed = 2.4;
    drawStars(0);
    drawSparks(0);
  }

  function frame(ts) {
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;

    if (!document.hidden) {
      elapsed += dt;
      if (elapsed >= nextStreak) spawnStreak();

      ctx.clearRect(0, 0, width, height);
      drawStars(dt);
      drawSparks(dt);
      drawStreaks(dt);
    }

    rafId = window.requestAnimationFrame(frame);
  }

  function start() {
    if (rafId) return;
    lastTs = 0;
    rafId = window.requestAnimationFrame(frame);
  }

  function stop() {
    if (!rafId) return;
    window.cancelAnimationFrame(rafId);
    rafId = 0;
  }

  resize();

  if (!reduceMotion) {
    start();
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) stop();
      else start();
    });
  }

  window.addEventListener("resize", () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(resize, 120);
  });

  if (typeof ResizeObserver === "function") {
    const observer = new ResizeObserver(() => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(resize, 120);
    });
    if (canvas.parentElement) observer.observe(canvas.parentElement);
  }
})();
