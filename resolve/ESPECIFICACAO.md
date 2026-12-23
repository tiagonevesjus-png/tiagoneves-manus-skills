# Resolve 3.0: especificação revisada

Este documento parte do texto de especificação do Resolve 3.0 enviado na conversa e registra três coisas: o que não pôde ser cumprido como escrito, as regras que o texto deixava em aberto e como foram resolvidas, e as decisões que ainda dependem do responsável pelo projeto.

Marcas usadas: [CONFIRMAR] indica decisão pendente ou dado que não estava no material; [NÃO LOCALIZADO] indica dado que não foi encontrado; [VERIFICAR] indica fato externo não conferido.

## 1. O que não foi cumprido como escrito

| Texto original | Situação | Motivo |
|---|---|---|
| "preservando o endereço atual do aplicativo" | não cumprido | o endereço chatgpt.site exige login do ChatGPT; só quem administra a conta lá pode publicar nele |
| "Utilizar a autenticação do Sites" | substituído por login próprio, com código de acesso | a autenticação do Sites não está disponível fora da plataforma do ChatGPT. O Cloudflare Access exigiria cadastrar cartão no Zero Trust, mesmo sem cobrança; por decisão do responsável em 23/12/2026, o app passou a ter login próprio, sem custo e sem cartão (item 2.14) |
| "Manter os pedidos fictícios anteriores separados dos pedidos compartilhados" | atendido em parte | o código da versão atual não pôde ser lido. Os pedidos fictícios desta versão ficam só no aparelho, na aba Demonstração, e nunca vão ao servidor. Os pedidos fictícios da versão antiga não foram migrados [NÃO LOCALIZADO] |
| Categorias de serviço | recriadas | a lista da versão atual não foi localizada; foram usadas 10 categorias comuns (eletricista, encanador, limpeza, pintura, montagem de móveis, chaveiro, ar-condicionado, reparos gerais, jardinagem, informática) [CONFIRMAR] |

## 2. Regras que o texto deixava em aberto

### 2.1 Profissional "online" com o app fechado

O texto prevê chamados "com o aplicativo aberto", mas nada impedia o profissional de continuar online depois de fechar o app. Cada chamado enviado a ele ficaria parado 60 segundos antes de seguir para o próximo.

Como ficou: cada consulta do app funciona como sinal de presença. Sem sinal por 30 segundos, o profissional deixa de receber chamados; sem sinal por 10 minutos, o status volta para offline. Ao ficar offline com um chamado pendente, o chamado segue na hora para o próximo.

### 2.2 Prazo de 60 segundos sem processo contínuo

Um Worker não fica rodando entre uma requisição e outra, então não há "relógio" no servidor.

Como ficou: a validade do chamado é conferida a cada consulta dos aparelhos (a cada 5 segundos) e em toda ação. Uma tarefa agendada roda a cada minuto e expira os chamados vencidos mesmo com todos os aparelhos fechados.

### 2.3 Reservas simultâneas

O D1 não oferece transação interativa.

Como ficou: o aceite é um conjunto de comandos condicionais executado como transação única (`batch()`), com índices únicos que garantem no máximo um chamado pendente por pedido, no máximo um chamado pendente por profissional e uma única reserva ativa por pedido. Um pedido nunca volta ao mesmo profissional.

### 2.4 Localização antes do aceite

O texto protege o endereço até o aceite, mas o ponto exato no mapa revelaria o endereço do mesmo jeito.

Como ficou: antes do aceite o profissional vê bairro, distância, posição arredondada (cerca de 1 km), primeiro nome do cliente e a descrição do serviço. Endereço, complemento, ponto exato e telefone aparecem só depois do aceite e enquanto o atendimento está ativo; somem depois da conclusão ou do cancelamento. O cliente vê o profissional como "Nome e inicial do sobrenome".

### 2.5 Contato entre as partes

O texto não diz como cliente e profissional conversam.

