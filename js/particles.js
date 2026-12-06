/*
 * Krono :: Fundo 16-bit Gotico + Particulas de Cinza Osso & Fagulhas (#34D374)
 * Otimizado para notebooks lentos (30fps, grid inteiro, pause automatico e auto-throttle).
 */
(function () {
  'use strict';
  var K = (window.KronoSite = window.KronoSite || {});

  var canvas = null;
  var ctx = null;
  var bgCache = null;
  var SCALE = 3;
  var cols = 0;
  var rows = 0;
  var lastResizeW = 0;
  var lastResizeH = 0;
  var resizeTimer = 0;
  var isCoarsePointer = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  var particles = [];
  var bursts = [];
  var pointer = null;
  var rafId = 0;
  var lastFrameAt = 0;
  var perfSamples = [];
  var throttled = false;

  var BONE_SHADES = ['#4A4A4A', '#6E6E6E', '#A8A8A8', '#F0F0F0'];

  function paintGothicBackdrop() {
    if (!bgCache) bgCache = document.createElement('canvas');
    bgCache.width = cols;
    bgCache.height = rows;
    var g = bgCache.getContext('2d');
    if (!g) return;

    g.fillStyle = '#000000';
    g.fillRect(0, 0, cols, rows);

    /* Gravura arquitetonica gotica sutil nas laterais sem competir com o centro */
    function drawArch(cx, topY, halfW, archH) {
      g.fillStyle = '#0D0D0D';
      for (var y = topY; y < rows; y++) {
        var leftX = Math.round(cx - halfW);
        var rightX = Math.round(cx + halfW);
        if (y >= topY + archH) {
          g.fillRect(leftX, y, 2, 1);
          g.fillRect(rightX - 1, y, 2, 1);
        } else {
          var t = (y - topY) / Math.max(1, archH);
          var span = Math.round(Math.pow(t, 0.72) * halfW);
          g.fillRect(cx - span, y, 1, 1);
          g.fillRect(cx + span, y, 1, 1);
        }
      }
      /* Cruz pixelada no topo do arco */
      g.fillStyle = '#181818';
      g.fillRect(cx - 2, Math.max(2, topY - 4), 5, 1);
      g.fillRect(cx, Math.max(0, topY - 7), 1, 7);
    }

    if (cols >= 220) {
      drawArch(Math.round(cols * 0.12), Math.round(rows * 0.14), 24, 34);
      drawArch(Math.round(cols * 0.88), Math.round(rows * 0.14), 24, 34);
    }

    /* Estrelas pixeladas esparsas nos cantos superiores */
    g.fillStyle = '#161616';
    for (var i = 0; i < 28; i++) {
      var sx = Math.floor(((i * 97 + 19) % 100) / 100 * cols);
      var sy = Math.floor(((i * 53 + 7) % 100) / 100 * (rows * 0.55));
      if (sx > cols * 0.28 && sx < cols * 0.72) continue;
      g.fillRect(sx, sy, 1, 1);
      if (i % 4 === 0) {
        g.fillRect(sx - 1, sy, 3, 1);
        g.fillRect(sx, sy - 1, 1, 3);
      }
    }
  }

  function seedParticles(count) {
    particles = [];
    for (var i = 0; i < count; i++) {
      var isGreen = i % 5 === 0;
      particles.push({
        x: Math.random() * cols,
        y: Math.random() * rows,
        vy: -(0.08 + Math.random() * 0.2),
        vx: (Math.random() - 0.5) * 0.06,
        size: i % 7 === 0 ? 2 : 1,
        color: isGreen ? '#34D374' : BONE_SHADES[i % BONE_SHADES.length],
        phase: Math.random() * 6.28,
      });
    }
  }

  function resize() {
    if (!canvas) return;
    var w = window.innerWidth || 1280;
    var h = window.innerHeight || 720;
    /* No mobile, ignora pequenas variacoes de altura da barra do navegador ao rolar */
    if (lastResizeW === w && Math.abs(lastResizeH - h) < 120 && cols > 0) return;
    lastResizeW = w;
    lastResizeH = h;
    SCALE = w < 720 || isCoarsePointer ? 4 : 3;
    cols = Math.max(80, Math.ceil(w / SCALE));
    rows = Math.max(60, Math.ceil(h / SCALE));
    canvas.width = cols;
    canvas.height = rows;
    paintGothicBackdrop();
    var targetCount = w < 600 ? 18 : w < 960 ? 28 : 40;
    if (!particles.length) {
      seedParticles(targetCount);
    } else {
      if (particles.length > targetCount) {
        particles = particles.slice(0, targetCount);
      }
      for (var i = 0; i < particles.length; i++) {
        particles[i].x = particles[i].x % cols;
        particles[i].y = particles[i].y % rows;
      }
    }
    drawStaticFrame();
  }

  function drawStaticFrame() {
    if (!ctx || !bgCache) return;
    ctx.drawImage(bgCache, 0, 0);
  }

  function drawFrame(now) {
    if (!K.a11y || !K.a11y.isParticlesEnabled() || document.hidden) {
      rafId = 0;
      drawStaticFrame();
      return;
    }

    rafId = window.requestAnimationFrame(drawFrame);

    /* Trava em 30fps para preservar bateria e notebooks lentos */
    if (now - lastFrameAt < 33) return;
    lastFrameAt = now;

    var tStart = performance.now();
    drawStaticFrame();

    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      p.phase += 0.08;
      p.y += p.vy;
      p.x += p.vx + Math.sin(p.phase) * 0.03;

      if (pointer) {
        var dx = p.x - pointer.x;
        var dy = p.y - pointer.y;
        var d2 = dx * dx + dy * dy;
        if (d2 > 1 && d2 < 260) {
          p.x += (dx / d2) * 0.9;
          p.y += (dy / d2) * 0.9;
        }
      }

      if (p.y < -2) {
        p.y = rows + 1;
        p.x = Math.random() * cols;
      }
      if (p.x < 0) p.x = cols - 1;
      if (p.x >= cols) p.x = 0;

      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
    }

    for (var b = bursts.length - 1; b >= 0; b--) {
      var sp = bursts[b];
      sp.x += sp.vx;
      sp.y += sp.vy;
      sp.life -= 1;
      if (sp.life <= 0) {
        bursts.splice(b, 1);
        continue;
      }
      ctx.fillStyle = sp.color;
      ctx.fillRect(Math.round(sp.x), Math.round(sp.y), 1, 1);
    }

    /* Monitoramento automatico de desempenho */
    if (!throttled && perfSamples.length < 45) {
      perfSamples.push(performance.now() - tStart);
      if (perfSamples.length === 45) {
        var slow = 0;
        for (var s = 0; s < perfSamples.length; s++) {
          if (perfSamples[s] > 12) slow++;
        }
        if (slow >= 12) {
          throttled = true;
          particles = particles.slice(0, Math.max(12, Math.floor(particles.length / 2)));
          if (K.a11y) {
            K.a11y.setPerfNote('modo leve ativado sozinho para manter o site fluido.', true);
          }
        }
      }
    }
  }

  function startLoop() {
    if (!canvas) return;
    if (!K.a11y || !K.a11y.isParticlesEnabled() || document.hidden) {
      drawStaticFrame();
      return;
    }
    if (!rafId) {
      lastFrameAt = 0;
      rafId = window.requestAnimationFrame(drawFrame);
    }
  }

  function burst(clientX, clientY) {
    if (!K.a11y || !K.a11y.isParticlesEnabled()) return;
    var gx = clientX / SCALE;
    var gy = clientY / SCALE;
    var colors = ['#34D374', '#F0F0F0', '#DC2626', '#34D374'];
    for (var i = 0; i < 14; i++) {
      var ang = (Math.PI * 2 * i) / 14 + Math.random() * 0.3;
      var spd = 0.4 + Math.random() * 0.9;
      bursts.push({
        x: gx,
        y: gy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 16 + Math.floor(Math.random() * 12),
        color: colors[i % colors.length],
      });
    }
  }

  K.particles = { burst: burst };

  document.addEventListener('DOMContentLoaded', function () {
    canvas = document.getElementById('gothic-bg');
    if (!canvas) return;
    ctx = canvas.getContext('2d', { alpha: false });
    resize();

    window.addEventListener(
      'resize',
      function () {
        window.clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(resize, 140);
      },
      { passive: true },
    );
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      } else {
        startLoop();
      }
    });

    if (!isCoarsePointer) {
      window.addEventListener(
        'mousemove',
        function (ev) {
          pointer = { x: ev.clientX / SCALE, y: ev.clientY / SCALE };
        },
        { passive: true },
      );
      window.addEventListener('mouseleave', function () {
        pointer = null;
      });
    }

    if (K.a11y && K.a11y.onChange) {
      K.a11y.onChange(function () {
        if (K.a11y.isParticlesEnabled()) {
          startLoop();
        } else {
          if (rafId) {
            window.cancelAnimationFrame(rafId);
            rafId = 0;
          }
          drawStaticFrame();
        }
      });
    }

    startLoop();
  });
})();
