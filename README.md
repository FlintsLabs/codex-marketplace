# FlintsLabs Codex Marketplace

Shared Codex plugin marketplace for FlintsLabs skills.

## Reference Only

All FlintsLabs plugins follow the [Reference Only standard](AGENTS.md). Keep third-party work upstream. Store links and compatibility notes here. Review integrations separately before use.

## FlintsLabs Design

[FlintsLabs Design](plugins/flintslabs-design/README.md) adds UX/UI reviews and ten Motion Playground patterns. It runs without third-party plugins.

With the marketplace already configured, run `codex plugin marketplace upgrade flintslabs`, then `codex plugin add flintslabs-design@flintslabs`. Start a new thread to use the skills.

## Structure

```text
.agents/plugins/marketplace.json
plugins/
  flintslabs-design/
    plugin.json
    skills/
    references/
  flabs-knowledge/
    plugin.json
    skills/
  flintslabs-skills/
    .codex-plugin/plugin.json
    skills/
```

## Install

```bash
codex plugin marketplace add FlintsLabs/codex-marketplace --ref main
codex plugin add flintslabs-skills@flintslabs
```

Open a new Codex thread after installing so newly installed skills are loaded.

## Update On Another Machine

```bash
codex plugin marketplace upgrade flintslabs
codex plugin add flintslabs-skills@flintslabs
```

Open a new Codex thread after updating.

## Add A Skill

Create a folder under `plugins/flintslabs-skills/skills/<skill-name>/` with a `SKILL.md` file:

```markdown
---
name: skill-name
description: Use when ...
---

# Skill Name

## Workflow

1. ...
```

Keep skill names lowercase kebab-case and write descriptions that clearly describe when Codex should use the skill.

## Personal, shared, team and organization knowledge

Install [flabs-knowledge](plugins/flabs-knowledge/README.md) separately to search across Git vaults, review selected excerpts and submit proposals to private GitHub repositories. [Set up multiple vaults](plugins/flabs-knowledge/README.md#multiple-vaults). No account with the marketplace publisher is needed.

```sh
codex plugin marketplace upgrade flintslabs
codex plugin add flabs-knowledge@flintslabs
```

Open a new session and ask the Global Knowledge skill to set up your vault. For a first installation, add the marketplace using the Install command above. Each plugin has its own version and release cycle.
