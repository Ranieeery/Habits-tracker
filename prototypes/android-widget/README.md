# Widget Android · protótipo isolado do P5

Este aplicativo de teste usa o identificador `dev.habits.probe`. Os botões geram contagens sintéticas. Não há permissão de internet, leitura do SQLite do Habits, ponte Expo ou acesso à conta real. A instalação e o projeto Gradle são independentes do app de produção.

## O que verificar

- O [provedor Android](src/main/java/dev/habits/probe/ProbeWidget.java) atualiza todas as instâncias após cada publicação ou limpeza. O toque abre a demonstração. O [manifesto](src/main/AndroidManifest.xml) registra o receptor sem expô-lo a aplicativos externos.
- Uma leitura começa com um ticket efêmero. Antes da troca de conta, saída ou invalidação da sessão, chamar `clear` no mesmo processo. Isso invalida tickets, apaga o arquivo e pede ao launcher que substitua as contagens. Uma leitura nova também invalida a anterior. Na integração, emitir o ticket antes de consultar a projeção e vincular o resultado à sessão ativa.
- O [registro](src/main/java/dev/habits/probe/Snapshot.java) guarda somente data civil, instantes UTC em milissegundos, três totais, estado diário e indicador de sincronização pendente. A gravação usa [AtomicFile](https://developer.android.com/reference/android/util/AtomicFile) no diretório privado excluído de backup. Ao remover a última instância, o provedor limpa o arquivo. Nenhum nome ou identificador de conta vai ao launcher.
- Após o encerramento do processo, uma atualização do provedor pode recuperar o registro sem iniciar JavaScript. Dados ausentes, inválidos ou vencidos exibem uma chamada para abrir o teste. A data da projeção é explícita. O relógio da demonstração usa o fuso do aparelho. No Habits, a projeção deve fornecer o dia e a próxima virada no fuso da conta, invalidando também mudanças de fuso.
- O [agendamento do Android](https://developer.android.com/develop/ui/views/appwidgets/advanced) permite atrasos. O período solicitado é de 30 minutos. O prazo de validade é conferido quando o provedor roda. Até a próxima atualização, o launcher pode conservar o último desenho. Não há alarme exato. Manter apenas totais até verificar a retenção em launchers reais.

## Testar sem o SDK Android

Na pasta deste protótipo, com JDK 17 ou superior, executar os comandos abaixo. Eles cobrem serialização, valores inválidos, expiração, relógio atrasado, troca de sessão, concorrência e reenvio.

```sh
javac --release 17 -encoding UTF-8 -d build/checks src/main/java/dev/habits/probe/Snapshot.java checks/SnapshotTest.java
java -cp build/checks dev.habits.probe.SnapshotTest
```

## Testar com aparelho

Usar um ambiente já preparado com SDK Android 36, JDK 17 e Gradle 8.13 conforme a [compatibilidade do Android Gradle Plugin](https://developer.android.com/build/releases/agp-8-13-0-release-notes). A primeira compilação pode obter componentes do Gradle e do SDK. Na pasta deste protótipo, com um único aparelho de teste autorizado, executar `gradle installDebug`.

1. Adicionar duas instâncias de **Habits · Teste local**. Tocar em uma para abrir o teste. Selecionar **Exemplo com duas pendências** e comparar ambas sem rede.
2. Voltar à tela inicial e encerrar o processo em segundo plano com `adb shell am kill dev.habits.probe`. Adicionar outra instância e conferir a releitura local. Repetir após reiniciar o aparelho.
3. Escolher **Expirar em 10 segundos**. Aguardar o prazo e acionar **Reler cache**. Verificar que todas as instâncias pedem atualização. Repetir aguardando o sistema, sem ação manual, e registrar a demora observada.
4. Escolher **Trocar conta e simular retorno antigo**. O resultado deve ser uma pendência. O retorno tardio com nove deve ser ignorado. Acionar **Sair e limpar**, reler e conferir que os totais sumiram.
5. Publicar outro exemplo, remover todas as instâncias e adicionar uma nova. Confirmar que não resta contagem. Repetir em economia de bateria e com TalkBack.

## Limites da etapa 2

Passaram as verificações Java com JDK 25 e alvo 17, além da leitura sintática dos quatro XML. Compilação Android, entrega do provedor, persistência no aparelho e comportamento do launcher continuam pendentes. Este protótipo usa gravações pequenas serializadas na thread principal. Antes de integrar, medir a latência e garantir serialização das atualizações e limpeza em caso de interrupção.

A etapa 3 precisará incluir o receptor e os recursos do widget num novo build nativo, integrar a projeção à sessão e abrir Hoje no toque. Uma OTA sozinha não registra novos componentes no manifesto. Ver [plano do P5](../../docs/P5-ACESSO-RAPIDO-E-PORTABILIDADE.md).
