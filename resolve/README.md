# Resolve 3.0

Aplicativo instalável (PWA) para contratar e oferecer serviços entre celulares diferentes, no modelo de chamado com aceite: o cliente pede, o profissional elegível mais próximo recebe o chamado e tem 60 segundos para aceitar ou recusar. Servidor em Cloudflare Workers, banco de dados D1.

Piloto privado: só entram os e-mails autorizados.

- Especificação revisada, com o que mudou em relação ao pedido original e o que ainda depende de decisão: [ESPECIFICACAO.md](ESPECIFICACAO.md)
- Capturas de tela do teste com duas sessões (cliente e profissional): [docs/capturas](docs/capturas)

## Situação

| Item | Situação |
|---|---|
| Aplicativo (cliente e profissional) | pronto, testado localmente com duas sessões |
| Publicação no endereço atual (chatgpt.site) | não feita, ver "Endereço atual" |
| Publicação na Cloudflare | não feita, depende de uma conta (passo a passo abaixo) |
| Teste em celulares reais | não feito |

## Rodar no computador

Requisito: Node.js 22.19 ou mais recente (exigência do Wrangler 4.176).

```
cd resolve
npm install
npm run dev
```

Abra http://localhost:8787. Em modo de desenvolvimento o app pede um e-mail de teste no lugar do login. Para simular dois celulares, use duas janelas independentes (uma normal e outra anônima, ou dois navegadores), cada uma com um e-mail.

O modo de desenvolvimento só funciona em `localhost` e fica desligado quando o Access está configurado.

## Testes

```
npm test           # unidades: distância, agenda, login, lista do modo sem conexão (20 testes)
npm run test:api   # API com contas independentes, inclusive uma terceira para o encaminhamento (26 testes)
npm run test:e2e   # navegador com duas sessões, cliente e profissional (8 testes)
```

Os testes de API e de navegador sobem um servidor local com banco vazio a cada execução e usam prazos curtos (3 s e 15 s) no lugar dos 60 s. Para gerar capturas de tela com o mapa real, defina `MAPA_REAL=1` e `CAPTURAS_DIR` com a pasta de destino.

## Publicar na Cloudflare

Precisa de uma conta Cloudflare. Confira os limites do plano escolhido antes de abrir o uso a mais pessoas [VERIFICAR].

1. Entrar na conta: `npx wrangler login` (ou definir `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID`).
2. Criar o banco: `npx wrangler d1 create resolve` e copiar o `database_id` mostrado para `wrangler.jsonc`.
3. Criar as tabelas: `npm run db:migrar:remoto`
4. Publicar: `npm run deploy`. O endereço será parecido com `https://resolve.<sua-conta>.workers.dev`. Até o passo 7, o servidor recusa todos os acessos.
5. Ativar o Zero Trust (é o serviço que faz o login):
   - no painel, abrir Zero Trust, escolher o nome da equipe (vira `<nome>.cloudflareaccess.com`) e o plano Free. Segundo a documentação da Cloudflare, os dados de pagamento são pedidos mesmo no plano Free, sem cobrança;
   - em Integrations > Identity providers, adicionar "One-time PIN" (login por código enviado ao e-mail). Organizações novas não vêm com ele ativado.
6. Proteger o endereço com o Access:
   - criar uma aplicação para o endereço do Worker, com uma política que permita só os e-mails do piloto e o login "One-time PIN";
   - para o endereço `workers.dev`, seguir a página oficial "Manage access to workers.dev": https://developers.cloudflare.com/workers/configuration/routing/workers-dev/
   - em Access controls > Applications > (editar a aplicação) > Additional settings, copiar o "Application Audience (AUD) Tag".
7. Gravar os dados do Access e a lista de e-mails como segredos do Worker (ficam fora do repositório):
   - `npx wrangler secret put ACCESS_TEAM_DOMAIN` e digitar `<nome>.cloudflareaccess.com`
   - `npx wrangler secret put ACCESS_AUD` e colar o AUD Tag
   - `npx wrangler secret put ALLOWED_EMAILS` e digitar os e-mails separados por vírgula (segunda trava, conferida pelo próprio Worker)
8. Publicar de novo: `npm run deploy`

