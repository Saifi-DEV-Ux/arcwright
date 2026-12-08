# Arcwright

**Claude thinks. Your agents build. You watch it happen.**

Arcwright turns [Claude Code](https://claude.com/claude-code) into the architect of your project and a team of AI agents into its builders. Claude plans the work, writes a precise spec for each task, and assigns it to an agent with a role and a model it picks for the job: a [Google Antigravity](https://antigravity.google) agent for hard work, or a model running on your own machine (Ollama, LM Studio, vLLM...) for small, precise tasks. It then reviews every change and sends fixes until the work is right. A live console and an interactive map show the whole team at work, and let you steer it.

![Live map: one lane per task, each agent's card beside the files it edited in folder boxes, a live wire to the file being written, and the task that needs you marked in red](docs/images/live-map.png)

<sub>Example: four tasks of a sample plan. The UI agent is writing a file (live wire), the import agent's merge stopped on conflicts and needs you, the geometry agent is back with Claude for changes, and the docs writer waits for the geometry kernel. Each file is marked added (A), modified (M) or being written (•); initials on a chip show other agents that touched it.</sub>

## How it works

```
                        ┌───────────────────────────────┐
                        │          Claude Code          │
                        │        (the architect)        │
                        │  plan → spec → review → fix   │
                        └──────┬─────────┬─────────┬────┘
        arcwright_dispatch     │         │         │   summary, changed files, report
        (role, model, reason)  ▼         ▼         ▼
                ┌──────────────┐ ┌──────────────┐ ┌──────────────┐
                │ Front-end    │ │ Test         │ │ Technical    │   one agent per task,
                │ engineer     │ │ engineer     │ │ writer       │   in parallel
                │ Antigravity  │ │ local model  │ │ Antigravity  │
                │ gemini-4-…   │ │ ollama:qwen… │ │ gemini-3.8-… │
                └──────┬───────┘ └──────┬───────┘ └──────┬───────┘
                       └────────────────┼────────────────┘
                                        ▼
                   your-project/.bridge/   tasks · reports · runs · live timeline
                                        │
                                        ▼
                   Live Console and map   (in your browser, and inside Antigravity IDE)
```

- **A team, not a single bot.** Each task runs as its own agent, named by its role ("Front-end engineer", "Test engineer") and on a model Claude picks for the job, with a one-line reason you can see. Several run at once, and each is credited only with the files it touched.
- **Any model, cloud or local.** Antigravity's models for the hard work; any model on your machine for small tasks, at no cost and without your code leaving the computer. Local servers are found on their own.
- **You decide which models are used.** Claude chooses by default; you can limit it to the models you allow (only local ones, for example) or set one model for every agent.
- **Usage limits handled.** When a model runs out of quota or is rate limited mid-task, Arcwright says so, sets the model aside until it should be back, and Claude hands the task to another model, which builds on what is already done. Claude never takes over the coding itself.
- **A real review loop.** Claude reads every change. With automatic checks on, Arcwright runs each task's tests as soon as its agent finishes and sends failures back to the agent, so Claude reviews work that already passes. Fixes continue the same agent conversation, so the agent keeps its context.
- **You see everything, live.** Specs, every step, results and reviews stream into the console, an interactive map you can zoom and pan, and your editor.
- **Nothing you can't undo.** In git projects every run is checkpointed: real line diffs for each task, and a one-click revert that never overwrites your own later edits.
- **Routing that learns.** A private log of every run and review gives each model a track record on your machine, and Claude picks models on that evidence.
- **Safe by design.** Local agents are confined to the project by a hardened sandbox, your settings live outside the project, the console needs a key, and agent output is framed as data for Claude. See [SECURITY.md](SECURITY.md).
- **Everything on disk, zero dependencies.** Specs, reports, logs and the live timeline live in `.bridge/`. Node 18+ only, on Windows, macOS and Linux.

## Requirements

- [Node.js](https://nodejs.org) 18 or newer
- [Claude Code](https://claude.com/claude-code) (CLI, desktop app or IDE extension)
- For Antigravity agents: [Antigravity](https://antigravity.google), signed in, with its CLI `agy` (it ships with Antigravity at `~/.gemini/bin/agy`)
- For local agents: any local model server, such as [Ollama](https://ollama.com), [LM Studio](https://lmstudio.ai), llama.cpp, vLLM or Jan, with any chat model

You need at least one of the two.

## Install

> **Claude, if the user asked you to install or update Arcwright:** install or update the plugin as shown below, for the user (not for one project). Then, if the user has Antigravity IDE, install or update the Arcwright extension too with the command in [Antigravity IDE extension](#antigravity-ide-extension-optional): it builds the extension from the plugin version just installed, so the editor and the plugin stay on the same version. Finally tell the user to restart Claude Code (or run `/reload-plugins`) and to reload the editor window.

### As a Claude Code plugin (recommended)

In Claude Code, run:

```
/plugin install arcwright --marketplace Saifi-DEV-Ux/arcwright
```

On a Claude Code version older than 2.1.275, add the marketplace first, then install:

```
/plugin marketplace add Saifi-DEV-Ux/arcwright
/plugin install arcwright@arcwright
```

From a terminal, use `claude plugin marketplace add Saifi-DEV-Ux/arcwright` and `claude plugin install arcwright@arcwright`.

The plugin brings the MCP server and the `arcwright` skill, which teaches Claude the architect workflow. Install it for your user (the default), not for a single project, so Arcwright works in every project you open. Then run `/reload-plugins` or restart Claude Code.

### Get updates on their own

Claude Code updates plugins from marketplaces other than Anthropic's only when you turn auto-update on, so do it once after installing:

1. In Claude Code, run `/plugin` and open the **Marketplaces** tab.
2. Select **arcwright** and turn **auto-update** on.

From then on, a few minutes after a session starts, Claude Code fetches new versions and tells you ("Plugin updated: arcwright"); run `/reload-plugins` or start a new session to use them.

Without auto-update, the Live Console shows a line when a newer version is out, and Claude mentions it once per session. To update by hand:

```
claude plugin marketplace update arcwright
claude plugin update arcwright@arcwright
```

If you use the Antigravity IDE extension, update it right after, with the same command that installs it (see [Antigravity IDE extension](#antigravity-ide-extension-optional)), then reload the editor window.

To hear of each release with its notes, watch the repository on GitHub (Watch, Custom, Releases).

If you installed it with `install.ps1` or `install.sh` before, remove that copy first (`install.ps1 -Uninstall` or `./install.sh --uninstall`), or Claude will see every tool twice.

### Upgrading from Antigravity Bridged

Arcwright was called Antigravity Bridged until version 2.0. To move over:

1. Remove the old plugin: `/plugin uninstall antigravity-bridged` (or `claude plugin uninstall antigravity-bridged@antigravity-bridged`), and the old marketplace: `/plugin marketplace remove antigravity-bridged`.
2. Install Arcwright with the command above.
3. In Antigravity IDE, uninstall the "Antigravity Bridged" extension and install Arcwright's (below).

Your projects' `.bridge/` history stays as it is, and your settings, console key and project list are copied from `~/.antigravity-bridged` to `~/.arcwright` the first time Arcwright runs. Claude's tools are now named `arcwright_*`; the old `antigravity_*` names still work.

### With the installer script

For Claude Code setups without plugins, or to run Arcwright from a clone you edit:

```powershell
git clone https://github.com/Saifi-DEV-Ux/arcwright.git
cd arcwright
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

On macOS or Linux, run `./install.sh` instead.

The installer registers the MCP server in Claude Code for your user (`~/.claude.json`, with a backup) and copies the skill to `~/.claude/skills/`. Restart Claude Code afterwards, and keep the cloned folder where it is, since Claude Code runs the server from there. To remove it, run `install.ps1 -Uninstall` (or `./install.sh --uninstall`).

### Antigravity IDE extension (optional)

The Arcwright extension brings the live view into Antigravity IDE or VS Code. The Claude Code plugin carries it; install it once from the plugin's folder (no clone needed). In PowerShell:

```powershell
$p = Get-ChildItem "$env:USERPROFILE\.claude\plugins\cache\arcwright\arcwright" | Sort-Object { [version]$_.Name } | Select-Object -Last 1; node "$($p.FullName)\scripts\package-extension.js" --install
```

On macOS or Linux:

```bash
node "$(ls -d ~/.claude/plugins/cache/arcwright/arcwright/*/ | sort -V | tail -1)scripts/package-extension.js" --install
```

From a clone, `node scripts/package-extension.js --install` does the same.

**Updates:** from version 2.3.0 the extension keeps itself current from the plugin. When Claude Code has updated the plugin and it carries a newer extension, the editor offers **Update**: one click builds it on your machine from the plugin's files (nothing is downloaded), installs it and asks to reload the window. The command `Arcwright: Update Extension from the Claude Code Plugin` checks by hand. The Live Console panel inside the editor always comes from the plugin, so it is current as soon as the plugin is.

## Usage

Open any project in Claude Code and ask for what you want:

> Plan a login page with email and password, then have the agents build it.

> Have a test engineer on my local model write tests for utils.js.

> Have a front-end engineer add dark mode and, at the same time, a technical writer write the README.

Claude will:

1. read your code and split the work into reviewable tasks,
2. write a spec for each one (goal, files, steps, constraints, acceptance checks),
3. assign each task to an agent with a role and a model (and say why that model), in parallel when the tasks touch different files,
4. read the changed files and run the checks itself,
5. approve the work, or send concrete fixes to the same agent.

## Local agents (experimental)

Besides Antigravity, Claude can give tasks to any model running on your own machine. They cost nothing per task and your code never leaves the computer. Claude picks among them by size and abilities: small models get small, precisely specified tasks (tests, docs, a change in one or two files), large ones can take more, and every agent's work is reviewed the same way.

Start your usual local model server, and Arcwright finds it and lists every chat model it serves, whatever the family or size:

| Server | Found at | Model ids |
| --- | --- | --- |
| [Ollama](https://ollama.com) | `127.0.0.1:11434` | `ollama:<model>` |
| [LM Studio](https://lmstudio.ai) | `127.0.0.1:1234` | `lmstudio:<model>` |
| llama.cpp server (or LocalAI) | `127.0.0.1:8080` | `llamacpp:<model>` |
| vLLM | `127.0.0.1:8000` | `vllm:<model>` |
| Jan | `127.0.0.1:1337` | `jan:<model>` |
| KoboldCpp | `127.0.0.1:5001` | `koboldcpp:<model>` |
| text-generation-webui | `127.0.0.1:5000` | `textgen:<model>` |
| GPT4All | `127.0.0.1:4891` | `gpt4all:<model>` |
| Any other OpenAI-compatible server | `AGB_OPENAI_BASE_URL` | `openai:<model>` |

A server on another address: set `AGB_<NAME>_URL`, for example `AGB_LMSTUDIO_URL=http://192.168.1.20:1234/v1` (or `OLLAMA_HOST` for Ollama).

Ask in plain words: *"Have a test engineer on my local model write tests for utils.js."* Or pick a local model in the console to make every agent use it.

How it works: Arcwright runs the agent loop itself. It gives the model a small set of tools (list, read, search, write, exact-snippet edit), runs the calls inside the project, and streams every step to the console and the live map like an Antigravity agent. Models with native tool calling use it; models without it get the tools described in their prompt and answer with JSON, so any chat model can work as an agent (less reliably). The model cannot read or write outside the project, `.git`, `node_modules` or `.env*` files, and gets no terminal unless you allow commands in the console. In plan mode it can only read. Follow-ups continue the same conversation.

Two things help small models: each new conversation starts with a **project map** (the files, the functions and classes each source file defines, and the test command), so the model spends its steps on the task rather than on finding its way around; and a local server takes **one agent at a time** (one model, one GPU), so agents sent to it together wait their turn, shown as "Waiting for Ollama" in the console, instead of slowing each other down.

### Benchmark

The [benchmark](bench/README.md) runs 12 small, real coding tasks through Arcwright exactly as Claude sends them: add tests that catch broken code, fix a bug from a report, rename across files, add validation, write a README, add a CLI flag, convert to async/await, build a form, fix a failing test without touching it, extract a helper, add a config option, implement a function from a spec. Each has an automatic acceptance check.

| Model | Passed first try | Passed within 2 follow-ups | Median time per task | Hardware |
| --- | --- | --- | --- | --- |
| `ollama:qwen3.5:9b` | 12/12 | 12/12 | 62 s | RTX 4070 Laptop (8 GB), 2026-12-02 |

The first model measured is the one on the maintainer's laptop; results for other models and hardware go on the **[leaderboard](bench/LEADERBOARD.md)**. What this does and does not show: a 9B local model reliably handles small, precisely specified tasks in one or two files, which is the work Claude routes to small local agents. The tasks are small, so the benchmark does not measure larger work (features across many files, unclear bugs), where Antigravity's models stay the right choice. Details per task: [bench/results](bench/results/ollama_qwen3.5_9b__rtx-4070-laptop-gpu-8188-mib.md).

**Add your model to the leaderboard:** `npm run bench -- --model <id> --submit` runs the 12 tasks on your machine, updates `bench/LEADERBOARD.md`, and prints a link that proposes your result on GitHub (a fork and a pull request, in two clicks). It sends nothing by itself; the result shows your GPU, CPU, RAM and OS.

## Agents in their own copy

In a git project, Claude can give a task `isolation: "worktree"`: the agent then works in its own copy of the project (a git worktree under `.bridge/worktrees/`, on a branch `arcwright/<task>`), made from your project as it is at that moment, uncommitted changes included. Several agents can work at once without ever touching each other's files, and your project does not change while they work.

When Claude approves the task, its changes are merged into your project file by file: a file you did not touch meanwhile is simply updated, and one you changed too is merged three-way. If both sides changed the same lines, nothing is written for those files and Claude is told: it can write conflict markers to resolve, take the agent's version (`arcwright_merge`), or ask the agent to adapt. Then the copy and its branch are removed. Reverting a task before it is merged just throws the copy away. Installed `node_modules` are linked into the copy so builds and checks run; other ignored files (such as `.env`) are not copied.

## Plans with dependencies

Claude can send a whole plan at once. A task given `depends_on: ["001", "002"]` waits (**Waiting** in the console) while the tasks it builds on are being done and reviewed, and starts on its own as soon as Claude approves the last of them, so every step builds on reviewed work. Tasks without dependencies run in parallel as before. A waiting task can be cancelled, and its saved settings are signed, so nothing changed in its task file can alter how it starts.

## Sub-agents inside a task

A large task no longer has to be built step by step by one agent. Antigravity agents are told to split a task with independent parts (separate files, modules, screens or test suites) among sub-agents of their own, which work at the same time, each on its own files, while the agent ties the pieces together and runs the checks. Claude helps by listing those parts and their files in the spec. Files the sub-agents change are credited to the task like the agent's own (in a shared folder, unless another task wrote the same file meanwhile), and the console shows each hand-off. Small tasks, and tasks where each step needs the previous one, are still done by the agent alone. Local models have no sub-agents.

## A team for the project

For a plan of several tasks, Claude staffs the project once, before the first task: it reads the project and proposes a small team, sized to it (at most 6 roles, and a role only when it has tasks of its own). Each role has a name, a default model, the files it owns, and a short skill file: the project's conventions for that role, written by Claude, or condensed from a published skill that Claude read in full first. Antigravity roles can also have sub-agent profiles, so the sub-agents they start get their own instructions instead of improvised ones.

You see the team and approve it before anything starts; Claude then saves it with `arcwright_team` in `.bridge/team/` and sends tasks by role. At the start of every task for a role, the agent reads that role's skills. The team file is signed and records a hash of each skill file: if anything changes them outside Arcwright (an agent could try, to steer every later agent), tasks for a role are refused until Claude has checked the files and saved the team again. Small jobs need no team.

**Lessons.** When Claude reviews a role's work and finds a mistake that could come back (a convention missed, a pattern done wrong), it adds one line to that role's skill, so the next agent in the role does not repeat it. A role keeps at most 15 lessons, then Claude folds them into its conventions. You can turn lessons off in the console's settings.

**The Team tab.** The console shows the team as an org chart: you on top, with the tasks that need you; Claude under you, with its review queue; then each role with what it is working on, its skills and lesson count, and the sub-agents its agent started, live. Open a role to read its skill files and their history (who changed what, when, and why), and undo any change.

![Team tab: you, then Claude with one report in its review queue, then a Core developer and a UI developer with their models, files, skills and lesson count; the UI developer's three sub-agents are working](docs/images/team.png)

## Automatic checks

Claude can give each task the commands that prove it works: its tests, a build, a linter (`checks: ["npm test"]`). Turn on **Automatic checks** in the console's agent settings, and:

1. As soon as an agent finishes, Arcwright runs the task's checks in the project and shows each one live, in the transcript and on the map.
2. If one fails, Arcwright sends the failure (command, exit code, the end of its output) back to the same agent, in the same conversation, without waiting for Claude (once by default, up to 3 times with `auto_fix`).
3. Claude then gets the task with each check marked PASS or FAIL, so it reviews work that already passes. Local agents, which cannot run commands unless you allow it, finally get test feedback.

Checks run code the agent wrote, so they are off until you turn them on, and the console asks you to confirm. They are not run when the agent changed files that run code (`package.json`, workflows, config files, hooks): Claude reads those first and runs the checks itself. The commands are signed when Claude sets them, so one changed in the task file is never run. Commands run without your secrets in their environment and are stopped with every process they started.

When automatic checks are off, Claude is told the commands and runs them during review, as before.

## Diffs, rollback and track record

**Checkpoints.** In a git project, Arcwright saves the project's files before and after every run as private commits (`refs/arcwright/...`), without touching your index, branch or working tree. Each result then shows the lines added and removed per file, and Claude gets the `git diff` range to read exactly what the agent changed. The console shows the totals on each task.

**Rollback.** When a task went wrong, Claude (`arcwright_rollback`) or you (**Revert task** in the console) can put every file it changed back as it was before it started. A file edited since the task finished is left as it is and listed, so your own later work is never lost by accident.

**Track record.** Arcwright keeps a log of each run and review on your machine (`~/.arcwright/runs.ndjson`: numbers only, no code, paths or titles). From it, `arcwright_models` tells Claude how each model has done here: tasks approved on the first try, checks passed, time per run, so Claude routes on evidence. The console's models list shows each model's first-try record, and the task view shows how many tokens the agents used, and how many of them on local models, instead of Claude.

## Usage limits

Antigravity models have usage quotas, and some (Claude Opus, for example) run out quickly. When an agent's model reaches its limit:

1. Arcwright recognizes the provider's message (quota used up, or rate limited) and marks the run **Usage limit reached** in the console, the map and the IDE, instead of a bare "failed".
2. The model is set aside until it should be back: the time the provider gives, or 5 hours for a quota and 10 minutes for a rate limit. Every level of an Antigravity model (`-high`, `-low`...) counts as one. Claude is refused that model until then, and the console shows "Limit, back 18:20" next to it in the models list.
3. Claude hands the task to another model at once (one you allow, if you limited them), with a reason you can see. The new agent starts a fresh conversation, gets the whole brief, checks what the previous one already did and finishes it. Claude tells you which model took over.
4. If every model you allow has reached its limit, or you set one model for every agent, Claude stops and asks you instead.

If a limit resets sooner, tell Claude and it will use the model again.

## Live Console

It opens on its own with the first task, at `http://localhost:4590`. Ask Claude to call `arcwright_console` for a link, or run `node server/console.js`, which prints one. The link carries the console's key; without it the page shows nothing.

![Transcript: Claude's review asks for changes and adds a lesson to the role's skill, then its fixes and the agent's second run, step by step with timings, beside the agent settings](docs/images/transcript.png)

- **Transcript.** One column, the speaker named on every message: Claude's spec, every step of the agent (read, edit, create, run, think) with its timing, the agent's reply, the files it changed, and Claude's review. Repeated steps fold into one line; files open in a viewer with one click.
- **Live map.** One lane per task in plan order: the agent's card (role, model, current step, clock, whose move it is) and the files it edited, in folder boxes, each marked added, modified, deleted or being written, plus the files it only read. A live wire follows the file the agent is working on, a side lane shows which tasks wait for which, and **N needs you** (or the A key) jumps to the next task waiting for you. Replay any finished task at 1×, 4× or 16×.
  - **A canvas you can move in:** scroll or pinch to zoom, drag to pan, Fit to frame everything. The layout arranges itself to fill the screen as tasks and files arrive.
  - **Hover** an agent to light up its channel and files; **click** it (or one of its folder boxes) for its details: status, whose move it is, what it waits for, model and why Claude chose it, current step, time, the files it edited and read with what happened to each, and Open transcript, Follow (the camera follows it) or Stop.
  - Fully usable from the keyboard: Tab to each agent, Enter for details, arrows to move, + and - to zoom, F to fit, A for the next task that needs you.
- **Agent settings.** By default Claude chooses a model for each task and says why. Tick the models Claude may use to limit its choice (only local models, for example), or set one model for every agent. Also: the mode, whether terminal commands are allowed, automatic checks, and a time limit. Your choices override Claude's, and Claude is told which ones you set.
- **Plan board.** A third view puts every task in a column (Waiting, Working, In review, Done, Stopped), with the tasks each one waits for, so a whole plan reads at a glance; click a card to open its transcript.
- **Team.** A fourth view shows the project's team as an org chart (you, Claude and its review queue, each role and its live sub-agents), and each role's skills with their history and an Undo button.
- **Export.** One click saves a task as a single HTML file: its spec, every run and step with timings, checks, Claude's follow-ups and reviews. File contents are left out and paths are relative, so it is safe to attach to a pull request.
- **Control and context.** A stop button, live timers, action and token counters, a stepper for unfinished tasks, a task list you can hide, and history from before the live feed rebuilt from `.bridge/`.
- **Made to be read.** Dark and light themes, keyboard navigation, screen-reader support and WCAG AA contrast.

### Inside Antigravity IDE

<img src="docs/images/ide-panel-light.png" alt="The console in a narrow side panel, light theme: the agent's report, then Finished in 3m 18s with the files it added and modified" width="300" align="right">

The extension in `extension/` puts the work in front of you while you code:

- the Live Console in a panel beside your code, opening on its own when work starts, in the editor's theme,
- a status bar with the agent's current step (`⟳ Front-end engineer: Editing index.html`),
- each file opening as an agent edits it, with the changed lines highlighted,
- notifications when Claude assigns a task, an agent finishes, or Claude approves or asks for fixes,
- a live log in the Output panel (`Arcwright`).

After installing it, reload the window and open the project folder Claude sends tasks for.

<br clear="right">

## Tools

| Tool | What it does |
| --- | --- |
| `arcwright_dispatch` | Assign a new task to an agent. Returns status, the agent's summary, changed files and its report. |
| `arcwright_followup` | Send fixes on a task, in the same agent conversation. With another `model`, hand the task to that model (after a usage limit, or between Antigravity and a local model). |
| `arcwright_wait` | Keep waiting for a task that's still running. |
| `arcwright_get_task` | Status, run history, last result and full report of a task. |
| `arcwright_list_tasks` | All tasks in the project. |
| `arcwright_review` | Record a verdict: `approved` or `changes_requested`, and for a role's task, an optional `lesson` added to the role's skill. |
| `arcwright_export` | Save one HTML file of a task (spec, every step, checks, reviews), without file contents, to attach to a pull request. |
| `arcwright_merge` | Approve a task in its own copy whose merge stopped on conflicts: write conflict markers, or take the agent's version. |
| `arcwright_rollback` | Undo a task: put the files it changed back as they were before it (git projects). |
| `arcwright_cancel` | Stop a running task. |
| `arcwright_team` | The project's team: show it, or save the roles and skills you approved. |
| `arcwright_models` | List every model agents can use: Antigravity's and the local ones, with the models you allow in the project. |
| `arcwright_console` | Start the Live Console if needed and return its URL. |

Options for `dispatch` and `followup`:

| Option | Default | Meaning |
| --- | --- | --- |
| `project_dir` | current folder | Absolute path of the project |
| `agent` | none | Role name of the agent, e.g. `"Front-end engineer"`. Shown in the console and given to the agent as its role |
| `role` | none | Id of a role on the project's team (dispatch only), e.g. `"frontend"`: the agent gets the role's name, default model and skills |
| `model` | **required** for dispatch | Any id from `arcwright_models` (local ones with their prefix, e.g. `ollama:qwen3.5:9b`). A follow-up reuses the task's model; a model you set in the console takes precedence |
| `model_reason` | none | One sentence on why this model fits the task, shown to you on the agent |
| `mode` | `accept-edits` | `accept-edits`, `auto` or `plan` |
| `skip_permissions` | `false` | Let the agent run terminal commands without asking (only when you allow it) |
| `timeout_minutes` | `30` | Hard limit for the run (1 to 240) |
| `ignore_limit` | `false` | Use a model that reached its usage limit earlier, when you say its limit has reset |
| `isolation` | `shared` | `worktree` gives the task its own copy of the project (git projects); approving it merges the changes in |
| `depends_on` | none | Ids of earlier tasks this one builds on (dispatch only). It waits until they are all approved, then starts on its own |
| `checks` | none | Commands that prove the task works, e.g. `["npm test"]` or `[{"name": "build", "command": "npm run build", "timeout_seconds": 300}]` (up to 8). Run by Arcwright when automatic checks are on |
| `auto_fix` | `1` | How many times in a row failed checks go back to the agent before Claude reviews (0 to 3) |
| `wait_seconds` | `300` | How long the call blocks before returning `running` |

## Configuration

Optional environment variables. With the installer script, set them in the `env` block of the server entry in `~/.claude.json`. With the plugin, set them in the environment Claude Code starts from, since the server inherits it.

| Variable | Purpose |
| --- | --- |
| `AGY_PATH` | Full path to `agy` if it isn't in `~/.gemini/bin` or on your `PATH` |
| `AGY_DEFAULT_MODEL` | Model used when neither Claude nor you picked one |
| `AGY_DEFAULT_MODE` | Default execution mode |
| `AGB_CONSOLE_PORT` | Live Console port (default `4590`) |
| `AGB_NO_CONSOLE` | Set to `1` to never start the console automatically |
| `OLLAMA_HOST` | Ollama address for local agents (default `http://127.0.0.1:11434`) |
| `AGB_OLLAMA_NUM_CTX` | Context size for Ollama models, in tokens (default `32768`) |
| `AGB_OLLAMA_THINK` | `1` or `0` to turn a model's thinking on or off (default: the model's own) |
| `AGB_<NAME>_URL` | Another address for a local server: `AGB_LMSTUDIO_URL`, `AGB_LLAMACPP_URL`, `AGB_VLLM_URL`, `AGB_JAN_URL`, `AGB_KOBOLDCPP_URL`, `AGB_TEXTGEN_URL`, `AGB_GPT4ALL_URL` |
| `AGB_OPENAI_BASE_URL` | Any other OpenAI-compatible server, for `openai:<model>` agents |
| `AGB_OPENAI_API_KEY` | Its API key, if it needs one |
| `AGB_LOCAL_CONTEXT_CHARS` | Conversation budget for OpenAI-compatible servers, in characters (default `48000`) |
| `AGB_LIMIT_QUOTA_MINUTES` | How long a model that used up its quota is set aside when the provider does not say (default `300`) |
| `AGB_LIMIT_RATE_MINUTES` | The same for a rate limit (default `10`) |
| `AGB_LOCAL_CONCURRENCY` | How many agents a local model server runs at once (default `1`; `4` for a custom `AGB_OPENAI_BASE_URL` endpoint) |
| `AGB_NO_PROJECT_MAP` | Set to `1` to not give local agents the project map |
| `AGB_PROJECT_MAP_CHARS` | Size of the project map, in characters (default `5000`) |
| `AGB_NO_CHECKPOINTS` | Set to `1` to never save checkpoints (no diffs or rollback) |
| `AGB_LEDGER_FILE` | Where the run log for track records is kept (default `~/.arcwright/runs.ndjson`) |
| `AGB_TIMELINE_MAX_BYTES` | Size at which a project's live timeline starts over, keeping the previous one as `timeline.1.ndjson` (default 50 MB) |
| `AGB_NO_UPDATE_CHECK` | Set to `1` so the console never checks GitHub for a newer version (also off with `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` or `DISABLE_UPDATES`) |

## The `.bridge/` folder

```
.bridge/
├── tasks/
│   ├── 001-login-page.md            spec written by Claude
│   ├── 001-login-page.followup-2.md fixes written by Claude
│   ├── 001-login-page.json          agent, status and run history
│   └── 001-login-page.role.md       the role's skills, for a task given to a team role
├── team/
│   ├── team.json                    roles you approved (signed)
│   └── skills/                      one skill file per role, shared/ for common ones
├── reports/
│   └── 001-login-page.md            report written by the agent
├── runs/                            raw output and logs (safe to delete)
├── timeline.ndjson                  live feed shown in the console
└── config.json                      agent settings you chose in the console
```

Commit it if you want a written history of how your project was built, or add `.bridge/` to `.gitignore`.

## Security

The full model, with its limits, is in [SECURITY.md](SECURITY.md). In short:

- **Local agents stay in the project.** Arcwright checks every path itself on the canonical path (links, junctions, Windows short names and letter case resolved): no `.git`, `node_modules`, credential folders or secret files (`.env*`, keys, `.npmrc`...), no writes to files that instruct agents or run on their own (`CLAUDE.md`, `.claude/`, `.vscode/tasks.json`, git or shell hooks), writes never follow links, and in `.bridge/` an agent touches only its own task and report. No terminal unless you allow commands.
- **Your settings are yours.** They live in `~/.arcwright/`, never in the project, so a cloned repository or an agent cannot turn commands on. Turning them on asks for confirmation.
- **The console needs its key.** It listens on `127.0.0.1`, refuses other sites and host names, and every API call needs a key made fresh at each start and passed in the links Claude and the IDE open.
- **What agents write is framed as data for Claude**, files that run code are flagged in results, and Claude's and your events in the timeline are signed so agents cannot forge them.
- By default Antigravity agents run in `accept-edits` mode; `skip_permissions` (or commands allowed in the console) lets them run any command, so use it only for projects you trust.
- Arcwright sends nothing over the network itself; Antigravity, local model servers and Claude talk to their own services as usual.

## Development

```powershell
npm test
```

```powershell
npm run test:live
```

`npm test` runs the end-to-end suite against a fake `agy` (fast, no quota): dispatch and follow-ups, agent roles and required models, per-agent file credit (including projects opened through a symlink), the live timeline, settings precedence, history rebuilt from files, and console security. CI runs it on Linux, Windows and macOS with Node 18, 20 and 22. `npm run test:live` runs it against your real Antigravity and spends a little quota.

| File | Role |
| --- | --- |
| `server/index.js` | MCP layer: tools, and starting the console |
| `server/bridge.js` | Task store, and the worker that runs each task through a provider and writes the live timeline |
| `server/providers/` | One module per provider (`antigravity.js` drives `agy`; `ollama.js` and `openai.js` run local models), and the registry that routes model ids |
| `server/harness.js` | The agent loop and sandboxed file tools for models that only chat |
| `server/console.js`, `server/console.html` | The Live Console: a zero-dependency local server and a single-page UI |
| `extension/` | The Antigravity IDE / VS Code extension (`scripts/package-extension.js` builds the `.vsix`) |
| `skills/arcwright/SKILL.md` | The skill that teaches Claude the architect workflow |
| `.claude-plugin/` | The Claude Code plugin manifest, and the marketplace that lists it |

## بالدارجة

**Claude يخمّم، الـ agents تاعك يبنيو، ونتا تشوف كلش قدامك.**

Arcwright يخلّي Claude Code هو المهندس تاع البروجي، وفريق تاع agents هو اللي يكتب الكود. Claude يخطّط، يكتب spec لكل tâche، ويعطيها لـ agent عندو اسم (كيما "Front-end engineer" ولا "Test engineer") وموديل يختارو حسب الخدمة ويقول علاش. الـ agent يقدر يكون Antigravity في الـ cloud، ولا موديل يخدم في الـ PC تاعك (Ollama، LM Studio، vLLM…) بلا ما يخرج الكود تاعك. بزاف agents يخدمو في نفس الوقت، ومن بعد Claude يراجع الكود ويجرّبو، ويطلب التصليحات حتى تولّي الخدمة مليحة.

**الـ Live Console والـ map:** تشوف الهدرة كاملة لايف وكل خطوة تاع كل agent. الـ map تقدر تزومي فيها، تتحرك، وتحرّك الـ agents، وتكليكي على agent باش تشوف واش راه يدير وعلاش Claude اختار الموديل تاعو. في الـ settings تختار الموديلات اللي Claude يقدر يستعملهم، ولا موديل واحد لكامل الـ agents.

**نسخة لكل agent:** في البروجيات اللي فيهم git، Claude يقدر يعطي لـ agent نسخة تاعو وحدو (worktree). البروجي تاعك ما يتبدّلش حتى يوافق Claude، ومن بعد التبديلات يدخلو وحدهم، حتى لو بدّلت نتا في نفس الفيشي.

**الـ plan كامل مرة وحدة:** Claude يقدر يبعث كاع الـ tâches في خطرة، وكل وحدة تستنى اللي قبلها (`depends_on`). كي يوافق Claude على اللي قبلها، Arcwright يلانسيها وحدو.

**فريق للبروجي:** كي يكون الـ plan فيه بزاف tâches، Claude يقرا البروجي ويقترح فريق صغير على قدّو، وكل role عندو اسم، موديل، الملفات تاعو، وفيشي skills قصير فيه القواعد تاع البروجي. نتا تشوف الفريق وتوافق قبل ما يبدا. الفيشيات signés: إذا agent بدّل فيهم، Arcwright يحبس حتى Claude يراجعهم. وكي Claude يلقى غلطة تقدر تعاود، يزيد درس (lesson) في الـ skill تاع الـ role. في الكونسول، الـ onglet Team يورّيلك الفريق كامل، والتاريخ تاع كل تبديل، وتقدر ترجّع أي تبديل.

**الـ checks الأوتوماتيكية:** Claude يعطي لكل tâche الـ commandes اللي يثبتو بلي خدمت (الـ tests، الـ build). كي تشعلها في الـ console، Arcwright يلانسيهم وحدو كي يكمّل الـ agent، وإذا فشلو يرجّعلو الغلطة باش يصلّحها قبل ما يشوفها Claude.

**Rollback:** في البروجيات اللي فيهم git، Arcwright يحفظ الملفات قبل وبعد كل run. Claude يشوف واش تبدّل بالضبط، وتقدر ترجّع tâche كاملة بكليك (Revert task) بلا ما تخسر التبديلات اللي درتهم نتا من بعد. وكل موديل عندو سجل: شحال من tâche نجحت من أول مرة، وClaude يختار على حسابو.

**كي يكمل الـ quota تاع موديل:** Arcwright يفهم بلي الموديل وصل للـ limit تاعو، يبيّنها في الـ console، ويحبس الموديل حتى يرجع. Claude يعطي الـ tâche لموديل آخر من اللي خلّيتهم، والـ agent الجديد يكمّل من وين حبس اللي قبلو. Claude يقولّك شكون كمّل وعلاش، وعمرو ما يكمّل الكود بروحو. إذا كاع الموديلات اللي خلّيتهم كملو، يحبس ويسقسيك.

**La mise à jour:** Claude Code ما يبدّلش الـ plugin وحدو حتى تشعل l'auto-update: في `/plugin`، روح لـ Marketplaces، اختار arcwright وشعّل auto-update. إذا ما شعلتهاش، الـ console تقولّك كي تخرج version جديدة، وClaude يقولّك مرة في كل session.

**الأمان:** الـ agents المحليين ما يخرجوش من البروجي، الـ settings تاعك ما تتبدّلش من البروجي، والـ console تخدم بـ key. التفاصيل في [SECURITY.md](SECURITY.md).

**في Antigravity IDE:** l'extension Arcwright تحطّلك الـ console جنب الكود، والملف يتحل وحدو كي الـ agent يبدّل فيه، والسطورة اللي تبدّلو يتلوّنو. كي يتبدّل الـ plugin وفيه extension جديدة، Antigravity يقولّك Update: كليك واحد ويتبدّل.

**التثبيت:** في Claude Code اكتب `/plugin install arcwright --marketplace Saifi-DEV-Ux/arcwright` وثبّتو للـ user باش يخدم في كامل البروجيات. إذا كان عندك Antigravity Bridged (الاسم القديم)، نحّيه قبل (شوف "Upgrading from Antigravity Bridged" الفوق). باش تزيد l'extension: `node scripts/package-extension.js --install`.

**الاستعمال:** قول لـ Claude مثلاً: "خلّي front-end engineer يزيد dark mode، وفي نفس الوقت test engineer على الموديل المحلي يكتب الـ tests". هو يتكفّل بالباقي.

## Disclaimer

Arcwright is an independent community project, formerly named Antigravity Bridged. It is not affiliated with, endorsed by, or sponsored by Google, Anthropic or the makers of the local model servers it works with. Antigravity is a trademark of Google LLC; Claude is a trademark of Anthropic, PBC.

## License

[MIT](LICENSE)
