// Duas sessões independentes no navegador (cliente e profissional) usando a interface real.
// Cobre: cadastro, serviço, agenda, online, solicitação, oferta sem endereço, aceite,
// etapas nos dois aparelhos, histórico, recusa, sem conexão e reconexão.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { iniciarServidor } from '../apoio/servidor.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const CAPTURAS = process.env.CAPTURAS_DIR || path.join(tmpdir(), 'resolve-capturas');
mkdirSync(CAPTURAS, { recursive: true });

const OFERTA_S = 15; // prazo de resposta reduzido para o teste de expiração
const CLIENTE_GPS = { latitude: -23.5505, longitude: -46.6333 };
const PRO_GPS = { latitude: -23.5605, longitude: -46.6333 }; // ~1,1 km ao sul

let srv;
let navegador;
let cli;
let pro;

async function sessao(email, gps) {
  const ctx = await navegador.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    extraHTTPHeaders: { 'X-Dev-Email': email },
    geolocation: gps,
    permissions: ['geolocation'],
  });
  // Blocos do mapa: bloqueados por padrão (teste isolado). Com MAPA_REAL=1, são baixados
  // uma única vez do OpenStreetMap, com identificação de teste, para as capturas de tela.
  await ctx.route('https://tile.openstreetmap.org/**', async (rota) => {
    if (process.env.MAPA_REAL !== '1') return rota.abort();
    try {
      await rota.fulfill({ status: 200, contentType: 'image/png', body: await baixarBloco(rota.request().url()) });
    } catch {
      await rota.abort();
    }
  });
  const page = await ctx.newPage();
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/tile\.openstreetmap|ERR_|net::|Failed to load resource/.test(m.text())) erros.push(m.text());
  });
  page.on('dialog', (d) => d.accept(''));
  return { ctx, page, erros };
}

const blocos = new Map();
function baixarBloco(url) {
  if (!blocos.has(url)) {
    const args = ['-sf', '--max-time', '15', '-A', 'Resolve-testes/3.0 (captura de tela automatizada)', url];
    blocos.set(
      url,
      new Promise((ok, falha) =>
        execFile('curl', args, { encoding: 'buffer', maxBuffer: 4e6 }, (erro, saida) => (erro ? falha(erro) : ok(saida))),
      ),
    );
  }
  return blocos.get(url);
}

async function captura(page, nome) {
  if (process.env.MAPA_REAL === '1' && (await page.locator('.leaflet-container').count())) {
    await page
      .waitForFunction(() => {
        const t = [...document.querySelectorAll('img.leaflet-tile')];
        return t.length > 0 && t.every((i) => i.complete);
      }, null, { timeout: 8000 })
      .catch(() => {});
  }
  // Animações concluídas: a captura mostra o estado final da tela.
  await page.screenshot({ path: path.join(CAPTURAS, `${nome}.jpg`), type: 'jpeg', quality: 82, animations: 'disabled' });
}

const titulo = (page) => page.locator('[data-testid="status-titulo"]');

// Consulta, pela API e com a sessão do cliente, se um início de atendimento está livre.
function horarioLivre(page, inicio) {
  return page.evaluate(async ({ inicio, gps }) => {
    const d = new Date(inicio);
    const data = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const q = new URLSearchParams({ categoria: 'eletricista', lat: gps.latitude, lng: gps.longitude, raio: 5, data, fuso: 'America/Sao_Paulo' });
    const r = await fetch(`/api/horarios?${q}`).then((x) => x.json());
    return r.horarios.some((h) => h.inicio === inicio);
  }, { inicio, gps: CLIENTE_GPS });
}

// O último endereço fica salvo; preenche de novo caso o passo anterior não tenha rodado.
async function preencherLocal(c) {
  if (!(await c.inputValue('#endereco'))) {
    await c.getByText('Usar minha localização').click();
    await c.fill('#endereco', 'Rua das Flores, 123');
    await c.fill('#bairro', 'Centro');
  }
}

before(async () => {
  srv = await iniciarServidor({ porta: 8830, vars: { ALLOWED_EMAILS: '*', OFERTA_SEGUNDOS: OFERTA_S } });
  navegador = await chromium.launch();
  cli = await sessao('cliente.e2e@teste.dev', CLIENTE_GPS);
  pro = await sessao('profissional.e2e@teste.dev', PRO_GPS);
});

