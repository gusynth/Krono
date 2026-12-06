/*
 * Krono :: Logos (Monograma K em osso + Wordmark interativa com 7 efeitos),
 * Glifos 8-bit, Digitos 5x7, Numerais Romanos, Ampulheta e NavigationObject 1:1.
 */
(function () {
  'use strict';
  var K = (window.KronoSite = window.KronoSite || {});

  var REST_SHADES = [
    '#F5F5F5',
    '#EBEBEB',
    '#DEDEDE',
    '#C8C8C8',
    '#ADADAD',
    '#929292',
    '#787878',
    '#626262',
    '#525252',
  ];
  var NOCTURNE_PALETTE = ['#14532D', '#34D374', '#DC2626', '#F5F5F5'];

  var LETTER_GLYPHS = {
    K: ['111..11', '.11.11.', '.1111..', '.111...', '1111...', '.11.11.', '.11..11', '.11..11', '111..11'],
    R: ['111111.', '.11..11', '.11..11', '.11111.', '.1111..', '.11.11.', '.11..11', '.11..11', '111..11'],
    O: ['..111..', '.11.11.', '11...11', '11...11', '11...11', '11...11', '11...11', '.11.11.', '..111..'],
    N: ['111..11', '.111.11', '.111111', '.11.111', '.11..11', '.11..11', '.11..11', '.11..11', '111..11'],
  };

  var WORD = ['K', 'R', 'O', 'N', 'O'];
  var COLS = 43;
  var ROWS = 9;
  var PAD_X = 1;
  var PAD_Y = 2;
  var GRID_W = COLS + PAD_X * 2;
  var GRID_H = ROWS + PAD_Y * 2;

  var EFFECTS = ['synthgrid', 'decrypt', 'scattered', 'vhstape', 'laseretch', 'slice', 'rain'];

  var BITMAP_POINTS = (function () {
    var points = [];
    var cursorX = PAD_X;
    for (var li = 0; li < WORD.length; li++) {
      var rows = LETTER_GLYPHS[WORD[li]];
      for (var r = 0; r < ROWS; r++) {
        var line = rows[r];
        for (var c = 0; c < 7; c++) {
          if (line.charAt(c) === '1') {
            var x = cursorX + c;
            var y = PAD_Y + r;
            var seed = Math.sin((x + 1) * 12.9898 + (y + 1) * 78.233) * 43758.5453;
            var rand = seed - Math.floor(seed);
            var angle = rand * Math.PI * 2;
            var radius = 1.6 + ((rand * 5) % 2.8);
            points.push({
              x: x,
              y: y,
              row: r,
              scatterDx: Math.cos(angle) * radius,
              scatterDy: Math.sin(angle) * radius,
              rainOffset: -2 - Math.floor((rand * 9) % 5),
              threshold: ((x - PAD_X) / COLS) * 0.58 + rand * 0.42,
            });
          }
        }
      }
      cursorX += 9;
    }
    return points;
  })();

  var PIXEL_ICONS = {
    profile: [
      '............',
      '...######...',
      '..########..',
      '.##########.',
      '.#rr####rr#.',
      '.#rr####rr#.',
      '.##########.',
      '..###..###..',
      '..########..',
      '...#.##.#...',
      '...######...',
      '............',
    ],
    focus: [
      '.##########.',
      '..#......#..',
      '..#gggggg#..',
      '...#gggg#...',
      '....#gg#....',
      '.....##.....',
      '.....##.....',
      '....#..#....',
      '...#..g.#...',
      '..#..ggg.#..',
      '..#gggggg#..',
      '.##########.',
    ],
    habits: [
      '............',
      '.#########..',
      '.#.......##.',
      '.#..#.#..##.',
      '.#...#...##.',
      '.#..#.#..##.',
      '.#.......##.',
      '.#..ggg..##.',
      '.#.......##.',
      '.#########..',
      '.##########.',
      '............',
    ],
    production: [
      '............',
      '.........##.',
      '.........##.',
      '......##.##.',
      '......##.##.',
      '...##.##.##.',
      '...##.##.##.',
      'gg.##.##.##.',
      'gg.##.##.##.',
      'gg.##.##.##.',
      '############',
      '............',
    ],
    backup: [
      '............',
      '.#########..',
      '.#.#####.##.',
      '.#.#####..#.',
      '.#.#####..#.',
      '.#........#.',
      '.#.######.#.',
      '.#.#....#.#.',
      '.#.#.gg.#.#.',
      '.#.#....#.#.',
      '.##########.',
      '............',
    ],
    settings: [
      '............',
      '.....##.....',
      '..#.####.#..',
      '..########..',
      '...##..##...',
      '.###....###.',
      '.###....###.',
      '...##..##...',
      '..########..',
      '..#.####.#..',
      '.....##.....',
      '............',
    ],
    minimize: [
      '............',
      '.##########.',
      '.#........#.',
      '.#..####..#.',
      '.#........#.',
      '.#........#.',
      '.#.....gg.#.',
      '.#.....gg.#.',
      '.#........#.',
      '.##########.',
      '............',
      '............',
    ],
    terminal: [
      '............',
      '.##########.',
      '.#........#.',
      '.#.g......#.',
      '.#..g.....#.',
      '.#.g......#.',
      '.#...####.#.',
      '.#........#.',
      '.##########.',
      '............',
      '............',
      '............',
    ],
    routine: [
      '............',
      '.##########.',
      '.#........#.',
      '.#.gg.###.#.',
      '.#........#.',
      '.#.gg.###.#.',
      '.#........#.',
      '.#.##.###.#.',
      '.#........#.',
      '.##########.',
      '............',
      '............',
    ],
    check: [
      '............',
      '..........g.',
      '.........gg.',
      '........gg..',
      '.g.....gg...',
      '.gg...gg....',
      '..gg.gg.....',
      '...ggg......',
      '....g.......',
      '............',
      '............',
      '............',
    ],
  };

  var DIGIT_GLYPHS = {
    '0': ['.111.', '1...1', '1..11', '1.1.1', '11..1', '1...1', '.111.'],
    '1': ['..1..', '.11..', '..1..', '..1..', '..1..', '..1..', '.111.'],
    '2': ['.111.', '1...1', '....1', '..11.', '.1...', '1....', '11111'],
    '3': ['1111.', '....1', '....1', '.111.', '....1', '....1', '1111.'],
    '4': ['...1.', '..11.', '.1.1.', '1..1.', '11111', '...1.', '...1.'],
    '5': ['11111', '1....', '1111.', '....1', '....1', '1...1', '.111.'],
    '6': ['.111.', '1....', '1....', '1111.', '1...1', '1...1', '.111.'],
    '7': ['11111', '....1', '...1.', '..1..', '..1..', '.1...', '.1...'],
    '8': ['.111.', '1...1', '1...1', '.111.', '1...1', '1...1', '.111.'],
    '9': ['.111.', '1...1', '1...1', '.1111', '....1', '....1', '.111.'],
  };

  var ROMAN_GLYPHS = {
    I: ['111', '.1.', '.1.', '.1.', '.1.', '.1.', '111'],
    V: ['1...1', '1...1', '1...1', '.1.1.', '.1.1.', '.1.1.', '..1..'],
    X: ['1...1', '1...1', '.1.1.', '..1..', '.1.1.', '1...1', '1...1'],
  };

  var SVG_NS = 'http://www.w3.org/2000/svg';
  function elSvg(tag, attrs) {
    var node = document.createElementNS(SVG_NS, tag);
    for (var key in attrs) {
      if (Object.prototype.hasOwnProperty.call(attrs, key)) {
        node.setAttribute(key, String(attrs[key]));
      }
    }
    return node;
  }

  /* Renderiza Monograma K em osso nos [data-krono-kmark] */
  function renderKMaks() {
    var nodes = document.querySelectorAll('[data-krono-kmark]');
    for (var n = 0; n < nodes.length; n++) {
      var host = nodes[n];
      var size = Number(host.getAttribute('data-size') || '24');
      var framed = host.getAttribute('data-framed') === 'true';
      var svg = elSvg('svg', {
        class: 'pixel-k-mark',
        width: size,
        height: size,
        viewBox: '0 0 11 11',
        shapeRendering: 'crispEdges',
        'aria-hidden': 'true',
        focusable: 'false',
      });
      if (framed) {
        svg.appendChild(
          elSvg('path', {
            d: 'M0 0h11v11h-11z M1 1v9h9v-9z',
            fill: '#4A4A4A',
            'fill-rule': 'evenodd',
          }),
        );
      }
      var kRows = LETTER_GLYPHS.K;
      for (var y = 0; y < kRows.length; y++) {
        var row = kRows[y];
        for (var x = 0; x < row.length; x++) {
          if (row.charAt(x) === '1') {
            svg.appendChild(
              elSvg('rect', {
                x: x + 2,
                y: y + 1,
                width: 1,
                height: 1,
                fill: REST_SHADES[y] || '#F5F5F5',
              }),
            );
          }
        }
      }
      host.replaceChildren(svg);
    }
  }

  /* Renderiza icones 8-bit 12x12 em [data-pixel-icon] */
  function renderPixelIcons() {
    var nodes = document.querySelectorAll('[data-pixel-icon]');
    for (var n = 0; n < nodes.length; n++) {
      var host = nodes[n];
      var name = host.getAttribute('data-pixel-icon');
      var grid = PIXEL_ICONS[name];
      if (!grid) continue;
      var size = Number(host.getAttribute('data-size') || '18');
      var svg = elSvg('svg', {
        class: 'pixel-icon',
        width: size,
        height: size,
        viewBox: '0 0 12 12',
        shapeRendering: 'crispEdges',
        'aria-hidden': 'true',
        focusable: 'false',
      });
      for (var y = 0; y < grid.length; y++) {
        var line = grid[y];
        for (var x = 0; x < line.length; x++) {
          var ch = line.charAt(x);
          if (ch === '.') continue;
          var fill = ch === 'g' ? '#34D374' : ch === 'r' ? '#DC2626' : 'currentColor';
          svg.appendChild(elSvg('rect', { x: x, y: y, width: 1, height: 1, fill: fill }));
        }
      }
      host.replaceChildren(svg);
    }
  }

  /* Renderiza NavigationObject 16x16 da sidebar e gestos originais */
  function buildNavGlyph(kind) {
    var svg = elSvg('svg', {
      width: 16,
      height: 16,
      viewBox: '0 0 16 16',
      shapeRendering: 'crispEdges',
      'aria-hidden': 'true',
      focusable: 'false',
    });
    if (kind === 'focus') {
      var g = elSvg('g', { 'data-part': 'hand', style: 'transform-origin:8px 8px' });
      var rects = [
        [3, 1, 10, 1, 'currentColor'],
        [3, 14, 10, 1, 'currentColor'],
        [4, 2, 1, 3, 'currentColor'],
        [11, 2, 1, 3, 'currentColor'],
        [5, 5, 1, 1, 'currentColor'],
        [10, 5, 1, 1, 'currentColor'],
        [6, 6, 1, 4, 'currentColor'],
        [9, 6, 1, 4, 'currentColor'],
        [5, 10, 1, 1, 'currentColor'],
        [10, 10, 1, 1, 'currentColor'],
        [4, 11, 1, 3, 'currentColor'],
        [11, 11, 1, 3, 'currentColor'],
        [6, 4, 4, 1, '#34D374'],
        [7, 7, 2, 2, '#34D374'],
        [6, 12, 4, 2, '#34D374'],
      ];
      for (var i = 0; i < rects.length; i++) {
        g.appendChild(
          elSvg('rect', {
            x: rects[i][0],
            y: rects[i][1],
            width: rects[i][2],
            height: rects[i][3],
            fill: rects[i][4],
          }),
        );
      }
      svg.appendChild(g);
    } else if (kind === 'routine') {
      var rG = elSvg('g', { 'data-part': 'routine-box', style: 'transform-origin:8px 8px' });
      var rRects = [
        [2, 2, 12, 1, 'currentColor'],
        [2, 13, 12, 1, 'currentColor'],
        [2, 3, 1, 10, 'currentColor'],
        [13, 3, 1, 10, 'currentColor'],
        [4, 5, 2, 2, '#34D374'],
        [7, 5, 5, 1, 'currentColor'],
        [4, 9, 2, 2, '#34D374'],
        [7, 9, 5, 1, 'currentColor'],
      ];
      for (var r = 0; r < rRects.length; r++) {
        rG.appendChild(
          elSvg('rect', {
            x: rRects[r][0],
            y: rRects[r][1],
            width: rRects[r][2],
            height: rRects[r][3],
            fill: rRects[r][4],
          }),
        );
      }
      svg.appendChild(rG);
    } else if (kind === 'habits') {
      var hG = elSvg('g', { 'data-part': 'page', style: 'transform-origin:8px 8px' });
      hG.appendChild(elSvg('rect', { x: 2, y: 2, width: 12, height: 1, fill: 'currentColor' }));
      hG.appendChild(elSvg('rect', { x: 2, y: 13, width: 12, height: 1, fill: 'currentColor' }));
      hG.appendChild(elSvg('rect', { x: 2, y: 3, width: 1, height: 10, fill: 'currentColor' }));
      hG.appendChild(elSvg('rect', { x: 13, y: 3, width: 1, height: 10, fill: 'currentColor' }));
      hG.appendChild(elSvg('rect', { x: 4, y: 5, width: 4, height: 1, fill: 'currentColor', opacity: '0.6' }));
      hG.appendChild(elSvg('rect', { x: 4, y: 8, width: 4, height: 1, fill: 'currentColor', opacity: '0.6' }));
      hG.appendChild(elSvg('rect', { x: 4, y: 11, width: 5, height: 1, fill: 'currentColor', opacity: '0.6' }));
      var chk = elSvg('g', { 'data-part': 'check', style: 'transform-origin:11px 9px' });
      chk.appendChild(elSvg('rect', { x: 10, y: 8, width: 1, height: 1, fill: '#34D374' }));
      chk.appendChild(elSvg('rect', { x: 11, y: 7, width: 1, height: 1, fill: '#34D374' }));
      chk.appendChild(elSvg('rect', { x: 9, y: 7, width: 1, height: 1, fill: '#34D374' }));
      hG.appendChild(chk);
      svg.appendChild(hG);
    } else if (kind === 'production') {
      var pG = elSvg('g', { 'data-part': 'bars' });
      pG.appendChild(elSvg('rect', { x: 2, y: 13, width: 12, height: 1, fill: 'currentColor' }));
      pG.appendChild(
        elSvg('rect', {
          'data-part': 'bar-0',
          x: 3,
          y: 8,
          width: 2,
          height: 4,
          fill: 'currentColor',
          style: 'transform-origin:4px 12px',
        }),
      );
      pG.appendChild(
        elSvg('rect', {
          'data-part': 'bar-1',
          x: 7,
          y: 5,
          width: 2,
          height: 7,
          fill: 'currentColor',
          style: 'transform-origin:8px 12px',
        }),
      );
      pG.appendChild(
        elSvg('rect', {
          'data-part': 'bar-2',
          x: 11,
          y: 2,
          width: 2,
          height: 10,
          fill: '#34D374',
          style: 'transform-origin:12px 12px',
        }),
      );
      svg.appendChild(pG);
    } else {
      /* origem / terminal */
      svg.appendChild(elSvg('rect', { x: 1, y: 2, width: 14, height: 12, fill: 'none', stroke: 'currentColor', 'stroke-width': 1 }));
      var cur = elSvg('g', { 'data-part': 'cmd-cursor' });
      cur.appendChild(elSvg('rect', { x: 3, y: 5, width: 1, height: 1, fill: '#34D374' }));
      cur.appendChild(elSvg('rect', { x: 4, y: 6, width: 1, height: 1, fill: '#34D374' }));
      cur.appendChild(elSvg('rect', { x: 3, y: 7, width: 1, height: 1, fill: '#34D374' }));
      cur.appendChild(elSvg('rect', { x: 7, y: 8, width: 4, height: 1, fill: 'currentColor' }));
      svg.appendChild(cur);
    }
    return svg;
  }

  function renderNavObjects() {
    var nodes = document.querySelectorAll('[data-nav-object]');
    for (var i = 0; i < nodes.length; i++) {
      var kind = nodes[i].getAttribute('data-nav-object');
      nodes[i].replaceChildren(buildNavGlyph(kind));
    }
  }

  function animateNavObject(kind) {
    if (K.a11y && K.a11y.isReducedMotion()) return;
    var host = document.querySelector('[data-nav-object="' + kind + '"]');
    if (!host) return;
    var map = {
      focus: ['hand', 'rotate(12deg)'],
      routine: ['routine-box', 'translateY(-1px)'],
      habits: ['check', 'scale(1.18)'],
      production: ['bars', 'scaleY(0.84)'],
      origem: ['cmd-cursor', 'translateX(2px)'],
    };
    var cfg = map[kind];
    if (!cfg) return;
    var part = host.querySelector('[data-part="' + cfg[0] + '"]');
    if (!part || typeof part.animate !== 'function') return;
    part.animate([{ transform: 'none' }, { transform: cfg[1] }, { transform: 'none' }], {
      duration: 210,
      easing: 'steps(3, end)',
    });
  }

  /* Wordmark KRONO com holofote + 7 efeitos em canvas */
  function attachWordmark(canvas) {
    var ctx = canvas.getContext('2d');
    if (!ctx) return null;
    var pixelSize = Math.max(2, Number(canvas.getAttribute('data-pixel-size') || '3'));
    canvas.width = GRID_W * pixelSize;
    canvas.height = GRID_H * pixelSize;

    var state = {
      effectIdx: -1,
      pointer: null,
      anim: null,
      raf: null,
    };

    function paintCell(gx, gy, color) {
      ctx.fillStyle = color;
      ctx.fillRect(Math.round(gx) * pixelSize, Math.round(gy) * pixelSize, pixelSize, pixelSize);
    }

    function drawResting(hoverSpot, mixGreen) {
      for (var i = 0; i < BITMAP_POINTS.length; i++) {
        var pt = BITMAP_POINTS[i];
        var color = REST_SHADES[pt.row] || '#F5F5F5';
        if (hoverSpot) {
          var dist = Math.hypot(pt.x - hoverSpot.x, pt.y - hoverSpot.y);
          if (dist < 4.4) color = dist < 2.1 ? '#FFFFFF' : '#34D374';
        } else if (mixGreen > 0.05 && pt.threshold < mixGreen) {
          color = '#34D374';
        }
        paintCell(pt.x, pt.y, color);
      }
    }

    function draw(now) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      var anim = state.anim;
      var reduced = K.a11y && K.a11y.isReducedMotion();
      if (!anim || reduced || document.hidden) {
        state.anim = null;
        drawResting(state.pointer, 0);
        state.raf = null;
        return;
      }

      var elapsed = now - anim.start;
      var total = anim.duration + anim.settleMs;
      if (elapsed >= total) {
        state.anim = null;
        drawResting(state.pointer, 0);
        state.raf = null;
        return;
      }
      if (elapsed >= anim.duration) {
        var settleT = (elapsed - anim.duration) / anim.settleMs;
        drawResting(state.pointer, Math.max(0, 1 - settleT));
        state.raf = window.requestAnimationFrame(draw);
        return;
      }

      var t = elapsed / anim.duration;
      var easeOut = 1 - Math.pow(1 - t, 3);
      var i;
      var pt;

      if (anim.effect === 'synthgrid') {
        ctx.strokeStyle = 'rgba(220, 38, 38, 0.35)';
        ctx.lineWidth = 1;
        for (var col = PAD_X; col <= PAD_X + COLS; col += 9) {
          var px = col * pixelSize - 1;
          ctx.beginPath();
          ctx.moveTo(px, PAD_Y * pixelSize - 2);
          ctx.lineTo(px, (PAD_Y + ROWS) * pixelSize + 2);
          ctx.stroke();
        }
        ctx.strokeRect(
          PAD_X * pixelSize - 1,
          PAD_Y * pixelSize - 2,
          COLS * pixelSize + 2,
          ROWS * pixelSize + 4,
        );
        for (i = 0; i < BITMAP_POINTS.length; i++) {
          pt = BITMAP_POINTS[i];
          if (t > pt.threshold) {
            paintCell(pt.x, pt.y, t - pt.threshold < 0.14 ? '#34D374' : REST_SHADES[pt.row]);
          } else if ((Math.floor(elapsed / 45) + pt.x + pt.y) % 3 === 0) {
            paintCell(pt.x, pt.y, NOCTURNE_PALETTE[(pt.x + Math.floor(elapsed / 60)) % 4]);
          }
        }
      } else if (anim.effect === 'decrypt') {
        var scan = t * 1.15;
        for (i = 0; i < BITMAP_POINTS.length; i++) {
          pt = BITMAP_POINTS[i];
          var xNorm = (pt.x - PAD_X) / COLS;
          if (xNorm < scan - 0.18) {
            paintCell(pt.x, pt.y, REST_SHADES[pt.row]);
          } else if (xNorm < scan + 0.08) {
            var blink = (Math.floor(elapsed / 38) + pt.y * 3 + pt.x) % 5;
            paintCell(pt.x, pt.y, blink === 0 ? '#DC2626' : blink <= 3 ? '#34D374' : '#F5F5F5');
          } else if ((Math.floor(elapsed / 50) + pt.x * 7 + pt.y) % 4 === 0) {
            paintCell(pt.x, pt.y, '#14532D');
          }
        }
      } else if (anim.effect === 'scattered') {
        var sAmt = Math.sin(Math.min(1, t) * Math.PI);
        for (i = 0; i < BITMAP_POINTS.length; i++) {
          pt = BITMAP_POINTS[i];
          var colr = sAmt > 0.45 ? '#DC2626' : sAmt > 0.15 ? '#34D374' : REST_SHADES[pt.row];
          paintCell(pt.x + pt.scatterDx * sAmt, pt.y + pt.scatterDy * sAmt, colr);
        }
      } else if (anim.effect === 'vhstape') {
        var step = Math.floor(elapsed / 55);
        for (i = 0; i < BITMAP_POINTS.length; i++) {
          pt = BITMAP_POINTS[i];
          var band = Math.floor(pt.y / 2);
          var burst = (step + band * 5) % 4 === 0 ? (band % 2 === 0 ? 1 : -1) * (1 - t) * 2.0 : 0;
          if (Math.abs(burst) > 0.5) {
            paintCell(pt.x + burst + 1, pt.y, '#DC2626');
            paintCell(pt.x + burst - 1, pt.y, '#34D374');
          }
          paintCell(pt.x + burst, pt.y, REST_SHADES[pt.row]);
        }
      } else if (anim.effect === 'laseretch') {
        var beamX = PAD_X + easeOut * (COLS + 1);
        ctx.fillStyle = '#34D374';
        ctx.fillRect(Math.round(beamX) * pixelSize, 0, pixelSize, canvas.height);
        for (i = 0; i < BITMAP_POINTS.length; i++) {
          pt = BITMAP_POINTS[i];
          if (pt.x <= beamX) {
            paintCell(pt.x, pt.y, beamX - pt.x < 3 ? '#FFFFFF' : REST_SHADES[pt.row]);
          }
        }
      } else if (anim.effect === 'slice') {
        var offset = (1 - easeOut) * 4;
        for (i = 0; i < BITMAP_POINTS.length; i++) {
          pt = BITMAP_POINTS[i];
          var dir = pt.row % 2 === 0 ? -1 : 1;
          paintCell(pt.x + dir * offset, pt.y, offset > 1.2 ? '#34D374' : REST_SHADES[pt.row]);
        }
      } else {
        for (i = 0; i < BITMAP_POINTS.length; i++) {
          pt = BITMAP_POINTS[i];
          var prog = Math.max(0, Math.min(1, t * 1.4 - ((pt.x - PAD_X) / COLS) * 0.35));
          var curY = pt.y + pt.rainOffset * (1 - Math.pow(prog, 2));
          if (curY >= 0) {
            paintCell(pt.x, curY, prog < 0.92 ? '#34D374' : REST_SHADES[pt.row]);
          }
        }
      }

      state.raf = window.requestAnimationFrame(draw);
    }

    function trigger() {
      var nextIdx = Math.floor(Math.random() * EFFECTS.length);
      if (nextIdx === state.effectIdx) nextIdx = (nextIdx + 1) % EFFECTS.length;
      state.effectIdx = nextIdx;
      var effectName = EFFECTS[nextIdx];

      var badge = document.getElementById('hero-effect-name');
      if (badge && canvas.id === 'hero-wordmark') {
        badge.textContent = effectName;
      }

      if (K.a11y) K.a11y.playTone('glitch');
      if (K.particles && K.particles.burst) {
        var rect = canvas.getBoundingClientRect();
        K.particles.burst(rect.left + rect.width / 2, rect.top + rect.height / 2);
      }

      if (K.a11y && K.a11y.isReducedMotion()) {
        draw(performance.now());
        return;
      }

      state.anim = {
        effect: effectName,
        start: performance.now(),
        duration: 680,
        settleMs: 220,
      };
      if (state.raf === null) {
        state.raf = window.requestAnimationFrame(draw);
      }
    }

    var clickTarget = canvas.closest('button') || canvas;
    canvas.addEventListener('mousemove', function (ev) {
      if (K.a11y && K.a11y.isReducedMotion()) return;
      var rect = canvas.getBoundingClientRect();
      state.pointer = {
        x: ((ev.clientX - rect.left) / rect.width) * GRID_W,
        y: ((ev.clientY - rect.top) / rect.height) * GRID_H,
      };
      if (!state.anim && state.raf === null) draw(performance.now());
    });
    canvas.addEventListener('mouseleave', function () {
      state.pointer = null;
      if (!state.anim && state.raf === null) draw(performance.now());
    });
    clickTarget.addEventListener('click', function (ev) {
      if (clickTarget.tagName === 'A') ev.preventDefault();
      trigger();
    });

    draw(performance.now());
    return { trigger: trigger };
  }

  /* Helpers para Timer (digitos 5x7, dois-pontos, ampulheta 16x16 e romanos) */
  function createDigitSvg(ch) {
    var rows = DIGIT_GLYPHS[ch];
    var svg = elSvg('svg', {
      class: 'pixel-digit-svg',
      viewBox: '0 0 5 7',
      shapeRendering: 'crispEdges',
      'aria-hidden': 'true',
      focusable: 'false',
    });
    if (!rows) return svg;
    for (var y = 0; y < rows.length; y++) {
      var line = rows[y];
      for (var x = 0; x < line.length; x++) {
        if (line.charAt(x) === '1') {
          svg.appendChild(elSvg('rect', { x: x, y: y, width: 1, height: 1, fill: 'currentColor' }));
        }
      }
    }
    return svg;
  }

  function createColonSvg() {
    var svg = elSvg('svg', {
      class: 'pixel-colon-svg',
      viewBox: '0 0 2 7',
      shapeRendering: 'crispEdges',
      'aria-hidden': 'true',
      focusable: 'false',
    });
    svg.appendChild(elSvg('rect', { x: 0, y: 1, width: 2, height: 2, fill: 'currentColor' }));
    svg.appendChild(elSvg('rect', { x: 0, y: 4, width: 2, height: 2, fill: 'currentColor' }));
    return svg;
  }

  function createHourglassSvg(size, running, completed) {
    var svg = elSvg('svg', {
      class: 'pixel-hourglass',
      width: size,
      height: size,
      viewBox: '0 0 16 16',
      shapeRendering: 'crispEdges',
      'aria-hidden': 'true',
      focusable: 'false',
    });
    var frame = [
      [2, 0, 12, 1],
      [1, 1, 1, 1],
      [14, 1, 1, 1],
      [1, 14, 1, 1],
      [14, 14, 1, 1],
      [2, 15, 12, 1],
      [3, 1, 1, 3],
      [12, 1, 1, 3],
      [4, 4, 1, 1],
      [11, 4, 1, 1],
      [5, 5, 1, 1],
      [10, 5, 1, 1],
      [6, 6, 1, 4],
      [9, 6, 1, 4],
      [5, 10, 1, 1],
      [10, 10, 1, 1],
      [4, 11, 1, 1],
      [11, 11, 1, 1],
      [3, 12, 1, 3],
      [12, 12, 1, 3],
    ];
    for (var i = 0; i < frame.length; i++) {
      svg.appendChild(
        elSvg('rect', {
          x: frame[i][0],
          y: frame[i][1],
          width: frame[i][2],
          height: frame[i][3],
          fill: 'currentColor',
        }),
      );
    }
    if (!completed) {
      svg.appendChild(elSvg('rect', { x: 4, y: 3, width: 8, height: 1, fill: running ? '#34D374' : '#B8B8B8' }));
      svg.appendChild(elSvg('rect', { x: 5, y: 4, width: 6, height: 1, fill: running ? '#34D374' : '#A0A0A0' }));
      svg.appendChild(elSvg('rect', { x: 6, y: 5, width: 4, height: 1, fill: running ? '#14532D' : '#6E6E6E' }));
      svg.appendChild(elSvg('rect', { x: 7, y: 6, width: 2, height: 1, fill: running ? '#F0F0F0' : '#B8B8B8' }));
    }
    if (running) {
      svg.appendChild(elSvg('rect', { x: 7, y: 7, width: 1, height: 1, fill: '#F0F0F0' }));
      svg.appendChild(elSvg('rect', { x: 8, y: 9, width: 1, height: 1, fill: '#34D374' }));
      svg.appendChild(elSvg('rect', { x: 7, y: 11, width: 1, height: 1, fill: '#34D374' }));
    }
    if (completed) {
      svg.appendChild(elSvg('rect', { x: 7, y: 11, width: 2, height: 1, fill: '#F0F0F0' }));
      svg.appendChild(elSvg('rect', { x: 5, y: 12, width: 6, height: 1, fill: '#34D374' }));
      svg.appendChild(elSvg('rect', { x: 4, y: 13, width: 8, height: 1, fill: '#34D374' }));
      svg.appendChild(elSvg('rect', { x: 4, y: 14, width: 8, height: 1, fill: '#14532D' }));
    } else {
      svg.appendChild(elSvg('rect', { x: 7, y: 13, width: 2, height: 1, fill: running ? '#34D374' : '#B8B8B8' }));
      svg.appendChild(elSvg('rect', { x: 5, y: 14, width: 6, height: 1, fill: running ? '#14532D' : '#6E6E6E' }));
    }
    return svg;
  }

  function createRomanSvg(numeral, scale) {
    var sc = scale || 2;
    var cursor = 0;
    var parts = [];
    for (var i = 0; i < numeral.length; i++) {
      var glyph = ROMAN_GLYPHS[numeral.charAt(i)];
      if (!glyph) continue;
      for (var y = 0; y < glyph.length; y++) {
        var row = glyph[y];
        for (var x = 0; x < row.length; x++) {
          if (row.charAt(x) === '1') {
            parts.push('M' + (cursor + x) + ' ' + y + 'h1v1h-1z');
          }
        }
      }
      cursor += glyph[0].length + 1;
    }
    var w = Math.max(1, cursor - 1);
    var svg = elSvg('svg', {
      class: 'pixel-roman',
      width: w * sc,
      height: 7 * sc,
      viewBox: '0 0 ' + w + ' 7',
      shapeRendering: 'crispEdges',
      'aria-hidden': 'true',
      focusable: 'false',
    });
    svg.appendChild(elSvg('path', { d: parts.join(''), fill: 'currentColor' }));
    return svg;
  }

  var wordmarkHandles = [];
  K.icons = {
    animateNavObject: animateNavObject,
    createDigitSvg: createDigitSvg,
    createColonSvg: createColonSvg,
    createHourglassSvg: createHourglassSvg,
    createRomanSvg: createRomanSvg,
    renderAll: function () {
      renderKMaks();
      renderPixelIcons();
      renderNavObjects();
    },
    triggerAllWordmarks: function () {
      for (var i = 0; i < wordmarkHandles.length; i++) {
        if (wordmarkHandles[i]) wordmarkHandles[i].trigger();
      }
    },
  };

  document.addEventListener('DOMContentLoaded', function () {
    renderKMaks();
    renderPixelIcons();
    renderNavObjects();
    var canvases = document.querySelectorAll('[data-krono-wordmark]');
    for (var i = 0; i < canvases.length; i++) {
      var h = attachWordmark(canvases[i]);
      if (h) wordmarkHandles.push(h);
    }
    var crest = document.getElementById('hero-k-crest');
    if (crest) {
      crest.addEventListener('click', function () {
        if (wordmarkHandles[0]) wordmarkHandles[0].trigger();
      });
    }
  });
})();
