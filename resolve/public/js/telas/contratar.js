// Fluxo do cliente: categoria -> local -> profissionais -> detalhes -> confirmação.
import { html, useEffect, useState } from '../../vendor/preact-htm.js';
import { CATEGORIAS, RAIOS_KM, nomeCategoria, iconeCategoria } from '../categorias.js';
import { Topo, Passos, Carregando, ir, useApp, useMontado } from '../componentes.js';
import { Mapa, obterGPS } from '../mapa.js';
import { get, post } from '../api.js';
import { ler, gravar } from '../armazenamento.js';
import {
  fmtMoeda,
  fmtDistancia,
  fmtDuracao,
  fmtHora,
  fmtDataHora,
  fmtDia,
  lerMoeda,
  centavosParaTexto,
  fusoDoAparelho,
  dataISO,
  uuid,
} from '../util.js';

// Rascunho do pedido: sobrevive à troca de passo e à volta pelo botão do celular.
export const rascunho = {
  categoria: null,
  local: null,
  endereco: '',
  bairro: '',
  referencia: '',
  raio: 5,
  escolha: null, // 'auto' ou { profissional_id, nome, servico }
  listados: [],
  modo: 'imediato',
  data: null,
  inicio: null,
  precoMax: '',
  encaminhar: true,
  observacoes: '',
  chave: uuid(),
};

function carregarUltimoLocal() {
  const u = ler('ultimo_local');
  if (u && !rascunho.local) Object.assign(rascunho, u);
}

// Novo pedido a partir de um anterior (botão "buscar novamente").
export function prepararNovaBusca(p) {
  Object.assign(rascunho, {
    categoria: p.categoria,
    local: { lat: p.lat, lng: p.lng },
    endereco: p.endereco || rascunho.endereco,
    bairro: p.bairro || rascunho.bairro,
    referencia: p.referencia || '',
    raio: p.raio_km || rascunho.raio,
    escolha: null,
    modo: 'imediato',
    inicio: null,
    observacoes: p.observacoes || '',
    precoMax: p.preco_max_centavos ? centavosParaTexto(p.preco_max_centavos) : '',
    chave: uuid(),
  });
}

export function TelaContratar({ passo }) {
  carregarUltimoLocal();
  if (passo === 'local' && rascunho.categoria) return html`<${PassoLocal} />`;
  if (passo === 'profissionais' && rascunho.categoria && rascunho.local) return html`<${PassoProfissionais} />`;
  if (passo === 'detalhes' && rascunho.escolha) return html`<${PassoDetalhes} />`;
  if (passo === 'confirmar' && rascunho.escolha && rascunho.precoMax) return html`<${PassoConfirmar} />`;
  return html`<${PassoCategoria} />`;
}

function PassoCategoria() {
  const app = useApp();
  const ativo = (app.estado?.pedidos || []).find((p) => ['buscando', 'aceito', 'a_caminho', 'chegou', 'em_andamento'].includes(p.status));
  return html`<div>
    <${Topo} />
    <main class="conteudo">
      ${ativo
        ? html`<button class="faixa ativo cartao" onClick=${() => ir(`pedido/${ativo.id}`)}>
            <span>Você tem um pedido em andamento: ${nomeCategoria(ativo.categoria)}</span><span>›</span>
          </button>`
        : null}
      <h1>Do que você precisa?</h1>
      <p class="suave">Escolha a categoria do serviço.</p>
      <div class="grade-categorias">
        ${CATEGORIAS.map(
          (c) => html`<button
            class="categoria"
            data-categoria=${c.id}
            onClick=${() => {
              rascunho.categoria = c.id;
              rascunho.escolha = null;
              ir('contratar/local');
            }}
          >
            <span class="ic" aria-hidden="true">${c.icone}</span>
            <span class="forte">${c.nome}</span>
          </button>`,
        )}
      </div>
    </main>
  </div>`;
}

