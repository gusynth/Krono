"use strict";

const byId = (id) => document.getElementById(id);
const send = (command) => window.ipc.postMessage(JSON.stringify(command));
const frame = document.querySelector(".frame");
const stages = Array.from(document.querySelectorAll("#terminal-log li"));
const phaseNames = ["verify", "copy", "configure"];
const downgradeDialog = byId("downgrade");
const uninstallDialog = byId("uninstall-dialog");
const folderDialog = byId("folders");
const folderList = byId("folder-list");
const blocksBar = byId("blocks-bar");
const BLOCK_COUNT = 20;

for (let i = 0; i < BLOCK_COUNT; i++) {
  blocksBar.append(document.createElement("span"));
}
const blocks = Array.from(blocksBar.children);

let folderRequest = 0;
let targetFolder = null;

const activeTitles = {
  fresh: "instalando o krono",
  update: "atualizando o krono",
  reinstall: "reinstalando o krono",
  downgrade: "voltando de versão",
  unknown: "substituindo o krono",
};

const modeMeta = {
  fresh: {
    badge: "instalação limpa",
    tone: "ok",
    eyebrow: "nova instalação",
    heading: "instalar o krono",
    lead: "temporizador offline de foco, hábitos e produção para estudar no pc.",
    cta: "instalar",
  },
  update: {
    badge: "atualização",
    tone: "ok",
    eyebrow: "nova versão disponível",
    heading: "atualizar o krono",
    lead: "seus dados, hábitos e preferências ficam preservados neste computador.",
    cta: "atualizar",
  },
  reinstall: {
    badge: "reinstalação",
    tone: "neutral",
    eyebrow: "manutenção local",
    heading: "reinstalar o krono",
    lead: "renova os arquivos do programa mantendo seus registros intactos.",
    cta: "reinstalar",
  },
  downgrade: {
    badge: "downgrade",
    tone: "warn",
    eyebrow: "versão anterior detectada",
    heading: "voltar de versão",
    lead: "este pacote é mais antigo que o krono instalado atualmente.",
    cta: "voltar de versão",
  },
  unknown: {
    badge: "versão desconhecida",
    tone: "warn",
    eyebrow: "instalação existente",
    heading: "substituir o krono",
    lead: "o krono está instalado nesta pasta, mas o windows não informa a versão.",
    cta: "substituir",
  },
};

let state = null;
let installing = false;
let uninstallingMode = false;
let completed = false;

function setBlocks(pct, danger = false) {
  const filled = Math.max(0, Math.min(BLOCK_COUNT, Math.round((pct / 100) * BLOCK_COUNT)));
  blocksBar.dataset.tone = danger ? "danger" : "ok";
  byId("terminal-log").dataset.tone = danger ? "danger" : "ok";
  byId("progress-pct").textContent = `${Math.round(pct)}%`;
  blocks.forEach((b, idx) => {
    b.dataset.filled = idx < filled ? "true" : "false";
  });
}

function renderControls() {
  if (!state || completed) return;
  const meta = modeMeta[state.mode] || modeMeta.fresh;
  const canUninstall = state.mode !== "fresh";

  byId("install").disabled = installing || state.appRunning;
  byId("confirm-downgrade").disabled = state.appRunning;
  byId("confirm-uninstall").disabled = state.appRunning;
  byId("install").textContent = installing ? "executando…" : meta.cta;
  byId("cancel").disabled = installing;
  byId("close").disabled = installing;
  byId("uninstall-btn").hidden = !canUninstall || installing;
  byId("uninstall-btn").disabled = installing || state.appRunning;
  byId("running").hidden = !state.appRunning || installing;
}

