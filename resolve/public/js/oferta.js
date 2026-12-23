// Chamado recebido pelo profissional: aparece em qualquer tela, com contagem regressiva.
import { html, useState, useEffect, useRef } from '../vendor/preact-htm.js';
import { nomeCategoria, iconeCategoria } from './categorias.js';
import { Contagem, useApp, useRestante, ir } from './componentes.js';
import { post } from './api.js';
import { fmtMoeda, fmtDistancia, fmtDuracao, fmtDataHora } from './util.js';

let audio = null;

// O navegador só libera som depois de um toque do usuário.
export function liberarSom() {
  try {
    if (!audio) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audio = new AC();
    }
    if (audio && audio.state === 'suspended') audio.resume();
  } catch {
    /* sem som */
  }
}

export function alertar() {
  try {
    if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 300]);
  } catch {
    /* sem vibração */
  }
  try {
    if (!audio || audio.state !== 'running') return;
    const t0 = audio.currentTime;
    [0, 0.25, 0.5].forEach((d) => {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, t0 + d);
      g.gain.exponentialRampToValueAtTime(0.25, t0 + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.18);
      o.connect(g).connect(audio.destination);
      o.start(t0 + d);
      o.stop(t0 + d + 0.2);
    });
  } catch {
    /* sem som */
  }
}

export function ModalOferta({ oferta }) {
  const app = useApp();
  const [enviando, setEnviando] = useState(false);
  const restante = useRestante(oferta.expira_em, app.deslocamento);
  const anterior = useRef(null);

  useEffect(() => {
    if (anterior.current !== oferta.id) {
      anterior.current = oferta.id;
      alertar();
    }
  }, [oferta.id]);

  async function responder(acao) {
    setEnviando(true);
    try {
      if (acao === 'aceitar') {
        const r = await post(`/api/ofertas/${oferta.id}/aceitar`);
        app.avisar('Chamado aceito. O endereço completo já está disponível.', 'ok');
        app.removerOferta(oferta.id);
        ir(`pedido/${r.pedido.id}`);
      } else {
        await post(`/api/ofertas/${oferta.id}/recusar`);
        app.removerOferta(oferta.id);
        app.avisar('Chamado recusado.');
      }
    } catch (e) {
      app.avisar(e.message, 'erro');
      app.removerOferta(oferta.id);
    } finally {
      setEnviando(false);
      app.atualizarEstado();
    }
  }

  const encerrada = restante <= 0;
  return html`<div class="cortina" role="dialog" aria-modal="true" aria-label="Novo chamado">
    <div class="folha" data-testid="modal-oferta">
      <div class="linha entre" style="margin-bottom:12px">
        <div class="coluna">
          <span class="suave pequeno">Novo chamado</span>
          <h2 style="margin:0">${iconeCategoria(oferta.categoria)} ${nomeCategoria(oferta.categoria)}</h2>
          <span class="suave">${oferta.servico.titulo}</span>
        </div>
        <${Contagem} restanteMs=${restante} totalMs=${oferta.prazo_ms} />
      </div>
      <div class="cartao" style="box-shadow:none">
        <div class="linha entre">
          <div class="coluna">
            <span class="suave pequeno">Quando</span>
            <span class="forte">${oferta.modo === 'agendado' ? fmtDataHora(oferta.inicio_agendado) : 'Agora'}</span>
          </div>
          <div class="coluna" style="text-align:right">
            <span class="suave pequeno">Preço inicial</span>
            <span class="preco">${fmtMoeda(oferta.servico.preco_inicial_centavos)}</span>
          </div>
        </div>
        <div class="separador"></div>
        <div class="linha entre">
          <div class="coluna">
            <span class="suave pequeno">Local aproximado</span>
            <span class="forte">${oferta.bairro}</span>
            <span class="suave pequeno">a ${fmtDistancia(oferta.distancia_m)} em linha reta</span>
          </div>
          <div class="coluna" style="text-align:right">
            <span class="suave pequeno">Duração prevista</span>
            <span class="forte">${fmtDuracao(oferta.servico.duracao_min)}</span>
          </div>
        </div>
        <div class="separador"></div>
        <div class="suave pequeno">Cliente</div>
        <div>${oferta.cliente.nome}</div>
        ${oferta.observacoes ? html`<div class="suave pequeno" style="margin-top:8px">Descrição</div><div>${oferta.observacoes}</div>` : null}
      </div>
      <p class="ajuda">O endereço completo e o telefone aparecem depois do aceite.</p>
      ${!app.conectado ? html`<div class="aviso erro">Sem conexão: não é possível responder agora.</div>` : null}
      ${encerrada
        ? html`<div class="aviso">Tempo esgotado. O chamado seguiu para outro profissional.</div>
            <button class="botao bloco contorno" onClick=${() => app.removerOferta(oferta.id)}>Fechar</button>`
        : html`<div class="acoes">
            <button class="botao perigo-texto" disabled=${enviando || !app.conectado} onClick=${() => responder('recusar')} data-testid="recusar">Recusar</button>
            <button class="botao" disabled=${enviando || !app.conectado} onClick=${() => responder('aceitar')} data-testid="aceitar">Aceitar</button>
          </div>`}
    </div>
  </div>`;
}