Como ficou: depois do aceite, cada lado vê o telefone do outro, com atalhos para ligar e para o WhatsApp, enquanto o atendimento está ativo [CONFIRMAR].

### 2.6 Intervalo entre atendimentos

Só a duração permitia marcar um atendimento colado no outro, sem tempo de deslocamento.

Como ficou: cada profissional define um intervalo entre atendimentos (padrão de 30 minutos), somado ao fim de cada reserva. Quando o atendimento termina antes do previsto, a reserva encolhe. Para chamados imediatos, o intervalo de um atendimento já concluído não bloqueia: o deslocamento faz parte do próprio chamado.

### 2.7 Imediato e agendado no mesmo profissional

Como ficou: quem está com um atendimento imediato em andamento não recebe outro chamado imediato. Um agendamento precisa caber nos horários semanais do profissional, no mesmo dia, sem conflitar com reservas existentes. Os horários são oferecidos de 30 em 30 minutos, com antecedência mínima de 60 minutos e até 30 dias à frente.

### 2.8 Agendamento também passa pelo prazo de 60 segundos

O texto aplica os 60 segundos a "cada chamado". Com isso, um pedido agendado só é confirmado se houver profissional online no momento do pedido, mesmo que o horário seja dias depois.

Como ficou: mantido como no texto. Alternativa possível: prazo maior para pedidos agendados [CONFIRMAR].

### 2.9 Limites do encaminhamento

Como ficou: o encaminhamento respeita o raio escolhido, o preço inicial máximo e o limite de 5 tentativas. Se o cliente escolheu um profissional, ele recebe o chamado primeiro, pelo preço que o cliente viu; o teto de preço vale para os seguintes. Sem autorização de encaminhamento, a recusa ou a expiração encerra a busca. A ordem é por distância e, no empate, por preço.

### 2.10 Cancelamento

O texto prevê encaminhamento depois de recusa ou expiração, mas não fala do cancelamento pelo profissional.

Como ficou: o cliente cancela durante a busca e antes do início do atendimento (aceito, a caminho, chegou). O profissional cancela depois do aceite e antes do início. O cancelamento pelo profissional não reencaminha sozinho: o cliente vê o aviso e o botão "Buscar novamente" [CONFIRMAR]. Todo cancelamento libera a reserva na agenda.

### 2.11 Proteções de uso

Como ficou: um toque duplo em "Solicitar" não duplica o pedido; cada cliente tem no máximo uma busca em andamento e cinco atendimentos ativos; quem é cliente e profissional ao mesmo tempo nunca recebe o próprio pedido; nome e telefone são exigidos antes de contratar ou de ficar online.

### 2.12 Distância

Como ficou: distância geográfica em linha reta, como pede o texto, sempre indicada como "em linha reta" na tela.

### 2.13 Sem conexão

Como ficou: a interface abre sem internet, com o último histórico sincronizado e uma faixa de aviso. Solicitar, aceitar, recusar, cancelar e mudar etapas ficam bloqueados até a conexão voltar.

### 2.14 Acesso ao piloto

O texto pede "duas contas autorizadas" e convite da segunda pessoa por e-mail, sem dizer como o acesso é controlado depois.

Como ficou:

- quem administra o piloto convida pelo app (Perfil > Pessoas do piloto). O convite é um link com um código de acesso pessoal; e-mail não é necessário;
- o código tem 16 caracteres sorteados (80 bits) e aparece uma única vez. O banco guarda só o resumo (SHA-256);
- ao entrar, o aparelho fica conectado por 90 dias (cookie protegido; o banco guarda só o resumo da sessão);
- 10 códigos errados em 15 minutos bloqueiam o IP por 15 minutos. A documentação da Cloudflare não diz se o cabeçalho de IP pode ser falsificado [VERIFICAR]; mesmo sem o bloqueio, adivinhar um código é impraticável;
- cada pessoa pode gerar um novo código: o anterior deixa de valer e os outros aparelhos dela saem;
- a administração gera novo código para outra pessoa e revoga acessos. Revogar desconecta todos os aparelhos da pessoa, tira o profissional de online e repassa na hora o chamado em aberto; pedidos e atendimentos continuam no histórico. Ninguém revoga o próprio acesso;
- o primeiro acesso de administração e a recuperação dele são feitos por um script no banco (`npm run acesso`), porque não há recuperação por e-mail.

