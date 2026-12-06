/*
 * Krono :: Cronometro 1:1 (ChronosAstrolabe, SlotDigits 5x7, 60 ticks, 20 blocos, Mini Timer e krono-toast)
 */
(function () {
  'use strict';
  var K = (window.KronoSite = window.KronoSite || {});

  var ROMAN = ['I', 'II', 'III', 'IV'];
  var PROGRESS_BLOCKS = 20;
  var SECOND_TICKS = 60;

  var PRESETS = {
    p25: { focus: 25 * 60000, 'short-break': 5 * 60000, 'long-break': 15 * 60000 },
    p50: { focus: 50 * 60000, 'short-break': 10 * 60000, 'long-break': 20 * 60000 },
    quick10: { focus: 10000, 'short-break': 5000, 'long-break': 5000 },
  };

  var PHASE_META = {
    focus: { tag: 'krono.sys', label: 'tempo de foco', startText: 'iniciar foco' },
    'short-break': { tag: 'pausa.sys', label: 'pausa curta', startText: 'iniciar pausa' },
    'long-break': { tag: 'pausa.sys', label: 'pausa longa', startText: 'iniciar pausa longa' },
    free: { tag: 'livre.sys', label: 'cronômetro livre', startText: 'iniciar sessão livre' },
  };

  var state = {
    preset: 'p25',
    phase: 'focus',
    running: false,
    paused: false,
    completed: false,
    cycle: 1,
    totalMs: PRESETS.p25.focus,
    remainingMs: PRESETS.p25.focus,
    elapsedMs: 0,
    deadline: 0,
    startedAt: 0,
    miniOpen: false,
    intervalId: 0,
    toastId: 0,
    toastRemainingMs: 8000,
    toastPaused: false,
    lastDigits: ['', '', '', ''],
  };

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function formatDisplay(ms) {
    var totalSeconds = state.phase === 'free' ? Math.floor(ms / 1000) : Math.ceil(ms / 1000);
    var mins = Math.floor(totalSeconds / 60);
    var secs = totalSeconds % 60;
    return {
      minutesText: pad2(mins),
      secondsText: pad2(secs),
      second: secs,
    };
  }

  function buildStaticChrome() {
    var rail = document.getElementById('pixel-seconds-rail');
    if (rail && !rail.children.length) {
      for (var t = 0; t < SECOND_TICKS; t++) {
        var tick = document.createElement('span');
        tick.className = 'pixel-second-tick';
        if (t % 5 === 0) tick.setAttribute('data-major', 'true');
        rail.appendChild(tick);
      }
    }

    var bar = document.getElementById('pixel-blocks-bar');
    if (bar && !bar.querySelector('.pixel-progress-block')) {
      var scanner = bar.querySelector('.pixel-free-scanner');
      for (var b = 0; b < PROGRESS_BLOCKS; b++) {
        var blk = document.createElement('span');
        blk.className = 'pixel-progress-block';
        bar.insertBefore(blk, scanner);
      }
    }

    var romanList = document.getElementById('roman-steps');
    if (romanList && !romanList.children.length && K.icons) {
      for (var c = 1; c <= 4; c++) {
        (function (num) {
          var li = document.createElement('li');
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.setAttribute('aria-label', 'ciclo ' + num + ' de 4');
          btn.appendChild(K.icons.createRomanSvg(ROMAN[num - 1], 2));
          btn.addEventListener('click', function () {
            state.cycle = num;
            render();
            if (K.a11y) K.a11y.playTone('tick');
          });
          li.appendChild(btn);
          romanList.appendChild(li);
        })(c);
      }
    }

    var toastProg = document.getElementById('hud-toast-progress');
    if (toastProg && !toastProg.children.length) {
      for (var p = 0; p < 16; p++) {
        var tb = document.createElement('span');
        tb.className = 'hud-toast-block';
        toastProg.appendChild(tb);
      }
    }
  }

  function renderDigitsContainer(containerId, chars, isRunning, animateChange) {
    var el = document.getElementById(containerId);
    if (!el || !K.icons) return;
    if (!el.children.length) {
      for (var i = 0; i < 5; i++) {
        if (i === 2) {
          var sep = document.createElement('span');
          sep.className = 'digit-separator pixel-colon-slot';
          sep.appendChild(K.icons.createColonSvg());
          el.appendChild(sep);
        } else {
          var slot = document.createElement('span');
          slot.className = 'digit-slot';
          var wheel = document.createElement('span');
          wheel.className = 'digit-wheel';
          slot.appendChild(wheel);
          el.appendChild(slot);
        }
      }
    }

    var digitSlots = [el.children[0], el.children[1], el.children[3], el.children[4]];
    var colon = el.children[2];
    if (colon) {
      if (isRunning && !(K.a11y && K.a11y.isReducedMotion())) {
        colon.setAttribute('data-running', 'true');
      } else {
        colon.removeAttribute('data-running');
      }
    }

    for (var d = 0; d < 4; d++) {
      var ch = chars[d];
      var wheelNode = digitSlots[d].firstElementChild;
      if (wheelNode.getAttribute('data-char') !== ch) {
        wheelNode.setAttribute('data-char', ch);
        wheelNode.replaceChildren(K.icons.createDigitSvg(ch));
        if (
          animateChange &&
          K.a11y &&
          !K.a11y.isReducedMotion() &&
          !document.hidden &&
          typeof wheelNode.animate === 'function'
        ) {
          wheelNode.animate(
            [
              { opacity: 0.45, transform: 'translateY(26%)' },
              { opacity: 1, transform: 'translateY(0)' },
            ],
            { duration: 110, easing: 'steps(3, end)' },
          );
        }
      }
    }
  }

  function triggerFrameGlitch() {
    var frame = document.getElementById('chronos-pixel-frame');
    if (!frame || !K.a11y || K.a11y.isReducedMotion() || typeof frame.animate !== 'function') return;
    frame.animate(
      [
        { transform: 'translateX(0)', filter: 'none' },
        { transform: 'translateX(-2px)', filter: 'drop-shadow(2px 0 #DC2626) drop-shadow(-2px 0 #34D374)' },
        { transform: 'translateX(2px)', filter: 'drop-shadow(-2px 0 #DC2626) drop-shadow(2px 0 #34D374)' },
        { transform: 'translateX(0)', filter: 'none' },
      ],
      { duration: 220, easing: 'steps(4, end)' },
    );
  }

  function showToast(title, subtitle, phaseForToast, actionLabel, onPrimary) {
    var toast = document.getElementById('hud-toast');
    if (!toast) return;
    var titleEl = document.getElementById('hud-toast-title');
    var subEl = document.getElementById('hud-toast-subtitle');
    var priBtn = document.getElementById('hud-toast-primary');
    if (titleEl) titleEl.textContent = title;
    if (subEl) subEl.textContent = subtitle;
    if (priBtn) {
      priBtn.textContent = '[' + actionLabel + ']';
      priBtn.onclick = function () {
        hideToast();
        if (onPrimary) onPrimary();
      };
    }

    toast.setAttribute('data-phase', phaseForToast);
    toast.removeAttribute('data-glitch');
    toast.hidden = false;
    void toast.offsetWidth;
    if (!K.a11y || !K.a11y.isReducedMotion()) {
      toast.setAttribute('data-glitch', 'true');
    }

    state.toastRemainingMs = 8000;
    state.toastPaused = false;
    updateToastBar();

    window.clearInterval(state.toastId);
    state.toastId = window.setInterval(function () {
      if (state.toastPaused) return;
      state.toastRemainingMs = Math.max(0, state.toastRemainingMs - 250);
      updateToastBar();
      if (state.toastRemainingMs === 0) hideToast();
    }, 250);
  }

  function updateToastBar() {
    var prog = document.getElementById('hud-toast-progress');
    if (!prog) return;
    var filled = Math.max(0, Math.round((state.toastRemainingMs / 8000) * 16));
    for (var i = 0; i < prog.children.length; i++) {
      if (i < filled) prog.children[i].setAttribute('data-filled', 'true');
      else prog.children[i].removeAttribute('data-filled');
    }
  }

  function hideToast() {
    window.clearInterval(state.toastId);
    state.toastId = 0;
    var toast = document.getElementById('hud-toast');
    if (toast) toast.hidden = true;
  }

  function render() {
    var ws = document.getElementById('focus-workspace');
    if (!ws) return;

    var isRest = state.phase === 'short-break' || state.phase === 'long-break';
    var isFree = state.phase === 'free';
    var meta = PHASE_META[state.phase];

    ws.setAttribute('data-phase', isRest ? 'rest' : 'focus');

    var wrap = document.getElementById('chronos-astrolabe-wrap');
    if (wrap) {
      wrap.setAttribute('data-running', String(state.running));
      wrap.setAttribute('data-rest', String(isRest));
      wrap.setAttribute('data-free', String(isFree));
      wrap.setAttribute('data-completed', String(state.completed));
    }

    var tagEl = document.getElementById('chronos-frame-tag');
    if (tagEl) tagEl.textContent = meta.tag;

    var stateEl = document.getElementById('chronos-frame-state');
    if (stateEl) stateEl.textContent = state.completed ? 'ok' : state.running ? 'run' : 'idle';

    var hgHost = document.getElementById('chronos-hourglass-slot');
    if (hgHost && K.icons) {
      hgHost.replaceChildren(K.icons.createHourglassSvg(14, state.running, state.completed));
    }

    var dispMs = isFree ? state.elapsedMs : state.remainingMs;
    var fmt = formatDisplay(dispMs);
    var chars = [
      fmt.minutesText.charAt(0),
      fmt.minutesText.charAt(1),
      fmt.secondsText.charAt(0),
      fmt.secondsText.charAt(1),
    ];

    renderDigitsContainer('clean-digits', chars, state.running, true);
    renderDigitsContainer('mini-digits', chars, state.running, false);

    var srTime = document.getElementById('timer-sr-text');
    if (srTime) srTime.textContent = fmt.minutesText + ':' + fmt.secondsText;

    var labelEl = document.getElementById('timer-phase-label');
    if (labelEl) labelEl.textContent = meta.label;

    var finishEl = document.getElementById('timer-finish-estimate');
    if (finishEl) {
      if (isFree) {
        finishEl.textContent = 'contagem livre sem limite';
      } else if (state.running) {
        var eta = new Date(Date.now() + state.remainingMs);
        finishEl.textContent = 'termina às ' + pad2(eta.getHours()) + ':' + pad2(eta.getMinutes());
      } else {
        var minsPlanned = Math.round(state.totalMs / 60000);
        finishEl.textContent =
          state.totalMs < 60000 ? 'modo de teste (10s)' : 'bloco de ' + minsPlanned + ' minutos';
      }
    }

    var statusEl = document.getElementById('timer-status-text');
    if (statusEl) {
      if (state.completed) {
        statusEl.textContent = isRest ? 'pausa concluída, pronto para focar.' : 'bloco concluído, hora da pausa.';
      } else if (state.running) {
        statusEl.textContent = isRest ? 'descanso em andamento.' : 'foco em andamento.';
      } else if (state.paused) {
        statusEl.textContent = 'temporizador pausado.';
      } else {
        statusEl.textContent = 'pronto para iniciar.';
      }
    }

    /* 60 ticks de segundos e 20 blocos de progresso */
    var progress = isFree || state.totalMs <= 0 ? 0 : (1 - state.remainingMs / state.totalMs) * 100;
    var clamped = Math.max(0, Math.min(100, progress));
    var activeTick = isFree
      ? fmt.second % SECOND_TICKS
      : state.running || clamped > 0
        ? (SECOND_TICKS - (fmt.second % SECOND_TICKS)) % SECOND_TICKS
        : -1;

    var rail = document.getElementById('pixel-seconds-rail');
    if (rail) {
      for (var t = 0; t < rail.children.length; t++) {
        if (t === activeTick && (state.running || clamped > 0)) {
          rail.children[t].setAttribute('data-active', 'true');
        } else {
          rail.children[t].removeAttribute('data-active');
        }
      }
    }

    var filledBlocks = isFree ? 0 : Math.round((clamped / 100) * PROGRESS_BLOCKS);
    var bar = document.getElementById('pixel-blocks-bar');
    if (bar) {
      var blocks = bar.querySelectorAll('.pixel-progress-block');
      for (var b = 0; b < blocks.length; b++) {
        if (!isFree && b < filledBlocks) blocks[b].setAttribute('data-filled', 'true');
        else blocks[b].removeAttribute('data-filled');
      }
      var scanner = bar.querySelector('.pixel-free-scanner');
      if (scanner) scanner.hidden = !(isFree && state.running);
    }

    /* Roman steps */
    var romanList = document.getElementById('roman-steps');
    if (romanList) {
      for (var r = 0; r < romanList.children.length; r++) {
        var stepNum = r + 1;
        romanList.children[r].setAttribute('data-active', String(stepNum === state.cycle));
        romanList.children[r].setAttribute('data-completed', String(stepNum < state.cycle));
      }
    }

    /* Botoes de fase e preset */
    var phaseBtns = document.querySelectorAll('[data-phase-select]');
    for (var pb = 0; pb < phaseBtns.length; pb++) {
      var pName = phaseBtns[pb].getAttribute('data-phase-select');
      phaseBtns[pb].setAttribute('aria-pressed', String(pName === state.phase));
      phaseBtns[pb].disabled = state.running;
    }

    var presetBtns = document.querySelectorAll('[data-preset-select]');
    for (var pr = 0; pr < presetBtns.length; pr++) {
      var prName = presetBtns[pr].getAttribute('data-preset-select');
      presetBtns[pr].setAttribute('aria-pressed', String(prName === state.preset));
    }

    var priBtn = document.getElementById('timer-primary-btn');
    if (priBtn) {
      if (state.running) {
        priBtn.textContent = 'pausar';
        priBtn.className = 'btn btn-primary-timer';
      } else if (state.paused) {
        priBtn.textContent = 'retomar';
        priBtn.className = 'btn btn-green btn-primary-timer';
      } else {
        priBtn.textContent = meta.startText;
        priBtn.className = isRest ? 'btn btn-bone btn-primary-timer' : 'btn btn-green btn-primary-timer';
      }
    }

    var endBtn = document.getElementById('timer-finish-btn');
    if (endBtn) {
      endBtn.hidden = !(state.running || state.paused);
    }

    var mini = document.getElementById('mini-timer-preview');
    var miniBtn = document.getElementById('timer-mini-btn');
    if (mini) mini.hidden = !state.miniOpen;
    if (miniBtn) miniBtn.setAttribute('aria-pressed', String(state.miniOpen));

    var intentionInput = document.getElementById('focus-intention-input');
    var miniNote = document.getElementById('mini-timer-note');
    if (miniNote && intentionInput) {
      var goal = intentionInput.value.trim();
      miniNote.textContent = goal ? goal : 'fica discreto no canto da tela enquanto você estuda.';
    }
  }

  function stopTicker() {
    window.clearInterval(state.intervalId);
    state.intervalId = 0;
  }

  function selectPhase(nextPhase, keepCompleted) {
    stopTicker();
    state.phase = nextPhase;
    state.running = false;
    state.paused = false;
    state.completed = Boolean(keepCompleted);
    if (nextPhase === 'free') {
      state.totalMs = 0;
      state.remainingMs = 0;
      state.elapsedMs = 0;
    } else {
      state.totalMs = PRESETS[state.preset][nextPhase];
      state.remainingMs = state.totalMs;
      state.elapsedMs = 0;
    }
    render();
  }

  function completeSession(manualFinish) {
    stopTicker();
    var wasFocus = state.phase === 'focus' || state.phase === 'free';
    var mins = manualFinish
      ? Math.max(1, Math.round((state.phase === 'free' ? state.elapsedMs : state.totalMs - state.remainingMs) / 60000))
      : Math.max(1, Math.round(state.totalMs / 60000));
    var intentionEl = document.getElementById('focus-intention-input');
    var intention = intentionEl && intentionEl.value.trim() ? intentionEl.value.trim() : 'sessão de estudo';

    if (K.a11y) K.a11y.playTone('complete');
    triggerFrameGlitch();

    if (wasFocus) {
      if (K.shell && K.shell.recordSession) {
        K.shell.recordSession(intention, mins);
      }
      var finishedCycle = state.cycle;
      var nextRest = finishedCycle >= 4 ? 'long-break' : 'short-break';
      state.cycle = finishedCycle >= 4 ? 1 : finishedCycle + 1;
      selectPhase(nextRest, true);
      showToast(
        'foco concluído',
        intention + ' registrada. pausa pronta para você respirar.',
        'focus',
        'iniciar pausa',
        function () {
          start();
        },
      );
    } else {
      selectPhase('focus', true);
      showToast(
        'pausa encerrada',
        'hora de voltar para o próximo bloco de estudos.',
        'rest',
        'iniciar foco',
        function () {
          start();
        },
      );
    }
  }

  function tick() {
    var now = performance.now();
    if (state.phase === 'free') {
      state.elapsedMs = now - state.startedAt;
      render();
      return;
    }
    state.remainingMs = Math.max(0, state.deadline - now);
    if (state.remainingMs === 0) {
      completeSession(false);
      return;
    }
    render();
  }

  function start() {
    if (state.running) return;
    state.running = true;
    state.paused = false;
    state.completed = false;
    var now = performance.now();
    if (state.phase === 'free') {
      state.startedAt = now - state.elapsedMs;
    } else {
      state.deadline = now + state.remainingMs;
    }
    stopTicker();
    state.intervalId = window.setInterval(tick, 120);
    if (K.a11y) K.a11y.playTone('tick');
    render();
  }

  function pause() {
    if (!state.running) return;
    tick();
    stopTicker();
    state.running = false;
    state.paused = true;
    render();
  }

  function togglePlayPause() {
    if (state.running) pause();
    else start();
  }

  function runQuick10s() {
    state.preset = 'quick10';
    selectPhase('focus', false);
    start();
  }

  function bindEvents() {
    var phaseBtns = document.querySelectorAll('[data-phase-select]');
    for (var i = 0; i < phaseBtns.length; i++) {
      phaseBtns[i].addEventListener('click', function () {
        var next = this.getAttribute('data-phase-select');
        if (next) selectPhase(next, false);
      });
    }

    var presetBtns = document.querySelectorAll('[data-preset-select]');
    for (var j = 0; j < presetBtns.length; j++) {
      presetBtns[j].addEventListener('click', function () {
        var next = this.getAttribute('data-preset-select');
        if (!next || !PRESETS[next]) return;
        state.preset = next;
        if (next === 'quick10') {
          if (K.shell && K.shell.switchTab) K.shell.switchTab('focus');
          runQuick10s();
        } else {
          selectPhase(state.phase, false);
        }
      });
    }

    var priBtn = document.getElementById('timer-primary-btn');
    if (priBtn) priBtn.addEventListener('click', togglePlayPause);

    var resetBtn = document.getElementById('timer-reset-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        selectPhase(state.phase, false);
      });
    }

    var endBtn = document.getElementById('timer-finish-btn');
    if (endBtn) {
      endBtn.addEventListener('click', function () {
        completeSession(true);
      });
    }

    var miniBtn = document.getElementById('timer-mini-btn');
    if (miniBtn) {
      miniBtn.addEventListener('click', function () {
        state.miniOpen = !state.miniOpen;
        render();
      });
    }

    var soundBtn = document.getElementById('focus-sound-btn');
    if (soundBtn) {
      soundBtn.addEventListener('click', function () {
        if (K.a11y) K.a11y.toggleSound();
      });
    }

    var intentionInput = document.getElementById('focus-intention-input');
    if (intentionInput) {
      intentionInput.addEventListener('input', render);
    }

    /* Eventos do krono-toast */
    var toast = document.getElementById('hud-toast');
    if (toast) {
      toast.addEventListener('mouseenter', function () {
        state.toastPaused = true;
      });
      toast.addEventListener('mouseleave', function () {
        state.toastPaused = false;
      });
    }
    var tClose = document.getElementById('hud-toast-close');
    var tOk = document.getElementById('hud-toast-ok');
    var tOpen = document.getElementById('hud-toast-open');
    if (tClose) tClose.addEventListener('click', hideToast);
    if (tOk) tOk.addEventListener('click', hideToast);
    if (tOpen) {
      tOpen.addEventListener('click', function () {
        hideToast();
        if (K.shell && K.shell.switchTab) K.shell.switchTab('focus');
        var win = document.getElementById('krono-window');
        if (win) win.scrollIntoView({ block: 'start' });
      });
    }
  }

  K.timer = {
    togglePlayPause: togglePlayPause,
    runQuick10s: runQuick10s,
    start: start,
    render: render,
  };

  document.addEventListener('DOMContentLoaded', function () {
    if (!document.getElementById('focus-workspace')) return;
    buildStaticChrome();
    bindEvents();
    render();
  });
})();
