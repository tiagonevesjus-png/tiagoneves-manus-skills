// Testes de ponta a ponta da API, com contas independentes (cliente, profissionais e terceiros).
// Cada cenário usa uma região própria (~55 km de distância) para não interferir nos demais.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { iniciarServidor, entrar, tentarEntrar, cliente, esperar } from '../apoio/servidor.js';
import { localParaUtc, partesLocais } from '../../src/agenda.js';

const OFERTA_S = 3;
const SINAL_S = 15;
const MAX_FALHAS = 3;
const FUSO = 'America/Sao_Paulo';
let srv;
let adm;
let contador = 0;
let ipTeste = 0;
// Endereços da faixa reservada para documentação (RFC 5737), um por cenário de bloqueio.
const novoIp = () => `203.0.113.${++ipTeste}`;

function regiao() {
  contador += 1;
  const lat0 = -10 - contador * 0.5;
  const lng0 = -46.6;
  return (norteM = 0, lesteM = 0) => ({
    lat: lat0 + norteM / 111320,
    lng: lng0 + lesteM / (111320 * Math.cos((lat0 * Math.PI) / 180)),
  });
}

// Pessoa convidada pela administração, já conectada com o código do convite.
async function convite(nome) {
  contador += 1;
  const r = await adm.post('/api/admin/pessoas', { rotulo: `${nome} ${contador}` });
  assert.equal(r.status, 200, JSON.stringify(r.dados));
  return r.dados;
}

async function nova(nome) {
  const c = await convite(nome);
  const pessoa = await entrar(srv.base, c.codigo);
  pessoa.id = c.pessoa.id;
  pessoa.codigo = c.codigo;
  return pessoa;
}

const TODOS_OS_DIAS = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dia_semana: d, inicio_min: 0, fim_min: 1440 }));

async function perfil(c, nome) {
  const r = await c.put('/api/eu', { nome, telefone: '(11) 98888-7777' });
  assert.equal(r.status, 200, JSON.stringify(r.dados));
}

async function profissional(c, { nome, local, preco = 8000, duracao = 60, categoria = 'eletricista', intervalos = TODOS_OS_DIAS, intervalo = 30 }) {
  await perfil(c, nome);
  let r = await c.put('/api/profissional', { ativo: true, fuso: FUSO, intervalo_min: intervalo });
  assert.equal(r.status, 200, JSON.stringify(r.dados));
  r = await c.post('/api/servicos', { categoria, titulo: `Serviço de ${nome}`, preco_inicial_centavos: preco, duracao_min: duracao });
  assert.equal(r.status, 200, JSON.stringify(r.dados));
  const servicoId = r.dados.id;
  r = await c.put('/api/disponibilidade', { intervalos, fuso: FUSO });
  assert.equal(r.status, 200, JSON.stringify(r.dados));
  r = await c.post('/api/profissional/online', { online: true, ...local });
  assert.equal(r.status, 200, JSON.stringify(r.dados));
  return servicoId;
}

function pedidoBase(local, extra = {}) {
  return {
    chave: crypto.randomUUID(),
    categoria: 'eletricista',
    modo: 'imediato',
    lat: local.lat,
    lng: local.lng,
    endereco: 'Rua das Flores, 123',
    bairro: 'Centro',
    referencia: 'Portão azul',
    observacoes: 'Tomada da cozinha sem energia',
    raio_km: 5,
    preco_max_centavos: 20000,
    encaminhar: true,
    ...extra,
  };
}

async function estado(c) {
  const r = await c.get('/api/estado');
  assert.equal(r.status, 200, JSON.stringify(r.dados));
  return r.dados;
}

async function pedido(c, id) {
  const r = await c.get(`/api/pedidos/${id}`);
  assert.equal(r.status, 200, JSON.stringify(r.dados));
  return r.dados;
}

// Amanhã às `hora` no fuso de teste.
function amanha(hora) {
  const p = partesLocais(Date.now() + 86400000, FUSO);
  return localParaUtc(p.ano, p.mes, p.dia, hora * 60, FUSO);
}

function dataLocal(ms) {
  const p = partesLocais(ms, FUSO);
  return `${p.ano}-${String(p.mes).padStart(2, '0')}-${String(p.dia).padStart(2, '0')}`;
}

before(async () => {
  srv = await iniciarServidor({
    porta: 8810,
    vars: { OFERTA_SEGUNDOS: OFERTA_S, SINAL_SEGUNDOS: SINAL_S, LOGIN_MAX_FALHAS: MAX_FALHAS },
  });
  adm = await entrar(srv.base, srv.admin.codigo);
});

after(async () => {
  if (srv) await srv.parar();
});

describe('autenticação e perfil', () => {
  it('recusa acesso sem sessão ou com cookie inventado', async () => {
    assert.equal((await fetch(`${srv.base}/api/estado`)).status, 401);
    const falso = cliente(srv.base, `resolve_sessao=${'a'.repeat(43)}`);
    const r = await falso.get('/api/eu');
    assert.equal(r.status, 401);
    assert.equal(r.dados.erro.codigo, 'sessao');
  });

  it('pessoa convidada entra com o código, completa o perfil e não vê dados de acesso', async () => {
    const a = await nova('ana');
    const eu = await a.get('/api/eu');
    assert.equal(eu.status, 200);
    assert.deepEqual(Object.keys(eu.dados.usuario).sort(), ['admin', 'criado_em', 'id', 'nome', 'telefone']);
    assert.equal(eu.dados.usuario.admin, false);
    assert.equal(eu.dados.usuario.nome, '', 'o nome dado no convite fica só com a administração');
    assert.equal(eu.dados.profissional, null);
    const ruim = await a.put('/api/eu', { nome: 'Ana', telefone: '123' });
    assert.equal(ruim.status, 400);
    await perfil(a, 'Ana Souza');
    const depois = await a.get('/api/eu');
    assert.equal(depois.dados.usuario.telefone, '5511988887777');
  });

  it('bloqueia envio vindo de outro site, inclusive na entrada', async () => {
    const a = await nova('origem');
    const r = await a.chamar('PUT', '/api/eu', { nome: 'X', telefone: '' }, { Origin: 'https://site-malicioso.example' });
    assert.equal(r.status, 403);
    const e = await tentarEntrar(srv.base, a.codigo, { origem: 'https://site-malicioso.example' });
    assert.equal(e.status, 403);
    assert.equal(e.setCookie, '');
  });

  it('exige JSON nas alterações', async () => {
    const a = await nova('json');
    const r = await a.chamar('PUT', '/api/eu', 'nome=X', { 'Content-Type': 'text/plain' });
    assert.equal(r.status, 415);
  });
});

