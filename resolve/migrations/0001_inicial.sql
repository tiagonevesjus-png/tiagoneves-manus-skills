-- Resolve 3.0: esquema inicial (Cloudflare D1 / SQLite)
-- Datas e horas em milissegundos desde 1970 (UTC). Valores em centavos.

-- Cada pessoa entra com um código de acesso pessoal, recebido no convite.
CREATE TABLE usuarios (
  id TEXT PRIMARY KEY,
  -- Como quem convidou identifica a pessoa (aparece só na administração).
  rotulo TEXT NOT NULL DEFAULT '',
  nome TEXT NOT NULL DEFAULT '',
  telefone TEXT NOT NULL DEFAULT '',
  admin INTEGER NOT NULL DEFAULT 0 CHECK (admin IN (0, 1)),
  -- SHA-256 do código de acesso. O código em si nunca é gravado.
  codigo_hash TEXT UNIQUE,
  codigo_criado_em INTEGER,
  ultimo_acesso INTEGER,
  -- Preenchido quando a administração revoga o acesso (o código é apagado junto).
  revogado_em INTEGER,
  criado_em INTEGER NOT NULL,
  atualizado_em INTEGER NOT NULL
);

-- Sessões abertas em cada aparelho. O id é o SHA-256 do valor do cookie.
CREATE TABLE sessoes (
  id TEXT PRIMARY KEY,
  usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  criada_em INTEGER NOT NULL,
  expira_em INTEGER NOT NULL,
  ultimo_uso INTEGER NOT NULL
);
CREATE INDEX idx_sessoes_usuario ON sessoes (usuario_id);
CREATE INDEX idx_sessoes_expira ON sessoes (expira_em);

