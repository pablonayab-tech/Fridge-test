# Fridge-test: instrucciones para Claude

## Qué es este proyecto
- PWA servida con GitHub Pages (`index.html`, `sw.js`, `manifest.json`) y Supabase como backend.
- MVP: inventario de la nevera con caducidades + lista de la compra, por hogares, con aviso push diario.
- Sin paso de compilación: JS plano (`app.js`), supabase-js copiado en `vendor/`.
- Base de datos en `supabase/migrations/` (el usuario lo pega en el SQL Editor; no hay CLI de Supabase).
  Cambios de esquema = migración nueva, idempotente, nunca editar una ya aplicada.
- Configuración de Supabase paso a paso: `docs/PUESTA-EN-MARCHA.md`.
- La app se compartirá entre los miembros de un hogar y probablemente se comercializará:
  diseña con login y multiusuario (hogares) desde el principio, con RLS en todas las tablas de Supabase.

## Cómo trabajar
- Responde al usuario en español, con pasos sencillos.
- Trabaja en una rama y abre un Pull Request; no hagas push directo a `main`.
- Nunca pongas en el repo claves secretas de Supabase (`service_role`) ni claves privadas VAPID.
  La clave publicable de Supabase y la clave pública VAPID sí pueden estar en el cliente.

## Skills y agentes disponibles (de ECC, en `.claude/`)
Úsalos de forma proactiva cuando la tarea encaje:

| Situación | Skill o agente |
| :- | :- |
| Decidir qué construir y por qué | `product-lens`, `product-capability`, `intent-driven-development`, `market-research`, `council` |
| Planificar una funcionalidad o el MVP | `blueprint`, `orch-build-mvp`, agentes `planner` y `architect` |
| Añadir, cambiar o arreglar código con proceso completo | `orch-add-feature`, `orch-change-feature`, `orch-fix-defect`, `orch-refine-code` (usan `orch-pipeline`) |
| Base de datos Supabase / Postgres | `postgres-patterns`, `database-migrations`, agente `database-reviewer` |
| API y lógica de servidor | `api-design`, `backend-patterns`, `error-handling` |
| Seguridad (login, RLS, datos de usuarios) | `security-review`, agentes `security-reviewer` y `silent-failure-hunter` |
| Interfaz y PWA | `frontend-patterns`, `design-system`, `make-interfaces-feel-better`, `accessibility`, agente `a11y-architect` |
| Tooling JS | `vite-patterns`, `typescript-patterns`, agente `typescript-reviewer` |
| Tests y verificación | `tdd-workflow`, `e2e-testing`, `verification-loop`, `browser-qa`, agentes `tdd-guide` y `e2e-runner` |
| Revisión y limpieza | `coding-standards`, `git-workflow`, agentes `code-reviewer`, `refactor-cleaner`, `code-explorer`, `code-architect`, `build-error-resolver`, `performance-optimizer` |
| Publicar y vigilar | `deployment-patterns`, `production-audit`, `canary-watch` |
| Antes de escribir algo desde cero | `search-first` |
| Decisiones de arquitectura | `architecture-decision-records` (guardar en `docs/adr/`) |

Origen, versión y cómo actualizarlos: `.claude/ECC-SOURCE.md`.
