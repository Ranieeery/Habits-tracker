# Roadmap

As prioridades orientam o desenvolvimento ocasional do projeto, sem prazos definidos. O [changelog](../CHANGELOG.md) registra as entregas e a [arquitetura](ARCHITECTURE.md) descreve as regras em vigor.

## P0 · Publicação e verificações em produção

- [ ] Validar no aparelho de produção o recebimento da notificação de teste após a restrição da chave do Firebase.
- [ ] Conferir a versão ativa e a atualização manual em Ajustes. Seguir as [verificações em aparelho](MANUAL-CHECKS.md), incluindo reconexão com ações pendentes, virada do dia, término de rotinas e contagem de atrasados no resumo da manhã.

## P1 · Redesign e modo claro

As seis etapas foram implementadas e publicadas até a 2.29.0. Ver [changelog](../CHANGELOG.md), [guia de design](../DESIGN.md) e [auditoria de interface](AUDITORIA-UX.md).

- [ ] Concluir as [verificações em aparelho](MANUAL-CHECKS.md) das versões 2.23.0 a 2.29.0, incluindo temas, ordem e Desfazer, Histórico, formulários, mapa, teclado, TalkBack, fonte ampliada e movimento reduzido.

## P2 · Metas quantitativas

**Etapa 5 em validação.** As interfaces da 2.32.0 e a correção de concorrência da 2.32.1 estão cobertas pelos [testes de integração](P2-METAS-QUANTITATIVAS.md#matriz-mínima-de-aceite). Faltam as verificações em Android físico e a publicação autorizada.

- [x] Definir e testar contratos e regras de precisão, vigência, conclusão, correção, estorno e recuperação.
- [x] Persistir versões e lançamentos no D1 e SQLite e integrar a API com compatibilidade entre versões.
- [x] Integrar a fila offline, o espelho de metas e a resolução de conflitos no Android.
- [x] Oferecer acompanhamento binário, por quantidade ou por duração, com unidade, meta, incremento rápido e registro manual.
- [x] Exibir progresso parcial e histórico de valores, com correção e Desfazer.
- [x] Preservar metas anteriores, conclusões e incrementos concorrentes, inclusive no Android offline.
- [x] Validar Hoje, atrasos, mapa, sequências, Insights e notificações simuladas.
- [x] Ensaiar restauração isolada no D1 local e recuperação da fila em SQLite.
- [ ] Concluir a [validação manual](MANUAL-CHECKS.md#2321-integração-de-metas) no Android, incluindo TalkBack e notificações reais.
- [ ] Após autorização, seguir a [ordem de publicação](DEPLOYMENT.md) e conferir a versão ativa nos clientes.

## P3 · Metas semanais flexíveis

- [ ] Permitir frequência sem dias fixos, como treinar três vezes por semana. Definir quando vários registros no mesmo dia contam como sessões distintas.
- [ ] Permitir acumular quantidade ou duração ao longo da semana, como estudar quatro horas.
- [ ] Definir início da semana e efeitos de pausas, dispensas, semanas incompletas e atrasos nas taxas, sequências e dias perfeitos do mapa.

## P4 · Insights aprofundados

- [ ] Criar uma página por hábito com gráficos de evolução e detalhes das ocorrências.
- [ ] Oferecer uma revisão semanal que compare o planejado, o concluído e as recuperações.
- [ ] Comparar períodos equivalentes de anos diferentes, respeitando o filtro do mapa.
- [ ] Mostrar evolução dos valores, médias por unidade e frequência de cumprimento das metas por ocorrência e por semana.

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
