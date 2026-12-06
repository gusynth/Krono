/*
 * Krono :: Shell Interativo (Sidebar retratil, Abas 1..5, Dia a Dia, Habitos e Producao)
 */
(function () {
  'use strict';
  var K = (window.KronoSite = window.KronoSite || {});

  var TAB_ORDER = ['focus', 'routine', 'habits', 'production', 'origem'];
  var activeTab = 'focus';

  /* Conteudo da aba Dia a Dia para qualquer estudante */
  var ROUTINE_STEPS = {
    plan: {
      tag: '01 · antes de estudar',
      title: 'defina um bloco possível',
      text: 'sem planilha gigante. você escolhe quanto tempo vai focar (25 ou 50 minutos), anota o assunto da hora e aperta iniciar sem abrir dez abas.',
      exampleLabel: 'exemplo real de bloco:',
      exampleLines: [
        'intenção: ler 20 páginas de biologia + fichamento',
        'ritmo: 25 min de foco / 5 min de pausa (4 ciclos)',
      ],
      ctaText: 'testar isso no cronômetro',
      ctaTab: 'focus',
    },
    during: {
      tag: '02 · durante o estudo',
      title: 'bandeja 16-bit sempre à mão',
      text: 'enquanto você lê pdf, resolve questões, assiste aula ou pratica código, o krono fica quieto na bandeja do sistema com um menu 16-bit próprio mostrando tempo restante, barra de progresso e pausa em um clique.',
      exampleLabel: 'no menu da bandeja (krono.tray):',
      exampleLines: [
        '[krono.tray] foco · 18:42 · em andamento :: [pausar] [abrir krono]',
        'zero janela flutuante atrapalhando a tela, zero feed infinito.',
      ],
      ctaText: 'testar o cronômetro',
      ctaTab: 'focus',
    },
    notify: {
      tag: '03 · hora da pausa',
      title: 'aviso próprio sem susto',
      text: 'quando o tempo fecha, aparece a janelinha krono.notify no canto inferior direito com um som curto e suave, sem roubar o teclado enquanto você termina uma frase ou cálculo.',
      exampleLabel: 'ação com um clique:',
      exampleLines: [
        '[krono.notify] bloco concluído :: clique em [iniciar pausa] ou [ok]',
        'o descanso entra com contraste branco osso para o olho relaxar.',
      ],
      ctaText: 'simular aviso em 10 segundos',
      ctaAction: 'quick10',
    },
    review: {
      tag: '04 · fim do dia',
      title: 'constância local + backup direto no drive',
      text: 'cada sessão encerrada vira tempo real na aba produção e alimenta seus hábitos diários. tudo funciona 100% offline no computador, com backup direto e opcional no google drive para nunca perder seu histórico.',
      exampleLabel: 'fechamento honesto do dia:',
      exampleLines: [
        'hoje: 1h 40m de foco · 3 hábitos concluídos · salvo local + google drive',
        'sem gráficos falsos nem pressão de gamificação infantil.',
      ],
      ctaText: 'explorar aba produção',
      ctaTab: 'production',
    },
  };

  /* Lista inicial de hábitos variados para qualquer rotina de estudo */
  var habitsData = [
    { id: 'h1', name: 'leitura focada da matéria', meta: '30 min · todo dia', done: true },
    { id: 'h2', name: 'resolver lista de questões', meta: '15 questões · exatas/prova', done: false },
    { id: 'h3', name: 'revisar flashcards de idioma', meta: '10 min · manhã', done: true },
    { id: 'h4', name: 'anotar resumo com as próprias palavras', meta: 'pós-aula', done: false },
    { id: 'h5', name: 'beber água e alongar na pausa', meta: 'toda pausa', done: false },
  ];

  /* Dados da semana e heatmap de 28 dias em Produção */
  var weekDays = [
    { key: 'seg', label: 'segunda-feira', minutes: 75, sessions: ['leitura de artigo (25 min)', 'lista de exercícios (50 min)'] },
    { key: 'ter', label: 'terça-feira', minutes: 100, sessions: ['flashcards de inglês (25 min)', 'redação e revisão (50 min)', 'resumo rápido (25 min)'] },
    { key: 'qua', label: 'quarta-feira', minutes: 50, sessions: ['videoaula com anotações (50 min)'] },
    { key: 'qui', label: 'quinta-feira', minutes: 125, sessions: ['simulado comentado (50 min)', 'matemática básica (50 min)', 'revisão noturna (25 min)'] },
    { key: 'sex', label: 'sexta-feira', minutes: 75, sessions: ['leitura de capítulo (50 min)', 'exercícios práticos (25 min)'] },
    { key: 'sab', label: 'sábado', minutes: 50, sessions: ['revisão da semana (50 min)'] },
    { key: 'dom', label: 'hoje', minutes: 25, sessions: ['sessão inicial no krono (25 min)'] },
  ];
  var selectedWeekIdx = 6;
  var heatLevels = [
    0, 1, 2, 1, 2, 0, 1,
    1, 2, 3, 2, 1, 1, 0,
    2, 1, 3, 2, 3, 1, 1,
    2, 3, 1, 3, 2, 1, 1,
  ];
  var selectedHeatIdx = 27;

  function formatHours(totalMinutes) {
    var h = Math.floor(totalMinutes / 60);
    var m = totalMinutes % 60;
    if (h === 0) return m + ' min';
    if (m === 0) return h + 'h';
    return h + 'h ' + m + 'm';
  }

  function switchTab(nextTab, skipFocus) {
    if (TAB_ORDER.indexOf(nextTab) === -1) return;
    activeTab = nextTab;

    var buttons = document.querySelectorAll('.shell-nav-btn[data-tab]');
    for (var i = 0; i < buttons.length; i++) {
      var tab = buttons[i].getAttribute('data-tab');
      var selected = tab === nextTab;
      buttons[i].setAttribute('aria-selected', String(selected));
      if (selected && !skipFocus && document.activeElement && document.activeElement.closest('.shell-nav')) {
        buttons[i].focus();
      }
    }

    var panels = document.querySelectorAll('.shell-panel[data-panel]');
    for (var p = 0; p < panels.length; p++) {
      var pName = panels[p].getAttribute('data-panel');
      var show = pName === nextTab;
      panels[p].hidden = !show;
      if (show && K.a11y) K.a11y.pixelConstruct(panels[p]);
    }

    if (K.icons) K.icons.animateNavObject(nextTab);
    if (K.a11y) K.a11y.playTone('tick');

    if (nextTab === 'origem' && K.terminal && K.terminal.focusInput) {
      K.terminal.focusInput();
    }
  }

  function renderRoutine(stepKey) {
    var data = ROUTINE_STEPS[stepKey] || ROUTINE_STEPS.plan;
    var btns = document.querySelectorAll('[data-routine-step]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].setAttribute('aria-selected', String(btns[i].getAttribute('data-routine-step') === stepKey));
    }

    var tagEl = document.getElementById('routine-stage-tag');
    var titleEl = document.getElementById('routine-stage-title');
    var textEl = document.getElementById('routine-stage-text');
    var exLabel = document.getElementById('routine-example-label');
    var exLines = document.getElementById('routine-example-lines');
    var cta = document.getElementById('routine-stage-cta');

    if (tagEl) tagEl.textContent = data.tag;
    if (titleEl) titleEl.textContent = data.title;
    if (textEl) textEl.textContent = data.text;
    if (exLabel) exLabel.textContent = data.exampleLabel;
    if (exLines) {
      exLines.replaceChildren();
      for (var l = 0; l < data.exampleLines.length; l++) {
        var div = document.createElement('div');
        div.textContent = data.exampleLines[l];
        exLines.appendChild(div);
      }
    }
    if (cta) {
      cta.textContent = data.ctaText;
      cta.onclick = function () {
        if (data.ctaAction === 'quick10' && K.timer) {
          switchTab('focus');
          K.timer.runQuick10s();
        } else if (data.ctaTab) {
          switchTab(data.ctaTab);
        }
      };
    }
  }

  function renderHabits() {
    var list = document.getElementById('habits-list');
    var filterEl = document.getElementById('habit-search-input');
    var meterEl = document.getElementById('habits-meter-text');
    if (!list) return;

    var query = filterEl ? filterEl.value.trim().toLowerCase() : '';
    var doneCount = 0;
    for (var d = 0; d < habitsData.length; d++) {
      if (habitsData[d].done) doneCount++;
    }
    if (meterEl) {
      meterEl.innerHTML = 'concluídos hoje: <strong>' + doneCount + ' / ' + habitsData.length + '</strong>';
    }

    list.replaceChildren();
    var shown = 0;
    for (var i = 0; i < habitsData.length; i++) {
      (function (item) {
        if (query && item.name.toLowerCase().indexOf(query) === -1) return;
        shown++;
        var li = document.createElement('li');
        li.className = 'habit-row';
        li.setAttribute('data-done', String(item.done));

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'habit-check-btn';
        btn.setAttribute('aria-pressed', String(item.done));

        var box = document.createElement('span');
        box.className = 'habit-box';
        box.textContent = item.done ? '■' : '';

        var name = document.createElement('span');
        name.className = 'habit-name';
        name.textContent = item.name;

        btn.appendChild(box);
        btn.appendChild(name);
        btn.addEventListener('click', function () {
          item.done = !item.done;
          if (K.a11y) K.a11y.playTone('tick');
          renderHabits();
        });

        var meta = document.createElement('span');
        meta.className = 'habit-meta';
        meta.textContent = item.meta;

        li.appendChild(btn);
        li.appendChild(meta);
        list.appendChild(li);
      })(habitsData[i]);
    }

    if (shown === 0) {
      var empty = document.createElement('li');
      empty.className = 'habit-row';
      empty.textContent = 'nenhum hábito encontrado para "' + query + '".';
      list.appendChild(empty);
    }
  }

  function renderProduction() {
    var weekTotal = 0;
    var sessionsTotal = 0;
    var maxMins = 30;
    for (var i = 0; i < weekDays.length; i++) {
      weekTotal += weekDays[i].minutes;
      sessionsTotal += weekDays[i].sessions.length;
      if (weekDays[i].minutes > maxMins) maxMins = weekDays[i].minutes;
    }

    var mTime = document.getElementById('prod-metric-time');
    var mSessions = document.getElementById('prod-metric-sessions');
    var mStreak = document.getElementById('prod-metric-streak');
    if (mTime) mTime.textContent = formatHours(weekTotal);
    if (mSessions) mSessions.textContent = String(sessionsTotal) + ' blocos';
    if (mStreak) mStreak.textContent = '6 dias seguidos';

    var barsHost = document.getElementById('week-bars');
    if (barsHost) {
      barsHost.replaceChildren();
      for (var b = 0; b < weekDays.length; b++) {
        (function (day, idx) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'week-bar-btn';
          btn.setAttribute('aria-pressed', String(idx === selectedWeekIdx));
          btn.setAttribute('aria-label', day.label + ': ' + formatHours(day.minutes));

          var fill = document.createElement('span');
          fill.className = 'week-bar-fill';
          var pct = Math.max(12, Math.round((day.minutes / maxMins) * 100));
          fill.style.height = pct + '%';

          var lbl = document.createElement('span');
          lbl.className = 'week-bar-label';
          lbl.textContent = day.key;

          btn.appendChild(fill);
          btn.appendChild(lbl);
          btn.addEventListener('click', function () {
            selectedWeekIdx = idx;
            if (K.a11y) K.a11y.playTone('tick');
            renderProduction();
          });
          barsHost.appendChild(btn);
        })(weekDays[b], b);
      }
    }

    var heatHost = document.getElementById('heatmap-grid');
    if (heatHost) {
      heatHost.replaceChildren();
      for (var h = 0; h < heatLevels.length; h++) {
        (function (lvl, idx) {
          var cell = document.createElement('button');
          cell.type = 'button';
          cell.className = 'heat-cell';
          cell.setAttribute('data-level', String(lvl));
          cell.setAttribute('aria-pressed', String(idx === selectedHeatIdx));
          cell.setAttribute('aria-label', 'dia ' + (idx + 1) + ', nível ' + lvl + ' de foco');
          cell.addEventListener('click', function () {
            selectedHeatIdx = idx;
            if (K.a11y) K.a11y.playTone('tick');
            renderProduction();
          });
          heatHost.appendChild(cell);
        })(heatLevels[h], h);
      }
    }

    var logBox = document.getElementById('prod-day-log');
    if (logBox) {
      var cur = weekDays[selectedWeekIdx];
      var strong = document.createElement('strong');
      strong.textContent = cur.label + ' (' + formatHours(cur.minutes) + ')';
      logBox.replaceChildren(strong, document.createTextNode(': ' + cur.sessions.join(' · ')));
    }
  }

  function recordSession(intention, mins) {
    var today = weekDays[6];
    today.minutes += mins;
    today.sessions.unshift(intention + ' (' + mins + ' min)');
    heatLevels[27] = Math.min(3, heatLevels[27] + 1);
    renderProduction();
  }

  function initShellBindings() {
    var win = document.getElementById('krono-window');
    var collapseBtn = document.getElementById('collapse-sidebar-btn');
    if (win && collapseBtn) {
      collapseBtn.addEventListener('click', function () {
        var next = win.getAttribute('data-collapsed') !== 'true';
        win.setAttribute('data-collapsed', String(next));
        collapseBtn.textContent = next ? '[»] expandir' : '[«] recolher';
        collapseBtn.setAttribute('aria-expanded', String(!next));
        if (K.a11y) K.a11y.playTone('tick');
      });
    }

    var navBtns = document.querySelectorAll('.shell-nav-btn[data-tab]');
    for (var i = 0; i < navBtns.length; i++) {
      navBtns[i].addEventListener('click', function () {
        switchTab(this.getAttribute('data-tab'), false);
      });
    }

    var jumpLinks = document.querySelectorAll('[data-jump-tab]');
    for (var j = 0; j < jumpLinks.length; j++) {
      jumpLinks[j].addEventListener('click', function () {
        var targetTab = this.getAttribute('data-jump-tab');
        if (targetTab) switchTab(targetTab, true);
      });
    }

    /* Atalhos de teclado 1-5, Espaco (quando nao digita) e B (recolher) */
    document.addEventListener('keydown', function (ev) {
      if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
      var tag = ev.target && ev.target.tagName ? ev.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      if (ev.key >= '1' && ev.key <= '5') {
        var idx = Number(ev.key) - 1;
        if (TAB_ORDER[idx]) switchTab(TAB_ORDER[idx], true);
      } else if (ev.key === 'b' || ev.key === 'B') {
        if (collapseBtn) collapseBtn.click();
      } else if (ev.key === ' ' && activeTab === 'focus' && K.timer) {
        if (document.activeElement && document.activeElement.tagName.toLowerCase() === 'button') return;
        ev.preventDefault();
        K.timer.togglePlayPause();
      }
    });

    /* Dia a Dia */
    var routineBtns = document.querySelectorAll('[data-routine-step]');
    for (var r = 0; r < routineBtns.length; r++) {
      routineBtns[r].addEventListener('click', function () {
        renderRoutine(this.getAttribute('data-routine-step'));
        if (K.a11y) K.a11y.playTone('tick');
      });
    }

    /* Habitos */
    var searchInput = document.getElementById('habit-search-input');
    if (searchInput) searchInput.addEventListener('input', renderHabits);

    var addForm = document.getElementById('habit-add-form');
    var addInput = document.getElementById('habit-new-input');
    if (addForm && addInput) {
      addForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var val = addInput.value.trim();
        if (!val) return;
        habitsData.unshift({
          id: 'h-' + Date.now(),
          name: val.toLowerCase(),
          meta: 'adicionado agora',
          done: false,
        });
        addInput.value = '';
        if (K.a11y) K.a11y.playTone('tick');
        renderHabits();
      });
    }
  }

  K.shell = {
    switchTab: switchTab,
    recordSession: recordSession,
  };

  document.addEventListener('DOMContentLoaded', function () {
    if (!document.getElementById('krono-window')) return;
    initShellBindings();
    renderRoutine('plan');
    renderHabits();
    renderProduction();
  });
})();
