# P2 · Metas quantitativas por ocorrência

**Etapas 1 a 4 implementadas.** A [persistência e a API](ARCHITECTURE.md#metas-quantitativas) e a [fila offline do Android](ARCHITECTURE.md#fila-de-metas-no-android) estão implementadas. A 2.32.0 acrescenta as interfaces de criação e registro. A etapa 5 do [roadmap](ROADMAP.md) inclui a integração local e a correção de repetição de lançamentos na web na 2.32.1. A validação em Android físico e a publicação estão pendentes.

## Objetivo e limites

O usuário poderá registrar o que já fez, saber quanto falta e corrigir lançamentos sem perder o histórico. A **agenda** determina quando há uma ocorrência. O **acompanhamento** determina quando ela está concluída.

| Exemplo                | Acompanhamento | Ação rápida         | Quando conta como concluído |
| ---------------------- | -------------- | ------------------- | --------------------------- |
| Meditar                | Binário        | Marcar ou desmarcar | Ao marcar                   |
| Ler 20 páginas         | Quantidade     | +5 páginas          | Ao chegar a 20 páginas      |
| Beber 2.000 ml de água | Quantidade     | +250 ml             | Ao chegar a 2.000 ml        |
| Estudar 1 hora         | Duração        | +15 min             | Ao chegar a 60 min          |

Cada ocorrência começa em zero e mantém seu próprio histórico. O excedente não passa para a próxima. Uma rotina de segunda e quinta tem duas metas independentes. Distribuir uma única meta entre os dias da semana pertence ao P3.

O P2 mantém os Insights atuais. Gráficos de valores e médias ficam no P4. Cronômetro, sensores, conversões automáticas de unidades, widgets e registro pela notificação ficam fora desta entrega.

## Decisões funcionais

| Questão                 | Regra                                                                                                                            | Consequência                                                                                   |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Quais itens entram?     | Rotinas recorrentes de todas as frequências atuais. A agenda real define a elegibilidade, independentemente da categoria visual. | Tarefas de data única, com prazo e reaproveitadas continuam binárias.                          |
| Como contar o parcial?  | Só concluir ao atingir a meta.                                                                                                   | 19 de 20 páginas avançam a barra da linha e valem zero conclusões no mapa.                     |
| Como tratar excedentes? | Guardar o total real e limitar a barra a 100%.                                                                                   | 25 de 20 páginas rendem uma única conclusão.                                                   |
| Qual precisão aceitar?  | Até três casas decimais em quantidade e minutos inteiros em duração.                                                             | Permite 2,5 km sem exigir segundos ou cronômetro.                                              |
| Quando alterar a meta?  | Hoje se a ocorrência estiver intacta, ou a partir da próxima.                                                                    | Preserva a regra vigente quando o usuário começou a registrar.                                 |
| Como corrigir?          | Lançamentos identificados e reversíveis.                                                                                         | Dois aparelhos podem somar independentemente. Substituir um total desatualizado exige revisão. |

## Criar e editar

1. Em **Rotina**, mostrar **Acompanhamento** após a frequência, inicialmente em **Concluído ou não**. Manter o atalho do primeiro hábito e permitir personalizar antes de salvar. Hábitos existentes continuam binários sem configuração.
2. Em **Quantidade**, pedir meta e unidade. Sugerir páginas, ml, km e repetições e oferecer unidade personalizada. Remover espaços externos e rejeitar unidade vazia. A unidade é um rótulo estável. Não converter ml em litros automaticamente.
3. Em **Duração**, aceitar horas e minutos e mostrar a equivalência no resumo. Uma hora e meia equivale a 90 minutos. Quando combinado com horas, o campo de minutos aceita de 0 a 59.
4. Sugerir um incremento editável de 1 unidade ou 15 minutos, limitado à meta. Aceitar passo menor ou igual à meta mesmo sem divisão exata. Mostrar na prévia, por exemplo, **20 páginas por ocorrência · +5 por toque**.
5. Validar no formulário e no servidor. Meta, incremento e acréscimo manual precisam ser positivos e finitos. Aceitar vírgula decimal em pt-BR. Rejeitar entradas ambíguas e precisão excedente sem arredondamento silencioso. Usar representação exata para somar e comparar. Respeitar os limites descritos na etapa 1.
6. Preservar os campos ao trocar de modo no rascunho. Salvar somente o modo escolhido. Abrir a seção do primeiro erro e focar o campo. Incluir os novos campos na confirmação de descarte.

### Preservação histórica

- Versionar tipo, meta e unidade por data de vigência. Alterar o incremento rápido não afeta resultados. Mostrar valor anterior, novo valor e primeira ocorrência afetada.
- Se já houve lançamento, conclusão, falta ou dispensa, manter essa ocorrência na regra original, mesmo que o saldo tenha voltado a zero. Uma recuperação em aberto também mantém a regra original. Sem próxima ocorrência, explicar o impedimento antes de salvar.
- Trocar unidade ou tipo inicia uma nova série de valores. Preservar os totais anteriores em suas unidades. Uma conclusão binária antiga continua binária, sem valores inventados.
- Não oferecer recálculo retroativo de metas no P2. Se uma correção da recorrência deslocaria registros, mostrar as datas afetadas e impedir a alteração incompatível até resolver o conflito.
- Mover entre Geral e Arquivados preserva o progresso. Exclusão e restauração seguem o ciclo de vida atual, incluindo os lançamentos e as versões da meta.

## Registrar em Hoje e no detalhe

Exemplo de uma linha em andamento e da ação aberta ao tocar no progresso.

```text
Beber água                       1.250 / 2.000 ml
██████████░░░░░░                 Faltam 750 ml
                                     [ +250 ml ]

Registrar progresso · 16 de dezembro
[ Adicionar ] [ Corrigir total ]
Valor em ml   [ 250 ]
Novo total    1.500 / 2.000 ml
[ Cancelar ]  [ Registrar ]
```

- **Binário** mantém o checkbox. Nos demais modos, tocar na linha abre o registro. O atalho soma uma vez sem abrir o formulário. Consultar o detalhe, o menu ou a descrição não registra progresso.
- **Adicionar** soma ao total. **Corrigir total** define o valor final, inclusive zero, com prévia do ajuste. Impedir saldo negativo e confirmar ao zerar ou perder a conclusão. Um passo de 250 ml em 1.900 ml registra 2.150 ml. Oferecer **Adicionar o que falta** para registrar exatamente 100 ml.
- **Ao atingir a meta**, mostrar a conclusão, preservar a posição e ocultar o incremento rápido. O detalhe continua aceitando excedentes. Não criar outra conclusão nem repetir a celebração ao superar uma meta já cumprida.
- **Desfazer** por seis segundos reverte só o último lançamento do usuário. Depois, o histórico permite estornar um lançamento específico dentro da janela de edição. Preservar as outras contribuições. Se a soma cair abaixo da meta, reabrir a ocorrência quando ainda acionável.
- **Histórico de valores** no detalhe da rotina, acessível também pelo dia, com data da ocorrência, meta vigente, total, horário e valor de cada lançamento, correção e estorno. Distinguir horário do registro da data à qual foi atribuído. Identificar alterações aguardando sincronização ou rejeitadas.
- **Acessibilidade**. Exibir nome, data, total, meta, unidade e situação em texto. Usar rótulos como “Adicionar 250 ml a Beber água”. Anunciar o resultado uma vez sem roubar foco. Seguir o [guia de design](../DESIGN.md) nos dois temas.

## Estados e impacto nas métricas

A barra da rotina mostra a fração realizada até 100%. Comparar o total exato com a meta antes de formatar. Se o arredondamento sugerir 100% antes da conclusão, mostrar o saldo que falta.

| Estado                      | Hoje e Ativos                                                                    | Concluídas / previstas na data devida   |
| --------------------------- | -------------------------------------------------------------------------------- | --------------------------------------- |
| Sem registro ou saldo zero  | Oferecer o primeiro incremento                                                   | 0/1                                     |
| Parcial                     | Mostrar total e quanto falta                                                     | 0/1                                     |
| Atingida ou superada no dia | Mostrar total real e permitir correção                                           | 1/1                                     |
| Dispensada                  | Preservar lançamentos para consulta, bloquear acréscimos até desfazer a dispensa | Fora da taxa                            |
| Falta registrada            | Preservar parcial e justificativa opcional até reabrir                           | 0/1                                     |
| Sem previsão ou em pausa    | Sem cobrança. Preservar conclusões anteriores                                    | Fora da taxa quando não houve conclusão |
| Futura                      | Prévia somente para leitura                                                      | Fora dos resultados apurados            |

**Exemplo de contagem.** Com quatro de cinco rotinas concluídas e leitura em 19 de 20 páginas, Hoje mostra 4/5. O mapa marca 80% e mantém a sequência. Mais uma página leva o dia a 100% e ativa a marca de dia perfeito. Desfazer volta a 80%. Se a leitura for a única rotina, 19 páginas ainda representam 0/1.

Aplicar a mesma definição de conclusão à faixa semanal, ao mapa, às sequências e aos Insights. Manter as janelas e filtros atuais. Nunca somar grandezas diferentes. Uma correção recalcula as datas afetadas e os indicadores derivados.

Manter a elegibilidade para lembretes enquanto houver saldo pendente e a agenda permitir. Interromper os próximos lembretes ao concluir. Reabrir respeita o próximo horário configurado, sem disparo imediato. O modo privado omite valores e nomes. O servidor só conhece o progresso sincronizado.

## Datas, exceções e recuperações

Usar o fuso da conta e a [janela de edição](ARCHITECTURE.md#janela-de-escrita-e-dias-passados). Para alterar um dia passado nos últimos 30 dias, exigir **Editar este dia**. Dias anteriores e a prévia futura ficam bloqueados. Se o formulário atravessar a meia-noite, mostrar a data de destino e pedir confirmação antes de gravar. Sincronizar depois preserva a data escolhida.

| Evento                                                   | Resultado esperado                                                                                                                                                                                                                                             |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Virada do dia                                            | Manter o parcial na ocorrência original. A próxima começa zerada. Oferecer recuperação apenas se a ocorrência ainda for acionável pelas [regras de atraso](ARCHITECTURE.md#atrasados).                                                                         |
| Recuperação em Hoje ou Ativos                            | Mostrar data devida, saldo e meta original. Somar na mesma ocorrência. Ao atingir a meta, manter a falha na data devida e registrar uma recuperação na data da conclusão. Separá-la da meta de Hoje e incluí-la no mapa e nos Insights conforme a regra atual. |
| Fim da janela de atraso ou chegada da próxima ocorrência | Encerrar a cobrança anterior e preservar a consulta. Corrigir o passado continua sujeito à janela de edição.                                                                                                                                                   |
| Adiamento                                                | Mover cobrança e previsão para a data efetiva, mantendo identidade, meta e lançamentos. Respeitar limites e colisões da agenda. Desfazer restaura a data anterior sem duplicar valores.                                                                        |
| Pausa ou término                                         | Mostrar quais pendências deixam de ser cobradas e conservar os lançamentos. Retomar não reabre atrasos encerrados.                                                                                                                                             |
| Dispensa ou falta com parcial                            | Confirmar que o valor ficará guardado. Desfazer a exceção recupera o saldo. Exigir correção abaixo da meta antes de aplicar uma exceção a uma conclusão.                                                                                                       |
| Edição retroativa                                        | Usar a meta vigente na ocorrência. Se a edição antecipar uma conclusão recuperada, mostrar a mudança de data e exigir confirmação. Preservar os lançamentos posteriores como excedentes e remover a recuperação duplicada.                                     |

**Exemplo.** Ler 20 páginas às segundas e quintas. Após 12 páginas na segunda, a recuperação de terça oferece as 8 restantes. Ao registrá-las, segunda continua com 0/1 e terça ganha uma recuperação separada. Na quinta, a linha começa em 0/20.

## Funcionamento offline e compatibilidade

No Android, refletir o lançamento imediatamente no [espelho e na fila local](ARCHITECTURE.md#sincronização-offline-mobile). Preservar operações pendentes após reinício e reconstrução do espelho. Na web, manter o rascunho em caso de erro e oferecer nova tentativa com a mesma identificação.

- **Identidade.** Vincular cada lançamento à conta autenticada, rotina, ocorrência de origem, data atribuída e versão da meta. O servidor verifica escopo, elegibilidade, unidade e valor. Um reenvio conserva o identificador. Dois toques intencionais geram identificadores distintos.
- **Soma concorrente.** Partindo de 1.500 ml, dois aparelhos adicionam 250 ml cada. Em qualquer ordem, o resultado é 2.000 ml e uma conclusão. Atualizar total e conclusão juntos. Para registros em dias diferentes, usar a primeira data em que a soma por data atribuída alcançou a meta, independentemente da ordem de chegada.
- **Correção concorrente.** Uma correção de 1.500 para 1.000 ml encontra 1.750 ml no servidor. Mostrar o total atualizado e o total pretendido. Permitir confirmar sobre a nova base ou descartar. Não substituir automaticamente o acréscimo de outro aparelho.
- **Estorno.** Referenciar o lançamento original e inverter seu efeito uma única vez. Recusar saldo negativo e explicar quais correções precisam ser revistas. Se houver conflito, manter o valor confirmado visível junto da intenção pendente.
- **Mudança de contexto.** Se uma alteração de unidade, agenda, exceção ou exclusão tornar o registro inválido, preservar a intenção para revisão ou descarte. Nunca redirecionar o valor para outra data ou unidade automaticamente.
- **Versões mistas.** Manter o protocolo 1 com extensões aditivas, capacidade explícita da API e novos tipos de mutação. API antiga deve bloquear a funcionalidade sem confirmar gravação. Impedir que uma marcação binária antiga altere uma ocorrência quantitativa. Continuar processando operações binárias válidas. Antes de habilitar o recurso, garantir que clientes antigos não exibam uma ação enganosa nem apaguem valores ao editar.

## Etapa 1 implementada

- Os contratos de [metas](../packages/contracts/src/goal.ts) e [lançamentos](../packages/contracts/src/goal-progress.ts) usam inteiros seguros até 9.007.199.254.740.991 em milésimos ou minutos. A unidade aceita de 1 a 40 caracteres após remover espaços externos. O campo de quantidade aceita vírgula decimal sem separador de milhar.
- As [regras de vigência](../packages/core/src/goal.ts) consultam a data de origem mesmo após adiamento. Sem versão aplicável, o acompanhamento é binário. A edição confere a última versão conhecida e a data da prévia. O chamador deve informar todas as origens já movimentadas, inclusive as de saldo zerado.
- As [regras de progresso](../packages/core/src/goal-progress.ts) recebem lançamentos já validados de uma única conta e ocorrência. A correção exige a revisão atual (número de lançamentos aceitos) e o saldo até a data corrigida. O ajuste fica registrado como diferença fixa. Estornar inverte essa diferença na mesma data. Saldos negativos ou acima do limite em qualquer dia impedem a operação.
- A projeção agrega por data atribuída. Se o saldo cair abaixo da meta, a conclusão é removida até voltar a atingi-la. O resultado traz uma única data de conclusão, persistida junto ao lançamento.
- As operações `goal.set`, `progress.add`, `progress.correct` e `progress.reverse` usam uma extensão separada da união de mutações do lote geral.

## Sequência de implementação

| Etapa                                     | Entrega                                                                              | Critério de saída                                                                                                            |
| ----------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| 1. Regras e contratos (concluída)         | Escopo, limites numéricos, compatibilidade e regras de data no core e nos contratos. | Testes de precisão, vigência, conclusão, estorno e recuperação passam com exemplos comuns às plataformas.                    |
| 2. Persistência e API (concluída)         | Migrações aditivas D1 e SQLite, operações por conta, histórico e sincronização.      | Reenvios e concorrência produzem um único resultado dentro dos limites do D1. Dados antigos continuam legíveis.              |
| 3. Android offline (concluída)            | Fila, espelho, indicadores de pendência e resolução de conflitos.                    | Reiniciar offline, reconectar e reconstruir o espelho preserva cada lançamento uma vez.                                      |
| 4. Interfaces (implementada)              | Criação, edição, Hoje, Ativos e detalhe na web e no Android.                         | Fluxos completos com teclado e TalkBack, nos dois temas e com fonte ampliada.                                                |
| 5. Integração e publicação (em validação) | Conferir indicadores, lembretes, versões mistas e restauração isolada.               | Validar em aparelho e testar reversão sem perda de lançamentos. Publicar API compatível antes dos clientes após autorização. |

## Matriz mínima de aceite

Os itens marcados foram verificados em ambiente local. A [API de teste](../apps/api/test/goal-sync.test.ts) cobre operações e versões mistas. Os testes de [indicadores](../apps/api/test/goal-metrics.test.ts) e [notificações](../apps/api/test/digest.test.ts) usam dados sintéticos e transporte simulado. Os [testes de sincronização Android](../apps/mobile/src/data/sync/goal-sync.test.ts) usam filas SQLite independentes. A restauração foi ensaiada em duas instâncias locais de D1, com comparação de contagens, histórico, lançamentos, conclusões e sequências.

No Chromium, o fluxo de conclusão e Desfazer foi verificado por teclado e ponteiro com dados simulados em 360 px no tema claro e 1440 px no escuro, com movimento reduzido. Com o navegador em Tóquio e a conta em São Paulo, a virada da data da conta exigiu confirmação antes de gravar no dia selecionado. Ainda é preciso executar os [testes em aparelho](MANUAL-CHECKS.md#2321-integração-de-metas).

- [x] Atualizar uma conta existente sem mudar conclusões, ordem manual, tarefas ou operações binárias na fila.
- [x] Atingir 0,3 km com 0,1 + 0,2. Recusar meta zero, incremento negativo, unidade vazia, precisão excedente e valor acima do limite.
- [x] Somar 45 + 15 + 10 minutos e mostrar 70/60 com uma conclusão. Corrigir para 50 e reabrir a rotina.
- [x] Reproduzir a passagem de 19 para 20 páginas e Desfazer, incluindo foco, sequência e dia perfeito.
- [x] Alterar de 20 para 30 páginas com parcial existente. Conferir a meta anterior, a próxima e a troca posterior de unidade ou modo.
- [x] Adiar e desfazer, dispensar e reabrir, registrar falta, pausar e encerrar sem perder parciais ou recriar cobranças.
- [x] Recuperar em outro dia, corrigir no dia original e verificar que existe uma única conclusão.
- [x] Validar meia-noite no fuso da conta, dispositivo em outro fuso e bloqueios de amanhã e de 31 dias atrás. Permitir edição confirmada há 30 dias.
- [x] Reenviar após falha de rede, sincronizar duas filas de aparelhos simulados em ordens opostas e resolver uma correção concorrente sem perda silenciosa.
- [x] Conferir versões antigas da API e dos clientes, isolamento entre contas, reinício offline e restauração com fila pendente.
- [x] Verificar lembretes após conclusão, reabertura e privacidade com transporte simulado.
- [ ] Verificar a leitura do progresso e dos erros com TalkBack, movimento reduzido e notificações no aparelho.
