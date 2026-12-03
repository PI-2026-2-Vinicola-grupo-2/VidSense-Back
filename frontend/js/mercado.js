const $ = (id) => document.getElementById(id);
const UI = window.UI;

// Atualização automática, igual ao dashboard
const INTERVALO_MS = 30000; // 30 segundos

/* =====================================================================
   FONTE DOS DADOS
   Mercado vem da API (/mercado/resumo), que hoje devolve dados simulados
   (selo "Dados simulados"). Logística continua com dados de exemplo
   (selo "Dados de exemplo") até existir a API dela.
   Se a API de mercado falhar, a página usa os dados de exemplo.
   ===================================================================== */
const USAR_DADOS_EXEMPLO = false;
const ENDPOINT_MERCADO = "/mercado/resumo";

let atualizando = false;
let timerAuto = null;
let falhou = false;
let dadosMercado = null; // último mercado recebido, para redesenhar o gráfico de preço
let periodoMercado = 30; // 30 ou 90 dias no gráfico de preço
const graficos = {};

// ---------- Dados de exemplo (valores fictícios, só para o layout) ----------
function isoDia(deslocamento) {
  const d = new Date();
  d.setDate(d.getDate() + deslocamento);
  return d.toISOString().slice(0, 10);
}

function gerarExemplo() {
  const serie = [];
  for (let i = 89; i >= 0; i--) {
    const preco = 11 + 1.3 * Math.sin((90 - i) / 11) + 0.4 * Math.sin((90 - i) / 3.1);
    serie.push({ data: isoDia(-i), preco: +preco.toFixed(2) });
  }
  const atual = serie[serie.length - 1].preco;
  const anterior = serie[serie.length - 2].preco;

  return {
    mercado: {
      preco_atual: atual,
      variacao_pct: +(((atual - anterior) / anterior) * 100).toFixed(1),
      demanda_indice: 78,
      serie_precos: serie,
      demanda_por_destino: [
        { destino: "Europa", toneladas: 420 },
        { destino: "Estados Unidos", toneladas: 310 },
        { destino: "Reino Unido", toneladas: 180 },
        { destino: "Mercado interno", toneladas: 260 },
      ],
    },
    logistica: {
      tempo_medio_dias: 14,
      frete_medio_kg: 1.35,
      carga_transito_t: 96,
      entregas_no_prazo_pct: 92,
      frete_por_modal: [
        { modal: "Rodoviário", custo_kg: 0.45 },
        { modal: "Marítimo", custo_kg: 0.9 },
        { modal: "Aéreo", custo_kg: 3.8 },
      ],
      embarques: [
        { destino: "Roterdã (Europa)", modal: "Marítimo", carga_t: 28, previsao: isoDia(6), status: "Em trânsito" },
        { destino: "Filadélfia (EUA)", modal: "Marítimo", carga_t: 24, previsao: isoDia(3), status: "Atrasado" },
        { destino: "Londres (Reino Unido)", modal: "Aéreo", carga_t: 6, previsao: isoDia(1), status: "Em trânsito" },
        { destino: "São Paulo (Brasil)", modal: "Rodoviário", carga_t: 38, previsao: isoDia(-2), status: "Entregue" },
        { destino: "Roterdã (Europa)", modal: "Marítimo", carga_t: 30, previsao: isoDia(-9), status: "Entregue" },
      ],
    },
  };
}

// Devolve mercado, logística e a origem de cada parte, para os selos
async function carregarDados() {
  const exemplo = gerarExemplo();
  let mercado = null;
  let origemMercado = "exemplo";

  if (!USAR_DADOS_EXEMPLO) {
    try {
      const resposta = await apiFetch(ENDPOINT_MERCADO);
      if (resposta) {
        mercado = resposta;
        // Simulado no back: rótulo "Dados simulados". Quando vier de fonte real: "Dados da API"
        origemMercado = resposta.origem === "simulado" ? "dados_simulados" : "api";
      }
    } catch (e) {
      console.warn("API de mercado indisponível, usando dados de exemplo:", e.message);
    }
  }

  if (!mercado) {
    mercado = exemplo.mercado;
    origemMercado = "exemplo";
  }

  return {
    mercado,
    logistica: exemplo.logistica,
    origem: { mercado: origemMercado, logistica: "exemplo" },
  };
}

// ---------- Formatação ----------
const moeda = (n) => Number(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const inteiro = (n) => Math.round(Number(n)).toLocaleString("pt-BR");
const dataCurta = (iso) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });

const CORES = { roxo: "#7c3aed", laranja: "#fb923c", verde: "#16a34a", rosa: "#ec4899" };

function criarGrafico(id, config) {
  if (graficos[id]) graficos[id].destroy();
  graficos[id] = new Chart($(id), config);
}

const eixos = (horizontal) => ({
  x: { grid: { display: horizontal }, border: { display: false } },
  y: { grid: { display: !horizontal, color: "rgba(0,0,0,0.05)" }, border: { display: false } },
});

