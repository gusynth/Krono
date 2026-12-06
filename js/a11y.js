/*
 * Krono :: Acessibilidade, Preferencias Persistentes, Som Retrô FM e Motion Pixel Construct
 */
(function () {
  'use strict';
  var K = (window.KronoSite = window.KronoSite || {});
  var STORAGE_KEY = 'krono_site_prefs_v1';
  var reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  var contrastQuery = window.matchMedia('(forced-colors: active)');

  var prefs = {
    reducedMotion: null,
    particles: true,
    highContrast: false,
    sound: false,
  };

  try {
    var saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      var parsed = JSON.parse(saved);
      if (parsed && typeof parsed === 'object') {
        if (typeof parsed.reducedMotion === 'boolean') prefs.reducedMotion = parsed.reducedMotion;
        if (typeof parsed.particles === 'boolean') prefs.particles = parsed.particles;
        if (typeof parsed.highContrast === 'boolean') prefs.highContrast = parsed.highContrast;
        if (typeof parsed.sound === 'boolean') prefs.sound = parsed.sound;
      }
    }
  } catch (e) {
    /* localStorage indisponivel em contexto restrito */
  }

  function savePrefs() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch (e) {
      /* ignora falha de escrita */
    }
  }

  function isReducedMotion() {
    if (typeof prefs.reducedMotion === 'boolean') return prefs.reducedMotion;
    return reduceQuery.matches;
  }

  function isParticlesEnabled() {
    return prefs.particles && !isReducedMotion();
  }

  function isHighContrast() {
    return prefs.highContrast || contrastQuery.matches;
  }

  function isSoundEnabled() {
    return prefs.sound;
  }

  var listeners = [];
  function notifyPrefs() {
    var html = document.documentElement;
    if (typeof prefs.reducedMotion === 'boolean') {
      html.setAttribute('data-reduced-motion', String(prefs.reducedMotion));
    } else {
      html.setAttribute('data-reduced-motion', reduceQuery.matches ? 'true' : 'false');
    }
    html.setAttribute('data-particles', String(isParticlesEnabled()));
    html.setAttribute('data-high-contrast', String(isHighContrast()));
    syncSwitches();
    for (var i = 0; i < listeners.length; i++) {
      listeners[i]();
    }
  }

  function syncSwitches() {
    var map = [
      ['sw-motion', isReducedMotion()],
      ['sw-particles', prefs.particles],
      ['sw-contrast', isHighContrast()],
      ['sw-sound', prefs.sound],
    ];
    for (var i = 0; i < map.length; i++) {
      var el = document.getElementById(map[i][0]);
      if (el) el.setAttribute('aria-checked', String(Boolean(map[i][1])));
    }
    var quickSound = document.getElementById('focus-sound-btn');
    if (quickSound) {
      quickSound.setAttribute('aria-pressed', String(prefs.sound));
      quickSound.textContent = prefs.sound ? 'som: ligado' : 'som: desligado';
    }
  }

  /* Sintetizador Web Audio enxuto (sem arquivos externos) */
  var audioCtx = null;
  function ensureAudio() {
    if (!prefs.sound) return null;
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(function () {});
    }
    return audioCtx;
  }

  function playTone(kind) {
    if (!prefs.sound) return;
    var ctx = ensureAudio();
    if (!ctx || ctx.state !== 'running') return;
    var notes =
      kind === 'complete'
        ? [392, 523.25, 659.25, 783.99]
        : kind === 'glitch'
          ? [220, 440]
          : [523.25];
    var step = kind === 'complete' ? 0.085 : 0.04;
    var dur = kind === 'complete' ? 0.14 : 0.055;
    for (var i = 0; i < notes.length; i++) {
      (function (freq, idx) {
        var t0 = ctx.currentTime + idx * step;
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(freq, t0);
        gain.gain.setValueAtTime(0.018, t0);
        gain.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + dur + 0.01);
        osc.onended = function () {
          osc.disconnect();
          gain.disconnect();
        };
      })(notes[i], i);
    }
  }

  /* Pixel Construct (transicao em degraus a prova de cliques rapidos) */
  var constructMeta = new WeakMap();
  function pixelConstruct(el) {
    if (!el || isReducedMotion() || document.hidden || typeof el.animate !== 'function') return;
    var now = performance.now();
    var meta = constructMeta.get(el) || { lastAt: 0, anim: null };
    var rapid = now - meta.lastAt < 180;
    meta.lastAt = now;
    if (meta.anim) meta.anim.cancel();
    meta.anim = el.animate(
      [
        { opacity: rapid ? 0.85 : 0.25, clipPath: rapid ? 'inset(0 0 18% 0)' : 'inset(0 0 42% 0)' },
        { opacity: 1, clipPath: 'inset(0 0 0 0)' },
      ],
      {
        duration: rapid ? 70 : 135,
        easing: rapid ? 'steps(2, end)' : 'steps(4, end)',
      },
    );
    meta.anim.onfinish = function () {
      el.style.clipPath = '';
      el.style.opacity = '';
    };
    constructMeta.set(el, meta);
  }

  function initSettingsMenu() {
    var btn = document.getElementById('settings-btn');
    var pop = document.getElementById('settings-popover');
    if (!btn || !pop) return;

    function toggleMenu(force) {
      var open = typeof force === 'boolean' ? force : pop.hidden;
      pop.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      if (open) {
        pixelConstruct(pop);
      }
    }

    btn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      toggleMenu();
    });

    document.addEventListener('click', function (ev) {
      if (!pop.hidden && !pop.contains(ev.target) && ev.target !== btn) {
        toggleMenu(false);
      }
    });

    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && !pop.hidden) {
        toggleMenu(false);
        btn.focus();
      }
    });

    var swMotion = document.getElementById('sw-motion');
    var swParticles = document.getElementById('sw-particles');
    var swContrast = document.getElementById('sw-contrast');
    var swSound = document.getElementById('sw-sound');

    if (swMotion) {
      swMotion.addEventListener('click', function () {
        prefs.reducedMotion = !isReducedMotion();
        savePrefs();
        notifyPrefs();
      });
    }
    if (swParticles) {
      swParticles.addEventListener('click', function () {
        prefs.particles = !prefs.particles;
        savePrefs();
        notifyPrefs();
      });
    }
    if (swContrast) {
      swContrast.addEventListener('click', function () {
        prefs.highContrast = !prefs.highContrast;
        savePrefs();
        notifyPrefs();
      });
    }
    if (swSound) {
      swSound.addEventListener('click', function () {
        prefs.sound = !prefs.sound;
        if (prefs.sound) ensureAudio();
        savePrefs();
        notifyPrefs();
        if (prefs.sound) playTone('tick');
      });
    }
  }

  function initInstallTerminal() {
    var cmdText = document.getElementById('install-cmd-text');
    var copyBtn = document.getElementById('install-copy-btn');
    var tabs = document.querySelectorAll('[data-install-tab]');
    if (!cmdText || !copyBtn || !tabs.length) return;

    var commands = {
      source: 'git clone https://github.com/gusynth/Krono.git',
      linux: 'git clone https://github.com/gusynth/Krono.git && cd Krono && npm install && npm run dist:cachyos',
    };
    var currentTab = 'source';

    for (var i = 0; i < tabs.length; i++) {
      tabs[i].addEventListener('click', function () {
        currentTab = this.getAttribute('data-install-tab') || 'source';
        cmdText.textContent = commands[currentTab] || commands.source;
        for (var j = 0; j < tabs.length; j++) {
          tabs[j].setAttribute('aria-pressed', String(tabs[j] === this));
        }
        copyBtn.removeAttribute('data-copied');
        copyBtn.textContent = 'copiar';
        playTone('tick');
      });
    }

    copyBtn.addEventListener('click', function () {
      var value = commands[currentTab] || commands.source;
      function markCopied() {
        copyBtn.setAttribute('data-copied', 'true');
        copyBtn.textContent = 'copiado ✓';
        playTone('tick');
        window.setTimeout(function () {
          copyBtn.removeAttribute('data-copied');
          copyBtn.textContent = 'copiar';
        }, 1800);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(value).then(markCopied).catch(markCopied);
      } else {
        markCopied();
      }
    });
  }

  function initReadingProgress() {
    var bar = document.getElementById('reading-progress');
    if (!bar) return;
    var raf = 0;
    function update() {
      raf = 0;
      var max = document.documentElement.scrollHeight - window.innerHeight;
      var ratio = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      bar.style.transform = 'scaleX(' + ratio.toFixed(4) + ')';
    }
    function queue() {
      if (!raf) raf = window.requestAnimationFrame(update);
    }
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    update();
  }

  K.a11y = {
    isReducedMotion: isReducedMotion,
    isParticlesEnabled: isParticlesEnabled,
    isHighContrast: isHighContrast,
    isSoundEnabled: isSoundEnabled,
    toggleSound: function () {
      prefs.sound = !prefs.sound;
      if (prefs.sound) ensureAudio();
      savePrefs();
      notifyPrefs();
      if (prefs.sound) playTone('tick');
      return prefs.sound;
    },
    setPerfNote: function (text, throttled) {
      var note = document.getElementById('settings-perf-note');
      if (!note) return;
      note.textContent = text;
      note.setAttribute('data-throttled', throttled ? 'true' : 'false');
    },
    onChange: function (fn) {
      listeners.push(fn);
    },
    playTone: playTone,
    pixelConstruct: pixelConstruct,
  };

  reduceQuery.addEventListener('change', notifyPrefs);
  contrastQuery.addEventListener('change', notifyPrefs);

  document.addEventListener('DOMContentLoaded', function () {
    initSettingsMenu();
    initInstallTerminal();
    initReadingProgress();
    notifyPrefs();
  });
})();
