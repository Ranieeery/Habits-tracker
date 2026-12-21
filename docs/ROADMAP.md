# Roadmap

As prioridades orientam o desenvolvimento ocasional do projeto, sem prazos definidos. O [changelog](../CHANGELOG.md) registra as entregas e a [arquitetura](ARCHITECTURE.md) descreve as regras em vigor.

## P0 · Publicação e verificações em produção

- [ ] Validar no aparelho de produção o recebimento da notificação de teste após a restrição da chave do Firebase.
- [ ] Conferir a versão ativa e a atualização manual em Ajustes. Seguir as [verificações em aparelho](MANUAL-CHECKS.md), incluindo reconexão com ações pendentes, virada do dia, término de rotinas e contagem de atrasados no resumo da manhã.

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

- [ ] Confirmar a atualização no aparelho, os relatórios autenticados, o TalkBack e a reconexão conforme o [roteiro manual](MANUAL-CHECKS.md#2411-integração-de-insights).

## P5 · Acesso rápido e portabilidade

**Em andamento.** [Plano funcional e critérios de aceite](P5-ACESSO-RAPIDO-E-PORTABILIDADE.md). Conferir a [reordenação em aparelho](MANUAL-CHECKS.md#2420-ordem-manual-no-android).

- [x] **1. Ordem manual no Android.** A 2.42.0 permite arrastar em Ativos e mantém as setas acessíveis nas duas listas.
- [x] **2. Projeção local e protótipo isolado.** A 2.43.0 calcula pendências e contém os [resultados da avaliação nativa](P5-ACESSO-RAPIDO-E-PORTABILIDADE.md#resultado-da-etapa-2).
- [ ] **2. Verificação em aparelho.** Compilar e testar o [protótipo](../prototypes/android-widget/README.md#testar-com-aparelho) no launcher, incluindo encerramento do processo, troca de conta e privacidade.
- [x] **3. Widget Android.** A 2.44.0 integra [totais redimensionáveis e abertura de Hoje](P5-ACESSO-RAPIDO-E-PORTABILIDADE.md#3-widget-na-tela-inicial). A exibição de nomes fica adiada por privacidade.
- [ ] **3. Validação nativa.** Gerar um APK após autorização e [conferir o widget no launcher](MANUAL-CHECKS.md#2440-widget-android).
- [x] **4. Dados e formatos.** A 2.45.0 implementa a [leitura por conta e a geração de arquivos](P5-ACESSO-RAPIDO-E-PORTABILIDADE.md#4-dados-e-formatos-de-exportação) em JSON e três tabelas CSV.
- [x] **5. Exportação na web e no Android.** A 2.46.0 adiciona [Ajustes → Dados → Exportar](P5-ACESSO-RAPIDO-E-PORTABILIDADE.md#5-exportar-na-web-e-no-android). Falta [validar o seletor em aparelho](MANUAL-CHECKS.md#2460-exportação-de-dados) com um novo APK.
- [x] **6. Integração local.** A 2.46.1 inclui [correções, medições e validação no Edge e no Excel](P5-ACESSO-RAPIDO-E-PORTABILIDADE.md#validação-local-da-2461).
- [ ] **Aceite e entrega.** Concluir os [testes físicos e no LibreOffice](MANUAL-CHECKS.md#2460-exportação-de-dados). A publicação e o novo APK dependem de autorização.

## P6 · Notificações e experiência offline

- [ ] Reduzir lembretes de ocorrências já concluídas offline e evitar que hábitos recém-criados fiquem de fora do resumo da manhã. Verificar o que o aparelho consegue reconciliar antes da sincronização com a API.
- [ ] Permitir concluir hábitos pela notificação no Android. Decidir entre uma ação coletiva e ações por hábito. Testar com o app fechado e sem rede antes de definir se será necessária uma tarefa em segundo plano ou um novo build. Manter o toque padrão para clientes antigos.

## Monitoramento e atualizações condicionais

- **CPU da API.** [Medir novamente](DEPLOYMENT.md#medir-o-tempo-de-login-cpu) após mudanças na autenticação, aumento de uso, lentidão recorrente ou erros `exceededCpu`. Se houver pressão persistente sobre o limite, avaliar o reaproveitamento do Better Auth por isolate com isolamento entre requisições. Antes de mudar de plano, revisar a [decisão sobre autenticação](DECISIONS.md#d5-better-auth-dono-único-e-hash-de-senha-leve).
- **NativeWind 5.** Avaliar a migração após a versão estável, conforme a [D9](DECISIONS.md#d9-nativewind-4-com-tailwind-3).
- **TypeScript 7.** Aguardar o suporte do typescript-eslint, conforme a [D8](DECISIONS.md#d8-versões-fixadas-de-ferramentas).