describe('acesso por código', () => {
  it('aceita o código digitado de várias formas e grava cookie protegido', async () => {
    const c = await convite('formas');
    const bruto = c.codigo.replace(/-/g, '');
    const variacoes = [bruto.toLowerCase(), ` ${c.codigo.replace(/-/g, ' ')} `];
    if (bruto.includes('0')) variacoes.push(bruto.replace(/0/g, 'O'));
    if (bruto.includes('1')) variacoes.push(bruto.replace(/1/g, 'l'));
    for (const v of variacoes) {
      const r = await tentarEntrar(srv.base, v);
      assert.equal(r.status, 200, `${v}: ${JSON.stringify(r.dados)}`);
      assert.match(r.setCookie, /^resolve_sessao=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=7776000$/);
    }
  });

  it('sair encerra a sessão no servidor e apaga o cookie', async () => {
    const a = await nova('sair');
    assert.equal((await a.get('/api/eu')).status, 200);
    const r = await a.post('/api/sair');
    assert.equal(r.status, 200);
    assert.match(r.setCookie, /Max-Age=0/);
    assert.equal((await a.get('/api/eu')).status, 401, 'o cookie antigo não vale mais');
    assert.equal((await cliente(srv.base, '').post('/api/sair')).status, 200, 'sair sem sessão não falha');
  });

  it('entrar com outro código no mesmo aparelho encerra a sessão anterior', async () => {
    const a = await nova('troca-a');
    const b = await convite('troca-b');
    const r = await a.chamar('POST', '/api/entrar', { codigo: b.codigo }, { Origin: srv.base });
    assert.equal(r.status, 200);
    assert.equal((await a.get('/api/eu')).status, 401);
    const outra = cliente(srv.base, r.setCookie.split(';')[0]);
    assert.equal((await outra.get('/api/eu')).dados.usuario.id, b.pessoa.id);
  });

  it('código errado conta tentativas e bloqueia o IP, mesmo com o código certo; outro IP segue entrando', async () => {
    const c = await convite('bloqueio');
    const ip = novoIp();
    for (let i = 1; i < MAX_FALHAS; i++) {
      const r = await tentarEntrar(srv.base, 'ZZZZ-ZZZZ-ZZZZ-ZZZZ', { ip });
      assert.equal(r.status, 401);
      assert.equal(r.dados.erro.codigo, 'codigo_invalido');
      assert.equal(r.dados.erro.restantes, MAX_FALHAS - i);
    }
    const ultima = await tentarEntrar(srv.base, 'ZZZZ-ZZZZ-ZZZZ-ZZZZ', { ip });
    assert.equal(ultima.status, 429);
    assert.equal(ultima.dados.erro.codigo, 'bloqueado');
    assert.equal(ultima.dados.erro.espera_s, 15 * 60);
    const certo = await tentarEntrar(srv.base, c.codigo, { ip });
    assert.equal(certo.status, 429, 'bloqueado mesmo com o código certo');
    assert.equal(certo.setCookie, '');
    assert.equal((await tentarEntrar(srv.base, c.codigo, { ip: novoIp() })).status, 200);
  });

  it('código com formato inválido é recusado sem contar tentativa', async () => {
    const c = await convite('formato');
    const ip = novoIp();
    for (let i = 0; i < MAX_FALHAS + 2; i++) {
      const r = await tentarEntrar(srv.base, 'abc', { ip });
      assert.equal(r.status, 400);
      assert.equal(r.dados.erro.codigo, 'codigo_formato');
    }
    assert.equal((await tentarEntrar(srv.base, c.codigo, { ip })).status, 200);
  });

  it('novo código: o anterior deixa de valer, os outros aparelhos saem e este continua', async () => {
    const c = await convite('novo-codigo');
    const celular = await entrar(srv.base, c.codigo);
    const computador = await entrar(srv.base, c.codigo);
    const r = await celular.post('/api/eu/codigo');
    assert.equal(r.status, 200);
    assert.match(r.dados.codigo, /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/);
    assert.equal((await celular.get('/api/eu')).status, 200);
    assert.equal((await computador.get('/api/eu')).status, 401);
    assert.equal((await tentarEntrar(srv.base, c.codigo, { ip: novoIp() })).status, 401);
    assert.equal((await tentarEntrar(srv.base, r.dados.codigo, { ip: novoIp() })).status, 200);
  });

  it('só a administração lista, convida, gera código e revoga', async () => {
    const a = await nova('comum');
    assert.equal((await a.get('/api/admin/pessoas')).status, 403);
    assert.equal((await a.post('/api/admin/pessoas', { rotulo: 'Outra pessoa' })).status, 403);
    assert.equal((await a.post(`/api/admin/pessoas/${srv.admin.id}/codigo`)).status, 403);
    assert.equal((await a.post(`/api/admin/pessoas/${srv.admin.id}/revogar`)).status, 403);
    assert.equal((await adm.post('/api/admin/pessoas', { rotulo: 'X' })).status, 400, 'nome do convite muito curto');
    assert.equal((await adm.post('/api/admin/pessoas/inexistente/codigo')).status, 404);
    const lista = await adm.get('/api/admin/pessoas');
    assert.equal(lista.status, 200);
    const eu = lista.dados.pessoas.find((p) => p.eu);
    assert.equal(eu.id, srv.admin.id);
    assert.equal(eu.admin, true);
    const comum = lista.dados.pessoas.find((p) => p.id === a.id);
    assert.equal(comum.aparelhos, 1);
    assert.equal(comum.ativo, true);
    assert.equal(JSON.stringify(lista.dados).includes('codigo_hash'), false, 'resumo do código nunca sai do servidor');
    const proprio = await adm.post(`/api/admin/pessoas/${srv.admin.id}/revogar`);
    assert.equal(proprio.status, 400, 'ninguém revoga o próprio acesso');
  });

  it('revogar derruba as sessões, tira o profissional de online e repassa a oferta; reativar dá código novo', async () => {
    const R = regiao();
    const b = await nova('revogado');
    const c = await nova('substituto');
    await profissional(b, { nome: 'Bruno Revogado', local: R(300) });
    await profissional(c, { nome: 'Caio Substituto', local: R(900) });
    const a = await nova('cliente-revogacao');
    await perfil(a, 'Alice');
    const id = (await a.post('/api/pedidos', pedidoBase(R()))).dados.pedido.id;
    assert.ok((await estado(b)).oferta, 'o mais próximo recebe primeiro');
    assert.equal((await adm.post(`/api/admin/pessoas/${b.id}/revogar`)).status, 200);
    assert.equal((await b.get('/api/eu')).status, 401);
    assert.equal((await tentarEntrar(srv.base, b.codigo, { ip: novoIp() })).status, 401);
    const oferta = (await estado(c)).oferta;
    assert.equal(oferta && oferta.pedido_id, id, 'a oferta seguiu para o próximo na hora');
    const busca = await a.get(`/api/profissionais?categoria=eletricista&lat=${R().lat}&lng=${R().lng}&raio=5`);
    assert.equal(busca.dados.profissionais.some((p) => p.profissional_id === b.id), false);
    const lista = (await adm.get('/api/admin/pessoas')).dados.pessoas;
    assert.equal(lista.find((p) => p.id === b.id).ativo, false);
    const re = await adm.post(`/api/admin/pessoas/${b.id}/codigo`);
    assert.equal(re.status, 200);
    const volta = await entrar(srv.base, re.dados.codigo, { ip: novoIp() });
    assert.equal((await volta.get('/api/eu')).dados.usuario.nome, 'Bruno Revogado', 'os dados da conta continuam');
    assert.equal((await adm.get('/api/admin/pessoas')).dados.pessoas.find((p) => p.id === b.id).ativo, true);
  });

  it('sessão vencida é recusada e o agendamento apaga sessões vencidas e tentativas antigas', async () => {
    const a = await nova('limpeza');
    const b = await nova('limpeza-ativa');
    const ipBloqueado = novoIp();
    for (let i = 0; i < MAX_FALHAS; i++) await tentarEntrar(srv.base, 'ZZZZ-ZZZZ-ZZZZ-ZZZZ', { ip: ipBloqueado });
    const ipAntigo = novoIp();
    await tentarEntrar(srv.base, 'ZZZZ-ZZZZ-ZZZZ-ZZZZ', { ip: ipAntigo });
    // Envelhece a sessão de A e a contagem de ipAntigo direto no banco.
    await srv.sql(`UPDATE sessoes SET expira_em = 1000 WHERE usuario_id = '${a.id}'`);
    await srv.sql("UPDATE tentativas_login SET janela_inicio = 1000 WHERE bloqueado_ate = 0");
    assert.equal((await a.get('/api/eu')).status, 401, 'sessão vencida não vale, mesmo antes da limpeza');
    const contar = async () => ({
      vencida: (await srv.sql(`SELECT COUNT(*) AS n FROM sessoes WHERE usuario_id = '${a.id}'`))[0].n,
      ativa: (await srv.sql(`SELECT COUNT(*) AS n FROM sessoes WHERE usuario_id = '${b.id}'`))[0].n,
      antigas: (await srv.sql('SELECT COUNT(*) AS n FROM tentativas_login WHERE janela_inicio = 1000'))[0].n,
      bloqueios: (await srv.sql(`SELECT COUNT(*) AS n FROM tentativas_login WHERE bloqueado_ate > ${Date.now()}`))[0].n,
    });
    const antes = await contar();
    assert.equal(antes.vencida, 1);
    assert.ok(antes.antigas >= 1 && antes.bloqueios >= 1, JSON.stringify(antes));
    const r = await fetch(`${srv.base}/__scheduled?cron=*+*+*+*+*`);
    assert.equal(r.status, 200);
    let depois = await contar();
    for (let i = 0; i < 10 && (depois.vencida || depois.antigas); i++) {
      await esperar(300);
      depois = await contar();
    }
    assert.equal(depois.vencida, 0, 'sessão vencida apagada');
    assert.equal(depois.antigas, 0, 'contagem antiga apagada');
    assert.equal(depois.ativa, 1, 'sessão válida continua');
    assert.equal(depois.bloqueios, antes.bloqueios, 'bloqueio em vigor continua');
    assert.equal((await tentarEntrar(srv.base, b.codigo, { ip: ipBloqueado })).status, 429);
  });

  it('administração gera novo código para outra pessoa e desconecta os aparelhos dela', async () => {
    const a = await nova('perdeu-codigo');
    const r = await adm.post(`/api/admin/pessoas/${a.id}/codigo`);
    assert.equal(r.status, 200);
    assert.equal((await a.get('/api/eu')).status, 401);
    assert.equal((await tentarEntrar(srv.base, a.codigo, { ip: novoIp() })).status, 401);
    assert.equal((await tentarEntrar(srv.base, r.dados.codigo, { ip: novoIp() })).status, 200);
    assert.equal((await adm.get('/api/eu')).status, 200, 'a administração continua conectada');
  });
});