after(async () => {
  if (navegador) await navegador.close();
  if (srv) await srv.parar();
});

describe('cliente e profissional em aparelhos diferentes', () => {
  it('profissional cadastra serviço e agenda e fica online', async () => {
    const p = pro.page;
    await p.goto(`${srv.base}/`);
    await p.fill('#p-nome', 'Paulo Henrique Costa');
    await p.fill('#p-tel', '(11) 97777-6666');
    await p.click('[data-testid="salvar-perfil"]');
    await p.click('[data-nav="trabalhar"]');
    await p.click('[data-testid="ativar-profissional"]');
    await p.getByText('Meus serviços').click();
    await p.click('[data-testid="novo-servico"]');
    await p.fill('#s-titulo', 'Troca de tomada e disjuntor');
    await p.fill('#s-preco', '80,00');
    await p.selectOption('#s-dur', '60');
    await p.click('[data-testid="salvar-servico"]');
    await p.locator('[data-testid="servico"]').first().waitFor();
    await captura(p, '06-servicos');
    await p.click('button[aria-label="Voltar"]');
    await p.getByText('Minha agenda').click();
    const caixas = p.locator('.dia-agenda input[type="checkbox"]');
    for (let i = 0; i < 7; i++) await caixas.nth(i).check();
    await p.click('[data-testid="salvar-agenda"]');
    await p.getByText('Agenda salva.').waitFor();
    await p.click('button[aria-label="Voltar"]');
    await p.click('[data-testid="alternar-online"]');
    await p.locator('[data-testid="status-online"]', { hasText: 'Online' }).waitFor();
    await p.getByText('recebendo chamados').waitFor({ timeout: 15000 });
    await captura(p, '05-profissional-online');
  });

  it('cliente encontra o profissional, solicita e acompanha até a conclusão', async () => {
    const c = cli.page;
    await c.goto(`${srv.base}/`);
    await c.fill('#p-nome', 'Clara Mendes');
    await c.fill('#p-tel', '(11) 96666-5555');
    await c.click('[data-testid="salvar-perfil"]');
    await c.locator('[data-categoria="eletricista"]').waitFor();
    await captura(c, '01-categorias');
    await c.click('[data-categoria="eletricista"]');
    await c.getByText('Usar minha localização').click();
    await c.fill('#endereco', 'Rua das Flores, 123');
    await c.fill('#bairro', 'Centro');
    await c.fill('#referencia', 'Apto 42');
    await c.click('[data-raio="5"]');
    await captura(c, '02-local');
    await c.getByText('Ver profissionais disponíveis').click();
    const card = c.locator('[data-testid="profissional"]');
    await card.first().waitFor();
    assert.equal(await card.count(), 1);
    const textoCard = await card.first().textContent();
    assert.match(textoCard, /Paulo C\./);
    assert.match(textoCard, /R\$\s?80,00/);
    assert.match(textoCard, /1,1 km/);
    await captura(c, '03-profissionais');
    await card.first().click();
    await c.fill('#obs', 'Tomada da cozinha sem energia');
    await c.getByText('Revisar pedido').click();
    await captura(c, '04-confirmar');
    await c.click('[data-testid="solicitar"]');
    await titulo(c).filter({ hasText: 'Procurando profissional' }).waitFor();
    await captura(c, '07-procurando');

    // Aparelho do profissional: chamado chega com o app aberto, sem endereço completo.
    const p = pro.page;
    const modal = p.locator('[data-testid="modal-oferta"]');
    await modal.waitFor({ timeout: 15000 });
    const textoModal = await modal.textContent();
    assert.match(textoModal, /Centro/);
    assert.match(textoModal, /Tomada da cozinha/);
    assert.doesNotMatch(textoModal, /Rua das Flores/);
    assert.doesNotMatch(textoModal, /Apto 42/);
    assert.doesNotMatch(textoModal, /96666/);
    await captura(p, '08-chamado');
    await p.click('[data-testid="aceitar"]');
    await p.locator('[data-testid="endereco-completo"]', { hasText: 'Rua das Flores, 123, Apto 42' }).waitFor();
    await captura(p, '09-profissional-aceitou');

    await titulo(c).filter({ hasText: 'Pedido aceito' }).waitFor({ timeout: 15000 });
    await c.getByText('Paulo C.').first().waitFor();
    await c.locator('a', { hasText: 'WhatsApp' }).waitFor();
    await captura(c, '10-cliente-aceito');

    const etapas = [
      ['Estou a caminho', 'Profissional a caminho'],
      ['Cheguei ao local', 'O profissional chegou'],
      ['Iniciar atendimento', 'Atendimento em andamento'],
      ['Concluir atendimento', 'Atendimento concluído'],
    ];
    for (const [botao, noCliente] of etapas) {
      await p.locator('[data-testid="proxima-etapa"]', { hasText: botao }).click();
      await titulo(c).filter({ hasText: noCliente }).waitFor({ timeout: 15000 });
    }
    await captura(c, '11-cliente-concluido');
    // Concluído: endereço sai da tela do profissional.
    await p.locator('[data-testid="endereco-completo"]').waitFor({ state: 'detached', timeout: 15000 });

    await c.click('[data-nav="pedidos"]');
    await c.locator('[data-testid="pedido-historico"]', { hasText: 'Concluído' }).first().waitFor();
    await captura(c, '12-historico');
    await p.click('[data-nav="pedidos"]');
    await p.getByRole('button', { name: 'Atendi' }).click();
    await p.locator('[data-testid="pedido-historico"]', { hasText: 'Concluído' }).first().waitFor();
    await p.locator('[data-testid="oferta-historico"]', { hasText: 'Aceita' }).first().waitFor();
  });

  it('recusa sem outro profissional disponível encerra a busca para o cliente', async () => {
    const c = cli.page;
    const p = pro.page;
    await p.click('[data-nav="trabalhar"]');
    await c.click('[data-nav="contratar"]');
    await c.click('[data-categoria="eletricista"]');
    await preencherLocal(c);
    await c.getByText('Ver profissionais disponíveis').click();
    await c.click('[data-testid="busca-automatica"]');
    await c.getByText('Revisar pedido').click();
    await c.click('[data-testid="solicitar"]');
    await titulo(c).filter({ hasText: 'Procurando profissional' }).waitFor();
    await p.locator('[data-testid="modal-oferta"]').waitFor({ timeout: 15000 });
    await p.click('[data-testid="recusar"]');
    await titulo(c).filter({ hasText: 'Nenhum profissional aceitou' }).waitFor({ timeout: 15000 });
    await captura(c, '13-recusado');
  });

  it('agendamento: horário livre, aceite e cancelamento pelo cliente devolvem o horário à agenda', async () => {
    const c = cli.page;
    const p = pro.page;
    await p.click('[data-nav="trabalhar"]');
    await c.click('[data-nav="contratar"]');
    await c.click('[data-categoria="eletricista"]');
    await preencherLocal(c);
    await c.getByText('Ver profissionais disponíveis').click();
    await c.locator('[data-testid="profissional"]').first().click();
    await c.click('[data-testid="modo-agendado"]');
    await c.getByRole('button', { name: 'Amanhã', exact: true }).click();
    const horario = c.locator('[data-testid="horario"]').nth(4);
    await horario.waitFor();
    const hora = (await horario.textContent()).trim();
    await horario.click();
    await captura(c, '16-agendar');
    await c.getByText('Revisar pedido').click();
    await c.click('[data-testid="solicitar"]');
    await titulo(c).filter({ hasText: 'Procurando profissional' }).waitFor();
    const id = await c.evaluate(() => location.hash.match(/pedido\/([\w-]+)/)[1]);
    const { pedido } = await c.evaluate((id) => fetch(`/api/pedidos/${id}`).then((r) => r.json()), id);
    assert.equal(pedido.modo, 'agendado');

    const modal = p.locator('[data-testid="modal-oferta"]');
    await modal.waitFor({ timeout: 15000 });
    assert.ok((await modal.textContent()).includes(hora), 'chamado não mostra o horário agendado');
    await p.click('[data-testid="aceitar"]');
    await p.locator('[data-testid="endereco-completo"]').waitFor();
    await titulo(c).filter({ hasText: 'Pedido aceito' }).waitFor({ timeout: 15000 });
    await c.getByText('Agendado para').first().waitFor();
    await captura(c, '17-agendado-aceito');
    assert.equal(await horarioLivre(c, pedido.inicio_agendado), false, 'horário reservado continuou livre');

    await c.click('[data-testid="cancelar"]');
    await titulo(c).filter({ hasText: 'Pedido cancelado' }).waitFor();
    await p.locator('[data-testid="endereco-completo"]').waitFor({ state: 'detached', timeout: 15000 });
    assert.equal(await horarioLivre(c, pedido.inicio_agendado), true, 'cancelamento não devolveu o horário');
  });

  it('chamado sem resposta expira no prazo e o cliente é avisado', async () => {
    const c = cli.page;
    const p = pro.page;
    await p.click('[data-nav="trabalhar"]');
    await c.click('[data-nav="contratar"]');
    await c.click('[data-categoria="eletricista"]');
    await preencherLocal(c);
    await c.getByText('Ver profissionais disponíveis').click();
    await c.click('[data-testid="busca-automatica"]');
    await c.getByText('Revisar pedido').click();
    await c.click('[data-testid="solicitar"]');
    const modal = p.locator('[data-testid="modal-oferta"]');
    await modal.waitFor({ timeout: 15000 });
    // Ninguém responde: o prazo vence, o chamado some do profissional e o cliente é avisado.
    await modal.waitFor({ state: 'detached', timeout: OFERTA_S * 1000 + 15000 });
    await titulo(c).filter({ hasText: 'Nenhum profissional aceitou' }).waitFor({ timeout: 15000 });
    await captura(c, '18-expirou');
    await p.click('[data-nav="pedidos"]');
    await p.getByRole('button', { name: 'Atendi' }).click();
    await p.locator('[data-testid="oferta-historico"]', { hasText: 'Expirou' }).first().waitFor();
  });

  it('sem conexão: mostra aviso, bloqueia nova contratação e volta ao reconectar', async () => {
    const c = cli.page;
    await c.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await c.click('[data-nav="contratar"]');
    await c.click('[data-categoria="eletricista"]');
    await preencherLocal(c);
    await c.getByText('Ver profissionais disponíveis').click();
    await c.click('[data-testid="busca-automatica"]');
    await c.getByText('Revisar pedido').click();
    const solicitar = c.locator('[data-testid="solicitar"]');
    await solicitar.waitFor();
    assert.equal(await solicitar.isEnabled(), true);

    await cli.ctx.setOffline(true);
    await c.locator('[data-testid="faixa-offline"]').waitFor();
    assert.equal(await solicitar.isEnabled(), false, 'contratação liberada sem conexão');
    await captura(c, '14-sem-conexao');

    // Reabrir o app sem internet: interface guardada e histórico local.
    await c.reload();
    await c.locator('[data-testid="faixa-offline"]').waitFor();
    await c.click('[data-nav="pedidos"]');
    await c.locator('[data-testid="pedido-historico"]').first().waitFor();

    await cli.ctx.setOffline(false);
    await c.locator('[data-testid="faixa-offline"]').waitFor({ state: 'detached', timeout: 15000 });
    await c.click('[data-nav="contratar"]');
    await c.locator('[data-categoria="eletricista"]').waitFor();
  });

  it('demonstração fica separada do histórico real', async () => {
    const c = cli.page;
    await c.click('[data-nav="pedidos"]');
    const reais = await c.locator('[data-testid="pedido-historico"]').count();
    await c.click('[data-testid="aba-demo"]');
    await c.locator('[data-testid="pedido-demo"]').first().waitFor();
    const textoDemo = await c.locator('[data-testid="pedido-demo"]').first().textContent();
    assert.match(textoDemo, /Fictício/);
    await captura(c, '15-demonstracao');
    await c.getByRole('button', { name: 'Contratei' }).click();
    assert.equal(await c.locator('[data-testid="pedido-historico"]').count(), reais);
    const hist = await c.evaluate(() => fetch('/api/historico').then((r) => r.json()));
    assert.ok(hist.como_cliente.every((p) => !/Exemplo|Troca de disjuntor|Faxina/.test(p.servico?.titulo || '')));
  });

  it('nenhum erro de JavaScript nas duas sessões', () => {
    assert.deepEqual(cli.erros, []);
    assert.deepEqual(pro.erros, []);
  });
});
