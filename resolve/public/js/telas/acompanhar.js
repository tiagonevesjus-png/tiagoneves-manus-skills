// Acompanhamento de um pedido (cliente ou profissional), atualizado a cada 5 s.
import { html, useEffect, useState, useRef } from '../../vendor/preact-htm.js';
import { nomeCategoria, iconeCategoria } from '../categorias.js';
import { Topo, SeloStatus, Carregando, ir, useApp, useRestante, useMontado } from '../componentes.js';
import { get, post } from '../api.js';
import { ler, gravar } from '../armazenamento.js';
import { prepararNovaBusca } from './contratar.js';
import {
  fmtMoeda,
  fmtDuracao,
  fmtDataHora,
  fmtHora,
  fmtTelefone,
  linkWhatsApp,
  linkLigar,
  linkMapa,
  ATIVOS,
} from '../util.js';

const ETAPAS = [
  { id: 'aceito', cliente: 'Aceito pelo profissional', pro: 'Você aceitou' },
  { id: 'a_caminho', cliente: 'Profissional a caminho', pro: 'A caminho' },
  { id: 'chegou', cliente: 'Profissional chegou', pro: 'Chegou ao local' },
  { id: 'em_andamento', cliente: 'Atendimento em andamento', pro: 'Atendimento iniciado' },
  { id: 'concluido', cliente: 'Atendimento concluído', pro: 'Concluído' },
];

const PROXIMA = {
  aceito: { etapa: 'a_caminho', rotulo: 'Estou a caminho' },
  a_caminho: { etapa: 'chegou', rotulo: 'Cheguei ao local' },
  chegou: { etapa: 'em_andamento', rotulo: 'Iniciar atendimento' },
  em_andamento: { etapa: 'concluido', rotulo: 'Concluir atendimento' },
};

const TERMINAIS = ['concluido', 'cancelado', 'sem_profissional'];

export function TelaAcompanhar({ id }) {
  const app = useApp();
  const montado = useMontado();
  const cacheChave = `pedido_${id}`;
  const [dados, setDados] = useState(() => ler(cacheChave));
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const emCurso = useRef(false);

  async function carregar() {
    if (emCurso.current) return;
    emCurso.current = true;
    try {
      const r = await get(`/api/pedidos/${id}`);
      if (!montado.current) return;
      setDados(r);
      setErro('');
      gravar(cacheChave, r);
    } catch (e) {
      if (montado.current && e.codigo !== 'sem_conexao') setErro(e.message);
    } finally {
      emCurso.current = false;
    }
  }

  useEffect(() => {
    carregar();
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (dados && TERMINAIS.includes(dados.pedido.status)) return;
      carregar();
    }, app.eu?.config?.poll_ms || 5000);
    return () => clearInterval(t);
  }, [id, dados ? dados.pedido.status : null]);

  // Mudanças vindas da consulta geral de estado também atualizam esta tela.
  const doEstado = [...(app.estado?.pedidos || []), ...(app.estado?.atendimentos || [])].find((p) => p.id === id);
  useEffect(() => {
    if (doEstado && dados && doEstado.status !== dados.pedido.status) carregar();
  }, [doEstado ? doEstado.status : null]);

  async function acao(caminho, corpo, mensagemOk) {
    setOcupado(true);
    try {
      const r = await post(caminho, corpo);
      setDados(r);
      gravar(cacheChave, r);
      if (mensagemOk) app.avisar(mensagemOk, 'ok');
      app.atualizarEstado();
    } catch (e) {
      app.avisar(e.message, 'erro');
      carregar();
    } finally {
      setOcupado(false);
    }
  }

  function cancelar() {
    const motivo = window.prompt('Cancelar este pedido? Se quiser, informe o motivo:', '');
    if (motivo === null) return;
    acao(`/api/pedidos/${id}/cancelar`, { motivo: motivo.slice(0, 200) }, 'Pedido cancelado.');
  }

  if (!dados) {
    return html`<div>
      <${Topo} titulo="Pedido" voltar="pedidos" />
      <main class="conteudo">${erro ? html`<div class="aviso erro">${erro}</div>` : html`<${Carregando} />`}</main>
    </div>`;
  }

  const p = dados.pedido;
  const ehPro = p.papel === 'profissional';
  return html`<div>
    <${Topo} titulo=${nomeCategoria(p.categoria)} voltar=${ehPro ? 'trabalhar' : 'pedidos'} />
    <main class="conteudo">
      ${erro ? html`<div class="aviso erro">${erro}</div>` : null}
      ${ehPro ? html`<${VisaoProfissional} p=${p} ocupado=${ocupado} acao=${acao} cancelar=${cancelar} />` : html`<${VisaoCliente} p=${p} ocupado=${ocupado} cancelar=${cancelar} />`}
      <${LinhaDoTempo} p=${p} eventos=${dados.eventos} ehPro=${ehPro} />
    </main>
  </div>`;
}

