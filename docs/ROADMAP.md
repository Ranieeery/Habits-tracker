# Roadmap

As prioridades orientam o desenvolvimento ocasional do projeto, sem prazos definidos. O [changelog](../CHANGELOG.md) registra as entregas e a [arquitetura](ARCHITECTURE.md) descreve as regras em vigor.

P0 a P6 estão encerrados no escopo funcional. A prioridade agora é a [etapa final de qualidade](#etapa-final-de-qualidade).

## P0 · Publicação e verificações em produção

- [x] Recebimento da notificação de teste após a restrição da chave do Firebase, versão ativa e verificação manual de atualizações em Ajustes. Ver [resultados no build 17](MANUAL-CHECKS.md#p6-viabilidade-das-notificações-no-android).
- [x] Conferir reconexão com ações pendentes e contagem de atrasados no resumo da manhã em [conta de teste](MANUAL-CHECKS.md#android-e-web-na-mesma-conta-de-teste).
- [x] Conferir [virada do dia e término inclusivo](MANUAL-CHECKS.md#galaxy-s23-ultra--troca-de-data-e-isolamento) na web e no Android com conta de teste.

## P1 · Redesign e modo claro

As seis etapas foram implementadas e publicadas até a 2.29.0. Ver [changelog](../CHANGELOG.md), [guia de design](../DESIGN.md) e [auditoria de interface](AUDITORIA-UX.md).

## P2 · Metas quantitativas

As cinco etapas foram implementadas e publicadas até a [2.32.1](https://github.com/Ranieeery/Habits-tracker/actions/runs/50191194738). Ver [plano funcional e validações](P2-METAS-QUANTITATIVAS.md#matriz-mínima-de-aceite).

## P3 · Metas semanais flexíveis

As cinco etapas foram implementadas e publicadas até a [2.36.0](https://github.com/Ranieeery/Habits-tracker/actions/runs/50486605157). Ver [plano funcional e validações](P3-METAS-SEMANAIS.md#matriz-mínima-de-aceite).

## P4 · Insights aprofundados

As seis etapas foram implementadas e publicadas até a 2.41.1. Ver [validações](P4-INSIGHTS-APROFUNDADOS.md#matriz-mínima-de-aceite) e [publicação](P4-INSIGHTS-APROFUNDADOS.md#publicação-da-2411).

- [x] Conferir relatórios autenticados de 4 e 12 semanas nos dois clientes e revisão semanal com a API desconectada no Android.
- [x] Conferir a atualização do relatório de quatro semanas após uma edição remota e a reconexão do Android.

## P5 · Acesso rápido e portabilidade

As seis etapas foram implementadas e publicadas na [2.46.1](P5-ACESSO-RAPIDO-E-PORTABILIDADE.md#publicação-da-2461), build 16. Ver [resultados locais](P5-ACESSO-RAPIDO-E-PORTABILIDADE.md#validação-local-da-2461).

- [x] Conferir arraste e setas com sincronização na web, geração de CSV e cancelamento no seletor Android, downloads de JSON e CSV na web.
- [x] Validar [widget no launcher](MANUAL-CHECKS.md#2440-widget-android) com duas instâncias, redimensionamento, reinserção, abertura de Hoje, troca de data e conta, fila e reconexão.
- [x] Conferir [salvamento local no Android e importação dos três CSVs no LibreOffice](MANUAL-CHECKS.md#2460-exportação-de-dados).

## P6 · Notificações e experiência offline

**Encerrado funcionalmente em 23/12/2026.** A revisão e a confirmação permanecem dentro do app. A 2.52.0 implementa a retirada seletiva de avisos identificados. O toque padrão abre Hoje. Ver [plano funcional](P6-NOTIFICACOES-E-EXPERIENCIA-OFFLINE.md).

- [x] **1. Regras e paridade.** A 2.47.0 compartilha [conteúdo, validade e ações elegíveis](P6-NOTIFICACOES-E-EXPERIENCIA-OFFLINE.md#1-regras-e-paridade) entre o cron e a leitura local do Android. A entrega permanece inalterada.
- [x] **2. Viabilidade local.** O [ensaio com SQLite e entrega simulada](P6-NOTIFICACOES-E-EXPERIENCIA-OFFLINE.md#resultado-do-ensaio-local) recomenda preservar o push visível e não agendar um segundo resumo.
- [x] **2. Ensaio no Android.** Ver [resultados de publicação, substituição, descarte, retirada e toque](MANUAL-CHECKS.md#p6-viabilidade-das-notificações-no-android).
- [x] **3. Entrega compatível.** A 2.48.0 identifica avisos por instalação, tipo e dia e evita repetições no app aberto. [Teste com versões mistas](P6-NOTIFICACOES-E-EXPERIENCIA-OFFLINE.md#3-entrega-compatível) concluído localmente.
- [x] **4. Reconciliação no app.** A 2.49.0 inclui [Resumo do dia em Hoje e revisão dos avisos internos](P6-NOTIFICACOES-E-EXPERIENCIA-OFFLINE.md#4-reconciliação-local-e-resumo-da-manhã) com alterações offline no Android.
- [x] **4. Retirada seletiva no Android.** Implementada na 2.52.0 com [testes locais](../apps/mobile/src/features/notifications/tray.test.ts).
- [x] **5. Revisão dentro do app.** A 2.50.0 oferece [Revisar e confirmação opcional](P6-NOTIFICACOES-E-EXPERIENCIA-OFFLINE.md#5-ações-na-notificação-android) nos lembretes em primeiro plano, com fila offline e Desfazer.
- [x] **6. Integração local.** A 2.50.1 corrige [concorrência na fila e no envio](P6-NOTIFICACOES-E-EXPERIENCIA-OFFLINE.md#6-integração-e-entrega). Validação automatizada com contas sintéticas e inspeção visual do build 16.
- [x] **6. Entrega.** [Produção e APK 17](P6-NOTIFICACOES-E-EXPERIENCIA-OFFLINE.md#publicação-e-reversão) com runtime compatível. Conferidos no aparelho a versão ativa e o push de teste.
- [x] **6. Fila e resumo.** Conferir Desfazer, retenção da fila após reiniciar o app, resumo e reconexão com a [mesma conta na web e no Android](MANUAL-CHECKS.md#android-e-web-na-mesma-conta-de-teste).

### Fechamento funcional do P6

- [x] Conferir o aviso serializado pela API até a leitura local do Android, com [transporte simulado](MANUAL-CHECKS.md#2520--validações-sem-aparelho).
- [x] Validar a retirada seletiva da 2.52.0 com o [APK isolado no Galaxy S23 Ultra](MANUAL-CHECKS.md#p6-viabilidade-das-notificações-no-android).
- [x] Confirmar a entrega de resumo e lembrete pelo Expo e Firebase com o agendador local e o toque padrão em Hoje. Com o app aberto, confirmar retirada offline e preservação do resumo após sincronizar. Ver [ensaio com entrega real](MANUAL-CHECKS.md#2520--entrega-real-no-galaxy).

### Limitações conhecidas do P6

- **Bandeja.** No Galaxy, avisos recebidos em segundo plano chegaram sem identificação suficiente na consulta do Expo. Mesmo após concluir a tarefa, o lembrete pode permanecer até o descarte manual. A retirada automática preserva avisos de origem incerta.
- **Sincronização.** Na primeira rodada, Hoje mostrou 0 de 1 com erro mesmo após a API aceitar a conclusão. Reabrir o app mostrou 1 de 1. Os [testes locais](MANUAL-CHECKS.md#2520--investigação-da-sincronização) reproduziram o aviso de erro após o aceite, mas a consulta local manteve 1 de 1. A causa da divergência na tela permanece em aberto.

## Cartões de Hábitos no Android

A 2.51.0 publicada reúne as ações dentro dos cartões de Ativos e Histórico, incluindo metas semanais.

- [x] Conferir bordas, gráfico, menu, incremento em Ativos e movimentação entre Geral e Arquivados no Android.
- [x] Dispensar atraso com a API desconectada e conferir a alteração nos dois widgets.

## Etapa final de qualidade

A rodada local da 2.52.1 cobre os itens abaixo. Os [resultados e limites do ensaio](MANUAL-CHECKS.md#qualidade-local-da-2521) distinguem o que foi reproduzido daquilo que requer validação física.

- [x] **A · Web.** Conferir os dois temas, larguras, teclado e acessibilidade automática. Corrigir o alvo de toque da marca e incluir um atalho para o conteúdo.
- [x] **B · Consistência.** Comparar períodos e totais, reproduzir leituras antigas após gravações e proteger o cache do Android contra essa concorrência.
- [x] **C · Robustez.** Medir históricos longos, simular falhas de exportação e revisar dependências.
- [x] **D · Documentação.** Consolidar as verificações pendentes por ambiente, preservando os resultados por versão.
- [ ] Concluir a [matriz de validação manual](MANUAL-CHECKS.md#pendências-de-qualidade) com conta de teste. Se Hoje divergir no aparelho, comparar cache, SQLite e etapa da sincronização antes de reiniciar.

## Evoluções futuras

Estas melhorias ficam fora do escopo encerrado do P6.

- **Retirada em segundo plano.** Investigar como identificar a instalação e o aviso original sem depender do texto. Repetir os testes de conclusão offline, sincronização, Desfazer, descarte e troca de conta.
- **Substituição silenciosa.** Retomar se for possível atualizar apenas o aviso ainda visível, sem novo som, vibração ou reaparecimento após descarte.
- **Conclusão direta pela bandeja.** Retomar após comprovar desbloqueio, identidade da conta e execução segura com o processo encerrado. Até lá, manter a confirmação dentro do app.

## Monitoramento e atualizações condicionais

- **CPU da API.** [Medir novamente](DEPLOYMENT.md#medir-o-tempo-de-login-cpu) após mudanças na autenticação, aumento de uso, lentidão recorrente ou erros `exceededCpu`. Se houver pressão persistente sobre o limite, avaliar o reaproveitamento do Better Auth por isolate com isolamento entre requisições. Antes de mudar de plano, revisar a [decisão sobre autenticação](DECISIONS.md#d5-better-auth-dono-único-e-hash-de-senha-leve).
- **NativeWind 5.** Avaliar a migração após a versão estável, conforme a [D9](DECISIONS.md#d9-nativewind-4-com-tailwind-3).
- **TypeScript 7.** Aguardar o suporte do typescript-eslint, conforme a [D8](DECISIONS.md#d8-versões-fixadas-de-ferramentas).
