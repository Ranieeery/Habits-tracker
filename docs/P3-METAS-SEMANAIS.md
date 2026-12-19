# P3 · Metas semanais flexíveis

**Etapas 1 a 4 implementadas.** As [regras](#etapa-1-implementada), a [persistência](#etapa-2-implementada), a [sincronização offline](#etapa-3-implementada) e as [interfaces](#etapa-4-implementada) têm testes locais. A [integração local da etapa 5](#etapa-5-integração-local) está pronta. A validação manual e a publicação seguem no [roadmap](ROADMAP.md).

## O que o usuário poderá fazer

Escolher uma meta que cabe em qualquer combinação de dias da semana. Quem quer treinar três dias pode treinar na terça, na quinta e no sábado sem precisar adiar uma segunda-feira perdida. Quem quer estudar quatro horas pode distribuir o tempo livremente, inclusive em vários registros no mesmo dia.

| Intenção                           | Configuração         | Dois registros na terça                       | Quando cumpre                     |
| ---------------------------------- | -------------------- | --------------------------------------------- | --------------------------------- |
| Treinar em três dias diferentes    | 3 dias por semana    | A terça vale um dia                           | Ao marcar o terceiro dia distinto |
| Fazer três sessões de fisioterapia | 3 sessões por semana | Duas sessões se o usuário confirmar a segunda | Ao somar três sessões             |
| Correr 15 km                       | Quantidade semanal   | 2,5 km + 4 km somam 6,5 km                    | Ao atingir 15 km                  |
| Estudar quatro horas               | Duração semanal      | 45 min + 30 min somam 1 h 15 min              | Ao atingir 240 min                |

**Continuam como estão** as tarefas, os prazos, as rotinas com dias definidos e as [metas por ocorrência do P2](P2-METAS-QUANTITATIVAS.md). Uma rotina de 20 páginas na segunda e na quinta exige 20 em cada ocorrência. Uma meta de 40 páginas por semana aceita as 40 na segunda. Nenhum hábito muda automaticamente.

Ficam para depois metas combinadas como “30 minutos em três dias”, restrição a dias preferidos, semanas móveis de sete dias, início de semana configurável, conversão automática de unidades, cronômetro, gráficos e comparações do P4.

## 1. Criar e editar

Em **Rotina → Frequência**, incluir **Meta semanal flexível**. Ao escolher essa opção, ocultar os controles de dias fixos e a meta por ocorrência. Mostrar **O que contar?** com quatro opções. Sugerir **Dias diferentes** para evitar que toques repetidos contem como treinos.

| Opção           | Campos e validação                                                                          | Ação rápida                                                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Dias diferentes | Inteiro de 1 a 7. Sugerir 3.                                                                | **Marcar hoje**. Depois, **Desmarcar hoje**.                                                                                     |
| Sessões         | Inteiro positivo. Sugerir 3. Explicar que várias sessões podem ocorrer no mesmo dia.        | **+1 sessão**. Da segunda em diante, confirmar “Você já registrou uma sessão hoje. Registrar outra?” e informar a contagem real. |
| Quantidade      | Meta e incremento positivos, unidade obrigatória, até três casas decimais. Aceitar vírgula. | Somar o incremento ou adicionar só o restante.                                                                                   |
| Duração         | Horas e minutos convertidos em minutos inteiros positivos. Aceitar 90 min ou 1 h 30 min.    | Somar minutos ou adicionar só o restante.                                                                                        |

Aplicar os limites numéricos, precisão e validação do P2. Incremento até o valor da meta. Trocar de opção preserva os rascunhos enquanto o formulário estiver aberto. Salvar somente o modo selecionado. Manter lembretes, organização, descrição e término opcional. Abrir a seção do primeiro erro, focar o campo e incluir alterações na confirmação de descarte.

A prévia mostra o intervalo real, o critério de conclusão e quando começa a valer para a taxa. Ao criar na quarta-feira, oferecer **Começar hoje** ou **Começar no próximo domingo**. A prévia da primeira opção ficaria assim.

```text
Treinar · 3 dias diferentes por semana
16 a 19 de dezembro · Semana parcial, fora da taxa
Primeira semana completa · 20 a 26 de dezembro
Você escolhe os dias. Duas atividades no mesmo dia contam uma vez.
```

Uma edição de meta, modo ou unidade vale a partir do próximo domingo. Mostrar valor anterior, novo valor e data de vigência antes de salvar. Permitir substituir uma alteração futura ainda sem registros. Nome, descrição e incremento rápido podem mudar de imediato. Se a rotina terminar antes da vigência, explicar e impedir a alteração. Para a primeira entrega, criar uma nova rotina para trocar entre frequência fixa e semanal. Oferecer encerrar a anterior com confirmação separada, preservando a agenda e o histórico originais.

## 2. Semana, vigência e fechamento

- Usar domingo a sábado no fuso da conta, como a [grade do mapa](ARCHITECTURE.md#possível-contado-e-o-heatmap). Identificar a semana pela data local do domingo. Não usar número da semana, fuso do dispositivo ou intervalos fixos em horas.
- Início e término são inclusivos. A data atribuída ao registro determina a semana. Uma semana que cruza mês ou ano continua única. Por exemplo, de 27/12/2026 a 02/01/2027. Para relatórios por período, atribuir o resultado ao sábado de encerramento.
- A semana começa com zero. Considerar como data de cumprimento o primeiro dia em que o saldo acumulado das datas válidas atinge a meta. Recalcular após correções e estornos. Manter o total real acima da meta, limitar a barra a 100% e conceder um único cumprimento semanal. Domingo reinicia o saldo, sem transferir dívidas ou excedentes.
- Calcular o resultado pelos registros e pelas regras de vigência. A virada funciona offline, sem depender de ação do usuário ou de uma execução agendada. Sincronizar na segunda um registro feito no sábado mantém o crédito no sábado.
- Enquanto houver dias disponíveis, mostrar quanto falta. Em **Dias diferentes**, contar hoje como oportunidade apenas se ainda não marcado. Se faltarem mais dias do que o disponível, avisar sem encerrar a semana antecipadamente. Em sessões e totais, não presumir um limite diário.

| Situação                                                                 | Registro e apresentação                                                                                   | Taxa semanal                                               |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Semana completa em curso                                                 | Em andamento ou meta atingida. A correção pode reabrir o saldo.                                           | Aguardar o fechamento mesmo se já atingida.                |
| Semana completa encerrada                                                | Cumprida ou abaixo da meta. Mostrar o total alcançado.                                                    | 1/1 ou 0/1 por rotina.                                     |
| Início após domingo, término antes de sábado ou pausa em parte da semana | Semana parcial. Preservar a meta nominal e permitir registros nos dias ativos. Indicar se atingiu a meta. | Fora do numerador e do denominador, inclusive se cumprida. |
| Nenhum dia ativo                                                         | Ocultar das pendências. Conservar o histórico anterior.                                                   | Fora da taxa.                                              |
| Semana dispensada                                                        | Retirar das pendências e dos lembretes. Conservar os registros para consulta.                             | Fora da taxa.                                              |

**Por que semana parcial fica fora da taxa?** Uma rotina iniciada na sexta não deve cobrar três dias em dois, nem transformar automaticamente uma meta de quatro horas em uma fração inesperada. Começar no domingo e terminar no sábado, sem pausas, conta como semana completa. Um dia sem registro por escolha do usuário não torna a semana parcial.

## 3. Hoje, Ativos e detalhe

Em **Hoje**, incluir **Metas da semana** depois das pendências diárias e dos prazos nos dois clientes. Na web, manter a faixa de resultados diários **Nesta semana**. Exibir a seção quando houver rotinas semanais vigentes no dia selecionado. Em dias passados, abrir a semana correspondente. Preservar a ordem manual, inclusive depois de cumprir a meta.

```text
Metas da semana                    13 a 19 dez
Treinar                        2 de 3 dias
Dom  Seg  Ter  Qua  Qui  Sex  Sáb
 —    ✓    —    ✓    ○    ·    ·
Falta 1 dia                     [Marcar hoje]

Estudar                        2 h 45 min de 4 h
Faltam 1 h 15 min                   [+15 min]
```

- Distinguir em texto dia registrado, sem registro, hoje, futuro e pausa. Usar os [tokens e padrões de acessibilidade](../DESIGN.md), ambos os temas, alvo de 44 px, teclado, TalkBack, foco visível, fonte ampliada e movimento reduzido. Anunciar o resultado uma vez.
- Tocar no título abre o detalhe. Só o controle de registro altera o saldo. Ao cumprir, mostrar **Meta atingida** na mesma posição e retirar o incremento rápido. Manter histórico, correções e excedentes no detalhe.
- Em **Hábitos → Ativos**, mostrar as mesmas ações, intervalo e saldo, incluindo quando a meta já foi atingida. Uma semana encerrada permanece no detalhe. A rotina segue ativa até ser encerrada. Manter Geral e Arquivados no Histórico para o ciclo de vida da rotina.
- No detalhe, navegar por semana com **Anterior**, **Atual** e **Próxima**. Exibir meta vigente, situação, sete subtotais, registro por data, hora da operação e pendências de sincronização. Ao abrir um dia passado, distinguir o subtotal daquele dia do total da semana inteira. A prévia futura é somente leitura.
- Permitir consultar semanas anteriores, inclusive se o modo ou a unidade mudou. Indicar a última semana abaixo da meta no histórico, sem gerar pendência atrasada em Hoje ou Ativos.

## 4. Registrar, corrigir e desfazer

1. Registrar por padrão na data atual da conta. Exibir a data escolhida, a semana e uma prévia do novo saldo. Se a tela atravessar meia-noite, pedir confirmação da data. Se atravessar o domingo, exibir também a semana de destino e oferecer mudar para hoje.
2. Em dias distintos, marcar define o estado da data. Repetir “marcado” é idempotente. Desmarcar outra data exige abri-la. Em sessões, uma ação aceita adiciona uma sessão. Desabilitar o botão durante a gravação e não interpretar um duplo toque como duas intenções. Permitir corrigir o número inteiro de sessões do dia.
3. Em quantidade e duração, oferecer **Adicionar**, **Adicionar o que falta** e **Corrigir total do dia**. Corrigir o subtotal da data, sem redistribuir valores entre dias. Exibir o antes e o depois tanto do dia quanto da semana. Exigir confirmação ao zerar, perder o cumprimento ou alterar o resultado de semana fechada.
4. Oferecer **Desfazer** durante seis segundos e estorno individual pelo histórico. Reverter só a contribuição selecionada uma vez. Impedir saldo negativo na data, inclusive após outra correção. Preservar as demais contribuições. Em dias distintos, avisar se outra alteração já substituiu o estado.
5. Para datas passadas, exigir **Editar este dia** e respeitar os 30 dias da [D16](DECISIONS.md#d16-editar-dias-passados). Hoje menos 30 é editável, menos 31 e amanhã ficam bloqueados. A janela vale para cada data, mesmo quando parte da semana está bloqueada. Recalcular a semana original sem alterar a atual.

**Exemplo de correção.** Estudar 90 min na terça, 60 na quinta e 100 no sábado soma 250/240. Corrigir terça para 70 reduz a semana para 230/240. Se ainda aberta, faltam 10 min. Se encerrada, o resultado passa para abaixo da meta. O domingo seguinte mantém seu próprio saldo.

## 5. Pausas, dispensas e lembretes

- **Pausar ou encerrar** mostra quais semanas serão parciais e o saldo preservado. Impedir acréscimos em dias pausados ou fora da vigência. Retomar na mesma semana recupera os registros anteriores. Retomar depois começa na semana correspondente, sem recriar metas vencidas.
- **Dispensar esta semana** exige confirmação com o intervalo, conserva parciais e suspende lançamentos até desfazer. Oferecer a ação enquanto a semana estiver aberta e abaixo da meta. Permitir desfazer pelo histórico enquanto o sábado estiver na janela de edição, com confirmação para semana encerrada. Restaurar a situação derivada das pausas e registros atuais.
- **Sem adiar nem registrar falta diária.** A pessoa escolhe os dias livremente. Uma semana completa abaixo da meta já conta como não cumprida ao fechar. Não há recuperação automática para a semana seguinte.
- **Notificações.** Aproveitar as preferências e horários existentes. No resumo da manhã, separar “2 metas semanais em andamento” das obrigações diárias. No lembrete habitual, incluir a pendência semanal apenas no sábado ou quando os dias distintos restantes forem exatamente os necessários. Omitir metas cumpridas, pausadas, dispensadas ou encerradas dos dois avisos. Pular o lembrete semanal se já marcou hoje no modo por dias ou se a meta for inviável. Não enviar aviso adicional por reabertura.
- Exibir apenas a contagem semanal, mesmo com os títulos habilitados. Uma meta inviável ainda entra no resumo se aceitar registros hoje, mas fica fora do lembrete. Usar apenas dados sincronizados no servidor. Verificar que o texto e a navegação funcionam no cliente que receberá o aviso.

## 6. Contagens e mapa

Manter separados os resultados diários e semanais. Uma meta flexível não gera sete ocorrências diárias nem uma conclusão artificial no sábado.

| Superfície                            | Comportamento proposto                                                                                                                                                             |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hoje, prazos e atrasos                | Manter a fração diária. Mostrar à parte quantas metas semanais ativas foram atingidas, discriminando as parciais.                                                                  |
| Mapa, dia perfeito e sequência diária | Preservar a intensidade e os limiares atuais. Se houver apenas atividade semanal, o dia continua sem previsão diária. Mostrar o valor daquele dia no detalhe e no texto acessível. |
| Filtro de uma rotina semanal          | Identificar a visualização como **Dias com registro**. Destacar datas com saldo positivo e mostrar o subtotal. Não atribuir nota, falha ou dia perfeito.                           |
| Resultado semanal                     | No detalhe, mostrar semanas cumpridas sobre semanas completas encerradas elegíveis. Sem amostra, exibir “Sem semanas avaliadas”. Uma semana parcial ou dispensada é neutra.        |
| Insights                              | Preservar as métricas diárias. Reservar gráficos, comparações e revisão semanal para o P4. Não criar uma sequência semanal nesta entrega.                                          |

Exemplo com quatro de cinco obrigações diárias concluídas e treino em 2/3 dias. Marcar o terceiro treino cumpre a semana. Hoje continua 4/5, o mapa permanece em 80% e a sequência diária permanece intacta. Concluir a quinta obrigação diária ativa o dia perfeito. Em quatro semanas, duas cumpridas, uma abaixo e uma dispensada resultam em 2/3, sem média dos percentuais de progresso.

## 7. Histórico, concorrência e compatibilidade

- Identificar cada semana por conta, rotina e domingo local. Guardar versão da regra, data atribuída, instante de registro e identificador de cada operação. Separar o total semanal das conclusões diárias. Preservar datas históricas em mudanças de fuso. O novo fuso define hoje para as próximas ações.
- As regras em `packages/core` e os formatos em `packages/contracts` reutilizam a precisão de quantidade e duração do P2. As operações semanais têm histórico próprio.
- Dois aparelhos marcando a mesma terça produzem um dia. Duas sessões deliberadas ou dois acréscimos independentes somam, qualquer que seja a ordem de chegada. Reenviar o mesmo identificador após perda da resposta mantém o resultado. Uma alteração de estado concorrente, correção ou estorno incompatível exige revisão do valor confirmado e da intenção local.
- Funcionar offline no Android após sincronização compatível. Mostrar saldo projetado, pendência e rejeição. Preservar a fila ao reiniciar ou reconstruir o espelho. Se houver mudança de regra, pausa ou dispensa concorrente, manter a intenção para revisão, sem mover a data. Isolar contas e proteger a ordem manual.
- Manter protocolo 1, migrações aditivas em D1 e SQLite e negociação explícita de capacidade para leitura e escrita. Clientes antigos não devem exibir checkbox, perder dados ou bloquear a sincronização das demais rotinas. API antiga deve recusar as novas operações sem dar recibo falso. Em reversão, preservar um servidor capaz de proteger as semanas já gravadas.
- Consultar por intervalo, inclusive os dias de borda necessários para fechar semanas. Testar paginação, limites do D1 e custo de consultas. Evitar uma chamada por hábito ou por dia. Seguir a [ordem de publicação](DEPLOYMENT.md#deploy-do-dia-a-dia) somente após autorização.

## 8. Entregas e critérios de saída

| Etapa                             | Entrega                                                                                           | Critério de saída                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 1. Regras e contratos (concluída) | Calendário, modos, validação, vigência, contagem e testes de domínio.                             | Exemplos deste plano reproduzíveis no core sem alterar os resultados diários existentes.    |
| 2. Persistência e API             | Migração aditiva, histórico por conta, operações idempotentes, leitura semanal e compatibilidade. | Concorrência, isolamento, versões mistas e limites do D1 validados.                         |
| 3. Android offline                | Espelho, fila, projeção, sincronização e revisão de conflitos.                                    | Reinício, troca de conta, virada de domingo e reconexão sem perda ou duplicação.            |
| 4. Interfaces                     | Criação, edição, Hoje, Ativos, detalhe, histórico e filtro do mapa nos dois clientes.             | Fluxos completos nos dois temas, teclado, TalkBack e fonte ampliada.                        |
| 5. Integração e publicação        | Lembretes, contagens, migração, restauração, reversão e testes em aparelho.                       | Matriz validada, evidências registradas e publicação autorizada com API antes dos clientes. |

## Etapa 1 implementada

O domínio semanal está isolado das ocorrências diárias. Os [contratos](../packages/contracts/src/weekly-goal.ts) ainda não participam das uniões de mutações do protocolo 1 ou do P2. Não há gravação no banco, criação de conclusões diárias ou mudança na agenda existente.

- [Calendário e versões](../packages/core/src/weekly-period.ts). Usar a data local da conta. A primeira versão vale desde o domingo da semana de início, mas só são acionáveis as datas dentro da vigência e fora de pausas. A próxima regra pode substituir uma versão futura intacta. Informar a `applyWeeklyGoalEdit` os domingos já movimentados, inclusive após estorno, para proteger o histórico se o fuso mudar. O incremento rápido pode variar por versão sem trocar a unidade ou recalcular o histórico.
- [Operações](../packages/core/src/weekly-progress.ts). Entregar a `weeklyProgress` e `applyWeeklyProgress` os lançamentos de uma conta, rotina e semana, em ordem de aceitação. Cada operação aceita aumenta a revisão semanal. A data atribuída determina a qual dos sete subtotais pertence o valor. A ordem de sincronização não determina o dia do cumprimento.
- [Resumo e taxa](../packages/core/src/weekly-summary.ts). `weeklySummary` calcula o saldo, a primeira data de cumprimento, os dias disponíveis, a viabilidade e a elegibilidade para lembrete. `weeklyRate` usa um resultado por rotina e domingo, filtrado pelo sábado de fechamento. Retorna taxa nula sem amostra. Nenhuma dessas funções envia notificações.

| Operação         | Regra na etapa 1                                                                                                          |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `weekly.set`     | Validar versão esperada, vigência e proteção dos domingos já registrados.                                                 |
| `weekly.mark`    | Definir o estado da data. Uma repetição sem mudança não gera crédito. Alterações em outro dia não impedem marcar.         |
| `weekly.add`     | Somar uma sessão, minutos inteiros ou milésimos da unidade. Incrementos com identificadores diferentes são independentes. |
| `weekly.correct` | Conferir a revisão da semana e o subtotal anterior da data. Preservar os demais dias.                                     |
| `weekly.reverse` | Inverter uma única vez a diferença original na mesma data. Recusar saldo negativo e estorno de marcação substituída.      |
| `weekly.excuse`  | Dispensar durante a semana em dia ativo, antes de atingir a meta. Desfazer até 30 dias após o sábado. Preservar o saldo.  |

A prévia de uma operação aceita informa quais confirmações a interface precisará pedir. Isso inclui outra sessão na mesma data, correção para zero, reabertura, alteração de resultado fechado e dispensa. O desbloqueio de uma data passada continua separado dessas confirmações.

## Etapa 2 implementada

A [API semanal](ARCHITECTURE.md#metas-semanais) salva rotinas, versões e lançamentos por conta. A validação local cobre reenvios concorrentes, conflitos de revisão, paginação na virada do ano, isolamento entre contas e compatibilidade com o fluxo diário. O espelho SQLite aceita páginas e permite consultar semanas. A integração ao motor ocorre na etapa seguinte.

## Etapa 3 implementada

No Android, a [fila semanal](ARCHITECTURE.md#fila-semanal-no-android) mantém as alterações disponíveis offline após uma sincronização compatível. **Sincronização** mostra pendências e conflitos por rotina. Antes de reaplicar uma correção, conferir o saldo daquele dia. Uma semana encerrada continua com as datas originais. Se a alteração perdeu a validade, o usuário pode descartá-la e manter o que já foi confirmado.

Os testes isolados cobrem reinício, troca de conta, virada de domingo, perda da resposta, paginação interrompida, API anterior e mudança de saldo durante a revisão. A validação em aparelho continua nos [testes manuais](MANUAL-CHECKS.md#2340-fila-semanal-no-android).

## Etapa 4 implementada

Na web e no Android, abra **Novo hábito → Rotina → Meta semanal flexível**. Escolha o que contar e confira a prévia. Ao trocar entre uma agenda fixa e uma semanal, crie outra rotina e encerre a anterior separadamente para preservar os registros.

Em **Hoje** e **Hábitos → Ativos**, use a ação rápida para registrar ou toque no nome para abrir a semana. O detalhe permite consultar semanas, corrigir o subtotal de uma data, estornar lançamentos e dispensar uma semana. A ordem das rotinas semanais pode ser alterada em Ativos. Em **Histórico**, mover entre Geral e Arquivados não altera a vigência nem os resultados.

No mapa, selecione uma rotina semanal para ver **Dias com registro**. A [apresentação](../DESIGN.md#metas-semanais) distingue o subtotal por dia da intensidade diária. As [verificações em aparelho](MANUAL-CHECKS.md#2350-metas-semanais) continuam pendentes.

## Etapa 5 · Integração local

A 2.36.0 usa os [avisos existentes](ARCHITECTURE.md) com a contagem semanal separada. O Android volta à data atual ao abrir o aviso, inclusive com outra data selecionada no mapa.

- [Cron com transporte simulado](../apps/api/test/digest.test.ts) cobre isolamento entre contas, envio simultâneo, privacidade, dispensa, reabertura e avisos sem hábitos diários.
- [API](../apps/api/test/weekly-sync.test.ts) e [core](../packages/core/src/weekly-integration.test.ts) cobrem concorrência, fusos, contagens independentes e pausas. A [fila Android](../apps/mobile/src/data/sync/goal-sync.test.ts) preservou lançamentos diários e semanais após resposta perdida, reinício e reconstrução do espelho.
- [Ensaio automatizado](../apps/api/test/weekly-restore.test.ts) cobre a migração 0017 sobre dados P2, recibos, cursores e reenvio. Em dois D1 temporários, o Wrangler aplicou as 18 migrações e restaurou a exportação sintética preparada por `restore-prepare.ts`. A sequência e os registros semanais foram preservados. `quick_check` retornou `ok` e `foreign_key_check` não encontrou violações.
- A reversão foi simulada com cliente antigo e indisponibilidade da API semanal. Em caso de recuo, manter a migração aditiva e a fila pendente até a API compatível retornar. Não houve implantação de uma versão antiga.

## Matriz mínima de aceite

Os testes de [contratos](../packages/contracts/src/weekly-goal.test.ts), [calendário](../packages/core/src/weekly-period.test.ts), [operações](../packages/core/src/weekly-progress.test.ts) e [resumo](../packages/core/src/weekly-summary.test.ts) cobrem o domínio em memória. Os itens marcados têm cobertura automatizada ou ensaio isolado. O [roteiro manual](MANUAL-CHECKS.md#2360-avisos-semanais) continua aberto.

- [x] Atualizar conta com tarefas e rotinas P2 sem alterar ordem, históricos, agenda, totais ou fila.
- [x] Marcar terça duas vezes em aparelhos diferentes e obter um dia. Registrar duas sessões intencionais no mesmo dia e obter duas. Repetir a entrega da segunda operação e continuar com duas.
- [x] Somar 2,5 + 4 + 8,5 km. Bloquear valores negativos, unidade vazia, excesso de precisão e incremento inválido.
- [x] Reproduzir o exemplo de 250/240 e 230/240. Desfazer a correção e verificar que o restante dos registros permanece.
- [x] Testar sábado e domingo em fusos distintos, mudança de horário local, virada de mês e ano, registro offline e envio tardio.
- [x] Iniciar na sexta com meta de três dias. Mostrar semana parcial, sem falha. Repetir com término no sábado e início no domingo para validar a semana completa.
- [x] Pausar, retomar, dispensar e desfazer com saldo parcial. Confirmar que não surge atraso e que uma semana encerrada não transfere saldo.
- [x] Agendar mudança de modo ou unidade para domingo. Preservar a regra anterior ao corrigir sábado. Testar datas de 30 e 31 dias atrás e futura.
- [x] Conferir o exemplo de 4/5 diários e 3/3 semanais, um dia só com registro semanal, filtro individual e relatório sem semanas elegíveis.
- [x] Simular perda da resposta, operação concorrente, servidor antigo, cliente antigo, troca de conta e restauração com fila pendente.
- [x] Verificar lembrete de último dia possível, privacidade, reabertura e ausência de duplicação com envio simulado.
- [ ] Confirmar a entrega real e a abertura pelo Android e pela web.
- [ ] Validar tela estreita, teclado, TalkBack, ambos os temas, fonte ampliada, movimento reduzido e foco após Desfazer.
