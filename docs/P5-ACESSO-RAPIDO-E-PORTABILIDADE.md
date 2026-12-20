# P5 · Acesso rápido e portabilidade

**Etapa 1 implementada na 2.42.0. A 2.43.0 inclui a projeção e o protótipo isolado da etapa 2.** O [roadmap](ROADMAP.md#p5--acesso-rápido-e-portabilidade) acompanha a verificação em aparelho e as etapas 3 a 6, ainda propostas. A implementação, as mudanças de contrato e a publicação dependem de aprovação nas respectivas etapas.

## Resultado esperado

| Quero…                               | Onde começo                                 | Como sei que funcionou                                                                        |
| ------------------------------------ | ------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Colocar uma rotina no topo           | Android → Hábitos → Ativos → Reordenar      | A nova posição aparece em Hoje, sobrevive ao reinício offline e chega à web após sincronizar. |
| Saber o que ainda posso fazer        | Tela inicial do Android → Habits            | Vejo as pendências com a data de referência e abro o dia atual com um toque.                  |
| Analisar meus registros              | Web ou Android → Ajustes → Dados → Exportar | Salvo uma tabela CSV do período escolhido e consigo conferir os totais com Insights.          |
| Levar meu histórico para outro lugar | Mesma tela → JSON                           | Obtenho uma cópia estruturada dos dados da conta, incluindo vínculos e versões anteriores.    |

O P5 preserva as regras de conclusão, sequência, recuperação e metas semanais. Ações pelas notificações e reconciliação de lembretes ficam no [P6](ROADMAP.md#p6--notificações-e-experiência-offline). Importação, restauração por arquivo, compartilhamento automático e exportações agendadas ficam fora deste plano.

## 1. Ordem manual no Android

O modo de reordenação mostra linhas compactas com nomes e controles. A lista normal continua virtualizada. O modo compacto mede as linhas para posicionar o marcador mesmo com nomes em várias linhas. As setas e o arraste usam as mesmas operações locais de cada seção. **Concluir** também fica no rodapé para encerrar o modo sem voltar ao topo.

A validação automática cobre posições, limites, revisões, rolagem e persistência semanal após reabrir a base local. A interação física, a leitura pelo TalkBack e a conferência entre clientes continuam no [roteiro manual](MANUAL-CHECKS.md#2420-ordem-manual-no-android).

### Entrar, mover e sair

1. Em **Ativos**, oferecer **Reordenar** quando houver pelo menos duas rotinas ou tarefas na lista diária, ou duas metas na lista semanal. Uma de cada tipo não permite troca entre listas. Incluir o caso de quem só tem metas semanais.
2. Ao entrar, manter a posição da rolagem. Mostrar a alça e as setas nas linhas que permitem movimento. Ocultar ações de edição durante a interação. Manter **Concluir** acessível.
3. Pressionar e segurar a alça para iniciar o arraste. O restante da linha continua permitindo rolagem normal. Destacar a linha e indicar entre quais itens ela ficará com um marcador de inserção. Rolar gradualmente perto das bordas.
4. Ao soltar em posição válida, aplicar a ordem imediatamente. Uma seta move uma posição pelo mesmo caminho. **Concluir** encerra o modo. Cada movimento confirmado já foi salvo localmente.
5. Voltar durante o gesto cancela apenas o movimento em curso. Voltar sem gesto encerra o modo. Trocar de aba ou perder o foco cancela o gesto e preserva movimentos já confirmados.

**Exemplo.** Em uma lista com Ler, Meditar e Caminhar, mover Caminhar para o início produz Caminhar, Ler e Meditar. Se Ler não ocorrer hoje, Hoje mostra Caminhar e Meditar, nessa ordem. Marcar Caminhar mantém sua posição.

### Limites e persistência

- Preservar as duas ordens independentes. Impedir arraste entre seções, para Histórico ou para fora da lista. Excluir origens incorporadas e itens inativos. Reordenar uma meta semanal não altera sua frequência nem seu saldo.
- Durante o gesto, manter uma prévia em memória. Soltar na origem, interromper ou sair da área válida descarta a prévia sem gravar. Se a lista mudar durante o gesto, cancelar e avisar **A lista mudou. Tente mover novamente.** Usar IDs estáveis para recuperar o foco.
- Seguir a [D18](DECISIONS.md#d18-ordem-dos-hábitos) e reutilizar a [ordenação diária](../packages/core/src/sort-key.ts) e a [semanal](../packages/core/src/weekly-order.ts). Gravar uma vez por movimento, sem enviar posições intermediárias. Preservar o reparo de chaves empatadas e a revisão esperada das metas semanais.
- Usar a fila da conta ativa. Em falha local, restaurar a última ordem salva e avisar. Em conflito de sincronização, manter a revisão de conflitos existente e evitar sobrescrever uma edição remota da meta. Uma troca de conta descarta a prévia.
- Manter a web e a apresentação de Hoje em ordem personalizada. A ação inversa continua disponível pelas setas ou pelo arraste.

### Acessibilidade

Seguir o [design](../DESIGN.md) nos dois temas. Prever alvos de pelo menos 44 dp, contraste, texto ampliado e linhas de alturas variadas. Desativar **Mover acima** no início e **Mover abaixo** no fim. Com TalkBack, identificar o item e a direção, anunciar “Caminhar, posição 1 de 3” e manter o foco no item movido. Com movimento reduzido, atualizar a posição sem animação.

## 2. O que o widget conta

A pergunta principal é **“O que ainda posso fazer hoje?”**. Usar o dia no fuso da conta e a mesma projeção do SQLite usada por Hoje, incluindo a fila local. Compartilhar o cálculo com o app, sem consultar a API a cada atualização do widget.

| Situação                                                              | Apresentação                                                                                                                                 |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Rotina prevista ou tarefa do dia ainda acionável                      | Uma pendência diária por ocorrência, na ordem manual.                                                                                        |
| Progresso parcial em quantidade ou duração                            | Uma pendência até atingir a meta. Estornar pode reabri-la.                                                                                   |
| Falta registrada                                                      | Sai das pendências e continua contando na taxa. Desfazer a falta pode recolocá-la.                                                           |
| Conclusão, dispensa, pausa aplicável, cancelamento ou fim de vigência | Excluir quando a ocorrência já não estiver disponível para registro.                                                                         |
| Adiamento                                                             | Contar apenas na data efetiva. Evitar duplicar a origem.                                                                                     |
| Tarefa com prazo futuro que já aceita conclusão antecipada            | Omitir até o vencimento. Se já concluída, continua fora no vencimento.                                                                       |
| Atraso ainda recuperável                                              | Mostrar em **Atrasadas**, respeitando a janela e os limites de recuperação.                                                                  |
| Meta semanal em aberto que permite lançamento hoje                    | Contar uma vez em **Semanais**. Em dias distintos, ocultar se hoje já estiver registrado. Em sessões, manter enquanto couber outro registro. |
| Meta semanal atingida, pausada ou sem dia elegível hoje               | Excluir do resumo de ações disponíveis.                                                                                                      |

As três contagens são independentes. Evitar subtrair conclusões do denominador da taxa. Por exemplo, em quatro ocorrências previstas com uma conclusão, uma falta e duas abertas, uma delas parcial, o widget mostra **2 pendentes**. Uma recuperação possível e uma meta semanal disponível aparecem em linhas próprias, sem aumentar esse número.

### Resultado da etapa 2

**A projeção local funciona sem rede.** O [cálculo compartilhado](../packages/core/src/widget.ts) usa as ocorrências de Hoje e o saldo semanal. Uma meta semanal bloqueada para revisão fica fora das ações disponíveis. A situação da linha principal depende apenas da agenda diária. Os [testes do core](../packages/core/src/widget.test.ts) cobrem faltas, dispensas, adiamentos, prazos, recuperações, metas semanais e a mudança de data com horário de verão.

No Android, [a projeção](../apps/mobile/src/data/local/widget-projection.ts) lê o dia, a semana e as filas da conta em uma única transação SQLite, sem solicitar configurações remotas. Uma conta divergente, sincronização inicial incompleta, versão semanal indisponível ou revisões incompatíveis impedem a publicação dos totais. O resultado ausente pede atualização. Um resultado válido com zero continua representando a agenda vazia ou resolvida.

Os [testes locais](../apps/mobile/src/data/local/widget-projection.test.ts) conferem reinício com gravações pendentes, conclusão e desfazer, progresso parcial, estorno, mudança de fuso, troca de conta e respostas tardias. A data expira na próxima virada no fuso da conta. Ao receber uma atualização, invalidar a anterior, inclusive ao sair sem apagar o SQLite. A integração deverá chamar a limpeza ao encerrar ou invalidar a sessão.

**Decisão para a primeira integração.** Começar com totais. O [protótipo nativo independente](../prototypes/android-widget/README.md) usa dados sintéticos e mantém em arquivo privado somente as três contagens, a situação diária, a data, o instante de cálculo, a expiração e o indicador de fila. O aplicativo de teste não recebe credenciais nem nomes. O teste Java cobre o registro em cache e a rejeição de resultados antigos. O provedor Android ainda precisa ser compilado e exercitado em aparelho. A demonstração não está ligada ao SQLite do Habits.

| Questão           | Encaminhamento                                                                                                                                                                                                                                                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Atualização       | Publicar a projeção após eventos locais e sincronização, agrupando mudanças próximas. Ao reativar o provedor, reler o cache. Se vencido, orientar a abrir o app. O launcher pode conservar a tela anterior até o [próximo processamento pelo Android](https://developer.android.com/develop/ui/views/appwidgets/advanced).           |
| Privacidade       | Limpar todas as instâncias na saída e testar a retenção pelo launcher. Manter a opção de exibir nomes adiada até passar pelo [roteiro em aparelho](MANUAL-CHECKS.md#2430-protótipo-do-widget).                                                                                                                                       |
| Compatibilidade   | O protótipo fica fora do projeto Expo. Para integrar o receptor, os recursos e a ponte com o app na etapa 3, será necessário um novo build Android. Proteger a chamada nativa em instalações anteriores e conferir o fingerprint conforme a [D12](DECISIONS.md#d12-builds-e-ota-do-mobile).                                          |
| Exportação futura | A etapa 1 reutilizou a biblioteca de gestos já instalada. Para a etapa 5, avaliar no mesmo build a necessidade de uma ponte para o [seletor de destino do Android](https://developer.android.com/training/data-storage/shared/documents-files). O protótipo não adiciona essa permissão nem depende de uma biblioteca de exportação. |

## 3. Widget na tela inicial

### Adicionar e consultar

Propor um único widget redimensionável. Ao adicioná-lo pelo seletor do Android, iniciar em **Somente totais**. Nas configurações de cada instância, permitir **Mostrar nomes** com aviso de visibilidade na tela inicial. Essa escolha independe das preferências de notificações.

```text
Habits · 11 dez                  Habits · 11 dez
2 pendentes                      2 pendentes
1 atrasada · 1 semanal           Ler 20 páginas
                                 Meditar
Atualizado às 09:40              1 atrasada · 1 semanal
                                 Atualizado às 09:40
```

- Em tamanho compacto, manter os totais, a data e o horário. Havendo espaço e permissão, listar os primeiros nomes diários e indicar **+N pendentes** para os demais. Ajustar à fonte do sistema. Ocultar linhas secundárias zeradas.
- Tocar no conteúdo abre **Hoje** na data atual da conta, mesmo se o app estava em outro dia ou com filtro. Recalcular ao abrir. Não concluir, dispensar ou editar diretamente pelo widget. Com sessão encerrada, abrir o login.
- Oferecer **Atualizar** se o sistema permitir reler a projeção com segurança. Caso contrário, oferecer **Abrir para atualizar**. Distinguir horário do cálculo local da última sincronização com o servidor.
- Preservar hierarquia, contraste e leitura pelo TalkBack. Usar nomes acessíveis para os controles e respeitar o modo privado também nos anúncios.

### Estados e privacidade

| Estado                                                    | Resposta                                                                                                                                                       |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sem agenda diária                                         | **Nada previsto hoje**. Manter atrasadas e semanais disponíveis.                                                                                               |
| Agenda resolvida                                          | **Tudo concluído** somente se houver previsão e todas as ocorrências previstas estiverem concluídas. Com faltas ou dispensas, usar **Sem pendências de hoje**. |
| Sem rede com base local válida                            | Exibir totais locais, horário e **Alterações pendentes** quando houver fila.                                                                                   |
| Primeira sincronização incompleta ou erro sem base válida | **Abra o Habits para atualizar**. Evitar apresentar zero como fato.                                                                                            |
| Dia vencido ou fuso alterado                              | Invalidar a projeção ao detectar a mudança. Exibir a data absoluta da última leitura até ser possível recalcular. Remover nomes vencidos na atualização.       |
| Saída, sessão invalidada ou troca de conta                | Limpar todas as instâncias e o cache antes de exibir a próxima conta. Voltar a somente totais. Descartar respostas atrasadas.                                  |

Guardar apenas data, horário, contagens, indicadores e os nomes autorizados necessários à exibição. Excluir notas, justificativas, valores, unidades livres, identificação da conta e credenciais. Remover dados da instância ao excluí-la. Avaliar o que o launcher retém após logout e reinício antes de habilitar nomes.

### Viabilidade antes da entrega

- Atualizar após mudanças locais, desfazer, sincronizar, editar a ordem, alterar o fuso ou voltar ao app. Agrupar eventos próximos. Testar a virada do dia e de domingo com o app encerrado. O [agendamento do Android](https://developer.android.com/develop/ui/views/appwidgets/advanced) pode adiar atualizações. Manter a data visível e evitar prometer atualização exata à meia-noite.
- Testar um protótipo em build de desenvolvimento com armazenamento privado e processo encerrado. Se a leitura em segundo plano exigir duplicar regras, usar a última projeção datada e abrir o app para recalcular. Se nomes não puderem ser protegidos, entregar somente totais até resolver a limitação.
- Planejar um novo build Android para registrar o widget. Conforme a [D12](DECISIONS.md#d12-builds-e-ota-do-mobile), conferir o fingerprint antes de distribuir. Investigar também requisitos nativos do arraste e do salvamento de arquivos para evitar builds redundantes. Manter o app funcional em instalações anteriores.

## 4. Dados e formatos de exportação

### Origem e consistência

Propor a mesma exportação online nas duas plataformas, com os dados confirmados no servidor. No Android, aguardar a sincronização da conta antes de começar. Havendo conflito, abrir a revisão e preservar as opções escolhidas. Na web, aguardar gravações em curso. Informar que alterações ainda offline em outro aparelho só entrarão após sincronizar esse aparelho.

- Usar leitura autenticada e aditiva em `/v1`, com escopo por conta em cada consulta. Definir no contrato os campos permitidos, validar entradas e respostas e preservar o protocolo de sincronização existente. Testar API anterior com uma mensagem de indisponibilidade.
- Fixar a referência da leitura na primeira página, incluindo versão dos dados, dia e fuso. Paginar com ordem estável e cursor vinculado à conta, à seleção e à referência. Se uma alteração impedir a leitura consistente, descartar o resultado e oferecer **Gerar novamente**. Avaliar a cobertura da revisão para exclusões, organização e configurações antes de escolher o mecanismo.
- Para CSV, aproveitar o cálculo de [Insights por intervalo](ARCHITECTURE.md#insights-por-intervalo), com contexto suficiente para recuperações e versões de recorrência. Para JSON, ler também os fatos que não entram nos relatórios. Não limitar o histórico completo à janela de uma consulta de Insights.
- Respeitar os limites do D1 e dos Workers. Medir leituras, CPU, tamanho de página e pico de memória com histórico longo. Gerar por partes e validar a conclusão de todas as páginas antes de liberar o arquivo. Evitar links públicos, retenção no servidor e cache HTTP de respostas privadas.
- Excluir dados de autenticação, e-mail, segredos, inscrições push, dispositivos, fila local, conflitos, logs, cursores internos e registros excluídos logicamente. Conservar estornos que façam parte do histórico visível. Verificar referências a origens incorporadas sem recuperar conteúdo apagado.

### JSON para portabilidade

Exportar a conta inteira, inclusive itens encerrados, cancelados, arquivados e agendamentos futuros já gravados. Sem filtro de período. Preservar textos originais, acentos, nulos e precisão numérica. Não materializar ocorrências futuras infinitas.

| Bloco proposto         | Conteúdo mínimo                                                                                                                                     |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Metadados              | Versão do formato, instante de geração em UTC, dia de referência, fuso IANA e contagem por coleção.                                                 |
| Catálogo e organização | Identificadores estáveis dentro do arquivo, nomes, descrições, grupos, ordem, classificação, situação, posição no Histórico e vínculos entre itens. |
| Vigência e regras      | Datas de início e término, prazos, recorrências e suas versões, pausas, adiamentos, metas, unidades e configuração de acompanhamento.               |
| Registros diários      | Conclusões, faltas, dispensas, justificativas, lançamentos quantitativos, correções, estornos e referências de recuperação disponíveis.             |
| Registros semanais     | Definições e vigências das metas, dias, sessões, quantidades, durações, ajustes e estornos vinculados.                                              |

Usar datas civis `YYYY-MM-DD` e instantes ISO 8601 em UTC. Documentar a escala das quantidades e a duração em minutos. Representar conjuntos vazios por listas vazias. Validar o arquivo com um leitor independente e conferir os vínculos e saldos de uma conta sintética. O arquivo contém dados pessoais e não oferece restauração automática.

### CSV para análise

Uma tabela por arquivo. Iniciar em **Ocorrências diárias** e **Últimos 30 dias**, incluindo hoje. Oferecer também **Últimos 90 dias**, **Todo o histórico** e **Personalizado**. Aceitar limites inclusivos até hoje no fuso da conta. Bloquear datas invertidas ou futuras. Exibir a cobertura efetiva antes de salvar.

| Tabela              | Uma linha por                                    | Campos de análise                                                                                                                                            |
| ------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Ocorrências diárias | Ocorrência efetiva no período                    | ID, nome, data original quando conhecida, data efetiva, situação, meta, valor, unidade, data de conclusão, recuperação e participação na taxa.               |
| Metas semanais      | Meta por semana elegível com sábado no período   | ID, nome, domingo, sábado, modalidade, meta, saldo, unidade e resultado.                                                                                     |
| Lançamentos         | Movimento diário ou semanal na data de atividade | ID, item, âmbito, data de atividade, referência da ocorrência ou semana, tipo, variação, unidade, instante e vínculo com o movimento corrigido ou estornado. |

- Separar previsão e atividade. Uma ocorrência de sexta recuperada na segunda pertence à sexta na primeira tabela. Identificar a segunda como data de realização quando houver vínculo comprovado. Não criar outra previsão na segunda. Exportar lançamentos conforme a atividade real, sem inventar movimentos para conclusões binárias.
- Distinguir aberto, concluído, falta, dispensa e perda da janela segundo as regras do core. Identificar o dia em andamento. Excluir dias sem previsão. Não contar origens incorporadas em duplicidade. Manter referências desconhecidas vazias.
- Para metas semanais, explicar na seleção que o filtro considera o sábado. A semana em curso só entra se o sábado já estiver no intervalo e deve ser identificada como aberta enquanto não encerrar. O JSON preserva os registros em andamento.
- Manter métricas de unidades diferentes separadas. Quantidades com até três casas decimais e duração em minutos inteiros. Distinguir zero de campo ausente. Excluir descrições, notas e justificativas do CSV.
- Propor UTF-8 com BOM, cabeçalhos estáveis, separador ponto e vírgula, vírgula decimal e aspas duplicadas dentro de textos. Tratar quebras de linha, separadores e campos interpretáveis como fórmulas, inclusive após espaços e caracteres de controle. Aplicar proteção apenas aos textos, preservando variações numéricas negativas. Seguir as [orientações da OWASP](https://owasp.org/www-community/attacks/CSV_Injection) e testar abertura em planilhas. Informar que textos protegidos podem diferir do original disponível no JSON.

Exemplo de uma ocorrência parcial no dia em andamento, com as colunas propostas para a primeira tabela.

```csv
id;nome;data_original;data_efetiva;situacao;meta;valor;unidade;data_conclusao;recuperada;conta_na_taxa;dia_em_curso
h1;"Ler";2026-12-11;2026-12-11;aberta;20;12;"páginas";;nao;sim;sim
```

## 5. Exportar na web e no Android

1. Em **Ajustes → Dados → Exportar**, mostrar **CSV para planilhas** e **JSON com histórico completo**. Explicar o alcance de cada formato e a necessidade de sincronização. Permitir voltar sem iniciar uma leitura extensa.
2. Para CSV, selecionar tabela e período. Para JSON, ocultar esses campos e destacar a inclusão de descrições e justificativas. Exibir o aviso **Este arquivo pode conter informações pessoais. Salve em um local seguro.**
3. Ao tocar em **Gerar arquivo**, conferir a sessão e a sincronização. Mostrar o andamento por fase e o número de registros processados. Impedir pedidos duplicados e permitir **Cancelar**. Quando não houver linhas, explicar a seleção e permitir salvar o CSV só com cabeçalhos ou o JSON com coleções vazias.
4. Quando pronto, exibir formato, tamanho e contagem de registros. Na web, **Baixar arquivo** inicia o download. No Android, **Salvar arquivo** abre o [seletor de documentos](https://developer.android.com/training/data-storage/shared/documents-files) sem exigir acesso amplo ao armazenamento. Sugerir nomes como `habits-ocorrencias-2026-12-11.csv` e `habits-2026-12-11.json`.
5. Informar **Download iniciado** no navegador e **Arquivo salvo** no Android após confirmação da escrita. Excluir temporários e liberar recursos ao concluir, cancelar, sair da conta ou expirar a sessão. Se o processo for interrompido, limpar temporários abandonados na abertura seguinte.

| Impedimento                             | Como retomar                                                                                           |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Sem rede ou fila pendente               | Mostrar **Sincronizar e tentar novamente**. Manter a seleção enquanto a conta for a mesma.             |
| Dados mudaram ou página falhou          | Descartar a geração incompleta. Reiniciar com nova referência sem acrescentar ao arquivo anterior.     |
| Seletor cancelado                       | Retornar à escolha de destino sem mensagem de erro.                                                    |
| Espaço insuficiente ou falha de escrita | Avisar sobre possível arquivo incompleto, remover o parcial quando permitido e oferecer outro destino. |
| Sessão expirada ou troca de conta       | Interromper, limpar seleção e resultado, exigir autenticação. Nunca entregar o arquivo à nova sessão.  |

## 6. Sequência de implementação

| Etapa                     | Escopo previsto                                     | Condição para avançar                                                                                               |
| ------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 1. Arraste                | Android, com as operações de ordem existentes       | Setas e gesto produzem a mesma ordem nas duas listas e após reconexão.                                              |
| 2. Projeção e viabilidade | Core, Android e protótipo nativo isolado            | Contagens conferidas com Hoje. Registrar limites de atualização, privacidade, dependências e necessidade de build.  |
| 3. Widget                 | Integração Android, configuração e abertura de Hoje | Verificar em launcher real o tamanho, o toque, a atualização e a limpeza entre contas.                              |
| 4. Dados e formatos       | Contracts, core, API e cliente tipado               | Contrato revisado, isolamento comprovado e arquivos de referência válidos com histórico paginado.                   |
| 5. Exportação             | Ajustes na web e no Android                         | Ambas as plataformas produzem dados equivalentes e tratam falhas sem informar sucesso indevido.                     |
| 6. Integração e entrega   | Todas as superfícies e documentação                 | Registrar resultados e limitações, atualizar o roteiro manual e definir a ordem de publicação e o build necessário. |

As etapas 2 e 3 dependem da projeção local. A etapa 4 pode avançar se a validação física do widget estiver bloqueada. Antes de cada etapa, revisar mudanças de pacote, contrato, esquema ou dependência. Para a entrega, seguir o [runbook](DEPLOYMENT.md) após autorização específica, com a API compatível disponível antes dos clientes.

## Matriz mínima de aceite

Usar contas sintéticas distintas e registros identificáveis por conta. Anotar versão, ambiente, volume e resultado. Manter em aberto verificações que dependam de aparelho indisponível.

- [ ] **Ordem.** Testar listas vazias, unitárias, somente semanais e longas. Mover do fim ao início, cancelar, interromper e repetir pelas setas com TalkBack, fonte ampliada e movimento reduzido.
- [ ] **Concorrência.** Reordenar offline, reiniciar, editar em outro cliente, reconectar e conferir a ordem e os saldos sem duplicação ou perda silenciosa.
- [ ] **Paridade.** Conferir o exemplo das quatro ocorrências, conclusão antecipada, dispensa, estorno, pausa, adiamento, fim de vigência e mudança de semana no fuso da conta.
- [ ] **Widget.** Testar duas instâncias com privacidades diferentes, redimensionamento, temas, processo encerrado, economia de bateria, reinício e abertura a partir de um dia passado.
- [ ] **Isolamento.** Trocar de conta e encerrar a sessão durante atualização e geração. Tentar reutilizar um cursor de outra conta. Conferir o launcher, os temporários, as respostas e os logs.
- [ ] **Fidelidade.** Comparar CSV e JSON com os fatos e Insights em ano bissexto, recuperação entre períodos, meta alterada, semana aberta, arquivamento e incorporação.
- [ ] **Arquivos.** Abrir o CSV em Excel e LibreOffice com acentos, aspas, quebras de linha, fórmulas simuladas e estornos negativos. Conferir os textos originais no JSON.
- [ ] **Escala e falhas.** Medir histórico de vários anos, incluindo mais de 366 dias, páginas concorrentes, rede interrompida, cancelamento e falta de espaço. Documentar custos e limites observados.
- [ ] **Compatibilidade.** Testar clientes antigos com a API nova, API antiga com cliente novo e atualização de um Android sem widget para o novo build. Registrar o que exige instalação e o que aceita OTA.
