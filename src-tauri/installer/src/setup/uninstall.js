"use strict";

const byId = (id) => document.getElementById(id);
const send = (command) => window.ipc.postMessage(JSON.stringify(command));
const confirmation = byId("delete-dialog");
const blocksBar = byId("blocks-bar");
const BLOCK_COUNT = 20;

for (let i = 0; i < BLOCK_COUNT; i++) {
  blocksBar.append(document.createElement("span"));
}
const blocks = Array.from(blocksBar.children);

let ready = false;
let appRunning = false;
let busy = false;
let finished = false;

function setBlocks(pct) {
  const filled = Math.max(0, Math.min(BLOCK_COUNT, Math.round((pct / 100) * BLOCK_COUNT)));
  byId("progress-pct").textContent = `${Math.round(pct)}%`;
  blocks.forEach((b, idx) => {
    b.dataset.filled = idx < filled ? "true" : "false";
  });
}

function render() {
  byId("options").hidden = busy || finished;
  byId("running").hidden = !appRunning;
  byId("progress").hidden = !busy && !finished;
  byId("remove").disabled = !ready || busy || appRunning;
  byId("confirm-delete").disabled = appRunning;
  byId("remove").hidden = finished;
  byId("close").disabled = busy;
  byId("cancel").disabled = busy;
  byId("cancel").hidden = finished;
  byId("done").hidden = !finished;
}

function close() {
  if (!busy) send({ cmd: "close" });
}

function remove(deleteData) {
  if (!ready || appRunning || busy || finished) return;
  busy = true;
  byId("error").hidden = true;
  byId("heading").textContent = "desinstalando o krono";
  byId("progress-label").textContent = deleteData
    ? "removendo programa e dados locais…"
    : "removendo programa e atalhos…";
  setBlocks(60);
  terminal.mark(6, false);
  byId("heading").focus();
  render();
  send({ cmd: "uninstall", deleteData });
}

byId("drag-bar").addEventListener("mousedown", (event) => {
  if (event.button === 0 && !event.target.closest("button")) send({ cmd: "drag" });
});
byId("minimize").onclick = () => send({ cmd: "minimize" });
byId("close").onclick = close;
byId("cancel").onclick = close;
byId("done").onclick = close;
byId("remove").onclick = () => {
  if (!byId("delete-data").checked) return remove(false);
  confirmation.returnValue = "cancel";
  confirmation.showModal();
  terminal.reveal(byId("delete-line"), "apagar os dados locais também?");
};
confirmation.addEventListener("close", () => {
  if (confirmation.returnValue === "delete") remove(true);
});

window.__hydrate = (state) => {
  byId("destination").textContent = state.installDir;
  ready = true;
  window.__setRunning(state.appRunning);
};

window.__setRunning = (running) => {
  appRunning = Boolean(running);
  render();
};

window.__onResult = (result) => {
  busy = false;
  if (!result.ok) {
    byId("heading").textContent = "desinstalar o krono";
    byId("error").textContent = result.error || "não foi possível concluir a remoção.";
    byId("error").hidden = false;
    terminal.mark(12, false);
    render();
    byId("remove").focus();
    return;
  }

  finished = true;
  setBlocks(100);
  byId("progress-label").textContent = "remoção concluída.";
  byId("uninstall-badge").textContent = "removido";
  byId("heading").textContent = "krono desinstalado";
  byId("description").textContent = result.deletedData
    ? "o aplicativo e seus dados locais foram removidos."
    : "o aplicativo foi removido. seus dados continuam preservados neste computador.";
  terminal.mark(0, false);
  render();
  byId("done").focus();
};

terminal.setAccent("#dc2626");
terminal.mark(12, false);
send({ cmd: "ready" });
