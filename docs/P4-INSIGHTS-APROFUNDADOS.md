# P4 · Insights aprofundados

**Seis etapas implementadas e [publicadas até a 2.41.1](#publicação-da-2411).** O [roadmap](ROADMAP.md) acompanha as entregas. A [base dos relatórios](#etapa-1-implementada) alimenta o [detalhe por hábito](#etapa-2-implementada).

## Objetivo

Permitir que a pessoa responda a quatro perguntas e consiga abrir os registros que explicam cada resultado.

| Pergunta                                             | Entrada                       | Resultado                                                                     |
| ---------------------------------------------------- | ----------------------------- | ----------------------------------------------------------------------------- |
| Em quais dias deixei de ler?                         | Insights → Por hábito → Ler   | Evolução e lista das ocorrências com o motivo de cada resultado.              |
| O que cumpri na semana passada?                      | Insights → Revisão semanal    | Planejado, concluído, recuperações e metas semanais em blocos separados.      |
| Estou lendo mais mesmo cumprindo a meta menos vezes? | Detalhe → Valores             | Total, média, cobertura e frequência de cumprimento com a meta de cada época. |
| Como foi este trimestre no ano passado?              | Mapa → Comparar com outro ano | Dois intervalos explícitos com o mesmo filtro e a diferença entre as taxas.   |

A [auditoria](AUDITORIA-UX.md) prioriza detalhe e revisão semanal. Manter a aba Insights, a linguagem visual do [guia de design](../DESIGN.md) e os atalhos para o mapa. Preservar no Android a tendência, os destaques do ano e a faixa recente. Evitar carregar o histórico inteiro ao abrir a aba.

Ficam fora do P4 a edição direta em gráficos, novas metas ou sequências, recomendações automáticas, rankings, notificações de revisão, exportações e compartilhamento. P5 e P6 mantêm suas prioridades.

## 1. Navegação e períodos

- **Insights** abre na visão atual com 4 semanas e permite alternar para 12. Mostrar o intervalo em datas, “até ontem”, os dois resultados com frações e a diferença em pontos percentuais. Exibir a entrada **Revisão semanal** perto do período e manter a lista por hábito como caminho para o detalhe.
- **Por hábito** permite buscar pelo nome e distinguir rotinas, tarefas e metas semanais. Mostrar itens com histórico no período mesmo se encerrados ou arquivados. Oferecer acesso aos demais via busca, com situação visível. Respeitar a classificação exibida sem usá-la para decidir a regra de contagem.
- **Hábitos → Ativos ou Histórico → Ver evolução** abre o mesmo detalhe. No mapa com um único item selecionado, oferecer o atalho para o intervalo exibido. **Ver no mapa** continua disponível no detalhe. Voltar restaura período, busca, filtro, posição e foco da origem. Não incluir nomes, termos de busca ou justificativas em URLs ou logs.
- **Escopo**. A entrada normal de Insights considera a conta inteira. A entrada pelo mapa traz uma cópia explícita da seleção e do período, indicados no cabeçalho. Limpar o filtro dentro do relatório não altera o mapa. Uma seleção indisponível exige uma escolha explícita antes de ampliar para todos.

| Contexto                 | Limites inclusivos no fuso da conta                 | Referência                                                                                                   |
| ------------------------ | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Visão de 4 ou 12 semanas | 28 ou 84 dias até ontem                             | Janela imediatamente anterior de mesmo tamanho, conforme [insightPeriods](../packages/core/src/insights.ts). |
| Revisão semanal          | Domingo a sábado. Abrir na última semana encerrada. | Setas para semanas vizinhas e atalho para a atual. Bloquear semanas futuras.                                 |
| Comparação do mapa       | Mês, trimestre ou ano selecionado                   | Mesmo recorte do ano escolhido, com ano anterior como sugestão.                                              |

A semana em curso mostra “Em andamento”. Até ontem entra no balanço diário. Hoje aparece separado, com as pendências que ainda podem ser resolvidas. Exibir as metas semanais abertas com saldo ao vivo. No domingo, mostrar “Ainda não há dias encerrados”. Atualizar as fronteiras na virada do dia e ao mudar o fuso, mantendo as datas locais já registradas.

## 2. Como interpretar as contagens

Usar as [regras de calendário e histórico](ARCHITECTURE.md), o [P2](P2-METAS-QUANTITATIVAS.md) e o [P3](P3-METAS-SEMANAIS.md). Cada indicador deve informar a pergunta que responde, a unidade, o período e a amostra.

| Indicador                               | Numerador e denominador                                                                                                                                    | O que abrir ao selecionar                                                     |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Atividade no mapa e na comparação atual | Soma das conclusões sobre a soma das oportunidades do resumo diário, inclusive o trabalho recuperado na data da conclusão.                                 | Datas com a mesma contagem do mapa filtrado.                                  |
| Cumprimento do planejado                | Obrigações cumpridas sem atraso sobre as obrigações contadas nas datas efetivas. Usar a regra de Hoje, separando recuperações.                             | Ocorrências cumpridas, faltas e pendências do período.                        |
| Recuperações                            | Número de ocorrências recuperadas no intervalo, pela data da conclusão.                                                                                    | Data devida, data da recuperação e vínculo com a ocorrência original.         |
| Cumprimento semanal                     | Semanas completas e elegíveis cumpridas sobre semanas completas e elegíveis encerradas. Cada par rotina e domingo vale uma vez, pelo sábado de fechamento. | Resultado, meta e dias de cada semana, inclusive as excluídas e seus motivos. |

- Somar numeradores e denominadores antes de dividir. Exibir percentuais arredondados e subtrair os percentuais exibidos, como em [percentagePointChange](../packages/core/src/insights.ts). De 3/5 para 4/5, mostrar **+20 p.p.**. Com 0/5 mostrar **0%**. Com 0/0 mostrar **Sem dados** e omitir a variação se faltar um dos lados.
- Aplicar agenda e meta vigentes em cada data. Adiamento transfere a obrigação. Pausa e dispensa seguem as exceções do domínio. Falta entra no denominador. Uma tarefa com prazo concluída antes do vencimento conta só na primeira conclusão válida. Reaproveitamento com novo ID mantém históricos separados.
- Usar a mesma projeção do mapa da plataforma para tarefas unidas. Na projeção unificada, resolver cada participante antes da união e evitar duplicar a principal. Não inventar vínculos em clientes sem essa informação. Identificar a diferença de escopo se a projeção estiver indisponível.
- A posição em Geral ou Arquivados não muda resultados. A prévia nunca entra. Recalcular após correção retroativa, estorno, desfazer, mudança de vigência ou sincronização. A revisão reflete a agenda e os registros após as correções.

**Exemplo de conferência.** Quatro de cinco obrigações realizadas no dia, uma recuperação de ontem e treino atingindo 3/3 dias. Hoje e o planejado mostram 4/5. O mapa mostra 5/6. Ontem mantém a falha. A recuperação aparece uma vez na lista. O treino só acrescenta uma semana cumprida à taxa após o fechamento, se elegível. O limiar de 80% da sequência diária permanece intacto.

## 3. Detalhe por hábito

1. Cabeçalho com nome, situação, período e regra. Se houve alteração, indicar “Meta alterada no período” e mostrar as datas de vigência. Ao entrar pela lista, herdar 4 ou 12 semanas. Permitir mudar a janela sem perder o hábito.
2. Resumo com o resultado principal, amostra e referência anterior. Para tarefa única, priorizar a linha do tempo com início, prazo, adiamentos e desfecho. Evitar uma série de semanas vazias para uma única ocorrência.
3. Evolução com barras e equivalente textual. Nas janelas móveis, agrupar o diário em blocos consecutivos de sete dias ancorados no início do intervalo. Rotular os limites reais. Para metas semanais, usar sempre domingo a sábado e selecionar pelo sábado. No recorte de calendário, agrupar por dias no mês, semanas no trimestre e meses no ano. Identificar os blocos de borda com suas datas.
4. Selecionar uma barra filtra a lista para aquele trecho. Mostrar **Limpar seleção** para retornar ao intervalo. Na lista, ordenar da data mais recente para a mais antiga e oferecer **Todas**, **Cumpridas**, **Não cumpridas**, **Recuperadas** e **Fora da taxa**. Mostrar pendências abertas separadamente. Os filtros da lista não mudam o resumo.
5. Cada linha explica data efetiva, resultado, valor e meta quando houver. Exibir a origem do adiamento e a recuperação vinculada mesmo se uma das datas cair fora da janela. Para semanas, abrir o detalhe com os sete subtotais e o motivo de exclusão, se houver. Acesso ao dia ou à semana usa a tela existente e respeita o bloqueio de edição. Voltar de uma correção atualiza os valores sem perder o trecho selecionado.

## 4. Revisão semanal

Exemplo de uma semana encerrada para uma conta fictícia.

```text
‹  6 a 12 de dezembro de 2026  ›          Semana atual

Planejado           16 de 20 · 80%
Sem cumprir          4, incluindo 1 falta registrada
Recuperações         2 de semanas anteriores
Metas semanais       2 de 3 · 67%       1 dispensada

Dom    Seg    Ter    Qua    Qui    Sex    Sáb
2/2    3/4    2/3    3/3    2/3    2/3    2/2
```

- Tocar em um dia abre as ocorrências daquele dia. Mostrar dias sem previsão como “—”. Descrever separadamente dispensas e adiamentos que saíram do período. A soma dos sete dias deve reproduzir o planejado.
- Em **Sem cumprir**, distinguir falta registrada, pendência ainda acionável e ocorrência já recuperada. A falha permanece na data devida. Em **Recuperações**, distinguir as devidas na própria semana das anteriores. Uma recuperação posterior à semana consultada aparece como vínculo na origem e só soma na semana em que ocorreu.
- Em **Metas semanais**, exibir a meta e o saldo de cada rotina. Separar as parciais, dispensadas e inativas da fração, mantendo o acesso aos registros. Durante a semana mostrar quanto falta e se ainda há dias suficientes. Não antecipar uma falha.
- Quando existir apenas atividade semanal, abrir a revisão normalmente e informar “Sem obrigações diárias”. Sem atividade nos dois blocos, manter a navegação para outra semana. Não gerar uma revisão persistida nem enviar um aviso.

## 5. Valores, médias e frequência

No detalhe quantitativo, alternar **Cumprimento** e **Valores**. Exibir a meta vigente em cada ponto, o total real e a amostra. A frequência usa as regras da seção 2. A média explica o volume por oportunidade, inclusive quando a meta não foi atingida.

| Modalidade                           | Valor observado                                                                          | Média proposta                                                                                |
| ------------------------------------ | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Quantidade ou duração por ocorrência | Saldo líquido da ocorrência, após correções e estornos, associado à data efetiva devida. | Soma dos saldos das ocorrências elegíveis encerradas dividida pelo número dessas ocorrências. |
| Dias distintos por semana            | Dias com saldo positivo, uma vez por data.                                               | Dias por semana elegível encerrada.                                                           |
| Sessões por semana                   | Sessões válidas, inclusive várias na mesma data.                                         | Sessões por semana elegível encerrada.                                                        |
| Quantidade ou duração semanal        | Soma dos subtotais líquidos da semana, inclusive o excedente.                            | Valor por semana elegível encerrada.                                                          |

- **Cobertura** indica quantas oportunidades elegíveis têm saldo positivo. Incluir zero quando há oportunidade conhecida sem progresso. Uma leitura incompleta é indisponível. Dispensadas, parciais semanais e demais exclusões da taxa ficam consultáveis fora da média. Uma ocorrência diária com progresso parcial continua elegível.
- **Recuperação quantitativa**. O saldo final pertence à ocorrência original e pode atualizar sua média retroativamente. Mostrar “Inclui valor recuperado depois do período” nesse caso. O cumprimento no prazo permanece inalterado. Evitar somar outra vez no período da recuperação. Abrir os lançamentos para consultar a data real de cada parcela.
- **Unidades e metas**. Separar por hábito, modalidade, unidade e base de contagem. Não somar minutos com páginas, dias com sessões ou médias diárias com semanais. Se apenas o alvo mudou, manter a série com a meta correspondente a cada ponto. Quebrar a série e identificar a transição quando mudar a grandeza. Usar a precisão do domínio, arredondar só na apresentação e formatar em pt-BR. Não calcular médias de valores para itens binários.
- **Exemplo**. Para três ocorrências com meta de 20 páginas e saldos de 0, 10 e 30 no prazo, mostrar 40 páginas, média de 13,3 por ocorrência, cobertura 2/3 e cumprimento 1/3. O excedente de 10 não quita outra data. Para uma meta de 240 min, mostrar 250/240 e, após estorno de 20 min, 230/240. Recalcular o resultado semanal uma única vez.

## 6. Comparação entre anos

1. Em **Mapa → Comparar com outro ano**, manter o intervalo selecionado e oferecer o ano anterior. Permitir escolher outro ano anterior disponível. Mostrar os dois intervalos completos e a seleção em texto. Sem ano anterior, explicar a ausência de histórico e manter o mapa disponível.
2. No passado, comparar meses, trimestres ou anos civis completos. No período em curso, cortar ambos no mesmo dia e mês de ontem. No primeiro dia do período, mostrar “Ainda não há dias encerrados”. Por exemplo, em 19/12/2026, comparar no quarto trimestre 01/10–18/12 de 2026 e 2025.
3. Preservar 29/02 em intervalos completos. Se o corte em 29/02 não existir no outro ano, usar 28/02 lá. Exibir dias e amostras de cada lado. A correspondência é de calendário, sem deslocar março para igualar a duração. Sinalizar quando a quantidade de dias ou de sábados for diferente.
4. Reutilizar a [seleção do mapa](../packages/core/src/weekly-map.ts). Sem filtro, mostrar atividade diária e um bloco semanal independente. Com seleção diária múltipla, comparar apenas os IDs selecionados. Com uma semanal, comparar dias com registro no intervalo e cumprimento das semanas fechadas nele. Usar a semana inteira para seu resultado, mesmo que comece no ano anterior.
5. Manter IDs estáveis. Um hábito criado depois do período de referência aparece como **Sem dados** naquele lado. No agregado, mostrar quantos itens tiveram oportunidades de cada lado e avisar quando a composição mudar. Não substituir por um item de mesmo nome. Mostrar diferença em p.p. para taxas e diferença absoluta com unidade para valores compatíveis. Omitir a diferença quando faltar base comparável.
6. Apresentar duas linhas com datas, frações e taxas em telas estreitas. Em telas largas, alinhar lado a lado. Abrir a composição de cada resultado sem perder a comparação. O mapa original, a sequência e o dia selecionado permanecem intactos.

## 7. Estados, acessibilidade e dados

### Experiência nas duas plataformas

- **Carregando**. Reservar espaço para resumo e lista. Evitar mostrar valores do filtro anterior sob o título novo. Em erro parcial, preservar o trecho válido, informar qual comparação falta e oferecer **Tentar novamente**.
- **Sem dados**. Diferenciar conta vazia, período sem obrigações, ausência de referência, filtro sem resultados e histórico ainda não sincronizado. Oferecer a ação correspondente, como mudar período ou limpar filtro.
- **Android offline**. Usar o espelho e a fila projetada da conta. Sinalizar “Alterações pendentes” e oferecer a revisão existente em caso de conflito. Recalcular ao sincronizar, sem duplicar um lançamento confirmado. Se faltar parte do intervalo, mostrar “Histórico incompleto” e suspender a comparação. Na web, preservar apenas dados válidos da mesma consulta e conta.
- **Leitura acessível**. Resumo textual e lista acessível para cada gráfico. Anunciar intervalo, fração, unidade, estado e seleção. Garantir teclado e TalkBack, foco visível e restaurado, alvos de 44 px, contraste AA, fonte ampliada, movimento reduzido e temas claro e escuro. Diferenciar zero, ausência e seleção por texto ou forma. Nenhuma informação depende apenas de cor, toque preciso ou passagem do mouse.

### Diretrizes de implementação

- Centralizar períodos, elegibilidade, agregações e explicações em `packages/core`, com relógio e fuso injetados. Consumir as regras publicadas de agenda, metas e recuperação. Não inferir uma recuperação por proximidade se os fatos disponíveis não identificarem sua origem.
- Manter a [leitura por intervalo](ARCHITECTURE.md#insights-por-intervalo) separada da consulta usada nas telas atuais. Documentar campos ausentes antes de propor migração.
- Buscar somente os dados necessários ao relatório. Incluir semanas de borda, versões anteriores aplicáveis, primeira conclusão válida de tarefas e vínculos de recuperação que cruzem limites. Evitar consultas por dia ou hábito. Paginar, deduplicar e verificar coerência dos dados entre páginas. Ao mudar a sequência durante a leitura, reconciliar antes de exibir o resultado final.
- Isolar conta, fuso, limites, seleção e versão dos dados no cache. Descartar respostas atrasadas, invalidar resultados afetados por edição e esvaziar ao trocar de conta. Com servidor antigo, manter a visão compatível e identificar recursos indisponíveis. Manter o protocolo de sincronização 1.
- Medir consultas, parâmetros, tamanho da resposta e tempo de cálculo com históricos sintéticos longos. Respeitar os limites D1 e Workers do projeto. Começar sem tabelas de estatísticas ou dependência nova de gráficos. Não transmitir dados a serviços externos.

## 8. Etapas de entrega

| Etapa                      | Entrega                                                                                                                                                                                    | Critério de saída                                                                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Regras e dados          | Inventário das fontes e lacunas, cenários de referência, cálculo puro dos períodos, estados, taxas, valores e comparações. Definir contratos necessários e validar leituras por intervalo. | As mesmas entradas dão os mesmos resultados na web e no Android. Testes demonstram limites de datas, vínculos, conta e compatibilidade. |
| 2. Detalhe por hábito      | Entradas, busca, resumo, lista explicativa e retorno ao mapa, dia ou semana.                                                                                                               | É possível rastrear um indicador até as ocorrências e voltar ao mesmo contexto nas duas plataformas.                                    |
| 3. Revisão semanal         | Semana encerrada e atual, distribuição por dia, faltas, recuperações e metas flexíveis.                                                                                                    | A soma dos dias fecha com o planejado e cada recuperação pode ser conferida sem duplicação.                                             |
| 4. Evolução e valores      | Gráficos acessíveis, filtros por trecho, média, cobertura, metas históricas e frequência do P2 e P3.                                                                                       | O gráfico e sua alternativa textual concordam após edição, estorno e mudança de unidade.                                                |
| 5. Comparação anual        | Entrada pelo mapa, escolha do ano, recortes equivalentes e amostras.                                                                                                                       | O mesmo filtro explica os dois lados, inclusive em ano bissexto e sem referência.                                                       |
| 6. Integração e publicação | Validar desempenho, privacidade, acessibilidade, versões mistas, fila e reconexão. Atualizar o roteiro manual e a documentação de uso.                                                     | Registrar evidências e pendências reais. Publicar pelo workflow normal após autorização e conferir API, web e Android.                  |

Antes da implementação de cada etapa, delimitar pacotes e alterações de contrato. O plano funcional não autoriza publicação, migrações ou alterações de produção.

## Etapa 1 implementada

A 2.37.0 prepara os relatórios sem alterar a aba Insights. O [contrato e as garantias de leitura](ARCHITECTURE.md#insights-por-intervalo) são comuns aos clientes. Não foi necessário criar tabelas nem migrar registros.

| Fonte                                                        | Uso no relatório                                    | Limite ou tratamento                                                                                                                                                                       |
| ------------------------------------------------------------ | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Resumo diário e Insights anteriores                          | Referência para conferir atividade e janelas móveis | Os totais não identificam por si só uma recuperação nem explicam a meta vigente.                                                                                                           |
| Hábitos, versões, decisões por data, conclusões e adiamentos | Ocorrências e estado diário                         | Resolver a primeira conclusão por período de prazo, o dia efetivo e a união de tarefas antes de agregar.                                                                                   |
| Histórico de metas P2 e lançamentos por origem               | Saldo, média, cobertura e vínculo de recuperação    | O vínculo quantitativo explícito tem precedência. Para registros binários, aplicar a regra de atraso disponível. Sem evidência suficiente, não associar uma conclusão à data mais próxima. |
| Rotinas e lançamentos P3                                     | Dias com registro, subtotais e taxa semanal         | A seleção pelo sábado exige ler dias de borda fora do intervalo.                                                                                                                           |
| Organização, fila e sequência da conta                       | Escopo, projeções locais e coerência entre períodos | Se faltar uma página ou as versões divergirem, suspender a comparação.                                                                                                                     |

### Evidências para as próximas etapas

- [Períodos](../packages/core/src/insight-periods.test.ts) e [comparações](../packages/core/src/insight-comparison.test.ts) cobrem janelas adjacentes, virada de domingo em fusos distintos, corte de ano bissexto, seleção por ID e unidades incompatíveis.
- [Métricas](../packages/core/src/insight-metrics.test.ts) conferem 4/5 no planejado, 5/6 no mapa e treino 3/3, além de pausas, faltas, dispensa, prazo antecipado, união, recuperação e estorno. O resumo fechado vai até ontem. A linha de hoje fica disponível separadamente.
- [API](../apps/api/test/insight-range.test.ts), [web](../apps/web/src/lib/insight-range.test.ts) e [Android](../apps/mobile/src/data/sync/goal-sync.test.ts) verificam leitura paginada, isolamento, projeção e reconciliação. Ver a [integração local](#etapa-6-integração-local) e os limites de validação em aparelho.

## Etapa 2 implementada

Na 2.38.0, procure o item em **Insights** ou abra **Ver evolução** em Hábitos ou no mapa com um único item selecionado. O detalhe herda o intervalo da origem. É possível alternar entre 4 e 12 semanas e consultar as datas das mudanças de regra. Para tarefas, a linha do tempo registra a trajetória da execução.

O resumo considera dias encerrados até ontem. A lista mantém as pendências abertas separadas e permite filtrar resultados sem recalcular o resumo. Abra o dia ou a semana para conferir os lançamentos e volte ao detalhe. No Android, a leitura usa a projeção local da conta e indica alterações pendentes e conflitos. A [etapa 4](#etapa-4-implementada) acrescenta o filtro por trecho.

Os testes automatizados cobrem o modelo comum e os clientes. Na web, a verificação com dados simulados cobriu a navegação de ida e volta pelo mapa e pelo dia em telas de 390 e 1366 px. A validação em aparelho permanece na [lista manual](MANUAL-CHECKS.md#2380-evolução-por-hábito).

## Etapa 3 implementada

Na 2.39.0, **Insights → Revisão semanal** abre a última semana encerrada. Use as setas para consultar outras semanas ou **Semana atual** para acompanhar o saldo em andamento. O domingo inicia uma nova semana. Nesse dia, o balanço ainda não tem dias encerrados. Abra um dia para conferir seus registros ou uma meta semanal para ver os subtotais.

O [modelo compartilhado](../packages/core/src/weekly-review.ts) calcula a revisão sob demanda com os dados do intervalo. As recuperações indicam se a obrigação venceu nessa semana ou antes. A data original continua em **Sem cumprir** e identifica quando houve recuperação. O saldo das metas flexíveis fica separado do planejado diário. A revisão usa as mesmas regras de edição das telas de dia e semana.

Os [testes do modelo](../packages/core/src/weekly-review.test.ts) cobrem os limites da semana, adiamentos, recuperações e exclusões. No Android, o teste de sincronização confere a projeção local antes e depois do envio. A [validação manual](MANUAL-CHECKS.md#2390-revisão-semanal) inclui a virada da semana e o uso offline em aparelho.

## Etapa 4 implementada

Na 2.40.0, abra **Ver evolução** e selecione uma barra de **Cumprimento** ou, quando houver saldo quantitativo elegível, de **Valores**. Combine o trecho com o filtro de situação. **Limpar seleção** restaura o intervalo e mantém o filtro de situação. O resumo continua referente ao período completo. Abra o dia ou a semana para conferir os lançamentos. No Android, séries longas mostram os seis trechos mais recentes e permitem expandir a lista.

O [modelo compartilhado](../packages/core/src/insight-chart.ts) usa os registros do detalhe. Em Cumprimento, a barra cheia corresponde a 100%. Em Valores, corresponde ao maior total do trecho entre as barras da mesma série. As datas, metas e resultados ficam disponíveis em texto. O recorte do mapa preserva a granularidade escolhida, inclusive quando mês, trimestre e ano têm o mesmo intervalo até hoje.

Os [testes de cálculo](../packages/core/src/insight-chart.test.ts) incluem trocas de unidade e alvo, recuperações entre períodos, estornos e filtros. Na web, a validação em 390 px usou dados simulados e seleção por teclado. No Android, o teste SQLite compara o gráfico antes e depois da sincronização. A [lista manual](MANUAL-CHECKS.md#2400-evolução-e-valores) cobre o uso em aparelho.

## Etapa 5 implementada

Na 2.41.0, abra o histórico em **Hoje**, escolha o período do mapa e use **Comparar com outro ano**. O ano de referência inicial é o anterior ao recorte. Para mudar a referência, use o seletor na web ou as setas no Android. **Composição** detalha os resultados de cada lado. **Limpar filtro da comparação** amplia somente o relatório. **Usar filtro do mapa** restaura a seleção original.

O [modelo compartilhado](../packages/core/src/annual-comparison.ts) usa uma leitura por intervalo para cada lado na web e uma leitura local dos dois intervalos no Android. Uma seleção indisponível exige nova escolha. Diferenças em pontos percentuais usam as taxas exibidas. A comparação de totais e médias exige o mesmo item, modalidade, unidade e base de contagem. Dias com registro pertencem à sua data de calendário, mesmo quando o sábado da semana cai fora do período.

Os [testes do core](../packages/core/src/annual-comparison.test.ts) cobrem anos bissextos, composição, filtros e semanas entre anos. Os testes da web verificam a troca de referência, o retorno ao mapa e o servidor antigo. No Android, o teste SQLite compara a projeção local antes e depois da sincronização e verifica a indisponibilidade de uma referência incompleta. A [lista manual](MANUAL-CHECKS.md#2410-comparação-entre-anos) inclui o uso em aparelho.

## Etapa 6. Integração local

Na 2.41.1, o detalhe web preserva o intervalo atual completo se a leitura do período anterior for interrompida pelo transporte e oferece **Tentar novamente**. O Android reconcilia a sequência da conta após o envio de progresso semanal no mesmo ciclo. As [garantias de leitura](ARCHITECTURE.md#insights-por-intervalo) permanecem válidas quando a conta muda ou há outra gravação concorrente.

- O cenário de 60 minutos sobre uma meta de 60 produz 1/1 e 100% na [API com D1 temporário](../apps/api/test/insight-range.test.ts), na [leitura paginada web](../apps/web/src/lib/insight-range.test.ts) e no [SQLite antes e depois da sincronização](../apps/mobile/src/data/sync/goal-sync.test.ts). São cenários equivalentes em ambientes isolados.
- O [teste de métricas](../packages/core/src/insight-metrics.test.ts) confere a recomposição do mapa, da revisão e da comparação ao desfazer uma união e reaproveitar uma tarefa. Também cobre recuperação entre dezembro e janeiro, inclusive após desfazer.
- A leitura web envia somente datas e cursor na consulta de intervalo. O filtro é aplicado localmente. A rota interna do Android usa ID, período e datas. Os testes de custo registram apenas contagens. A revisão dos caminhos de relatório não encontrou envio de nomes, termos de busca ou justificativas para logs ou telemetria.
- No navegador com dados simulados, o detalhe e a revisão ficaram sem rolagem horizontal a 390 px no tema escuro e 1366 px no claro, com fonte a 125% e movimento reduzido. A seleção por teclado devolveu o foco à barra ao limpar e ao botão de origem após fechar. A revisão no Android distingue dias sem previsão, zero, Hoje e futuro nos rótulos acessíveis.
- A compilação da web, a exportação Android pelo Metro e a simulação local dos dois Workers passaram. O verificador de migrações conferiu as 18 existentes. Não houve migração nova.

### Publicação da 2.41.1

Em 20/12/2026, o [PR #30](https://github.com/Ranieeery/Habits-tracker/pull/30) entrou em `main` (`5f9a3e2`). O [workflow de produção](https://github.com/Ranieeery/Habits-tracker/actions/runs/50580220242) concluiu o backup do D1 no R2, a verificação de migrações sem pendências e a entrega dos Workers. A API e a web responderam com a 2.41.1. A rota privada de Insights retornou 401 sem sessão e `/api/v1/docs` retornou 404.

A [OTA Android](https://expo.dev/accounts/ranieeery/projects/habits/updates/3e6d992b-dfd6-4fde-8f3d-10afeb908096) usa o mesmo runtime da 2.36.0. Ainda falta confirmar a aplicação no aparelho e executar o [roteiro manual](MANUAL-CHECKS.md#2411-integração-de-insights).

### Custo local dos relatórios

O [teste de D1](../apps/api/test/insight-cost.test.ts) usa 120 rotinas diárias e 1.200 conclusões entre 2022 e 2026. A data simulada é 10/01/2027. A leitura inclui as margens para vínculos de recuperação, autenticação e configurações. O teste conta chamadas a `bind`, inclusive as de cada instrução em lote. Não detectaria instruções sem parâmetros. Os bytes representam o JSON sem compressão.

| Leitura          | Requisições | Consultas no total | Máximo por requisição | Máximo de parâmetros por instrução |  Bytes |
| ---------------- | ----------: | -----------------: | --------------------: | ---------------------------------: | -----: |
| Lista de hábitos |           1 |                  3 |                     3 |                                  1 | 29.456 |
| Ano de 2026      |           6 |                 72 |                    12 |                                  9 | 75.264 |
| Ano de 2025      |           9 |                108 |                    12 |                                  9 | 98.233 |

A comparação consumiu 15 requisições e 173.497 bytes. A paginação limita o trabalho por invocação, mas o custo total cresce com a quantidade de registros. A lista acima mede somente a leitura de hábitos. O teste não mede CPU de produção nem latência de rede.

Em outro cenário, o [perfil de cálculo](../scripts/profile-insights.mjs) usou 100 rotinas com 80% de conclusões. A mediana de cinco execuções após aquecimento no Node 24 local foi de 205 ms para comparar dois anos com 58.400 conclusões e 28 ms para projetar os dois períodos de 12 semanas da lista com 13.440 conclusões. Esses tempos excluem renderização, banco e rede. O desempenho em aparelho ainda precisa ser medido. Ver [como reproduzir](DEVELOPMENT.md#testes-e-qualidade).

## Matriz mínima de aceite

Os itens marcados têm cobertura local combinando testes de regra, integração e interface. As verificações físicas seguem no [roteiro manual](MANUAL-CHECKS.md#2411-integração-de-insights).

- [x] Validar 28 e 84 dias até ontem, períodos anteriores adjacentes, virada de ano, mudança de fuso e horário de verão. Confirmar 0/5, 0/0 e +20 p.p.
- [x] Conferir o exemplo de 4/5, uma recuperação e treino 3/3. Abrir os registros que explicam 5/6 no mapa e 4/5 no planejado.
- [x] Testar prazo antecipado, adiamento para outra semana, recuperação que atravessa o ano, pausa, dispensa, falta e alteração retroativa. Desfazer e conferir a recomposição.
- [x] Consultar tarefa unida, desfazer união, reaproveitar com outro ID e mover entre Geral e Arquivados. Conferir ausência de dupla contagem.
- [x] Abrir a revisão no domingo, no sábado e com somente metas semanais. De quatro semanas com duas cumpridas, uma abaixo e uma dispensada, obter 2/3. Repetir com semana parcial e sem amostra.
- [x] Reproduzir 0, 10 e 30 páginas, valor decimal, excesso, estorno e recuperação tardia. Trocar unidade e modo sem conectar séries incompatíveis.
- [x] Comparar mês, trimestre e ano, incluindo fevereiro de 2024 e 2023, primeiro dia do período, semana que cruza dezembro e janeiro, filtro múltiplo e hábito ausente em um ano.
- [x] Confirmar paridade entre API, web e Android com os mesmos fatos. Simular paginação interrompida, API antiga, conta trocada, reenvio, conflito, reinício offline e reconexão.
- [ ] Verificar telas estreitas e largas, ambos os temas, nomes longos, teclado, TalkBack, fonte ampliada, movimento reduzido e retorno de foco após abrir um registro.
- [x] Documentar custos da leitura anual e da lista de hábitos com histórico extenso. Conferir ausência de consultas por item e de dados pessoais em URLs, telemetria e logs.
