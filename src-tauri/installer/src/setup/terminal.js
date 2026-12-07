"use strict";

const terminal = (() => {
  const letters = {
    K: ["111..11", ".11.11.", ".1111..", ".111...", "1111...", ".11.11.", ".11..11", ".11..11", "111..11"],
    R: ["111111.", ".11..11", ".11..11", ".11111.", ".1111..", ".11.11.", ".11..11", ".11..11", "111..11"],
    O: ["..111..", ".11.11.", "11...11", "11...11", "11...11", "11...11", "11...11", ".11.11.", "..111.."],
    N: ["111..11", ".111.11", ".111111", ".11.111", ".11..11", ".11..11", ".11..11", ".11..11", "111..11"],
  };

  /* Glifo K gótico canônico 10x12 (idêntico à logo principal do Krono) */
  const kRows = [
    "11111..111",
    ".111..111.",
    ".111.111..",
    ".111111...",
    ".11111....",
    "111111....",
    ".111111...",
    ".111.111..",
    ".111..111.",
    ".111...111",
    ".111...111",
    "11111..111",
  ];
  const shades = [
    "#f5f5f5",
    "#ececec",
    "#e0e0e0",
    "#d0d0d0",
    "#bebebe",
    "#acacac",
    "#9a9a9a",
    "#949494",
    "#888888",
    "#7c7c7c",
    "#707070",
    "#646464",
  ];

  const wordmark = document.querySelector(".wordmark")?.getContext("2d");
  const sigil = document.querySelector(".sigil")?.getContext("2d");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let frame = null;
  let revealed = 12;
  let accentColor = "#34d374";

  if (wordmark) {
    Array.from("KRONO").forEach((letter, index) => {
      letters[letter].forEach((row, y) => {
        wordmark.fillStyle = shades[y] || "#a8a8a8";
        Array.from(row).forEach((pixel, x) => {
          if (pixel === "1") wordmark.fillRect(index * 9 + x, y, 1, 1);
        });
      });
    });
  }

  function paint(rows, activeRow, finished) {
    if (!sigil) return;
    sigil.clearRect(0, 0, 16, 16);

    /* Fundo preto absoluto + moldura quadrada fina em branco osso (logo canônica) */
    sigil.fillStyle = "#000000";
    sigil.fillRect(0, 0, 16, 16);
    sigil.fillStyle = finished ? accentColor : "#e5e5e5";
    sigil.fillRect(0, 0, 16, 1);
    sigil.fillRect(0, 15, 16, 1);
    sigil.fillRect(0, 0, 1, 16);
    sigil.fillRect(15, 0, 1, 16);

    kRows.forEach((row, y) => {
      sigil.fillStyle =
        y === activeRow ? accentColor : y < rows ? shades[y] : "#242424";
      Array.from(row).forEach((pixel, x) => {
        if (pixel === "1") sigil.fillRect(x + 3, y + 2, 1, 1);
      });
    });
  }

  function setAccent(hex) {
    accentColor = hex || "#34d374";
    paint(revealed, -1, false);
  }

  function mark(target, finished = false) {
    cancelAnimationFrame(frame);
    const clamped = Math.max(0, Math.min(12, target));
    if (reduced.matches || clamped === revealed || finished) {
      revealed = clamped;
      paint(revealed, -1, finished);
      return;
    }

    const from = revealed;
    const dir = clamped > from ? 1 : -1;
    const start = performance.now();
    function advance(now) {
      const steps = Math.floor((now - start) / 42) + 1;
      revealed = dir > 0 ? Math.min(clamped, from + steps) : Math.max(clamped, from - steps);
      paint(revealed, revealed === clamped ? -1 : Math.max(0, revealed - 1), false);
      if (revealed !== clamped) frame = requestAnimationFrame(advance);
    }
    frame = requestAnimationFrame(advance);
  }

  function reveal(node, message) {
    node.textContent = "";
    const readable = document.createElement("span");
    readable.className = "sr-only";
    readable.textContent = message;
    node.append(readable);

    const visual = document.createElement("span");
    visual.setAttribute("aria-hidden", "true");
    let index = 0;
    for (const word of message.split(" ")) {
      if (index > 0) visual.append(" ");
      const group = document.createElement("span");
      group.className = "terminal-word";
      for (const letter of word) {
        const cell = document.createElement("span");
        cell.className = "terminal-cell";
        cell.style.setProperty("--cell-delay", String(index++ * 14) + "ms");
        cell.textContent = letter;
        group.append(cell);
      }
      visual.append(group);
    }
    node.append(visual);
  }

  /* Bloqueia menu nativo do WebView fora de inputs */
  window.addEventListener("contextmenu", (event) => {
    if (!event.target.closest("input, textarea")) event.preventDefault();
  });

  paint(12, -1, false);
  return { mark, reveal, setAccent };
})();
