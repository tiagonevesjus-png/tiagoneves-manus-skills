// Área do profissional: online/offline, localização, atendimentos, serviços e agenda.
import { html, useEffect, useState, useRef } from '../../vendor/preact-htm.js';
import { CATEGORIAS, nomeCategoria, iconeCategoria } from '../categorias.js';
import { Topo, SeloStatus, Carregando, ir, useApp, useMontado } from '../componentes.js';
import { Mapa, obterGPS } from '../mapa.js';
import { get, post, put, del } from '../api.js';
import { ler, gravar } from '../armazenamento.js';
import { liberarSom } from '../oferta.js';
import {
  fmtMoeda,
  fmtDuracao,
  fmtDataHora,
  fmtHora,
  lerMoeda,
  centavosParaTexto,
  fusoDoAparelho,
  minutosParaHora,
  horaParaMinutos,
  ATIVOS,
} from '../util.js';

function usePainel() {
  const montado = useMontado();
  const [painel, setPainel] = useState(() => ler('painel_pro'));
  const [erro, setErro] = useState('');
  async function carregar() {
    try {
      const r = await get('/api/profissional');
      if (!montado.current) return;
      setPainel(r);
      setErro('');
      gravar('painel_pro', r);
    } catch (e) {
      if (montado.current && e.codigo !== 'sem_conexao') setErro(e.message);
    }
  }
  useEffect(() => {
    carregar();
  }, []);
  return { painel, erro, carregar };
}

// Mantém a tela acesa enquanto o profissional está online (quando o aparelho permite).
function useTelaAcesa(ligado) {
  const trava = useRef(null);
  useEffect(() => {
    let cancelado = false;
    async function pedir() {
      try {
        if (ligado && 'wakeLock' in navigator && document.visibilityState === 'visible') {
          trava.current = await navigator.wakeLock.request('screen');
        }
      } catch {
        /* sem suporte ou negado */
      }
    }
    if (ligado) pedir();
    const vis = () => {
      if (!cancelado && ligado && document.visibilityState === 'visible') pedir();
    };
    document.addEventListener('visibilitychange', vis);
    return () => {
      cancelado = true;
      document.removeEventListener('visibilitychange', vis);
      if (trava.current) trava.current.release().catch(() => {});
      trava.current = null;
    };
  }, [ligado]);
}

export function TelaTrabalhar({ sub }) {
  if (sub === 'servicos') return html`<${TelaServicos} />`;
  if (sub === 'agenda') return html`<${TelaAgenda} />`;
  return html`<${PainelPro} />`;
}