describe('disponibilidade do profissional', () => {
  it('não deixa ficar online com pendências', async () => {
    const b = await nova('bia');
    const r = await b.post('/api/profissional/online', { online: true, lat: -20, lng: -46 });
    assert.equal(r.status, 409);
    assert.ok(r.dados.erro.pendencias.length >= 2);
  });

  it('busca respeita o raio e não expõe a posição exata do profissional', async () => {
    const R = regiao();
    const b = await nova('bruno');
    await profissional(b, { nome: 'Bruno Lima', local: R(3000, 0) });
    const a = await nova('alice');
    const cli = R();
    const q = (raio) => `/api/profissionais?categoria=eletricista&lat=${cli.lat}&lng=${cli.lng}&raio=${raio}`;
    let r = await a.get(q(2));
    assert.equal(r.dados.profissionais.length, 0);
    r = await a.get(q(5));
    assert.equal(r.dados.profissionais.length, 1);
    const p = r.dados.profissionais[0];
    assert.ok(Math.abs(p.distancia_m - 3000) < 30, `distância ${p.distancia_m}`);
    assert.equal(p.nome, 'Bruno L.');
    assert.equal(p.lat, Math.round(R(3000, 0).lat * 100) / 100);
    assert.equal(p.servico.preco_inicial_centavos, 8000);
    r = await a.get(`/api/profissionais?categoria=eletricista&lat=${cli.lat}&lng=${cli.lng}&raio=3`);
    assert.equal(r.status, 400);
  });

  it('sem sinal do aplicativo o profissional some da busca e volta ao abrir', async () => {
    const R = regiao();
    const b = await nova('bento');
    await profissional(b, { nome: 'Bento', local: R(500) });
    const a = await nova('aline');
    const q = `/api/profissionais?categoria=eletricista&lat=${R().lat}&lng=${R().lng}&raio=2`;
    assert.equal((await a.get(q)).dados.profissionais.length, 1);
    await esperar((SINAL_S + 1) * 1000);
    assert.equal((await a.get(q)).dados.profissionais.length, 0, 'continuou visível sem sinal');
    const e = await estado(b); // app aberto de novo
    assert.equal(e.profissional.recebendo, true);
    assert.equal((await a.get(q)).dados.profissionais.length, 1);
  });
});