// ---------- Mercado ----------
function desenharMercado(m) {
  const serie = m.serie_precos || [];
  const precos = serie.map((p) => Number(p.preco));
  const medio = precos.length ? precos.reduce((a, b) => a + b, 0) / precos.length : null;

  $("m-preco").textContent = m.preco_atual != null ? moeda(m.preco_atual) : "--";

  const v = Number(m.variacao_pct);
  const varEl = $("m-var");
  if (Number.isFinite(v)) {
    varEl.textContent = `${v >= 0 ? "▲" : "▼"} ${Math.abs(v).toLocaleString("pt-BR")}% no dia`;
    varEl.className = `tag ${v >= 0 ? "ok" : "warn"}`;
  } else {
    varEl.textContent = "--";
  }

  $("m-medio").textContent = medio != null ? moeda(medio) : "--";
  $("m-faixa").textContent = precos.length
    ? `mín. ${moeda(Math.min(...precos))} · máx. ${moeda(Math.max(...precos))}`
    : "--";

  const demanda = Number(m.demanda_indice);
  $("m-demanda").textContent = Number.isFinite(demanda) ? `${inteiro(demanda)} / 100` : "--";
  requestAnimationFrame(() => ($("m-barra").style.width = `${Number.isFinite(demanda) ? demanda : 0}%`));

  const destinos = [...(m.demanda_por_destino || [])].sort((a, b) => b.toneladas - a.toneladas);
  const total = destinos.reduce((s, d) => s + Number(d.toneladas), 0);
  if (destinos.length) {
    $("m-destino").textContent = destinos[0].destino;
    $("m-destino-t").textContent = `${inteiro(destinos[0].toneladas)} t (${Math.round((destinos[0].toneladas / total) * 100)}% da demanda)`;
  }

  desenharPreco(serie, periodoMercado);

  criarGrafico("g-demanda", {
    type: "bar",
    data: {
      labels: destinos.map((d) => d.destino),
      datasets: [{ data: destinos.map((d) => d.toneladas), backgroundColor: [CORES.roxo, CORES.rosa, CORES.laranja, CORES.verde], borderRadius: 8 }],
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => `${inteiro(c.parsed.x)} t` } } },
      scales: eixos(true),
    },
  });
}

function desenharPreco(serie, dias) {
  const recorte = serie.slice(-dias);
  criarGrafico("g-preco", {
    type: "line",
    data: {
      labels: recorte.map((p) => dataCurta(p.data)),
      datasets: [{
        label: "Preço (R$/kg)",
        data: recorte.map((p) => Number(p.preco)),
        borderColor: CORES.roxo,
        backgroundColor: "rgba(124,58,237,0.12)",
        fill: true, tension: 0.4, pointRadius: 0, borderWidth: 2.5,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => moeda(c.parsed.y) } } },
      scales: { x: { ...eixos(false).x, ticks: { maxTicksLimit: 8 } }, y: eixos(false).y },
    },
  });
}

// ---------- Logística ----------
const CLASSE_STATUS = { "Entregue": "ok", "Em trânsito": "inf", "Atrasado": "bad" };

function desenharLogistica(l) {
  $("l-tempo").textContent = l.tempo_medio_dias != null ? `${inteiro(l.tempo_medio_dias)} dias` : "--";
  $("l-frete").textContent = l.frete_medio_kg != null ? moeda(l.frete_medio_kg) : "--";
  $("l-transito").textContent = l.carga_transito_t != null ? `${inteiro(l.carga_transito_t)} t` : "--";

  const embarques = l.embarques || [];
  const emTransito = embarques.filter((e) => e.status === "Em trânsito").length;
  $("l-embarques").textContent = `${emTransito} embarque${emTransito === 1 ? "" : "s"} a caminho`;

  const prazo = Number(l.entregas_no_prazo_pct);
  $("l-prazo").textContent = Number.isFinite(prazo) ? `${inteiro(prazo)}%` : "--";
  requestAnimationFrame(() => ($("l-barra").style.width = `${Number.isFinite(prazo) ? prazo : 0}%`));

  if (!embarques.length) {
    UI.vazio($("l-linhas"), "Nenhum embarque registrado.");
  } else {
    $("l-linhas").innerHTML = embarques.map((e) => `
      <tr>
        <td>${UI.esc(e.destino)}</td>
        <td>${UI.esc(e.modal)}</td>
        <td>${inteiro(e.carga_t)} t</td>
        <td>${dataCurta(e.previsao)}</td>
        <td><span class="tag ${CLASSE_STATUS[e.status] || "inf"}">${UI.esc(e.status)}</span></td>
      </tr>`).join("");
  }

  const modais = l.frete_por_modal || [];
  criarGrafico("g-frete", {
    type: "bar",
    data: {
      labels: modais.map((m) => m.modal),
      datasets: [{ data: modais.map((m) => m.custo_kg), backgroundColor: [CORES.verde, CORES.roxo, CORES.laranja], borderRadius: 8 }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => `${moeda(c.parsed.y)}/kg` } } },
      scales: eixos(false),
    },
  });
}

// ---------- Atualização ----------
function marcarHora() {
  const hora = new Date().toLocaleTimeString("pt-BR");
  $("atualizado-em").textContent = falhou
    ? `Falha ao atualizar às ${hora}. Mostrando os últimos dados.`
    : `Atualizado às ${hora}`;
}

async function atualizarTudo() {
  if (atualizando) return;
  atualizando = true;
  const botao = $("btn-atualizar");
  botao.disabled = true;
  botao.classList.add("girando");

  try {
    const { mercado, logistica, origem } = await carregarDados();
    falhou = false;
    dadosMercado = mercado;
    $("selo-fonte").innerHTML = `
      <span class="rot">Mercado</span> ${UI.selo(origem.mercado)}
      <span class="rot">Logística</span> ${UI.selo(origem.logistica)}`;
    desenharMercado(mercado);
    desenharLogistica(logistica);
  } catch (e) {
    falhou = true;
  }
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

// Troca de período do gráfico de preço: redesenha com os dados já recebidos
document.querySelectorAll("#periodo button").forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll("#periodo button").forEach((x) => x.classList.remove("on"));
    b.classList.add("on");
    periodoMercado = Number(b.dataset.d);
    if (dadosMercado) desenharPreco(dadosMercado.serie_precos || [], periodoMercado);
  };
});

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

// Início
UI.carregando($("l-linhas"), "Carregando embarques...");
atualizarTudo();
iniciarAuto();