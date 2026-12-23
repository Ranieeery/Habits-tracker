# P6 · Notificações e experiência offline

**Encerrado funcionalmente em 23/12/2026.** O build 17 foi distribuído com a 2.51.0. Na 2.52.0, a [entrega real no Galaxy](MANUAL-CHECKS.md#2520--entrega-real-no-galaxy) funcionou com o app aberto e em segundo plano. A retirada seletiva funcionou com o app aberto. O [roadmap](ROADMAP.md#limitações-conhecidas-do-p6) registra as limitações aceitas. A retirada em segundo plano, a substituição silenciosa e a conclusão direta ficam como evoluções futuras. A matriz abaixo também inclui verificações da etapa final de qualidade.

## Resultado esperado

| Situação                                       | O que a pessoa percebe                                                                                               |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Concluí a última pendência no metrô, sem sinal | Hoje e o widget refletem a conclusão. O app retira o lembrete que perdeu o sentido assim que puder conferir a lista. |
| Criei uma tarefa para hoje às 08:50 offline    | O resumo consultado no aparelho inclui a tarefa. Se sincronizar a tempo, o servidor também a considera.              |
| Só falta ler e o aviso identifica a ocorrência | Vejo **Concluir** e **Abrir Hoje**. Concluir grava uma vez, inclusive offline.                                       |
| Tenho vários itens ou uma meta parcial         | Vejo **Revisar**. Hoje mostra os itens atuais e permite escolher o que registrar.                                    |
| Abri um aviso antigo ou troquei de conta       | Nenhuma conclusão automática. Vejo o dia atual da sessão válida ou a entrada no app.                                 |

### O que existe hoje

O [cron](../apps/api/src/cron/reminders.ts) usa os fatos sincronizados. Ele não reserva o envio quando não há conteúdo. Uma criação que chega durante a janela ainda pode entrar no próximo ciclo. Depois da reserva, uma nova sincronização não dispara outro resumo. Manter as [janelas e a reserva por conta, tipo e dia](ARCHITECTURE.md#notificações-push-e-cron).

O [envio Android](../apps/api/src/push/dispatch.ts) inclui caminho e tipo nos dados do aviso. O [receptor](../apps/mobile/src/features/notifications/notification-responder.tsx) abre a rota no toque padrão e, em primeiro plano, exibe uma mensagem discreta. Esses dados não identificam com segurança qual ocorrência concluir. A [sincronização periódica](../apps/mobile/src/data/sync/background.ts) depende de rede e de oportunidade de execução. Não contar com ela às 09:00 em ponto.

### Escolhas propostas

- Uma ação individual, sem **Concluir tudo**. Não escolher o primeiro item da lista, mesmo se os demais forem metas que exigem edição. Não gerar uma notificação por hábito.
- Manter os dois horários, permissões e a opção de ocultar nomes. Propor em **Ajustes → Notificações** a opção local **Permitir concluir pela notificação**, inicialmente desligada. Explicar que exige identificação do item e aparelho desbloqueado. Desligá-la mantém a navegação.
- A web continua recebendo avisos do servidor e abrindo Hoje. O P6 não cria fila offline na web, horários por hábito, novo canal de alertas, lembretes extras de cobrança ou ações no widget.
- Não prometer que uma notificação remota nunca aparecerá desatualizada. Um aparelho sem rede não conhece alterações feitas em outro. Uma entrega apresentada pelo sistema pode anteceder a execução do app.

## 1. Regras e paridade

Na 2.47.0, o cron e a leitura local do Android usam a [decisão compartilhada](ARCHITECTURE.md#notificações-push-e-cron). O cálculo distingue pendências diárias, recuperações e [metas semanais](P3-METAS-SEMANAIS.md#5-pausas-dispensas-e-lembretes). O resumo pode mencionar amanhã mesmo sem pendências hoje. A elegibilidade para concluir é apenas um resultado interno. A implementação ainda não altera a bandeja, a mensagem em primeiro plano ou o toque.

Os testes cobrem as janelas, a ordem personalizada, a privacidade, a meta vigente na data original de um adiamento, a leitura das filas após reinício, conflitos e troca de conta. O teste do cron começa sem conteúdo às 09:00, inclui uma criação às 09:12 e verifica que uma segunda criação após o envio não produz novo alerta. Os testes de entrega real ficam para as próximas etapas.

| Aviso         | Conteúdo e validade                                                                                                                                 | Ação máxima          |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| Resumo do dia | Das 09:00 às 11:59 locais. Preservar destaques, total, atrasos, prazos, datas únicas de amanhã e metas semanais em andamento.                       | Revisar              |
| Lembrete      | Horário configurado, por até 60 minutos e sem atravessar a meia-noite. Contar pendências diárias e atrasos recuperáveis. Separar semanais urgentes. | Concluir se elegível |
| Teste         | Preservar o conteúdo e o limite atuais. Não consumir o envio diário.                                                                                | Abrir Hoje           |

A janela regula a emissão. Um lembrete já entregue pode ser consultado no mesmo dia. Para a primeira versão, expirar a ação direta ao fim da janela ou antes, se os fatos mudarem. Um resumo sem pendências hoje ainda pode conter um prazo amanhã. Aplicar o critério completo de conteúdo antes de retirá-lo.

| Estado local                                                                            | Decisão                                                                                                      |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Mesma conta, base completa e alterações pendentes                                       | Recalcular com criações, edições, conclusões e estornos locais. Não subtrair simplesmente o tamanho da fila. |
| Base incompleta, fila com conflito relevante ou divergência que não se consegue ordenar | Não concluir nem inferir lista vazia. Preservar o aviso seguro sem ação direta e tentar sincronizar.         |
| Sessão encerrada, conta divergente ou permissão revogada                                | Invalidar ações e remover avisos geridos pelo app dessa sessão. Não exibir nomes antigos.                    |
| Aviso atual e conteúdo igual                                                            | Manter o aviso sem som, vibração ou outra gravação.                                                          |
| Conteúdo diferente ou vazio com base confiável                                          | Substituir silenciosamente ou retirar somente o aviso correspondente.                                        |

**Aceite.** Com os mesmos fatos, API e Android produzem a mesma contagem por grupo. Quatro ocorrências com uma concluída, uma falta, uma parcial e uma aberta resultam em duas pendências diárias. Dispensar a aberta deixa uma parcial que exige revisão. Um lançamento semanal não muda a taxa diária.

## 2. Viabilidade no Android

Fazer um ensaio isolado com conta sintética antes de fechar o contrato. Comparar o aviso visível atual com a possibilidade de receber dados e apresentar o texto localmente. Medir separadamente recepção, apresentação, execução do botão e atualização da bandeja. Usar um aparelho com o build 16 como referência e registrar versão do Android, fabricante, permissões, economia de bateria, rede e estado do processo.

1. Com o app aberto, verificar se a decisão pode acontecer antes do aviso na bandeja e da mensagem interna, sem mostrar os dois textos.
2. Em segundo plano e com o processo encerrado, testar substituição silenciosa, descarte manual, abertura a frio e botão com a rede desligada após a entrega. Distinguir encerramento normal, reinício e parada forçada.
3. Testar desbloqueio obrigatório, categoria sem suporte, resposta repetida e armazenamento disponível antes de abrir a interface. Medir se é preciso iniciar uma tarefa ou trazer o app à frente.
4. Simular uma criação conhecida apenas localmente e nenhum push recebido. Avaliar se é possível programar e cancelar um único resumo local sem duplicar o remoto após reconexão.

**Decisão de saída.** Documentar por cenário se é possível impedir, substituir, retirar ou apenas corrigir ao abrir. Preferir o push visível existente quando a alternativa prejudicar a entrega. Só habilitar um resumo local autônomo se houver coordenação demonstrada com o servidor por aparelho. Sem essa prova, manter o resumo local consultável em Hoje e registrar a limitação de entrega. Se o botão exigir o app aberto, usar **Revisar** até validar gravação segura. Registrar se o caminho escolhido funciona por OTA ou exige novo APK. Não solicitar permissão de alarme exato por padrão.

### Resultado do ensaio local

O [protótipo isolado](../prototypes/android-notifications/README.md) separa a simulação de entrega, a leitura real do repositório móvel em SQLite de teste e o aplicativo Android experimental. Não há mudanças de contrato, de permissões do Habits ou de versão nesta etapa.

Passaram sete cenários no Windows com Node 24.22.3. Em 50 leituras após aquecimento com 50 tarefas pendentes de sincronização, a mediana foi 5,69 ms e o percentil 95 foi 15,48 ms. São tempos do SQLite em memória e da decisão no computador. O início do processo, a rede e o custo real no Android ficaram fora da medição.

- **Sem conexão.** Após concluir a última tarefa na fila, a leitura retornou zero pendências. Desfazer devolveu uma. A simulação impediu a mensagem em primeiro plano e indicou a retirada do aviso ainda presente. Sem aviso na bandeja, não pediu nova publicação.
- **Resumo duplicado.** Duas bases sintéticas começaram vazias. A criação ficou apenas no aparelho às 09:00. Com os mesmos fatos do lado remoto às 09:15, ambas as decisões permitiram exibição. Cancelar um agendamento depois de já ter mostrado o aviso não impede o segundo alerta. Não agendar resumo local independente.
- **Resposta repetida.** Duas chamadas para marcar a mesma ocorrência produziram uma única alteração na fila. Depois de desfazer, o alvo voltou a ser elegível. A etapa 5 precisará registrar o consumo durável da resposta junto com a escrita. Reconsultar apenas o estado da ocorrência não resolve o reenvio.
- **Identidade.** Ao trocar de conta a leitura antiga foi recusada. Com sincronização incompleta, nomes ocultos ou data vencida, não houve alvo para conclusão direta.

O protótipo foi compilado e testado separadamente no Galaxy S23 Ultra. O [registro do ensaio físico](MANUAL-CHECKS.md#p6-viabilidade-das-notificações-no-android) distingue os resultados do Android dos testes no Habits. O botão ficou indisponível com a tela bloqueada. A autenticação e a escrita offline antes da abertura do app continuam sem comprovação. Manter a revisão dentro do app e o toque padrão na bandeja.

### Decisão por cenário

| Cenário                                            | Caminho escolhido                                                                                                                                  | Limite a conferir                                                                                                                                                                                                                                                       |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App aberto                                         | Resolver uma vez por identificador, antes do aviso e da mensagem interna. Se o conteúdo for válido, mostrar somente a mensagem interna atualizada. | O [handler do Expo](https://docs.expo.dev/versions/v57.0.0/sdk/notifications/#setnotificationhandlerhandler) tem três segundos. Não esperar pela rede. Se a base estiver incerta, usar texto genérico sem botão de escrita.                                             |
| App em segundo plano ou encerrado normalmente      | Preservar o push visível. Reconciliar na primeira execução disponível, inclusive ao voltar para Hoje.                                              | Não depender de JavaScript antes da apresentação. O [Expo não garante a execução de mensagens só com dados](https://docs.expo.dev/push-notifications/what-you-need-to-know/#headless-background-notifications).                                                         |
| Aviso presente e desatualizado                     | Se ficou vazio ou inseguro, retirar somente a instância reconhecida. Se ainda for relevante, atualizar em Hoje.                                    | Só substituir na bandeja com identidade comprovada e atualização silenciosa validada. O [Android pode recriar um aviso descartado](https://developer.android.com/develop/ui/compose/notifications/create-notification) ao publicar novamente com a mesma identificação. |
| Aviso descartado, reinício ou parada forçada       | Não repor nem tentar recuperar alertas perdidos. Recalcular ao abrir.                                                                              | Medir cada cenário separadamente. Um aviso ausente não comprova processamento.                                                                                                                                                                                          |
| Criação sem push recebido                          | Oferecer o resumo consultável em Hoje na etapa 4.                                                                                                  | Sem execução local ou sincronização, não garantir um alerta às 09:00.                                                                                                                                                                                                   |
| Botão sem garantia de desbloqueio ou armazenamento | Manter o toque padrão. Oferecer **Revisar** onde houver suporte confirmado, abrindo Hoje antes de qualquer gravação.                               | Nenhum botão de conclusão direta até comprovar desbloqueio, identidade, consumo único e persistência offline.                                                                                                                                                           |

### OTA ou APK

A leitura local e a coordenação em primeiro plano são candidatas a OTA se o fingerprint continuar compatível. No [receptor atual](../apps/mobile/src/features/notifications/notification-responder.tsx), o handler e o listener que exibe a mensagem são independentes. A etapa 4 deve impedir que o listener mostre o texto antigo enquanto a consulta ainda está em andamento. No [envio atual](../apps/api/src/push/dispatch.ts), o Android recebe caminho e tipo nos dados, sem identificação suficiente da ocorrência.

Na versão instalada de `expo-notifications` (57.0.25), `ExpoHandlingDelegate` trata ações personalizadas e o toque padrão por caminhos distintos. `opensAppToForeground` controla a abertura do app. A opção de autenticação da categoria é documentada no código como exclusiva do iOS. Não presumir que uma categoria JS protege uma escrita na tela bloqueada.

Para exigir desbloqueio no próprio botão Android, planejar um novo APK com integração nativa se for adotado [setAuthenticationRequired](<https://developer.android.com/reference/android/app/Notification.Action.Builder#setAuthenticationRequired(boolean)>), disponível desde a API 31. Antes disso, sem bloqueio seguro ou sem suporte validado, usar a revisão no app. Uma tarefa em segundo plano só se justifica se o ensaio no cliente Expo demonstrar execução segura. O módulo nativo experimental não é parte do APK de produção.

A etapa 3 usa campos opcionais para identificar o aviso e o vínculo com a instalação. Não anunciar capacidade de escrita, substituir o transporte ou fechar o contrato de ações sem os resultados físicos.

## 3. Entrega compatível

**Resultado local da 2.48.0.** O [contrato de entrega](ARCHITECTURE.md#notificações-push-e-cron) preserva o push visível e o toque. A deduplicação no Android cobre a mensagem em primeiro plano. Reconciliação da bandeja e conclusão direta seguem nas etapas 4 e 5, condicionadas aos testes físicos.

No [ensaio com D1 isolado](../apps/api/test/digest.test.ts), dois registros Expo de versões diferentes e um navegador receberam resumo e lembrete às 09h. Foram seis entregas simuladas em dois lotes Expo e duas requisições Web Push, sem novo envio ao repetir o cron. Com 3 e 12 hábitos foram 14 instruções preparadas por execução inicial. O JSON da mensagem Expo com vínculo mediu de 462 a 468 bytes em UTF-8 com token sintético e títulos ocultos. O tamanho varia com token e texto.

**Critérios da etapa**

- Começar pelo [contrato de push](../packages/contracts/src/push.ts). Preservar versão 1, tipos atuais, caminho de abertura e protocolo 1 da sincronização. Campos novos devem ser opcionais e validados. Registrar a capacidade por instalação, sem concluir que todos os aparelhos de uma conta têm a mesma versão.
- Para clientes capazes, propor uma referência opaca da associação entre conta e instalação, tipo, dia local, instante de geração, expiração e referência de versão dos fatos. Para **Concluir**, incluir uma referência inequívoca ao item e à ocorrência efetiva, com origem em caso de adiamento. Definir o formato após o ensaio. Um identificador recebido nunca autoriza uma escrita sozinho.
- Reutilizar a reserva diária da API. No aparelho, distinguir resumo e lembrete por associação, tipo e dia, inclusive se ambos chegarem às 09:00. Descartar versões antigas e entregas repetidas. Uma substituição deve conservar a identidade do aviso, sem ressuscitar um aviso dispensado pelo usuário.
- Para clientes antigos, manter o texto e o toque padrão, inclusive o caminho legado de Hoje. Um cliente novo com API antiga ou dados desconhecidos abre Hoje sem gravar. Um push de teste nunca conclui um item.
- Limitar o corpo a 240 caracteres. Respeitar a configuração mais restritiva entre a mensagem e a preferência local. Evitar nomes em identificadores, metadados de ação e logs. Não transmitir descrições, justificativas, saldo detalhado, conteúdo da fila ou credenciais. A categoria de ação deve ser reconhecida pelo app.
- Se a solução exigir persistência adicional, especificar migração aditiva, escopo por conta e instalação, expiração e limpeza. Não alterar a reserva global para resolver um atraso de um aparelho.

**Aceite.** Duas instalações Android de versões diferentes e um navegador recebem o formato compatível no mesmo ciclo. Uma repetição do cron não duplica o envio. Trocar a conta do aparelho invalida a associação antiga. Medir consultas, tamanho das mensagens e envios sem criar uma consulta por hábito.

## 4. Reconciliação local e resumo da manhã

**2.52.0.** A [retirada seletiva](ARCHITECTURE.md#notificações-push-e-cron) preserva o resumo quando ainda há conteúdo relevante. Ocultar nomes retira avisos identificados que poderiam exibi-los. A substituição silenciosa foi adiada. O toque padrão e a confirmação dentro do app permanecem iguais. Ver [validações no Android](MANUAL-CHECKS.md#p6-viabilidade-das-notificações-no-android).

**Resultado local da 2.49.0.** O Android oferece o resumo em Hoje mesmo sem receber push. Os [testes da consulta](../apps/mobile/src/features/notifications/day-summary.test.ts) cobrem a janela no fuso da conta, alteração offline, virada para o meio-dia, sessão, preferências e leituras concorrentes. Nos [testes de recebimento](../apps/mobile/src/features/notifications/foreground.test.ts), a conclusão da última pendência offline suprimiu o lembrete interno e preservou o resumo com vencimento amanhã. Dados remotos mais novos ou espelho incompleto preservaram uma indicação genérica.

O [roteiro em aparelho](MANUAL-CHECKS.md#p6-viabilidade-das-notificações-no-android) continua pendente. A bandeja permanece sob controle do sistema. Com o app fechado, em segundo plano ou sem uma oportunidade de execução, o Android pode mostrar o texto enviado pelo servidor antes de conhecer a edição local. Abrir Hoje permite consultar o estado atualizado. Não há agendamento paralelo, substituição ou cancelamento na bandeja nesta versão.

**Critérios da etapa**

Reavaliar ao receber o aviso se houver execução, após uma gravação local relevante, ao retomar o app, após sincronizar ou resolver conflito, ao alterar preferências e na primeira oportunidade após mudança de data ou fuso. Agrupar eventos simultâneos. Ignorar resultados iniciados antes de uma troca de sessão ou de uma gravação mais recente.

### Exemplo de uma manhã no fuso da conta

| Hora  | Evento                                 | Resultado esperado                                                                                                                 |
| ----- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 08:50 | Crio uma tarefa para hoje sem rede     | Hoje e a projeção do resumo local incluem a tarefa.                                                                                |
| 09:00 | O servidor ainda não conhece a tarefa  | Se não houver mais conteúdo, o servidor não reserva o resumo. Se houver, o aparelho compara o aviso recebido com a base local.     |
| 09:12 | Reconecto e a tarefa sincroniza        | Sem envio anterior, o próximo ciclo elegível pode incluí-la. Com envio anterior, atualizar o conteúdo disponível sem outro alerta. |
| 09:20 | Concluo a última pendência offline     | Retirar o lembrete que ficou vazio. Manter o resumo se ainda mencionar algo relevante, como um vencimento amanhã.                  |
| 12:00 | Uma alteração antiga chega ao servidor | Não recuperar o horário perdido com outro alerta. Hoje continua refletindo os dados atuais.                                        |

**Resumo consultável.** Quando o resumo estiver habilitado e houver conteúdo na janela, oferecer em Hoje um acesso discreto a **Resumo do dia**, com o mesmo texto e contagens do cálculo local. Mostrar **Alterações pendentes de sincronização** quando aplicável. Não deslocar a lista, abrir automaticamente ou acrescentar itens à meta do dia. Ao fechar, devolver o foco ao acionador. Não criar esse acesso se a base estiver incompleta.

**Bandeja.** Atualizar apenas avisos que continuam presentes. Não recriar após descarte, desfazer ou correção retroativa. Desligar o lembrete retira o lembrete, sem apagar o resumo independente. Ocultar nomes substitui textos identificáveis já apresentados quando o app tiver acesso a eles. Ao sair da conta, cancelar também eventuais agendamentos locais. Uma resposta atrasada não pode repor o aviso anterior.

**Aceite.** Com a última ocorrência concluída offline, não mostrar uma nova mensagem interna pedindo a mesma conclusão. Demonstrar que uma pendência remota legítima não desaparece por falta de dados no aparelho. Documentar os casos em que o sistema já mostrou um alerta antes da reconciliação.

## 5. Ações na notificação Android

**Resultado local da 2.50.0.** Quando o lembrete chega com o app aberto, **Revisar** abre Hoje sem filtros. A opção **Ajustes → Notificações → Confirmar conclusão no app** começa desligada e vale apenas para essa conta no aparelho. Se estiver ligada e houver uma única ocorrência binária identificada com segurança, o app apresenta o nome e pede confirmação. Cancelar mantém Hoje aberto. Com dados incompletos, edições pendentes ou identificação incerta, a pessoa revisa os itens manualmente.

Os [testes com SQLite](../apps/mobile/src/data/local/reminder-actions.test.ts) cobrem dois receptores, reinício, mudança de sessão durante a gravação e reenvio após perda da resposta. Depois de concluir e desfazer offline, os dois clientes de teste ficaram sem conclusão e o aviso repetido não alterou o resultado. A [gravação local](ARCHITECTURE.md#notificações-push-e-cron) mantém a ordem das alterações.

O toque na notificação do sistema continua abrindo Hoje. A ação direta, o desbloqueio e a execução com o app fechado permanecem condicionados à [validação em aparelho](MANUAL-CHECKS.md#p6-viabilidade-das-notificações-no-android). A tabela a seguir descreve o objetivo para a bandeja.

### Regra de elegibilidade

| Estado no recebimento e no toque                                                          | Ações propostas                                                 |
| ----------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Lembrete atual com uma única pendência, binária, de hoje, identificada com segurança      | **Concluir** e **Abrir Hoje**                                   |
| Várias pendências, mesmo que apenas uma seja binária                                      | **Revisar** abre Hoje sem pré-selecionar conclusões             |
| Quantidade, duração, meta semanal, recuperação atrasada ou prazo futuro                   | **Revisar**. A pessoa escolhe o registro na tela adequada.      |
| Resumo, teste, títulos ocultos, ação desligada ou aparelho sem suporte seguro             | Apenas navegação, sem alteração de dados                        |
| Ocorrência já concluída, dispensada, com falta, movida, pausada, encerrada ou substituída | Invalidar a ação. Não migrar o toque para a próxima ocorrência. |

**Concluir** exige um único item no aviso e a mesma única pendência no recálculo. Mostrar o nome legível, por exemplo **Ler 20 páginas**. Se a identificação depender de um texto truncado ou de um nome ambíguo, oferecer **Revisar**. Mesmo que o item seja o único restante, nunca transformar retroativamente um aviso coletivo em autorização para concluí-lo.

### Do toque ao resultado

1. O toque no corpo mantém a navegação padrão. **Revisar** volta ao dia atual no fuso da conta, remove filtros que ocultariam as pendências e oferece acesso à seção relevante. Não reaplicar uma resposta antiga ao abrir pelo widget.
2. Antes de gravar, exigir desbloqueio, validar a sessão local e a associação do aviso, carregar o estado atual e conferir expiração, tipo de meta, data efetiva, origem, vigência e ação permitida. Sem sessão válida, abrir a entrada no app e descartar o comando. Nunca executá-lo após login.
3. Definir a conclusão como verdadeira pelo caminho existente de Hoje. Persistir a gravação e o controle de consumo da ação de forma atômica ou equivalente. O mesmo toque, entregue por dois receptores ou após reinício, não pode duplicar a fila, desmarcar nem reaplicar uma ação já desfeita.
4. Somente após gravar, atualizar Hoje, widget e bandeja. Com o app aberto, oferecer **Desfazer** pelo fluxo existente. Com o app fechado, propor confirmação silenciosa **Concluído neste aparelho** e acesso a Hoje. Sem rede, indicar **Sincronização pendente**. Não anunciar confirmação do servidor antes do envio.
5. **Desfazer** atua sobre a mesma ocorrência se a conclusão ainda corresponder à ação. Em caso de edição posterior ou dúvida, abrir Hoje para revisão. Ao reconectar, preservar a ordem da fila. Uma conclusão equivalente em outro aparelho não gera nova atividade. Em conflito, usar a revisão de sincronização existente.
6. Sem espaço, SQLite indisponível ou erro de escrita, não mostrar sucesso nem consumir definitivamente uma ação que não foi gravada. Oferecer **Abrir Hoje**. Se a execução em segundo plano não puder garantir esse comportamento, a ação abre o app para confirmar.

**Aceite.** Com uma única ocorrência prevista, dois toques mudam o contador de 0/1 para 1/1 uma única vez. Desfazer antes de reconectar deixa o contador em 0/1 nos dois clientes. Uma resposta antiga após o desfazer não altera esse saldo.

## 6. Integração e entrega

**Validação local da 2.50.1.** O build 16 foi inspecionado como referência visual. O [roteiro de aparelho](MANUAL-CHECKS.md#p6-viabilidade-das-notificações-no-android) distingue essa inspeção dos testes que exigem o código novo.

- [Fila e recuperação](../apps/mobile/src/data/local/reminder-recovery.test.ts). Desfazer offline remove a gravação ainda não enviada. Se outro cliente conclui a mesma ocorrência, a reconexão preserva a conclusão dele. A perda de resposta após o envio impede desfazer automaticamente. Reenvio, reinício, falha na gravação e mudança de sessão não duplicaram a atividade.
- [Cron e versões mistas](../apps/api/test/digest.test.ts). Mudanças de preferência durante a leitura e troca de conta entre envios foram exercitadas em D1 isolado. O ciclo com dois Android e um navegador passou de 14 para 16 instruções preparadas, tanto com 3 quanto com 12 hábitos. Os dois tipos geraram seis entregas simuladas, sem repetição no segundo ciclo.
- [Paridade](../apps/mobile/src/data/local/notification-parity.test.ts). Hoje, widget e resumo mantiveram separados o dia e as recuperações. Na simulação de sábado com duas metas semanais em andamento, uma já inviável, o lembrete incluiu apenas a urgente. A leitura do resumo usou 19 instruções SQLite com 1 e 30 tarefas. No [ensaio isolado](../prototypes/android-notifications/checks.mjs) com 50 itens e 50 leituras em memória, a mediana foi 6,94 ms e o p95 foi 35,67 ms no computador durante as validações. Esses tempos excluem a apresentação no Android.
- [Calendário](../packages/core/src/notification.test.ts). Conferidas as bordas da janela das 9h às 12h, inclusive nos domingos de mudança de horário em Nova York. O teste das 23h45 limita a validade à meia-noite local. O Android recusa a confirmação com desvio de relógio acima do limite da sincronização.
- O fingerprint local do Android no Windows foi `c6803245119aba9dc647cb1bc143ace14b857b86`. Desde o build 16, as mudanças no aplicativo são de código JS/TS e versão. A confirmação do runtime de distribuição depende do [workflow Linux](DEPLOYMENT.md#mobile-builds-e-updates-eas).

**Verificações de entrega**

Usar duas contas de teste e duas instalações, uma delas anterior ao P6. Registrar versão, aparelho, estado do processo, fuso, instante de envio e resultado observado, sem guardar o corpo de notificações reais. Medir atraso até a atualização visível, quantidade de alertas por tipo e dia, gravações na fila, consultas por ciclo e trabalho em segundo plano. Distinguir aceite pelo serviço de push, apresentação e execução efetiva.

### Matriz mínima de aceite

- [ ] **Calendário.** Testar 08:59, 09:00, 11:59 e 12:00, lembrete às 23:45, troca de fuso, domingo, mudança de horário local e relógio do aparelho divergente. Na dúvida sobre a validade, manter só a navegação.
- [ ] **Paridade.** Comparar cron, resumo local, Hoje e widget com prazo antecipado, adiamento, pausa, falta, dispensa, recuperação, tarefa incorporada, meta parcial, estorno e semana urgente ou inviável. Explicar diferenças legítimas entre os totais.
- [ ] **Criação offline.** Repetir o exemplo da manhã sem conteúdo remoto, com resumo já enviado, com reconexão após o meio-dia e sem qualquer oportunidade de execução.
- [ ] **Entrega.** Testar app aberto, em segundo plano, processo encerrado, parada forçada, reinício, economia de bateria, permissão negada e aparelho bloqueado. Conferir também o recebimento da notificação de teste do P0.
- [ ] **Concorrência.** Tocar duas vezes, reabrir pelo widget, desfazer offline, reiniciar e reconectar após conclusão, edição ou cancelamento remoto. Simular falha de escrita e interrupção entre gravação e confirmação visual.
- [ ] **Privacidade.** Alternar contas com aviso na bandeja, revogar a sessão, ocultar nomes e repetir com o aparelho bloqueado. Inspecionar mensagem interna, histórico acessível ao app, identificadores e logs.
- [ ] **Acessibilidade.** Testar TalkBack, fonte ampliada, temas e retorno de foco. Conferir que a ação anuncia o resultado e que o fluxo continua acessível em Hoje sem depender de gestos.
- [ ] **Compatibilidade.** Testar API antiga, app antigo, navegador e novo Android juntos. Conferir o destino de avisos legados, a reserva única e o comportamento se o suporte a ações for desligado.

### Publicação e reversão

A [integração da 2.51.0](https://github.com/Ranieeery/Habits-tracker/pull/35) chegou à main em `aca870e`. O [deploy](https://github.com/Ranieeery/Habits-tracker/actions/runs/50949814200) concluiu backup, migrações, API, web, teste de produção e OTA. O [workflow Android](https://github.com/Ranieeery/Habits-tracker/actions/runs/50951163719) gerou o [build 17](https://expo.dev/accounts/ranieeery/projects/habits/builds/a4bbbde2-2cf5-44a4-8195-6be3d2a79edb) no mesmo commit, com fingerprint igual ao runtime da OTA.

Antes de publicar, registrar os resultados e limitações em [verificações manuais](MANUAL-CHECKS.md). Manter o envio convencional disponível durante a implantação. Se houver contrato novo, publicar primeiro a API compatível, depois os clientes e por último habilitar ações somente nas instalações capazes. Confirmar o fingerprint e a necessidade de build conforme o [runbook](DEPLOYMENT.md#mobile-builds-e-updates-eas). Publicação e APK dependem de autorização específica.

Se houver gravação indevida, duplicação ou exposição de nomes, desativar as ações e voltar ao aviso convencional. Invalidar também ações já entregues na próxima oportunidade de execução. Preservar a fila e as conclusões existentes para revisão. Não apagar registros nem reverter conclusões em massa.
