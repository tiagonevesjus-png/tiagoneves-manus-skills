import { html, useState, useEffect } from '../../vendor/preact-htm.js';
import { useApp } from '../componentes.js';
import { get, post } from '../api.js';
import { fmtDataHora } from '../util.js';

export const linkConvite = (codigo) => `${location.origin}/#/entrar/${codigo}`;

async function copiar(texto) {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    return false;
  }
}

// Mostra um código recém-gerado. Ele aparece só aqui: o servidor guarda apenas o resumo (hash).
// Sem `pessoa`, o código é de quem está usando o app.
export function ModalCodigo({ codigo, pessoa, aoFechar }) {
  const app = useApp();
  const proprio = !pessoa;
  const link = linkConvite(codigo);
  const podeCompartilhar = !proprio && typeof navigator.share === 'function';

  async function copiarTexto(texto, oque) {
    if (await copiar(texto)) app.avisar(`${oque} copiado.`, 'ok');
    else app.avisar('Não foi possível copiar. Toque no código para selecioná-lo e copie manualmente.', 'erro');
  }

  async function compartilhar() {
    try {
      await navigator.share({
        title: 'Convite para o Resolve',
        text: `Convite para o Resolve (piloto privado). Abra no celular: ${link}\nSe o app pedir, digite o código: ${codigo}`,
      });
    } catch {
      /* compartilhamento cancelado */
    }
  }

  return html`<div class="cortina" role="dialog" aria-modal="true" aria-label="Código de acesso">
    <div class="folha" data-testid="modal-codigo">
      <h2>${proprio ? 'Seu novo código de acesso' : `Convite para ${pessoa}`}</h2>
      <div class="codigo-acesso" data-testid="codigo-gerado">${codigo}</div>
      ${proprio
        ? html`<p class="suave pequeno">
            Este código aparece só agora: anote-o num lugar seguro. Você vai precisar dele para entrar em outro aparelho e, no
            iPhone, no app instalado na tela de início. O código anterior deixou de funcionar e seus outros aparelhos foram
            desconectados.
          </p>`
        : html`<p class="suave pequeno">
            Este código aparece só agora. Envie o convite à pessoa por um canal de confiança: o link já entra no app e, no iPhone,
            o app instalado na tela de início pode pedir para digitar o código.
          </p>`}
      <div class="coluna" style="gap:10px;margin-top:6px">
        ${podeCompartilhar ? html`<button class="botao bloco" onClick=${compartilhar}>Enviar convite</button>` : null}
        ${!proprio
          ? html`<button class="botao bloco secundario" onClick=${() => copiarTexto(link, 'Link de convite')} data-testid="copiar-link">
              Copiar link de convite
            </button>`
          : null}
        <button class=${`botao bloco ${proprio ? 'secundario' : 'contorno'}`} onClick=${() => copiarTexto(codigo, 'Código')}>Copiar código</button>
        <button class=${`botao bloco ${proprio ? '' : 'contorno'}`} onClick=${aoFechar} data-testid="fechar-codigo">Pronto</button>
      </div>
    </div>
  </div>`;
}

export function CartaoAcesso() {
  const app = useApp();
  const [codigo, setCodigo] = useState(null);

  async function gerar() {
    const ok = window.confirm(
      'Gerar um novo código de acesso? O código atual deixa de funcionar e seus outros aparelhos serão desconectados. Este aparelho continua conectado.',
    );
    if (!ok) return;
    try {
      const r = await post('/api/eu/codigo');
      setCodigo(r.codigo);
    } catch (e) {
      app.avisar(e.message, 'erro');
    }
  }

  return html`<div class="cartao">
    <h3>Acesso</h3>
    ${app.eu?.usuario?.admin ? html`<p><span class="selo-status aceita">Você administra o piloto</span></p>` : null}
    <p class="suave pequeno">Você entra no Resolve com um código de acesso pessoal. Se outra pessoa puder conhecê-lo, gere um novo.</p>
    <button class="botao bloco contorno" onClick=${gerar} disabled=${!app.conectado} data-testid="novo-codigo">Gerar novo código</button>
    ${codigo ? html`<${ModalCodigo} codigo=${codigo} aoFechar=${() => setCodigo(null)} />` : null}
  </div>`;
}

const textoAparelhos = (n) => (n === 1 ? '1 aparelho conectado' : `${n} aparelhos conectados`);

