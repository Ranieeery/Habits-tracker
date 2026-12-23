# Arquitetura

Como o Habits é montado e quais regras de domínio valem em todo lugar. As justificativas de cada escolha estão em [DECISIONS.md](DECISIONS.md); comandos em [DEVELOPMENT.md](DEVELOPMENT.md); operação em [DEPLOYMENT.md](DEPLOYMENT.md); identidade visual em [DESIGN.md](../DESIGN.md).

## Sumário

- [Visão geral](#visão-geral)
- [Monorepo](#monorepo)
- [Datas e fuso horário](#datas-e-fuso-horário)
- [Modelo de dados](#modelo-de-dados)
- [Regras dos hábitos](#regras-dos-hábitos)
- [API](#api)
- [Autenticação](#autenticação)
- [Notificações push e cron](#notificações-push-e-cron)
- [Exportação de dados](#exportação-de-dados)
- [Widget Android](#widget-android)
- [Insights por intervalo](#insights-por-intervalo)
- [Metas semanais](#metas-semanais)
- [Metas quantitativas](#metas-quantitativas)
- [Sincronização offline (mobile)](#sincronização-offline-mobile)
- [Clientes](#clientes)
- [Compatibilidade entre versões](#compatibilidade-entre-versões)

## Visão geral

Um usuário real (o dono), mas cada linha do banco tem `user_id`, então várias contas seriam possíveis. O app Android (Expo) é o cliente principal e funciona offline; o PWA web é secundário, completo e só online.

```mermaid
flowchart LR
  subgraph Clientes
    M["App Android<br/>(Expo, SQLite local)"]
    W["PWA<br/>(Vite + React, service worker)"]
  end
  subgraph Cloudflare
    G["Worker público habits<br/>assets + gateway /api"]
    A["Worker privado habits-api<br/>Hono + Better Auth"]
    D[("D1<br/>SQLite")]
    C(["Cron */15 min"])
  end
  E["Expo Push"]
  P["Web Push<br/>(serviço do navegador)"]

  M -- "HTTPS /api" --> G
  W -- "mesma origem /api" --> G
  G -- "service binding" --> A
  A --> D
  C --> A
  A -- "lembrete / resumo" --> E --> M
  A -- "VAPID" --> P --> W
```

## Monorepo

pnpm workspaces + Turborepo. Os pacotes internos exportam TypeScript direto (sem build); imports relativos usam a extensão `.ts`.

| Pasta                    | Papel                                                                                                                                                                               |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api`               | Hono em Cloudflare Workers, D1 via Drizzle. O único backend.                                                                                                                        |
| `apps/web`               | PWA (Vite + React 19), publicado como o Worker público `habits` (assets estáticos + gateway `/api`).                                                                                |
| `apps/mobile`            | Expo + Expo Router. Cliente principal (Android).                                                                                                                                    |
| `packages/contracts`     | Schemas Zod e tipos de toda requisição, resposta e do protocolo de sync. Fonte única dos formatos.                                                                                  |
| `packages/core`          | Lógica de domínio pura: datas, agendas, proporções, sequências, grade do heatmap, regras de sync. Sem I/O, sem framework, com testes.                                               |
| `packages/api-client`    | Cliente tipado (Hono RPC `hc`) sobre as declarações `AppType` emitidas por `apps/api` em `dist/types`, para os clientes nunca compilarem o código do Worker.                        |
| `packages/design-tokens` | Cores (só o conjunto `night`), fontes, espaçamentos e raios; gera o tema do Tailwind v4 (web) e o preset do Tailwind v3 (NativeWind, mobile), idênticos. Também gera ícones/splash. |

## Datas e fuso horário

- **Datas de calendário** (`start_date`, `completions.date`, datas de agenda) são texto `YYYY-MM-DD` na data local do usuário. Nunca epoch.
- **Instantes** (`created_at`, `updated_at`, `deleted_at`, `completed_at`, `archived_at`) são inteiros em milissegundos UTC, lidos como `number` (Drizzle `integer({ mode: "number" })`). Exceção: as tabelas do Better Auth usam `timestamp_ms` (lidas como `Date`), porque a biblioteca é dona delas.
- O servidor **nunca** usa `new Date()`/`Date.now()` para decidir o dia de alguém. O "hoje" do usuário é sempre `todayIn(user_settings.timezone, now)` (padrão `America/Sao_Paulo`). Os Workers rodam em UTC.
- O relógio é injetado: na API, `src/index.ts` é o único lugar que lê `Date.now()` (`createApp({ now })`); nos clientes, um serviço de relógio. O `core` nunca lê o relógio: recebe "hoje" e o fuso como parâmetros.
- O dia da semana é derivado no `core`, nunca em SQL.

## Modelo de dados

Schema em `apps/api/src/db/schema.ts` (Drizzle). Toda tabela tem `user_id` (FK para `user.id` com `ON DELETE CASCADE`: apagar o usuário apaga tudo), `created_at` e `updated_at`; as sincronizáveis têm `deleted_at` (tombstone). IDs são UUID v7 em texto, geráveis pelo cliente (registros criados offline).

| Tabela               | Conteúdo                                                                                                                                                                                                                                                                           |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `habits`             | `name`, `description` (`''` = nenhuma, até 5000 caracteres), `schedule` (JSON, união discriminada validada pelo `contracts`), `start_date`, `lifecycle`, `archived_at`, `sort_key` (ordem do usuário).                                                                             |
| `completions`        | `habit_id`, `date`, `completed_at`. Única por `(habit_id, date)`. Uma linha viva = feito; desmarcar grava `deleted_at`.                                                                                                                                                            |
| `habit_reschedules`  | Adiamentos: `habit_id`, `original_date` (data nominal), `from_date`, `to_date`, `sequence` (1 ou 2). Só acrescenta; desfazer = tombstone. Índice único parcial `(habit_id, original_date, sequence) WHERE deleted_at IS NULL`. Linhas vivas nunca são expurgadas.                  |
| `user_settings`      | PK `user_id`: `timezone`, `reminder_time` (`HH:MM` em passos de 15 min, null = desligado), `morning_digest_enabled`, `show_titles_in_notifications`.                                                                                                                               |
| `push_subscriptions` | `kind` (`webpush` \| `expo`), `endpoint`/`p256dh`/`auth` ou `token` (um CHECK exige os campos de cada tipo), `device_label`, `last_seen_at`. Não sincroniza: exclusão física.                                                                                                      |
| `reminder_state`     | Só servidor: `last_reminder_date`, `last_digest_date` (cada um reivindicado antes do envio), `last_test_push_at`.                                                                                                                                                                  |
| `push_tickets`       | Só servidor: tickets do Expo esperando o recibo.                                                                                                                                                                                                                                   |
| Sync (só servidor)   | `server_seq` em `habits`, `completions`, `habit_reschedules`, `goal_states` e `goal_entries` (posição no feed de mudanças do usuário, gravada **só por triggers** do SQLite); `sync_state` (`seq`, `purged_seq`); `processed_mutations` (`mutation_id` aplicados, `canonical_id`). |
| Auth                 | `user`, `session`, `account`, `verification`, `rate_limit`: do Better Auth, geradas pela CLI em `apps/api/src/db/auth-schema.ts`.                                                                                                                                                  |

Regras de persistência:

- A linha de cada tabela, sem `user_id` e `server_seq`, é exatamente o registro do contrato (`Habit`, `Completion`, `UserSettings`); `apps/api/test/rows.test.ts` garante isso em nível de tipo. Toda escrita passa por `apps/api/src/db/records.ts`, que valida com o contrato antes.
- O CHECK do banco em `schedule` só exige JSON com `type` em texto: um tipo de agenda novo não precisa de migration.
- Os triggers de `server_seq` listam as colunas que observam. Uma coluna adicionada depois (como `sort_key` ou `description`) não está na lista: toda escrita dela também grava `updated_at` (`changedHabitFields`), e um backfill dela inclui `updated_at = updated_at`.
- Migrations são **aditivas** (expand/contract): o `migrations:check` bloqueia `DROP`, `ALTER TABLE … RENAME` e `DELETE FROM` sem o marcador de aprovação. Uma reconstrução de tabela troca o `PRAGMA foreign_keys` do drizzle-kit por `PRAGMA defer_foreign_keys = on` (o D1 sempre impõe FKs) e recria os triggers de sync. Detalhes em [DEPLOYMENT.md](DEPLOYMENT.md#mudança-destrutiva-em-duas-etapas).

## Regras dos hábitos

Toda regra de calendário mora em `packages/core` e é reutilizada pela API e pelos dois clientes. Nenhum app reimplementa data, agenda ou contagem.

### Histórico e organização

Em Hábitos, `managementLists` de `packages/core` separa Ativos e Histórico nos dois clientes. Usa o dia local, a data efetiva de adiamentos e as pendências de Hoje. Enquanto a janela de atraso permite concluir uma tarefa, ela continua em Ativos. Marcar uma tarefa a leva para o Histórico e desmarcá-la recalcula a situação. Rotinas continuam em Ativos durante pausas e até o último dia inclusive. Cancelamentos explícitos e arquivos antigos têm rótulos distintos. A categoria manual afeta o filtro de tipo e preserva as regras da programação.

O `GET /v1/habits` mantém `deadline_completions` e acrescenta `once_completions` opcional. Ambos trazem a primeira conclusão válida por tarefa visível do usuário, em uma consulta agrupada. Para data única só contam datas a partir da data nominal. Publique a API antes da web para identificar conclusões antigas. O Android lê o SQLite com alterações locais pendentes. Sem migração adicional ou mudança no protocolo de sincronização.

Cada cartão representa um item ou uma união explícita. Com a principal ativa, as ocorrências anteriores permanecem consultáveis em um grupo no Histórico. Quando a principal vai para o Histórico, o grupo inclui todas. As origens são somente leitura. A busca ignora maiúsculas e acentos. Nome, tipo e situação precisam corresponder à mesma ocorrência. Nomes iguais nunca criam vínculos.

#### Geral e Arquivados

Na 2.26.0, `isHistoryArchived` usa a preferência do cartão, identificada por `primaryId`. Sem escolha explícita, a situação Arquivada coloca o cartão em Arquivados. Itens cancelados começam no Geral, mesmo quando têm `archived_at`. Um valor explícito `false` devolve inclusive um arquivo antigo ao Geral. O cartão inteiro muda de aba, preservando as ocorrências vinculadas e a situação de cada uma.

A divisão só organiza a consulta. Mover um cartão preserva programação, conclusões, estatísticas, reaproveitamento e a lista de Ativos. Uma busca por nome consulta as duas abas. Ao limpar o nome, volta a valer a aba selecionada. Os filtros por tipo e situação continuam aplicados.

O recurso autenticado `/v1/history-archive` tem uma versão por conta, independente da classificação e do protocolo de sincronização. O GET retorna `{ version, placements }`. O PUT recebe `{ version, habitId, archived }`, verifica a propriedade do item e grava uma posição por vez. Uma versão antiga retorna 409 e requer nova leitura. A ausência de registro equivale à versão zero, sem escolhas explícitas. No Android, mover requer conexão e a leitura offline usa a última divisão salva no aparelho.

Na tela Hábitos, a organização sincronizada é independente da posição de leitura. Na web, aba, busca, filtros e posição ficam no `sessionStorage` da aba do navegador, separados por conta e limpos ao sair ou perder a sessão. No Android, o estado fica na memória da sessão autenticada e se perde ao encerrar o processo. A busca não vai para a URL.

### Formatação das descrições

O texto continua salvo sem conversão e não entra nas notificações. O parser de `packages/core/src/description.ts` produz blocos para a prévia e a leitura completa nos dois clientes, inclusive em ocorrências vinculadas. Os clientes renderizam componentes próprios, sem interpretar HTML.

- Use `#` a `######` seguidos de espaço para títulos e `>` para citações.
- Comece listas com `-`, `*`, `+`, `1.` ou `1)`. Indente os itens filhos para criar até três níveis.
- Use `**negrito**`, `*itálico*` ou `_itálico_`. Links aceitam HTTP e HTTPS.
- Delimite código curto com uma crase de cada lado ou use linhas de três crases para abrir e fechar um bloco. Conteúdo de código permanece literal.

### Ciclo de vida

`habits.lifecycle` é JSON opcional (D1 0012, SQLite 6). Um valor ausente mantém a agenda sem término. O contrato valida datas locais e pausas ordenadas, sem sobreposição. O núcleo verifica a compatibilidade com o início e o tipo de agenda.

- **Término.** `end_date` é inclusivo. Uma duração de N dias termina N − 1 dias depois do início, mesmo que a rotina só se repita em alguns dias. Encerrar usa hoje como último dia. Prorrogar depois do término ou retomar registra como pausa o intervalo entre o dia seguinte ao término e a retomada.
- **Pausa.** Cada intervalo em `pauses` inclui `start_date` e exclui `resume_date`. Retomar antes da data encurta a pausa. O modo férias grava uma alteração por rotina selecionada. Em caso de falha parcial, a nova tentativa envolve só as que falharam.
- **Contagem.** Dias pausados e posteriores ao término não geram obrigações nem lembretes. Uma conclusão existente continua no mapa. Um atraso anterior à pausa não reaparece na retomada.
- **Tarefas.** `once` e `deadline` mantêm a data original. Cancelar arquiva a tarefa com `cancelled: true` e suspende a cobrança já no dia do cancelamento. Arquivamentos antigos preservam a contagem anterior. Reabrir remove o cancelamento no mesmo ID e mantém a data e as conclusões. Para outra data, “Fazer novamente” usa o fluxo online de reaproveitamento e vincula a nova tarefa ao histórico. Uma tarefa de data única concluída hoje já pode ser reaproveitada.

### Versões da repetição

- A regra atual fica em `schedule`. Cada entrada em `schedule_history` guarda a regra anterior e, quando necessário, o término e as pausas daquele período. O limite `before` é exclusivo. Para uma edição em 12/12, a regra anterior vale até 11/12. A primeira entrada com limite posterior ao dia consultado determina a regra desse dia. Edições no mesmo dia compartilham o mesmo limite.
- Por padrão, a vigência começa hoje no fuso da conta ou no início do hábito se ele ainda não começou. O Android guarda a data escolhida mesmo que sincronize dias depois. O mapa, as sequências e os Insights consultam a versão de cada dia. Uma conclusão de rotina anterior não quita uma tarefa com prazo criada pela troca de repetição.
- **Corrigir desde o início** substitui as versões anteriores após confirmação. A prévia compara os dias previstos até ontem, incluindo pausas e adiamentos aplicáveis, e mostra exemplos das datas alteradas. As conclusões gravadas permanecem. Não há como reconstruir regras sobrescritas antes da atualização.
- A migração D1 0013 e a versão 7 do SQLite acrescentam uma coluna opcional. Sem histórico, vale a regra atual desde o início. Publicar migração e API antes dos clientes. Clientes antigos leem apenas a regra atual e suas edições sem data passam a valer no dia de aplicação pelo servidor.
- Na web, `GET /v1/habits` precisa anunciar `schedule_history_supported` antes do PATCH com `schedule_edit`. No Android, a mutação `schedule.update` exige suporte da API. Ambos enviam `effective_from`, `expected_schedule` e `expected_history`. Uma divergência de regra ou histórico gera conflito para evitar a sobrescrita de outra edição.

### Tipos de repetição

`schedule` é uma união discriminada versionada (`SCHEDULE_VERSION` = 3):

| Tipo           | Campos                         | Regra                                                                                                                               | Versão |
| -------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `weekdays`     | `days` (0 = dom … 6 = sáb)     | Nos dias da semana escolhidos.                                                                                                      | 1      |
| `interval`     | `every` (1–366), `anchor_date` | A cada N dias a partir da âncora (o formulário usa a data de início).                                                               | 2      |
| `monthly_days` | `days` (1–31)                  | Nos dias do mês; um dia que o mês não tem cai no **último dia** (31 → 30/04, 28 ou 29/02); dois dias no mesmo dia = uma ocorrência. | 2      |
| `once`         | `date`                         | Uma data única (`start_date` = a data).                                                                                             | 2      |
| `yearly`       | `month`, `day`                 | Todo ano; 29/02 cai em 28/02 nos anos não bissextos.                                                                                | 2      |
| `deadline`     | `due_date`                     | Tarefa com prazo (ver abaixo).                                                                                                      | 3      |

A leitura usa `StoredSchedule`, que guarda um tipo desconhecido como `UnsupportedSchedule`: nunca possível, mostrado como "Incompatível" (só renomear ou arquivar).

### Possível, contado e o heatmap

- **Possível em D** (`isHabitPossibleOn`) exige que D esteja na vigência, fora das pausas, dentro da agenda com seus adiamentos e até o dia local do arquivamento. Uma [exceção](#exceções-por-ocorrência) retira o item das ações pendentes. A falta continua no denominador. O cancelamento de tarefa exclui também o próprio dia.
- **Contado em D** (`isHabitCountedOn`): possível em D **ou concluído em D**. Assim uma conclusão nunca some do mapa e a proporção nunca passa de 100%. Hábitos apagados nunca contam.
- A proporção do dia (concluídos / contados) define o nível do heatmap (6 níveis, `heatmapLevel`). Um dia "forte" é o nível 5 (≥ 80%). As sequências e o resumo (`overviewStats`) usam dias fortes.

Na 2.28.0, `heatmapPeriod` delimita ano, trimestre civil ou mês no calendário da conta. `heatmapSummary` soma as conclusões e as ocorrências contadas do filtro até hoje. O percentual é a razão entre os totais. Sem ocorrências, o resumo informa “Sem atividades previstas”. A grade mantém semanas completas de domingo a sábado, com espaços inativos nas bordas. A prévia pode atravessar o fim do intervalo e fica fora da conta.

A diagonal exige uma rotina filtrada, sem união, e uma pausa explícita na versão de recorrência vigente naquele dia. O primeiro dia conta como pausa e a data de retorno já fica fora. Uma conclusão registrada tem precedência sobre a pausa. A posição no Histórico não afeta a grade.

### Janela de escrita e dias passados

- `BACKFILL_DAYS` = 30. O servidor aceita datas em `[hoje - 30, hoje + 1]` (o +1 é folga de relógio); fora disso, 422 `date_out_of_range` com `details: { from, to }`.
- `getDayEditState` define a tela de um dia: `today` (editável), `past_editable` (de hoje - 30 até ontem: somente leitura até o usuário confirmar "Editar este dia"), `past_locked` e `future`. O desbloqueio fica só em memória do componente (nunca salvo, nunca na URL).
- Toda mudança oferece "Desfazer" por 6 s (só a última).
- Um hábito novo começa hoje ou depois nos formulários. A API aceita `start_date >= hoje - 30` para `weekdays` e `>= hoje` para os outros tipos (o sync mantém a janela offline).

### Atrasados

Em **Hábitos → Ativos**, cada pendência acionável de Hoje permite concluir na data atual, dispensar na data efetiva dentro da janela de edição ou adiar para uma data livre. A pausa e o fim da rotina encerram a cobrança. Uma retomada não recria dívidas antigas. A falha permanece na data original quando há conclusão tardia.

Em Hoje, as linhas seguem a ordem definida em Hábitos. Atrasos continuam no início e prazos ficam em ordem de vencimento. O estado de conclusão preserva a posição da linha e a preferência local de ordenação da 2.24.0 é ignorada.

Em **Hoje**, `dayItems` mantém a meta do dia e exibe o número de pendências recuperadas separadamente. Desmarcar reduz esse número. O resumo da manhã também exclui as recuperações da meta. O mapa e os Insights conservam o registro de trabalho realizado na data da conclusão. Na atualização otimista do mapa, `heatmapProgress` reúne os dois totais.

#### Extensão opcional de recorrências

O web solicita `overdue_policy=recurring` em `GET /v1/day`. Só Hoje usa a extensão. A API exige uma data válida de ativação em `RECURRING_OVERDUE_FROM` (AAAA-MM-DD, calendário local da conta). Em desenvolvimento o padrão é 01/12/2026. Em produção, sem configuração, continua valendo a regra anterior. O Android lê a data de ativação na sincronização. Os lembretes usam a mesma configuração da API.

A partir da ativação, dias específicos da semana, do mês e do ano carregam a última ocorrência perdida até a próxima. A tarefa única ou com prazo mantém os 15 dias. O cálculo respeita adiamentos e o limite da próxima ocorrência nominal. A API inclui conclusões antigas de agendas mensais e anuais em uma janela limitada. Não há escrita ao consultar pendências. O mapa mantém a falha na data original e conta a conclusão tardia na data efetiva.

#### Regra anterior e clientes sem ativação

`packages/core/src/overdue.ts`. Só hábitos de dia fixo (`monthly_days`, `once`, `yearly` e `deadline`), nunca arquivados ou apagados.

- Uma ocorrência O perdida fica "Atrasado desde DD/MM" no topo da lista de **hoje** de O+1 até O + `OVERDUE_DAYS` (15).
- É cumprida por uma conclusão viva em `[O, min(O+15, próxima ocorrência - 1)]`, marcada com a data de hoje. Quando a próxima ocorrência chega, as duas se fundem no item normal de hoje.
- Não dobra a contagem: um atrasado pendente nunca entra no denominador de nenhum dia; a falha fica só em O; a conclusão tardia entra nos totais históricos da data em que foi registrada.
- Depois de 15 dias sai da lista e O mantém a falha.
- `GET /v1/day` traz `overdue` só para o hoje do usuário; o mobile calcula o mesmo localmente (`todayView`).

### Organização do histórico no desktop

A migração 0010 guarda a classificação manual por conta. A 0011 acrescenta uniões reversíveis com ID principal, IDs substituídos e data efetiva no fuso da conta. Grupos antigos ficam inativos. A confirmação revalida versão, sequência de sincronização e participantes. A exclusão lógica da principal suspende a projeção, e o expurgo remove os vínculos inválidos.

No desktop, as consultas de dia e resumo usam merged=1. Antes da data efetiva, a união conta uma oportunidade se algum participante contou e uma conclusão se qualquer um concluiu. Prazos e adiamentos são avaliados por ID antes da união. Desde a data efetiva vale a principal. A prévia apresenta os totais selecionados de até 25 anos e as datas com mudança. Uma marcação atual ou futura exclusiva da origem bloqueia a união. A edição de uma ocorrência histórica unificada exige desfazer a união primeiro.

Os registros originais permanecem disponíveis para reversão. Insights aplica a mesma regra e o filtro da principal inclui a história unificada. Clientes antigos e lembretes continuam usando os registros individuais. Aplicar ambas as migrações antes da API correspondente. A ativação em produção depende da validação de compatibilidade entre clientes.

### Tarefas com prazo

No desktop, `once` e `deadline` são apresentados como tarefas. A classificação padrão vem da agenda e pode ser substituída manualmente sem alterar a repetição. `GET /v1/habits/archived-tasks` lista origens elegíveis da conta. `POST` no mesmo caminho cria outra tarefa, com ID próprio e verificação da versão da origem. A migração aditiva 0009 guarda recibos em `archived_task_reuses`. A origem e suas conclusões permanecem intactas. O recibo não participa do mapa nem do protocolo de sincronização. A nova tarefa segue a sincronização normal.

O filtro opcional `habit_id` de `GET /v1/summary` aceita um UUID ou uma lista de UUIDs separados por vírgula. A API restringe o cálculo aos itens da conta, sem duplicar IDs. A proporção usa a soma das conclusões e dos itens contados por dia. `GET /v1/insights` fornece fatos para comparar dois períodos de até 84 dias, com exceções para prazos e adiamentos. O web aplica as regras de contagem do núcleo. Nenhuma dessas leituras reclassifica registros.

`packages/core/src/deadline.ts`. D = prazo, S = início, F = **primeira** conclusão viva.

- Pode ser concluída em qualquer dia de S até D; só F conta (desmarcar F promove a próxima conclusão).
- Em F conta como feita e possível. De S a D-1, aberta, não entra em nenhum denominador. Em D é possível e não feita se F não existe ou é posterior a D (a falha fica em D); se F < D, D não conta.
- Depois de D, aberta, vira atrasada (O = D) por 15 dias.
- Validação: prazo de hoje até hoje + `MAX_DEADLINE_DAYS` (730); um prazo já passado não pode mudar (422 `validation_error`, `reason: deadline_passed`).
- Hoje mostra o grupo "Com prazo" com o selo de `deadlineLabel` ("faltam N dias", "Vence amanhã", "Vence hoje").
- F pode estar fora do intervalo exibido, então toda visão carrega todas as conclusões vivas das tarefas com prazo (uma única consulta com `OR habit_id IN (…)`).

### Exceções por ocorrência

- Na tela do dia, o menu da ocorrência pendente oferece **Dispensar** e **Registrar falta**. Uma tarefa com prazo aceita essas ações no vencimento ou no atraso. Para um atraso, a ação se refere à data em que a ocorrência era devida, inclusive quando foi adiada. Valem hoje e os últimos 30 dias, sem ultrapassar a janela de edição. Uma conclusão existente impede o registro.
- Dispensar retira a ocorrência do denominador. Registrar falta mantém uma oportunidade sem conclusão e aceita uma justificativa opcional de até 500 caracteres. Nenhuma das decisões gera uma nova pendência ou lembrete. A data continua consultável e **Desfazer** restaura a regra vigente. Tarefas resolvidas aparecem no Histórico.
- A migração D1 0014 e a versão 8 do SQLite acrescentam `habits.exceptions`, uma lista opcional de decisões por data efetiva. O dia devolve os hábitos com decisão em `exceptions`, separados dos itens marcáveis. O núcleo inclui as faltas no cálculo do dia, do mapa e das sequências.
- A web usa `POST /v1/habits/{habit_id}/exceptions`. O Android enfileira `exception.set` no protocolo 1. Ambos enviam a data, a decisão e o valor esperado. Para desfazer, o valor esperado precisa coincidir com a decisão gravada e a nova decisão é nula. O servidor verifica o usuário, as conclusões, os adiamentos e a versão do hábito. Uma API antiga rejeita o novo tipo de mutação. Aplicar a migração e publicar a API antes dos clientes.

### Adiar uma ocorrência

`packages/core/src/reschedule.ts`. Para data única, dias do mês, dias da semana, intervalos e repetição anual. Uma série diária não tem data livre entre ocorrências. Tarefas com prazo aceitam adiamento apenas em atraso. O prazo efetivo passa a reger Hoje, a prévia e os lembretes. O = data nominal, E = data efetiva, N = nova data.

- No máximo `MAX_RESCHEDULES` (2) adiamentos por ocorrência, até hoje + `RESCHEDULE_MAX_DAYS` (90) e sempre antes da próxima ocorrência nominal. A nova data precisa respeitar as pausas e o término da rotina.
- `checkReschedule` é a única validação (API, sync, web e mobile); `from_date`/`sequence` diferentes do que o cliente viu = `stale` (outro aparelho mudou).
- Efeito: O deixa de ser possível (sem falha); N passa a ser; se não feito, a falha e o atraso contam a partir de N.
- Cumprimento antecipado: uma conclusão em `[O, E)` cumpre a ocorrência; E deixa de contar.
- Desfazer: só o último adiamento, enquanto o `from_date` dele é hoje ou depois. Para um adiamento registrado em atraso, é possível desfazer antes da nova data e restaurar a pendência.
- Linhas órfãs (o tipo mudou, O deixou de ser ocorrência, E alcançou a próxima ocorrência) são ignoradas, nunca apagadas.
- Toda regra que lê "possível" recebe os adiamentos por `ScheduleOptions` (`timeZone` + `reschedules`); `NO_RESCHEDULES` só para hábito sendo criado, seed e testes.

### Prévia dos próximos dias

`packages/core/src/preview.ts`. `PREVIEW_DAYS` = 7: no ano corrente, de hoje + 1 a hoje + 7.

- A grade mostra esses dias tracejados, sem nenhuma pista de conteúdo; os seguintes até 31/12 ficam inertes. Só quando os 7 dias passam de 31/12 a grade entra no ano seguinte.
- Abrir um dia da prévia mostra o que está programado (`dayView`), somente leitura. Datas depois de hoje + 7 são bloqueadas ("Este dia ainda está longe").
- Nenhuma estatística vê a prévia (resumo, sequências, insights, proporções).

### Outras regras

- **Ordem** (`sort-key.ts`): `sort_key` é um índice fracionário em base 62 comparado como texto. Mover um hábito grava só a chave dele (`moveHabit`); vazio vai por último; desempate por `created_at` e `id`.
- **Descrição**. Ver [formatação das descrições](#formatação-das-descrições).
- **Exclusão** (`applyHabitDelete`): só hábitos arquivados; tombstone; as conclusões ficam (restaurar devolve o histórico). Um hábito apagado sai de todos os dias, inclusive passados.
- **Menu de ações** (`habit-actions.ts`): lista declarativa (Editar, Adiar, Dispensar, Registrar falta, Ver descrição, Arquivar/Desarquivar); cada app só mapeia ícone e ação. Para tarefas, o menu oferece Cancelar ou Reabrir. As rotinas arquivadas continuam em Hoje e no histórico com o selo "Arquivado".
- **Formulário** (`habit-draft.ts`, `habit-form-dirty.ts`): campos, mensagens, agenda montada e prévia vêm do core; fechar com alterações pergunta "Descartar alterações?" (`isHabitFormDirty`, `resolveCloseRequest`).
- **Próximos** (`upcoming.ts`): os próximos `UPCOMING_DAYS` (14) dias de hábitos que não são de dia da semana, calculados no cliente.

## API

`apps/api`, rotas definidas com `@hono/zod-openapi` usando os schemas do `contracts` (nunca schemas duplicados). Documentação OpenAPI em `/v1/docs` só com `ENVIRONMENT=development`. Erros no formato `ApiError` (validação = 422 `validation_error`); só `/v1/auth/*` responde no formato do Better Auth.

| Rota                                                             | Uso                                                                                                                            |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `GET /v1/health`                                                 | Público: status e versão.                                                                                                      |
| `GET`/`POST /v1/habits`                                          | Lista (com `deadline_completions`) e cria (idempotente por `id`).                                                              |
| `PATCH /v1/habits/{habit_id}`                                    | Renomear, mudar agenda, descrição, arquivar/desarquivar, mover (`sort_key`).                                                   |
| `DELETE /v1/habits/{habit_id}`, `POST …/restore`                 | Apagar (só arquivado; 409 `conflict` senão) e restaurar.                                                                       |
| `PUT /v1/habits/{habit_id}/completions/{date}`                   | `{ completed, id? }`, idempotente; desmarcar grava tombstone.                                                                  |
| `POST /v1/habits/{id}/reschedules`, `DELETE …/reschedules/{rid}` | Adiar e desfazer.                                                                                                              |
| `GET /v1/reschedules`                                            | Adiamentos vivos e as conclusões desses hábitos (para o que a web calcula).                                                    |
| `GET /v1/day?date=`                                              | Visão de um dia; no hoje do usuário também `overdue` e `deadline`; `deadline_done`, `moved_in`, `moved_out` (todos opcionais). |
| `GET /v1/summary?year=`                                          | Contagens do ano (cada dia por `summarizeDay` do core).                                                                        |
| `GET`/`PATCH /v1/settings`                                       | Ajustes.                                                                                                                       |
| `POST /v1/push/subscriptions`, `DELETE …/{subscription_id}`      | Registrar (upsert por endpoint/token) e remover aparelho.                                                                      |
| `POST /v1/push/test`                                             | Notificação de teste (1 por minuto; 429 `rate_limited` com `Retry-After`).                                                     |
| `POST /v1/sync/push`, `GET /v1/sync/pull?cursor=&limit=`         | Sincronização (ver abaixo).                                                                                                    |

Regras:

- Todas as rotas ficam sob `/v1` e mudam só de forma compatível (expand/contract): builds antigos e outboxes pendentes chegam a uma API mais nova.
- `requireUser` protege toda rota não pública; os handlers só usam `src/repos/*`, cujas funções recebem `userId` e filtram todo comando por ele. As exceções (o cron, a sonda de ids do sync, mover um aparelho provado pelo endpoint/token) estão documentadas no `apps/api/CLAUDE.md`.
- `GET /v1/habits` e o pull deixam de fora hábitos de tipos de agenda mais novos que o cabeçalho `X-Habits-Schedule-Version` do cliente (ausente = 1). `GET /v1/day` e `/v1/summary` não filtram.
- Toda resposta leva `Cache-Control: no-store` e `X-Content-Type-Options: nosniff`. Respostas de push nunca incluem endpoint, chaves ou token.
- Logs só por `src/lib/log.ts`: objetos JSON `{ event, ...campos }` com contagens, status, códigos e nomes de erro. Nunca e-mails, cookies, tokens, endpoints, chaves, corpos ou URLs com query string.
- Limites do D1 Free considerados: 100 parâmetros por comando (inserções em lote com `chunk`/`columnCount`), 100 KB por comando e **50 consultas por invocação** (cada comando de um batch conta). Sem transações interativas: atomicidade com `db.batch([...])`.

## Autenticação

- Better Auth (Drizzle + D1) em `/v1/auth/*`, criado por requisição (`apps/api/src/auth/auth.ts`). E-mail e senha com mínimo de 16 caracteres (`PASSWORD_MIN_LENGTH`).
- **Dono único:** o cadastro só fica aberto enquanto não existe usuário (opcionalmente só para `OWNER_EMAIL`); depois responde 403 `SIGNUP_DISABLED`. `ALLOW_SIGNUP=true` reabre em desenvolvimento. Em produção o dono se cadastra uma vez logo após o primeiro deploy; em desenvolvimento o seed cria `dev@habits.local`.
- **Hash de senha leve:** scrypt próprio (N=2048, r=8, p=1, formato versionado com re-hash no login) para caber nos 10 ms de CPU do plano Free, compensado pela senha longa, cadastro fechado e rate limit (no banco, por `cf-connecting-ip`). Ver [DECISIONS.md](DECISIONS.md).
- **Web:** cookie de sessão `HttpOnly`, `SameSite=Lax`, `Secure` com prefixo `__Secure-` fora do desenvolvimento.
- **Mobile:** plugin `expo()` do Better Auth; o cookie fica só no `expo-secure-store` e vai no cabeçalho `Cookie` (`credentials: "omit"`); `bearer()` disponível.
- CORS e origens confiáveis: `TRUSTED_ORIGINS` (vazio em produção, mesma origem) mais o esquema `habits://`.

## Notificações push e cron

Na 2.50.0, o Android oferece **Revisar** no lembrete recebido em primeiro plano. A [prévia local](../apps/mobile/src/data/local/reminder-actions.ts) só existe com a preferência local ativa, vínculo da sessão, nomes visíveis, janela válida, versões coincidentes e espelho completo sem alterações pendentes. O app identifica uma única ocorrência binária ao receber o aviso e volta a conferir o nome, o hábito, a origem e a data efetiva antes da confirmação. O comando só nasce no diálogo do app. A notificação do sistema mantém a navegação padrão.

A mesma transação SQLite usa o caminho de Hoje para enfileirar `completion.set` e registra em `meta` a data consumida e o identificador da mutação. O último dia consumido sobrevive ao reinício e ao desfazer. Se a sessão mudar durante a escrita ou a gravação falhar, a transação reverte. O app só atualiza a interface e o widget após a gravação. A preferência `reminder_confirmation` e os marcadores são locais e acompanham a limpeza da base da conta.

**Desfazer** aparece por 6 segundos. Na 2.50.1, remove da fila apenas a conclusão original, se ainda for a única alteração pendente e nunca tiver sido entregue ao sincronizador. A data consumida é preservada. O [sincronizador](../apps/mobile/src/data/sync/engine.ts) lê a fila e invalida a permissão de desfazer na mesma transação, antes da rede. Mesmo que a resposta se perca, uma conclusão de outro aparelho fica preservada. Se o envio já começou ou houve outra edição, Desfazer abre Hoje para revisão. Um desvio de relógio detectado pela sincronização acima de 5 minutos também bloqueia a confirmação.

Antes de reservar cada tipo de aviso, o cron confere os fatos e preferências e relê os destinos da conta, inclusive para clientes antigos. Se o token trocar de conta durante uma chamada ao Expo, a inserção dos recibos só aceita assinaturas que ainda pertencem ao remetente original. A checagem não permite recuperar mensagens já entregues ao provedor.

Na 2.48.0, cada instalação Expo pode informar `notification_version: 1` no registro. A API devolve um `notification_binding` opaco, mantido ao renovar o mesmo token na conta. Transferir o token gera outro vínculo. Registrar uma versão antiga remove a capacidade. O vínculo não concede acesso à conta.

Para essa instalação, resumo e lembrete mantêm o texto visível e o caminho `/day/hoje`. O [contrato](../packages/contracts/src/push.ts) acrescenta `data.notice` em JSON com versão, vínculo, tipo, data da conta, geração, validade, sequência dos fatos, versão da organização e preferência de títulos. O cron confere novamente os fatos, a organização e as configurações antes da reserva. Se mudaram durante a leitura, deixa o envio disponível para a próxima execução dentro da janela. A validade termina no primeiro limite entre a virada local do dia e o prazo de entrega de 6 horas para o resumo ou 12 para o lembrete. Web, Expo antigo e teste mantêm o formato anterior.

Na 2.48.0, o [aviso em primeiro plano](../apps/mobile/src/features/notifications/foreground.ts) exige sessão, vínculo e dia compatíveis para aceitar esses metadados. Uma transação SQLite recusa versões anteriores ao espelho e guarda em `meta` só a última data aceita por tipo. Renovar o mesmo vínculo preserva essas datas. Troca de vínculo, saída e invalidação de sessão limpam os marcadores. Com nomes ocultos em qualquer ponta ou resumo legado sem vínculo, o app exibe texto genérico. O toque continua abrindo Hoje, inclusive para metadados desconhecidos. A proteção local se aplica à mensagem dentro do app. O sistema pode exibir o push visível antes de o JavaScript consultar a sessão ou as preferências locais.

A 2.49.0 compara as versões dos fatos e da organização do aviso com as do espelho na transação que registra o recebimento. Quando coincidem e a projeção está completa, a fila local participa do texto. Uma decisão vazia consome a data sem mostrar o aviso, inclusive se houver um desfazer posterior. Com conflito, sincronização incompleta, servidor mais recente ou aviso legado sem vínculo, a mensagem interna é genérica. Um teste de push mantém o texto de teste.

O [Resumo do dia](../apps/mobile/src/features/notifications/day-summary.ts) é uma leitura em memória, independente da reserva do cron e da permissão de push. A tela usa a janela de `isDigestDue` no fuso da conta. A [revisão por base local](../apps/mobile/src/data/notification-revision.ts) invalida leituras anteriores após gravação, mudança de organização ou preferências, retomada e sincronização com alterações. Chegadas de push pedem nova leitura sem invalidar outra entrega simultânea. A consulta agrupa eventos próximos e descarta resultados de sessões encerradas. O resumo omite dados incompletos ou em conflito.

Desde a 2.47.0, [scheduledNotifications](../packages/core/src/notification.ts) avalia resumo e lembrete sobre os mesmos fatos ordenados. O cron mantém a verificação de horários e reservas antes das consultas. A decisão separa conteúdo disponível de janela de emissão. Uma mensagem ainda pode ser consultada no mesmo dia após a janela, mas a ação direta expira.

No Android, [LocalStore.readNotification](../apps/mobile/src/data/local/notification-projection.ts) usa a transação de leitura do widget e o recorte de Hoje dos Insights, com as margens para atrasos, histórico de adiamentos e semana local. Cada fila participa da projeção uma vez. A conta é verificada antes e depois da transação. Quem consumir a leitura deverá também confirmar a sessão. Conta incompatível ou preferências ausentes retornam `null`. Conflito ou base incompleta preservam o aviso sem inferir contagem zero. Avisos desativados ou de outro dia são descartados pela decisão.

No Android, [a reconciliação da bandeja](../apps/mobile/src/features/notifications/tray.ts) agrupa eventos de recebimento, retorno ao app, mudança de data, preferências, gravação e sincronização. Aceita apenas um identificador nativo único com envelope válido para a instalação da conta. Antes de retirar, confere novamente a presença do mesmo envelope. Na sessão ativa também confere a revisão local, a sessão e o vínculo. Ao perder o vínculo, a limpeza usa só o vínculo anterior. Testes, avisos antigos sem identificação e identificadores externos do Expo ficam de fora.

A leitura SQLite não consome o recebimento em primeiro plano. Validade, desativação e ocultação de nomes independem da contagem. Para retirar por falta de conteúdo, os dados e a organização locais precisam alcançar as versões do aviso e a projeção precisa confirmar a ausência de conteúdo. O app não agenda, substitui ou republica alertas. A retirada depende de uma oportunidade de execução e não apaga o histórico do sistema.

Apenas um lembrete na janela, com permissão explícita, títulos visíveis, histórico de metas conhecido e uma única pendência binária identificável de hoje pode indicar uma conclusão elegível. O alvo local inclui as datas original e efetiva. O cron nunca envia o alvo local. A decisão não grava, não entrega notificações e não autoriza ações por si só. Ver [plano do P6](P6-NOTIFICACOES-E-EXPERIENCIA-OFFLINE.md#5-ações-na-notificação-android).

- **Mobile:** Expo Push Service por `fetch` (`src/push/expo.ts`). `DeviceNotRegistered` (no ticket, ou no recibo lido por um cron pelo menos 15 min depois) remove o aparelho; tickets sem recibo somem em 24 h. Android precisa de Firebase (FCM V1).
- **Web:** Web Push padrão com VAPID, implementação própria em Web Crypto (`src/push/webpush.ts`, RFC 8291 `aes128gcm` + RFC 8292), testada contra o vetor do RFC 8291. No iOS só funciona no PWA instalado.
- Respostas 404/410 (Web Push) e `DeviceNotRegistered` removem o aparelho; outras falhas mantêm. Um aparelho falhando nunca impede os outros.
- **Cron** a cada 15 min (`*/15 * * * *`, UTC), com o instante agendado como "agora". Duas notificações por dia, independentes, decididas por funções puras do core:
  - **Resumo da manhã** às 09:00 locais (janela até 11:59; `isDigestDue`, `selectDigestContent`): pendências de hoje que não são de dia da semana, o total de hoje, as datas únicas de amanhã, os atrasados, "Vence hoje"/"Vence amanhã" das tarefas com prazo. Só sai se há algo. Título "Resumo do dia", até 240 caracteres.
  - **Lembrete** no `reminder_time` (janela de 60 min, `isReminderDue`): "Você tem N hábito(s) pendente(s) hoje.", contando os atrasados.
  - Para os dois avisos, `weeklyNotificationData` lê em um lote de duas consultas por conta as rotinas vigentes e os lançamentos sincronizados da semana local, em ordem de aceitação por rotina. O índice inclui conta, rotina, domingo e sequência. [Regras semanais](P3-METAS-SEMANAIS.md#5-pausas-dispensas-e-lembretes) em `weeklyNotificationCounts` e `weeklySummary`. A contagem semanal ocupa uma frase separada e respeita o limite do corpo. Não há novo tipo de aviso nem outra reserva de envio.
  - Com `show_titles_in_notifications` desligado, nunca cita nomes.
  - Cada tipo é reivindicado em `reminder_state` (upsert condicional) **antes** de enviar: execuções repetidas enviam no máximo uma vez.
  - Seguem as datas efetivas dos adiamentos.
  - Limite: até 40 envios por execução (o Free permite 50 subrequests); quem não couber vai para a próxima.
  - Tags `digest-<data>` e `reminder-<data>`; tocar abre hoje.
- A permissão só é pedida ao ligar lembrete ou resumo nos Ajustes. `reminder_time` é por conta; permissão e registro, por aparelho.
- **Limitação conhecida:** o servidor decide com os dados que tem; uma conclusão offline ainda não sincronizada pode gerar um lembrete desnecessário.
- O mesmo cron, na primeira execução depois das 06:00 UTC, expurga tombstones e mutations antigas (até 8 usuários por execução).

## Exportação de dados

A [rota autenticada](../apps/api/src/routes/exports.ts) `POST /v1/exports` faz uma leitura sem gravação, com `Cache-Control: no-store`. O [contrato](../packages/contracts/src/export.ts) recebe `selection`, limite de 1 a 100 registros por página e cursor opcional. Para JSON, a seleção contém apenas `format: "json"`. Para CSV, usar `format: "csv"`, `table` igual a `daily`, `weekly` ou `entries` e, opcionalmente, os dois limites inclusivos `from` e `to`. O dia final não pode ser futuro no fuso da conta.

O [repositório](../apps/api/src/repos/exports.ts) reaproveita as sete coleções de Insights em ordem de `server_seq`, sem limitar o histórico a 366 dias. Duas chamadas a `db.batch` agrupam 16 consultas por página, além da autenticação. A segunda leitura verifica a sequência e a versão da organização da primeira. A primeira página acrescenta classificações, grupos antigos reconhecidos, uniões e posições no Histórico. Cada página inclui vínculos de reaproveitamento das tarefas que contém. Excluir referências a itens apagados e preservar os registros arquivados.

O servidor vincula a referência e o cursor por HMAC à conta, seleção, limite, instante de início, dia, fuso, vigência das recuperações e revisões dos dados, organização e Histórico. Um conflito retorna 409 e exige reiniciar a leitura. O cursor de exportação é independente da sincronização e dos relatórios. O protocolo de sincronização permanece em 1.

O [cliente](../packages/api-client/src/index.ts) recebe a conta esperada da sessão e valida as páginas antes de entregar os dados. Mesmo para CSV, recebe o histórico de origem para interpretar alterações de regra, recuperações e estornos. O filtro limita as linhas gravadas no arquivo. Os fatos ficam em memória até a geração, sem armazenamento no servidor. O [gerador](../packages/core/src/export-file.ts) emite trechos de texto e calcula as ocorrências diárias e semanais em janelas de até 366 dias. Ver [custo da leitura e geração](P5-ACESSO-RAPIDO-E-PORTABILIDADE.md#validação-local-da-2461). Ver [formatos e privacidade](P5-ACESSO-RAPIDO-E-PORTABILIDADE.md#4-dados-e-formatos-de-exportação).

## Widget Android

O [módulo local do Expo](../apps/mobile/modules/habits-widget/expo-module.config.json) registra o provedor Android. A ponte é opcional. Sem o módulo ou sem instâncias, o app dispensa a leitura do SQLite. Cada atualização começa com uma autorização de uso único em memória, válida apenas para a leitura mais recente no processo. A saída, a invalidação de sessão e a troca de conta cancelam leituras e limpam o arquivo e as instâncias.

O [publicador](../apps/mobile/src/data/local/widget-projection.ts) agrupa em 150 ms as mudanças locais e usa a [projeção da conta](P5-ACESSO-RAPIDO-E-PORTABILIDADE.md#resultado-da-etapa-2). O app solicita nova projeção ao voltar ao primeiro plano, mudar de dia ou fuso e receber alterações. Ao entrar em segundo plano, tenta concluir a atualização imediatamente. A tarefa de sincronização existente também pode publicar uma leitura. Uma falha do widget não interrompe a fila de gravações.

O [provedor](../apps/mobile/modules/habits-widget/android/src/main/java/expo/modules/habitswidget/HabitsWidgetProvider.java) grava apenas os campos permitidos em arquivo atômico privado, fora de backups. O agendamento de 30 minutos solicita ao Android o redesenho da última leitura, sem rede nem inicialização do JavaScript. A validade é conferida a cada leitura. O toque usa uma intenção explícita imutável para a rota protegida `/widget-today`. A última instância removida descarta o cache. Ver [comportamento e limites](P5-ACESSO-RAPIDO-E-PORTABILIDADE.md#3-widget-na-tela-inicial).

## Insights por intervalo

A 2.37.0 conserva `GET /v1/insights` com a janela de 168 dias até ontem e as exceções de prazo e adiamento. Acrescenta [`GET /v1/insights/range`](../apps/api/src/routes/stats.ts) autenticado, com as versões de agenda, metas quantitativas e semanais. O [contrato](../packages/contracts/src/insight-range.ts) aceita `from` e `to` inclusivos entre 01/01/1970 e hoje no fuso da conta, até 366 dias. `limit` vai de 1 a 100. Os cursores de relatório são independentes dos de sincronização.

- [D1](../apps/api/src/repos/insight-range.ts). Cada página reúne sequência, organização e sete fontes em um lote de nove consultas, sem uma consulta para cada hábito. Os fatos seguem a ordem de aceitação. As uniões vêm na primeira página. O servidor vincula o cursor à conta, às datas, ao fuso, à política de atrasos e às versões dos dados e da organização. Um conflito retorna 409. Descartar as páginas acumuladas e reiniciar a leitura.
- [Limites](../packages/core/src/insight-periods.ts). A leitura traz contexto antes e depois do período para identificar recuperações. A margem padrão é de 15 dias e chega a 366 com a política ampliada de recorrências. Tarefas e hábitos com adiamentos podem exigir o histórico inteiro de conclusões e lançamentos. Para metas semanais, ler as semanas que intersectam o período e calcular a taxa pelo sábado de fechamento.
- [Web](../apps/web/src/lib/insight-range.ts). Conferir usuário, data local e fuso em cada resposta. Consumir todas as páginas e deduplicar antes de entregar os fatos. Em caso de conflito ou mudança de sequência, repetir a leitura das duas janelas uma vez. Resposta 404 da API anterior indica indisponibilidade. A chave da consulta inclui conta, fuso, dia e intervalos. A seleção de IDs é aplicada aos fatos em memória. Apenas o detalhe pode preservar o intervalo atual completo quando a referência sofre uma falha de transporte. A chave também distingue essa opção. Troca de conta, fuso, dia ou versão invalida a comparação.
- [Android](../apps/mobile/src/data/local/insight-range.ts). `readInsightRange` lê a janela e a referência opcional na mesma transação SQLite, confere a conta e projeta as filas diária, quantitativa e semanal. `ready` informa pendências e conflitos. `unsupported` ou `incomplete` não devolvem fatos. Quando um envio semanal avança a sequência além do cursor de metas, o motor faz uma nova reconciliação diária e quantitativa no mesmo ciclo. Se outra gravação avançar a sequência novamente, a leitura segue protegida pela conferência dos cursores. Reler após o ciclo mesmo sem novos lançamentos.
- [Cálculo compartilhado](../packages/core/src/insight-metrics.ts). Passar os fatos completos, o intervalo, hoje, fuso e IDs selecionados. Usar [comparações](../packages/core/src/insight-comparison.ts) somente entre leituras coerentes. As [regras de interpretação](P4-INSIGHTS-APROFUNDADOS.md#2-como-interpretar-as-contagens) separam atividade, planejado, recuperações e resultado semanal.

## Metas semanais

No protocolo 1, `GET /v1/sync/weekly/pull` anuncia `weekly_version: 1`. Confirmar o suporte antes de habilitar a escrita. O cliente pode enviar `X-Habits-Weekly-Version: 1` com a opção `weeklyGoals`. A consulta por intervalo e a escrita exigem esse cabeçalho. Rotinas semanais ficam fora das listas diárias e das mutações binárias. Uma API sem a rota semanal não confirma a operação.

- `POST /v1/sync/weekly/push` recebe protocolo, versão semanal e uma mutação. A criação inclui a primeira meta. A edição dos dados da rotina exige a revisão atual e preserva os períodos passados. As [regras da meta e do progresso](P3-METAS-SEMANAIS.md#etapa-1-implementada) usam a versão e o histórico da semana.
- No D1, `weekly_routines` guarda a rotina e as versões. `weekly_entries` guarda um recibo por conta e identificador de mutação. O lote grava a revisão da rotina e o recibo juntos, condicionado à revisão anterior e a um token exclusivo da escrita. Reenviar a mesma operação retorna `duplicate` com a revisão original. Reutilizar o identificador com outro conteúdo gera conflito. A revisão da rotina avança a cada operação aceita. Só recibos com `delta` não nulo entram no histórico de progresso, inclusive dispensas com valor zero.
- O pull intercala rotinas e lançamentos por `server_seq`. Ler até `has_more: false` antes de calcular totais. Em caso de `reset`, reconstruir o espelho a partir do cursor devolvido. `facts_seq` identifica a sequência da conta no momento da leitura.
- `GET /v1/weekly?from=AAAA-MM-DD&to=AAAA-MM-DD` aceita `habit_id` opcional e inclui as semanas inteiras que intersectam o intervalo, de domingo a sábado. Tanto essa consulta quanto o pull aceitam `cursor` e `limit`. O cursor de intervalo é específico para o filtro. Somente o pull global alimenta o espelho SQLite v11 do Android. O espelho rejeita páginas marcadas com `range`.

### Leitura semanal nas interfaces

Na web, `useWeeklyRange` compartilha o histórico incremental por conta. O cliente termina a paginação antes de exibir mudanças, aplica o filtro por intervalo em memória e verifica o identificador do recibo em cada gravação. No Android, a interface lê o saldo projetado pelo espelho e pela fila. Em ambos, `weeklyView` seleciona a versão vigente e `weeklyMapGrid` acrescenta os subtotais sem gravar conclusões diárias. A preferência de arquivamento usa a mesma rota de Histórico. A API verifica a propriedade da rotina em uma das duas tabelas da conta.

### Fila semanal no Android

O SQLite v12 adiciona `weekly_outbox`. A gravação exige conta ativa, configuração de fuso, espelho completo e suporte semanal confirmado. A projeção local aplica as operações válidas na ordem da fila sobre os registros confirmados. Uma rejeição bloqueia as operações seguintes da mesma rotina. A virada de domingo preserva a data e a versão originais.

Depois da sincronização diária, o motor consulta o fluxo semanal. Reenvios após perda de resposta usam o mesmo identificador. Os recibos aceitos permanecem na fila até o espelho alcançar a revisão indicada. O motor grava todas as páginas e remove os recibos refletidos em uma transação. Uma API antiga desabilita novas gravações semanais e preserva a fila e o espelho. Reiniciar e reconstruir o espelho preservam a fila. Trocar de conta ou limpar os dados remove a cópia local e a fila.

A tela de Sincronização mostra o motivo da rejeição e o saldo confirmado quando disponível. Para marcações, dispensas e correções com revisão desatualizada, o app revalida a intenção no núcleo antes de oferecer nova confirmação. O reenvio explícito recebe outro identificador, mantém a data e ocupa a mesma posição na fila. Uma mudança no cursor invalida a confirmação aberta. Descartar remove apenas a operação rejeitada.

## Metas quantitativas

Desde a 2.30.0 a API oferece uma extensão opcional do protocolo 1. As [regras por ocorrência](P2-METAS-QUANTITATIVAS.md#etapa-1-implementada) ficam no core. Desde a 2.31.0 o Android negocia a extensão na sincronização. Na 2.32.0, web e Android compartilham a validação do rascunho e a prévia de vigência em [goal-draft.ts](../packages/core/src/goal-draft.ts). O formulário salva a rotina antes de gravar a versão da meta. Se a segunda operação falhar, repetir somente a meta com o mesmo identificador. A criação da rotina e a configuração da meta são operações separadas.

Na web, [goals.ts](../apps/web/src/lib/goals.ts) guarda o histórico por conta em memória. A consulta percorre as páginas antes de substituir o resultado anterior. Para editar, o fluxo geral fornece também as conclusões desfeitas, que continuam protegendo a vigência original. Uma alteração aceita ou um conflito atualiza os dados da meta, do dia e dos indicadores.

- `GET /v1/sync/goals/pull` autenticado anuncia `protocol: 1` e `goal_version: 1`. A web anuncia que entende metas nas leituras e valida ambos antes de habilitar gravações. O Android negocia o suporte antes de atualizar o espelho. Em API antiga, manter a intenção na fila. Nunca converter uma meta em marcação binária.
- `POST /v1/sync/goals/push` exige `X-Habits-Goal-Version: 1` e recebe uma operação por requisição no [envelope de metas](../packages/contracts/src/goal-sync.ts). Os tipos são `goal.set`, `progress.add`, `progress.correct` e `progress.reverse`. O lote geral continua aceitando apenas as operações anteriores. A resposta confirma o identificador e indica aplicação ou repetição. Conflitos retornam 409 com o motivo em `error.details.reason`. Se o motivo for `retry`, repetir com o mesmo identificador. Uma correção desatualizada exige revisão.
- D1 guarda as versões ordenadas e a revisão por conta e hábito em `goal_states`. A tabela `goal_entries` conserva a operação por conta e identificador, inclusive após um estorno. Em `goal.set` a diferença é nula. Os demais registros guardam a diferença aceita por ocorrência. A revisão do hábito inclui edições de meta. A revisão usada em correções conta apenas lançamentos da ocorrência.
- A gravação compara a sequência da conta e a revisão lida. Um único lote condiciona o histórico e as conclusões ao recibo da tentativa vencedora. Mover a conclusão de uma recuperação para a data devida gera a baixa da antiga e a nova conclusão no mesmo lote. A API recalcula uma vez após concorrência. O D1 atribui as sequências por gatilhos.
- O pull de metas tem cursor opaco próprio, `limit`, `has_more` e `facts_seq`. Uma página pode trazer lançamentos antes da versão correspondente. Consumir todas as páginas e reconciliar com a sequência do pull geral antes de exibir resultados. Se houver `reset`, reconstruir o espelho afetado. SQLite v9 persiste cada página e o cursor em uma transação e descarta respostas de outra conta ou de um cursor anterior.
- Sem o cabeçalho, rotinas com histórico quantitativo ficam ocultas mesmo se voltarem ao modo binário. O pull geral envia uma exclusão apenas para o espelho antigo. Ao ativar suporte, refazer o pull geral completo preservando a fila. A API protege datas quantitativas contra marcações binárias inclusive de clientes novos. Mudanças de agenda dessas rotinas ficam bloqueadas até haver análise do impacto nos lançamentos.

### Fila de metas no Android

A migração SQLite v10 cria `goal_outbox`, separada da fila de marcações binárias. A conta ativa é verificada antes de gravar. Reiniciar o app ou reconstruir o espelho mantém a fila. A troca de conta e a limpeza explícita dos dados a apagam junto com o espelho. Os contadores de pendências e o aviso de saída incluem metas.

1. O [motor de sincronização](../apps/mobile/src/data/sync/engine.ts) consulta a extensão antes de anunciar suporte. A primeira sincronização compatível refaz a leitura geral completa para recuperar rotinas ocultadas de clientes antigos. Uma API antiga sem a rota de metas continua atendendo contas binárias. Se já houver metas no espelho e a rota desaparecer, o motor mantém os dados locais e tenta novamente depois.
2. A [projeção local](../apps/mobile/src/data/local/goal-projection.ts) aplica as operações ainda não reconciliadas em ordem por rotina, usando a data da conta e as regras do core. Atualiza em memória o progresso e a conclusão. Em caso de conflito, preserva o estado confirmado e interrompe a projeção das operações seguintes daquela rotina.
3. A fila geral é enviada antes das metas para que as rotinas novas já existam. Uma criação recusada bloqueia o envio das metas dependentes. Sem resposta, o identificador permanece o mesmo. Uma resposta com outro identificador não serve como confirmação.
4. Um recibo válido mantém a operação em `applied` até o pull. O motor compara `facts_seq` dos dois fluxos e tenta reconciliá-los até três vezes. A mesma transação grava as páginas, os cursores e as conclusões e remove apenas operações confirmadas no espelho. Em falha, o estado anterior continua disponível.
5. **Ajustes → Sincronização** mostra as intenções em espera ou recusadas. Uma correção desatualizada permite comparar o saldo confirmado até a data escolhida com a intenção original. Confirmar substitui a correção na mesma posição com novo identificador e revisão atual. Se o cursor mudar durante a revisão, é preciso conferir novamente. Descartar remove apenas a intenção recusada.

## Sincronização offline (mobile)

Regras compartilhadas em `packages/core/src/sync.ts` (`applyMutation`, `materialize`, `orderOutbox`, `blockedBy`, `remapIds`); contratos em `packages/contracts/src/sync.ts` (protocolo 1). A web é só online.

- **Mutations** usam `mutation_id` (UUID v7) e as regras das escritas REST. Além de `habit.create`, `habit.update`, `habit.delete`, `habit.restore`, `completion.set`, `reschedule.create` e `reschedule.undo`, existem `lifecycle.create` e `lifecycle.update`. Uma API antiga rejeita esses tipos e a alteração permanece em Falhas para nova tentativa. A atualização exige `expected_lifecycle`, com o período lido ou `null` na ausência dele. Se outra edição mudou esse período, o servidor devolve conflito.
- **Atualização do espelho.** A versão 5 refaz a leitura completa para recuperar exceções, períodos e versões da repetição que um aplicativo antigo não armazenou. A troca do espelho ocorre após a leitura completa, mantendo a fila offline.
- **`POST /v1/sync/push`** (até `SYNC_PUSH_MAX_MUTATIONS` = 100; o app manda 20): cada mutation é validada sozinha (uma inválida ou de tipo desconhecido é rejeitada sozinha), aplicada em ordem sobre os registros em memória e gravada num único `db.batch`. Resultado por mutation: `applied` (+ `canonical_id`), `duplicate` ou `rejected` (permanente: `not_found`, `conflict`, `date_out_of_range`, `validation_error`).
- **Cursor:** `server_seq`, contador por usuário atribuído por triggers a toda linha inserida ou alterada. `GET /v1/sync/pull` lê as tabelas num batch (snapshot consistente), devolve o cursor opaco `1.<seq>`, `has_more`, `remaining` e os registros com tombstones. Cursor abaixo de `purged_seq`, acima de `seq` ou ilegível responde `reset: true`: o app apaga o espelho, mantém o outbox e baixa tudo.
- **Conflitos:** salvo as verificações de [exceções](#exceções-por-ocorrência), de período e de [repetição](#versões-da-repetição), vence a última escrita na ordem em que o servidor aplica (chegada), nunca o relógio do aparelho; o servidor carimba os instantes. Hábitos mesclam por campo. Conclusões são únicas por `(habit_id, date)`; o primeiro id fica e o `canonical_id` reescreve o local.
- **Relógio errado no aparelho:** não afeta ordem nem instantes, mas muda o "hoje" do aparelho; fora da janela vira `date_out_of_range` em "Falhas". O app avisa quando o cabeçalho `Date` difere mais de 5 min.
- **Retenção:** tombstones e mutations processadas por 90 dias (`TOMBSTONE_RETENTION_DAYS`, `PROCESSED_MUTATION_RETENTION_DAYS`).
- **No aparelho** (`apps/mobile/src/data/local/`): um espelho do servidor (escrito só pelos pulls) mais um outbox; as telas leem `materialize(espelho, outbox)`. Uma mutation rejeitada para de ser reaplicada (a tela volta ao estado do servidor) e fica em "Falhas" até "Tentar de novo" ou "Descartar".
- **Motor** (`apps/mobile/src/data/sync/`): push (ordem de dependência), pull página a página (cursor gravado na transação da página), ajustes. Uma execução por vez (trava em memória + lease de 60 s no banco). Offline e erros transitórios: backoff exponencial com jitter (base 5 s, teto 15 min, respeita `Retry-After`). 401 encerra a sessão mantendo o banco do mesmo usuário.
- **Gatilhos:** abrir o app, voltar ao primeiro plano, rede de volta, 2 s após uma escrita local (8 s ao confirmar um lembrete dentro do app para dar tempo de desfazer), a cada 5 min ativo, puxar para atualizar e `expo-background-task` (pelo menos a cada 15 min, decidido pelo sistema).
- "Sair" apaga o banco do aparelho depois de avisar sobre pendências; outro usuário entrando apaga antes.

## Clientes

- Os dois clientes calculam grade, dias e resumos pelo `core`. A web lê da API; o mobile, do banco local (`dayView`/`summarizeYear` do core produzem o mesmo que `/v1/day` e `/v1/summary`).
- TanStack Query nos dois. No Android, após gravar, cancelar as leituras locais em andamento das consultas afetadas antes de invalidá-las. Isso impede que uma consulta inicial ou um pré-carregamento anterior à gravação devolva dados antigos ao cache. Ver [consultas locais](../apps/mobile/src/data/query-keys.ts). Rotas: TanStack Router (web, rotas em código) e Expo Router (mobile).
- **Web:** PWA com `vite-plugin-pwa` (`injectManifest`), push no service worker, sem cache em tempo de execução (respostas autenticadas). Tailwind v4 + componentes shadcn/ui reestilizados com tokens. Detalhes em `apps/web/CLAUDE.md`.
- **Mobile:** NativeWind 4 (Tailwind v3), `expo-notifications`, Reanimated, development build (o Expo Go não tem todos os módulos nativos). Abas Hoje · Histórico · Hábitos, Ajustes na engrenagem. Detalhes em `apps/mobile/CLAUDE.md`.
- A URL da API vem de configuração (`VITE_API_URL`, `EXPO_PUBLIC_API_URL`), nunca fixa no código. Em produção a web e a API dividem a mesma origem (`/api/*` vai para o Worker), sem CORS.

## Compatibilidade entre versões

A API mais nova roda ao lado de builds e bundles OTA mais antigos, com outboxes pendentes:

- migrations só aditivas; remoções em duas etapas ([DEPLOYMENT.md](DEPLOYMENT.md#mudança-destrutiva-em-duas-etapas));
- protocolo de sync fixo em `1`, só com acréscimos opcionais; tipos de mutation novos são rejeitados sozinhos por uma API antiga;
- tipos de agenda novos ficam escondidos de clientes que não enviam a versão correspondente;
- o app guarda a versão do espelho (`meta.schedule_version`, `meta.mirror_version`) e baixa tudo de novo uma vez quando ela muda;
- o workflow de deploy publica a API antes de qualquer OTA.
