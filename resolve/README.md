# Resolve 3.0

Aplicativo instalável (PWA) para contratar e oferecer serviços entre celulares diferentes, no modelo de chamado com aceite: o cliente pede, o profissional elegível mais próximo recebe o chamado e tem 60 segundos para aceitar ou recusar. Servidor em Cloudflare Workers, banco de dados D1.

Piloto privado: só entra quem recebeu um convite com código de acesso. O login é do próprio app, sem serviço externo e sem custo.

- Especificação revisada, com o que mudou em relação ao pedido original e o que ainda depende de decisão: [ESPECIFICACAO.md](ESPECIFICACAO.md)
- Capturas de tela do teste com duas sessões (cliente e profissional): [docs/capturas](docs/capturas)

## Situação

| Item | Situação |
|---|---|
| Aplicativo (cliente e profissional) | pronto, testado localmente com duas sessões |
| Publicação no endereço atual (chatgpt.site) | não feita, ver "Endereço atual" |
| Publicação na Cloudflare | feita em 23/12/2026, no plano gratuito; o endereço não fica neste repositório, que é público |
| Teste em celulares reais | não feito |

## Rodar no computador

Requisito: Node.js 22.19 ou mais recente (exigência do Wrangler 4.176).

```
cd resolve
npm install
npm run dev
```

Em outro terminal, crie o acesso de administração no banco local:

```
npm run acesso -- --local --admin --url http://localhost:8787
```