// Administração: convidar, gerar novo código e revogar o acesso das pessoas do piloto.
export function PainelPessoas() {
  const app = useApp();
  const [pessoas, setPessoas] = useState(null);
  const [erro, setErro] = useState('');
  const [rotulo, setRotulo] = useState('');
  const [gerado, setGerado] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  async function carregar() {
    try {
      const r = await get('/api/admin/pessoas');
      setPessoas(r.pessoas);
      setErro('');
    } catch (e) {
      setErro(e.message);
    }
  }

  useEffect(() => {
    carregar();
  }, []);

  async function convidar(e) {
    e.preventDefault();
    setOcupado(true);
    try {
      const r = await post('/api/admin/pessoas', { rotulo });
      setRotulo('');
      setGerado({ codigo: r.codigo, pessoa: r.pessoa.rotulo });
      carregar();
    } catch (err) {
      app.avisar(err.message, 'erro');
    } finally {
      setOcupado(false);
    }
  }

  async function novoCodigo(p) {
    const nome = p.nome || p.rotulo;
    const pergunta = p.ativo
      ? `Gerar novo código para ${nome}? O código atual deixa de funcionar e os aparelhos dessa pessoa serão desconectados.`
      : `Reativar o acesso de ${nome} com um código novo?`;
    if (!window.confirm(pergunta)) return;
    try {
      const r = await post(`/api/admin/pessoas/${p.id}/codigo`);
      setGerado({ codigo: r.codigo, pessoa: nome });
      carregar();
    } catch (err) {
      app.avisar(err.message, 'erro');
    }
  }

  async function revogar(p) {
    const nome = p.nome || p.rotulo;
    const pergunta = `Revogar o acesso de ${nome}? O código deixa de funcionar e todos os aparelhos dessa pessoa saem do app. O histórico de pedidos é mantido.`;
    if (!window.confirm(pergunta)) return;
    try {
      await post(`/api/admin/pessoas/${p.id}/revogar`);
      app.avisar('Acesso revogado.', 'ok');
      carregar();
    } catch (err) {
      app.avisar(err.message, 'erro');
    }
  }

  return html`<div class="cartao" data-testid="pessoas">
    <h3>Pessoas do piloto</h3>
    ${erro ? html`<div class="aviso erro">${erro}</div>` : null}
    ${pessoas === null && !erro ? html`<p class="suave">Carregando…</p>` : null}
    ${(pessoas || []).map(
      (p) => html`<div class="pessoa" key=${p.id} data-testid="pessoa">
        <div class="linha entre topo-a">
          <div class="coluna cresce">
            <span class="forte">${p.nome || p.rotulo}${p.eu ? ' (você)' : ''}</span>
            ${p.nome && p.rotulo && p.nome !== p.rotulo ? html`<span class="suave pequeno">${p.rotulo}</span>` : null}
            <span class="suave pequeno">
              ${p.ativo
                ? `${p.ultimo_acesso ? `Último acesso em ${fmtDataHora(p.ultimo_acesso)}` : 'Ainda não entrou'} · ${textoAparelhos(p.aparelhos)}`
                : `Acesso revogado em ${fmtDataHora(p.revogado_em)}`}
            </span>
          </div>
          ${p.admin ? html`<span class="selo-status aceita">Administração</span>` : null}
          ${!p.ativo ? html`<span class="selo-status cancelado">Revogado</span>` : null}
        </div>
        ${!p.eu
          ? html`<div class="acoes">
              <button class="botao pequeno contorno" onClick=${() => novoCodigo(p)} disabled=${!app.conectado} data-testid="pessoa-codigo">
                ${p.ativo ? 'Novo código' : 'Reativar'}
              </button>
              ${p.ativo
                ? html`<button class="botao pequeno perigo-texto" onClick=${() => revogar(p)} disabled=${!app.conectado} data-testid="pessoa-revogar">
                    Revogar acesso
                  </button>`
                : null}
            </div>`
          : null}
      </div>`,
    )}
    <form onSubmit=${convidar} class="convite">
      <div class="campo">
        <label for="convite-rotulo">Convidar pessoa</label>
        <input
          id="convite-rotulo"
          value=${rotulo}
          onInput=${(e) => setRotulo(e.target.value)}
          placeholder="Como você identifica a pessoa"
          minlength="2"
          maxlength="60"
          required
        />
        <span class="ajuda">Só a administração vê esse nome. A pessoa informa o próprio nome ao entrar.</span>
      </div>
      <button class="botao bloco secundario" type="submit" disabled=${ocupado || !app.conectado} data-testid="convidar">Gerar convite</button>
    </form>
    ${gerado ? html`<${ModalCodigo} codigo=${gerado.codigo} pessoa=${gerado.pessoa} aoFechar=${() => setGerado(null)} />` : null}
  </div>`;
}