function setPhase(index, text) {
  frame.dataset.phase = phaseNames[index] ?? (index === stages.length ? "done" : "ready");
  const pctMap = [22, 62, 88, 100];
  setBlocks(index < 0 ? 8 : pctMap[index] ?? 100, false);

  for (const [step, row] of stages.entries()) {
    const tag = row.querySelector(".log-tag");
    row.toggleAttribute("data-done", step < index);
    if (step === index) {
      row.setAttribute("aria-current", "step");
      if (tag) tag.textContent = "[rodando]";
    } else {
      row.removeAttribute("aria-current");
      if (tag) tag.textContent = step < index ? "[ok]" : "[aguardando]";
    }
  }
  byId("progress-label").textContent = text || "preparando operação…";
  terminal.mark(index === stages.length ? 12 : [4, 8, 11][index] ?? 2, index === stages.length);
  byId("status").textContent = text;
}

function close() {
  if (!installing) send({ cmd: "close" });
}

byId("drag-bar").addEventListener("mousedown", (event) => {
  if (event.button === 0 && !event.target.closest("button")) send({ cmd: "drag" });
});
byId("minimize").onclick = () => send({ cmd: "minimize" });
byId("close").onclick = close;
byId("cancel").onclick = close;
byId("done").onclick = close;
byId("open").onclick = () => send({ cmd: "launchAndExit" });

function requestFolders(path) {
  targetFolder = null;
  byId("folder-target").textContent = "—";
  byId("select-folder").disabled = true;
  byId("folder-status").textContent = "abrindo pasta…";
  folderList.replaceChildren();
  send({ cmd: "listFolders", path, requestId: ++folderRequest });
}

function folderButton(label, path, className) {
  const control = document.createElement("button");
  control.type = "button";
  control.className = className;
  control.textContent = label;
  control.onclick = () => requestFolders(path);
  return control;
}

window.__onFolders = (requestId, result) => {
  if (requestId !== folderRequest || !folderDialog.open) return;

  const navigation = byId("folder-nav");
  navigation.replaceChildren(folderButton("este pc", null, "button compact"));
  if (!result.ok) {
    byId("folder-status").textContent = result.error;
    navigation.firstElementChild.focus();
    return;
  }

  const listing = result.listing;
  if (listing.path) {
    const trail = document.createElement("span");
    trail.className = "folder-crumbs";
    trail.textContent = `$ cd ${listing.path}`;
    navigation.append(folderButton("subir pasta", listing.parent, "button compact"), trail);
  }
  for (const entry of listing.entries) {
    const row = document.createElement("li");
    row.append(folderButton(entry.name, entry.path, "button folder-entry"));
    folderList.append(row);
  }
  targetFolder = listing.target;
  byId("select-folder").disabled = targetFolder === null;
  byId("folder-target").textContent = targetFolder || "—";
  byId("folder-status").textContent = listing.entries.length > 0 ? "" : "nenhuma subpasta encontrada.";
  (folderList.querySelector("button") ?? navigation.firstElementChild).focus();
};

folderList.addEventListener("keydown", (event) => {
  if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
  const controls = Array.from(folderList.querySelectorAll("button"));
  const index = controls.indexOf(event.target);
  if (index < 0) return;
  event.preventDefault();
  const offset = event.key === "ArrowDown" ? 1 : -1;
  controls[(index + offset + controls.length) % controls.length].focus();
});

byId("browse").onclick = () => {
  if (state?.mode !== "fresh" || installing || completed) return;
  folderDialog.returnValue = "cancel";
  folderDialog.showModal();
  requestFolders(null);
};

folderDialog.addEventListener("close", () => {
  if (folderDialog.returnValue === "select" && targetFolder) window.__setDir(targetFolder);
  if (folderDialog.returnValue === "standard") {
    send({ cmd: "browseFolder", currentDir: state.installDir });
  }
  byId("browse").focus();
});

