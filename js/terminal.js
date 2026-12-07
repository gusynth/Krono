/*
 * Krono :: Terminal Interativo origem.sh (Historia do autor, resumo do app e comandos reais)
 */
(function () {
  'use strict';
  var K = (window.KronoSite = window.KronoSite || {});

  var history = [];
  var historyIdx = -1;

  var RESPONSES = {
    ajuda: [
      { cls: 'is-green', text: 'comandos disponíveis:' },
      { cls: 'is-note', text: '  origem       história de como o krono nasceu' },
      { cls: 'is-note', text: '  estudantes   para quem o aplicativo foi pensado' },
      { cls: 'is-note', text: '  recursos     foco, bandeja 16-bit, hábitos, produção e backup no drive' },
      { cls: 'is-note', text: '  stack        como ele foi construído por baixo dos panos' },
      { cls: 'is-note', text: '  atalhos      teclas rápidas dentro deste preview' },
      { cls: 'is-note', text: '  baixar       abrir lançamentos no github' },
      { cls: 'is-note', text: '  privacidade  ver política de dados e drive' },
      { cls: 'is-note', text: '  limpar       limpa a tela do terminal' },
    ],
    origem: [
      { cls: 'is-green', text: ':: krono --origem (gusynth)' },
      {
        cls: 'is-note',
        text: 'eu comecei o krono estudando programação no pc. cansei de depender de timers em aba de navegador, cheios de distrações a um clique, ou de aplicativos pesados e pagos só para contar 25 minutos.',
      },
      {
        cls: 'is-note',
        text: 'então resolvi fazer o meu próprio pomodoro nativo para computador: leve, offline, quadrado, em caixa baixa e com essa estética gótica 16-bit misturada com terminal que é bem a minha cara.',
      },
      {
        cls: 'is-note',
        text: 'no fim, percebi que o mesmo problema de constância acontece com qualquer pessoa estudando para prova, faculdade, concurso, idiomas ou código. por isso deixei aberto para todo mundo usar.',
      },
    ],
    estudantes: [
      { cls: 'is-green', text: ':: para todos os estudantes' },
      {
        cls: 'is-note',
        text: 'a estética de terminal e pixel sombrio é o meu toque pessoal, mas o fluxo é simples para qualquer matéria: leitura de pdf, exercícios, redação, idiomas ou código.',
      },
      {
        cls: 'is-note',
        text: 'você não precisa saber programar nada para usar o krono. basta abrir, escolher o tempo e focar.',
      },
    ],
    recursos: [
      { cls: 'is-green', text: ':: o que vem no krono v1.0.1 Nocturne' },
      { cls: 'is-note', text: '  [1] temporizador com foco, pausas, modo livre e menu 16-bit na bandeja' },
      { cls: 'is-note', text: '  [2] aviso flutuante krono.notify sem roubar o foco do teclado' },
      { cls: 'is-note', text: '  [3] hábitos diários ligados ao seu tempo real de estudo' },
      { cls: 'is-note', text: '  [4] revisão de produção local + backup direto e opcional no google drive' },
    ],
    stack: [
      { cls: 'is-green', text: ':: arquitetura nativa' },
      { cls: 'is-note', text: '  core nativo: rust + tauri v2 (leve na memória)' },
      { cls: 'is-note', text: '  interface:   react + canvas/svg pixel-perfect + fontes locais' },
      { cls: 'is-note', text: '  armazenamento: banco local no computador + drive opcional' },
    ],
    atalhos: [
      { cls: 'is-green', text: ':: atalhos deste site' },
      { cls: 'is-note', text: '  [1..5]    troca de aba dentro da janela do krono' },
      { cls: 'is-note', text: '  [espaço]  inicia ou pausa o cronômetro na aba foco' },
      { cls: 'is-note', text: '  [b]       recolhe a lateral para mostrar só o k em osso' },
    ],
  };

  function appendLines(outputEl, promptText, entries) {
    if (promptText) {
      var p = document.createElement('div');
      p.className = 'cmd-line is-prompt';
      p.textContent = promptText;
      outputEl.appendChild(p);
    }
    for (var i = 0; i < entries.length; i++) {
      var line = document.createElement('div');
      line.className = 'cmd-line ' + entries[i].cls;
      line.textContent = entries[i].text;
      outputEl.appendChild(line);
    }
    outputEl.scrollTop = outputEl.scrollHeight;
  }

  function runCommand(raw) {
    var outputEl = document.getElementById('cmd-output');
    if (!outputEl) return;
    var cmd = String(raw || '').trim().toLowerCase();
    if (!cmd) return;

    var clean = cmd
      .replace(/^krono\s+(--)?/, '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    if (clean === 'limpar' || clean === 'clear' || clean === 'cls') {
      outputEl.replaceChildren();
      return;
    }

    if (clean === 'baixar' || clean === 'releases') {
      appendLines(outputEl, cmd, [
        { cls: 'is-green', text: 'abrindo lançamentos no github em nova aba...' },
      ]);
      window.open('https://github.com/gusynth/Krono/releases', '_blank', 'noopener,noreferrer');
      return;
    }

    if (clean === 'privacidade') {
      appendLines(outputEl, cmd, [{ cls: 'is-green', text: 'indo para privacidade.html...' }]);
      window.location.href = './privacidade.html';
      return;
    }

    if (clean === 'historia') clean = 'origem';

    var reply = RESPONSES[clean];
    if (reply) {
      appendLines(outputEl, cmd, reply);
    } else {
      appendLines(outputEl, cmd, [
        {
          cls: 'is-err',
          text: 'comando não encontrado: "' + cmd + '". digite "ajuda" ou clique em um atalho acima.',
        },
      ]);
    }
  }

  K.terminal = {
    run: runCommand,
    focusInput: function () {
      var input = document.getElementById('cmd-input');
      if (input) input.focus({ preventScroll: true });
    },
  };

  document.addEventListener('DOMContentLoaded', function () {
    var outputEl = document.getElementById('cmd-output');
    var form = document.getElementById('cmd-form');
    var input = document.getElementById('cmd-input');
    if (!outputEl || !form || !input) return;

    /* Saida inicial ja com a historia resumida */
    appendLines(outputEl, 'krono --origem', RESPONSES.origem);
    appendLines(outputEl, '', [
      { cls: 'is-green', text: 'dica: clique nos comandos acima ou digite "ajuda" abaixo.' },
    ]);

    var chips = document.querySelectorAll('[data-cmd]');
    for (var i = 0; i < chips.length; i++) {
      chips[i].addEventListener('click', function () {
        var c = this.getAttribute('data-cmd');
        if (K.a11y) K.a11y.playTone('tick');
        runCommand(c);
      });
    }

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var val = input.value.trim();
      if (!val) return;
      history.unshift(val);
      historyIdx = -1;
      input.value = '';
      if (K.a11y) K.a11y.playTone('tick');
      runCommand(val);
    });

    input.addEventListener('keydown', function (ev) {
      if (ev.key === 'ArrowUp') {
        if (!history.length) return;
        ev.preventDefault();
        historyIdx = Math.min(history.length - 1, historyIdx + 1);
        input.value = history[historyIdx];
      } else if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        historyIdx = Math.max(-1, historyIdx - 1);
        input.value = historyIdx === -1 ? '' : history[historyIdx];
      }
    });
  });
})();
