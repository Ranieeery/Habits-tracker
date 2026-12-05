# api

API do Habits: Hono em Cloudflare Workers, banco D1 (SQLite) via Drizzle, autenticação com Better Auth e o cron de lembretes e expurgo. Publicada como o Worker privado `habits-api`, alcançado só pelo gateway da web.

## Scripts

| Script                                                        | O que faz                                                              |
| ------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `dev`                                                         | `wrangler dev` em http://localhost:8787                                |
| `test`, `typecheck`, `lint`                                   | Vitest no workerd, tsc, ESLint                                         |
| `db:generate`, `db:migrate:local`, `db:seed:local`            | Migration a partir do schema, aplicar local, dados de dev              |
| `migrations:check`                                            | Bloqueia migrations destrutivas sem aprovação                          |
| `db:backup:local`, `db:restore:prepare`                       | Export local e preparo de restauração                                  |
| `build:types`                                                 | Declarações `AppType` para o `@habits/api-client`                      |
| `vapid:generate`, `cpu-report`, `auth:generate`, `cf-typegen` | Utilitários (ver [DEVELOPMENT](../../docs/DEVELOPMENT.md#api-appsapi)) |
| `deploy`, `db:migrate:remote`, `db:backup:remote`             | Produção, só com o dono ([DEPLOYMENT](../../docs/DEPLOYMENT.md))       |

## Estrutura

- `src/routes/`, `src/repos/`, `src/http/`, `src/auth/`, `src/push/`, `src/cron/`, `src/db/` (schema, registros, seed).
- `migrations/`: SQL gerado pelo drizzle-kit (aditivo, revisado à mão quando preciso).
- `scripts/`: seed, backup e restauração, guarda de migrations, VAPID, relatório de CPU.
- `test/`: testes de integração no workerd.

Arquitetura em [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md#api); guia para o agente em [CLAUDE.md](CLAUDE.md).

## Organização no desktop

`GET /v1/desktop-organization` retorna a versão, as classificações manuais por ID e as unificações de tarefas da conta. A versão inicial é 0. `PUT` atualiza as classificações se a versão enviada ainda for a atual. Em caso de conflito (`409`), consulte a versão atual antes de tentar salvar novamente.

`POST /v1/desktop-organization/merge-preview` calcula o impacto da unificação sobre as tarefas selecionadas. A prévia compara registros possíveis e concluídos até a data atual da conta e cobre até 25 anos civis. `POST /v1/desktop-organization/merges` confirma a prévia se as versões da organização e dos registros ainda forem atuais. `DELETE /v1/desktop-organization/merges/{merge_id}?version=N` desfaz a unificação.

Antes da data efetiva, a tarefa principal representa as possibilidades das tarefas selecionadas e conta uma conclusão por data. A partir da data efetiva, a agenda e as conclusões da tarefa principal definem a exibição. A confirmação exige que qualquer conclusão das fontes nessa data ou depois também exista na principal. A exclusão reversível preserva os vínculos para restauração. O expurgo remove os vínculos e incrementa a versão. As migrações aditivas 0010 e 0011 armazenam a organização separadamente dos hábitos, das conclusões, dos adiamentos e do feed de sincronização.