function Heroi({ ic, titulo, children }) {
  return html`<div class="cartao heroi">
    ${ic === 'giro' ? html`<div class="giro"></div>` : html`<div class="ic" aria-hidden="true">${ic}</div>`}
    <h2 data-testid="status-titulo">${titulo}</h2>
    ${children}
  </div>`;
}

function VisaoCliente({ p, ocupado, cancelar }) {
  const app = useApp();
  const restante = useRestante(p.oferta_expira_em, app.deslocamento);
  const total = (app.eu?.config?.oferta_segundos || 60) * 1000;
  const podeCancelar = ['buscando', 'aceito', 'a_caminho', 'chegou'].includes(p.status);

  let heroi;
  if (p.status === 'buscando') {
    heroi = html`<${Heroi} ic="giro" titulo="Procurando profissional">
      <p class="suave">Tentativa ${Math.max(1, p.tentativas)} de ${p.max_tentativas}. Cada profissional tem até ${Math.round(total / 1000)} s para responder.</p>
      ${p.oferta_expira_em
        ? html`<div class="barra"><div style=${`width:${Math.min(100, (restante / total) * 100)}%`}></div></div>
            <div class="suave pequeno">${Math.ceil(restante / 1000)} s para a resposta</div>`
        : null}
    </${Heroi}>`;
  } else if (p.status === 'sem_profissional') {
    heroi = html`<${Heroi} ic="😕" titulo="Nenhum profissional aceitou">
      <p class="suave">
        ${p.escolheu_profissional && !p.encaminhar
          ? 'O profissional escolhido não aceitou ou não estava disponível.'
          : 'Ninguém disponível aceitou dentro do raio e do preço definidos.'}
      </p>
      <button class="botao bloco" onClick=${() => { prepararNovaBusca(p); ir('contratar/local'); }}>Buscar novamente</button>
    </${Heroi}>`;
  } else if (p.status === 'cancelado') {
    heroi = html`<${Heroi} ic="✖️" titulo=${p.cancelado_por === 'profissional' ? 'Cancelado pelo profissional' : 'Pedido cancelado'}>
      ${p.motivo_cancelamento ? html`<p class="suave">Motivo: ${p.motivo_cancelamento}</p>` : null}
      <button class="botao bloco secundario" onClick=${() => { prepararNovaBusca(p); ir('contratar/local'); }}>Buscar novamente</button>
    </${Heroi}>`;
  } else if (p.status === 'concluido') {
    heroi = html`<${Heroi} ic="✅" titulo="Atendimento concluído"><p class="suave">${fmtDataHora(p.concluido_em)}</p></${Heroi}>`;
  } else {
    const titulos = { aceito: 'Pedido aceito', a_caminho: 'Profissional a caminho', chegou: 'O profissional chegou', em_andamento: 'Atendimento em andamento' };
    heroi = html`<${Heroi} ic=${p.status === 'chegou' ? '📍' : p.status === 'em_andamento' ? '🛠️' : '🚗'} titulo=${titulos[p.status]}>
      ${p.modo === 'agendado' && p.status === 'aceito' ? html`<p class="suave">Agendado para ${fmtDataHora(p.inicio_agendado)}</p>` : null}
    </${Heroi}>`;
  }

  return html`<div>
    ${heroi}
    ${p.profissional
      ? html`<div class="cartao">
          <div class="linha entre">
            <div class="coluna">
              <span class="suave pequeno">Profissional</span>
              <span class="forte">${p.profissional.nome}</span>
              ${p.servico ? html`<span class="suave pequeno">${p.servico.titulo}</span>` : null}
            </div>
            ${p.servico
              ? html`<div class="coluna" style="text-align:right">
                  <span class="suave pequeno">a partir de</span>
                  <span class="preco">${fmtMoeda(p.servico.preco_inicial_centavos)}</span>
                  <span class="suave pequeno">${fmtDuracao(p.servico.duracao_min)}</span>
                </div>`
              : null}
          </div>
          ${p.profissional.telefone
            ? html`<div class="acoes">
                <a class="botao secundario" href=${linkLigar(p.profissional.telefone)}>Ligar</a>
                <a class="botao secundario" href=${linkWhatsApp(p.profissional.telefone)} target="_blank" rel="noopener">WhatsApp</a>
              </div>
              <p class="ajuda" style="margin-top:8px">${fmtTelefone(p.profissional.telefone)} · visível enquanto o atendimento estiver ativo.</p>`
            : null}
        </div>`
      : null}
    <div class="cartao">
      <div class="suave pequeno">Local</div>
      <div>${p.endereco}${p.referencia ? `, ${p.referencia}` : ''}</div>
      <div class="suave pequeno">${p.bairro}</div>
      ${p.modo === 'agendado' ? html`<div class="separador"></div><div class="suave pequeno">Agendado para</div><div>${fmtDataHora(p.inicio_agendado)}</div>` : null}
    </div>
    ${podeCancelar
      ? html`<button class="botao bloco perigo-texto" disabled=${ocupado || !app.conectado} onClick=${cancelar} data-testid="cancelar">
          ${p.status === 'buscando' ? 'Cancelar busca' : 'Cancelar pedido'}
        </button>`
      : null}
  </div>`;
}