-- Tentativas de entrada com código errado, por IP (guardado como SHA-256).
CREATE TABLE tentativas_login (
  chave TEXT PRIMARY KEY,
  falhas INTEGER NOT NULL,
  janela_inicio INTEGER NOT NULL,
  bloqueado_ate INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE profissionais (
  usuario_id TEXT PRIMARY KEY REFERENCES usuarios(id),
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  online INTEGER NOT NULL DEFAULT 0 CHECK (online IN (0, 1)),
  -- Último sinal do aplicativo aberto. Sem sinal recente o profissional não recebe chamados.
  ultimo_sinal INTEGER,
  online_desde INTEGER,
  lat REAL,
  lng REAL,
  fuso TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
  -- Intervalo reservado depois de cada atendimento (deslocamento e folga).
  intervalo_min INTEGER NOT NULL DEFAULT 30 CHECK (intervalo_min BETWEEN 0 AND 240),
  criado_em INTEGER NOT NULL,
  atualizado_em INTEGER NOT NULL
);
CREATE INDEX idx_prof_online ON profissionais (online, ativo, ultimo_sinal);

CREATE TABLE servicos (
  id TEXT PRIMARY KEY,
  profissional_id TEXT NOT NULL REFERENCES usuarios(id),
  categoria TEXT NOT NULL,
  titulo TEXT NOT NULL,
  descricao TEXT NOT NULL DEFAULT '',
  preco_inicial_centavos INTEGER NOT NULL CHECK (preco_inicial_centavos >= 0),
  duracao_min INTEGER NOT NULL CHECK (duracao_min BETWEEN 15 AND 720),
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  criado_em INTEGER NOT NULL,
  atualizado_em INTEGER NOT NULL
);
CREATE INDEX idx_servicos_prof ON servicos (profissional_id, ativo);
CREATE INDEX idx_servicos_cat ON servicos (categoria, ativo);

-- Horários semanais de atendimento, no fuso do profissional.
CREATE TABLE disponibilidade (
  profissional_id TEXT NOT NULL REFERENCES usuarios(id),
  dia_semana INTEGER NOT NULL CHECK (dia_semana BETWEEN 0 AND 6),
  inicio_min INTEGER NOT NULL CHECK (inicio_min BETWEEN 0 AND 1439),
  fim_min INTEGER NOT NULL CHECK (fim_min BETWEEN 1 AND 1440),
  PRIMARY KEY (profissional_id, dia_semana, inicio_min),
  CHECK (fim_min > inicio_min)
);

CREATE TABLE pedidos (
  id TEXT PRIMARY KEY,
  cliente_id TEXT NOT NULL REFERENCES usuarios(id),
  -- Chave gerada no aparelho: repetir o envio não duplica o pedido.
  chave TEXT NOT NULL,
  categoria TEXT NOT NULL,
  modo TEXT NOT NULL CHECK (modo IN ('imediato', 'agendado')),
  inicio_agendado INTEGER,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  endereco TEXT NOT NULL,
  bairro TEXT NOT NULL,
  referencia TEXT NOT NULL DEFAULT '',
  observacoes TEXT NOT NULL DEFAULT '',
  raio_km INTEGER NOT NULL CHECK (raio_km IN (2, 5, 10, 20)),
  preco_max_centavos INTEGER NOT NULL CHECK (preco_max_centavos >= 0),
  encaminhar INTEGER NOT NULL DEFAULT 1 CHECK (encaminhar IN (0, 1)),
  max_tentativas INTEGER NOT NULL,
  profissional_escolhido_id TEXT REFERENCES usuarios(id),
  servico_escolhido_id TEXT REFERENCES servicos(id),
  status TEXT NOT NULL CHECK (status IN ('buscando', 'sem_profissional', 'aceito', 'a_caminho', 'chegou', 'em_andamento', 'concluido', 'cancelado')),
  tentativas INTEGER NOT NULL DEFAULT 0,
  profissional_id TEXT REFERENCES usuarios(id),
  servico_id TEXT REFERENCES servicos(id),
  servico_titulo TEXT,
  preco_inicial_centavos INTEGER,
  duracao_min INTEGER,
  cancelado_por TEXT CHECK (cancelado_por IN ('cliente', 'profissional', 'sistema')),
  motivo_cancelamento TEXT,
  criado_em INTEGER NOT NULL,
  atualizado_em INTEGER NOT NULL,
  aceito_em INTEGER,
  a_caminho_em INTEGER,
  chegou_em INTEGER,
  em_andamento_em INTEGER,
  concluido_em INTEGER,
  cancelado_em INTEGER,
  encerrado_busca_em INTEGER,
  versao INTEGER NOT NULL DEFAULT 0,
  UNIQUE (cliente_id, chave),
  CHECK ((modo = 'agendado') = (inicio_agendado IS NOT NULL))
);
CREATE INDEX idx_pedidos_cliente ON pedidos (cliente_id, criado_em);
CREATE INDEX idx_pedidos_prof ON pedidos (profissional_id, status);
CREATE INDEX idx_pedidos_status ON pedidos (status);

CREATE TABLE ofertas (
  id TEXT PRIMARY KEY,
  pedido_id TEXT NOT NULL REFERENCES pedidos(id),
  profissional_id TEXT NOT NULL REFERENCES usuarios(id),
  servico_id TEXT NOT NULL REFERENCES servicos(id),
  ordem INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pendente', 'aceita', 'recusada', 'expirada', 'cancelada', 'conflito')),
  distancia_m INTEGER NOT NULL,
  preco_inicial_centavos INTEGER NOT NULL,
  duracao_min INTEGER NOT NULL,
  servico_titulo TEXT NOT NULL,
  criada_em INTEGER NOT NULL,
  expira_em INTEGER NOT NULL,
  respondida_em INTEGER,
  -- O mesmo pedido nunca volta para quem já recebeu.
  UNIQUE (pedido_id, profissional_id)
);
-- No máximo uma oferta pendente por pedido e por profissional: o banco barra disputas simultâneas.
CREATE UNIQUE INDEX uq_oferta_pendente_pedido ON ofertas (pedido_id) WHERE status = 'pendente';
CREATE UNIQUE INDEX uq_oferta_pendente_prof ON ofertas (profissional_id) WHERE status = 'pendente';
CREATE INDEX idx_ofertas_venc ON ofertas (status, expira_em);
CREATE INDEX idx_ofertas_prof ON ofertas (profissional_id, criada_em);

-- Blocos ocupados na agenda do profissional (atendimento + intervalo).
CREATE TABLE reservas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pedido_id TEXT NOT NULL REFERENCES pedidos(id),
  profissional_id TEXT NOT NULL REFERENCES usuarios(id),
  inicio INTEGER NOT NULL,
  fim INTEGER NOT NULL,
  ativa INTEGER NOT NULL DEFAULT 1 CHECK (ativa IN (0, 1)),
  CHECK (fim > inicio)
);
CREATE UNIQUE INDEX uq_reserva_ativa_pedido ON reservas (pedido_id) WHERE ativa = 1;
CREATE INDEX idx_reservas_prof ON reservas (profissional_id, ativa, inicio, fim);

-- Linha do tempo de cada pedido.
CREATE TABLE eventos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pedido_id TEXT NOT NULL REFERENCES pedidos(id),
  ator_id TEXT,
  tipo TEXT NOT NULL,
  detalhe TEXT NOT NULL DEFAULT '',
  criado_em INTEGER NOT NULL
);
CREATE INDEX idx_eventos_pedido ON eventos (pedido_id, id);
