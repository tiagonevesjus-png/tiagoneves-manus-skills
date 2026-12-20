import { html, render, useEffect, useState, useRef, useCallback } from '../vendor/preact-htm.js';
import { Ctx, Toasts, Topo, ir } from './componentes.js';
import { get, post } from './api.js';
import { definirConta, lembrarConta, ultimaConta, ler, gravar } from './armazenamento.js';
import { ModalOferta, liberarSom, alertar } from './oferta.js';
import { TelaContratar } from './telas/contratar.js';
import { TelaAcompanhar } from './telas/acompanhar.js';
import { TelaTrabalhar } from './telas/trabalhar.js';
import { TelaPedidos } from './telas/pedidos.js';
import { TelaPerfil, FormPerfil } from './telas/perfil.js';
import { STATUS } from './util.js';

const VERSAO = '3.0.0';

function lerRota() {
  return location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
}

// Atualização do service worker: avisa quando há versão nova esperando.
let registroSW = null;
function registrarSW(aoAtualizar) {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker
    .register('/sw.js')
    .then((reg) => {
      registroSW = reg;
      if (reg.waiting && navigator.serviceWorker.controller) aoAtualizar();
      reg.addEventListener('updatefound', () => {
        const novo = reg.installing;
        if (!novo) return;
        novo.addEventListener('statechange', () => {
          if (novo.state === 'installed' && navigator.serviceWorker.controller) aoAtualizar();
        });
      });
    })
    .catch(() => {});
  // Recarrega só quando a pessoa pediu a atualização (não na primeira instalação).
  let recarregando = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!atualizacaoPedida || recarregando) return;
    recarregando = true;
    location.reload();
  });
}

let atualizacaoPedida = false;
function aplicarAtualizacao() {
  atualizacaoPedida = true;
  if (registroSW && registroSW.waiting) registroSW.waiting.postMessage('pular-espera');
  else location.reload();
}

function mensagemMudanca(p) {
  if (p.status === 'aceito') return [p.profissional ? `Pedido aceito por ${p.profissional.nome.replace(/\.$/, '')}.` : 'Pedido aceito.', 'ok'];
  if (p.status === 'a_caminho') return ['O profissional está a caminho.', 'ok'];
  if (p.status === 'chegou') return ['O profissional chegou.', 'ok'];
  if (p.status === 'em_andamento') return ['Atendimento iniciado.', ''];
  if (p.status === 'concluido') return ['Atendimento concluído.', 'ok'];
  if (p.status === 'sem_profissional') return ['Nenhum profissional aceitou o pedido.', 'erro'];
  if (p.status === 'cancelado') return [p.cancelado_por === 'profissional' ? 'O profissional cancelou o atendimento.' : 'Pedido cancelado.', 'erro'];
  return [STATUS[p.status] || p.status, ''];
}