function VisaoProfissional({ p, ocupado, acao, cancelar }) {
  const app = useApp();
  const ativo = ATIVOS.includes(p.status);
  const proxima = PROXIMA[p.status];
  const podeCancelar = ['aceito', 'a_caminho', 'chegou'].includes(p.status);
  return html`<div>
    <div class="cartao heroi">
      <div class="ic" aria-hidden="true">${iconeCategoria(p.categoria)}</div>
      <h2>${p.servico ? p.servico.titulo : nomeCategoria(p.categoria)}</h2>
      <${SeloStatus} status=${p.status} />
      ${p.modo === 'agendado' ? html`<p class="suave" style="margin-top:8px">Agendado para ${fmtDataHora(p.inicio_agendado)}</p>` : null}
    </div>
    <div class="cartao">
      <div class="suave pequeno">Cliente</div>
      <div class="forte">${p.cliente.nome}</div>
      ${p.cliente.telefone
        ? html`<div class="acoes">
            <a class="botao secundario" href=${linkLigar(p.cliente.telefone)}>Ligar</a>
            <a class="botao secundario" href=${linkWhatsApp(p.cliente.telefone)} target="_blank" rel="noopener">WhatsApp</a>
          </div>`
        : null}
      <div class="separador"></div>
      <div class="suave pequeno">Endereço</div>
      ${ativo
        ? html`<div data-testid="endereco-completo">${p.endereco}${p.referencia ? `, ${p.referencia}` : ''}</div>
            <div class="suave pequeno">${p.bairro}</div>
            <a class="botao contorno pequeno" style="margin-top:8px" href=${linkMapa(p.lat, p.lng)} target="_blank" rel="noopener">Abrir no mapa</a>`
        : html`<div>${p.bairro}</div><div class="ajuda">Endereço e telefone ficam visíveis apenas durante o atendimento.</div>`}
      ${p.observacoes ? html`<div class="separador"></div><div class="suave pequeno">Descrição</div><div>${p.observacoes}</div>` : null}
      ${p.servico ? html`<div class="separador"></div><div class="suave pequeno">Preço inicial</div><div class="preco">${fmtMoeda(p.servico.preco_inicial_centavos)}</div>` : null}
    </div>
    ${proxima
      ? html`<button class="botao bloco" disabled=${ocupado || !app.conectado} onClick=${() => acao(`/api/pedidos/${p.id}/etapa`, { etapa: proxima.etapa })} data-testid="proxima-etapa">
          ${proxima.rotulo}
        </button>`
      : null}
    ${podeCancelar
      ? html`<button class="botao bloco perigo-texto" style="margin-top:10px" disabled=${ocupado || !app.conectado} onClick=${cancelar}>Cancelar atendimento</button>`
      : null}
    ${!app.conectado && ativo ? html`<p class="ajuda" style="margin-top:8px">Sem conexão: as etapas voltam a ser atualizadas quando a internet voltar.</p>` : null}
  </div>`;
}

const TEXTO_EVENTO = {
  criado: 'Pedido criado',
  oferta_enviada: 'Enviado a um profissional',
  oferta_recusada: 'Profissional recusou',
  oferta_expirada: 'Sem resposta no prazo',
  sem_profissional: 'Busca encerrada',
  aceito: 'Aceito',
  a_caminho: 'A caminho',
  chegou: 'Chegou ao local',
  em_andamento: 'Atendimento iniciado',
  concluido: 'Atendimento concluído',
  cancelado: 'Cancelado',
};

function LinhaDoTempo({ p, eventos, ehPro }) {
  const idx = ETAPAS.findIndex((e) => e.id === p.status);
  const ativoOuConcluido = idx >= 0;
  return html`<div class="cartao">
    <h3>Andamento</h3>
    ${ativoOuConcluido
      ? html`<ul class="tempo">
          ${ETAPAS.map((e, i) => {
            const quando = p[`${e.id}_em`];
            const classe = i < idx || (i === idx && e.id === 'concluido') ? 'feito' : i === idx ? 'feito atual' : '';
            return html`<li class=${classe}>
              <span class="marco"></span>
              <div class="cresce">${ehPro ? e.pro : e.cliente}</div>
              <span class="suave pequeno">${quando ? fmtHora(quando) : ''}</span>
            </li>`;
          })}
        </ul>`
      : null}
    <details style="margin-top:10px">
      <summary class="suave pequeno">Histórico completo</summary>
      <ul class="tempo" style="margin-top:8px">
        ${eventos.map(
          (e) => html`<li class="feito">
            <span class="marco"></span>
            <div class="cresce">${TEXTO_EVENTO[e.tipo] || e.tipo}${e.detalhe ? html`<div class="suave pequeno">${e.detalhe}</div>` : null}</div>
            <span class="suave pequeno">${fmtHora(e.criado_em)}</span>
          </li>`,
        )}
      </ul>
    </details>
  </div>`;
}
