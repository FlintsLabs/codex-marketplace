# FlintsLabs Knowledge

Search your own committed Markdown notes and cite exact source lines. Use a local Git checkout or connect it to your own private GitHub.com repository. The marketplace distributes code. There is no default remote or telemetry endpoint. Notes included in model requests are subject to your AI provider's data settings.

## Install

Requires Node.js 22+, Git and a Codex client with plugin support. GitHub sync also needs authenticated Git and GitHub CLI access to the chosen repository. No plugin API key.

```sh
# First setup. If already registered, use codex plugin marketplace upgrade flintslabs
codex plugin marketplace add FlintsLabs/codex-marketplace --ref main
codex plugin add flabs-knowledge@flintslabs
```

Start a new chat and ask “Use Global Knowledge to set up a local vault” or “ตั้งค่าคลังความรู้จาก private repo ของฉัน”. The skill can also help create a new private GitHub repository after approval of the first upload. Review SessionStart and Stop in Settings → Hooks before trusting them. Search and manual commands work without hooks.

## CLI

From a checkout of this marketplace, use the commands below. For an installed plugin, replace `tools/gk.cjs` with `skills/global-knowledge/scripts/gk.cjs` under the installedPath reported by `codex plugin add flabs-knowledge@flintslabs --json`.

Choose **one** setup command per OS account. Set up each machine separately.

```sh
# Existing Git repository containing Knowledge/*.md
node tools/gk.cjs setup "/path/to/your/checkout"

# OR create a new local Git repository with an initial commit and a custom notes directory
node tools/gk.cjs init "/path/to/new-folder" --directory Notes
```

Both commands accept one top-level notes directory, defaulting to Knowledge. Use a new folder with an existing parent for init. Setup never replaces a profile. Search requires committed Markdown. Hidden paths, symlinks, drafts and uncommitted files are excluded. Individual notes are limited to 1 MiB and the Git batch buffer is 32 MiB. Search matches all keywords, returning up to five notes. Use the returned path for read.

```sh
node tools/gk.cjs status
node tools/gk.cjs search "Welcome" --archive
node tools/gk.cjs read "Notes/Welcome.md" 1 20
```

## Optional GitHub sync

Configure Git origin yourself or clone your private repository before setup. Use one standard HTTPS or SSH URL for each direction on github.com. The repository must have a default branch and initial commit. Sync checks the effective fetch and push destinations, name, numeric repository ID, private visibility and default branch. No credentials are written to the plugin profile.

```sh
node tools/gk.cjs connect OWNER/REPO
node tools/gk.cjs verify
node tools/gk.cjs mode manual
```

- **manual** is the default. Explicit pull and push commands remain available after connection.
- **pull** checks for fast-forward updates on startup or resume.
- **reviewed** also pushes one explicitly queued commit at Stop, potentially in another chat on the same account.
- **disconnect** disables plugin sync. It retains the Git remote, vault and drafts. Ordinary Git commands work independently.

Use a clean checkout of the pinned default branch. Only additions or edits to ordinary Markdown under the selected notes directory and Catalog.md can sync. Inspect secrets and permissions yourself. The built-in pattern checks are limited. Inspect and handle deletions, other file types, code updates, merges and conflicts manually. Never force push.

```sh
node tools/gk.cjs pull
# After staging only intended changes, inspecting the full diff and committing:
git show HEAD
git rev-parse HEAD
node tools/gk.cjs queue REVIEWED_FULL_SHA
node tools/gk.cjs push
```

The commit must have a single parent matching the remote tip. Cancel approval with `unqueue`. A failed push retains the queue. Inspect status, destination and Git history before retrying.

## Local state and upgrades

Keep ~/.config/flabs-knowledge/ private. profile.json selects the vault, connection.json pins the remote, sync.json holds the mode, approved.json holds one approval and inbox/ contains drafts. Never share this directory. For a vault change, cancel any pending approval, disconnect, then back up and move the old settings directory before setting up a fresh profile. Legacy profiles keep local search but require explicit connection and re-selection of the desired mode. Resolve old queues manually. A leftover sync.lock requires checking the recorded PID before cleanup.

Upgrade the marketplace, reinstall the plugin, review hooks and start a new chat. Updating the plugin does not update your notes.

## Development

From the repository root run `node --test tools/tests/knowledge.test.cjs tools/tests/profiles.test.cjs`. The suite uses isolated temporary Git repositories. Increment plugin.json version for a new release.
