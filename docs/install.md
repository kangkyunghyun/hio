# Install

## Recommended: plugin (command and skill)

The hio plugin bundles the skill, `bin/hio`, and its adapters. Install it from the same GitHub marketplace in Claude Code or Codex; the skill runs the command from the installed plugin directory. This does not put `hio` on your shell's PATH. Use the checkout installer below for a global shell command.

### Claude Code

In Claude Code, add the marketplace and install the plugin:

```text
/plugin marketplace add kangkyunghyun/hio
/plugin install hio@hio
```

### Codex

Add the marketplace, then install hio from Codex's Plugins Directory:

```bash
codex plugin marketplace add kangkyunghyun/hio
```

Open Codex, run `/plugins`, choose hio from the added marketplace, and select **Install plugin**. The installed plugin includes both the skill and the executable. Codex caches it under `~/.codex/plugins/cache/`.

## Checkout installer (shell command and skills)

Clone the repository and run the installer:

```bash
git clone https://github.com/kangkyunghyun/hio ~/.hio && ~/.hio/install.sh
echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc && source ~/.zshrc
```

`install.sh` links `hio` into `~/.local/bin` and the skill into the skill folder of every coding agent it finds on your Mac ([support.md](support.md) lists the folders). `~/.local/bin` is not on the default macOS PATH, hence the second line. The installer only creates symlinks; it never overwrites a file, folder, or link that is already there. It reports conflicts and exits 1. It does not use the network. It also removes old `hand-it-off` skill links that point into this checkout; an old `hand-it-off` command link stays, because that name still runs `hio`.

| Option | Meaning |
|---|---|
| `--claude-only`, `--codex-only`, `--gemini-only`, `--agy-only`, `--grok-only`, `--copilot-only` | link only for these agents (combinable; also without `-only`) |
| `--all` | every agent in the table, found or not |
| `--dry-run` | show what would happen, change nothing |
| `--no-bin` | do not link the command |
| `--bin <dir>` | link the command into another folder (an absolute path) |

`~/.hio/update.sh` fast-forwards the checkout (`--check` only reports whether an update is available; exit 1 if there is one). Installed links point into the checkout, so no relinking is needed. `~/.hio/uninstall.sh` removes only links that point into this checkout. All three scripts call `hio install-skill` and `hio update`.

## Skill-only install

[skills CLI](https://github.com/vercel-labs/skills) installs the skill from GitHub, but not the command:

```bash
npx skills add kangkyunghyun/hio -g -a claude-code -a codex
```

Measured with skills CLI 1.10.1 on macOS in an empty `HOME`, it copied only `skills/hio/SKILL.md` to `~/.agents/skills/hio/` (the folder Codex reads), linked `~/.claude/skills/hio` to that folder for Claude Code, and recorded the install in `~/.agents/.skill-lock.json`. It did not install `bin/hio` or the adapters and does not add anything to PATH. To get the command, use the checkout installer above. Do not run `install.sh` on top of a skill installed with `npx skills`: it leaves the copied skill alone and exits 1. There is no npm package for hio.

## Other agents

Gemini CLI can install the extension:

```bash
gemini extensions install https://github.com/kangkyunghyun/hio
```

Gemini CLI's docs say that for unpaid and Google One users it was replaced by Antigravity CLI on June 18, 2026 ([notice](https://geminicli.com/docs/extensions/)). For agents without skills, paste [snippets/AGENTS.md](snippets/AGENTS.md) into your `AGENTS.md`, `GEMINI.md`, or other instruction file and install the command with the checkout method.

## First run

Run `hio check --app duet`. It checks the app setup and lists only the steps that are still missing, in order (exit 6). Every command that sends or reads runs the same check first and sends nothing until it passes. See [cli.md](cli.md).