function startInstall(downgradeAck = false) {
  if (!state || installing || completed || byId("install").disabled) return;

  installing = true;
  uninstallingMode = false;
  terminal.setAccent("#34d374");
  byId("error").hidden = true;
  byId("config").hidden = true;
  byId("progress").hidden = false;
  byId("heading").textContent = activeTitles[state.mode] || "instalando o krono";
  byId("lead").textContent = "aguarde enquanto os arquivos são verificados e gravados.";
  renderControls();
  setPhase(-1, "iniciando instalação…");
  byId("heading").focus();

  send({
    cmd: "install",
    destination: state.installDir,
    desktopShortcut: byId("shortcut").checked,
    downgradeAck,
  });
}

function startUninstall(deleteData) {
  if (!state || installing || completed || state.appRunning) return;

  installing = true;
  uninstallingMode = true;
  terminal.setAccent("#dc2626");
  byId("error").hidden = true;
  byId("config").hidden = true;
  byId("progress").hidden = false;
  byId("eyebrow").textContent = "desinstalação";
  byId("heading").textContent = "desinstalando o krono";
  byId("lead").textContent = deleteData
    ? "removendo executável, atalhos e dados locais…"
    : "removendo executável e atalhos (dados preservados)…";
  byId("progress-label").textContent = "removendo arquivos do krono…";
  setBlocks(55, true);
  stages[0].querySelector(".log-cmd").innerHTML = '<span class="log-ps">$</span> rm krono.exe · executáveis';
  stages[1].querySelector(".log-cmd").innerHTML = '<span class="log-ps">$</span> rm shortcuts · atalhos e registro';
  stages[2].querySelector(".log-cmd").innerHTML = deleteData
    ? '<span class="log-ps">$</span> rm user-data · dados locais'
    : '<span class="log-ps">$</span> keep user-data · preservar dados';
  stages.forEach((row, idx) => {
    row.toggleAttribute("data-done", idx === 0);
    if (idx === 1) row.setAttribute("aria-current", "step");
    else row.removeAttribute("aria-current");
    const tag = row.querySelector(".log-tag");
    if (tag) tag.textContent = idx === 0 ? "[ok]" : idx === 1 ? "[rodando]" : "[aguardando]";
  });
  terminal.mark(6, false);
  renderControls();
  byId("heading").focus();

  send({ cmd: "uninstall", deleteData });
}

byId("install").onclick = () => {
  if (!state || byId("install").disabled) return;
  if (state.mode !== "downgrade" && state.mode !== "unknown") {
    startInstall();
    return;
  }
  const unknown = state.mode === "unknown";
  byId("confirm-downgrade").textContent = unknown ? "substituir" : "voltar de versão";
  byId("downgrade-versions").textContent =
    (state.installedVersion || "versão desconhecida") + " → " + state.candidateVersion;
  downgradeDialog.returnValue = "cancel";
  downgradeDialog.showModal();
  terminal.reveal(
    byId("downgrade-line"),
    unknown
      ? "a versão instalada é desconhecida. quer continuar?"
      : "você está voltando de versão. tem certeza?",
  );
};

downgradeDialog.addEventListener("close", () => {
  if (downgradeDialog.returnValue === "continue") startInstall(true);
});

byId("uninstall-btn").onclick = () => {
  if (!state || installing || completed || state.appRunning) return;
  byId("setup-delete-data").checked = false;
  uninstallDialog.returnValue = "cancel";
  uninstallDialog.showModal();
  terminal.reveal(byId("uninstall-line"), "remover o krono deste computador?");
};

uninstallDialog.addEventListener("close", () => {
  if (uninstallDialog.returnValue === "remove") {
    startUninstall(byId("setup-delete-data").checked);
  }
});

window.__hydrate = (incoming) => {
  state = incoming;
  const meta = modeMeta[state.mode] || modeMeta.fresh;
  const canChooseFolder = state.mode === "fresh";

  byId("eyebrow").textContent = meta.eyebrow;
  byId("heading").textContent = meta.heading;
  byId("lead").textContent = meta.lead;

  const badge = byId("mode-badge");
  badge.textContent = meta.badge;
  badge.dataset.tone = meta.tone;
  terminal.setAccent(meta.tone === "warn" ? "#dc2626" : "#34d374");

  const current = state.installedVersion;
  const candidate = state.candidateVersion;
  byId("version").textContent =
    current && current !== candidate ? `${current} → ${candidate}` : `v${candidate} · x64`;

  byId("browse").hidden = !canChooseFolder;
  byId("browse").disabled = !canChooseFolder;
  byId("shortcut-row").hidden = !canChooseFolder;
  window.__setDir(state.installDir);
  renderControls();
};