Sem `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD` e `ALLOWED_EMAILS`, o servidor recusa todos os acessos.

### Convidar a segunda pessoa

Inclua o e-mail dela nos dois lugares: na política do Access e no segredo `ALLOWED_EMAILS` (`npx wrangler secret put ALLOWED_EMAILS` com a lista completa). No primeiro acesso ela recebe um código por e-mail.

### Instalar no celular

- Android (Chrome): abrir o endereço e tocar em menu ⋮ > "Instalar app" ou "Adicionar à tela inicial".
- iPhone (Safari): abrir o endereço e tocar em Compartilhar > "Adicionar à Tela de Início".

A tela Perfil do app repete essas instruções.

## Endereço atual (chatgpt.site)

O endereço `resolve-servicos.nuttyprawn16.chatgpt.site` pede login do ChatGPT e é administrado pela plataforma do ChatGPT. Daqui não foi possível ler o código publicado lá, publicar nesse endereço nem usar a autenticação do "Sites". Por isso:

- o login usa Cloudflare Access e ficou isolado em `src/auth.js`. Se a plataforma do endereço atual entregar ao servidor a identificação do usuário, só essa função precisa mudar;
- manter o endereço atual exige que alguém com acesso à conta do ChatGPT publique esta pasta por lá, se a plataforma aceitar Worker com D1 [CONFIRMAR];
- a alternativa é publicar na Cloudflare (acima) e, se quiser, apontar um domínio próprio.

## Organização do código

| Caminho | Conteúdo |
|---|---|
| `src/index.js` | entrada do Worker, cabeçalhos de segurança, tarefa agendada |
| `src/rotas.js` | rotas da API (todas exigem login, exceto `/api/saude`) |
| `src/auth.js` | validação do token do Access (assinatura, `aud`, `iss`, `exp`, `nbf`) e da lista de e-mails |
| `src/despacho.js` | escolha do próximo profissional elegível, criação e expiração de chamados |
| `src/dominio.js` | pedidos, aceite, recusa, cancelamento, etapas, agenda e histórico |
| `src/visoes.js` | o que cada lado pode ver (endereço e telefone só depois do aceite) |
| `src/agenda.js`, `src/geo.js` | fuso horário, horários livres, distância em linha reta |
| `migrations/0001_inicial.sql` | tabelas do D1 |
| `public/` | interface (Preact e htm, mapa Leaflet com OpenStreetMap), service worker, ícones |
| `test/` | testes de unidade, de API e de navegador |

Concorrência: o D1 executa cada `batch()` como uma transação única, que é aplicada inteira ou descartada inteira. O aceite usa comandos condicionais e índices únicos, de modo que dois toques simultâneos, dois clientes ao mesmo tempo ou um chamado vencido não geram duas reservas.

Prazos: o servidor confere a validade dos chamados a cada consulta dos aparelhos (a cada 5 segundos com o app aberto) e, como garantia, numa tarefa agendada que roda a cada minuto.

## Configuração (`vars` em `wrangler.jsonc`)

| Variável | Padrão | Uso |
|---|---|---|
| `OFERTA_SEGUNDOS` | 60 | prazo para o profissional responder ao chamado |
| `SINAL_SEGUNDOS` | 30 | sem sinal do app por esse tempo, o profissional deixa de receber chamados |
| `ONLINE_EXPIRA_MINUTOS` | 10 | sem o app aberto por esse tempo, o status volta para offline |
| `MAX_TENTATIVAS` | 5 | quantos profissionais o encaminhamento tenta, no máximo |
| `ANTECEDENCIA_MINUTOS` | 60 | antecedência mínima de um agendamento |
| `HORIZONTE_DIAS` | 30 | até quantos dias à frente é possível agendar |

## Limites do piloto

- O chamado só chega com o app aberto na tela. Notificação com o app fechado ficou fora do escopo.
- No iPhone, o app instalado na tela inicial abre em janela própria; o login do Access dentro dessa janela precisa ser conferido no aparelho [VERIFICAR].
- A distância é em linha reta, não pelo trajeto nas ruas.
- O mapa carrega os blocos direto do OpenStreetMap, sem guardar cópia, como pede a política de uso deles. Para abrir ao público será preciso um provedor de mapas com plano de uso.