describe('solicitação imediata', () => {
  it('fluxo completo com aceite e etapas, protegendo endereço e telefone', async () => {
    const R = regiao();
    const b = await nova('beto');
    const servico = await profissional(b, { nome: 'Beto Alves', local: R(1000) });
    const a = await nova('amanda');
    await perfil(a, 'Amanda Reis');
    const criar = await a.post('/api/pedidos', pedidoBase(R(), { profissional_id: (await b.get('/api/eu')).dados.usuario.id, servico_id: servico }));
    assert.equal(criar.status, 200, JSON.stringify(criar.dados));
    const id = criar.dados.pedido.id;
    assert.equal(criar.dados.pedido.status, 'buscando');
    assert.ok(criar.dados.pedido.oferta_expira_em > Date.now());

    const eb = await estado(b);
    assert.ok(eb.oferta, 'profissional não recebeu a oferta');
    assert.equal(eb.oferta.pedido_id, id);
    assert.equal(eb.oferta.endereco, undefined);
    assert.equal(eb.oferta.referencia, undefined);
    assert.equal(eb.oferta.cliente.telefone, undefined);
    assert.equal(eb.oferta.cliente.nome, 'Amanda');
    assert.equal(eb.oferta.bairro, 'Centro');
    assert.equal(eb.oferta.lat, Math.round(R().lat * 100) / 100);
    assert.ok(Math.abs(eb.oferta.distancia_m - 1000) < 20);

    // Antes do aceite o profissional não abre o pedido.
    assert.equal((await b.get(`/api/pedidos/${id}`)).status, 404);

    const ac = await b.post(`/api/ofertas/${eb.oferta.id}/aceitar`);
    assert.equal(ac.status, 200, JSON.stringify(ac.dados));
    assert.equal(ac.dados.pedido.status, 'aceito');
    assert.equal(ac.dados.pedido.endereco, 'Rua das Flores, 123');
    assert.equal(ac.dados.pedido.cliente.telefone, '5511988887777');

    const pa = await pedido(a, id);
    assert.equal(pa.pedido.status, 'aceito');
    assert.equal(pa.pedido.profissional.nome, 'Beto A.');
    assert.equal(pa.pedido.profissional.telefone, '5511988887777');
    assert.equal(pa.pedido.servico.preco_inicial_centavos, 8000);

    // O cliente não muda etapas.
    assert.equal((await a.post(`/api/pedidos/${id}/etapa`, { etapa: 'a_caminho' })).status, 404);
    for (const etapa of ['a_caminho', 'chegou', 'em_andamento']) {
      const r = await b.post(`/api/pedidos/${id}/etapa`, { etapa });
      assert.equal(r.status, 200, JSON.stringify(r.dados));
      assert.equal((await pedido(a, id)).pedido.status, etapa);
    }
    // Não volta etapa.
    assert.equal((await b.post(`/api/pedidos/${id}/etapa`, { etapa: 'chegou' })).status, 409);
    // Cliente não cancela depois de iniciado.
    assert.equal((await a.post(`/api/pedidos/${id}/cancelar`, {})).status, 409);
    const fim = await b.post(`/api/pedidos/${id}/etapa`, { etapa: 'concluido' });
    assert.equal(fim.status, 200);

    const depois = await pedido(b, id);
    assert.equal(depois.pedido.status, 'concluido');
    assert.equal(depois.pedido.endereco, null, 'endereço continuou visível após a conclusão');
    assert.equal(depois.pedido.cliente.telefone, null);
    assert.equal((await pedido(a, id)).pedido.profissional.telefone, null);
    const tipos = depois.eventos.map((e) => e.tipo);
    assert.deepEqual(tipos, ['criado', 'oferta_enviada', 'aceito', 'a_caminho', 'chegou', 'em_andamento', 'concluido']);

    const hist = await a.get('/api/historico');
    assert.equal(hist.dados.como_cliente[0].id, id);
    const histB = await b.get('/api/historico');
    assert.equal(histB.dados.como_profissional[0].id, id);
    assert.equal(histB.dados.ofertas_recebidas[0].status, 'aceita');
  });

  it('quem acabou de concluir volta a receber chamado imediato; o intervalo vale para agendamentos', async () => {
    const R = regiao();
    const b = await nova('bento');
    await profissional(b, { nome: 'Bento', local: R(700), duracao: 60, intervalo: 240 });
    const bId = (await b.get('/api/eu')).dados.usuario.id;
    const a = await nova('aurora');
    await perfil(a, 'Aurora');
    const id1 = (await a.post('/api/pedidos', pedidoBase(R(), { encaminhar: false }))).dados.pedido.id;
    const o1 = (await estado(b)).oferta;
    assert.equal(o1.pedido_id, id1);
    assert.equal((await b.post(`/api/ofertas/${o1.id}/aceitar`)).status, 200);
    for (const etapa of ['a_caminho', 'chegou', 'em_andamento', 'concluido']) {
      assert.equal((await b.post(`/api/pedidos/${id1}/etapa`, { etapa })).status, 200);
    }
    const concluidoEm = Date.now();

    // Chamado imediato logo depois: o profissional aparece na busca e recebe a oferta.
    const q = `/api/profissionais?categoria=eletricista&lat=${R().lat}&lng=${R().lng}&raio=5`;
    const busca = await a.get(q);
    assert.equal(busca.status, 200, JSON.stringify(busca.dados));
    assert.ok(busca.dados.profissionais.some((p) => p.profissional_id === bId), 'sumiu da busca depois de concluir');
    const id2 = (await a.post('/api/pedidos', pedidoBase(R(), { encaminhar: false }))).dados.pedido.id;
    const o2 = (await estado(b)).oferta;
    assert.equal(o2?.pedido_id, id2, 'não recebeu o chamado imediato depois de concluir');
    assert.equal((await b.post(`/api/ofertas/${o2.id}/recusar`)).status, 200);

    // Agendamento dentro das 4 h de intervalo depois da conclusão continua bloqueado.
    let inicio = Math.ceil((concluidoEm + 90 * 60000) / 1800000) * 1800000;
    if (inicio + 60 * 60000 < concluidoEm + 240 * 60000 && partesLocais(inicio, FUSO).minutosDoDia + 60 <= 1440) {
      const h = await a.get(
        `/api/horarios?categoria=eletricista&lat=${R().lat}&lng=${R().lng}&raio=5&data=${dataLocal(inicio)}` +
          `&fuso=${encodeURIComponent(FUSO)}&profissional=${bId}`,
      );
      assert.equal(h.status, 200, JSON.stringify(h.dados));
      assert.ok(!h.dados.horarios.some((x) => x.inicio === inicio), 'horário dentro do intervalo ficou livre');
    }
  });

  it('recusa encaminha ao próximo profissional por distância', async () => {
    const R = regiao();
    const b = await nova('bea');
    const c = await nova('caio');
    await profissional(b, { nome: 'Bea', local: R(800) });
    await profissional(c, { nome: 'Caio', local: R(1600) });
    const a = await nova('artur');
    await perfil(a, 'Artur');
    const criar = await a.post('/api/pedidos', pedidoBase(R()));
    const id = criar.dados.pedido.id;
    const eb = await estado(b);
    assert.ok(eb.oferta, 'o mais próximo deveria receber primeiro');
    assert.equal((await estado(c)).oferta, null);
    assert.equal((await b.post(`/api/ofertas/${eb.oferta.id}/recusar`)).status, 200);
    assert.equal((await estado(b)).oferta, null);
    const ec = await estado(c);
    assert.ok(ec.oferta, 'não encaminhou após a recusa');
    assert.equal(ec.oferta.pedido_id, id);
    assert.equal((await c.post(`/api/ofertas/${ec.oferta.id}/aceitar`)).status, 200);
    const p = await pedido(a, id);
    assert.equal(p.pedido.status, 'aceito');
    assert.equal(p.pedido.profissional.nome, 'Caio');
    assert.deepEqual(
      p.eventos.map((e) => e.tipo),
      ['criado', 'oferta_enviada', 'oferta_recusada', 'oferta_enviada', 'aceito'],
    );
    // Quem recusou não volta a receber o mesmo pedido.
    assert.equal((await b.post(`/api/ofertas/${eb.oferta.id}/aceitar`)).status, 409);
  });

  it('sem autorização de encaminhamento, a recusa encerra a busca', async () => {
    const R = regiao();
    const b = await nova('bel');
    const c = await nova('cris');
    const s = await profissional(b, { nome: 'Bel', local: R(500) });
    await profissional(c, { nome: 'Cris', local: R(900) });
    const a = await nova('aldo');
    await perfil(a, 'Aldo');
    const bId = (await b.get('/api/eu')).dados.usuario.id;
    const criar = await a.post('/api/pedidos', pedidoBase(R(), { profissional_id: bId, servico_id: s, encaminhar: false }));
    const eb = await estado(b);
    await b.post(`/api/ofertas/${eb.oferta.id}/recusar`);
    const p = await pedido(a, criar.dados.pedido.id);
    assert.equal(p.pedido.status, 'sem_profissional');
    assert.equal((await estado(c)).oferta, null, 'encaminhou sem autorização');
  });

  it('oferta expira em 60 s (3 s no teste) e segue para o próximo; sem mais ninguém, encerra', async () => {
    const R = regiao();
    const b = await nova('bia');
    const c = await nova('caua');
    await profissional(b, { nome: 'Bia', local: R(400) });
    await profissional(c, { nome: 'Caua', local: R(700) });
    const a = await nova('ana');
    await perfil(a, 'Ana');
    const id = (await a.post('/api/pedidos', pedidoBase(R()))).dados.pedido.id;
    const ofertaB = (await estado(b)).oferta;
    assert.ok(ofertaB);
    await esperar(OFERTA_S * 1000 + 600);
    await estado(c); // sinal do segundo profissional
    await estado(a); // consulta do cliente processa a expiração
    assert.equal((await estado(b)).oferta, null);
    assert.equal((await b.post(`/api/ofertas/${ofertaB.id}/aceitar`)).status, 409, 'aceitou oferta vencida');
    const ofertaC = (await estado(c)).oferta;
    assert.ok(ofertaC, 'não encaminhou após expirar');
    await esperar(OFERTA_S * 1000 + 600);
    await estado(a);
    const p = await pedido(a, id);
    assert.equal(p.pedido.status, 'sem_profissional');
    assert.deepEqual(
      p.eventos.map((e) => e.tipo),
      ['criado', 'oferta_enviada', 'oferta_expirada', 'oferta_enviada', 'oferta_expirada', 'sem_profissional'],
    );
  });

  it('o agendamento de 1 minuto (cron) expira ofertas com todos os aparelhos fechados', async () => {
    const R = regiao();
    const b = await nova('bianca');
    await profissional(b, { nome: 'Bianca', local: R(300) });
    const a = await nova('abel');
    await perfil(a, 'Abel');
    const id = (await a.post('/api/pedidos', pedidoBase(R()))).dados.pedido.id;
    await esperar(OFERTA_S * 1000 + 600);
    // Ninguém consultou o estado: o pedido continua em busca até o cron rodar.
    assert.equal((await pedido(a, id)).pedido.status, 'buscando');
    const r = await fetch(`${srv.base}/__scheduled?cron=*+*+*+*+*`);
    assert.equal(r.status, 200);
    let status;
    for (let i = 0; i < 20; i++) {
      status = (await pedido(a, id)).pedido.status;
      if (status !== 'buscando') break;
      await esperar(200);
    }
    assert.equal(status, 'sem_profissional');
  });

  it('respeita o preço inicial máximo no encaminhamento automático', async () => {
    const R = regiao();
    const caro = await nova('caro');
    const barato = await nova('barato');
    await profissional(caro, { nome: 'Caro', local: R(300), preco: 15000 });
    await profissional(barato, { nome: 'Barato', local: R(1500), preco: 8000 });
    const a = await nova('ari');
    await perfil(a, 'Ari');
    await a.post('/api/pedidos', pedidoBase(R(), { preco_max_centavos: 10000 }));
    assert.equal((await estado(caro)).oferta, null, 'ofereceu acima do teto');
    assert.ok((await estado(barato)).oferta);
  });

  it('quem é cliente e profissional não recebe o próprio pedido', async () => {
    const R = regiao();
    const a = await nova('duplo');
    await profissional(a, { nome: 'Duplo', local: R(100) });
    const id = (await a.post('/api/pedidos', pedidoBase(R()))).dados.pedido.id;
    const e = await estado(a);
    assert.equal(e.oferta, null);
    assert.equal((await pedido(a, id)).pedido.status, 'sem_profissional');
    const bId = (await a.get('/api/eu')).dados.usuario.id;
    const r = await a.post('/api/pedidos', pedidoBase(R(), { profissional_id: bId, servico_id: 'x' }));
    assert.equal(r.status, 400);
  });

  it('profissional que fica offline libera a oferta na hora', async () => {
    const R = regiao();
    const b = await nova('beni');
    const c = await nova('ciro');
    await profissional(b, { nome: 'Beni', local: R(200) });
    await profissional(c, { nome: 'Ciro', local: R(600) });
    const a = await nova('aya');
    await perfil(a, 'Aya');
    await a.post('/api/pedidos', pedidoBase(R()));
    assert.ok((await estado(b)).oferta);
    assert.equal((await b.post('/api/profissional/online', { online: false })).status, 200);
    assert.ok((await estado(c)).oferta, 'oferta ficou presa com profissional offline');
  });

  it('mesma chave não duplica pedido e só há uma busca por vez', async () => {
    const R = regiao();
    const b = await nova('bob');
    await profissional(b, { nome: 'Bob', local: R(200) });
    const a = await nova('ada');
    await perfil(a, 'Ada');
    const corpo = pedidoBase(R());
    const [r1, r2] = await Promise.all([a.post('/api/pedidos', corpo), a.post('/api/pedidos', corpo)]);
    assert.equal(r1.status, 200, JSON.stringify(r1.dados));
    assert.equal(r2.status, 200, JSON.stringify(r2.dados));
    assert.equal(r1.dados.pedido.id, r2.dados.pedido.id);
    const outro = await a.post('/api/pedidos', pedidoBase(R()));
    assert.equal(outro.status, 409);
    assert.equal(outro.dados.erro.codigo, 'busca_em_andamento');
  });

  it('dois toques simultâneos em aceitar resultam em um único aceite', async () => {
    const R = regiao();
    const b = await nova('bina');
    await profissional(b, { nome: 'Bina', local: R(200) });
    const a = await nova('aurea');
    await perfil(a, 'Aurea');
    await a.post('/api/pedidos', pedidoBase(R()));
    const o = (await estado(b)).oferta;
    const rs = await Promise.all([b.post(`/api/ofertas/${o.id}/aceitar`), b.post(`/api/ofertas/${o.id}/aceitar`)]);
    assert.deepEqual(rs.map((r) => r.status).sort(), [200, 409]);
  });

  it('dois clientes ao mesmo tempo: o profissional recebe uma oferta por vez', async () => {
    const R = regiao();
    const b = await nova('bara');
    await profissional(b, { nome: 'Bara', local: R(200) });
    const a1 = await nova('cli1');
    const a2 = await nova('cli2');
    await perfil(a1, 'Cliente Um');
    await perfil(a2, 'Cliente Dois');
    const [r1, r2] = await Promise.all([a1.post('/api/pedidos', pedidoBase(R())), a2.post('/api/pedidos', pedidoBase(R(50)))]);
    const status = [r1.dados.pedido.status, r2.dados.pedido.status].sort();
    assert.deepEqual(status, ['buscando', 'sem_profissional']);
  });

  it('validações de entrada', async () => {
    const R = regiao();
    const a = await nova('val');
    await perfil(a, 'Val');
    assert.equal((await a.post('/api/pedidos', pedidoBase(R(), { raio_km: 3 }))).status, 400);
    assert.equal((await a.post('/api/pedidos', pedidoBase(R(), { categoria: 'astronauta' }))).status, 400);
    assert.equal((await a.post('/api/pedidos', pedidoBase(R(), { endereco: '' }))).status, 400);
    assert.equal(
      (await a.post('/api/pedidos', pedidoBase(R(), { modo: 'agendado', inicio_agendado: Date.now() + 10 * 60000 }))).status,
      400,
      'aceitou agendamento sem antecedência',
    );
    const semPerfil = await nova('semperfil');
    assert.equal((await semPerfil.post('/api/pedidos', pedidoBase(R()))).status, 409);
  });
});

