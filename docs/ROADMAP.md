# Roadmap

Projeto pessoal em uso, com desenvolvimento ocasional. Nada aqui tem prazo nem compromisso: são ideias e pendências registradas para não se perderem. O que já saiu está no [CHANGELOG](../CHANGELOG.md).

## Ciclo de vida de rotinas e tarefas

Planejamento em seis frentes para web e Android. As [regras atuais](ARCHITECTURE.md#regras-dos-hábitos) continuam valendo até a entrega de cada mudança. Os números identificam as frentes. A preservação do histórico e os testes acompanham cada entrega.

### 1. Ciclo de vida

Implementado na versão 2.17.0, ainda sem publicação. Consulte as [regras](ARCHITECTURE.md#ciclo-de-vida) e as [verificações em aparelho](MANUAL-CHECKS.md#2170-routine-lifecycle).

- [x] Permitir rotinas sem término (padrão), com data final ou com duração. O primeiro e o último dia fazem parte do período. Uma rotina de sete dias iniciada em 10/12 termina em 16/12. Só há obrigação nos dias previstos pela recorrência.
- [x] Validar que o término não antecede o início. Manter a data única e o prazo das tarefas sem criar uma segunda data final.
- [x] Encerrar, prorrogar e retomar rotinas. Ao retomar, preservar o intervalo sem atividade. Depois do último dia, não gerar novas ocorrências ou lembretes da rotina.
- [x] Cancelar e reabrir uma tarefa ou fazê-la novamente. Reabrir recupera a mesma pendência. Fazer novamente cria outra ocorrência vinculada ao histórico anterior.
- [x] Pausar uma rotina temporariamente e oferecer modo férias para várias rotinas, com retomada na data escolhida e sem faltas durante a pausa.

### 2. Histórico e organização

Implementado na versão 2.18.0, ainda sem publicação. Consulte as [regras](ARCHITECTURE.md#histórico-e-organização) e as [verificações em aparelho](MANUAL-CHECKS.md#2180-histórico-e-organização).

- [x] Substituir Passados e Arquivados por uma única aba **Histórico** ao lado de **Ativos**. Incluir busca por nome e filtros por tipo e situação.
- [x] Mostrar a situação de cada item. Em Ativos ficam os programados, em andamento, pausados e atrasados que ainda permitem ação. No Histórico ficam tarefas concluídas, canceladas ou expiradas, rotinas encerradas e itens arquivados anteriormente.
- [x] Agrupar registros já vinculados, permitir consultar cada ocorrência e reaproveitar atividades anteriores. Nomes iguais por si só não autorizam uma união.
- [x] Compartilhar a classificação em `packages/core`. Com os mesmos dados, dia e fuso, Hoje e o gerenciamento devem concordar sobre quais pendências ainda podem ser resolvidas.

### 3. Preservação do histórico

Implementado na versão 2.19.0, ainda sem publicação. Consulte as [regras](ARCHITECTURE.md#versões-da-repetição) e as [verificações em aparelho](MANUAL-CHECKS.md#2190-versões-da-repetição).

- [x] Versionar a recorrência. Por padrão, aplicar edições a partir de hoje. Oferecer correção retroativa explícita com prévia do impacto.
- [x] Preservar conclusões, intervalos de pausa e agendas anteriores ao encerrar ou retomar. Validar que uma mudança futura mantém o mapa, as sequências e os Insights dos dias anteriores.

### 4. Exceções e adiamentos

Implementado na versão 2.20.0, ainda sem publicação. Consulte as [regras](ARCHITECTURE.md#exceções-por-ocorrência) e as [verificações em aparelho](MANUAL-CHECKS.md#2200-exceções-e-adiamentos).

- [x] Dispensar uma ocorrência sem penalizar a taxa ou registrar uma falta com justificativa opcional. A falta permanece na contagem.
- [x] Ampliar os tipos de recorrência que aceitam adiamento. Permitir desfazer dispensa, falta e adiamento, restaurando a contagem.

### 5. Atrasados

Implementado na versão 2.21.0, ainda sem publicação. Consulte as [regras](ARCHITECTURE.md#atrasados) e as [verificações em aparelho](MANUAL-CHECKS.md#2210-atrasados).

- [x] Permitir concluir, adiar ou dispensar diretamente em Ativos as pendências acionáveis identificadas na etapa 2.
- [x] Separar o progresso previsto para hoje das pendências recuperadas. Resolver um atraso deve mostrar o ganho separadamente, sem aumentar a meta prevista.
- [x] Definir o destino de atrasos ainda abertos no fim da rotina e de adiamentos para além do término. Validar também o encontro com uma pausa ou com a próxima ocorrência.

### 6. Integração e confiabilidade

Validado localmente na versão 2.21.1, ainda sem publicação. O [ensaio de restauração](DEPLOYMENT.md#ensaio-local-do-ciclo-de-vida) usou dados fictícios. As [verificações em aparelho](MANUAL-CHECKS.md#2211-integração-e-confiabilidade) continuam pendentes.

- [x] Preservar dados existentes e aceitar clientes antigos e alterações offline pendentes. A ausência de término mantém a recorrência atual. Uma edição de cliente antigo deve preservar um término já salvo.
- [x] Sincronizar as mudanças entre SQLite, API e web. Testar reconexão, reenvio de operações e edições concorrentes sem duplicar ou perder registros.
- [x] Atualizar resumos, notificações, prévias, mapa e Insights. Cobrir em testes de regressão o último dia, o dia seguinte, viradas de mês e ano, fusos, pausas, retomadas e conclusões anteriores.
- [x] Antes de publicar mudanças de armazenamento, validar migrações aditivas e restauração em ambiente isolado conforme o [procedimento de implantação](DEPLOYMENT.md).

## Entregas independentes e outras ideias

Sem ordem nem versão definida; a versão só é escolhida quando algo for feito.

- Reordenar por arrastar no Android, oferecer widgets e permitir exportar dados em CSV e JSON.
- Adicionar hábitos quantitativos e metas semanais flexíveis.
- Revisar a interface geral e evoluir Insights com páginas individuais, gráficos e revisão semanal.

- **Marcar hábitos pela notificação:** ações na notificação do mobile (categorias do `expo-notifications`), com um `categoryId` aditivo e os ids dos hábitos pendentes no payload do Expo. Perguntas em aberto: "Marcar todos" ou uma notificação por hábito? Ações em segundo plano precisam de um build novo ou de uma tarefa headless?
- **CPU da API no plano Free (10 ms):** criar o Better Auth uma vez por isolate em vez de por requisição (hoje `createAuth` é chamado em `apps/api/src/http/context.ts`), medir de novo com `wrangler tail habits-api --format json` e `pnpm --filter api cpu-report` ([procedimento](DEPLOYMENT.md#medir-o-tempo-de-login-cpu)). Se não bastar, migrar para o Workers Paid e subir o scrypt para o padrão ([D5](DECISIONS.md#d5-better-auth-dono-único-e-hash-de-senha-leve)).
- **NativeWind 5:** migrar quando sair do RC ([D9](DECISIONS.md#d9-nativewind-4-com-tailwind-3)).
- **TypeScript 7:** só quando o typescript-eslint suportar ([D8](DECISIONS.md#d8-versões-fixadas-de-ferramentas)).
- **Hermes e `Intl`:** confirmar no aparelho que `Intl.DateTimeFormat` com `timeZone` e `formatToParts` funciona no Hermes (usado por `localDateAt` no core); se faltar, criar um fallback no core.

## Pendências de operação

Valem mesmo sem desenvolvimento novo: parte do que já foi feito ainda não está em produção. Comandos em [DEPLOYMENT.md](DEPLOYMENT.md).

- Publicar as versões ainda não implantadas, na ordem do CHANGELOG. A 2.12.0 (`0007`) e a 2.16.0 (`0008`) têm migration: backup e `db:migrate:remote` antes da API. Atualizar o celular antes de criar a primeira tarefa com prazo (2.13.0) e antes de adiar (2.16.0).
- Builds de produção: a 2.9.0 mudou o fingerprint (ícones nativos) e precisa de um build novo (`gh workflow run mobile-build -f profile=production`); as versões seguintes vão por OTA para esse build. A 2.16.3 muda o fingerprint de novo (patches nativos do Expo SDK 57): outro build de produção, e o OTA da 2.16.3 só chega a ele.
- Dependabot para npm (2.16.3): ativar os security updates (`gh api -X PUT repos/$REPO/automated-security-fixes`, ou Settings → Code security → Dependabot security updates) e conferir os itens de [MANUAL-CHECKS.md](MANUAL-CHECKS.md#2163-dependency-updates-and-dependabot) depois do push.
- Configuração inicial do CI/CD, se ainda faltar: ambientes e segredos do GitHub, tokens da Cloudflare, bucket R2, variável do EAS e o [checklist pós-deploy](DEPLOYMENT.md#checklist-pós-deploy).
- Medir a CPU de login em produção de novo depois de mudanças na autenticação.
- Restringir a chave de API do Firebase (`google-services.json`) no Google Cloud Console ao package Android e ao SHA-1 do app.

Verificações manuais pendentes, por versão: [MANUAL-CHECKS.md](MANUAL-CHECKS.md).

## Limitações conhecidas

- Uma conclusão offline ainda não sincronizada pode gerar um lembrete desnecessário.
- Um hábito criado offline e ainda não sincronizado não entra no resumo da manhã.
- Parser de descrição sem listas numeradas e aninhadas, citações, código, títulos e `_itálico_`.
- No mobile, reordenar hábitos é por setas (arrastar fica para depois); a folha "Editar este dia" (`edit-day-sheet.tsx`) ainda desliza com "remover animações".
- Tema claro fora do escopo até ser pedido.