function PassoLocal() {
  const app = useApp();
  const [local, setLocal] = useState(rascunho.local);
  const [foco, setFoco] = useState(null);
  const [endereco, setEndereco] = useState(rascunho.endereco);
  const [bairro, setBairro] = useState(rascunho.bairro);
  const [referencia, setReferencia] = useState(rascunho.referencia);
  const [raio, setRaio] = useState(rascunho.raio);
  const [gps, setGps] = useState({ carregando: false, erro: '' });

  async function usarGPS() {
    setGps({ carregando: true, erro: '' });
    try {
      const p = await obterGPS();
      setLocal({ lat: p.lat, lng: p.lng });
      setFoco({ lat: p.lat, lng: p.lng, t: Date.now() });
      setGps({ carregando: false, erro: '' });
    } catch (e) {
      setGps({ carregando: false, erro: e.message });
    }
  }

  const pronto = local && endereco.trim().length >= 5 && bairro.trim().length >= 2;

  function continuar() {
    Object.assign(rascunho, { local, endereco: endereco.trim(), bairro: bairro.trim(), referencia: referencia.trim(), raio, escolha: null });
    gravar('ultimo_local', { local, endereco: rascunho.endereco, bairro: rascunho.bairro, referencia: rascunho.referencia, raio });
    ir('contratar/profissionais');
  }

  return html`<div>
    <${Topo} titulo=${nomeCategoria(rascunho.categoria)} voltar="contratar" />
    <main class="conteudo">
      <${Passos} total=${4} atual=${1} />
      <h2>Onde será o atendimento?</h2>
      <p class="suave">Use o GPS ou toque no mapa. Arraste o pino para ajustar.</p>
      <${Mapa} marcador=${local} aoEscolher=${setLocal} foco=${foco} raioKm=${local ? raio : null} />
      <div class="acoes" style="margin-top:0;margin-bottom:12px">
        <button class="botao secundario" onClick=${usarGPS} disabled=${gps.carregando}>
          ${gps.carregando ? 'Localizando…' : '📍 Usar minha localização'}
        </button>
      </div>
      ${gps.erro ? html`<div class="aviso erro">${gps.erro}</div>` : null}
      ${!local ? html`<div class="aviso info">Marque o ponto no mapa para continuar.</div>` : null}

      <div class="campo">
        <label for="endereco">Endereço (rua e número)</label>
        <input id="endereco" autocomplete="street-address" value=${endereco} onInput=${(e) => setEndereco(e.target.value)} maxlength="200" />
      </div>
      <div class="duas-colunas">
        <div class="campo">
          <label for="bairro">Bairro</label>
          <input id="bairro" value=${bairro} onInput=${(e) => setBairro(e.target.value)} maxlength="80" />
        </div>
        <div class="campo">
          <label for="referencia">Complemento</label>
          <input id="referencia" value=${referencia} onInput=${(e) => setReferencia(e.target.value)} maxlength="200" placeholder="Apto, referência" />
        </div>
      </div>
      <p class="ajuda" style="margin-top:-6px;margin-bottom:14px">
        Antes do aceite, o profissional vê só o bairro e a distância. Endereço e complemento aparecem depois que ele aceitar.
      </p>

      <div class="rotulo" style="margin-bottom:8px">Buscar profissionais em um raio de</div>
      <div class="chips" style="margin-bottom:16px">
        ${RAIOS_KM.map(
          (r) => html`<button class=${`chip${raio === r ? ' ativo' : ''}`} onClick=${() => setRaio(r)} data-raio=${r}>${r} km</button>`,
        )}
      </div>
      <button class="botao bloco" disabled=${!pronto} onClick=${continuar}>Ver profissionais disponíveis</button>
      ${!app.conectado ? html`<p class="ajuda" style="margin-top:8px">Sem conexão: a busca volta a funcionar quando a internet voltar.</p>` : null}
    </main>
  </div>`;
}

const prazoResposta = (app) => app.eu?.config?.oferta_segundos || 60;

