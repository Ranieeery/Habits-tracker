# Auditoria de interface · Habits 2.21.2

13 de dezembro de 2026 · Referência `03f9b51` · [DESIGN.md](../DESIGN.md)

**Em Hoje, a pessoa deve conseguir marcar a primeira pendência assim que abre a tela.** No navegador estreito, a área visível termina na legenda do mapa. No desktop, compromissos e ações disputam os mesmos 320 px enquanto há espaço livre à esquerda. A maior oportunidade é redistribuir o conteúdo que o produto já tem.

## Evidências e limites

Usei a build web local em Chromium com respostas simuladas, data de 13/12/2026 e fuso de São Paulo. O cenário inclui seis rotinas, três concluídas, um nome longo, uma descrição, uma tarefa com prazo, outra para amanhã e uma concluída no Histórico. Os dados servem para avaliar a apresentação. As métricas simuladas não validam a sincronização nem os cálculos da API.

| Área           | O que foi verificado                                                                                                                                                                              |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web            | Hoje em larguras de 320, 390, 1.024, 1.366, 1.440 e 1.920 px. Navegação na grade por teclado, redimensionamento, movimento reduzido, criação, menu, Ativos, Histórico, busca, Insights e Ajustes. |
| Android nativo | Revisão de componentes, estados, tokens e regras compartilhadas. Sem dispositivo conectado. Permanecem em aberto TalkBack, teclado virtual, fonte ampliada, háptica e uso com uma mão.            |

As capturas abaixo são do navegador. A primeira mostra a página inteira, inclusive o trecho abaixo dos 900 px iniciais.

![Hoje no desktop com espaço abaixo do mapa e Próximos no final do painel direito](images/auditoria-2.21.2/desktop.png)

| Hoje na web estreita                                                                     | Criação de rotina                                                                                            |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| ![A tela inicial termina antes da primeira pendência](images/auditoria-2.21.2/today.png) | ![A descrição ocupa espaço antes da frequência e o sábado quebra de linha](images/auditoria-2.21.2/form.png) |

## Conformidade com o design

**Preservar.** Tema escuro, escala roxa, Bricolage Grotesque nos títulos e números, Inter na web, fonte do sistema no Android e um único mapa em destaque. A legenda, a prévia tracejada, o anel de hoje e os rótulos acessíveis dão contexto à cor. Na web, seta para a esquerda levou de 13/12 a 06/12, Enter abriu o dia e apareceu “Voltar para hoje”. A linha clicável inclui o nome e tem mínimo de 44 px, embora o quadrado meça 28 px.

**Corrigir primeiro.** As razões abaixo usam luminância relativa dos tokens sobre fundos sólidos. Não representam uma certificação AA da aplicação inteira.