describe('agendamento', () => {
  it('lista horários, reserva e impede conflito na agenda', async () => {
    const R = regiao();
    const b = await nova('bianor');
    const s = await profissional(b, { nome: 'Bianor', local: R(500), duracao: 60, intervalo: 30 });
    const bId = (await b.get('/api/eu')).dados.usuario.id;
    const a = await nova('agenda');
    await perfil(a, 'Agenda');
    const dez = amanha(10);
    const data = dataLocal(dez);
    const qh = (extra = '') =>
      `/api/horarios?categoria=eletricista&lat=${R().lat}&lng=${R().lng}&raio=5&data=${data}&fuso=${encodeURIComponent(FUSO)}${extra}`;
    let h = await a.get(qh());
    assert.equal(h.status, 200, JSON.stringify(h.dados));
    assert.ok(h.dados.horarios.some((x) => x.inicio === dez), 'horário das 10h não apareceu');

    const criar = await a.post('/api/pedidos', pedidoBase(R(), { modo: 'agendado', inicio_agendado: dez, profissional_id: bId, servico_id: s }));
    assert.equal(criar.status, 200, JSON.stringify(criar.dados));
    const o = (await estado(b)).oferta;
    assert.equal(o.inicio_agendado, dez);
    assert.equal((await b.post(`/api/ofertas/${o.id}/aceitar`)).status, 200);

    // Bloco ocupado: 10:00 até 11:30 (60 min + 30 de intervalo). 9:00 termina às 10:30 -> conflita.
    h = await a.get(qh(`&profissional=${bId}`));
    const inicios = h.dados.horarios.map((x) => x.inicio);
    for (const hora of [9, 9.5, 10, 10.5, 11]) assert.ok(!inicios.includes(amanha(hora)), `${hora}h deveria estar ocupado`);
    assert.ok(inicios.includes(amanha(8.5)), '8h30 deveria estar livre');
    assert.ok(inicios.includes(amanha(11.5)), '11h30 deveria estar livre');

    // Outro cliente tenta o mesmo profissional às 10h30: não é elegível.
    const d = await nova('outro');
    await perfil(d, 'Outro Cliente');
    const conflito = await d.post(
      '/api/pedidos',
      pedidoBase(R(), { modo: 'agendado', inicio_agendado: amanha(10.5), profissional_id: bId, servico_id: s, encaminhar: false }),
    );
    assert.equal(conflito.dados.pedido.status, 'sem_profissional');

    // Cancelamento do cliente libera a agenda.
    const cancel = await a.post(`/api/pedidos/${criar.dados.pedido.id}/cancelar`, { motivo: 'Mudança de planos' });
    assert.equal(cancel.status, 200);
    h = await a.get(qh(`&profissional=${bId}`));
    assert.ok(h.dados.horarios.some((x) => x.inicio === dez), 'cancelamento não liberou a agenda');
  });

  it('respeita os horários semanais do profissional', async () => {
    const R = regiao();
    const b = await nova('bruna');
    const s = await profissional(b, {
      nome: 'Bruna',
      local: R(500),
      intervalos: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dia_semana: d, inicio_min: 14 * 60, fim_min: 18 * 60 })),
    });
    const bId = (await b.get('/api/eu')).dados.usuario.id;
    const a = await nova('agnes');
    await perfil(a, 'Agnes');
    const data = dataLocal(amanha(10));
    const h = await a.get(
      `/api/horarios?categoria=eletricista&lat=${R().lat}&lng=${R().lng}&raio=5&data=${data}&fuso=${encodeURIComponent(FUSO)}`,
    );
    const horas = h.dados.horarios.map((x) => partesLocais(x.inicio, FUSO).minutosDoDia / 60);
    assert.deepEqual(horas, [14, 14.5, 15, 15.5, 16, 16.5, 17]);
    const fora = await a.post(
      '/api/pedidos',
      pedidoBase(R(), { modo: 'agendado', inicio_agendado: amanha(10), profissional_id: bId, servico_id: s, encaminhar: false }),
    );
    assert.equal(fora.dados.pedido.status, 'sem_profissional');
  });

  it('conflito descoberto no aceite vira recusa automática e segue a fila', async () => {
    const R = regiao();
    const b = await nova('bosco');
    const c = await nova('celia');
    const s = await profissional(b, { nome: 'Bosco', local: R(300), duracao: 60, intervalo: 0 });
    await profissional(c, { nome: 'Celia', local: R(900) });
    const bId = (await b.get('/api/eu')).dados.usuario.id;
    // Reserva agendada de Bosco para daqui a pouco.
    const a1 = await nova('primeiro');
    await perfil(a1, 'Primeiro');
    // Entre 1h30 e 3h à frente, sem atravessar a meia-noite local.
    let inicio = Math.ceil((Date.now() + 90 * 60000) / 1800000) * 1800000;
    while (partesLocais(inicio, FUSO).minutosDoDia + 60 > 1440) inicio += 1800000;
    await a1.post('/api/pedidos', pedidoBase(R(), { modo: 'agendado', inicio_agendado: inicio, profissional_id: bId, servico_id: s, encaminhar: false }));
    const o1 = (await estado(b)).oferta;
    assert.equal((await b.post(`/api/ofertas/${o1.id}/aceitar`)).status, 200);
    // Pedido imediato cabe na agenda quando é oferecido...
    const a2 = await nova('segundo');
    await perfil(a2, 'Segundo');
    const id2 = (await a2.post('/api/pedidos', pedidoBase(R()))).dados.pedido.id;
    const o2 = (await estado(b)).oferta;
    assert.equal(o2.pedido_id, id2);
    // ...mas Bosco aumenta o intervalo antes de aceitar e o bloco passa a colidir.
    await b.put('/api/profissional', { intervalo_min: 240 });
    const ac = await b.post(`/api/ofertas/${o2.id}/aceitar`);
    assert.equal(ac.status, 409);
    assert.equal(ac.dados.erro.codigo, 'conflito_agenda');
    await estado(c);
    assert.equal((await estado(c)).oferta?.pedido_id, id2, 'não seguiu para o próximo após o conflito');
  });
});

