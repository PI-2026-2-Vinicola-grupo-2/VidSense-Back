const $ = (id) => document.getElementById(id);
const UI = window.UI;

// Atualização automática, igual ao dashboard
const INTERVALO_MS = 30000; // 30 segundos

let atualizando = false;
let timerAuto = null;
let falhou = false;

function dataLabel(iso) {
  if (!iso) return "--";
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" }).replace(".", "");
}

function desenharOrigem(dados) {
  const el = $("origem");
  if (dados.simulado) {
    el.innerHTML = `
      <div class="selo-simulado">
        ${UI.selo("simulado")}
        <small class="aviso-texto">${UI.esc(dados.aviso || "Histórico insuficiente.")}</small>
        <small class="aviso-texto">Dias de histórico utilizados: ${Number.isInteger(dados.dias_de_historico) ? dados.dias_de_historico : 0}</small>
      </div>`;
  } else {
    el.innerHTML = UI.selo("api");
  }
}

function desenharDias(dados) {
  const melhorDia = dados.melhor_dia;
  const dias = dados.dias || [];
  if (!dias.length) {
    UI.vazio($("dias"), "Nenhuma previsão disponível.");
    return;
  }
  $("dias").innerHTML = dias.map((d) => `
    <div class="dia ${d.data === melhorDia ? "best" : ""}">
      <small>${UI.esc(dataLabel(d.data))}</small>
      <div class="ic">${UI.esc(d.icone)}</div>
      <strong>${Number(d.temperatura)}°C</strong>
      <small>${Math.round(d.umidade)}% umid.</small>
      <span class="tag ok">${Number(d.pontuacao)} pts</span>
    </div>`).join("");
}

async function carregar() {
  falhou = false;
  UI.carregando($("dias"), "Carregando previsão...");
  try {
    const dados = await apiFetch("/previsao/janela-colheita");
    const melhorDia = dados.melhor_dia || "--";
    $("janela").textContent = melhorDia;
    $("melhor").textContent = dataLabel(melhorDia);
    $("confianca").textContent = dados.confianca != null ? `${dados.confianca}%` : "--";
    desenharOrigem(dados);
    desenharDias(dados);
  } catch (e) {
    falhou = true;
    $("janela").textContent = "--";
    $("melhor").textContent = "--";
    $("confianca").textContent = "--";
    $("origem").innerHTML = UI.selo("indisp");
    UI.erro($("dias"), "Não foi possível carregar a previsão de colheita no momento.", () => atualizarTudo());
  }
}

function marcarHora() {
  const hora = new Date().toLocaleTimeString("pt-BR");
  $("atualizado-em").textContent = falhou
    ? `Falha ao atualizar às ${hora}. Tentando de novo em instantes.`
    : `Atualizado às ${hora}`;
}

async function atualizarTudo() {
  if (atualizando) return;
  atualizando = true;
  const botao = $("btn-atualizar");
  botao.disabled = true;
  botao.classList.add("girando");

  await carregar();
  marcarHora();

  atualizando = false;
  botao.disabled = false;
  botao.classList.remove("girando");
}

function iniciarAuto() {
  pararAuto();
  timerAuto = setInterval(atualizarTudo, INTERVALO_MS);
}
function pararAuto() {
  if (timerAuto) clearInterval(timerAuto);
  timerAuto = null;
}

$("btn-atualizar").addEventListener("click", () => {
  atualizarTudo();
  iniciarAuto();
});

// Aba em segundo plano: pausa. Ao voltar, atualiza na hora e retoma.
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    pararAuto();
  } else {
    atualizarTudo();
    iniciarAuto();
  }
});

carregar().then(marcarHora);
iniciarAuto();