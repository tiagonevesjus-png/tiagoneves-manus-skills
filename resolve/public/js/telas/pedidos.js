// Histórico vinculado à conta e, separado, os pedidos fictícios de demonstração.
import { html, useEffect, useState } from '../../vendor/preact-htm.js';
import { nomeCategoria, iconeCategoria, CATEGORIAS } from '../categorias.js';
import { Topo, SeloStatus, Carregando, ir, useApp, useMontado } from '../componentes.js';
import { get } from '../api.js';
import { ler, gravar } from '../armazenamento.js';
import { fmtMoeda, fmtDataHora, fmtDistancia, uuid } from '../util.js';

export function TelaPedidos({ aba = 'cliente' }) {
  const app = useApp();
  const montado = useMontado();
  const [hist, setHist] = useState(() => ler('historico'));
  const [erro, setErro] = useState('');
  const [offlineCache, setOfflineCache] = useState(false);

  async function carregar() {
    try {
      const r = await get('/api/historico');
      if (!montado.current) return;
      setHist(r);
      setErro('');
      setOfflineCache(false);
      gravar('historico', r);
    } catch (e) {
      if (!montado.current) return;
      if (e.codigo === 'sem_conexao') setOfflineCache(true);
      else setErro(e.message);
    }
  }

  useEffect(() => {
    if (aba !== 'demo') carregar();
  }, [aba, app.estado ? JSON.stringify((app.estado.pedidos || []).map((p) => p.status)) : '']);

  const trocar = (a) => ir(a === 'cliente' ? 'pedidos' : `pedidos/${a}`);
  return html`<div>
    <${Topo} titulo="Pedidos" />
    <main class="conteudo">
      <div class="segmentos" role="tablist">
        <button class=${aba === 'cliente' ? 'ativo' : ''} onClick=${() => trocar('cliente')}>Contratei</button>
        <button class=${aba === 'profissional' ? 'ativo' : ''} onClick=${() => trocar('profissional')}>Atendi</button>
        <button class=${aba === 'demo' ? 'ativo' : ''} onClick=${() => trocar('demo')} data-testid="aba-demo">Demonstração</button>
      </div>
      ${offlineCache ? html`<div class="aviso">Sem conexão: mostrando a última cópia salva neste aparelho.</div>` : null}
      ${erro ? html`<div class="aviso erro">${erro}</div>` : null}
      ${aba === 'demo' ? html`<${Demonstracao} />` : null}
      ${aba !== 'demo' && !hist ? html`<${Carregando} />` : null}
      ${aba === 'cliente' && hist ? html`<${ListaPedidos} lista=${hist.como_cliente} vazio="Você ainda não contratou nenhum serviço." />` : null}
      ${aba === 'profissional' && hist
        ? html`<${ListaPedidos} lista=${hist.como_profissional} vazio="Nenhum atendimento aceito ainda." />
            ${hist.ofertas_recebidas.length
              ? html`<h3 style="margin-top:18px">Chamados recebidos</h3>
                  ${hist.ofertas_recebidas.map(
                    (o) => html`<div class="cartao" data-testid="oferta-historico">
                      <div class="linha entre">
                        <div class="coluna">
                          <span class="forte">${iconeCategoria(o.categoria)} ${o.servico_titulo}</span>
                          <span class="suave pequeno">${o.bairro} · ${fmtDistancia(o.distancia_m)} · ${fmtDataHora(o.criada_em)}</span>
                        </div>
                        <${SeloStatus} status=${o.status} oferta=${true} />
                      </div>
                    </div>`,
                  )}`
              : null}`
        : null}
    </main>
  </div>`;
}

function ListaPedidos({ lista, vazio }) {
  if (!lista.length) return html`<div class="vazio">${vazio}</div>`;
  return lista.map(
    (p) => html`<div class="cartao clicavel" onClick=${() => ir(`pedido/${p.id}`)} data-testid="pedido-historico">
      <div class="linha entre topo-a">
        <div class="coluna">
          <span class="forte">${iconeCategoria(p.categoria)} ${p.servico?.titulo || nomeCategoria(p.categoria)}</span>
          <span class="suave pequeno">
            ${p.modo === 'agendado' ? `Agendado: ${fmtDataHora(p.inicio_agendado)}` : `Pedido em ${fmtDataHora(p.criado_em)}`}
          </span>
          <span class="suave pequeno">${p.papel === 'profissional' ? `Cliente: ${p.cliente.nome}` : p.profissional ? `Profissional: ${p.profissional.nome}` : p.bairro}</span>
        </div>
        <div class="coluna" style="align-items:flex-end">
          <${SeloStatus} status=${p.status} />
          ${p.servico ? html`<span class="preco pequeno">${fmtMoeda(p.servico.preco_inicial_centavos)}</span>` : null}
        </div>
      </div>
    </div>`,
  );
}

// Pedidos fictícios: ficam somente neste aparelho, nunca são enviados ao servidor
// e não se misturam com os pedidos compartilhados entre as contas.
const EXEMPLOS = [
  { categoria: 'eletricista', titulo: 'Troca de disjuntor', status: 'concluido', preco: 12000, dias: 12 },
  { categoria: 'limpeza', titulo: 'Faxina completa', status: 'cancelado', preco: 18000, dias: 7 },
  { categoria: 'encanador', titulo: 'Vazamento na pia', status: 'concluido', preco: 9000, dias: 3 },
];

function lerDemo() {
  let lista = ler('demo_pedidos');
  if (!lista) {
    lista = EXEMPLOS.map((e) => ({ id: uuid(), ...e, criado_em: Date.now() - e.dias * 86400000 }));
    gravar('demo_pedidos', lista);
  }
  return lista;
}

function Demonstracao() {
  const [lista, setLista] = useState(lerDemo);
  function salvar(l) {
    setLista(l);
    gravar('demo_pedidos', l);
  }
  function criar() {
    const c = CATEGORIAS[Math.floor(Math.random() * CATEGORIAS.length)];
    salvar([{ id: uuid(), categoria: c.id, titulo: `Exemplo de ${c.nome.toLowerCase()}`, status: 'concluido', preco: 5000 + Math.round(Math.random() * 20) * 500, criado_em: Date.now() }, ...lista]);
  }
  return html`<div>
    <div class="aviso info">
      Pedidos fictícios para apresentar o aplicativo. Ficam só neste aparelho, não são enviados a ninguém e não aparecem no histórico real.
    </div>
    ${lista.map(
      (p) => html`<div class="cartao" data-testid="pedido-demo">
        <div class="linha entre">
          <div class="coluna">
            <span class="forte">${iconeCategoria(p.categoria)} ${p.titulo}</span>
            <span class="suave pequeno">${fmtDataHora(p.criado_em)} · ${fmtMoeda(p.preco)}</span>
          </div>
          <div class="coluna" style="align-items:flex-end;gap:6px">
            <span class="selo-status ficticio">Fictício</span>
            <${SeloStatus} status=${p.status} />
          </div>
        </div>
      </div>`,
    )}
    ${!lista.length ? html`<div class="vazio">Nenhum pedido fictício.</div>` : null}
    <div class="acoes">
      <button class="botao secundario" onClick=${criar}>Criar exemplo</button>
      <button class="botao contorno" onClick=${() => salvar([])}>Apagar exemplos</button>
    </div>
  </div>`;
}