window.__setDir = (dir) => {
  state.installDir = dir;
  byId("destination").textContent = dir;
  byId("destination").title = dir;
};

window.__setRunning = (running) => {
  if (!state || state.appRunning === running) return;
  state.appRunning = running;
  renderControls();
};

window.__onProgress = (phase) => {
  if (!installing || uninstallingMode) return;
  const step = phaseNames.indexOf(phase);
  if (step < 0) return;
  const labels = ["verificando integridade sha-256…", "copiando executável do krono…", "registrando atalhos no windows…"];
  setPhase(step, labels[step]);
};

window.__onFinish = (result) => {
  if (completed) return;
  installing = false;
  if (!result.ok) {
    byId("progress").hidden = true;
    byId("config").hidden = false;
    byId("error").textContent = result.error || "ocorreu um erro durante a instalação.";
    byId("error").hidden = false;
    if (state) {
      const meta = modeMeta[state.mode] || modeMeta.fresh;
      byId("heading").textContent = meta.heading;
      byId("lead").textContent = meta.lead;
    }
    setPhase(-1, "");
    renderControls();
    if (!byId("install").disabled) byId("install").focus();
    return;
  }

  completed = true;
  byId("eyebrow").textContent = "concluído";
  byId("heading").textContent = "krono pronto";
  byId("lead").textContent = "tudo instalado e verificado. abra o krono quando quiser começar.";
  byId("footer-note").textContent = "instalação concluída";
  byId("mode-badge").textContent = "concluído";
  byId("mode-badge").dataset.tone = "ok";
  byId("uninstall-btn").hidden = true;
  byId("close").disabled = false;
  byId("cancel").hidden = true;
  byId("install").hidden = true;
  byId("done").hidden = false;
  byId("open").hidden = false;
  setPhase(stages.length, "instalação concluída com sucesso.");
  byId("open").focus();
};

window.__onUninstallFinish = (result) => {
  if (completed) return;
  installing = false;
  if (!result.ok) {
    byId("progress").hidden = true;
    byId("config").hidden = false;
    byId("error").textContent = result.error || "não foi possível concluir a desinstalação.";
    byId("error").hidden = false;
    if (state) {
      const meta = modeMeta[state.mode] || modeMeta.fresh;
      byId("eyebrow").textContent = meta.eyebrow;
      byId("heading").textContent = meta.heading;
      byId("lead").textContent = meta.lead;
    }
    renderControls();
    return;
  }

  completed = true;
  setBlocks(100, true);
  stages.forEach((row) => {
    row.removeAttribute("aria-current");
    row.setAttribute("data-done", "");
    const tag = row.querySelector(".log-tag");
    if (tag) tag.textContent = "[ok]";
  });
  byId("progress-label").textContent = "remoção concluída.";
  byId("eyebrow").textContent = "concluído";
  byId("heading").textContent = "krono desinstalado";
  byId("lead").textContent = result.deletedData
    ? "o aplicativo e seus dados locais foram removidos."
    : "o aplicativo foi removido. seus dados continuam preservados neste computador.";
  byId("footer-note").textContent = "remoção concluída";
  byId("mode-badge").textContent = "removido";
  byId("mode-badge").dataset.tone = "warn";
  byId("uninstall-btn").hidden = true;
  byId("close").disabled = false;
  byId("cancel").hidden = true;
  byId("install").hidden = true;
  byId("open").hidden = true;
  byId("done").hidden = false;
  terminal.mark(0, false);
  byId("done").focus();
};

send({ cmd: "ready" });
