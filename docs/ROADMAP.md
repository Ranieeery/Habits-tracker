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

**Em andamento.** A 2.41.1 passou pela [integração local](P4-INSIGHTS-APROFUNDADOS.md#etapa-6-integração-local). Restam as verificações em aparelho e a publicação autorizada. Ver [matriz de aceite](P4-INSIGHTS-APROFUNDADOS.md#matriz-mínima-de-aceite).

- [x] **1. Regras e dados.** Métricas compartilhadas, consulta paginada na API, leitura na web e projeção offline no Android.
- [x] **2. Detalhe por hábito.** Busca, comparação, linha do tempo, filtros e navegação entre detalhe, dia, semana e mapa.
- [x] **3. Revisão semanal.** Planejado por dia, faltas, recuperações e metas semanais, com Hoje separado.
- [x] **4. Evolução e valores.** Mostrar gráficos acessíveis, médias por unidade, cobertura e frequência de cumprimento por ocorrência e por semana.
- [x] **5. Comparação anual.** Períodos equivalentes, filtros do mapa, composição das amostras e diferenças entre anos.
- [x] **6. Integração local.** Medir custos e validar sincronização, compatibilidade, privacidade e acessibilidade na web.
- [ ] **6. Aparelho e publicação.** Concluir o [roteiro manual](MANUAL-CHECKS.md#2411-integração-de-insights) e conferir a entrega da API, web e Android após autorização.

## P5 · Acesso rápido e portabilidade

- [ ] Reordenar hábitos por arraste no Android, preservando as setas como alternativa acessível.
- [ ] Criar widgets Android para consultar as pendências de hoje.
- [ ] Exportar dados em CSV e JSON.

## P6 · Notificações e experiência offline

- [ ] Reduzir lembretes de ocorrências já concluídas offline e evitar que hábitos recém-criados fiquem de fora do resumo da manhã. Verificar o que o aparelho consegue reconciliar antes da sincronização com a API.
- [ ] Permitir concluir hábitos pela notificação no Android. Decidir entre uma ação coletiva e ações por hábito. Testar com o app fechado e sem rede antes de definir se será necessária uma tarefa em segundo plano ou um novo build. Manter o toque padrão para clientes antigos.

## Monitoramento e atualizações condicionais

- **CPU da API.** [Medir novamente](DEPLOYMENT.md#medir-o-tempo-de-login-cpu) após mudanças na autenticação, aumento de uso, lentidão recorrente ou erros `exceededCpu`. Se houver pressão persistente sobre o limite, avaliar o reaproveitamento do Better Auth por isolate com isolamento entre requisições. Antes de mudar de plano, revisar a [decisão sobre autenticação](DECISIONS.md#d5-better-auth-dono-único-e-hash-de-senha-leve).
- **NativeWind 5.** Avaliar a migração após a versão estável, conforme a [D9](DECISIONS.md#d9-nativewind-4-com-tailwind-3).
- **TypeScript 7.** Aguardar o suporte do typescript-eslint, conforme a [D8](DECISIONS.md#d8-versões-fixadas-de-ferramentas).
