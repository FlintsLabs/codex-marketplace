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

Choose **one** setup command for your personal vault. For group-only use, skip to [Multiple vaults](#multiple-vaults). Set up each machine separately.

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

## Multiple vaults

Version 1.2 keeps the existing personal profile, settings, drafts, queue and CLI output. There is no migration step. Without a selector, reads and writes still use personal. Do not store checkouts inside each other. Register only repositories you trust. Each vault must have a committed Markdown note under its selected folder.

| Type | Intended audience | Allowed local policies |
| --- | --- | --- |
| personal | Your own notes, experiments and drafts | Original single-vault workflow |
| shared | Specific collaborators | read-only, contribute, read-write |
| team | Project or department | read-only, contribute, read-write |
| organization | Common practices, approved policies and historical knowledge | read-only, contribute |

Every new group starts in manual mode with read-only access unless another policy is explicitly chosen. GitHub repository membership and branch protections govern real access. Use separate private repositories for separate audiences. A folder name, registry entry or local policy cannot protect files from someone with a clone. Configure a staff team with Read on the base repository, grant contribution rights only where needed and require independent review on the default branch. Keep sensitive customer knowledge separate. Include device and backup cleanup in offboarding.

### Register a vault

Run from the marketplace checkout or use the installed script described above. Example names and paths are placeholders. Use lowercase names starting with a letter, then letters, digits or hyphens, up to 40 characters. The names personal and all are reserved.

```sh
node tools/gk.cjs vault list
node tools/gk.cjs vault add handbook organization "/work/handbook"
node tools/gk.cjs connect COMPANY/handbook --vault handbook
node tools/gk.cjs vault add eng team "/work/engineering" --access contribute
node tools/gk.cjs connect COMPANY/engineering --vault eng
node tools/gk.cjs vault init peers shared "/work/new-peers" --access read-write
node tools/gk.cjs status --vault peers
```

The last example initializes a local Git repository with a starter note and no remote. For an existing shared checkout use vault add. Both commands accept `--directory Notes`. To sync, prepare a private repository with an initial commit and matching origin, then connect it. Explicit `mode pull --vault handbook` enables startup updates for that vault after hook trust. Only read-write vaults can use `mode reviewed` or queue a default-branch push.

### Organization registry

Distribute a reviewed JSON file through a restricted onboarding repository. Protect the list itself if project names are confidential. Give each person access only to the repositories they need. Example registry.json with optional numeric repository ID pinning:

```json
{
  "vaults": [
    {"name":"handbook","type":"organization","repository":"COMPANY/handbook","repositoryId":12345},
    {"name":"eng","type":"team","repository":"COMPANY/engineering","knowledgeDirectory":"Notes"},
    {"name":"peers","type":"shared","repository":"COMPANY/peers"}
  ]
}
```

```sh
node tools/gk.cjs discover "/work/onboarding/registry.json"
gh repo clone COMPANY/handbook "/work/handbook"
node tools/gk.cjs join "/work/onboarding/registry.json" handbook "/work/handbook"
```

Use join as an alternative to add plus connect. It checks both effective origin URLs and repository identity before registering. Discovery checks up to 100 entries against the current GitHub account, omits unreachable, public or inaccessible entries and never clones, registers or grants access. An empty result can also indicate a network or authentication problem. Join defaults to read-only and requires GitHub push permission for `--access contribute` or `--access read-write`.

### Retrieve evidence

```sh
node tools/gk.cjs search "order workflow" --all
node tools/gk.cjs search "order workflow" --type team
node tools/gk.cjs search "order workflow" --vault eng --archive
node tools/gk.cjs read "Knowledge/Orders.md" 5 25 --vault eng
```

All-vault and type searches return results and per-vault errors. Up to five matches per vault are ranked by relevance, with organization, team, shared then personal as the tie-break order. Cite the vault, revision and lines. A legacy record in an organization vault may be outdated. Record status, owner, effective date and superseding links explicitly.

Personal and local-only sources search committed HEAD offline. Connected group reads check live GitHub access and use the most recent common commit of the local default branch and its tracked remote branch. A proposal on another branch stays out of search. Run pull on a clean default branch to refresh. Status reports the checkout HEAD. A disconnected group must reconnect to resume group searches. The underlying Git files still exist on disk.

### Share selected lines or promote a finding

```sh
node tools/gk.cjs share "Knowledge/Orders.md" --vault personal --to peers --lines 5-15
node tools/gk.cjs apply REVIEWED_DIGEST --vault peers
node tools/gk.cjs promote "Knowledge/Verified.md" --vault peers --to eng --lines 2-18
node tools/gk.cjs apply SECOND_REVIEWED_DIGEST --vault eng
```

Each preview is local. Check the actual audience and every selected line. Omitting --lines selects the whole file, including metadata. A pattern check rejects some sensitive text and cannot guarantee redaction. Review the resulting digest before applying. If a source or destination changes, preview again. Apply creates a new untracked Markdown file without staging, overwriting or publishing. The local receipt records source and destination revisions and paths. Keep the receipt private. Add suitable attribution, approval status and catalog links in the destination before committing.

For team or organization proposals, use a separate local topic branch based on the current remote default branch. Stage only reviewed note changes and create a single commit. Review `git show HEAD` and the audience before publishing.

```sh
node tools/gk.cjs propose REVIEWED_FULL_SHA --vault eng
```

This publishes the commit to a knowledge/FULL_SHA branch and opens a GitHub pull request. It never merges. If PR creation fails after pushing, inspect the branch and existing PRs. Use repository review controls for approval. The plugin does not create teams, assign reviewers or change GitHub settings.

### Manage local state

Each named vault keeps its own settings, queue, lock, preview receipts and drafts in ~/.config/flabs-knowledge/vaults/NAME/. Never sync this directory. One vault failing does not stop the next. Hooks have a shared time budget and report deferred work. Inspect failed vaults with status and retry explicitly. To unregister a named vault, first resolve any pending approval, then run `node tools/gk.cjs vault remove NAME`. This moves its state into retired/ and leaves the checkout intact. It neither revokes GitHub access nor erases local copies. To change a local policy, unregister and register the checkout again after reviewing the archived state.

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

Keep ~/.config/flabs-knowledge/ private. profile.json selects the vault, connection.json pins the remote, sync.json holds the mode, approved.json holds one approval and inbox/ contains drafts. Never share this directory. For a personal vault change, cancel any pending approval, disconnect, then back up and move the old settings directory before setting up a fresh profile. Legacy profiles keep local search but require explicit connection and re-selection of the desired mode. Resolve old queues manually. A leftover sync.lock requires checking the recorded PID before cleanup.

Upgrade the marketplace, reinstall the plugin, review hooks and start a new chat. Updating the plugin does not update your notes.

## Development

From the repository root run `node --test tools/tests/knowledge.test.cjs tools/tests/profiles.test.cjs tools/tests/multivault.test.cjs`. The suite uses isolated temporary Git repositories. Increment plugin.json version for a new release.
