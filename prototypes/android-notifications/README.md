# Notificações Android · ensaio isolado do P6

Este diretório não integra o bundle do Habits. A simulação usa contas sintéticas e o SQLite em memória. O aplicativo nativo usa o identificador separado `dev.habits.notices`, sem internet, Firebase, autenticação ou acesso aos registros do Habits. Seus botões simulam ações. Nenhum deles altera hábitos.

## Repetir no computador

Com as dependências do projeto disponíveis e Node 24, executar na raiz:

```sh
node prototypes/android-notifications/checks.mjs
```

O [ensaio](checks.mjs) usa a leitura de notificações e o repositório local reais. Os eventos de entrega, o estado da bandeja e a ausência de execução do processo são simulados. A segunda base representa o que o servidor conhece, sem fazer chamadas HTTP. A reabertura do repositório usa a mesma base em memória. Não simula a morte do processo Android.

O último teste descarta uma leitura de aquecimento e mede 50 leituras sequenciais com 50 tarefas na fila. Compara a fila antes e depois. O tempo inclui as consultas e a decisão local. Não inclui inicialização do Android, transporte, apresentação ou ação do usuário. Ver [resultados e decisões](../../docs/P6-NOTIFICACOES-E-EXPERIENCIA-OFFLINE.md#resultado-do-ensaio-local).

## Repetir no aparelho

### Referência do produto

Usar uma instalação de teste do [build 16](../../docs/P5-ACESSO-RAPIDO-E-PORTABILIDADE.md#publicação-da-2461) com conta sintética. Não misturar com a sessão do dono. Registrar a versão ativa em Ajustes e a versão nativa. Seguir o [roteiro do P6](../../docs/MANUAL-CHECKS.md#p6-viabilidade-das-notificações-no-android). Esta referência permite observar a entrega real atual. Não tem as novas ações nem o cálculo da 2.47.0.

### Experimento nativo

Em ambiente com JDK 17, SDK Android 36 e Gradle 8.13, com um aparelho de teste autorizado, executar `gradle installDebug` na pasta deste protótipo. A compilação pode baixar componentes do Gradle. O [manifesto](src/main/AndroidManifest.xml) declara somente a permissão de notificações. O [aplicativo](src/main/java/dev/habits/notices/Probe.java) registra eventos sintéticos no armazenamento privado. Os tempos usam milissegundos desde o início do sistema. Não comparar valores de reinicializações diferentes.

1. Abrir **Habits · Ensaio P6**. Negar a permissão quando disponível e tocar em **Publicar**. Verificar o aviso de permissão. Liberar nas configurações e confirmar que o canal permite som. Desligar Não perturbe apenas se o ambiente de teste já permitir áudio. Não alterar o aparelho pessoal.
2. Tocar em **Publicar** e observar a bandeja. Tocar em **Atualizar sem novo alerta**. Esperar um aviso único com texto atualizado. Registrar se houve segundo som, vibração ou banner. **Conferir estado** consulta as notificações ativas. O retorno de `notify` não comprova exibição.
3. Descartar com o gesto do sistema, voltar e tentar atualizar. Esperar **Ausente, sem republicação**. Repetir rapidamente para observar a corrida entre consulta e atualização. Uma consulta de presença seguida de escrita não é atômica.
4. Publicar de novo, sair da tela e desligar a rede no aparelho de teste. Tocar no corpo do aviso. Esperar abertura da tela. Repetir com o processo encerrado normalmente, por exemplo com `adb shell am kill dev.habits.notices` depois de enviar o app ao fundo. Registrar a diferença entre início a frio e tela já existente.
5. Com bloqueio seguro no Android 12 ou superior, publicar, bloquear e escolher **Simular conclusão**. Cancelar o desbloqueio e conferir que nada foi consumido. Repetir desbloqueando. Esperar um único evento de botão e remoção do aviso. Abrir pelo ícone para consultar o registro. Em versões anteriores ou sem bloqueio seguro, esperar somente **Revisar**.
6. Repetir após encerrar o processo, em economia de bateria, após reinício e após parada forçada pelas configurações. Anotar se o aviso ainda existe antes de tentar interagir. Reabrir manualmente entre ensaios. Não interpretar um aviso ausente após reinício como teste de ação bem-sucedido.
7. Usar **Retirar e limpar** ao terminar. O protótipo não registra dados de contas. Remover apenas o aplicativo de ensaio se desejado.

### Registro por execução

| Campo          | Preencher                                                                                        |
| -------------- | ------------------------------------------------------------------------------------------------ |
| Ambiente       | Data, fuso, Android/API, fabricante, modelo, aplicativo e versão                                 |
| Estado inicial | Tela, processo, rede, economia de bateria, permissão, canal e bloqueio seguro                    |
| Entrega        | Tipo, hora de envio, primeiro recebimento observável e primeira apresentação, quando disponíveis |
| Bandeja        | Quantidade antes/depois, descarte, duração até atualizar e repetição de alerta                   |
| Ação           | Hora do toque, pedido de desbloqueio, início do receptor, abertura de tela e resultado           |
| Resultado      | Observado, divergente ou não exercitado, com a causa e sem dados pessoais                        |

Uma execução nativa bem-sucedida valida apenas as primitivas do Android. A entrega de mensagem só com dados, a tarefa Expo após encerramento e a gravação transacional antes da interface exigem um cliente de teste instrumentado separado. Não habilitar ações de escrita com base apenas neste protótipo.
