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

**Em andamento.** A [etapa 1](P3-METAS-SEMANAIS.md#etapa-1-implementada) definiu as regras de dias distintos, sessões, quantidade e duração. A [etapa 2](P3-METAS-SEMANAIS.md#etapa-2-implementada) acrescentou persistência, API e espelho SQLite. A [etapa 3](P3-METAS-SEMANAIS.md#etapa-3-implementada) integrou a fila offline e a revisão de conflitos no Android. A [etapa 4](P3-METAS-SEMANAIS.md#etapa-4-implementada) acrescentou as telas nas duas plataformas. A [etapa 5](P3-METAS-SEMANAIS.md#etapa-5-integração-local) integrou os avisos e passou pelos ensaios locais. Faltam as verificações manuais e a publicação autorizada.

- [x] **1. Regras e contratos.** Definir semana, vigência, contagem, semanas parciais, pausas e dispensas.
- [x] **2. Persistência e API.** Versionar metas e registros por conta, proteger escritas concorrentes e manter compatibilidade.
- [x] **3. Android offline.** Integrar espelho, fila, reconexão e revisão de conflitos.
- [x] **4. Interfaces.** Criar, editar e acompanhar metas na web e no Android, incluindo Hoje, Ativos, detalhe e mapa.
- [x] **5. Integração local.** Validar indicadores, lembretes, restauração, reenvio e versões mistas com dados sintéticos.
- [ ] **Fechamento da etapa 5.** Concluir [validação em aparelho e navegador](MANUAL-CHECKS.md#2360-avisos-semanais), incluindo acessibilidade e entrega real dos avisos. Publicar após autorização, com a API antes dos clientes.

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