function PainelPro() {
  const app = useApp();
  const { painel, erro, carregar } = usePainel();
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState('');
  const [mapaAberto, setMapaAberto] = useState(false);
  const pro = app.estado?.profissional || painel?.profissional || app.eu?.profissional;
  useTelaAcesa(!!pro?.online);

  async function ativarPerfil() {
    setOcupado(true);
    try {
      await put('/api/profissional', { ativo: true, fuso: fusoDoAparelho() });
      await Promise.all([carregar(), app.carregarEu(), app.atualizarEstado()]);
    } catch (e) {
      app.avisar(e.message, 'erro');
    } finally {
      setOcupado(false);
    }
  }

  async function alternarOnline() {
    liberarSom();
    setOcupado(true);
    setMsg('');
    try {
      if (pro?.online) {
        await post('/api/profissional/online', { online: false });
        app.avisar('Você está offline e não recebe novos chamados.');
      } else {
        let local = {};
        try {
          const g = await obterGPS();
          local = { lat: g.lat, lng: g.lng };
        } catch (e) {
          if (pro?.lat === null || pro?.lat === undefined) throw e;
          setMsg(`${e.message} Usando a última localização salva.`);
        }
        await post('/api/profissional/online', { online: true, ...local });
        app.avisar('Você está online. Mantenha o Resolve aberto para receber chamados.', 'ok');
      }
      await Promise.all([app.atualizarEstado(), carregar()]);
    } catch (e) {
      setMsg(e.message);
    } finally {
      setOcupado(false);
    }
  }

  async function salvarLocal(p) {
    try {
      await put('/api/profissional', { lat: p.lat, lng: p.lng });
      setMapaAberto(false);
      app.avisar('Localização atualizada.', 'ok');
      await Promise.all([app.atualizarEstado(), carregar()]);
    } catch (e) {
      app.avisar(e.message, 'erro');
    }
  }

  if (!pro || !pro.ativo) {
    return html`<div>
      <${Topo} titulo="Trabalhar" />
      <main class="conteudo">
        <div class="cartao heroi">
          <div class="ic" aria-hidden="true">🧰</div>
          <h2>Ofereça seus serviços</h2>
          <p class="suave">Cadastre serviços, preços, duração e horários. Fique online para receber chamados de clientes próximos.</p>
          <button class="botao bloco" disabled=${ocupado || !app.conectado} onClick=${ativarPerfil} data-testid="ativar-profissional">
            Ativar perfil profissional
          </button>
        </div>
      </main>
    </div>`;
  }

  const servicos = painel?.servicos || [];
  const disp = painel?.disponibilidade || [];
  const atendimentos = (app.estado?.atendimentos || []).filter((a) => ATIVOS.includes(a.status));
  const agendados = (painel?.agenda || []).filter((a) => a.modo === 'agendado' && !atendimentos.some((x) => x.id === a.id));
  const pendencias = [];
  if (!app.eu?.usuario?.nome || !app.eu?.usuario?.telefone) pendencias.push({ texto: 'Preencher nome e telefone', ir: 'perfil' });
  if (!servicos.length) pendencias.push({ texto: 'Cadastrar ao menos um serviço', ir: 'trabalhar/servicos' });
  if (!disp.length) pendencias.push({ texto: 'Definir horários para agendamento', ir: 'trabalhar/agenda' });

  let statusTexto = 'Offline: você não recebe chamados.';
  if (pro.online && pro.recebendo) statusTexto = 'Online: recebendo chamados. Mantenha o app aberto.';
  else if (pro.online) statusTexto = 'Online, aguardando sinal do aplicativo…';

  return html`<div>
    <${Topo} titulo="Trabalhar" />
    <main class="conteudo">
      ${erro ? html`<div class="aviso erro">${erro}</div>` : null}
      <div class=${`cartao${pro.online ? ' destaque' : ''}`}>
        <div class="interruptor">
          <div class="coluna">
            <span class="forte" data-testid="status-online">${pro.online ? 'Online' : 'Offline'}</span>
            <span class="suave pequeno">${statusTexto}</span>
          </div>
          <button
            class=${pro.online ? 'ligado' : ''}
            aria-label=${pro.online ? 'Ficar offline' : 'Ficar online'}
            aria-pressed=${pro.online ? 'true' : 'false'}
            disabled=${ocupado || !app.conectado}
            onClick=${alternarOnline}
            data-testid="alternar-online"
          ></button>
        </div>
        ${msg ? html`<div class="aviso" style="margin-top:12px;margin-bottom:0">${msg}</div>` : null}
        ${pro.online
          ? html`<p class="ajuda" style="margin-top:10px;margin-bottom:0">
              Com o app fechado ou em segundo plano você deixa de receber chamados em até ${app.eu?.config?.sinal_segundos || 30} s.
              Depois de alguns minutos sem o app aberto, o status volta para offline.
            </p>`
          : null}
        <div class="separador"></div>
        <div class="linha entre">
          <span class="suave pequeno">
            ${pro.lat !== null && pro.lat !== undefined ? 'Localização definida para receber chamados.' : 'Localização ainda não definida.'}
          </span>
          <button class="botao contorno pequeno" onClick=${() => setMapaAberto(!mapaAberto)}>${mapaAberto ? 'Fechar mapa' : 'Ajustar no mapa'}</button>
        </div>
        ${mapaAberto ? html`<${EscolherLocal} inicial=${pro.lat !== null && pro.lat !== undefined ? { lat: pro.lat, lng: pro.lng } : null} salvar=${salvarLocal} />` : null}
      </div>

      ${pendencias.length
        ? html`<div class="cartao">
            <h3>Antes de começar</h3>
            <ul class="lista-verif">
              ${pendencias.map((p) => html`<li><a href=${`#/${p.ir}`}>☐ ${p.texto}</a></li>`)}
            </ul>
          </div>`
        : null}

      ${atendimentos.length
        ? html`<h2>Atendimentos ativos</h2>
            ${atendimentos.map(
              (a) => html`<div class="cartao clicavel destaque" onClick=${() => ir(`pedido/${a.id}`)} data-testid="atendimento-ativo">
                <div class="linha entre">
                  <div class="coluna">
                    <span class="forte">${iconeCategoria(a.categoria)} ${a.servico?.titulo || nomeCategoria(a.categoria)}</span>
                    <span class="suave pequeno">${a.cliente.nome} · ${a.bairro}</span>
                    <span class="suave pequeno">${a.modo === 'agendado' ? fmtDataHora(a.inicio_agendado) : `Aceito às ${fmtHora(a.aceito_em)}`}</span>
                  </div>
                  <${SeloStatus} status=${a.status} />
                </div>
              </div>`,
            )}`
        : null}

      ${agendados.length
        ? html`<h2>Próximos agendamentos</h2>
            ${agendados.map(
              (a) => html`<div class="cartao clicavel" onClick=${() => ir(`pedido/${a.id}`)}>
                <div class="linha entre">
                  <div class="coluna">
                    <span class="forte">${fmtDataHora(a.inicio_agendado)}</span>
                    <span class="suave pequeno">${a.servico?.titulo || nomeCategoria(a.categoria)} · ${a.bairro}</span>
                  </div>
                  <${SeloStatus} status=${a.status} />
                </div>
              </div>`,
            )}`
        : null}

      <div class="cartao clicavel" onClick=${() => ir('trabalhar/servicos')}>
        <div class="linha entre">
          <div class="coluna">
            <span class="forte">Meus serviços</span>
            <span class="suave pequeno">${servicos.length ? `${servicos.length} cadastrado(s)` : 'Nenhum serviço cadastrado'}</span>
          </div>
          <span>›</span>
        </div>
      </div>
      <div class="cartao clicavel" onClick=${() => ir('trabalhar/agenda')}>
        <div class="linha entre">
          <div class="coluna">
            <span class="forte">Minha agenda</span>
            <span class="suave pequeno">${disp.length ? 'Horários semanais definidos' : 'Sem horários para agendamento'}</span>
          </div>
          <span>›</span>
        </div>
      </div>
    </main>
  </div>`;
}

function EscolherLocal({ inicial, salvar }) {
  const [p, setP] = useState(inicial);
  const [foco, setFoco] = useState(null);
  const [erro, setErro] = useState('');
  async function gps() {
    try {
      const g = await obterGPS();
      setP({ lat: g.lat, lng: g.lng });
      setFoco({ lat: g.lat, lng: g.lng, t: Date.now() });
    } catch (e) {
      setErro(e.message);
    }
  }
  return html`<div style="margin-top:12px">
    <${Mapa} marcador=${p} aoEscolher=${setP} foco=${foco} />
    ${erro ? html`<div class="aviso erro">${erro}</div>` : null}
    <div class="acoes">
      <button class="botao secundario" onClick=${gps}>📍 GPS</button>
      <button class="botao" disabled=${!p} onClick=${() => salvar(p)}>Salvar ponto</button>
    </div>
    <p class="ajuda" style="margin-top:8px">Clientes veem só a distância e uma posição aproximada (cerca de 1 km).</p>
  </div>`;
}

const DURACOES = [15, 30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 480];

function TelaServicos() {
  const app = useApp();
  const { painel, erro, carregar } = usePainel();
  const [editando, setEditando] = useState(null);
  const servicos = painel?.servicos || [];

  async function remover(s) {
    if (!window.confirm(`Remover "${s.titulo}"?`)) return;
    try {
      await del(`/api/servicos/${s.id}`);
      app.avisar('Serviço removido.');
      carregar();
    } catch (e) {
      app.avisar(e.message, 'erro');
    }
  }

  if (editando) {
    return html`<${FormServico}
      servico=${editando === 'novo' ? null : editando}
      fechar=${(salvo) => {
        setEditando(null);
        if (salvo) carregar();
      }}
    />`;
  }

  return html`<div>
    <${Topo} titulo="Meus serviços" voltar="trabalhar" />
    <main class="conteudo">
      ${erro ? html`<div class="aviso erro">${erro}</div>` : null}
      ${!painel ? html`<${Carregando} />` : null}
      ${painel && !servicos.length ? html`<div class="vazio">Nenhum serviço cadastrado ainda.</div>` : null}
      ${servicos.map(
        (s) => html`<div class="cartao" data-testid="servico">
          <div class="linha entre topo-a">
            <div class="coluna">
              <span class="forte">${s.titulo}</span>
              <span class="suave pequeno">${iconeCategoria(s.categoria)} ${nomeCategoria(s.categoria)} · ${fmtDuracao(s.duracao_min)}</span>
              ${s.descricao ? html`<span class="suave pequeno">${s.descricao}</span>` : null}
            </div>
            <span class="preco">${fmtMoeda(s.preco_inicial_centavos)}</span>
          </div>
          <div class="acoes">
            <button class="botao contorno pequeno" onClick=${() => setEditando(s)}>Editar</button>
            <button class="botao perigo-texto pequeno" onClick=${() => remover(s)}>Remover</button>
          </div>
        </div>`,
      )}
      <button class="botao bloco" disabled=${!app.conectado} onClick=${() => setEditando('novo')} data-testid="novo-servico">+ Novo serviço</button>
    </main>
  </div>`;
}

function FormServico({ servico, fechar }) {
  const app = useApp();
  const [categoria, setCategoria] = useState(servico?.categoria || CATEGORIAS[0].id);
  const [titulo, setTitulo] = useState(servico?.titulo || '');
  const [preco, setPreco] = useState(servico ? centavosParaTexto(servico.preco_inicial_centavos) : '');
  const [duracao, setDuracao] = useState(servico?.duracao_min || 60);
  const [descricao, setDescricao] = useState(servico?.descricao || '');
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  async function salvar(e) {
    e.preventDefault();
    const centavos = lerMoeda(preco);
    if (centavos === null) {
      setErro('Informe o preço inicial.');
      return;
    }
    setSalvando(true);
    setErro('');
    const corpo = { categoria, titulo, preco_inicial_centavos: centavos, duracao_min: Number(duracao), descricao };
    try {
      if (servico) await put(`/api/servicos/${servico.id}`, corpo);
      else await post('/api/servicos', corpo);
      app.avisar('Serviço salvo.', 'ok');
      fechar(true);
    } catch (err) {
      setErro(err.message);
      setSalvando(false);
    }
  }

  return html`<div>
    <${Topo} titulo=${servico ? 'Editar serviço' : 'Novo serviço'} voltar=${() => fechar(false)} />
    <main class="conteudo">
      <form onSubmit=${salvar}>
        <div class="campo">
          <label for="s-cat">Categoria</label>
          <select id="s-cat" value=${categoria} onChange=${(e) => setCategoria(e.target.value)}>
            ${CATEGORIAS.map((c) => html`<option value=${c.id}>${c.nome}</option>`)}
          </select>
        </div>
        <div class="campo">
          <label for="s-titulo">Nome do serviço</label>
          <input id="s-titulo" value=${titulo} onInput=${(e) => setTitulo(e.target.value)} maxlength="80" placeholder="Ex.: Troca de tomada" required />
        </div>
        <div class="duas-colunas">
          <div class="campo">
            <label for="s-preco">Preço inicial (R$)</label>
            <input id="s-preco" inputmode="decimal" value=${preco} onInput=${(e) => setPreco(e.target.value)} placeholder="0,00" required />
          </div>
          <div class="campo">
            <label for="s-dur">Duração prevista</label>
            <select id="s-dur" value=${duracao} onChange=${(e) => setDuracao(Number(e.target.value))}>
              ${DURACOES.map((d) => html`<option value=${d}>${fmtDuracao(d)}</option>`)}
            </select>
          </div>
        </div>
        <div class="campo">
          <label for="s-desc">Descrição (opcional)</label>
          <textarea id="s-desc" maxlength="300" value=${descricao} onInput=${(e) => setDescricao(e.target.value)}></textarea>
        </div>
        <p class="ajuda">A duração reserva o horário na agenda e evita dois atendimentos ao mesmo tempo.</p>
        ${erro ? html`<div class="aviso erro">${erro}</div>` : null}
        <button class="botao bloco" type="submit" disabled=${salvando || !app.conectado} data-testid="salvar-servico">
          ${salvando ? 'Salvando…' : 'Salvar'}
        </button>
      </form>
    </main>
  </div>`;
}

const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const INTERVALOS = [0, 15, 30, 45, 60, 90, 120];

function TelaAgenda() {
  const app = useApp();
  const { painel, erro, carregar } = usePainel();
  const [dias, setDias] = useState(null);
  const [intervalo, setIntervalo] = useState(30);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (!painel || dias) return;
    const porDia = DIAS.map((_, d) => {
      const i = (painel.disponibilidade || []).find((x) => x.dia_semana === d);
      return i ? { ativo: true, inicio: minutosParaHora(i.inicio_min), fim: minutosParaHora(i.fim_min) } : { ativo: false, inicio: '08:00', fim: '18:00' };
    });
    setDias(porDia);
    setIntervalo(painel.profissional?.intervalo_min ?? 30);
  }, [painel]);

  function mudar(d, campo, valor) {
    setDias(dias.map((x, i) => (i === d ? { ...x, [campo]: valor } : x)));
  }

  async function salvar() {
    setMsg('');
    const intervalos = [];
    for (let d = 0; d < 7; d++) {
      const x = dias[d];
      if (!x.ativo) continue;
      const a = horaParaMinutos(x.inicio);
      let b = horaParaMinutos(x.fim);
      if (b === 0) b = 1440;
      if (a === null || b === null || b <= a) {
        setMsg(`${DIAS[d]}: o horário final precisa ser depois do inicial.`);
        return;
      }
      intervalos.push({ dia_semana: d, inicio_min: a, fim_min: b });
    }
    setSalvando(true);
    try {
      await put('/api/disponibilidade', { intervalos, intervalo_min: Number(intervalo), fuso: fusoDoAparelho() });
      app.avisar('Agenda salva.', 'ok');
      carregar();
    } catch (e) {
      setMsg(e.message);
    } finally {
      setSalvando(false);
    }
  }

  return html`<div>
    <${Topo} titulo="Minha agenda" voltar="trabalhar" />
    <main class="conteudo">
      ${erro ? html`<div class="aviso erro">${erro}</div>` : null}
      ${!dias
        ? html`<${Carregando} />`
        : html`<div class="cartao">
              <p class="suave">Horários em que você aceita atendimentos agendados (fuso ${fusoDoAparelho()}).</p>
              ${dias.map(
                (x, d) => html`<div class="dia-agenda">
                  <label class="marcar" style="margin:0">
                    <input type="checkbox" checked=${x.ativo} onChange=${(e) => mudar(d, 'ativo', e.target.checked)} />
                    <span>${DIAS[d].slice(0, 3)}</span>
                  </label>
                  <input type="time" value=${x.inicio} disabled=${!x.ativo} onInput=${(e) => mudar(d, 'inicio', e.target.value)} aria-label=${`${DIAS[d]} início`} />
                  <input type="time" value=${x.fim} disabled=${!x.ativo} onInput=${(e) => mudar(d, 'fim', e.target.value)} aria-label=${`${DIAS[d]} fim`} />
                </div>`,
              )}
            </div>
            <div class="campo">
              <label for="intervalo">Intervalo entre atendimentos</label>
              <select id="intervalo" value=${intervalo} onChange=${(e) => setIntervalo(Number(e.target.value))}>
                ${INTERVALOS.map((m) => html`<option value=${m}>${m ? fmtDuracao(m) : 'Sem intervalo'}</option>`)}
              </select>
              <span class="ajuda">Tempo reservado depois de cada atendimento para deslocamento.</span>
            </div>
            ${msg ? html`<div class="aviso erro">${msg}</div>` : null}
            <button class="botao bloco" disabled=${salvando || !app.conectado} onClick=${salvar} data-testid="salvar-agenda">
              ${salvando ? 'Salvando…' : 'Salvar agenda'}
            </button>`}
    </main>
  </div>`;
}