Abra o link mostrado (ou http://localhost:8787 e digite o código). Para simular dois celulares, gere um convite em Perfil > Pessoas do piloto e abra o link numa janela independente (anônima ou outro navegador).

## Testes

```
npm test                     # unidades: distância, agenda, códigos de acesso, arquivos embutidos, modo sem conexão (25 testes)
npm run test:api             # API com contas independentes, encaminhamento com três contas e acesso por código (36 testes)
npm run test:e2e             # navegador com duas sessões (cliente e profissional) e telas de acesso (13 testes)
npm run test:e2e:publicacao  # os mesmos testes de navegador no modo de publicação, com os arquivos embutidos (13 testes)
```

Os testes de API e de navegador sobem um servidor local com banco vazio a cada execução, criam a administração com o mesmo script do primeiro acesso em produção e usam prazos curtos (3 s e 15 s) no lugar dos 60 s. Para gerar capturas de tela com o mapa real, defina `MAPA_REAL=1` e `CAPTURAS_DIR` com a pasta de destino.

## Publicar na Cloudflare

Usa só o plano gratuito: Workers, banco D1 e o endereço `workers.dev`. A página oficial de criação de conta não menciona cartão; toda conta começa no plano gratuito.

1. Criar uma conta gratuita em https://dash.cloudflare.com/sign-up
2. Entrar pelo terminal: `npx wrangler login`, ou definir `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID`. Um token próprio (perfil > API tokens > Create Token, token personalizado com política de conta) precisa só de Workers Scripts: Edit, D1: Edit e Account Settings: Read.
3. Conta nova não tem o endereço `workers.dev`: abra uma vez a página Workers & Pages do painel (https://dash.cloudflare.com/?to=/:account/workers/workers-and-pages), que o cria sozinha. Também dá para criar pela API (`PUT /accounts/<conta>/workers/subdomain`), como foi feito no piloto.
4. Criar o banco: `npx wrangler d1 create resolve`. Não é preciso copiar o identificador: os scripts encontram o banco pelo nome, e o `wrangler.jsonc` fica sem dados da conta.
5. Criar as tabelas: `npm run db:migrar:remoto`
6. Publicar: `npm run deploy`. O endereço será parecido com `https://resolve.<seu-subdominio>.workers.dev`.
7. Criar o acesso de administração, trocando o endereço pelo do passo 6:

   ```
   npm run acesso -- --remoto --admin --url https://resolve.<seu-subdominio>.workers.dev
   ```

   O código e o link aparecem uma única vez (o banco guarda só o resumo do código).
8. Abrir o link no celular, preencher nome e telefone e, em Perfil > Acesso, tocar em "Gerar novo código". O código mostrado no terminal deixa de valer e o novo fica só com você.

Na publicação, os arquivos de `public/` vão embutidos no próprio Worker (`src/producao.js`, montado por `scripts/publicar.mjs`). O envio separado de arquivos estáticos da Cloudflare usa uma autorização temporária própria, e proxies que reescrevem o cabeçalho `Authorization` fazem esse envio falhar; foi o que aconteceu na primeira tentativa de publicação do piloto. Embutidos, os arquivos seguem com o Worker numa única chamada. No computador e nos testes, o binding `ASSETS` continua em uso; `npm run test:e2e:publicacao` confere o modo de publicação no navegador.

### Limites do plano gratuito

Conferidos na documentação oficial em 23/12/2026 ([Workers](https://developers.cloudflare.com/workers/platform/limits/), [D1](https://developers.cloudflare.com/d1/platform/pricing/)):

| Recurso | Limite | Uso estimado no piloto |
|---|---|---|
| Requisições ao Worker | 100.000 por dia | cerca de 17.300 com dois celulares abertos 12 horas por dia, consultando a cada 5 s; o agendamento soma até 1.440 execuções por dia |
| Banco D1 | 5 milhões de linhas lidas e 100.000 gravadas por dia, 5 GB | bem abaixo |
| CPU por requisição | 10 ms | a consulta de horários livres mediu 1,3 ms com 1 profissional e 12 ms com 10 (computador de desenvolvimento) |
| Agendamentos (cron) | 5 por conta | 1 |

Passando de um limite diário, o serviço responde com erro até a renovação, às 00:00 UTC (21h em Brasília). Antes de passar de alguns profissionais, a consulta de horários precisa de otimização por causa do limite de CPU.

### Convidar a segunda pessoa

No app: Perfil > Pessoas do piloto > Convidar pessoa. Escreva como você identifica a pessoa e toque em "Gerar convite". Envie o link por um canal de confiança: no celular, o botão "Enviar convite" abre o compartilhamento do sistema (WhatsApp, e-mail e outros); no computador, use "Copiar link de convite". O código aparece só nessa hora; se perder, gere um novo na mesma lista.

Na lista também é possível gerar novo código para alguém (os aparelhos da pessoa são desconectados) e revogar o acesso. Quem tem o acesso revogado sai do app na atualização seguinte (até 5 segundos com o app aberto); os pedidos e atendimentos ficam no histórico.

### Recuperar o acesso de administração

Se o código de administração se perder e não houver aparelho conectado:

```
npm run acesso -- --remoto --listar
npm run acesso -- --remoto --redefinir <ID> --url https://resolve.<seu-subdominio>.workers.dev
```

### Instalar no celular

- Android (Chrome): abrir o endereço e tocar em menu ⋮ > "Instalar app" ou "Adicionar à tela inicial".
- iPhone (Safari): abrir o endereço e tocar em Compartilhar > "Adicionar à Tela de Início". O app instalado pode não aproveitar a entrada feita no Safari e pedir o código uma vez: basta digitar o mesmo código do convite [VERIFICAR no aparelho].

A tela Perfil do app repete essas instruções.

## Endereço atual (chatgpt.site)

O endereço `resolve-servicos.nuttyprawn16.chatgpt.site` pede login do ChatGPT e é administrado pela plataforma do ChatGPT. Daqui não foi possível ler o código publicado lá, publicar nesse endereço nem usar a autenticação do "Sites". Por isso:

- o login é do próprio app (código de acesso) e fica em `src/auth.js`, sem depender da plataforma;
- manter o endereço atual exige que alguém com acesso à conta do ChatGPT publique esta pasta por lá, se a plataforma aceitar Worker com D1 [CONFIRMAR];
- a alternativa é publicar na Cloudflare (acima) e, se quiser, apontar um domínio próprio.

## Organização do código

| Caminho | Conteúdo |
|---|---|
| `src/worker.js` | o Worker: rotas da API, arquivos da interface, cabeçalhos de segurança, tarefa agendada |
| `src/index.js` | entrada do desenvolvimento e dos testes (arquivos pelo binding `ASSETS`) |
| `src/producao.js`, `src/publico.js` | entrada da publicação, com os arquivos de `public/` embutidos, e a entrega desses arquivos |
| `src/rotas.js` | rotas da API (todas exigem sessão, exceto `/api/saude`, `/api/entrar` e `/api/sair`) |
| `src/auth.js` | entrada com código, sessão em cookie, limite de tentativas, saída |
| `src/codigos.js` | geração e conferência dos códigos de acesso e dos valores de sessão |
| `src/acessos.js` | novo código, convite, lista de pessoas e revogação (administração) |
| `scripts/acesso.mjs` | primeiro acesso e recuperação, direto no banco pelo wrangler |
| `scripts/publicar.mjs`, `scripts/producao.mjs` | publicação: gera os arquivos embutidos e a configuração com o banco encontrado pelo nome (os dois ficam fora do Git) |
| `src/despacho.js` | escolha do próximo profissional elegível, criação e expiração de chamados |
| `src/dominio.js` | pedidos, aceite, recusa, cancelamento, etapas, agenda e histórico |
| `src/visoes.js` | o que cada lado pode ver (endereço e telefone só depois do aceite) |
| `src/agenda.js`, `src/geo.js` | fuso horário, horários livres, distância em linha reta |
| `migrations/0001_inicial.sql` | tabelas do D1 |
| `public/` | interface (Preact e htm, mapa Leaflet com OpenStreetMap), service worker, ícones |
| `test/` | testes de unidade, de API e de navegador |

Concorrência: o D1 executa cada `batch()` como uma transação única, que é aplicada inteira ou descartada inteira. O aceite usa comandos condicionais e índices únicos, de modo que dois toques simultâneos, dois clientes ao mesmo tempo ou um chamado vencido não geram duas reservas.

Prazos: o servidor confere a validade dos chamados a cada consulta dos aparelhos (a cada 5 segundos com o app aberto) e, como garantia, numa tarefa agendada que roda a cada minuto. A mesma tarefa apaga sessões vencidas e contagens antigas de tentativas de login.

## Segurança do acesso

- Código de acesso: 16 caracteres sorteados (80 bits), sem letras que se confundem (I, L, O e U). O banco guarda só o resumo SHA-256; o código aparece uma vez, no convite ou ao gerar um novo.
- Sessão: cookie `HttpOnly`, `Secure`, `SameSite=Lax`, com prefixo `__Host-`, válido por 90 dias. O banco guarda só o resumo do valor. Sair, gerar novo código ou ter o acesso revogado encerra a sessão no servidor.
- Tentativas: 10 códigos errados em 15 minutos bloqueiam o IP por 15 minutos, mesmo com o código certo. A documentação da Cloudflare não diz se o cabeçalho de IP pode ser falsificado pelo aparelho [VERIFICAR]; ainda assim, adivinhar um código de 80 bits é impraticável mesmo sem bloqueio.
- Alterações exigem JSON e são recusadas quando vêm de outro site (cabeçalho `Origin`).
- O que o login não cobre: quem tiver o código, por exemplo no histórico de uma conversa, entra como a pessoa. Cada código deve ser guardado como uma senha; na dúvida, gere outro.

## Configuração (`vars` em `wrangler.jsonc`)

| Variável | Padrão | Uso |
|---|---|---|
| `OFERTA_SEGUNDOS` | 60 | prazo para o profissional responder ao chamado |
| `SINAL_SEGUNDOS` | 30 | sem sinal do app por esse tempo, o profissional deixa de receber chamados |
| `ONLINE_EXPIRA_MINUTOS` | 10 | sem o app aberto por esse tempo, o status volta para offline |
| `MAX_TENTATIVAS` | 5 | quantos profissionais o encaminhamento tenta, no máximo |
| `ANTECEDENCIA_MINUTOS` | 60 | antecedência mínima de um agendamento |
| `HORIZONTE_DIAS` | 30 | até quantos dias à frente é possível agendar |
| `SESSAO_DIAS` | 90 | por quanto tempo cada aparelho fica conectado depois de entrar com o código |
| `LOGIN_MAX_FALHAS` | 10 | códigos errados, por IP, que levam ao bloqueio |
| `LOGIN_BLOQUEIO_MINUTOS` | 15 | janela de contagem e duração do bloqueio |

## Limites do piloto

- O chamado só chega com o app aberto na tela. Notificação com o app fechado ficou fora do escopo.
- No iPhone, o app instalado na tela inicial abre em janela própria e pode pedir o código uma vez [VERIFICAR no aparelho].
- Não há recuperação de código por e-mail: quem perder o código pede um novo à administração; a administração recupera o próprio acesso pelo script (acima).
- A distância é em linha reta, não pelo trajeto nas ruas.
- O mapa carrega os blocos direto do OpenStreetMap, sem guardar cópia, como pede a política de uso deles. Para abrir ao público será preciso um provedor de mapas com plano de uso.
