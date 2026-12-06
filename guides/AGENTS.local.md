---
trigger: always_on
---

# Global Skills Usage Rule

- In addition to the directly loaded global skills in `~/.gemini/config/skills/`, 350+ stack/domain skills are indexed in `~/.gemini/config/skills/global-skills-catalog/index.md` and stored under `~/.gemini/config/skills/global-skills-catalog/library/<skill>/SKILL.md`.
- Whenever a task involves a specific language, framework, database, cloud service, DevOps tool, testing tool, or AI/ML library, check `global-skills-catalog/index.md` (or read `library/<skill>/SKILL.md` directly via `view_file` / `read_slices`) and follow its guidance before implementing.
