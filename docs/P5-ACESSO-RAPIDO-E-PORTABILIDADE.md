# P5 · Acesso rápido e portabilidade

**Publicado na [2.46.1](#publicação-da-2461).** As verificações em aparelho e no LibreOffice seguem abertas no [roadmap](ROADMAP.md#p5--acesso-rápido-e-portabilidade).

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

Os [testes locais](../apps/mobile/src/data/local/widget-projection.test.ts) conferem reinício com gravações pendentes, conclusão e desfazer, progresso parcial, estorno, mudança de fuso, troca de conta e respostas tardias. A data expira na próxima virada no fuso da conta. Ao receber uma atualização, invalidar a anterior, inclusive ao sair sem apagar o SQLite. A integração limpa as instâncias ao encerrar ou invalidar a sessão.

**Decisão para a primeira integração.** Começar com totais. O [protótipo nativo independente](../prototypes/android-widget/README.md) usa dados sintéticos e mantém em arquivo privado somente as três contagens, a situação diária, a data, o instante de cálculo, a expiração e o indicador de fila. O aplicativo de teste não recebe credenciais nem nomes. O teste Java cobre o registro em cache e a rejeição de resultados antigos. O provedor integrado foi compilado no build 16 e ainda precisa ser exercitado em aparelho. A demonstração não está ligada ao SQLite do Habits.

| Questão         | Encaminhamento                                                                                                                                                                                                                                                                                                             |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Atualização     | Publicar a projeção após eventos locais e sincronização, agrupando mudanças próximas. Ao reativar o provedor, reler o cache. Se vencido, orientar a abrir o app. O launcher pode conservar a tela anterior até o [próximo processamento pelo Android](https://developer.android.com/develop/ui/views/appwidgets/advanced). |
| Privacidade     | Limpar todas as instâncias na saída e testar a retenção pelo launcher. Manter a opção de exibir nomes adiada até passar pelo [roteiro em aparelho](MANUAL-CHECKS.md#2440-widget-android).                                                                                                                                  |
| Compatibilidade | O protótipo fica fora do projeto Expo. A integração do receptor, dos recursos e da ponte com o app exigiu um novo build Android. Proteger a chamada nativa em instalações anteriores e conferir o fingerprint conforme a [D12](DECISIONS.md#d12-builds-e-ota-do-mobile).                                                   |
| Exportação      | A etapa 1 reutilizou a biblioteca de gestos já instalada. A etapa 5 incluiu no mesmo APK uma ponte para o [seletor de destino do Android](https://developer.android.com/training/data-storage/shared/documents-files). O protótipo não adiciona essa permissão nem depende de uma biblioteca de exportação.                |

## 3. Widget na tela inicial

### Adicionar e consultar

A 2.44.0 registra **Habits · Hoje** no seletor de widgets do Android. É preciso instalar um APK que contenha o módulo nativo. Pressione uma área vazia da tela inicial, escolha **Widgets**, procure **Habits** e adicione o widget. Se aparecer **Abra o Habits para atualizar**, toque no cartão para carregar os dados da conta.

```text
11/12 · 09:40                     Habits · 11/12 · 09:40
2 pendências                      2 pendências
1 atrasada · 1 semanal            1 atrasada · 1 semanal
                                  Alterações pendentes
```

- Redimensionar muda a apresentação. Cada instância usa o tema do sistema e oferece uma descrição ao TalkBack. A data segue o fuso da conta. O horário corresponde ao último cálculo local no relógio do aparelho.
- **Tudo concluído** exige uma agenda diária com todas as ocorrências concluídas. **Sem pendências hoje** cobre o dia resolvido com faltas ou dispensas. **Nada previsto hoje** indica ausência de agenda diária. Atrasadas e semanais continuam visíveis quando disponíveis.
- **Alterações pendentes** indica gravações locais aguardando envio ou revisão. O cálculo inclui a fila offline.
- Tocar abre **Hoje** na data atual da conta, limpa a seleção e os filtros anteriores e solicita nova leitura. Sem sessão, o app exige login. O toque não altera registros.
- Todos os tamanhos mostram somente totais. A opção de exibir nomes permanece adiada até avaliar a retenção de dados pelo launcher. Não há lista nominal nem ações de conclusão no widget.

### Atualizações e compatibilidade

O [provedor](../apps/mobile/modules/habits-widget/android/src/main/java/expo/modules/habitswidget/HabitsWidgetProvider.java) lê a projeção gravada pelo app. Alterações próximas são agrupadas. Ao voltar ao app, mudar de dia ou fuso e sincronizar, a projeção pode ser renovada. O Android pode conservar a última imagem até executar a próxima atualização. Ao detectar dados vencidos ou indisponíveis, o provedor orienta a abrir o Habits. Ver [arquitetura](ARCHITECTURE.md#widget-android).

O Expo reconheceu o módulo local e o fingerprint Android mudou. A instalação anterior continua usando seu runtime. O novo widget depende de build nativo conforme a [D12](DECISIONS.md#d12-builds-e-ota-do-mobile). A exportação pelo Metro, os testes da projeção e o teste Java de estado são verificações locais. Faltam a compilação do APK e o [roteiro no launcher](MANUAL-CHECKS.md#2440-widget-android).

## 4. Dados e formatos de exportação

### Origem e consistência

A 2.45.0 implementa a [leitura autenticada e paginada](ARCHITECTURE.md#exportação-de-dados) e a geração local dos arquivos. A exportação considera os registros confirmados no servidor. Alterações offline em outro aparelho só entram após sincronizá-lo.

Usar `readExport(api, { userId, selection, signal, onProgress })` para obter os dados da sessão. O progresso informa páginas e registros lidos, que podem diferir do número de linhas do CSV. Se a conta, o dia, o fuso ou as versões mudarem entre páginas, descartar a leitura e oferecer **Gerar novamente**. Uma API anterior sem a rota gera uma mensagem de indisponibilidade.

Após a última página, percorrer `exportFile(data)` para gerar o conteúdo. O destino deve gravar os trechos na ordem recebida e somente confirmar o arquivo após a conclusão. Não incluir credenciais, e-mail de cadastro, dispositivos, dados de push, fila offline, logs, referências de paginação ou registros apagados. Textos livres podem conter informações pessoais.

### JSON para portabilidade

Exportar a conta inteira, inclusive itens encerrados, cancelados, arquivados e agendamentos futuros já gravados. Sem filtro de período. Preservar textos originais, acentos, nulos e precisão numérica. Não materializar ocorrências futuras infinitas.

| Bloco proposto         | Conteúdo mínimo                                                                                                                                     |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Metadados              | Versão do formato, instante de geração em UTC, dia de referência, fuso IANA e contagem por coleção.                                                 |
| Catálogo e organização | Identificadores estáveis dentro do arquivo, nomes, descrições, grupos, ordem, classificação, situação, posição no Histórico e vínculos entre itens. |
| Vigência e regras      | Datas de início e término, prazos, recorrências e suas versões, pausas, adiamentos, metas, unidades e configuração de acompanhamento.               |
| Registros diários      | Conclusões, faltas, dispensas, justificativas, lançamentos quantitativos, correções, estornos e referências de recuperação disponíveis.             |
| Registros semanais     | Definições e vigências das metas, dias, sessões, quantidades, durações, ajustes e estornos vinculados.                                              |

O formato 1 preserva datas civis `YYYY-MM-DD` e converte os instantes para ISO 8601 em UTC. Em `metadata`, `quantity_scale` vale 1000, de modo que 1250 representa 1,25 unidade. Durações usam minutos inteiros. Cada coleção tem uma contagem em `metadata.counts` e uma lista vazia quando não há registros. O campo `recovery` de uma conclusão informa a origem e o vencimento quando os mesmos dados usados por Insights identificam uma recuperação. Nos demais casos, vale `null`. O arquivo contém dados pessoais e não oferece restauração automática.

### CSV para análise

Uma tabela por arquivo. Iniciar em **Ocorrências diárias** e **Últimos 30 dias**, incluindo hoje. Oferecer também **Últimos 90 dias**, **Todo o histórico** e **Personalizado**. Aceitar limites inclusivos até hoje no fuso da conta. Bloquear datas invertidas ou futuras. Exibir a cobertura efetiva antes de salvar.

| Tabela              | Uma linha por                                    | Campos de análise                                                                                                                                                        |
| ------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Ocorrências diárias | Ocorrência efetiva no período                    | ID, nome, data original quando conhecida, data efetiva, situação, meta, valor, unidade, data de conclusão, recuperação e participação na taxa.                           |
| Metas semanais      | Meta por semana elegível com sábado no período   | ID, nome, domingo, sábado, modalidade, meta, saldo, unidade e resultado.                                                                                                 |
| Lançamentos         | Movimento diário ou semanal na data de atividade | ID, item, âmbito, data de atividade, referência da ocorrência ou semana, tipo, variação, unidade, instante, ID do lançamento estornado e revisão anterior nas correções. |

- Separar previsão e atividade. Uma ocorrência de sexta recuperada na segunda pertence à sexta na primeira tabela. Identificar a segunda como data de realização quando houver vínculo comprovado. Não criar outra previsão na segunda. Exportar lançamentos conforme a atividade real, sem inventar movimentos para conclusões binárias.
- Distinguir aberto, concluído, falta, dispensa e perda da janela segundo as regras do core. Identificar o dia em andamento. Excluir dias sem previsão. Não contar origens incorporadas em duplicidade. Manter referências desconhecidas vazias.
- Para metas semanais, explicar na seleção que o filtro considera o sábado. A semana em curso só entra se o sábado já estiver no intervalo e deve ser identificada como aberta enquanto não encerrar. O JSON preserva os registros em andamento.
- Manter métricas de unidades diferentes separadas. Quantidades com até três casas decimais e duração em minutos inteiros. Distinguir zero de campo ausente. Excluir descrições, notas e justificativas do CSV.
- O arquivo usa UTF-8 com BOM, cabeçalhos estáveis, separador ponto e vírgula, vírgula decimal e aspas duplicadas dentro de textos. Substituir quebras de linha em textos por espaços, mantendo os originais no JSON. Tratar separadores e campos interpretáveis como fórmulas, inclusive após espaços e caracteres de controle. Aplicar proteção apenas aos textos, preservando variações numéricas negativas. Seguir as [orientações da OWASP](https://owasp.org/www-community/attacks/CSV_Injection) e testar abertura em planilhas. Informar que textos protegidos podem diferir do original disponível no JSON.

Exemplo de uma ocorrência parcial no dia em andamento, com as colunas da primeira tabela.

```csv
id;nome;data_original;data_efetiva;situacao;meta;valor;unidade;data_conclusao;recuperada;conta_na_taxa;dia_em_curso
h1;"Ler";2026-12-11;2026-12-11;aberta;20;12;"páginas";;nao;sim;sim
```

## 5. Exportar na web e no Android

A 2.46.0 mantém a leitura e o arquivo em memória enquanto a seção está aberta. Não cria cópias temporárias no disco do app. Na web, a sessão é conferida novamente antes do download. No Android, a geração exige uma sincronização bem-sucedida e fila sem pendências ou falhas. O cancelamento da exportação preserva as alterações da fila e permite que a sincronização termine.

O módulo local HabitsExport exige um novo APK. O Android entrega ao app somente o destino escolhido. Se a gravação falhar, a remoção do arquivo parcial depende do provedor. A interrupção do processo também pode deixar um arquivo no destino externo. Ver [verificações manuais](MANUAL-CHECKS.md#2460-exportação-de-dados).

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

## Validação local da 2.46.1

- **Android.** Os testes cobrem 250 linhas de alturas diferentes e o descarte da prévia após renomeação. Em SQLite isolado, o reinício e a reconexão preservaram uma renomeação e uma conclusão remotas. Um conflito de ordem semanal manteve saldo e revisão. A projeção do widget indicou duas pendências no exemplo de quatro ocorrências e uma após a dispensa. Passaram os testes Java de estado e gravação e a geração do pacote JavaScript. O ensaio local não incluiu compilação Kotlin nem interação nativa. A compilação foi validada no EAS durante a publicação.
- **Leitura e isolamento.** Com contas sintéticas, as leituras concorrentes respeitaram a conta e a versão. Os testes cobrem expiração de sessão, interrupção, cancelamento, nova tentativa e servidor sem a rota. Uma página vazia após promessa de continuação invalida a leitura. A primeira página pode ser vazia. O protocolo de sincronização continua em 1.
- **Arquivos.** No Edge com perfis isolados e respostas locais simuladas, os downloads reais do CSV diário e do JSON preservaram a seleção. O Excel 16 separou um nome multilinha em duas linhas mesmo entre aspas. Após o ajuste, a importação UTF-8 com ponto e vírgula produziu 12 colunas e uma ocorrência, com acento, aspas e prefixo de fórmula como texto. O JSON manteve a quebra original. Nos CSV gerados pelo core, o Excel leu 11 colunas semanais e 12 de lançamentos, com estorno de −12,501. O LibreOffice não estava instalado.
- **Entrega.** Seguir a [ordem do runbook](DEPLOYMENT.md#mobile-builds-e-updates-eas) e concluir as [verificações manuais](MANUAL-CHECKS.md#2460-exportação-de-dados). Nenhum teste local substitui a atualização sobre um APK anterior.

### Custo da geração

No Windows com Node 24.22.3, o [ensaio reproduzível](DEVELOPMENT.md) usa 20 rotinas diárias de 2022 a 2026, 1.826 dias e 29.216 conclusões. Mediana de três execuções após aquecimento. O maior intervalo mede o tempo sem devolver o controle ao agendador durante a geração.

| Formato    | Registros |     Bytes | Mediana | Maior intervalo |
| ---------- | --------: | --------: | ------: | --------------: |
| CSV diário |    36.520 | 4.174.348 |  200 ms |           24 ms |
| JSON       |    29.236 | 7.426.834 |  242 ms |            7 ms |

A medição parte dos fatos em memória e exclui rede, D1, gravação e custo do seletor. O app mantém fatos e trechos do arquivo em memória durante a geração. A velocidade e o consumo de memória no aparelho precisam de medição própria. Com o limite padrão de 100 fatos, esse volume exigiria 293 páginas, inclusive para um CSV filtrado. Pelo código dos dois lotes, são 16 instruções D1 por página além da autenticação. A latência total e o custo de CPU em produção não foram medidos.

## Publicação da 2.46.1

O [PR 31](https://github.com/Ranieeery/Habits-tracker/pull/31) entregou o P5. O primeiro build Android falhou na configuração do Gradle. O [PR 32](https://github.com/Ranieeery/Habits-tracker/pull/32) declarou a versão das bibliotecas do widget e da exportação. O [deploy final](https://github.com/Ranieeery/Habits-tracker/actions/runs/50720614350) concluiu backup, migrações, API, web, testes de produção e OTA.

O [workflow Android](https://github.com/Ranieeery/Habits-tracker/actions/runs/50721162575) gerou o [APK 2.46.1, build 16](https://expo.dev/accounts/ranieeery/projects/habits/builds/c8b21791-77a7-4e7a-a428-d0173aa085e3) com o mesmo fingerprint da OTA. Instalar o APK sobre o anterior para obter os dois módulos nativos. A validação do produto no launcher substitui o ensaio separado do protótipo.

## Matriz mínima de aceite

Usar contas sintéticas distintas e registros identificáveis por conta. Anotar versão, ambiente, volume e resultado. Manter em aberto verificações que dependam de aparelho indisponível.

- [ ] **Ordem.** Testar listas vazias, unitárias, somente semanais e longas. Mover do fim ao início, cancelar, interromper e repetir pelas setas com TalkBack, fonte ampliada e movimento reduzido.
- [ ] **Concorrência.** Reordenar offline, reiniciar, editar em outro cliente, reconectar e conferir a ordem e os saldos sem duplicação ou perda silenciosa.
- [ ] **Paridade.** Conferir o exemplo das quatro ocorrências, conclusão antecipada, dispensa, estorno, pausa, adiamento, fim de vigência e mudança de semana no fuso da conta.
- [ ] **Widget.** Testar duas instâncias em tamanhos diferentes, redimensionamento, temas, processo encerrado, economia de bateria, reinício e abertura a partir de um dia passado.
- [ ] **Isolamento.** Trocar de conta e encerrar a sessão durante atualização e geração. Tentar reutilizar um cursor de outra conta. Conferir o launcher, os temporários, as respostas e os logs.
- [x] **Fidelidade.** Comparar CSV e JSON com os fatos e Insights em ano bissexto, recuperação entre períodos, meta alterada, semana aberta, arquivamento e incorporação.
- [ ] **Arquivos.** Abrir o CSV em Excel e LibreOffice com acentos, aspas, quebras de linha, fórmulas simuladas e estornos negativos. Conferir os textos originais no JSON.
- [ ] **Escala e falhas.** Medir histórico de vários anos, incluindo mais de 366 dias, páginas concorrentes, rede interrompida, cancelamento e falta de espaço. Documentar custos e limites observados.
- [ ] **Compatibilidade.** Testar clientes antigos com a API nova, API antiga com cliente novo e atualização de um Android sem widget para o novo build. Registrar o que exige instalação e o que aceita OTA.
