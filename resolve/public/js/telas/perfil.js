import { html, useState, useEffect } from '../../vendor/preact-htm.js';
import { Topo, useApp } from '../componentes.js';
import { put, post } from '../api.js';
import { apagarTudoDaConta, esquecerConta } from '../armazenamento.js';
import { fmtTelefone } from '../util.js';
import { CartaoAcesso, PainelPessoas } from './acesso.js';

let eventoInstalar = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  eventoInstalar = e;
});

function plataforma() {
  const ua = navigator.userAgent || '';
  if (/iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
  if (/android/i.test(ua)) return 'android';
  return 'outro';
}

const instalado = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

export function FormPerfil({ aoSalvar, inicial = false }) {
  const app = useApp();
  const u = app.eu?.usuario || {};
  const [nome, setNome] = useState(u.nome || '');
  const [telefone, setTelefone] = useState(u.telefone ? fmtTelefone(u.telefone) : '');
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  async function salvar(e) {
    e.preventDefault();
    setSalvando(true);
    setErro('');
    try {
      await put('/api/eu', { nome, telefone });
      await app.carregarEu();
      app.avisar('Perfil salvo.', 'ok');
      if (aoSalvar) aoSalvar();
    } catch (err) {
      setErro(err.message);
    } finally {
      setSalvando(false);
    }
  }

  return html`<form onSubmit=${salvar}>
    <div class="campo">
      <label for="p-nome">Nome completo</label>
      <input id="p-nome" value=${nome} onInput=${(e) => setNome(e.target.value)} maxlength="80" autocomplete="name" required />
      <span class="ajuda">A outra parte vê seu primeiro nome (profissionais aparecem com a inicial do sobrenome).</span>
    </div>
    <div class="campo">
      <label for="p-tel">Telefone com WhatsApp</label>
      <input id="p-tel" type="tel" inputmode="tel" value=${telefone} onInput=${(e) => setTelefone(e.target.value)} placeholder="(00) 90000-0000" autocomplete="tel" required />
      <span class="ajuda">Mostrado à outra parte só enquanto um atendimento estiver ativo.</span>
    </div>
    ${erro ? html`<div class="aviso erro">${erro}</div>` : null}
    <button class="botao bloco" type="submit" disabled=${salvando || !app.conectado} data-testid="salvar-perfil">
      ${salvando ? 'Salvando…' : inicial ? 'Começar' : 'Salvar'}
    </button>
  </form>`;
}

export function TelaPerfil() {
  const app = useApp();
  const [podeInstalar, setPodeInstalar] = useState(!!eventoInstalar);
  const p = plataforma();

  useEffect(() => {
    const f = () => setPodeInstalar(true);
    window.addEventListener('beforeinstallprompt', f);
    return () => window.removeEventListener('beforeinstallprompt', f);
  }, []);

  async function instalar() {
    if (!eventoInstalar) return;
    eventoInstalar.prompt();
    await eventoInstalar.userChoice.catch(() => null);
    eventoInstalar = null;
    setPodeInstalar(false);
  }

  async function sair() {
    const pergunta =
      'Sair da conta neste aparelho? Os dados salvos para uso sem internet serão apagados e, para entrar de novo, você vai precisar do seu código de acesso.';
    if (!window.confirm(pergunta)) return;
    // A sessão só termina no servidor: sem conexão, o aparelho continuaria conectado.
    try {
      await post('/api/sair');
    } catch (e) {
      app.avisar(e.codigo === 'sem_conexao' ? 'Sem conexão. Para sair com segurança, tente de novo com internet.' : e.message, 'erro');
      return;
    }
    apagarTudoDaConta();
    esquecerConta();
    location.replace('/');
  }

  function limpar() {
    if (!window.confirm('Apagar as cópias salvas neste aparelho (histórico, demonstração e último endereço)?')) return;
    apagarTudoDaConta();
    app.avisar('Dados locais apagados.');
  }

  return html`<div>
    <${Topo} titulo="Perfil" />
    <main class="conteudo">
      <div class="cartao">
        <h3>Seus dados</h3>
        <${FormPerfil} />
      </div>
      <${CartaoAcesso} />
      ${app.eu?.usuario?.admin ? html`<${PainelPessoas} />` : null}
      ${!instalado()
        ? html`<div class="cartao">
            <h3>Instalar no celular</h3>
            ${p === 'ios'
              ? html`<p class="suave">No Safari, toque em Compartilhar e depois em "Adicionar à Tela de Início".</p>`
              : podeInstalar
                ? html`<button class="botao bloco secundario" onClick=${instalar}>Instalar o Resolve</button>`
                : html`<p class="suave">No Chrome, abra o menu ⋮ e toque em "Instalar app" ou "Adicionar à tela inicial".</p>`}
          </div>`
        : null}
      <div class="cartao">
        <h3>Sobre o piloto</h3>
        <p class="suave pequeno">
          O Resolve conecta clientes e profissionais. Não cobra nem intermedeia pagamentos: o preço exibido é o valor inicial informado pelo profissional.
          Chamados chegam somente com o aplicativo aberto.
        </p>
        <p class="suave pequeno">Versão ${app.versao}</p>
      </div>
      <div class="acoes">
        <button class="botao contorno" onClick=${limpar}>Limpar dados locais</button>
        <button class="botao perigo-texto" onClick=${sair} data-testid="sair">Sair</button>
      </div>
    </main>
  </div>`;
}
