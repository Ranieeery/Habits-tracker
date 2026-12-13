# Habits mobile · Hoje, Insights e união de tarefas

Especificação para Android e iOS, baseada no desktop até `f4dda2d`. A implementação nativa depende da aprovação do desktop. A referência visual é o [Habits atual](../DESIGN.md). Este documento define o comportamento desejado. As extensões de sincronização descritas abaixo ainda precisam ser implementadas.

## Resultado esperado

Os critérios abaixo antecedem a implementação de término de rotinas, pausas e da aba Histórico. Para o comportamento atual no Android e na web, consulte as regras de [ciclo de vida](ARCHITECTURE.md#ciclo-de-vida) e [organização do histórico](ARCHITECTURE.md#histórico-e-organização).

Uma pessoa deve conseguir marcar o dia, consultar o passado, reaproveitar uma tarefa e corrigir duplicatas no celular. Com os mesmos dados, fuso e data de referência, desktop e mobile devem apresentar os mesmos itens contados, conclusões, níveis do mapa e sequências.

**Classificar e reaproveitar preservam o histórico. Unir pode corrigir a contagem passada.** A prévia identifica o efeito da união e a pessoa escolhe qual tarefa permanece. Os registros originais permitem desfazer a operação.

## Navegação e identidade

- Abas **Hoje**, **Insights** e **Hábitos**. Manter a engrenagem de Ajustes, as folhas, os menus, a tipografia, os tokens e as animações nativas. Verde indica conclusão. Violeta indica seleção, dados ou ação.
- **Hoje** abre na data local da conta, com a faixa de sete dias e a lista. Em telas pequenas, a proposta é que **Exibir histórico** expanda o mapa anual na mesma aba. Recolher preserva o dia, o ano, a rolagem e o filtro. Os links existentes de Histórico abrem Hoje com o mapa expandido. Preservar links diretos de dia, notificações e comportamento de voltar.
- Mover Tendência, Destaques e Por hábito do Histórico nativo para Insights. Preservar a faixa de 30 dias e as sequências individuais, identificando o período de cada indicador.

## Hoje e mapa

| Data    | Título       | Segunda linha              | Ações                                                 |
| ------- | ------------ | -------------------------- | ----------------------------------------------------- |
| Hoje    | Hoje         | Sexta-feira, 4 de dezembro | Marcar, criar, menu do item e Próximos                |
| Passado | Quinta-feira | 3 de dezembro              | Editar este dia após confirmação, até 30 dias atrás   |
| Futuro  | Sábado       | 5 de dezembro              | Consultar os próximos sete dias, com aviso de leitura |

Incluir o ano quando diferente do atual. Preservar as ações de agendamento já suportadas. As setas ficam fixas no cabeçalho. **Voltar para hoje** aparece como texto abaixo, sem contorno. Cada troca sincroniza seleção no mapa e na faixa, inclusive na virada do ano. Desabilitar a navegação além dos limites. A troca de data encerra o desbloqueio de edição do dia anterior.

**Filtro ao lado do ano.** Abrir uma folha nativa com busca por nome sem distinção de acentos, seleção múltipla e Limpar. A linha inteira é tocável, com fundo violeta e ✓ à direita quando selecionada. Distinguir tarefas homônimas pela data e pelo estado de arquivamento. Mostrar só a principal de cada união. Sem seleção, incluir todos. Filtrar mapa e indicadores, mantendo a lista do dia completa com os selecionados destacados. Calcular a proporção pela soma das conclusões dividida pela soma dos itens contados. Preservar posição e dimensões na primeira seleção, durante a consulta e ao limpar.

**Marcação.** Distinguir gravação local, pendência de sincronização e falha. Se a gravação local falhar, reverter apenas aquela linha e oferecer **Tentar novamente**. Uma marcação persistida offline continua visível. Desfazer por seis segundos atua no mesmo ID e data, inclusive se outra linha estiver sincronizando.

**Atrasos.** Com a mesma data de ativação da API, carregar apenas a última ocorrência perdida em dias específicos da semana, do mês e do ano até a próxima recorrência. Respeitar adiamentos, arquivamento e conclusões intermediárias. A pendência não aumenta o total de hoje. A conclusão tardia conta na data efetiva e mantém a falta original. Preservar a regra de 15 dias para data única e prazo e as regras atuais de diárias e intervalos. Sem ativação, aplicar o comportamento legado.

## Criação, edição e resgate

- Sem itens cadastrados, oferecer **Criar primeiro hábito**, nome e resumo da rotina diária a partir de hoje. Permitir personalizar. Após salvar, destacar a primeira marcação se prevista para hoje. Diferenciar conta vazia de dia vazio ou consulta indisponível.
- No formulário completo, colocar **Rotina / Tarefa** antes de **Nome**. Preservar todas as repetições de rotina. Tarefa oferece **Em uma data** e **Até uma data**. Em data única, **Hoje** fica dentro do calendário, abaixo dos dias. Seleciona a data no fuso da conta, fecha o calendário e respeita os limites de edição. Salvar continua explícito.
- Com Tarefa selecionada, mostrar **Usar tarefa arquivada** junto a Nome. O mesmo campo passa a buscar por nome. Mostrar data e estado nos resultados, permitir trocar a origem e restaurar o rascunho ao cancelar.
- Copiar nome e descrição editáveis. Exigir nova data ou prazo e confirmação. Criar outro ID, conservar a origem arquivada e deixar suas conclusões e adiamentos intactos. Reutilizar o mesmo ID de requisição após perda de resposta. Revalidar categoria, versão da origem e data no servidor.
- Erros locais e da API aparecem junto ao campo. Rolar, focar e anunciar o primeiro inválido acima do teclado. Manter confirmação de descarte e de alteração de agenda. Se houver teclado físico e suporte nativo, Ctrl + Enter segue o mesmo caminho de Salvar, sem pular confirmações.

## Classificação e união

No menu de itens ativos, passados e arquivados, oferecer **Definir como tarefa**, **Definir como rotina** e **Usar classificação automática**. Por padrão, data única e prazo são tarefas, agendas recorrentes são rotinas e tipos desconhecidos permanecem sem classificação. A categoria afeta organização, Insights e resgate. A agenda continua determinando recorrência, prazo e atraso.

1. Em **Hábitos → Unir tarefas**, selecionar pelo menos dois IDs distintos da conta e escolher a principal. Exibir nome, data, estado e impedimentos. Excluir participantes de outras uniões. Nunca unir automaticamente por nome.
2. Buscar a prévia no servidor. Mostrar principal, data efetiva, período coberto, totais previstos e concluídos antes e depois, datas acrescentadas e contagens alteradas por dia. Os totais da prévia referem-se às tarefas selecionadas. O limite atual é de 25 anos civis. Se houver histórico anterior, sinalizar a cobertura parcial antes de confirmar.
3. Confirmar explicitamente. Até a véspera da data efetiva, avaliar cada agenda, prazo e adiamento individualmente e contar no máximo uma ocorrência e uma conclusão por data. Desde a data efetiva, seguir a principal. Uma marcação exclusiva de outra tarefa hoje ou no futuro bloqueia a união. Orientar a escolha de outra principal.
4. Mostrar apenas a principal em Hoje, Próximos, Hábitos, busca de arquivadas, filtro e Insights. Manter acessível o ano mais antigo dos participantes. Proteger a edição dos dias unificados e a classificação dos participantes. Explicar como desfazer.
5. **⋮ → Desfazer união** restaura a apresentação individual e recalcula os índices com os registros vigentes, preservando marcações posteriores. Exclusão lógica da principal suspende a união e torna as origens visíveis. Restaurar reativa o vínculo. Expurgo remove referências inválidas. Grupos legados permanecem inativos.

## Insights

Comparar os últimos 28 ou 84 dias completos até ontem com o período imediatamente anterior de igual duração. Mostrar datas, concluídos, previstos e percentual, separados por categoria. Usar traço e mensagem de ausência de dados quando o denominador for zero. Recalcular após marcação, edição, união, reversão, mudança de fuso e virada do dia. Usar a mesma projeção do mapa nas estatísticas individuais e nas tendências.

## Sincronização e segurança dos dados

**Dependência para liberação.** A organização do desktop tem versão própria. O cursor de sincronização dos hábitos, sozinho, não informa uma união ou mudança de categoria. O cliente atual e os lembretes podem mostrar origens separadas. A paridade exige tratar essa diferença antes da ativação.

| Operação          | Contrato existente ou adaptação proposta                                                       |
| ----------------- | ---------------------------------------------------------------------------------------------- |
| Ler e classificar | GET e PUT em `/v1/desktop-organization`, com versão por conta                                  |
| Unir              | POST em `/v1/desktop-organization/merge-preview` e depois em `/v1/desktop-organization/merges` |
| Desfazer          | DELETE em `/v1/desktop-organization/merges/{merge_id}` com versão                              |
| Reaproveitar      | GET e POST em `/v1/habits/archived-tasks`, com versão da origem e ID estável                   |
| Conferir paridade | Dia e resumo da API com `merged=1`. Atrasos com `overdue_policy=recurring` e vigência da conta |

**Proposta para a primeira versão**

- Manter marcações offline na fila existente. Exigir conexão para classificar, resgatar, unir e desfazer. Preservar o rascunho e explicar o bloqueio offline. Antes da prévia, sincronizar alterações pendentes dos participantes.
- Adicionar ao SQLite local, por migração aditiva e por conta, versão da organização, categorias, uniões e vigência dos atrasos. Preservar tabelas de fatos e fila. Usar `mergedDay` e `summarizeMergedYear` do núcleo para consultas locais. Nunca gravar resultados projetados como novas conclusões.
- Estender a leitura de sincronização com versão de organização, vigência e sequência dos fatos do mesmo instantâneo. Verificar também quando o cursor não mudou, ao reconectar e ao retornar ao app. Publicar a nova projeção local apenas após receber os fatos correspondentes. Se a versão mudar durante a paginação, repetir a leitura. Isolar caches e fila por conta.
- Em conflito de versão, mudança de data ou de fuso, atualizar e exigir nova prévia. Em resposta perdida, consultar o estado e repetir com o mesmo ID quando aplicável. Uma marcação offline de origem unida em outro dispositivo exige resolução explícita. Preservar a intenção local e impedir remapeamento silencioso. Validar também no servidor, inclusive para clientes antigos.
- Lembretes, notificações e resumo matinal devem usar a mesma identidade e regras de pendência. Liberar por capacidade do cliente. Uma API antiga mantém o fluxo legado. Reversão desativa a funcionalidade e conserva metadados, fatos e fila.

## Acessibilidade e desempenho

- Separar carregamento, erro com nova tentativa, dados locais desatualizados e dia sem previsão na faixa semanal. Anunciar o estado real em VoiceOver e TalkBack.
- Garantir seleção precisa no mapa com área de toque de pelo menos 44 dp ou seletor de data equivalente. Evitar áreas sobrepostas. Preservar a lente e o rótulo com data e contagem.
- Em tela estreita ou texto ampliado, permitir rolagem da faixa mantendo o dia selecionado visível. Evitar truncar datas, ações e mensagens de erro. Respeitar redução de movimento e áreas seguras.
- Virtualizar listas longas, usar IDs estáveis, preservar reordenação acessível e medir o desempenho em dispositivo real. Indexar fatos por ID e data e limitar consultas ao período necessário, incluindo exceções de prazo e adiamento.

## Ordem de entrega e critérios de aceite

| Etapa                | Evidência necessária                                                                                                                                                                                                                                     |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Integridade       | Testes compartilhados com dados sintéticos em dois fusos. Comparar IDs, totais, níveis e sequências por dia entre SQLite, núcleo e API. Classificar e resgatar devem preservar o passado.                                                                |
| 2. Sincronização     | Testar migração com fila pendente, troca de conta, API antiga, dois dispositivos, resposta perdida, conflito, exclusão, restauração e expurgo. Impedir perda ou duplicação de marcações.                                                                 |
| 3. Interface         | Validar os fluxos acima em Android e iOS, incluindo links antigos, teclado, leitores de tela, fonte ampliada e lista longa. Comparar capturas ao design nativo atual.                                                                                    |
| 4. União e recálculo | Na mesma data, 1 de 2 passa a 1 de 1 e 2 de 2 passa a 1 de 1. Em datas distintas, preservar ambas. Conferir outros itens do dia, virada do ano, prazos, dia 31, 29/02 e adiamentos. Desfazer deve recompor o resultado original se os fatos não mudaram. |
| 5. Liberação         | Aprovação visual, zero divergências inesperadas, paridade dos lembretes e ensaio de reversão em base isolada. Produção exige autorização separada.                                                                                                       |

## Pontos de implementação

Consultar as [instruções do app](../apps/mobile/AGENTS.md) e a documentação do SDK instalado antes de implementar. Partir das rotas em `apps/mobile/src/app/(app)/(tabs)`, das funcionalidades `today`, `heatmap` e `habits`, das migrações em `src/data/local/migrations.ts` e do motor em `src/data/sync/engine.ts`. Conferir [arquitetura](ARCHITECTURE.md), [contratos da API](../apps/api/README.md) e [verificações manuais](MANUAL-CHECKS.md).