function PassoProfissionais() {
  const app = useApp();
  const montado = useMontado();
  const [estado, setEstado] = useState({ carregando: true, erro: '', lista: [] });

  async function buscar() {
    setEstado((s) => ({ ...s, carregando: true, erro: '' }));
    try {
      const q = new URLSearchParams({
        categoria: rascunho.categoria,
        lat: rascunho.local.lat,
        lng: rascunho.local.lng,
        raio: rascunho.raio,
      });
      const r = await get(`/api/profissionais?${q}`);
      if (!montado.current) return;
      rascunho.listados = r.profissionais;
      setEstado({ carregando: false, erro: '', lista: r.profissionais });
    } catch (e) {
      if (montado.current) setEstado({ carregando: false, erro: e.message, lista: [] });
    }
  }

  useEffect(() => {
    buscar();
  }, []);

  function escolher(escolha) {
    rascunho.escolha = escolha;
    const lista = estado.lista;
    if (escolha === 'auto') {
      rascunho.encaminhar = true;
      const maior = lista.reduce((m, p) => Math.max(m, p.servico.preco_inicial_centavos), 0);
      rascunho.precoMax = maior ? centavosParaTexto(maior) : rascunho.precoMax;
    } else {
      rascunho.precoMax = centavosParaTexto(escolha.servico.preco_inicial_centavos);
    }
    ir('contratar/detalhes');
  }

  return html`<div>
    <${Topo} titulo=${nomeCategoria(rascunho.categoria)} voltar="contratar/local" />
    <main class="conteudo">
      <${Passos} total=${4} atual=${2} />
      <div class="linha entre">
        <h2 style="margin:0">Profissionais disponíveis</h2>
        <button class="botao contorno pequeno" onClick=${buscar} disabled=${estado.carregando || !app.conectado}>Atualizar</button>
      </div>
      <p class="suave">Online agora, em até ${rascunho.raio} km (distância em linha reta).</p>
      <${Mapa} marcador=${rascunho.local} extras=${estado.lista} raioKm=${rascunho.raio} baixo=${true} />
      ${estado.carregando ? html`<${Carregando} texto="Buscando profissionais…" />` : null}
      ${estado.erro ? html`<div class="aviso erro">${estado.erro}</div>` : null}
      ${!estado.carregando && !estado.erro && !estado.lista.length
        ? html`<div class="cartao vazio">
            <p class="forte">Nenhum profissional online neste raio agora.</p>
            <p>Amplie o raio ou tente de novo em alguns minutos. O agendamento também depende de profissional online para confirmar em até ${prazoResposta(app)} segundos.</p>
            <button class="botao secundario" onClick=${() => ir('contratar/local')}>Ampliar o raio</button>
          </div>`
        : null}
      ${estado.lista.length
        ? html`<div class="cartao clicavel destaque" onClick=${() => escolher('auto')} data-testid="busca-automatica">
              <div class="linha">
                <div class="cresce">
                  <div class="forte">⚡ Busca automática</div>
                  <div class="suave pequeno">
                    O mais próximo recebe primeiro. Se recusar ou não responder em ${prazoResposta(app)} s, o pedido segue para o próximo, dentro do
                    preço e do raio que você definir.
                  </div>
                </div>
                <span>›</span>
              </div>
            </div>
            ${estado.lista.map(
              (p) => html`<div class="cartao clicavel" onClick=${() => escolher(p)} data-testid="profissional">
                <div class="linha topo-a">
                  <div class="cresce coluna">
                    <span class="forte">${p.nome}</span>
                    <span class="suave pequeno">${p.servico.titulo}</span>
                    <span class="suave pequeno">a ${fmtDistancia(p.distancia_m)} · duração prevista ${fmtDuracao(p.servico.duracao_min)}</span>
                  </div>
                  <div class="coluna" style="text-align:right">
                    <span class="suave pequeno">a partir de</span>
                    <span class="preco">${fmtMoeda(p.servico.preco_inicial_centavos)}</span>
                  </div>
                </div>
              </div>`,
            )}`
        : null}
    </main>
  </div>`;
}

function proximosDias(n) {
  const lista = [];
  const hoje = new Date();
  for (let i = 0; i < n; i++) {
    const d = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + i, 12);
    lista.push({ iso: dataISO(d.getTime()), ms: d.getTime(), rotulo: i === 0 ? 'Hoje' : i === 1 ? 'Amanhã' : fmtDia(d.getTime()) });
  }
  return lista;
}