function App() {
  const [rota, setRota] = useState(lerRota());
  const [eu, setEu] = useState(null);
  const [estado, setEstado] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [conectado, setConectado] = useState(navigator.onLine);
  const [sessao, setSessao] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [atualizacao, setAtualizacao] = useState(false);
  const [deslocamento, setDeslocamento] = useState(0);
  const [ofertasFechadas, setOfertasFechadas] = useState([]);
  const [modoDev, setModoDev] = useState(['localhost', '127.0.0.1'].includes(location.hostname));
  const estadoRef = useRef(null);
  const consultando = useRef(false);

  const avisar = useCallback((texto, tipo = '') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t.slice(-2), { id, texto, tipo }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);

  const carregarEu = useCallback(async () => {
    const r = await get('/api/eu');
    definirConta(r.usuario.email);
    lembrarConta(r.usuario.email);
    gravar('eu', r);
    setEu(r);
    setSessao(null);
    return r;
  }, []);

  const atualizarEstado = useCallback(async () => {
    if (consultando.current) return;
    consultando.current = true;
    const enviado = Date.now();
    try {
      const r = await get('/api/estado');
      const recebido = Date.now();
      setDeslocamento(r.agora - Math.round((enviado + recebido) / 2));
      const anterior = estadoRef.current;
      if (anterior) {
        for (const p of r.pedidos) {
          const a = anterior.pedidos.find((x) => x.id === p.id);
          if (a && a.status !== p.status) {
            const [texto, tipo] = mensagemMudanca(p);
            avisar(texto, tipo);
            if (p.status === 'aceito' || p.status === 'chegou') alertar();
          }
        }
        for (const p of r.atendimentos) {
          const a = anterior.atendimentos.find((x) => x.id === p.id);
          if (a && a.status !== p.status && p.status === 'cancelado' && p.cancelado_por === 'cliente') {
            avisar('O cliente cancelou o atendimento.', 'erro');
            alertar();
          }
        }
      }
      if (r.online_expirou) avisar('Você ficou um tempo sem o app aberto e passou para offline.', 'erro');
      estadoRef.current = r;
      setEstado(r);
      gravar('estado', r);
    } catch {
      /* conexão e sessão são tratadas pelos eventos da API */
    } finally {
      consultando.current = false;
    }
  }, [avisar]);

  // Rotas, conexão e sessão
  useEffect(() => {
    const h = () => {
      setRota(lerRota());
      window.scrollTo(0, 0);
    };
    const on = () => setConectado(true);
    const off = () => setConectado(false);
    const con = (e) => setConectado(!!e.detail);
    const ses = (e) => setSessao(e.detail);
    const toque = () => liberarSom();
    window.addEventListener('hashchange', h);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    window.addEventListener('resolve:conexao', con);
    window.addEventListener('resolve:sessao', ses);
    window.addEventListener('pointerdown', toque, { once: true });
    registrarSW(() => setAtualizacao(true));
    return () => {
      window.removeEventListener('hashchange', h);
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      window.removeEventListener('resolve:conexao', con);
      window.removeEventListener('resolve:sessao', ses);
    };
  }, []);

  // Início: mostra a cópia local na hora e confirma com o servidor.
  useEffect(() => {
    (async () => {
      const conta = ultimaConta();
      if (conta) {
        definirConta(conta);
        const euLocal = ler('eu');
        const estadoLocal = ler('estado');
        if (euLocal) setEu(euLocal);
        if (estadoLocal) {
          setEstado(estadoLocal);
          estadoRef.current = estadoLocal;
        }
      }
      try {
        await carregarEu();
      } catch (e) {
        if (e.codigo === 'login_dev') setModoDev(true);
      } finally {
        setCarregando(false);
      }
    })();
  }, []);

  // Consulta a cada 5 s com o app aberto e visível. Pausa em segundo plano.
  useEffect(() => {
    if (!eu || sessao) return undefined;
    const tick = () => {
      if (document.visibilityState !== 'visible') return;
      atualizarEstado();
    };
    tick();
    const id = setInterval(tick, eu.config?.poll_ms || 5000);
    const vis = () => document.visibilityState === 'visible' && tick();
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('online', tick);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', vis);
      window.removeEventListener('online', tick);
    };
  }, [eu ? eu.usuario.id : null, sessao]);

  const ctx = {
    eu,
    estado,
    conectado,
    deslocamento,
    modoDev,
    versao: VERSAO,
    avisar,
    carregarEu,
    atualizarEstado,
    removerOferta: (id) => setOfertasFechadas((l) => [...l, id]),
  };

  let corpo;
  if (carregando && !eu) {
    corpo = html`<div class="carregando-inicial"><div class="logo-grande">Resolve</div><p>Carregando…</p></div>`;
  } else if (sessao === 'login_dev' || (modoDev && !eu)) {
    corpo = html`<${LoginDev} aoEntrar=${async () => { await carregarEu(); setModoDev(true); }} />`;
  } else if (sessao === 'nao_autorizado') {
    corpo = html`<${TelaBloqueio}
      titulo="Conta não autorizada"
      texto="Esta conta não está na lista do piloto do Resolve. Peça o convite a quem administra o aplicativo, informando o seu e-mail."
      botao="Entrar com outra conta"
      acao=${() => (location.href = '/cdn-cgi/access/logout')}
    />`;
  } else if (sessao === 'expirada') {
    corpo = html`<${TelaBloqueio} titulo="Sessão expirada" texto="Entre novamente para continuar." botao="Entrar" acao=${() => location.reload()} />`;
  } else if (!eu) {
    corpo = html`<${TelaBloqueio}
      titulo="Sem conexão"
      texto="Abra o Resolve com internet pelo menos uma vez para usar a consulta sem conexão neste aparelho."
      botao="Tentar de novo"
      acao=${() => location.reload()}
    />`;
  } else if (!eu.usuario.nome) {
    corpo = html`<div>
      <${Topo} />
      <main class="conteudo">
        <h1>Boas-vindas ao Resolve</h1>
        <p class="suave">Para contratar ou oferecer serviços, informe seu nome e telefone.</p>
        <div class="cartao"><${FormPerfil} inicial=${true} /></div>
      </main>
    </div>`;
  } else {
    corpo = html`<${Telas} rota=${rota} />`;
  }

  const oferta = estado?.oferta && !ofertasFechadas.includes(estado.oferta.id) ? estado.oferta : null;
  const aba = rota[0] || 'contratar';
  const qtdAtendimentos = (estado?.atendimentos || []).filter((a) => ['aceito', 'a_caminho', 'chegou', 'em_andamento'].includes(a.status)).length;
  const mostrarNav = eu && eu.usuario.nome && !sessao;

  return html`<${Ctx.Provider} value=${ctx}>
    <div class="app">
      ${!conectado
        ? html`<div class="faixa offline" role="alert" data-testid="faixa-offline">
            Sem conexão. Você pode consultar o que já está na tela; novas contratações ficam bloqueadas até a internet voltar.
          </div>`
        : null}
      ${atualizacao
        ? html`<div class="faixa atualizacao">
            <span>Nova versão do Resolve disponível.</span>
            <button class="botao pequeno" onClick=${aplicarAtualizacao}>Atualizar</button>
          </div>`
        : null}
      ${corpo}
      ${mostrarNav
        ? html`<nav class="nav" aria-label="Navegação principal">
            ${[
              { id: 'contratar', ic: '🔎', rotulo: 'Contratar' },
              { id: 'trabalhar', ic: '🧰', rotulo: 'Trabalhar', selo: qtdAtendimentos },
              { id: 'pedidos', ic: '🧾', rotulo: 'Pedidos' },
              { id: 'perfil', ic: '👤', rotulo: 'Perfil' },
            ].map(
              (b) => html`<button class=${aba === b.id || (b.id === 'pedidos' && aba === 'pedido') ? 'ativo' : ''} onClick=${() => ir(b.id)} data-nav=${b.id}>
                <span class="ic" aria-hidden="true">${b.ic}</span>${b.rotulo}${b.selo ? html`<span class="selo">${b.selo}</span>` : null}
              </button>`,
            )}
          </nav>`
        : null}
      ${oferta && mostrarNav ? html`<${ModalOferta} oferta=${oferta} />` : null}
      <${Toasts} itens=${toasts} />
    </div>
  </${Ctx.Provider}>`;
}