## 3. Situação do pedido

```
buscando ──> aceito ──> a_caminho ──> chegou ──> em_andamento ──> concluido
   │            │            │           │
   │            └────────────┴───────────┴──> cancelado (cliente ou profissional)
   ├──> cancelado (cliente)
   └──> sem_profissional (recusas, prazos vencidos ou ninguém elegível)
```

O histórico de cada conta separa o que ela contratou, o que atendeu e os chamados que recebeu (aceitos, recusados, expirados, cancelados).

## 4. Testes executados em 23/12/2026

| Conjunto | Resultado |
|---|---|
| Unidades (distância, agenda e fuso, códigos de acesso e sessão, arquivos embutidos, lista do modo sem conexão) | 25 de 25 |
| API com contas independentes, inclusive uma terceira para o encaminhamento, e acesso por código | 36 de 36 |
| Navegador com duas sessões (cliente e profissional) e telas de acesso | 13 de 13 |
| Os mesmos testes de navegador no modo de publicação (arquivos embutidos no Worker) | 13 de 13 |

Publicação conferida no endereço publicado, em 23/12/2026: arquivos da interface com o tipo certo, cabeçalhos de segurança, recusa sem sessão, entrada com código (cookie com `Secure` e prefixo `__Host-`), saída, recusa de código errado e de pedido vindo de outro site, tela de entrada e service worker no navegador.

Itens de teste pedidos no texto original:

| Item | Onde foi testado |
|---|---|
| solicitação e aceite | navegador e API |
| recusa | navegador e API |
| expiração | navegador e API, inclusive com todos os aparelhos fechados (tarefa agendada) |
| agendamento e conflito de agenda | navegador e API |
| cancelamento | navegador e API |
| reconexão | navegador (perda de conexão, reabertura sem internet, retorno) |
| proteção dos dados de cada participante | navegador (chamado sem endereço nem telefone) e API (terceiros não veem nem alteram pedidos alheios) |
| encaminhamento entre vários profissionais | API, com três contas |
| acesso por código (item 2.14) | API (formas de digitar, bloqueio por IP, sessão vencida, saída, novo código, convite, revogação com repasse do chamado, limpeza agendada) e navegador (entrada digitada e por link, convite pelo Perfil, revogação, novo código, saída) |

Não testado: celulares reais (Android e iPhone), entrada no app instalado no iPhone, precisão do GPS em campo, uso com muitas contas ao mesmo tempo.

## 5. Fora do escopo (mantido)

Pagamentos integrados, comissões, notificações com o aplicativo fechado e abertura ao público.

## 6. Decisões pendentes

Decidido em 23/12/2026: publicar na Cloudflare, no plano gratuito, com login próprio por código de acesso. Com isso, o e-mail da segunda pessoa deixou de ser necessário. Publicado no mesmo dia; o endereço não consta deste repositório, que é público.

1. Lista de categorias [CONFIRMAR].
2. Prazo para pedidos agendados: 60 segundos, como no texto, ou maior [CONFIRMAR].
3. Telefone visível para as duas partes depois do aceite [CONFIRMAR].
4. Cancelamento pelo profissional: reencaminhar sozinho ou deixar o cliente buscar de novo [CONFIRMAR].
5. Valores padrão: intervalo de 30 minutos, antecedência de 60 minutos, 5 tentativas, agenda de 30 dias, sessão de 90 dias, bloqueio após 10 códigos errados [CONFIRMAR].
