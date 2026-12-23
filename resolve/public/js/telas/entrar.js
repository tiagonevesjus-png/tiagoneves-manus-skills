import { html, useState, useEffect, useRef } from '../../vendor/preact-htm.js';
import { post } from '../api.js';

// Entrada com o código de acesso pessoal. Vindo de um link de convite, o código já chega
// preenchido e é enviado sozinho.
export function TelaEntrar({ codigoInicial = '', aviso = '', aoEntrar }) {
  const [codigo, setCodigo] = useState(codigoInicial);
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const enviouLink = useRef(false);

  async function enviar(valor) {
    setEnviando(true);
    setErro('');
    try {
      await post('/api/entrar', { codigo: valor });
      await aoEntrar();
    } catch (e) {
      setErro(e.message);
      setEnviando(false);
    }
  }

  useEffect(() => {
    if (codigoInicial && !enviouLink.current) {
      enviouLink.current = true;
      enviar(codigoInicial);
    }
  }, []);

  return html`<main class="conteudo entrar">
    <div class="logo-grande">Resolve</div>
    <div class="cartao">
      <h2>Entrar</h2>
      ${aviso ? html`<div class="aviso info">${aviso}</div>` : null}
      <p class="suave">Digite o código de acesso que você recebeu no convite. São 16 letras e números.</p>
      <form
        onSubmit=${(e) => {
          e.preventDefault();
          enviar(codigo);
        }}
      >
        <div class="campo">
          <label for="codigo-acesso">Código de acesso</label>
          <input
            id="codigo-acesso"
            class="codigo"
            value=${codigo}
            onInput=${(e) => setCodigo(e.target.value)}
            placeholder="XXXX-XXXX-XXXX-XXXX"
            maxlength="32"
            autocomplete="off"
            autocapitalize="characters"
            autocorrect="off"
            spellcheck="false"
            enterkeyhint="go"
            required
          />
        </div>
        ${erro ? html`<div class="aviso erro" role="alert" data-testid="erro-entrar">${erro}</div>` : null}
        <button class="botao bloco" type="submit" disabled=${enviando} data-testid="entrar">${enviando ? 'Entrando…' : 'Entrar'}</button>
      </form>
      <p class="suave pequeno" style="margin-top:14px">Não tem código? Peça o convite a quem administra o piloto.</p>
      <p class="suave pequeno">
        No iPhone, o app instalado na tela de início pode pedir o código uma vez: digite o mesmo código do convite.
      </p>
    </div>
  </main>`;
}
