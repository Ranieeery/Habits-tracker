# Roadmap

As prioridades orientam o desenvolvimento ocasional do projeto, sem prazos definidos. O [changelog](../CHANGELOG.md) registra as entregas e a [arquitetura](ARCHITECTURE.md) descreve as regras em vigor.

## P0 · Publicação e verificações em produção

- [x] Recebimento da notificação de teste após a restrição da chave do Firebase, versão ativa e verificação manual de atualizações em Ajustes. Ver [resultados no build 17](MANUAL-CHECKS.md#p6-viabilidade-das-notificações-no-android).
- [x] Conferir reconexão com ações pendentes e contagem de atrasados no resumo da manhã em [conta de teste](MANUAL-CHECKS.md#android-e-web-na-mesma-conta-de-teste).
- [x] Conferir [virada do dia e término inclusivo](MANUAL-CHECKS.md#galaxy-s23-ultra--troca-de-data-e-isolamento) na web e no Android com conta de teste.

## P1 · Redesign e modo claro

As seis etapas foram implementadas e publicadas até a 2.29.0. Ver [changelog](../CHANGELOG.md), [guia de design](../DESIGN.md) e [auditoria de interface](AUDITORIA-UX.md).

- [ ] Concluir as [verificações em aparelho](MANUAL-CHECKS.md) das versões 2.23.0 a 2.29.0, incluindo temas, ordem e Desfazer, Histórico, formulários, mapa, teclado, TalkBack, fonte ampliada e movimento reduzido.

## P2 · Metas quantitativas

As cinco etapas foram implementadas e publicadas até a [2.32.1](https://github.com/Ranieeery/Habits-tracker/actions/runs/50191194738). Ver [plano funcional e validações](P2-METAS-QUANTITATIVAS.md#matriz-mínima-de-aceite).

- [ ] Concluir a [validação manual](MANUAL-CHECKS.md#2321-integração-de-metas) no Android, incluindo TalkBack e notificações reais.

## P3 · Metas semanais flexíveis

As cinco etapas foram implementadas e publicadas até a [2.36.0](https://github.com/Ranieeery/Habits-tracker/actions/runs/50486605157). Ver [plano funcional e validações](P3-METAS-SEMANAIS.md#matriz-mínima-de-aceite).

- [ ] Concluir as [verificações das metas semanais](MANUAL-CHECKS.md#2350-metas-semanais) e dos [avisos](MANUAL-CHECKS.md#2360-avisos-semanais) no Android e na web, incluindo acessibilidade, reconexão e entrega real das notificações.

## P4 · Insights aprofundados

As seis etapas foram implementadas e publicadas até a 2.41.1. Ver [validações](P4-INSIGHTS-APROFUNDADOS.md#matriz-mínima-de-aceite) e [publicação](P4-INSIGHTS-APROFUNDADOS.md#publicação-da-2411).

- [x] Conferir relatórios autenticados de 4 e 12 semanas nos dois clientes e revisão semanal com a API desconectada no Android.
- [x] Conferir a atualização do relatório de quatro semanas após uma edição remota e a reconexão do Android.
- [ ] Conferir TalkBack e demais cenários do [roteiro manual](MANUAL-CHECKS.md#2411-integração-de-insights).

## P5 · Acesso rápido e portabilidade

As seis etapas foram implementadas e publicadas na [2.46.1](P5-ACESSO-RAPIDO-E-PORTABILIDADE.md#publicação-da-2461), build 16. Ver [resultados locais](P5-ACESSO-RAPIDO-E-PORTABILIDADE.md#validação-local-da-2461).

- [x] Conferir arraste e setas com sincronização na web, geração de CSV e cancelamento no seletor Android, downloads de JSON e CSV na web.
- [x] Validar [widget no launcher](MANUAL-CHECKS.md#2440-widget-android) com duas instâncias, redimensionamento, reinserção, abertura de Hoje, troca de data e conta, fila e reconexão.
- [x] Conferir [salvamento local no Android e importação dos três CSVs no LibreOffice](MANUAL-CHECKS.md#2460-exportação-de-dados).
- [ ] Completar [listas longas e acessibilidade](MANUAL-CHECKS.md#2420-ordem-manual-no-android), cenários de expiração e economia de bateria do widget e falha de escrita na exportação.

## P6 · Notificações e experiência offline

**Publicado até a 2.51.0, com validação física parcial.** A revisão e a confirmação permanecem dentro do app. As ações diretas e a atualização da bandeja seguem pendentes conforme o [plano funcional](P6-NOTIFICACOES-E-EXPERIENCIA-OFFLINE.md).

- [x] **1. Regras e paridade.** A 2.47.0 compartilha [conteúdo, validade e ações elegíveis](P6-NOTIFICACOES-E-EXPERIENCIA-OFFLINE.md#1-regras-e-paridade) entre o cron e a leitura local do Android. A entrega permanece inalterada.
- [x] **2. Viabilidade local.** O [ensaio com SQLite e entrega simulada](P6-NOTIFICACOES-E-EXPERIENCIA-OFFLINE.md#resultado-do-ensaio-local) recomenda preservar o push visível e não agendar um segundo resumo.
- [x] **2. Ensaio no Android.** Ver [resultados de publicação, substituição, descarte, retirada e toque](MANUAL-CHECKS.md#p6-viabilidade-das-notificações-no-android).
- [ ] **2. Autenticação e alertas.** Confirmar desbloqueio e ausência de novo som ou vibração na substituição.
- [x] **3. Entrega compatível.** A 2.48.0 identifica avisos por instalação, tipo e dia e evita repetições no app aberto. [Teste com versões mistas](P6-NOTIFICACOES-E-EXPERIENCIA-OFFLINE.md#3-entrega-compatível) concluído localmente.
- [x] **4. Reconciliação no app.** A 2.49.0 inclui [Resumo do dia em Hoje e revisão dos avisos internos](P6-NOTIFICACOES-E-EXPERIENCIA-OFFLINE.md#4-reconciliação-local-e-resumo-da-manhã) com alterações offline no Android.
- [ ] **4. Bandeja do Android.** Após a validação física da etapa 2, confirmar a identificação de cada aviso antes de retirar ou substituir os que continuam presentes.
- [x] **5. Revisão dentro do app.** A 2.50.0 oferece [Revisar e confirmação opcional](P6-NOTIFICACOES-E-EXPERIENCIA-OFFLINE.md#5-ações-na-notificação-android) nos lembretes em primeiro plano, com fila offline e Desfazer.
- [ ] **5. Ação direta na bandeja.** Depende da validação de desbloqueio, identidade e execução segura no Android. Manter o toque padrão até essa decisão.
- [x] **6. Integração local.** A 2.50.1 corrige [concorrência na fila e no envio](P6-NOTIFICACOES-E-EXPERIENCIA-OFFLINE.md#6-integração-e-entrega). Validação automatizada com contas sintéticas e inspeção visual do build 16.
- [x] **6. Entrega.** [Produção e APK 17](P6-NOTIFICACOES-E-EXPERIENCIA-OFFLINE.md#publicação-e-reversão) com runtime compatível. Conferidos no aparelho a versão ativa e o push de teste.
- [x] **6. Fila e resumo.** Conferir Desfazer, retenção da fila após reiniciar o app, resumo e reconexão com a [mesma conta na web e no Android](MANUAL-CHECKS.md#android-e-web-na-mesma-conta-de-teste).
- [ ] **6. Validação física restante.** Exercitar [entrega agendada, troca de conta entre avisos reais, concorrência entre aparelhos e acessibilidade](MANUAL-CHECKS.md#p6-viabilidade-das-notificações-no-android).

## Cartões de Hábitos no Android

A 2.51.0 publicada reúne as ações dentro dos cartões de Ativos e Histórico, incluindo metas semanais.

- [x] Conferir bordas, gráfico, menu, incremento em Ativos e movimentação entre Geral e Arquivados no Android.
- [x] Dispensar atraso com a API desconectada e conferir a alteração nos dois widgets.
- [ ] Completar o [roteiro de cartões](MANUAL-CHECKS.md#2510-cartões-de-hábitos-no-android), incluindo recuperação e adiamento, ocorrências vinculadas, nomes longos e TalkBack.

## Monitoramento e atualizações condicionais

- **CPU da API.** [Medir novamente](DEPLOYMENT.md#medir-o-tempo-de-login-cpu) após mudanças na autenticação, aumento de uso, lentidão recorrente ou erros `exceededCpu`. Se houver pressão persistente sobre o limite, avaliar o reaproveitamento do Better Auth por isolate com isolamento entre requisições. Antes de mudar de plano, revisar a [decisão sobre autenticação](DECISIONS.md#d5-better-auth-dono-único-e-hash-de-senha-leve).
- **NativeWind 5.** Avaliar a migração após a versão estável, conforme a [D9](DECISIONS.md#d9-nativewind-4-com-tailwind-3).
- **TypeScript 7.** Aguardar o suporte do typescript-eslint, conforme a [D8](DECISIONS.md#d8-versões-fixadas-de-ferramentas).
