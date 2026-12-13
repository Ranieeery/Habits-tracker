# Roadmap

As prioridades orientam o desenvolvimento ocasional do projeto, sem prazos definidos. O [changelog](../CHANGELOG.md) registra as entregas e a [arquitetura](ARCHITECTURE.md) descreve as regras em vigor.

## P0 · Publicação e verificações em produção

- [ ] Publicar a 2.21.2 pelo fluxo normal. Conferir a auditoria de dependências no PR, os [testes pós-deploy](DEPLOYMENT.md#checklist-pós-deploy) e a entrega da atualização Android.
- [ ] Confirmar no Google Cloud Console se a chave do Firebase de `google-services.json` está restrita ao pacote Android e ao SHA-1 do certificado de assinatura. Ajustar se necessário.
- [ ] Conferir a versão instalada em Ajustes e executar as [verificações manuais por versão](MANUAL-CHECKS.md). Priorizar reconexão com ações pendentes, virada do dia, término de rotinas e contagem de atrasados no resumo da manhã.

## P1 · Redesign e modo claro

Seguir a [auditoria de interface](AUDITORIA-UX.md) e o [guia de design](../DESIGN.md). Preservar o tema escuro, o roxo, a tipografia e o mapa como parte central da identidade. Validar cada etapa na web e no Android.

1. **Temas e acessibilidade.** Definir tokens compartilhados para os modos claro e escuro. Corrigir contraste de controles vazios, texto no hover, foco e uso do verde. Validar a escala do mapa nos dois fundos antes de aplicar os temas às demais telas.
2. **Hoje e pendências.** Mostrar a primeira ação sem rolagem em telas estreitas. Oferecer ordem personalizada ou pendentes primeiro, preservando a ordem manual dentro dos grupos. Permitir recolher concluídos e dar retorno antes de mover a linha. Avaliar agrupamento por período do dia quando houver horário por hábito.
3. **Desktop.** Dar mais largura ao painel do dia, alinhar indicadores ao mapa e testar uma faixa semanal e Próximos abaixo da grade. Manter os prazos acionáveis e as recuperações separadas da meta.
4. **Criação e edição.** Simplificar os caminhos de Rotina e Tarefa, recolher opções avançadas e manter visíveis a prévia, os erros e a ação de salvar. Preservar o reaproveitamento de tarefas anteriores.
5. **Mapa.** Distinguir dias sem obrigação, zero conclusões, pausas confirmadas e dias perfeitos. Preservar a regra de 80% da sequência. Manter a data visível ao redimensionar e ao voltar para hoje. Avaliar brilho reduzido, mês, trimestre e resumo do período.
6. **Demais telas e acabamento.** Revisar Hábitos, Histórico, Insights e Ajustes nos dois temas. Validar teclado, TalkBack, fonte ampliada e movimento reduzido. Ampliar o suporte a Markdown nas descrições com listas numeradas e aninhadas, citações, código, títulos e itálico com sublinhados.

## P2 · Insights

- [ ] Criar uma página por hábito com gráficos de evolução e detalhes das ocorrências.
- [ ] Oferecer uma revisão semanal que permita comparar o planejado, o concluído e as recuperações.
- [ ] Comparar períodos equivalentes de anos diferentes, respeitando o filtro do mapa.

## P3 · Acesso rápido e portabilidade

- [ ] Reordenar hábitos por arraste no Android, preservando as setas como alternativa acessível.
- [ ] Criar widgets Android para consultar as pendências de hoje.
- [ ] Exportar dados em CSV e JSON.

## P4 · Metas flexíveis

- [ ] Permitir hábitos quantitativos com unidade, meta e registro de progresso parcial.
- [ ] Permitir metas semanais sem exigir dias fixos. Definir como pausas, dispensas e semanas incompletas afetam a taxa, as sequências e o mapa.

## P5 · Notificações e uso offline

- [ ] Reduzir lembretes de ocorrências já concluídas offline e evitar que hábitos recém-criados fiquem de fora do resumo da manhã. Verificar o que o aparelho consegue reconciliar antes da sincronização com a API.
- [ ] Permitir concluir hábitos pela notificação no Android. Decidir entre uma ação coletiva e ações por hábito. Testar com o app fechado e sem rede antes de definir se será necessária uma tarefa em segundo plano ou um novo build. Manter o toque padrão para clientes antigos.

## Monitoramento e atualizações condicionais

- **CPU da API.** [Medir novamente](DEPLOYMENT.md#medir-o-tempo-de-login-cpu) após mudanças na autenticação, aumento de uso, lentidão recorrente ou erros `exceededCpu`. Se houver pressão persistente sobre o limite, avaliar o reaproveitamento do Better Auth por isolate com isolamento entre requisições. Antes de mudar de plano, revisar a [decisão sobre autenticação](DECISIONS.md#d5-better-auth-dono-único-e-hash-de-senha-leve).
- **NativeWind 5.** Avaliar a migração após a versão estável, conforme a [D9](DECISIONS.md#d9-nativewind-4-com-tailwind-3).
- **TypeScript 7.** Aguardar o suporte do typescript-eslint, conforme a [D8](DECISIONS.md#d8-versões-fixadas-de-ferramentas).