| Evidência                                                                                                                       | Diagnóstico e critério de aceite                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [button.tsx:15](../apps/web/src/components/ui/button.tsx#L15) · [tokens.ts:25](../packages/design-tokens/src/tokens.ts#L25)     | Em Insights, “4 semanas” selecionado tem texto branco de 14 px. O contraste cai de 4,69:1 para **3,65:1** no hover. Ajustar a combinação de tokens e testar pelo menos 4,5:1 em repouso e hover.                                                                              |
| [checkbox.tsx:17](../apps/web/src/components/ui/checkbox.tsx#L17) · [input.tsx:11](../apps/web/src/components/ui/input.tsx#L11) | A borda forte tem **1,77:1** contra o painel e **1,88:1** contra o fundo. Onde ela identifica o controle vazio, buscar 3:1. Separar o contorno funcional dos divisores decorativos para evitar clarear toda a tela.                                                           |
| [heatmap-grid.tsx:119–146](../apps/web/src/features/heatmap/heatmap-grid.tsx#L119)                                              | Ao reduzir de 1.440 para 390 px, a célula de hoje ficou em x = 1.492 px. Ao recarregar em 390 px, ficou em x = 234 px. Recalcular a posição quando a largura ou o tamanho das células mudar. Manter o dia selecionado visível sem roubar foco ou desfazer uma rolagem manual. |

**Revisar a especificação.** O [princípio de cor](../DESIGN.md#princípios) reserva verde para conclusão. A [regra do cartão](../DESIGN.md#componentes-e-estados) pede verde para “Hoje”, inclusive em itens pendentes. O [cartão web](../apps/web/src/features/habits/habit-card.tsx#L67) segue a segunda regra. Recomendo um selo neutro para a data e verde para a conclusão. Alinhar o documento e as duas plataformas quando essa decisão for aprovada.

## 1. Hoje e a distribuição da informação

Na [página web](../apps/web/src/features/heatmap/heatmap-page.tsx#L174), os indicadores ficam acima das duas colunas e a coluna do dia é fixa. Com a mesma lista, em 1.440 e 1.920 px, o painel manteve 320 px. O mapa terminou em y = 432 px e o painel em y = 986 px. O nome longo ocupou três linhas. Em 390 × 844, o painel começou em y = 792 e o primeiro checkbox em **y = 1.007**. Em 320 px, o checkbox ficou em y = 1.071.

### Composição proposta

- **Desktop largo.** Manter a navegação. Alinhar ano, filtro e indicadores com a coluna do mapa. Testar um painel do dia de 360 a 400 px quando houver espaço, ampliando o contêiner antes de tirar semanas da grade. À direita, deixar data, progresso, criação e primeira pendência juntos. Evitar repetir a data em dois cabeçalhos, principalmente ao consultar o passado.
- **Abaixo do mapa.** Experimentar uma faixa semanal navegável e mover [Próximos](../apps/web/src/features/day/day-view.tsx#L201) para baixo dela. A seção [já cobre 14 dias](../packages/core/src/upcoming.ts#L14). Manter “Com prazo” acionável no painel. Se um prazo aparecer também na agenda, usar um link para a mesma tarefa, sem outro checkbox ou nova contagem. Ocultar seções vazias.
- **Web estreita.** Começar pelo resumo do dia e pelas pendências. Mostrar a faixa curta e permitir expandir o ano. Preservar o dia e os filtros ao recolher. Se a entrada vier de uma data específica, abrir essa data. Em 390 × 844, a primeira pendência deve ficar acima da barra inferior sem rolagem.
- **Android.** O [Hoje nativo](../apps/mobile/src/features/today/today-screen.tsx#L218) já usa uma faixa curta e [começa com o ano recolhido](../apps/mobile/src/features/today/today-state.tsx#L45). Usar esse comportamento como referência e testar se a primeira ação continua acessível com fonte ampliada.

**Cuidado com os períodos.** [Esta semana](../packages/core/src/overview.ts#L82) começa no domingo e vai até hoje. A [faixa Android](../apps/mobile/src/features/today/week-strip-model.ts#L15) mostra os últimos sete dias. Preferir “Últimos 7 dias” para uma faixa igual à nativa. Se o título for “Esta semana”, usar domingo a sábado e marcar o futuro sem porcentagem. O indicador de melhor sequência acompanha o ano escolhido, os demais se referem ao presente. Deixar essa diferença explícita ao navegar entre anos.

**Legibilidade.** O texto sutil tem 5,85:1 no fundo e 5,51:1 no painel. A dificuldade observada vem sobretudo do tamanho e da posição. Reservar 12 px à legenda e aos rótulos curtos. Usar 14 px para instruções relevantes. Testar menos brilho nos níveis altos antes de criar uma preferência.

## 2. Pendências e conclusão

No cenário testado, a primeira linha já estava concluída e as três pendências estavam intercaladas. A ordem manual continua útil para quem segue uma rotina em sequência.

1. Oferecer “Pendentes primeiro” e “Ordem personalizada”. No primeiro modo, preservar a ordenação manual dentro de cada grupo. A preferência de visualização não deve regravar a ordem sincronizada.
2. Mostrar “Concluídos (3)” com controle de expansão e estado anunciado. Manter prazos, atrasos e recuperações identificáveis. Não somar uma recuperação à meta prevista para hoje. Se todos terminarem, manter o resumo e uma forma óbvia de desfazer.
3. Confirmar no lugar antes de mover a linha. Aproveitar o pulso existente e testar uma única transição curta. No Android, respeitar o limite de 150 ms para ações frequentes. Com movimento reduzido, mudar imediatamente. Ao usar teclado, manter foco na próxima pendência ou no controle de concluídos. Em caso de falha, restaurar posição e estado.
4. Deixar “Por período do dia” para quando houver uma forma explícita de informar o período. O lembrete global não identifica o horário de cada hábito.

## 3. Mapa anual

Manter o ano como visão principal. A [escala](../packages/core/src/progress.ts#L25) e a [sequência](../packages/core/src/overview.ts#L20) estão acopladas pelo nível 5. Um novo nível para 100% quebraria o teste de igualdade da sequência. Derivar a distinção visual de `possible > 0 && completed === possible`, sem mudar os seis níveis nem o limite de 80%.

| Estado                       | Como representar                                                                                                                                                                                                                     |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sem obrigação                | Célula discreta, sem o contorno de pendência.                                                                                                                                                                                        |
| Zero de uma ou mais          | Contorno contínuo perceptível. Hoje ambos os casos recebem [nível 0](../apps/web/src/features/heatmap/heatmap-utils.ts#L15), apesar dos textos diferentes.                                                                           |
| Parcial, inclusive 80% a 99% | Escala roxa atual. A sequência continua valendo a partir de 80%.                                                                                                                                                                     |
| 100%                         | Pequena marca interna, distinta do anel de seleção e legível sem brilho.                                                                                                                                                             |
| Pausa                        | Diagonal só quando houver pausa confirmada e escopo inequívoco, por exemplo, com uma rotina filtrada. O [resumo anual](../packages/contracts/src/summary.ts#L20) não informa o motivo de um dia vazio. Não inferir pausa de um zero. |
| Hoje, foco e futuro          | Preservar anel, lente e prévia tracejada. Testar hoje perfeito com foco e seleção simultâneos.                                                                                                                                       |

A [faixa Android](../apps/mobile/src/features/today/week-strip.tsx#L212) já diferencia ausência de obrigação e zero. Ela usa tracejado para ausência, símbolo de futuro na grade. Definir uma legenda comum antes de levar essa solução à web. Manter o [controle semanal para TalkBack](../apps/mobile/src/features/heatmap/heatmap-grid.tsx#L437).

**Sequência de evolução.** Primeiro distinguir os estados e garantir que “Voltar para hoje” recoloque o mapa na semana correta. Depois avaliar mês e trimestre com resumo do intervalo filtrado. Reservar a comparação anual para Insights, comparando períodos equivalentes. Só oferecer controle de brilho se a redução padrão ainda incomodar. Atualizar a legenda e o DESIGN.md ao aprovar novos símbolos.

## 4. Criar e editar

O formulário completo já apresenta Rotina e Tarefa antes de Nome. A versão curta fica reservada ao primeiro hábito na [web](../apps/web/src/features/habits/habit-form.tsx#L355) e no [Android](../apps/mobile/src/features/habits/habit-form.tsx#L297). Na web estreita, medi **1.201 px de conteúdo em 810 px úteis**. “Criar” começou em y = 1.150. A descrição opcional veio antes da frequência e o sábado ficou sozinho na segunda linha.

- **Rotina.** Tipo → Nome → Frequência resumida → Início e término → prévia da próxima ocorrência. Oferecer “Todos os dias” como resumo editável. Ao personalizar, acomodar os sete dias em duas linhas equilibradas quando necessário, mantendo alvos de 44 px.
- **Tarefa.** Preservar “Usar tarefa anterior” junto de Nome. Mostrar “Em uma data” ou “Até uma data” logo depois. Trocar o título e a ação para “Nova tarefa” e “Criar tarefa” ao escolher Tarefa.
- **Em ambos.** Recolher Descrição quando vazia e mostrar resumo quando preenchida. Abrir a seção que contém um erro e mover o foco até ele. Manter uma única ação de salvar alcançável acima do teclado, sem cobrir a prévia. Preservar a confirmação de descarte observada ao pressionar Esc após a troca de tipo.
- **Edição.** Deixar à vista o alcance da mudança de recorrência e a confirmação retroativa. Adiar o seletor de acompanhamento até existirem metas quantitativas. Evitar controles por hábito para lembretes globais.

## Demais telas

| Tela                                             | Preservar                                                                                     | Melhorar                                                                                                                                                                                                         |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Ativos](images/auditoria-2.21.2/habits.png)     | Reordenação com alternativa por teclado, situação textual e menu com origem da classificação. | Em 390 px, “Modo férias” e “Unir tarefas” empurram “Novo hábito” para outra linha. Priorizar criação e agrupar ações coletivas. Resumir sequências de sete bolinhas iguais com “Todos os dias” em listas densas. |
| [Histórico](images/auditoria-2.21.2/history.png) | Busca, tipo, situação e data da conclusão.                                                    | A mudança em altura do cabeçalho desloca as abas. A busca e a aba se perderam ao recarregar `/habits`. Manter posição, aba e filtros ao voltar. Evitar nomes de hábitos na URL.                                  |
| Insights                                         | Comparação de 4 e 12 semanas e indicação “até ontem”.                                         | Explicitar a variação em pontos percentuais. Em nomes longos, alinhar os valores atual e anterior no mesmo bloco. Priorizar detalhe por hábito e revisão semanal antes de acrescentar gráficos.                  |
| Ajustes                                          | Explicação do fuso e distinção entre bloqueio do navegador e outros aparelhos.                | Aproximar a instrução de desbloqueio do controle afetado. Validar se fica claro o que ainda pode ser configurado quando a permissão local está bloqueada.                                                        |

## Ordem recomendada para a revisão visual

1. **Acesso à ação diária.** Corrigir contraste e reposicionamento do mapa. Levar as pendências para a primeira tela estreita. Testar sem dados, com uma pendência e com vinte itens.
2. **Distribuição e criação.** Comparar o painel mais largo com o atual, realocar Próximos e simplificar o formulário. Em 320 e 390 px, conferir teclado aberto, nome longo, erros e descarte.
3. **Leitura do histórico.** Validar a legenda em 0/0, 0/5, 4/5 e 5/5, com filtro de uma rotina pausada, teclado e TalkBack. Conferir que os números de sequência permanecem iguais.
4. **Exploração.** Avaliar períodos adicionais, preferências e Insights com dados reais de uso. Manter as prioridades operacionais do [roadmap](ROADMAP.md).