function PassoDetalhes() {
  const app = useApp();
  const montado = useMontado();
  const escolhido = rascunho.escolha !== 'auto' ? rascunho.escolha : null;
  const [modo, setModo] = useState(rascunho.modo);
  const [data, setData] = useState(rascunho.data || dataISO(Date.now()));
  const [inicio, setInicio] = useState(rascunho.inicio);
  const [horarios, setHorarios] = useState({ carregando: false, erro: '', lista: [] });
  const [precoMax, setPrecoMax] = useState(rascunho.precoMax);
  const [encaminhar, setEncaminhar] = useState(escolhido ? rascunho.encaminhar : true);
  const [observacoes, setObservacoes] = useState(rascunho.observacoes);
  const dias = proximosDias(14);

  useEffect(() => {
    if (modo !== 'agendado') return;
    let cancelado = false;
    (async () => {
      setHorarios({ carregando: true, erro: '', lista: [] });
      try {
        const q = new URLSearchParams({
          categoria: rascunho.categoria,
          lat: rascunho.local.lat,
          lng: rascunho.local.lng,
          raio: rascunho.raio,
          data,
          fuso: fusoDoAparelho(),
        });
        if (escolhido) {
          q.set('profissional', escolhido.profissional_id);
          q.set('servico', escolhido.servico.id);
        }
        const r = await get(`/api/horarios?${q}`);
        if (!cancelado && montado.current) setHorarios({ carregando: false, erro: '', lista: r.horarios });
      } catch (e) {
        if (!cancelado && montado.current) setHorarios({ carregando: false, erro: e.message, lista: [] });
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [modo, data]);

  const preco = lerMoeda(precoMax);
  const pronto = preco !== null && (modo === 'imediato' || inicio);

  function continuar() {
    Object.assign(rascunho, { modo, data, inicio: modo === 'agendado' ? inicio : null, precoMax, encaminhar, observacoes: observacoes.trim() });
    ir('contratar/confirmar');
  }

  return html`<div>
    <${Topo} titulo="Detalhes do pedido" voltar="contratar/profissionais" />
    <main class="conteudo">
      <${Passos} total=${4} atual=${3} />
      <div class="cartao">
        <div class="suave pequeno">${escolhido ? 'Profissional escolhido' : 'Busca automática'}</div>
        <div class="forte">${escolhido ? `${escolhido.nome} · ${escolhido.servico.titulo}` : `${nomeCategoria(rascunho.categoria)} em até ${rascunho.raio} km`}</div>
        ${escolhido
          ? html`<div class="suave pequeno">a partir de ${fmtMoeda(escolhido.servico.preco_inicial_centavos)} · ${fmtDuracao(escolhido.servico.duracao_min)}</div>`
          : null}
      </div>

      <div class="rotulo" style="margin-bottom:8px">Quando?</div>
      <div class="segmentos">
        <button class=${modo === 'imediato' ? 'ativo' : ''} onClick=${() => setModo('imediato')}>Agora</button>
        <button class=${modo === 'agendado' ? 'ativo' : ''} onClick=${() => setModo('agendado')} data-testid="modo-agendado">Agendar</button>
      </div>

      ${modo === 'agendado'
        ? html`<div class="cartao">
            <div class="chips" style="flex-wrap:nowrap;overflow-x:auto;padding-bottom:6px;margin-bottom:10px">
              ${dias.map(
                (d) => html`<button
                  class=${`chip${data === d.iso ? ' ativo' : ''}`}
                  style="white-space:nowrap"
                  onClick=${() => {
                    setData(d.iso);
                    setInicio(null);
                  }}
                >
                  ${d.rotulo}
                </button>`,
              )}
            </div>
            ${horarios.carregando ? html`<${Carregando} texto="Consultando a agenda…" />` : null}
            ${horarios.erro ? html`<div class="aviso erro">${horarios.erro}</div>` : null}
            ${!horarios.carregando && !horarios.erro && !horarios.lista.length
              ? html`<p class="suave">Nenhum horário livre neste dia${escolhido ? ' para esse profissional' : ''}.</p>`
              : null}
            <div class="grade-horarios">
              ${horarios.lista.map(
                (h) => html`<button class=${`chip${inicio === h.inicio ? ' ativo' : ''}`} onClick=${() => setInicio(h.inicio)} data-testid="horario">
                  ${fmtHora(h.inicio)}
                </button>`,
              )}
            </div>
          </div>`
        : null}

      <div class="campo">
        <label for="preco-max">Preço inicial máximo para encaminhamento (R$)</label>
        <input id="preco-max" inputmode="decimal" value=${precoMax} onInput=${(e) => setPrecoMax(e.target.value)} placeholder="0,00" />
        <span class="ajuda">O pedido só segue para profissionais com preço inicial até esse valor. O preço final é combinado com o profissional.</span>
      </div>

      ${escolhido
        ? html`<label class="marcar">
            <input type="checkbox" checked=${encaminhar} onChange=${(e) => setEncaminhar(e.target.checked)} />
            <span>Se ${escolhido.nome} recusar ou não responder em ${prazoResposta(app)} s, encaminhar ao próximo profissional disponível (até ${app.eu?.config?.max_tentativas || 5} tentativas).</span>
          </label>`
        : html`<p class="ajuda" style="margin-bottom:14px">A busca automática tenta até ${app.eu?.config?.max_tentativas || 5} profissionais.</p>`}

      <div class="campo">
        <label for="obs">Descreva o serviço</label>
        <textarea id="obs" maxlength="500" value=${observacoes} onInput=${(e) => setObservacoes(e.target.value)} placeholder="Ex.: tomada da cozinha sem energia"></textarea>
        <span class="ajuda">Aparece para o profissional antes do aceite. Não escreva endereço nem telefone aqui.</span>
      </div>
      <button class="botao bloco" disabled=${!pronto} onClick=${continuar}>Revisar pedido</button>
    </main>
  </div>`;
}

function PassoConfirmar() {
  const app = useApp();
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const escolhido = rascunho.escolha !== 'auto' ? rascunho.escolha : null;
  const preco = lerMoeda(rascunho.precoMax);

  async function solicitar() {
    setEnviando(true);
    setErro('');
    try {
      const corpo = {
        chave: rascunho.chave,
        categoria: rascunho.categoria,
        modo: rascunho.modo,
        inicio_agendado: rascunho.modo === 'agendado' ? rascunho.inicio : undefined,
        lat: rascunho.local.lat,
        lng: rascunho.local.lng,
        endereco: rascunho.endereco,
        bairro: rascunho.bairro,
        referencia: rascunho.referencia,
        observacoes: rascunho.observacoes,
        raio_km: rascunho.raio,
        preco_max_centavos: preco,
        encaminhar: escolhido ? rascunho.encaminhar : true,
        profissional_id: escolhido ? escolhido.profissional_id : undefined,
        servico_id: escolhido ? escolhido.servico.id : undefined,
      };
      const r = await post('/api/pedidos', corpo);
      rascunho.chave = uuid();
      rascunho.escolha = null;
      app.atualizarEstado();
      ir(`pedido/${r.pedido.id}`);
    } catch (e) {
      if (e.codigo === 'busca_em_andamento' && e.extra.pedido_id) {
        app.avisar(e.message, 'erro');
        ir(`pedido/${e.extra.pedido_id}`);
        return;
      }
      setErro(e.message);
      setEnviando(false);
    }
  }

  return html`<div>
    <${Topo} titulo="Confirmar pedido" voltar="contratar/detalhes" />
    <main class="conteudo">
      <${Passos} total=${4} atual=${4} />
      <div class="cartao">
        <div class="linha">
          <span style="font-size:1.8rem" aria-hidden="true">${iconeCategoria(rascunho.categoria)}</span>
          <div class="cresce">
            <div class="forte">${nomeCategoria(rascunho.categoria)}</div>
            <div class="suave pequeno">${escolhido ? `${escolhido.nome} · ${escolhido.servico.titulo}` : 'Busca automática'}</div>
          </div>
        </div>
        <dl class="resumo">
          <dt>Local</dt>
          <dd>${rascunho.endereco}${rascunho.referencia ? `, ${rascunho.referencia}` : ''} · ${rascunho.bairro}</dd>
          <dt>Quando</dt>
          <dd>${rascunho.modo === 'agendado' ? fmtDataHora(rascunho.inicio) : 'Agora'}</dd>
          ${escolhido
            ? html`<dt>Preço inicial e duração prevista</dt>
                <dd>a partir de ${fmtMoeda(escolhido.servico.preco_inicial_centavos)} · ${fmtDuracao(escolhido.servico.duracao_min)}</dd>`
            : null}
          <dt>Encaminhamento</dt>
          <dd>
            ${escolhido && !rascunho.encaminhar
              ? 'Somente para o profissional escolhido'
              : `Até ${app.eu?.config?.max_tentativas || 5} profissionais, raio de ${rascunho.raio} km, preço inicial até ${fmtMoeda(preco)}`}
          </dd>
          ${rascunho.observacoes ? html`<dt>Descrição</dt><dd>${rascunho.observacoes}</dd>` : null}
        </dl>
      </div>
      <div class="aviso info">
        O Resolve não cobra nem intermedeia pagamento. O valor exibido é o preço inicial; o pagamento é combinado diretamente com o profissional.
      </div>
      ${erro ? html`<div class="aviso erro">${erro}</div>` : null}
      ${!app.conectado ? html`<div class="aviso erro">Sem conexão. Novas contratações ficam bloqueadas até a internet voltar.</div>` : null}
      <button class="botao bloco" disabled=${enviando || !app.conectado} onClick=${solicitar} data-testid="solicitar">
        ${enviando ? 'Enviando…' : 'Solicitar'}
      </button>
    </main>
  </div>`;
}