function Telas({ rota }) {
  const [aba, a1, a2] = rota;
  if (aba === 'pedido' && a1) return html`<${TelaAcompanhar} id=${a1} key=${a1} />`;
  if (aba === 'trabalhar') return html`<${TelaTrabalhar} sub=${a1} />`;
  if (aba === 'pedidos') return html`<${TelaPedidos} aba=${a1 || 'cliente'} />`;
  if (aba === 'perfil') return html`<${TelaPerfil} />`;
  return html`<${TelaContratar} passo=${aba === 'contratar' ? a1 : undefined} />`;
}

function TelaBloqueio({ titulo, texto, botao, acao }) {
  return html`<main class="conteudo" style="padding-top:18vh">
    <div class="logo-grande" style="text-align:center;margin-bottom:16px">Resolve</div>
    <div class="cartao">
      <h2>${titulo}</h2>
      <p class="suave">${texto}</p>
      <button class="botao bloco" onClick=${acao}>${botao}</button>
    </div>
  </main>`;
}

function LoginDev({ aoEntrar }) {
  const [email, setEmail] = useState('');
  const [erro, setErro] = useState('');
  async function entrar(e) {
    e.preventDefault();
    try {
      await post('/api/dev/entrar', { email });
      await aoEntrar();
    } catch (err) {
      setErro(err.message);
    }
  }
  return html`<main class="conteudo" style="padding-top:14vh">
    <div class="logo-grande" style="text-align:center;margin-bottom:16px">Resolve</div>
    <div class="cartao">
      <h2>Modo de desenvolvimento</h2>
      <p class="suave">Ambiente local de testes. Entre com qualquer e-mail para simular uma conta.</p>
      <form onSubmit=${entrar}>
        <div class="campo">
          <label for="dev-email">E-mail de teste</label>
          <input id="dev-email" type="email" value=${email} onInput=${(e) => setEmail(e.target.value)} required />
        </div>
        ${erro ? html`<div class="aviso erro">${erro}</div>` : null}
        <button class="botao bloco" type="submit">Entrar</button>
      </form>
    </div>
  </main>`;
}

render(html`<${App} />`, document.getElementById('app'));