describe('cancelamento e proteção dos dados', () => {
  it('cliente cancela durante a busca e a oferta some do profissional', async () => {
    const R = regiao();
    const b = await nova('baltazar');
    await profissional(b, { nome: 'Baltazar', local: R(300) });
    const a = await nova('arlete');
    await perfil(a, 'Arlete');
    const id = (await a.post('/api/pedidos', pedidoBase(R()))).dados.pedido.id;
    const o = (await estado(b)).oferta;
    assert.ok(o);
    const c = await a.post(`/api/pedidos/${id}/cancelar`, { motivo: 'Resolvi sozinho' });
    assert.equal(c.status, 200);
    assert.equal(c.dados.pedido.status, 'cancelado');
    assert.equal((await estado(b)).oferta, null);
    assert.equal((await b.post(`/api/ofertas/${o.id}/aceitar`)).status, 409);
  });

  it('profissional cancela depois do aceite e perde acesso ao endereço', async () => {
    const R = regiao();
    const b = await nova('bernardo');
    await profissional(b, { nome: 'Bernardo', local: R(300) });
    const a = await nova('alma');
    await perfil(a, 'Alma');
    const id = (await a.post('/api/pedidos', pedidoBase(R()))).dados.pedido.id;
    const o = (await estado(b)).oferta;
    await b.post(`/api/ofertas/${o.id}/aceitar`);
    assert.equal((await pedido(b, id)).pedido.endereco, 'Rua das Flores, 123');
    const c = await b.post(`/api/pedidos/${id}/cancelar`, { motivo: 'Imprevisto' });
    assert.equal(c.status, 200);
    const vb = await pedido(b, id);
    assert.equal(vb.pedido.status, 'cancelado');
    assert.equal(vb.pedido.endereco, null);
    assert.equal(vb.pedido.cliente.telefone, null);
    const va = await pedido(a, id);
    assert.equal(va.pedido.cancelado_por, 'profissional');
    assert.equal(va.pedido.profissional.telefone, null);
    // Pode fazer nova busca depois.
    assert.equal((await a.post('/api/pedidos', pedidoBase(R()))).status, 200);
  });

  it('terceiros não veem nem alteram pedidos alheios', async () => {
    const R = regiao();
    const b = await nova('basilio');
    const c = await nova('intruso');
    await profissional(b, { nome: 'Basilio', local: R(300) });
    await perfil(c, 'Intruso');
    const a = await nova('aurora');
    await perfil(a, 'Aurora');
    const id = (await a.post('/api/pedidos', pedidoBase(R()))).dados.pedido.id;
    const o = (await estado(b)).oferta;
    assert.equal((await c.get(`/api/pedidos/${id}`)).status, 404);
    assert.equal((await c.post(`/api/pedidos/${id}/cancelar`, {})).status, 404);
    assert.equal((await c.post(`/api/ofertas/${o.id}/aceitar`)).status, 404);
    assert.equal((await c.post(`/api/ofertas/${o.id}/recusar`)).status, 404);
    await b.post(`/api/ofertas/${o.id}/aceitar`);
    assert.equal((await c.post(`/api/pedidos/${id}/etapa`, { etapa: 'a_caminho' })).status, 404);
    assert.equal((await c.get(`/api/pedidos/${id}`)).status, 404);
    const hc = await c.get('/api/historico');
    assert.equal(hc.dados.como_cliente.length, 0);
    assert.equal(hc.dados.como_profissional.length, 0);
    const ec = await estado(c);
    assert.equal(ec.pedidos.length + ec.atendimentos.length, 0);
    // O profissional não edita serviço de outra pessoa.
    const sB = (await b.get('/api/profissional')).dados.servicos[0].id;
    assert.equal((await c.del(`/api/servicos/${sB}`)).status, 404);
  });
});
