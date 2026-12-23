# Manual checks

Device and browser checks that automated tests do not cover, per version, newest first. Each list assumes the version is deployed in the order its [CHANGELOG](../CHANGELOG.md) entry gives and that the phone (Ajustes) shows that version. Use test habits: the owner's phone holds real data. Before any adb tap, confirm the app is in the foreground. Open items are tracked in the [roadmap](ROADMAP.md).

To simulate dates locally: `pnpm --filter api db:seed:local --today <YYYY-MM-DD>` with a development build on the local API (or the PC's date for the web); for the cron, `curl "http://localhost:8787/cdn-cgi/local/scheduled?cron=*/15+*+*+*+*&time=<ms>"`.

## Pendências de qualidade

Esta é a lista ativa. As seções por versão preservam os roteiros e as evidências anteriores. Caixas antigas, inclusive de comportamentos substituídos, não representam entregas em aberto por si só. Usar conta de teste, registrar versão, ambiente e resultado e evitar dados pessoais nos registros.

| Ambiente                     | O que ainda conferir                                                                                                                                                                                                                   |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web e Android                | [Metas semanais](#2350-metas-semanais) nas quatro modalidades, edição, dispensa e estorno na virada de semana, reconexão entre clientes e [avisos reais](#2360-avisos-semanais). Conferir com leitor de tela e teclado onde aplicável. |
| Android com o app atualizado | Concluir e desfazer durante carregamento, reconectar e conferir Hoje antes de reiniciar. Se divergir, comparar **contagem em tela, cache, SQLite e etapa da fila**. Registrar apenas totais e códigos de erro.                         |
| Android com acessibilidade   | Repetir com TalkBack, fonte ampliada e movimento reduzido. Cobrir temas, ordem manual, Desfazer, Histórico, formulários, mapa, [metas diárias](#2321-integração-de-metas), [Insights](#2411-integração-de-insights) e notificações.    |
| Android com dados sintéticos | [Arrastar em listas longas](#2420-ordem-manual-no-android), testar os [cartões](#2510-cartões-de-hábitos-no-android) com nomes extensos, recuperação, adiamento e vínculos. Simular falha ao gravar no destino da exportação.          |
| Android em uso real          | Conferir expiração do widget e economia de bateria. Testar avisos de metas e lembretes em segundo plano, após reinício, com troca de conta e em dois aparelhos. Respeitar os [limites da bandeja](ROADMAP.md#evoluções-futuras).       |

## Qualidade local da 2.52.1

Rodada de 23/12/2026 com dados sintéticos, sem ADB, entrega de push ou acesso a contas reais.

### A · Interface web

- Chromium com movimento reduzido, API e D1 locais isolados. Hoje, Insights, Hábitos e Ajustes em claro e escuro, a 320, 390, 640, 768, 1.024, 1.280 e 1.920 px, sem rolagem horizontal do documento. A janela de 640 × 400 simula o espaço disponível a 200% em 1.280 × 800. Com fonte raiz a 200% nessa largura também não houve transbordamento nos controles medidos.
- axe-core sem violações detectadas nas regras WCAG A/AA selecionadas no login, nas quatro páginas a 320 e 1.280 px e no formulário de criação a 320 px. Conta vazia verificada a 390 px. Isso não comprova a experiência com leitor de tela.
- [AppLayout](../apps/web/src/components/app-layout.tsx#L99) passou a oferecer “Pular para o conteúdo”. Tab revelou o atalho, Enter focou o conteúdo e Tab chegou ao primeiro controle. O link da marca passou de 28 para pelo menos 44 px de altura. Na janela de 320 × 500, nenhum controle percorrido ficou totalmente coberto pela barra inferior. A criação aceitou um nome de 80 caracteres sem espaços. Com 60 rotinas, 59 delas com um trecho de 65 letras sem espaços, Hoje e Hábitos mantiveram a largura de 320 px e passaram pela análise automática. A faixa semanal rolou internamente.

### B · Consistência e concorrência

- Duas sessões independentes de Chromium marcaram a mesma rotina ao mesmo tempo. Ambas mostraram a conclusão. Desfazer em uma delas e recarregar as duas restaurou a pendência nas duas.
- [Testes de calendário](../packages/core/src/insight-metrics.test.ts) com viradas de ano, semana e fevereiro bissexto, UTC+14, UTC+5:45 e dias de 23 e 25 horas. Hoje e mapa mantiveram 4/5, com sequência válida e sem dia perfeito. Os lançamentos semanais ficaram separados da taxa diária em Insights e CSV.
- [SQLite em memória e TanStack Query](../apps/mobile/src/data/query-keys.test.ts) reproduziram uma leitura iniciada antes da gravação que terminava depois e deixava Hoje com 0/1 após concluir ou 1/1 após desfazer. A correção cancela essas consultas antes de invalidar o cache. A regressão inclui pré-carregamento e estorno. Se a última gravação de uma série falhar, Hoje também volta a consultar o banco. A corrida explica como o sintoma pode ocorrer, mas a causa no [Galaxy](#2520--entrega-real-no-galaxy) permanece sem confirmação.

### C · Robustez e custo

- [D1 isolado](../apps/api/test/insight-cost.test.ts), 120 rotinas e 1.200 conclusões de 2022 a 2026. JSON em 14 páginas, 253.719 bytes de respostas, todos os IDs da conta uma vez, máximo de 18 instruções por pedido e 4 parâmetros por instrução. Os relatórios de 2026 e 2025 usaram 6 e 9 páginas, com pico de 12 instruções e 9 parâmetros. A lista usou 3 instruções em um pedido.
- [Cliente de exportação](../packages/api-client/src/export.test.ts) interrompido após a primeira página com HTTP 401, 429, 500 e 503. A nova tentativa começou do início sem reaproveitar dados parciais.
- Perfis em Node sob carga concorrente. Com 100 hábitos e 58.400 conclusões, o relatório anual levou 453 ms e a lista com 13.440 conclusões recentes levou 67 ms. Em três execuções sobre 1.826 dias de 20 rotinas, CSV com 36.520 linhas levou 343–423 ms e JSON com 29.236 registros levou 408–493 ms. Esses tempos não medem CPU do Worker em produção nem desempenho em aparelho.
- Auditorias completa e de produção do pnpm sem vulnerabilidades conhecidas no momento da consulta. Verificação do lockfile aprovada.
- Tipagem, lint e 2.143 testes aprovados nos sete pacotes. O build web gerou o service worker. O Vite avisou que o JavaScript principal minificado (997.889 bytes, antes da compressão) excede o aviso de 500 kB. Medir o carregamento inicial em rede limitada antes de decidir como dividir o arquivo.

## 2.52.0 · Investigação da sincronização

Em 23/12/2026, os [testes do mecanismo de sincronização](../apps/mobile/src/data/sync/engine.test.ts) usaram SQLite em memória, um servidor simulado e falhas controladas. O objetivo era entender o [erro observado no Galaxy](#2520--entrega-real-no-galaxy).

| Interrupção                                                                          | Situação antes da recuperação                                          |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| Envio recusado temporariamente                                                       | Uma alteração pendente e nenhuma conclusão no servidor                 |
| Resposta perdida após o aceite                                                       | Uma alteração pendente e uma conclusão no servidor                     |
| Leitura das alterações após o aceite                                                 | Alteração aceita na fila, aguardando atualização local                 |
| Leitura das preferências, leitura semanal ou gravação semanal interrompida no SQLite | Uma conclusão no servidor e fila diária vazia, mesmo com erro no ciclo |
| Retorno ao app durante uma gravação, com falha ao ler preferências                   | Envio adiado até a próxima tentativa, com uma alteração pendente       |

A consulta local de Hoje manteve 1 de 1 nos sete cenários. Nos seis primeiros, recriar o mecanismo sobre o mesmo banco e sincronizar deixou a fila vazia e uma única conclusão no servidor. No último, a nova tentativa recuperou a sincronização sem reiniciar.

O indicador de erro resume o ciclo inteiro. Uma falha posterior ao envio pode aparecer mesmo quando a conclusão já foi aceita. A queda para 0 de 1 não se repetiu na leitura local. Estes testes não renderizam a tela, não exercitam o cache do React Query e não usam o adaptador SQLite do Android. A causa da divergência visual continua indeterminada.

## 2.52.0 · Validações sem aparelho

Em 23/12/2026, os ensaios usaram dados sintéticos. O navegador acessou a API e o D1 de desenvolvimento em uma cópia isolada.

- **Regressão automatizada.** Os 2.121 testes dos sete pacotes passaram considerando as reexecuções. Um teste da API excedeu cinco segundos na primeira execução. Os 380 passaram com três processos. Na web, quatro testes falharam na execução conjunta, três por tempo excedido. Os 59 testes dos três arquivos afetados passaram com um processo. Os limites de tempo não foram alterados.
- **Avisos da API no Android.** Em um ensaio temporário, o [envio da API](../apps/api/src/push/dispatch.ts) serializou lembrete, resumo e teste para três destinos simulados, dois com vínculos distintos e um legado. O transporte capturou nove mensagens, quatro com identificação. A [leitura em primeiro plano](../apps/mobile/src/features/notifications/foreground.ts) aceitou o primeiro lembrete e ignorou sua repetição. Após concluir a última tarefa offline e reabrir o armazenamento SQLite, a [reconciliação](../apps/mobile/src/features/notifications/tray.ts) retirou somente esse lembrete. O resumo com prazo para amanhã permaneceu. Desfazer manteve oito avisos. O ensaio simulou o transporte e a bandeja, sem entrega pelo Firebase ou execução no Android.
- **Web com teclado.** Em Chromium com movimento reduzido, Enter abriu a criação e o filtro do mapa. Escape devolveu o foco ao botão de origem em ambos. Em Ajustes, abrir e fechar a exportação manteve o foco em Exportar. A escolha de tema claro persistiu após recarregar.
- **Largura da web.** Em Hoje, Insights, Hábitos e Ajustes a largura do documento coincidiu com a janela em 320, 390 e 1.280 px, com 844 px de altura. O ensaio no tema escuro usou a cópia da 2.51.0 e o claro usou a 2.52.0. A única diferença na web foi a versão. A medição não verifica recortes internos ou leitura pelo TalkBack.

## 2.51.0 · Conta de teste local

Em 22/12/2026, a web rodou em Chromium com D1 local separado, conta sintética e dados de exemplo. A validação usou o código da 2.51.0. Os resultados abaixo não cobrem o serviço de produção.

- **Hoje e Histórico.** Marcar uma rotina levou o total de 2/9 para 3/9 e Desfazer restaurou 2/9. Com uma nova tarefa, concluir levou de 2/11 para 3/11, a tarefa apareceu em Geral com a data correta e desmarcar restaurou 2/11. A busca em Geral encontrou a rotina de Arquivados com o selo correto. A movimentação nos dois sentidos atualizou os totais. Reordenar por seta persistiu após recarregar e a ordem inicial foi restaurada.
- **Metas e Insights.** A meta diária ficou em 2 de 10 páginas. A evolução individual mostrou o saldo de hoje fora das taxas encerradas. A meta semanal ficou em 15 min de 2 h e a revisão da semana atual indicou 1 h 45 min restantes. Conferidas as consultas de 4 e 12 semanas e a navegação da semana encerrada até a atual.
- **Interface.** O tema claro persistiu após recarregar e foi possível voltar ao escuro. Hoje, Hábitos, Insights e Ajustes não excederam 390 px de largura no teste de 390 × 844. A web voltou a mostrar a tarefa após reconectar e recarregar.
- **Exportação.** Baixados o JSON e os três CSVs. Na seleção de 30 dias houve 176 ocorrências e dois lançamentos. Identificadores e valores dos dois lançamentos conferiram com o JSON após converter os milésimos de quantidade. O CSV semanal trouxe apenas o cabeçalho, pois o primeiro sábado da meta estava fora do intervalo. Falta verificar uma semana encerrada e a abertura no LibreOffice.

### Android e web na mesma conta de teste

No Galaxy S23 Ultra, o ensaio usou um APK ARM64 local da 2.51.0 com identificador próprio, sem Firebase nem OTA, e o mesmo D1 de teste da web. A interrupção foi limitada ao encaminhamento da API por USB. O Android manteve a conexão de rede. O teste de reinício encerrou e reabriu o processo do app.

| Observação                             | Android                 | Web                     |
| -------------------------------------- | ----------------------- | ----------------------- |
| Após o primeiro login                  | 2/11, 2 páginas, 15 min | 2/11, 2 páginas, 15 min |
| Sem acesso à API, após reabrir o app   | 3/11, 2 páginas, 30 min | 2/11, 2 páginas, 15 min |
| Após reconectar e retomar o app        | 3/11, 2 páginas, 30 min | 3/11, 2 páginas, 30 min |
| Após incrementar pelo cartão de Ativos | 3/11, 4 páginas, 30 min | 3/11, 4 páginas, 30 min |

- **Fila e resumo.** Marcar, desmarcar, desfazer a desmarcação e adicionar 15 min à meta semanal deixou quatro operações pendentes. Elas sobreviveram ao reinício. O resumo mostrou oito pendências do dia, dois atrasos, uma meta semanal e a indicação de sincronização pendente. A indicação desapareceu ao reconectar. Em outra interrupção, alterar e desfazer uma rotina deixou duas operações na fila. Após sincronizar, o total permaneceu em 3/11 nos dois clientes.
- **Cartões e ordem.** Conferidos Ativos no tema escuro e Histórico no claro com gráfico e menu dentro da borda. O gráfico da tarefa abriu Evolução e Voltar retornou à lista. O menu moveu a tarefa para Arquivados e de volta ao Geral com selo e contagens coerentes. O arraste pela alça mudou a ordem também na web. A seta restaurou a ordem nos dois clientes.
- **Insights.** Os dois clientes mostraram 92/160 em quatro semanas e 252/480 em doze semanas. A consulta de doze semanas e a abertura da revisão da semana encerrada funcionaram com a API desconectada no Android.
- **Exportação.** Após criar a tarefa adicional, o Android gerou o CSV de 30 dias com 177 registros. Cancelar o seletor nativo manteve o arquivo pronto para nova tentativa. O arquivo foi descartado no app.

O ensaio não exerceu push real, autenticação na tela bloqueada, troca de conta, widget no launcher, gravação final pelo seletor, TalkBack, economia de bateria, viradas do calendário ou reinício do aparelho. A instalação temporária foi removida e o build 17 permaneceu instalado.

### 2.51.0 · Ensaios complementares

Em 22/12/2026, foram executados 225 testes selecionados (90 do core, 57 do mobile e 78 da API), além das verificações Java de estado do widget. Todos passaram. Os testes de cron usaram relógio injetado e transporte simulado. Cobriram sobreposição de ciclos, entrega tardia, avisos de resumo e lembrete no mesmo horário, limite da meia-noite e término inclusivo. Não mediram entrega real pelo Firebase.

O LibreOffice Calc 26.8.4 importou em modo sem janela três arquivos gerados pelo core com dados sintéticos. A leitura das planilhas convertidas confirmou 12 colunas diárias, 11 semanais e 12 de lançamentos, semana encerrada com 60 de 60 minutos, valores numéricos 12,501 e −12,501 e nenhuma célula de fórmula. Aspas, acentos e ponto e vírgula dentro do nome permaneceram no mesmo campo. A quebra de linha virou espaço no CSV.

### Galaxy S23 Ultra · Troca de data e isolamento

Nova instalação temporária da 2.51.0 com duas contas locais e o launcher da Samsung. O TalkBack permaneceu desligado. Para simular indisponibilidade do servidor, foi interrompido somente o encaminhamento USB da API. O APK de teste não recebeu push do Firebase.

- **Virada real do dia.** A conta em `Asia/Yangon` passou de 22 para 23/12 às 14h30 de Brasília, mantendo o relógio do telefone. Na web e no Android, a rotina no último dia de vigência saiu de Hoje e a nova entrou sem recarregar. A web refletiu a mudança às 14h30min31s e o Android já a mostrava na inspeção das 14h30min37s. O widget passou para 23/12 com duas pendências.
- **Widget.** Sem acesso à API, uma conclusão reduziu o total para uma pendência e exibiu o aviso de alterações pendentes. Após reconectar, o aviso desapareceu e a web confirmou 1/2. Ao sair, o widget deixou de exibir os totais e o toque abriu o login. A outra conta mostrou 7 pendências e 2 atrasos em 22/12. Após dispensar uma ocorrência atrasada no cartão, as duas instâncias mostraram 7 pendências e 1 atraso. Uma delas estava redimensionada. Remover a última e reinserir exibiu a chamada para abrir o app antes de atualizar os totais.
- **Insights.** Com o Android desconectado da API, uma edição de ontem em outro cliente local manteve a leitura local em 92/160. Após reconectar e retomar, o relatório passou para 91/160. Restaurar a conclusão e retomar o app devolveu 92/160.
- **Exportação.** O período de 90 dias foi de 25/09 a 23/12. A seleção de todo o histórico gerou um CSV diário de 549 bytes em Downloads. Os quatro registros incluíram a rotina encerrada no dia 22 e a nova no dia 23. Após conferir o conteúdo, o arquivo de teste foi removido. Uma nova exportação preparada antes de sair não apareceu na conta seguinte.

O APK temporário e as instâncias foram removidos ao final. O Habits de produção continuou instalado no build 17.

## 2.51.0 Cartões de Hábitos no Android

Em 22/12/2026, a árvore de acessibilidade do build 17 mostrou **Ver evolução** e **Mais ações** como controles separados no Histórico → Geral, com alvos de 124 × 124 pixels físicos nos cartões inteiramente visíveis. A inspeção parcial não comprova o aspecto das bordas, a navegação por TalkBack ou as ações abaixo.

- [ ] Em Ativos, conferir rotina simples, tarefa, meta quantitativa, prazo atrasado e meta semanal. Cada cartão deve ter uma só borda. Tocar no nome, no gráfico e em Mais ações separadamente. Verificar o mapa filtrado e o retorno à lista.
- [ ] Registrar progresso e verificar que o atalho de incremento, os botões de atraso e o registro semanal não abrem o editor. Testar Reordenar por arraste e setas.
- [ ] No Histórico, conferir o texto de conclusão anterior e as ocorrências vinculadas. Mover entre Geral e Arquivados usando ⋮, repetir pela busca e conferir o selo Em Arquivados. Validar a indisponibilidade da ação quando faltar a base do arquivo.
- [ ] Conferir temas, nomes longos, fonte ampliada, foco ao fechar o menu e leitura dos ícones com TalkBack. Conferir Hoje e Insights sem os controles de gerenciamento.

## P6 Viabilidade das notificações no Android

**2.52.0 · Retirada seletiva**

- [x] Em 23/12/2026, o Galaxy S23 Ultra executou o Habits QA 2.52.0, sem internet, com SQLite local e quatro notificações sintéticas. O Android acrescentou uma entrada de agrupamento. A primeira conferência retirou apenas o aviso vencido. Ocultar nomes retirou o aviso atual. Permaneceram o teste, o aviso de outro vínculo e o agrupamento.
- [x] Em outra rodada, o botão Descartar do ensaio removeu o aviso atual pela API nativa. A conferência seguinte retirou o vencido e não recriou o descartado. Na última rodada, sair da conta sintética retirou os dois avisos do vínculo anterior. A cópia foi desinstalada e a contagem de avisos do pacote voltou a zero. O ensaio não cobriu o gesto de deslizar, a tela bloqueada nem o transporte remoto.

### 2.52.0 · Entrega real no Galaxy

Em 23/12/2026, o Galaxy S23 Ultra recebeu avisos do Habits QA com a conta sintética no fuso Asia/Karachi. O evento agendado foi disparado manualmente no Wrangler local dentro da janela dos dois avisos. O envio passou pelo Expo e pelo Firebase reais. A pontualidade do cron de produção não foi avaliada.

- **Preparação.** A configuração do Firebase continha duas chaves. O primeiro APK usou a chave do pacote principal e recebeu 403 no registro. A cópia recompilada apenas com a chave de teste registrou o dispositivo. Após duas recusas por `InvalidCredentials`, associar a credencial FCM V1 existente ao pacote de teste no EAS permitiu a entrega. As reservas diárias foram reiniciadas apenas na base sintética entre rodadas.
- **App aberto.** A cópia com diagnóstico identificou os dois avisos. Ao interromper somente o acesso USB à API e concluir a única tarefa do dia, Hoje passou a 1 de 1 com uma alteração pendente. O lembrete saiu e o resumo com prazo para amanhã permaneceu. A reconexão sincronizou a conclusão. Desmarcar a tarefa não recriou o lembrete. Tocar no resumo abriu Hoje.
- **Segundo plano.** Na primeira rodada, Hoje mostrou erro de sincronização e continuou em 0 de 1 após marcar, embora a API tenha recebido a conclusão após reconectar. Reabrir restaurou 1 de 1, mas o lembrete permaneceu. Na repetição, o Expo apresentou as três entradas (dois avisos e o agrupamento) como externas e sem o campo `notice` esperado. A retirada seletiva preservou essas entradas. A causa do erro de sincronização inicial não foi isolada.
- **Limpeza.** Cópia removida, nenhum aviso do QA restante, encaminhamento USB desfeito, servidor local encerrado e inscrição e recibos de teste removidos da base local. Permanecem o cadastro do QA no Firebase e a associação no EAS.
- [ ] Validar a retirada em segundo plano com identificação segura, o botão Desfazer, o descarte manual e a troca de conta entre avisos reais. Não identificar pelo texto nem apagar a bandeja inteira.

**2.51.0 · Produção e protótipo**

### 22/12/2026 · Build 17 e ensaio isolado

Galaxy S23 Ultra, Android API 37, tema escuro, fonte a 115%, economia de bateria desligada. Dados e preferências do Habits preservados.

- [x] **Produção.** Ajustes mostrou a versão ativa 2.51.0 e o build Android 2.51.0 (17). A verificação manual informou que a versão era a mais recente para o build. Com permissão de notificações e o app aberto, o teste de push gerou um aviso do Habits na bandeja com o texto de teste esperado.
- [x] **Ensaio isolado.** O APK temporário sem internet solicitou apenas permissão de notificações. Antes da concessão, a publicação foi recusada. Após conceder, houve um aviso. A atualização mudou o texto e manteve um único aviso. O descarte manual foi registrado e tentar atualizar deixou a bandeja sem o aviso. A retirada explícita também zerou a contagem. Não se mediram som, vibração ou latência de entrega.
- [x] **Toque e processo.** O toque no corpo retornou ao ensaio com a tela existente e após confirmar a ausência do processo em segundo plano. No segundo caso o Android restaurou a tarefa e o ensaio registrou o toque como tela existente. Com o aparelho desbloqueado, **Simular conclusão** registrou um evento por tentativa e retirou o aviso, inclusive sem processo ativo. O receptor só consumiu o evento sintético.
- [ ] **Bloqueio.** O dono confirmou que o botão não apareceu na tela bloqueada. Não foi possível verificar o pedido de autenticação nem o cancelamento e a retomada após desbloquear. O ensaio foi removido e o build 17 permaneceu instalado.

No computador passaram 7 cenários do protótipo, 66 testes selecionados do mobile e 58 da API em bancos isolados. Esses resultados não comprovam execução do Expo ou escrita offline no aparelho. Permanecem sem exercício físico o ciclo agendado com conta sintética, a troca de conta, a reconexão com Desfazer, o reinício, a parada forçada, a economia de bateria e a acessibilidade completa.

**2.50.1 · Integração**

- [x] Referência visual em Galaxy S23 Ultra, Android API 37, build nativo 16 (2.46.1), modo escuro, escala de fonte 115%, notificações permitidas. Conferidos Hoje, mapa anual, Insights, Hábitos, Histórico, Ajustes e criação com o teclado aberto. O formulário manteve o botão acima do teclado. Em Insights, o comparativo quebra linha. Em Hábitos, ações repetidas ocupam bastante altura. No Histórico, o estado cancelado junto da data de uma conclusão anterior pode gerar ambiguidade.
- [ ] Repetir com o cliente do P6, fonte ampliada, tema claro e TalkBack. Medir a entrega real e o tempo até o retorno visual, sem registrar nomes ou identificadores. A inspeção do build 16 não validou a interface nova.
- [ ] Em duas contas sintéticas, trocar um aparelho de conta entre o resumo e o lembrete. Conferir os destinos dos dois envios. Em dois aparelhos da mesma conta, concluir em ambos, desfazer offline em um e conferir que a conclusão independente permanece após a reconexão.

**2.50.0 · Revisar lembrete no app**

- [ ] Com uma conta de teste, habilitar lembrete, exibição de nomes e notificações. Receber o aviso com o app aberto e a preferência de confirmação desligada. Revisar deve abrir Hoje na data atual, sem filtros e sem alterar a contagem.
- [ ] Em outro ciclo, ativar **Ajustes → Notificações → Confirmar conclusão no app**. Sincronizar uma única tarefa binária de hoje antes do envio. Conferir nome, Cancelar, botão Voltar, TalkBack e foco com fonte ampliada. Bloquear ou minimizar o app deve descartar o diálogo.
- [ ] Desconectar após a entrega e antes de confirmar. Tocar duas vezes em Concluir. Conferir 1/1 em Hoje e no widget. Desfazer antes de reconectar e conferir 0/1 nos dois aparelhos após a sincronização. Repetir a entrega e reiniciar sem reaplicar a ação.
- [ ] Com várias pendências, meta quantitativa, nomes ocultos ou fila anterior, verificar que Revisar só navega. Testar expiração, pausa, adiamento, troca de conta e sincronização antes de desfazer. O toque na bandeja nunca grava nem apresenta automaticamente o diálogo.

**2.49.0 · Resumo do dia**

- [ ] Com resumo habilitado, criar uma tarefa offline às 08h50 no fuso da conta. Às 09h, em Hoje, abrir o ícone de amanhecer ao lado de Exibir histórico. Conferir contagens, texto, indicação de sincronização pendente e ausência de um segundo alerta. Verificar também sem permissão de push.
- [ ] Testar os dois temas, tela estreita e fonte ampliada. Com TalkBack, conferir o nome do botão, foco no título ao abrir e retorno ao botão ao fechar. Conferir que a lista e a meta diária mantêm a posição e os totais.
- [ ] Reconectar, verificar que a indicação de pendência desaparece e concluir a última ocorrência offline. Com vencimento amanhã, manter o resumo. Sem conteúdo, retirar o acesso. Desfazer deve atualizar a consulta sem repetir o aviso.
- [ ] Ocultar títulos, desligar o resumo, trocar fuso e conta, retomar após meio-dia e consultar um dia anterior. Conferir que nenhum título antigo reaparece. Comparar o aviso dentro do app com a bandeja, que pode conservar o texto do servidor.

Na 2.48.0, testar com dois aparelhos (atual e anterior) e um navegador na mesma conta. Programar resumo e lembrete às 09h. Conferir os dois tipos, repetir a entrega em primeiro plano e reabrir o app. O aviso interno com vínculo só deve aparecer uma vez por tipo no dia. Verificar toque em Hoje com app fechado, troca de conta com entrega atrasada, títulos ocultos, sessão expirada e API anterior. Registrar separadamente o que o sistema exibiu antes da execução do app, sem capturar nomes ou tokens reais.

Usar conta sintética e o [roteiro de medição](../prototypes/android-notifications/README.md#repetir-no-aparelho). Manter separados o build 16 de referência, o protótipo local e o futuro cliente instrumentado.

- [ ] No build 16, registrar entrega visível, mensagem interna e toque padrão com o app aberto, ao fundo e encerrado. Comparar com rede, sem rede após entrega, em economia de bateria e após parada forçada e reabertura.
- [ ] No protótipo, conferir permissão negada, retirada, substituição sem novo alerta, descarte manual, reinício, abertura a frio e cancelamento do desbloqueio. Comparar Android 12 ou superior com a alternativa sem suporte.
- [ ] Em cliente de teste instrumentado, medir separadamente envio, recepção, apresentação, execução do botão e conclusão da escrita. Testar mensagem só com dados, categoria desconhecida, SQLite indisponível, resposta repetida após desfazer e sessão trocada. Verificar que nenhum dado aparece na conta seguinte.

## 2.47.0 Paridade de notificações

Usar conta de teste com um Android e um navegador registrados. Esta etapa não exibe botões novos nem atualiza a bandeja offline. Comparar a entrega com as [regras do P6](P6-NOTIFICACOES-E-EXPERIENCIA-OFFLINE.md#1-regras-e-paridade).

- [ ] Habilitar os dois avisos às 09:00 locais. Sem itens previstos, aguardar o primeiro ciclo. Criar e sincronizar uma tarefa para hoje antes das 10:00. Conferir um resumo e um lembrete no ciclo seguinte. Sincronizar outra tarefa depois do envio e verificar que os avisos não se repetem.
- [ ] Em outra manhã, deixar somente um prazo em aberto para amanhã. Com os títulos ocultos, esperar um resumo sem o nome do item e nenhum lembrete diário. Conferir o toque padrão em Hoje.
- [ ] Enviar uma notificação de teste e verificar que não consome os horários do dia. Repetir a abertura com uma versão anterior do app.

## 2.46.0 Exportação de dados

Usar contas de teste, navegador e um APK com HabitsExport. Conferir [o fluxo esperado](P5-ACESSO-RAPIDO-E-PORTABILIDADE.md#5-exportar-na-web-e-no-android).

- [ ] Em Ajustes → Dados → Exportar, testar teclado, TalkBack, fonte ampliada e os dois temas. Conferir os 30 dias iniciais, 90 dias, período personalizado inválido e todo o histórico.
- [ ] Abrir os três CSV e o JSON. Conferir cabeçalhos sem registros, datas, acentos, totais e textos privados apenas onde previstos.
- [ ] Testar sem conexão, com fila pendente e conflito. Reconectar e tentar novamente. Cancelar durante leitura e geração, sair da conta e alternar usuários. Nenhum arquivo anterior deve ficar acessível na tela.
- [x] No Edge, baixar um CSV de ocorrências e um JSON com o mesmo nome multilinha. Ver [resultados no Excel](P5-ACESSO-RAPIDO-E-PORTABILIDADE.md#validação-local-da-2461).
- [x] Repetir no LibreOffice Calc com UTF-8, ponto e vírgula e vírgula decimal. Conferir as três tabelas, nomes com aspas e quebras de linha, fórmulas simuladas e estorno negativo.
- [x] No Android, cancelar o seletor preservando a exportação pronta e, em novo ensaio, salvar localmente e conferir o arquivo.
- [ ] Reabrir o seletor na mesma exportação após cancelar. Testar falha de escrita em outro destino, arquivo parcial e indicação de sucesso somente após concluir a escrita.

## 2.44.0 Widget Android

Usar uma conta de teste e um [build com o módulo nativo](DEPLOYMENT.md#mobile-builds-e-updates-eas). Ver [como adicionar o widget](P5-ACESSO-RAPIDO-E-PORTABILIDADE.md#adicionar-e-consultar).

- [x] Adicionar duas instâncias, redimensionar e comparar as contagens sem títulos nem notas.
- [x] Conferir a primeira adição sem cache. Tocar com o processo encerrado e, em outro teste, com uma data passada selecionada. Ambos abriram Hoje na data atual.
- [x] Conferir virada de dia, conclusão e dispensa com a API indisponível, indicação de fila, reconexão, saída, login pelo toque, troca de conta e reinserção após remover a última instância.
- [ ] Atualizar o APK com fila existente. Conferir contraste, texto ampliado, TalkBack e temas do sistema. Repetir o toque com filtros e após uma notificação antiga.
- [ ] Sem rede, desfazer, registrar falta, recuperar uma atrasada e atingir uma meta semanal. Conferir o resultado após reiniciar e sincronizar.
- [ ] Testar virada de domingo, mudança de fuso, economia de bateria, expiração com processo encerrado, sessão revogada e saída durante atualização.

## 2.43.0 Protótipo do widget

Usar somente a [demonstração isolada](../prototypes/android-widget/README.md#testar-com-aparelho), com contagens sintéticas. Esta versão do Habits ainda não registra o widget.

- [ ] Compilar o APK de teste, adicionar duas instâncias, redimensionar e conferir a leitura pelo TalkBack. Verificar a hora do cálculo e a indicação de alterações pendentes.
- [ ] Encerrar o processo, aguardar nova atualização e verificar a releitura do cache antes e depois da expiração. Registrar o atraso observado com economia de bateria.
- [ ] Limpar as instâncias, simular uma resposta tardia e conferir que a conta anterior não reaparece. Remover a última instância, adicionar novamente e verificar a ausência de dados.

## 2.42.0 Ordem manual no Android

- [ ] Em Hábitos → Ativos, confirmar que duas metas semanais sozinhas habilitam Reordenar. Uma rotina e uma meta semanal não permitem troca entre seções. Verificar que Histórico continua sem arraste.
- [ ] Com nomes longos, fonte ampliada e os dois temas, segurar a alça e arrastar do fim ao início em cada seção. Conferir rolagem nas bordas e marcador de inserção. Rolar fora da alça, soltar fora da seção, voltar durante o gesto e mudar de aba sem gravar uma nova posição.
- [ ] Usar as setas com TalkBack e movimento reduzido. Conferir extremos desativados, posição anunciada e foco no item movido. Encerrar por Concluir no rodapé.
- [ ] Sem rede, mover uma tarefa e uma meta semanal, reiniciar e conferir a ordem em Ativos e Hoje sem alterar o progresso. Reconectar e comparar com a web. Testar uma edição concorrente durante o arraste e a revisão de conflitos semanais.

## 2.41.1 Integração de Insights

- [ ] Em aparelho Android sincronizado, desligar a rede, concluir uma tarefa e registrar progresso diário e semanal. Reiniciar o app e conferir os saldos locais. Reconectar e verificar se o primeiro ciclo de sincronização já restabelece os relatórios sem duplicar os valores.
- [ ] Com TalkBack, fonte ampliada e movimento reduzido, navegar na revisão por um dia sem previsão, um com zero conclusões, Hoje e uma data futura. Verificar o retorno do foco no detalhe, na composição e no mapa. Repetir nos dois temas.
- [ ] Em ambiente de teste, interromper a leitura da referência do detalhe. Conferir o período atual, usar **Tentar novamente** e trocar de conta. Nenhum resultado da conta anterior deve reaparecer.
- [x] Conferir a [publicação da API, web e OTA Android](P4-INSIGHTS-APROFUNDADOS.md#publicação-da-2411).
- [ ] Em Ajustes no aparelho, confirmar a versão ativa 2.41.1 após aplicar a atualização. Com a mesma conta de teste, comparar os relatórios autenticados na web e no Android para o mesmo período.

## 2.41.0 Comparação entre anos

- [ ] No mapa, selecionar um dia e dois hábitos diários. Abrir **Comparar com outro ano**, mudar o ano, abrir a composição e limpar o filtro dentro do relatório. Fechar e conferir o foco, o dia, o período e a seleção originais.
- [ ] Conferir mês, trimestre e ano em curso, fevereiro bissexto, primeiro dia do intervalo e ausência de ano anterior. Comparar itens de mesmo nome com IDs distintos e valores de unidades diferentes.
- [ ] Com uma meta semanal, conferir um registro no último dia do mês cujo sábado caia no mês seguinte. O registro aparece no mês de origem e a semana conta no mês de fechamento.
- [ ] No Android sincronizado, repetir offline antes e depois de uma correção. Conferir pendências, conflitos e histórico incompleto. Usar TalkBack e fonte ampliada. Na web, testar o teclado e o retorno do foco. Repetir nos dois temas.

## 2.40.0 Evolução e valores

- [ ] Em **Ver evolução**, alternar Cumprimento e Valores, selecionar uma barra e combinar com **Não cumpridas**. Abrir um registro, corrigir e voltar. Conferir trecho, resumo e foco ao limpar a seleção.
- [ ] Comparar as barras com os textos da [amostra de páginas e minutos](P4-INSIGHTS-APROFUNDADOS.md#5-valores-médias-e-frequência). Conferir ausência de dados, zero, excedente, estorno e recuperação posterior ao período. Trocar o alvo e depois a unidade.
- [ ] Abrir pelo mapa em mês, trimestre e ano. Conferir limites de calendário, semanas parciais e seleção de metas semanais pelo sábado.
- [ ] No Android, expandir uma série longa com TalkBack e fonte ampliada. Corrigir offline, reabrir e sincronizar. Conferir que o valor entra uma vez. Na web, navegar com teclado. Repetir nos dois temas.

## 2.39.0 Revisão semanal

- [ ] Em Insights, abrir **Revisão semanal** e somar os sete dias da última semana encerrada. Comparar a soma com Planejado. Abrir um dia, corrigir um registro permitido e voltar à mesma semana.
- [ ] Ir para **Semana atual** e conferir Hoje separado e avanço bloqueado. Acompanhar a virada de sábado para domingo no fuso da conta. No domingo, conferir “Ainda não há dias encerrados”.
- [ ] Conferir uma falta, uma dispensa e um adiamento para outra semana. Recuperar um atraso e verificar o vínculo na origem e um único crédito na semana da recuperação.
- [ ] Consultar uma semana apenas com metas flexíveis. Conferir o saldo, os dias disponíveis, as exclusões e o acesso aos sete subtotais. Abrir também uma semana vazia.
- [ ] No Android, alterar um registro offline e reabrir a revisão antes e depois de sincronizar. Com TalkBack e fonte ampliada, conferir datas, resultados e destinos. Repetir a navegação na web por teclado em ambos os temas.

## 2.38.0 Evolução por hábito

- [ ] Com TalkBack e fonte ampliada, buscar uma rotina com nome longo em Insights. Alternar entre 4 e 12 semanas e distinguir ausência de dados, 0% e pendências. Repetir com teclado na web nos dois temas.
- [ ] Abrir pelo mapa com seleção única e por Hábitos. Conferir a linha do tempo de uma tarefa adiada, as mudanças de meta de uma rotina e uma recuperação fora da janela. Filtrar a lista e conferir que o resumo permanece igual.
- [ ] Abrir dia e semana, corrigir um lançamento permitido e voltar. Conferir recálculo, filtro, foco e posição. Verificar também uma data bloqueada.
- [ ] No Android sincronizado, registrar progresso em modo avião, reabrir o aplicativo e conferir o detalhe. Reconectar e verificar pendências e conflitos. Trocar de conta e conferir que a primeira sincronização incompleta não mostra dados da conta anterior.

## 2.36.0 Avisos semanais

Usar conta de teste e completar também os [cenários de interface](#2350-metas-semanais).

- [ ] No Android e na web, ativar o resumo e o lembrete. Na quinta, com uma meta de três dias ainda sem registros, conferir o aviso. Marcar o dia antes do horário e verificar que a meta deixa de aparecer no lembrete.
- [ ] No sábado, manter apenas uma meta de duração incompleta. Com títulos ligados e desligados, verificar na tela bloqueada que não aparecem nome, valor ou unidade. Conferir que o aviso abre Hoje após navegar para outra data e com o app fechado.
- [ ] Dispensar, sincronizar e conferir a ausência do aviso. Reabrir após um envio e confirmar que ele não se repete no mesmo dia. Repetir com pendências diárias e verificar as contagens separadas.
- [ ] No Android, registrar offline, reconectar e conferir o saldo na web. Verificar que o próximo aviso reflete o saldo sincronizado e que a virada de domingo segue o fuso da conta.

## 2.35.0 Metas semanais

Em uma conta de teste, verificar na web e no Android com os temas claro e escuro.

- [ ] Criar uma rotina de cada modalidade. Trocar o modo antes de salvar e conferir rascunhos, erro de validação e descarte. Conferir início imediato e no domingo, término e primeira semana parcial.
- [ ] Com 4/5 obrigações diárias, cumprir a meta semanal. Conferir 80% e a mesma sequência. Reordenar em Ativos e conferir Hoje após sincronizar.
- [ ] Registrar, desfazer em até seis segundos, corrigir um dia passado e estornar um lançamento. Conferir a confirmação ao zerar ou reabrir a meta. Repetir na virada de sábado para domingo.
- [ ] Dispensar, desfazer, pausar, retomar e encerrar. Conferir o saldo e a busca nas duas seções do Histórico. Selecionar a rotina no mapa e validar os subtotais antes e depois da troca de unidade.
- [ ] Verificar teclado, foco ao fechar diálogos, TalkBack, texto ampliado e movimento reduzido. Repetir os [testes offline](#2340-fila-semanal-no-android) com os controles de registro.

## 2.34.0 Fila semanal no Android

Em instalação de teste com conta fictícia e operações semanais preparadas em ambiente isolado, repetir pela interface de registro da 2.35.0.

- [ ] Atualizar do SQLite v11, sincronizar, ficar offline no sábado e reiniciar com alteração pendente. Reconectar no domingo e conferir um único crédito no sábado.
- [ ] Alterar o saldo em outro aparelho. Em Sincronização, conferir o valor confirmado do dia e reaplicar a correção. Repetir com descarte e verificar que o histórico confirmado permanece.
- [ ] Conferir a contagem no aviso de saída e a ausência de dados da primeira conta após trocar de usuário. Verificar que uma API anterior preserva pendências semanais e aceita as alterações diárias.

## 2.33.0 Persistência semanal

- [ ] Em instalação isolada com dados fictícios, atualizar o SQLite v10 para v11 e conferir se as rotinas e as filas anteriores permanecem após reiniciar o Android.
- [ ] Com a API de teste, reenviar uma operação semanal e conferir o recibo original. Validar que um cliente anterior continua sincronizando as rotinas diárias. A interface semanal ainda não está disponível.

## 2.32.1 Integração de metas

Usar uma conta de teste e repetir os [fluxos de registro](#2320-registro-de-metas). Os testes locais simulam o transporte de notificações e dois dispositivos com filas independentes.

- [ ] Atualizar o Android com uma marcação binária pendente. Conferir a ordem, as tarefas e o saldo após reconectar. Repetir com um lançamento quantitativo em espera, reiniciando o app sem rede.
- [ ] Em dois clientes, partir de 19/20 páginas, concluir e desfazer. Com TalkBack e fonte ampliada, conferir o anúncio do saldo, a ordem das linhas e o acesso ao histórico. Comparar Hoje, sequência, mapa e Insights.
- [ ] Com títulos ocultos, conferir no aparelho que uma pendência parcial recebe lembrete sem nome ou valor. Em outra janela, concluir antes do envio e verificar que não chega lembrete. Uma correção deve aguardar a próxima execução elegível.
- [x] No Chromium, simular conflito temporário na web, usar **Tentar novamente** pelo teclado e conferir que o identificador é o mesmo, o lançamento aparece uma vez e o foco volta à rotina.

## 2.32.0 Registro de metas

- [ ] Com teclado na web e TalkBack no Android, testar ambos os temas, fonte ampliada e movimento reduzido. Conferir o foco no primeiro erro, a leitura do saldo e a ordem das linhas após uma conclusão.
- [ ] Criar rotinas de 2.000 ml com passo de 250 ml e de 1 h 30 min. Conferir vírgula decimal, precisão excedente, troca de modo e descarte do rascunho. Tarefas continuam binárias.
- [ ] Em Hoje e Ativos, partir de 1.900 ml, somar 250 ml, desfazer em até seis segundos e adicionar só os 100 ml restantes. Corrigir para zero e estornar um lançamento pelo histórico. Conferir o efeito no dia e no mapa.
- [ ] Editar uma meta após um registro desfeito. Confirmar a primeira data afetada e a preservação da unidade anterior. Testar recuperação, adiamento, pausa, dispensa e falta com saldo parcial.
- [ ] Atravessar a meia-noite da conta com o registro aberto. Testar a confirmação de mudança de dia, os limites de 30 e 31 dias e o bloqueio do futuro.
- [ ] Criar e registrar offline no Android após a primeira sincronização. Reiniciar, registrar também pela web, reconectar e verificar as duas contribuições. Simular perda da resposta e conflito de correção. Conferir que uma API antiga não aceita lançamentos.

## 2.31.0 Fila de metas no Android

Usar conta de teste com rotinas quantitativas preparadas na API. Até a etapa 4, preparar as operações pendentes em uma base de teste.

- [ ] Atualizar da 2.30.0 com uma marcação binária pendente. Conectar e conferir a recuperação das rotinas antes ocultas. Em Hoje, verificar a unidade e o saldo em modo de leitura.
- [ ] Reiniciar sem rede com um lançamento pendente, conferir o indicador e o aviso de saída. Reconectar com uma resposta perdida e verificar que o lançamento aparece uma vez.
- [ ] Conferir uma correção concorrente em Ajustes → Sincronização com TalkBack, fonte ampliada e ambos os temas. Testar cancelar, confirmar e descartar. Alterar o saldo em outro aparelho durante a revisão e conferir a nova solicitação de confirmação.
- [ ] Trocar de conta e conferir que a fila, as metas e os saldos da conta anterior não aparecem.

## 2.30.0 Persistência de metas

- [ ] Em aparelho de teste, atualizar uma instalação 2.29.0 com dados locais e uma marcação binária na fila. Abrir sem rede, conferir o histórico e reiniciar. Reconectar e confirmar que a marcação sincroniza uma única vez.
- [ ] Conferir a troca de conta e a reconstrução do espelho após a migração SQLite v9. As telas de metas seguem previstas para a etapa 4.

## 2.29.0 Hábitos, Histórico, Insights e Ajustes

- [ ] Nos dois temas, usar fonte ampliada e movimento reduzido. Em Hábitos, conferir “Novo hábito”, abrir as ações coletivas e reordenar com teclado ou TalkBack. Validar “Todos os dias” e uma rotina de dias alternados.
- [ ] Em Histórico → Arquivados, buscar pelo nome, filtrar e rolar uma lista longa. Abrir um item e voltar. Conferir aba, filtros e posição. Recarregar a web e confirmar que a busca não aparece na URL. Trocar de conta e conferir que a busca anterior não reaparece.
- [ ] Conferir a descrição curta e a completa com títulos, citação, listas numeradas e aninhadas, itálico com sublinhados, link, código curto e bloco de código longo. Verificar a leitura pelo TalkBack e a navegação por teclado até o link.
- [ ] Em Insights, comparar 4 e 12 semanas com nomes longos, sem dados anteriores e com variação positiva, negativa e nula. Conferir o contraste da seleção ao passar o mouse.
- [ ] Em Ajustes, conferir o aviso de permissão negada junto ao controle e verificar o que continua disponível para outros aparelhos. Não alterar permissões de produção durante o teste.

## 2.28.0 Mapa de atividade

- [ ] Em Hoje → Exibir histórico, alternar entre Ano, Trimestre e Mês nos dois temas. Conferir o total do intervalo com e sem filtro. Atravessar dezembro e janeiro e voltar para hoje. Conferir a prévia de sete dias.
- [ ] Comparar dias com 0 de 0, 0 de 5, 4 de 5 e 5 de 5. Os dois últimos mantêm a sequência, só o último vira círculo. Conferir o formato também na faixa semanal, na legenda e com o anel de hoje. Verificar o brilho em ambiente escuro e o contraste em modo claro.
- [ ] Filtrar uma rotina pausada e conferir a diagonal, o retorno e uma conclusão preservada. Ampliar o filtro e confirmar que a diagonal some.
- [ ] Girar o aparelho com uma data selecionada, consultar dias por toque longo e arraste, navegar por semana com TalkBack e voltar para hoje. Na web, conferir setas, Home, End, Enter, foco após redimensionar e movimento reduzido.

## 2.27.0 Criação e edição

- [ ] Na web com 320 e 390 px e no Android com fonte ampliada, abrir o formulário por Hoje e Hábitos. Digitar um nome longo, abrir o teclado e conferir se o campo em foco, a prévia e a ação de salvar podem ser alcançados sem sobreposição.
- [ ] Personalizar uma rotina diária. Selecionar dias da semana, mudar o início e definir duração. Conferir o último dia, a prévia e os sete alvos de toque nos dois temas.
- [ ] Em Tarefa, testar data única, prazo e reaproveitamento com nova data. Cancelar a confirmação e conferir se a original ficou intacta.
- [ ] Editar uma descrição, recolher e reabrir. Provocar erro em uma seção recolhida e conferir expansão, foco e leitura pelo TalkBack. Testar Voltar ou Esc com e sem alterações.
- [ ] Editar a recorrência a partir de hoje e conferir a prévia antes de confirmar uma correção retroativa. Verificar se as conclusões anteriores foram preservadas.

## 2.26.0 Geral e Arquivados

- [ ] Em Hábitos → Histórico, conferir Geral, Arquivados e o total de cartões. Verificar arquivos antigos, tarefas canceladas e itens com nomes iguais.
- [ ] Mover uma tarefa concluída e uma união de tarefas no navegador. Atualizar no Android e conferir as ocorrências, a situação, o mapa e a meta de Hoje. Voltar ao Geral no Android e conferir na web.
- [ ] Buscar sem acentos pelas duas abas, aplicar os filtros e limpar o nome. Conferir a aba selecionada, os rótulos de arquivo, o foco do teclado e a leitura pelo TalkBack.
- [ ] Reabrir o Android sem conexão, consultar as duas listas e confirmar que mover requer conexão. Testar uma edição concorrente e verificar se um aparelho preserva a escolha do outro ao atualizar.

## 2.25.0 Hoje no desktop

- [ ] Conferir o mapa, os indicadores e as setas do painel com zoom de 100% e 200%, nos dois temas. Ao reduzir a janela, verificar se Próximos aparece uma única vez e o dia selecionado permanece.
- [ ] Usar o teclado para selecionar datas na semana, incluindo uma virada de ano. Filtrar hábitos e conferir os percentuais. Abrir uma prévia, voltar para hoje e conferir que a agenda continua relativa a amanhã.
- [ ] Concluir e desfazer um atraso. Conferir a recuperação fora da meta, o progresso do mapa e da semana e a presença de uma única ação para cada tarefa com prazo.

## 2.25.1 Hoje e pendências

- [ ] Com várias rotinas intercaladas entre concluídas e pendentes, abrir Hoje no Android e na web em 390 × 844. Conferir se a primeira ação aparece acima da navegação sem rolar. Testar também com fonte ampliada.
- [ ] Na web estreita, selecionar um dia da faixa, expandir o ano, filtrar e recolher. Conferir o dia e o destaque dos hábitos. Testar a virada do ano e voltar para hoje.
- [ ] Definir uma ordem em Hábitos. Marcar e desmarcar em Hoje, inclusive offline no Android. Conferir se a posição e o foco se mantêm e se a ordem persiste após reabrir.
- [ ] Na web, com rede lenta, testar Desfazer após marcar e após desmarcar. Recarregar e conferir a persistência, a meta e o mapa. Conferir que uma falha de gravação restaura o estado anterior.

## 2.23.0 Temas e acessibilidade

- [ ] Instalar o novo APK. Sem preferência salva, conferir o tema escuro. Em Ajustes → Tema, escolher Claro, fechar e reabrir offline. Conferir barra de status, abas, campos, teclado, modais e avisos. Repetir com Escuro.
- [ ] Em Sistema, mudar a aparência do Android com o app aberto e em segundo plano. Conferir se os modos fixos ignoram a troca. Repetir na web, inclusive após recarregar a página.
- [ ] Comparar os seis níveis do mapa com a legenda nos dois temas. Conferir Hoje, prévia tracejada, consulta por toque longo, foco com teclado e leitura do dia pelo TalkBack.
- [ ] Conferir seleção do tema por leitor de tela, contorno de controle vazio, foco ao navegar e legibilidade dos botões ao passar o ponteiro. Verificar se só conclusões recebem verde.

## 2.22.0 Versão e atualizações

- [ ] No Android de produção, abrir Ajustes → Sobre o aplicativo. Comparar o build com as informações do Android e a versão ativa com a entrega do EAS. O primeiro acesso à seção exige que a atualização que a introduziu já esteja em execução.
- [ ] Conferir sem rede e tentar novamente com internet. Com uma atualização compatível, aguardar o download, conferir que o app continua utilizável e reiniciar pelo botão. Verificar que a versão ativa mudou e o build permaneceu igual.
- [ ] Na web publicada, manter uma aba antiga aberta durante um deploy. Conferir o aviso automático e a ação em Ajustes. Aplicar uma vez, verificar a versão após recarregar e repetir a consulta. Conferir também navegador sem service worker e modo offline.
- [ ] Em Ajustes, enviar uma notificação de teste e confirmar o recebimento no aparelho com a assinatura de produção.

## 2.21.1 Integração e confiabilidade

- [ ] Em aparelho de teste, atualizar com operações pendentes e reiniciar sem rede. Conferir término, pausas e decisões. Reconectar após a meia-noite da conta. Verificar na web se o adiamento apareceu uma única vez e se uma renomeação em outro aparelho foi mantida.
- [ ] Concluir um atraso antes do resumo da manhã. Comparar a meta de Hoje, a recuperação, o mapa, os Insights e a notificação recebida.
- [ ] Testar a última ocorrência da rotina e o dia seguinte no fuso da conta. Verificar a prévia e a ausência de lembretes depois do término.

## 2.21.0 Atrasados

- [ ] No Android e na web, concluir um atraso em Ativos. Conferir a recuperação em Hoje sem aumentar a meta e a conclusão no mapa. Desfazer e conferir a pendência.
- [ ] Adiar uma tarefa vencida, verificar a nova data no resumo e na prévia e desfazer. Dispensar o atraso e restaurar na data original.
- [ ] Testar pausa, término, retomada e próxima ocorrência. Repetir um adiamento offline e sincronizar após a meia-noite da conta.

## 2.20.0 Exceções e adiamentos

- [ ] Na web e no Android, concluir um de dois itens e dispensar o outro. Conferir 1 de 1, desfazer e verificar 1 de 2. Registrar falta com e sem justificativa. Conferir que a falta continua na taxa e não gera lembrete.
- [ ] Resolver uma tarefa atrasada e uma com prazo vencido. Abrir a data indicada, conferir o Histórico e desfazer. Conferir o bloqueio fora da janela de edição.
- [ ] Adiar uma segunda para terça antes da próxima quarta. Testar intervalo de três dias e repetição anual, inclusive 29/02. Verificar a ausência de falha na origem, a nova data e o desfazer.
- [ ] Atualizar o Android com fila offline, registrar e desfazer sem conexão, reiniciar e sincronizar. Verificar na web. Simular decisão conflitante em outro dispositivo e rejeição por API antiga.

## 2.19.0 Versões da repetição

- [ ] Na web e no Android, editar uma rotina diária com uma pausa passada e conclusões. Trocar para segundas e salvar com **A partir de hoje**. Conferir mapa, sequências e Insights até ontem e o próximo dia previsto. Repetir a edição no mesmo dia.
- [ ] Selecionar **Corrigir desde o início**, conferir totais e exemplos, cancelar e reabrir. Confirmar a correção e verificar as conclusões nos dias removidos.
- [ ] Encerrar, retomar e converter uma rotina em tarefa com prazo. Conferir pausas antigas e verificar que a tarefa começa pendente.
- [ ] No Android, atualizar com fila pendente, editar offline antes da meia-noite da conta e sincronizar no dia seguinte. Conferir a vigência na web. Repetir com edição concorrente e conferir o conflito.
- [ ] Com uma API anterior em ambiente de teste, conferir o bloqueio da edição web e a falha recuperável no Android. Atualizar a API e repetir.

## 2.18.0 Histórico e organização

Pendente em aparelho de desenvolvimento com dados isolados.

1. Na web e no Android, compare Hoje e Ativos para uma tarefa atrasada e outra adiada. Conclua a atrasada offline no Android, reinicie e confira o Histórico. Desmarque, reconecte e compare as duas telas na web.
2. Busque por nome com e sem acentos, combine tipo e situação, limpe os filtros e confira as abas com teclado e TalkBack. Verifique a tela vazia e textos ampliados.
3. Use Fazer novamente. Confira os detalhes da origem no Histórico e da principal em Ativos. Conclua a nova tarefa, confira o grupo e desfaça a união. Duas tarefas independentes de mesmo nome devem continuar separadas.
4. Compare um arquivo antigo e uma tarefa cancelada. Reabra a tarefa e confira sua data original. Retome uma rotina encerrada. Confira os totais após a mudança de dia no fuso da conta.

## 2.17.0 routine lifecycle

Pending on a development device with isolated test data.

1. Upgrade a v5 SQLite database while offline with a pending completion. Check the old entries before and after the first successful sync.
2. Create a seven-day routine. Verify the last day, the following day, an extension after a gap and an early return from vacation. Check the map and reminders on both clients.
3. Pause two routines offline. Change one on the web, reconnect and confirm that only the stale change reports a conflict.
4. Cancel a task due today and reopen it. Check the original date, then use “Fazer novamente” and confirm the linked history. Verify that a pre-existing archive kept its history.
5. Check screen reader labels, keyboard reachability, the Android back button and the date picker on a small display.

6. Em Hábitos e no menu Hoje do Android, fixe uma tarefa automática e confira a indicação Manual. Troque para rotina, restaure a classificação automática e confira a mesma tarefa na web. Verifique que só a outra categoria é oferecida e que as ações ficam indisponíveis offline no Android.

## 2.16.3: dependency updates and Dependabot

Pending, after the push and a new production build (the fingerprint changed: `9fc2aad…` → `274ae9d…` on Windows, from Expo SDK 57 native patches, so the OTA does not reach the 2.16.2 build). Use test habits.

1. GitHub → Insights → Dependency graph lists the npm packages of every workspace (not only the Actions).
2. Security → Dependabot lists the advisories left by `pnpm audit` (`decode-uri-component`, `minimatch`, `glob`, `esbuild`, `deepmerge`); security updates are enabled in Settings → Code security.
3. The first Monday after the push: at most two grouped PRs (`production`, `development`) with only minor/patch updates, none for `expo*`, `react-native*`, `react` or NativeWind, and `checks` green on them (including `pnpm lockfile:check`).
4. `gh workflow run mobile-build -f profile=production` succeeds with pnpm 12.10.1 (the EAS log shows the version) and the install matches the lockfile.
5. On the phone (Ajustes shows 2.16.3): sign in, mark and unmark a habit offline and online, open the heatmap, receive a reminder, and the app checks for an OTA on launch.
6. Web: sign in, the PWA installs and works offline, and the heatmap loads.

## 2.16.2: confirm before discarding changes

Pending, after the deploy (web, then the OTA; JS only, same fingerprint `9fc2aad…` before and after on Windows; the API carries only the version). Confirm in Ajustes that the phone runs 2.16.2. Use test habits (do not touch real data). The sheets have no drag to dismiss (the handle is only drawn), so "arrastar para baixo" does not apply. Implementation: `features/habits/use-discard-guard.ts`, `ui/confirm-dialog.tsx`, `BottomSheet` `overlay`, `usePreventRemove` in `habit-screens.tsx`.

The four ways in: (A) Hoje > "Novo hábito" (sheet); (B) Hábitos > "Novo hábito" (screen `habit/new`); (C) "⋮" (or 1 s hold) on a row > "Editar hábito" (sheet); (D) Hábitos > a card (screen `habit/[id]`), also "Editar" on the habit page.

1. Without changes, every exit closes at once, no question: A and C with "Fechar", a tap outside the sheet, the Android back button and the back gesture (check once with 3-button navigation and once with gestures, Settings > Display > Navigation bar); B and D with the header arrow, the back button and the back gesture.
2. With changes (type one letter in the name), every exit above shows "Descartar alterações?" with "Continuar editando" and "Descartar" (amber, never red); the sheet or screen stays behind it.
3. "Continuar editando": back to the form, the letter is still there. "Descartar": the sheet closes / the screen goes back, nothing is saved (the list does not change); opening again starts empty (A, B) or with the saved values (C, D).
4. Only one weekday changed (A, B: untoggle Monday) and leave: the question appears. Toggle it back and leave: closes at once. Type a name and erase it, or type only spaces: closes at once.
5. In C/D, change the repetition kind and switch back to the original, then leave: closes at once.
6. With the question open: press back (and the gesture) again: only the question closes (= "Continuar editando"); never two questions, the sheet never closes under it. Double tap "Descartar" quickly: one close only (no double back on B/D).
7. Keyboard open in the name field, then back (A, C: the first back may only close the keyboard; the next one asks): the question appears with the keyboard closed and both buttons visible.
8. Save with changes (Criar hábito / Salvar), and in D "Arquivar" / "Desarquivar" / "Apagar hábito": they close without the question.
9. "Adiar" (from "⋮") with a date chosen: "Fechar" or back closes without the question.
10. Font at the maximum: title and text whole, the buttons stay 44 dp and wrap to two lines without cutting. TalkBack: when the question opens it lands on "Continuar editando" and reads the question as its hint; the swipe reaches the title, "Descartar"; nothing behind the card is reachable.
11. "Remove animations" on: the question appears without fading or zooming; off: a short fade and zoom (~150 ms).
12. Airplane mode: everything above works the same (nothing needs the network); a discarded change never shows up as pending.

## 2.16.1: actions menu on every day screen

Pending, after the deploy (web, then the OTA; JS only, same fingerprint; the API carries only the version). Confirm in Ajustes that the phone runs 2.16.1. Use test habits (do not touch real data).

1. Web: open a past day from the heatmap (`/day/…`): every row has "⋮"; the right click inside a row opens the same menu ("Editar hábito", "Arquivar"/"Desarquivar", the description; no "Adiar" on a past day); neither marks the habit; the checkbox stays locked until "Editar este dia". The same on today opened from the heatmap and on a preview day (no "Arquivar" there; "Adiar" only on the rows that can move). The home "Hoje" panel still has no "⋮" and the right click there is the browser's.
2. Phone, Histórico: open a past day: tap "⋮" and hold a row for 1 s (light haptic): the sheet opens, the row is not marked; a short tap on a locked row does nothing, on an unlocked one it marks.
3. Phone, a preview day: every row has "⋮"; holding a row for 1 s shows the press highlight, a haptic and the sheet; a short tap does nothing; a single-date habit offers "Adiar", a weekday habit only "Editar hábito" and the description.
4. "Arquivar" from a past day opened from Histórico: the toast with "Desfazer", the row keeps its place with "Arquivado"; the preview days lose it; "Desfazer" brings it back.
5. TalkBack on a preview row: the row reads its name and badges; "Mais opções de …, botão" right after.

## 2.16.0: postponing an occurrence

Pending, after the deploy (backup, `db:migrate:remote` with `0008`, API, web, then the OTA; same fingerprint `9fc2aad…` before and after on Windows). Confirm in Ajustes that the phone runs 2.16.0 **before** postponing anything. Use test habits (do not touch real data); the dev seed has "Pagar conta (teste)" (days of the month, on the reference day) and "Consulta no dermatologista" (single date in 2 days).

1. A single date: "⋮" → "Adiar" → "Daqui a 1 semana": the effect says "O dia … deixa de contar este hábito (sem falha)", the row leaves today, "Adiado para …" shows below the list and in the toast with "Desfazer"; on the new day (Histórico, preview day) the row says "Adiado de …"; the heatmap's original day has no failure.
2. Postpone the same occurrence twice: the dialog warns "Este é o último adiamento"; on the next day "Adiar" stays, disabled, with "Limite de 2 adiamentos atingido" (TalkBack reads it).
3. "Desfazer" in the toast: the habit is back on its day and the slot is free again.
4. A days-of-month habit on the 20th: the date picker stops at the 19th of the next month; "Uma semana depois" past the next occurrence is disabled with the reason.
5. Miss the new date (simulate with a habit due today, postponed to tomorrow, then wait or check on the web with a later date): the failure is on the new date, never the original, and "Atrasado desde … · adiado" shows from the next day for 15 days.
6. Airplane mode: postpone, see it at once, reconnect on the same day and on the next day: it syncs (judged by the day it was made); "Falhas" stays empty.
7. Two devices (phone and web) postponing the same occurrence: the second one fails ("A ocorrência mudou em outro aparelho.") and the screen goes back to the server's date.
8. Morning digest at 09:00 and the reminder: they name the habit on the new date, not on the original one (a single date tomorrow is announced the day before its new date).
9. An older build (2.15.0) against the new API: it keeps showing the habit and its failure on the original day (known divergence until the OTA), nothing breaks; after updating, the first sync pulls everything again once.

## 2.15.0: habit actions menu

Pending, after the deploy (web, then the OTA; same fingerprint `9fc2aad…` before and after with `@expo/fingerprint` on Windows; the API carries only the version). Confirm in Ajustes that the phone runs 2.15.0. Use test habits (do not touch real data).

1. Web, `/today`: every row has "⋮" at the end; clicking it opens the menu under it (name, "Editar hábito · Vale para todos os dias", "Ver descrição completa" only with a description, "Arquivar" in amber); right click inside a row opens the same menu at the pointer, outside rows the browser menu; neither marks the habit. Keyboard: Tab to "⋮", Enter/Space, arrows, Esc back on the button. In the history (the home "Hoje" panel, a day opened from the heatmap, a preview day) there is no "⋮" and the right click is the browser's.
2. Phone, Hoje: tap "⋮": the sheet opens, the habit is not marked; a short tap on the row still marks it.
3. Hold a row for 1 s: the row is highlighted while held, a light haptic and the sheet open; lifting does not mark. Lifting before 1 s marks as usual. Scrolling the list from a row never opens the sheet.
4. "Editar hábito" on a habit with completions: the sheet becomes the form with its data; change the repetition: the confirmation about past days appears; save: still on the same day, the list updates; Histórico shows the recalculated days (completed days keep counting).
5. "Arquivar": the sheet closes, "Hábito arquivado · … Hoje e o histórico continuam no mapa." with "Desfazer"; the row stays today with "Arquivado" and the menu offers "Desarquivar"; tomorrow (strip or preview) no longer shows it. "Desfazer" within 6 s brings it back.
6. Airplane mode: edit a name and archive a habit; both show at once (pending changes); back online they sync and the web shows them.
7. Hoje strip, a past day (locked): "⋮" and the long press work, the checkbox still does not. Histórico, open a past day and a preview day: no "⋮", and holding a row does nothing. (Superseded by 2.16.1: the menu now shows on every day screen.)
8. Overdue and "Com prazo" rows: long badges and the "⋮" never overlap (also with a long name).
9. Font at the maximum: the sheet items and the "⋮" stay whole; TalkBack: "Mais opções de …, botão", the sheet starts on its title, closing returns to "⋮".
10. "Remove animations": the sheet appears without sliding (also "Novo hábito"); the row highlight never animates.

## 2.14.1: description quick look

Pending, after the deploy (web, then the OTA; same fingerprint `9fc2aad…` before and after with `@expo/fingerprint` on Windows; the API carries only the version). Confirm in Ajustes that the phone runs 2.14.1. Not yet checked on a device. On the local API, the test habits "Ler um capítulo do livro de cabeceira antes de dormir, sem celular por perto (teste)" (rich Markdown, long name) and "Água curta (teste)" (one line) exist in the dev database; create similar ones on a test habit otherwise.

1. Hoje, the note icon of a habit with a **short** description: the sheet shows the name (display face), the whole text in a lighter grey with bold in white, **no fade**, then a thin divider and "Abrir descrição completa" with an arrow, at the bottom, reachable with the thumb.
2. A **long** description (more than 4 lines): the last ~2 lines fade into the sheet; the action stays below the divider, not faded.
3. **Complex Markdown** (list, link, "> citação", `código`, "## título", a 60-letter word and a long URL): bullets violet, the link violet and underlined (opens the browser), the unsupported marks literal, the long word and URL break inside the sheet (nothing cut at the right edge).
4. **Long name** (three or more lines' worth): two lines with "…"; TalkBack reads the whole name as a header.
5. Tap "Abrir descrição completa": the press highlight shows, the sheet closes and the habit screen opens; on it the description reads in white with roomier lines than before, the list and link as in the sheet.
6. **Font at the maximum** (then back to 1.15): the name stays at two lines, the body scrolls inside the sheet, the divider and action stay visible at the bottom; nothing overlaps the close button.
7. **Remove animations** on: the sheet appears without sliding and the body without fading; off: it slides up and the body fades in (~150 ms).
8. **Small screen** (Screen zoom at the maximum): the same as item 6; the sheet never covers the status bar.
9. TalkBack: "Fechar", the name (header), the body, the links ("link") and "Abrir descrição completa, botão, Abre a página do hábito"; the "•" is not read.
10. Web, quick checks: the popover at 1440, 768 and 390 px, Tab goes from the body's links to the footer (focus ring inside the card), hover tints the footer and nudges the arrow (no nudge with OS reduced motion).

## 2.14.0: preview of the next 7 days

Pending, after the deploy (web, then the OTA; same fingerprint `43e73b2…` before and after on Windows; the API carries only the version). Confirm in Ajustes that the phone runs 2.14.0. Not yet checked on a device. To simulate dates locally: `pnpm --filter api db:seed:local --today <date>` with a development build on the local API, or the system date of the PC for the web.

1. Web (desktop): Histórico opens with today and the 7 dashed squares near the right edge (no color, no dot); hovering one shows only the date and "Dia futuro"; from the 8th day to December 31 the squares stay faint and inert (no tooltip, no link). The legend ends with "Futuro".
2. Web: click a dashed square: "Dia futuro, somente leitura", the planned habits without checkboxes, a task due that day with "Vence neste dia"; a day with nothing says "Nada programado para este dia". "Próximo dia" and → stop at today + 7; typing `/day/<today + 8>` says "Este dia ainda está longe".
3. Web, keyboard: Tab into the grid, → and ↓ reach the dashed days (focus and tooltip visible), Enter opens them.
4. Phone, Histórico: the grid opens with today and the 7 dashed squares in view (the current week visible); a tap opens the day read only (no footer); holding one shows the bubble "Dia futuro" and sliding sweeps the others; from the 8th day to December 31 the squares stay faint, a tap does nothing and the bubble hides over them.
5. Phone: the dashed outline draws as dashes on Android (with the rounded corners) and is visible on the dark background.
6. Year turn (seed with `--today 2026-12-28`): only now the grid continues into January, with the "jan" label; 04/01 opens, 05/01 does not exist. On 2026-12-24 (preview ending on 31/12) the grid stops at December as usual.
7. Today on a Sunday (seed with a Sunday): six dashed days in the current column and one in the next.
8. Airplane mode: open a dashed day; the list shows at once (local data).
9. System font at the maximum (then back to 1.15): the legend wraps without cutting "Futuro"; the read-only list reads well. TalkBack: a week reads "… dia futuro, toque para ver o que está programado" for a dashed day; double tap opens it.
10. Reduced motion ("Remover animações", then back): no sweep, the dashed cells appear at once; on the web, OS reduced motion the same.
11. The numbers do not change: "Esta semana", "Este mês", "Sequência atual" and "Melhor em" are the same before and after the update (compare with the web on 2.13.0 or a screenshot taken before).

## 2.13.0: deadline tasks

Pending, after the deploy (API, web, then the OTA). Confirm in Ajustes that the phone runs 2.13.0 **before** creating the first task (the app pulls everything again once after the update). To simulate dates locally: `pnpm --filter api db:seed:local --today <date>` (the seed's "Entregar relatório (teste)" is due 7 days after it).

1. Hoje > "Novo hábito" > "Até uma data": no "Começa em", the calendar starts today and stops 2 years ahead, the summary says "Pode ser concluído até DD/MM. Se passar do prazo, fica atrasado.". Create one due in 7 days: it shows under "Com prazo", after the day's habits, with "Até DD/MM · faltam 7 dias" (TalkBack reads it with the name).
2. Mark it today: haptic, the progress goes from "N de M" to "N+1 de M+1"; "Desfazer" brings it back. Marked, open another day on the strip and come back: it shows only today (checked), and not the next day.
3. Create another due tomorrow: "Vence amanhã"; the next day "Vence hoje" (warning tone) and it counts in today's progress; leave it open: the day after, it is first under the overdue habits with "Atrasado desde DD/MM", and the due day on the heatmap keeps the failure.
4. Mark the overdue task: it counts today, the due day still shows the failure; open the due day from Histórico: "Já concluída em DD/MM", no checkbox, even after "Editar este dia".
5. Hábitos: the card shows the deadline icon, "Até DD/MM" and the badge; done tasks move to "Passados"; editing a task whose due date passed shows the date read only with the note.
6. Airplane mode: create a task and mark it; both show at once and sync back online; the web shows the same.
7. Digest at 09:00: on the day before, "Vence amanhã: X."; on the day, "Vence hoje: X." (with names hidden: "Você tem compromissos hoje/amanhã."). The reminder counts the task only on its due date or while overdue.
8. Old app (2.12.x, before the OTA) against the new API: it keeps syncing and never shows the tasks (nothing breaks).

## 2.12.0: habit descriptions

Pending, after the deploy (backup, `0007`, API, web, then the OTA). Confirm in Ajustes that the phone runs 2.12.0. Use a test habit.

1. Hábitos > edit a habit: "Descrição (opcional)" below the name, several lines, the hint about **negrito**, _itálico_, lists and links. Save a description with a bold word, a list of 6 items and a link.
2. Hoje: the habit's row shows the description's first line under the name (one line, cut with …) and the note icon at the right; other habits show neither. The dev seed's "Rotina da noite (teste)" has a long description ready. Tapping the row still marks it; tapping the icon does not.
3. The icon opens a sheet: the name, the first lines (bold in bold, a bulleted list) and "Abrir descrição completa"; the link opens the browser.
4. "Abrir descrição completa": the habit screen (header panel with the week strip and badge, "Descrição" panel, both fading in; nothing moves with "Remover animações") with the whole text and "Editar" in the footer; "Editar" opens the edit screen with the text.
5. A short description (one line): the sheet shows it whole, without "Abrir descrição completa". (Superseded by 2.14.1: the action is always present.)
6. TalkBack: the icon reads "Descrição de …", the row still reads as a checkbox.
7. Airplane mode: change a description; it shows at once and syncs back online; the web shows it.

## 2.11.0: deleting habits

Pending, after the deploy (API, web, then the OTA). Confirm in Ajustes that the phone runs 2.11.0. Use a test habit (do not touch real data).

1. Hábitos: the edit screen of an active habit has "Arquivar" and no "Apagar". Archive the test habit: its edit screen now has "Desarquivar" and "Apagar hábito".
2. "Apagar hábito": the alert says the history leaves the map; "Cancelar" (and Android back) keeps it.
3. "Apagar": back on Hábitos, the habit is gone from "Arquivados", a toast "Hábito apagado" with "Desfazer"; Histórico no longer counts it on its past days.
4. "Desfazer" within 6 s: it is back in "Arquivados" and the past days count it again.
5. Airplane mode: delete, see it gone at once (pending change), reconnect: it syncs and the web no longer lists it.
6. Web: "Arquivados" shows a trash button per habit; the dialog starts on "Cancelar", Esc closes it; deleting removes it, "Desfazer" restores it.

## 2.10.1: new habit sheet and keyboard

1. Hoje > "Novo hábito", tap the name field: the keyboard opens, the sheet stays below the status bar with its title, and the name field is visible right above the form; the rest of the form scrolls inside the sheet above the keyboard (no gap the size of the navigation bar).
2. Close the keyboard: the sheet goes back to its normal height, above the navigation bar. Hábitos > "Novo hábito" (a full screen) works as before.

## 2.10.0: heatmap day preview

Pending, after the deploy (API and web carry only the version, then the OTA; same fingerprint as 2.9.0, so the phone needs the 2.9.0 build first). Confirm in Ajustes that the phone runs 2.10.0.

1. Histórico: a quick tap on a past square still opens that day; tapping today still opens Hoje.
2. Hold a past square (~0.3 s): a bubble appears above the finger with the date ("Qui, 8 de out") and "N de M · P%"; the square gets the violet ring. Lift: the bubble closes and no day opens.
3. Hold and slide across the grid, also sideways over other weeks: the bubble and the ring follow the day under the finger; the grid does not scroll meanwhile. Over future days or the padding days before January 1 the bubble hides and comes back on a valid day.
4. Normal swipes (without holding) still scroll the year horizontally, and a quick swipe never shows the bubble.
5. Top rows (Sunday, Monday): the bubble stays whole, over the year arrows. First and last visible columns: the bubble stays inside the screen, the arrow still points at the square.
6. A day without habits says "Nenhum hábito previsto"; with a habit chosen in the filter chips: "Feito", "Não feito" or "Sem previsão".
7. Reduced motion on: the bubble appears without fading. TalkBack: the grid reads and opens days as before (the bubble is not announced).
8. Font scale 1.15 and 1.3: the bubble's two lines fit.

## 2.9.0: app icon and splash

Pending, on a **new production build** (the fingerprint changed; an OTA cannot bring native icons). After the deploy: `gh workflow run mobile-build -f profile=production`, install the APK over the current one (same package: data kept), confirm in Ajustes that it runs 2.9.0.

1. Launcher: the icon is the four squares on the dark background (no "habits" text), whole in round, squircle and square shapes (change the icon shape in the launcher settings if available).
2. Themed icons on (Android 13+, Wallpaper & style > Themed icons): the four squares in the system tint.
3. Cold start (swipe the app away, open it): the splash shows only the mark on the dark background, then the app fades in; no white flash, no old "habits" text.
4. "Enviar notificação de teste" in Ajustes: the status bar shows the white squares; the notification accent is violet.
5. Recent apps and app info show the new icon.
6. Web: the tab shows the new favicon (light and dark browser themes); install the PWA on Android (new icon, no white border) and "Adicionar à Tela de Início" on the iPhone.

## 2.8.0: overdue habits

Pending, after the deploy (API, web, then the OTA: no migration, same fingerprint `e40c9bd…` before and after on Windows). Confirm in Ajustes that the phone runs 2.8.0. To simulate dates locally: `pnpm --filter api db:seed:local --today <date>` (the seed's single date is two days after it, so it is overdue from the third day) or a habit created days before; for the cron, `curl "http://localhost:8787/cdn-cgi/local/scheduled?cron=*/15+*+*+*+*&time=<ms>"`.

1. Create "Pagar condomínio" on day 15 (Dias do mês) before the 15th and do not mark it. On the 16th, Hoje (phone) and the web's /today and "Hoje" panel show it first with "Atrasado desde 15/10" (icon and text); TalkBack reads "Pagar condomínio, atrasado desde 15 de outubro". Past days on the strip and the heatmap, and tomorrow, show no badge; weekday habits never have one.
2. Mark it on the 16th: haptic, it stays first, checked, with the badge; "Desfazer" brings it back to pending. Mark it again: the heatmap keeps the failure on the 15th and counts it as done on the 16th (the cell gets brighter); the progress goes from "N de M" to "N+1 de M+1".
3. Leave it unmarked past the limit (seed, or a habit whose day was 16 days ago): on day O+16 it is gone from Hoje and the 15th keeps the failure. With only overdue habits pending today, the list shows "Nada previsto para hoje além dos atrasados." instead of a "0 de 0" bar.
4. A habit on days 10 and 20 missed on the 10th: on the 20th only the normal item (no badge); on the 21st the badge says "desde 20/10".
5. Airplane mode: mark and unmark an overdue habit on the phone; it updates at once and the indicator shows pending changes; back online it syncs and the web shows the same.
6. Digest at 09:00 with an overdue habit: "… 1 atrasado: Pagar condomínio." With "Mostrar nomes nas notificações" off: "Você tem … 1 hábito atrasado." (no names). The reminder at its time counts it ("Você tem N hábitos pendentes hoje.") and stops counting it once marked.
7. Old app (2.7.x, before the OTA) against the new API: it keeps syncing and shows no overdue habits (nothing breaks); its notifications may already mention them.

## 2.7.0: history insights, pickers, motion

Pending, after the deploy (OTA, same fingerprint). Confirm in Ajustes that the phone runs 2.7.0.

1. Tab bar: the labels are whole, with room above the Android buttons (also with gesture navigation).
2. New habit: the name placeholder fits one line; "Dias do mês" shows the calendar-style grid (full width), and several neighbor days chosen side by side stay separate squares; "Todo ano" is a month calendar with arrows (December → January wraps), only that month's days (February up to 29), and the chosen day stays marked only in its month.
3. Press a button, a chip, a strip day or a habit card: it sinks a little; with reduced motion nothing moves.
4. Hoje: switching days on the strip fades the list in. Hábitos: "Reordenar" and move a habit: the cards slide (the order only sticks once the API with migration 0006 is deployed).
5. Histórico: the filter row, then the grid; a chip makes the grid, the numbers and the sections about that habit (the title shows its name); leaving the tab resets it.
6. Below the grid: "Tendência" (12 bars, one sentence), "Destaques" (only what applies), "Por hábito" (a tap filters and scrolls up; "Ver todos" with more than 5). The screen still reads as the heatmap first; check at font scale 1.15 and 1.3.

## 2.6.0: tabs, Hoje strip, every screen on night

Pending, after the deploy (API and web carry only the version, then the OTA update; no new build: same fingerprint). Confirm in Ajustes that the phone runs 2.6.0.

1. Cold start opens **Hoje**: the strip of the last 7 days (today with a dot), today's list in a panel, "Novo hábito" fixed at the bottom; the tab bar shows Hoje · Histórico · Hábitos with a pill behind the active icon.
2. Mark and unmark on Hoje: haptic, the box pulses (check) or dips (uncheck), the fill fades; "Desfazer" appears just above "Novo hábito", never over it.
3. Strip: tap yesterday: its list opens read-only with "Editar este dia" in the footer; confirm, mark, undo, "Concluir edição". Tap another day: locked again. Switch to Histórico and back: the strip is on today again.
4. A reminder or digest notification (or one sent before the update): a tap opens the Hoje tab, also from a cold start.
5. Histórico: tapping a past day opens its day screen (back returns); tapping today switches to Hoje.
6. Hábitos: cards with the week strip and "Hoje"/"Próxima"; "Reordenar" shows up/down arrows; move a habit, finish: the new order shows on Hoje and, after a sync, on the web. Offline too (airplane mode), then it syncs.
7. The gear on each tab opens Ajustes with a back arrow; Ajustes looks as before (only colors), sign-out and the time zone still work.
8. Login (sign out on a test account or check after a session expires): the mark, the glow and the "Entrar" title.
9. Big system font and reduced motion, as in 2.5.0 (items 6 and 7 below), on every tab.

## 2.5.0: redesigned home screen

Pending, after the deploy (API and web carry only the version, then the OTA update; no new build: same fingerprint). Confirm in Ajustes that the phone runs 2.5.0.

1. Cold start (swipe the app away, open it): the splash stays until the screen is ready, no white flash, the year and the numbers already in Bricolage (no font swap).
2. Heatmap: opens on the current week near the right edge; scroll horizontally to January and back, smooth; month and weekday labels line up with the rows (Saturday included).
3. Touch: press a past day and hold: the violet ring marks it; slide away and release: nothing opens; tap it: its day screen opens. Today opens "Hoje" (`/day/hoje`). Future days do nothing. Tap the gap between two cells: one of them opens, never nothing.
4. "Hoje" panel: mark a habit: haptic, checkbox pulse, today's cell pulses and changes level, the numbers update, "Marcado: …" with "Desfazer" for about 6 s; "Desfazer" restores it. "Abrir o dia de hoje" opens the day with "Próximos" and "Novo hábito".
5. Airplane mode: mark and unmark in the panel; everything updates at once and the indicator shows "Offline · N pendentes". Network back: "Sincronizando…" then "Sincronizado às HH:MM", and the web shows the change.
6. Big system font (Settings > Display > Font size at the maximum): the four numbers stay in one row (labels may take two lines), the sync state wraps below the mark, the grid labels stay inside their rows, nothing cut off or overlapping.
7. Reduced motion (Settings > Accessibility > Visibility enhancements > Remove animations): no sweep on opening, no pulse, no skeleton breathing; turning it off while the app runs brings the motion back.
8. TalkBack: the grid reads "Semana de 4 a 10 de outubro" and the chosen day ("sexta-feira, 9 de outubro de 2026 (hoje): 3 de 5 hábitos concluídos (60%)"); swipe up/down changes the day (skips future days); double tap opens it. Panel rows read as checkboxes.
9. Small screen (or Settings > Display > Screen zoom at the maximum): the panel still starts in the lower part, the arrows and rows keep 44 dp targets.
10. Other screens with the new palette (not redesigned): day (rows, past-day notice, "Editar este dia" sheet), habits (list, form chips, calendar, time picker), Ajustes (switches, time zone, sign-out sheet), sync screen and login: all text readable, pressed/disabled/error states visible, the primary button text white on violet, the check icon dark on green.
11. Year arrows: a past year opens at December, only "Melhor em" follows the year; the other numbers stay on today.

## 2.4.0: web redesign and habit order

Web, after the deploy (backup, `0006`, API, web, then the OTA).

1. Install the PWA (`pnpm --filter web build` + `preview`): the display font works offline; the installed PWA uses the `night-bg` theme color.
2. 390 px: the "Hoje" panel goes below the grid, a tap opens the day, 44 px targets; every screen at 390 px.
3. Keyboard on the heatmap: one Tab into the grid, arrows, Home/End, Enter; focus and tooltip visible.
4. OS reduced motion: no sweep, no pulse.
5. Check/uncheck in the panel with "Desfazer"; year arrows (only "Melhor em" follows the year).
6. Esc and ←/→ on a day opened from the heatmap, also with the "Editar este dia" dialog open (Esc closes only the dialog).
7. Create and edit a habit with the calendar; settings: "Hoje é …", "Usar o do dispositivo" saves at once, "Sair" asks first; login screen.
8. Habit order: drag with mouse and touch, the keyboard on the handle (with a screen reader if possible), the up/down buttons and the phone menu; the new order on the day view, the "Hoje" panel and the mobile after a sync; a new habit goes last.

## 2.3.0: editing past days

Pending, after the deploy (API, web, then the OTA update; no new build: the fingerprint did not change). Confirm in Ajustes that the phone runs 2.3.0.

1. Open a day 5 days back from the heatmap: read-only, "Editar este dia" in the footer (one thumb, never over the last habit). Tap it: the sheet asks "Editar o dia DD/MM?"; TalkBack starts on "Cancelar". Cancel (button, Android back and tap outside): still locked.
2. Confirm "Editar": "Editando dia passado" on top, the footer says "Concluir edição", checkboxes work without asking again. Mark and unmark; the heatmap cell and the progress follow. "Concluir edição" locks it again.
3. Repeat with a day 25 days back. A day 40 days back: no button, "Fora do período de edição de 30 dias". Tomorrow: read-only, no button. A past day without habits: no button.
4. Unlock a day, go back to the heatmap and open it again (or another day): locked. Unlock, send the app to the background and come back: still unlocked. Close the app and reopen: locked.
5. Desfazer: on today and on an unlocked past day, mark a habit: "Marcado: …" with "Desfazer" for about 6 s (TalkBack announces it); "Desfazer" restores it. Two quick changes: only the last one can be undone.
6. Airplane mode: unlock a day 10 days back, mark it and undo something; the indicator shows pending changes. Reconnect: it syncs and the web shows the same day.
7. Against the 2.2.0 API (before deploying it, or a local API at the old commit): mark a day 10 days back; the change ends in "Falhas" with "Fora do período editável (a partir de DD/MM)" and the day returns to the server state; after the API deploy, "Tentar de novo" applies it.
8. Web (desktop and phone): the same flow with the dialog (Esc closes, Tab stays inside, focus starts on "Cancelar"); reload the page while unlocked: locked again.

## 2.2.0: flexible schedules and morning digest

Pending, after the deploy (migration, API, web, then the OTA update; no new build: the fingerprint did not change). Confirm in Ajustes that the phone runs 2.2.0 before step 2.

1. Old app with the new API: before the OTA reaches the phone, the 2.1.0 app keeps syncing (habits of new types are simply absent) and the web still works. After the update, the app pulls everything again once and the new habits appear.
2. Create "Consulta no dermatologista" as a single date two days from today (web or phone). The next day at 09:00 (until 12:00) the digest says "Amanhã: Consulta no dermatologista"; on the day, at 09:00, it is in "Hoje: …". Tapping opens today (`/today` on the web, `/day/hoje` on the phone).
3. Create "Trocar filtro" every 8 days and "Pagar condomínio" on day 20: the form shows the summary and the next date; the day views and "Próximos" show them on the right days; the habits list shows "A cada 8 dias" and "Todo dia 20".
4. Create a habit offline (airplane mode) with a single date tomorrow; reconnect before 09:00 and the digest includes it. Created and not synced, it is not in the digest (documented).
5. Reminder time: only 00, 15, 30 and 45 can be chosen; the reminder arrives within 15 minutes of it, only with pending habits, and not when turned on more than an hour late.
6. Turn off "Mostrar nomes nas notificações": the digest says "Você tem compromissos hoje" (no names), also on the lock screen and on the web.
7. Change the time zone in Ajustes (e.g. to Asia/Tokyo): the digest and the reminder follow the new zone's 09:00 and reminder time.
8. Edit the repetition of an older habit: a confirmation appears; past completed days keep counting in the heatmap.
9. A single date in the past moves to "Passados" (collapsed) and is not archived.

## 2.1.0: new habit from today

Pending, on the 2.1.0 production build (the fingerprint changed once):

1. Today shows "Novo hábito" fixed at the bottom; the list scrolls above it and the last habit and its checkbox stay tappable. Reachable with one thumb.
2. Tap it: the sheet slides up, the name field has the focus and the keyboard pushes the sheet up (the "Criar hábito" button stays visible). All seven days start selected.
3. Type a name and press Enter on the keyboard: the habit is created and appears unchecked in today's list; the sheet closes.
4. Create a habit without today's weekday: the sheet closes, a toast says "Hábito criado. Aparece em: …", and today's list does not change. It appears on its weekdays from today on, never on past days.
5. Empty name, only spaces, or no day: inline errors, nothing created. Close with "Fechar", by tapping outside and with Android back.
6. Double tap "Criar hábito" quickly: only one habit appears (also on the web after syncing).
7. TalkBack: focus stays inside the sheet while it is open, and returns to "Novo hábito" when it closes.
8. Open a past day from the heatmap: no "Novo hábito".
9. Airplane mode: create a habit, see it in the list and mark it; the indicator shows pending changes. Turn the network back on: it syncs, and the web shows the habit and the completion.
10. No habits at all (new account): today's empty state says "Nenhum hábito ainda" and points at the footer button.

## 2.0.0: offline sync

On a development build with the API migrated (`db:migrate:local` or `db:migrate:remote`):

1. Initial sync: sign in with an empty device and watch "Baixando seus dados…" with progress; with airplane mode on (or the API down) the gate says so, and recovers by itself when the network/API returns.
2. Airplane mode: mark and unmark habits, create and edit a habit; the screens update at once and the indicator shows "Offline · N pendentes".
3. Close the app with pending changes (swipe it away), reopen offline: the changes are still there and still pending.
4. Reconnect: the indicator goes to "Sincronizando…" then "Sincronizado às HH:MM", and the web shows the changes.
5. Two devices (or the phone and the web) changing the same day: the one that syncs last wins; afterwards both show the same state, with one completion row on the server.
6. Wrong phone clock (turn off automatic time, move it a few days): marking "today" ends in "Falhas" as out of the editable period when outside the window, and the sync screen warns about the clock.
7. Sign out with pending changes: the warning lists them; "Sincronizar e sair" sends them first; "Sair mesmo assim" wipes them. Signing in as another user never shows the previous user's data.
8. Background: with the app closed, change something on the web and wait (at least 15 minutes, OS-scheduled); reopening shows it without a visible sync. In a development build, Sincronização > "Rodar a tarefa em segundo plano (debug)" runs the task at once (`triggerTaskWorkerForTestingAsync`).
9. Failures: create a habit offline, keep the phone offline for more than 30 days (or move the clock): the creation and its completions appear grouped in "Falhas"; "Descartar" removes them all.

## Desktop unificado em validação

Usar uma base isolada com dados fictícios e a migração 0009. A referência visual continua em DESIGN.md. Não liberar a extensão dos atrasos nem migrar produção nesta rodada.

- Abrir Hoje em / e /today. Filtrar o mapa, abrir uma data e voltar a hoje sem perder o filtro. O painel mostra a lista completa e destaca os itens filtrados. Selecionar dois hábitos, conferir o total combinado e limpar o filtro. Conferir que as setas permanecem no mesmo lugar ao mudar de data. Conferir ano anterior, link direto de dia, Próximos, edição confirmada e bloqueio de dias futuros.
- Sem hábitos, criar o primeiro e marcar. Interromper uma marcação com outra em andamento. Repetir apenas a que falhou e conferir Desfazer, foco por teclado e mensagens de erro.
- Em Tarefa, usar uma arquivada, conferir a origem, escolher data nova e confirmar. Comparar cada dia anterior e os IDs de ambas as execuções. Simular resposta perdida e repetir com o mesmo ID. Conferir conflito após edição da origem em outra sessão.
- Com a extensão habilitada, conferir pendência semanal, mensal e anual, adiamento e conclusão tardia. A próxima ocorrência substitui a pendência. Sem ativação, comparar com a versão anterior.
- Em Insights, comparar 4 e 12 semanas até ontem. Conferir os totais separados e tarefas homônimas com datas diferentes.
- Antes de qualquer liberação, validar compatibilidade com clientes antigos, ensaiar restauração e reversão em cópia isolada. Para reverter, desabilitar as funcionalidades e preservar a tabela de recibos e as novas execuções. A validação desktop precede o trabalho no mobile.

- No painel de Hoje, navegar com Dia anterior e Próximo dia. Conferir a seleção no mapa, a virada do ano e o limite de sete dias futuros.
- Testar Ctrl + Enter ao criar e editar, inclusive no campo de descrição. Manter validação, confirmação de impacto no histórico e bloqueio durante envio. Enter sozinho na descrição continua inserindo uma linha.
- Unir duas tarefas de mesmo nome. Escolher a principal, conferir datas e totais e confirmar. Abrir um dia sobreposto e conferir uma única linha, concluída se qualquer participante foi marcado. Desfazer e comparar com o histórico anterior.
- Na base isolada com a migração 0011, comparar o resumo anual e os registros originais após cada operação. Simular edições simultâneas, exclusão lógica, restauração e expurgo. A versão antiga deve produzir conflito e preservar a organização mais recente.
