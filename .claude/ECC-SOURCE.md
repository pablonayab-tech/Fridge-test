# Skills y agentes copiados de ECC

- Origen: https://github.com/affaan-m/ECC (Everything Claude Code), licencia MIT (ver `ECC-LICENSE`).
- Versión: plugin `ecc` 2.2.3, commit `58749dcbb288910eafe63fe521fe4180beb05596` (20 dic 2026).
- Copiados sin modificar: 35 carpetas de `skills/` y 15 archivos de `agents/`.

## Por qué copiados y no como plugin
Las sesiones en la nube de Claude Code (web, iPad, móvil) y los hilos de Projects
no registran los marketplaces declarados en `.claude/settings.json` (`extraKnownMarketplaces`),
ni ejecutan sus hooks. Sí cargan `.claude/skills/`, `.claude/agents/` y `CLAUDE.md` del repo.
Copiar una selección es la forma de que funcionen desde el móvil, versionados en GitHub.

## Qué NO se ha copiado y por qué
- Los hooks de ECC (unos 30 scripts de Node que se ejecutan en cada herramienta): no corren en los hilos de la nube
  y en local añaden puertas que bloquean ediciones (GateGuard), registros de sesión y coste.
- Los servidores MCP y skills que dependen de servicios de pago o externos (firecrawl, exa, fal.ai, Itô, x402...).
- Skills de otros stacks (Django, Rails, Go, Swift, Kotlin...), de vídeo, redes, finanzas, salud, etc.

## Avisos
- `tdd-workflow` tiene un paso opcional que busca `scripts/setup-package-manager.js` de ECC; sin él, se salta.
- Los agentes fijan modelo: `planner` y `architect` usan `opus` (más caro); el resto `sonnet`.

## Cómo actualizar
1. Clona ECC: `git clone --depth 1 https://github.com/affaan-m/ECC /tmp/ecc`
2. Revisa el diff de las carpetas que usamos antes de copiar (son instrucciones que Claude seguirá).
3. Copia: `cp -r /tmp/ecc/skills/<nombre> .claude/skills/` y `cp /tmp/ecc/agents/<nombre>.md .claude/agents/`
4. Actualiza el commit de arriba y abre un PR.
