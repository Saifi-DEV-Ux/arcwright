# Changelog

## Unreleased

- Team tab: a sub-agent that a role's agent started shows Working while the task runs, and Done (or stopped) once the run is over. It used to show Done seconds after it started, because a hand-off step ends as soon as the sub-agent starts. The "Profile" label stays inside its card, and the bar joining the roles runs only from the first role to the last.
- Console: Antigravity's plan updates read "Updating its plan" instead of `update_steps`. Any other tool the console has no name for reads "Used" plus its name in words, never its raw id.
- README: new screenshots of the transcript, the Team tab and the IDE panel, taken from a real project built by agents.

## 2.8.0 (2026-12-08)

- **A team for the project**: for a plan of several tasks, Claude reads the project and proposes a small team sized to it (at most 6 roles). Each role has a name, a default model, the files it owns and a short skill file with the project's conventions for that role; Antigravity roles can have sub-agent profiles with their own skills. The user approves the team, Claude saves it with the new `arcwright_team` tool in `.bridge/team/`, and dispatches with `role` instead of `agent`.
- A task for a role gets the role's name and default model (Claude's `model` still wins), and its agent reads the role's skills from `.bridge/tasks/<task>.role.md`, written at the start of every fresh conversation. Antigravity agents put a sub-agent's profile in its SystemPrompt. Local agents may read their own role file.
- The team file is signed with the user's key and records a hash of every skill file. A team changed outside Arcwright (an agent could do it to steer later agents) is refused for new tasks and takeovers until Claude checks the files and saves the team again; follow-ups in the same conversation are not affected.
- Skill: how to staff a project (sizing rules, role skills, outside skills read in full and rewritten, never their scripts), when to skip the team, and what to do when it was changed outside Arcwright.
- **Lessons from reviews**: `arcwright_review` takes a `lesson` for a role's task, one line added under "Lessons" in the role's skill and read by its next task. The team stays signed; a role holds at most 15 lessons. Refused for tasks without a role, and when the user turns lessons off (new "Lessons from reviews" setting in the console).
- **Skill history and undo**: every skill change (team saved, lesson added, undo) is a signed timeline event with the text it replaced. The console can put a skill back as it was before a change, only when the file was not changed again since.
- **Team tab in the console**: an org chart with you and the tasks that need you, Claude and its review queue, then each role with its current task, counts, skills, lessons and sub-agents (its profiles, and those its agent started, live). A role opens its skill files and their history, with Undo. The transcript notes when Claude staffs the project, adds a lesson or a skill changes.
- **Blocked terminal commands no longer cut a task short**: without the user's leave, Antigravity refuses every command, and a refused command ends the agent's turn at once, with no report. Agents were still told to run the acceptance checks, so they tried `npm test` and stopped half done. When commands are blocked, the agent (and its sub-agents) is now told not to run any, to check its work by reading the files, and to list the commands to run in its report. The result and the console now say the agent may have stopped at a blocked command, and how to allow commands.
- Antigravity hand-offs to sub-agents now carry each sub-agent's name and part (not its prompt) in the timeline.
- Tests: saving needs the user's approval, bad roles and unsafe skill names refused, a role's name, model, skills and profiles reach the agent, changed skills or team files are refused until saved again, lessons (added, signed, limited, refused without a role or when off), undo (only the latest change, never a new file), the console's team state, skill text and undo route, and sub-agent names in the timeline.

## 2.7.0 (2026-12-08)

Large tasks split among sub-agents that work at the same time.

- **Sub-agents for large tasks**: Antigravity agents are now told to split a task with independent parts among sub-agents of their own (`define_subagent`, `invoke_subagent`), which work at the same time on separate files, while the agent ties the pieces together and runs the checks. One agent building a large task step by step could take an hour and a half. Small tasks, and tasks where each step needs the previous one, are still done by the agent alone; local models get the brief as before.
- Files written by sub-agents do not appear in the agent's own stream, so they were left out of the task's changes. When a run hands work to sub-agents, its changes now include them: every change in the task's own copy, and in a shared folder every change no other task wrote while it ran.
- The console shows each hand-off ("Handing work to a sub-agent") and sub-agent set-up with its name; Antigravity's `subagent` steps were not shown before.
- Skill: list the parts that can be built in parallel, with their files, in the spec of a large task.

## 2.6.2 (2026-12-06)

A console that stays connected, and the IDE extension updated with the plugin.

- **The console no longer stays empty and Offline while agents work**, mostly seen in Antigravity. Each start of the console made a new key and saved it before checking that the port was free. When a console was already running, a second start (another Claude session, the IDE extension, or a ping that took too long) replaced its key on disk and exited, so every link Claude or the IDE panel opened carried a key the running console refused. The key is now saved only once the console owns the port, and a running console puts its key back if an older version replaces it.
- The IDE extension checks that the console accepts the key before opening the panel (as Claude's server already did), and both wait up to 2 s for the console to answer instead of 0.8 s.
- The page keeps trying instead of staying Offline: while there is no project yet, or the console cannot be reached, it asks again every 3 seconds and fills in on its own when Claude sends the first task. Projects Claude starts later join the list without a reload. When the live stream is refused (the console restarted with a new key), the page says to open it again from Claude or the IDE instead of showing "Reconnecting" forever.
- **The IDE extension is updated with the plugin**: the README's install section now tells Claude, when it installs or updates Arcwright, to install or update the Antigravity IDE extension too, from the plugin version it just installed, and to have the user reload the editor. The update note Claude gets when a new version is out says the same. The manual update steps add the extension command.
- Test: a second console start keeps the running console's key, and a replaced key is put back.

## 2.6.1 (2026-12-06)

A live map you can read at a glance, and a Stop button that stops.

- **Stop works**: the console's Stop button (in the header and in an agent's details) now stops the task the same way Claude's `arcwright_cancel` does, shows "Stopping…" while it works, and tells you when the stop could not be sent. When the stop ends the worker, the run is closed in the timeline as "Stopped by you" (or "by Claude"), so the header, the map and the task list no longer show the agent as still working.
- **Live map redesigned**: each task gets its own lane, in plan order, with its agent card on the left and its files on the right, grouped in folder boxes (common prefixes cut, deep trees folded to two levels) and laid out to fill the screen instead of one long column. A file belongs to the first task that edited it; other tasks that touch it show their initials on its chip and a thin link to it. Files the agent only read are listed in a compact "Read only" box per lane.
- Every chip says what happened to its file: **A** added, **M** modified, **D** deleted, **•** being written now, **–** started but not written. Long names are shortened in the middle so the extension and the end stay visible.
- Agent cards show whose move it is (agent working, waiting, with Claude, **needs you**, done, stopped), the current step, model, fixes and "own copy", the files edited and read, and a strip of recent steps (reads, edits, commands, errors).
- Lines are routed around boxes and cards: Claude's spine to each card, a dependency lane on the left for tasks that wait for others (green once the blocker is approved), and one live wire from a working agent to the file it is reading or writing.
- **"N needs you"** in the map's header, and the **A** key, jump to the next task waiting for you (merge conflicts, conflict markers, a failed run, a usage limit) and open its details. The details now say whose move it is, what the task waits for, and list edited and read files with what happened to each.
- Fit keeps the map clear of the zoom controls; dragging anywhere pans, the arrow keys pan, and the old drag-to-arrange layout (and its Reset button) is gone, since the layout now arranges itself.

## 2.6.0 (2026-12-02)

Agents in their own copy, a queue for local models, a project map for small models, a plan board, session export, and a public leaderboard.

- **`isolation: "worktree"`**: in a git project, a task can work in its own copy of the project, a git worktree under `.bridge/worktrees/<task>` on a branch `arcwright/<task>`, made from the project as it is when the task starts (uncommitted changes included). Agents running at the same time never touch each other's files, and the project stays unchanged until Claude approves. Checks, checkpoints and line diffs work in the copy; installed `node_modules` are linked in so builds and checks run.
- **Approval merges**: approving such a task brings its changes into the project file by file. A file the project did not change meanwhile is updated; one changed on both sides is merged three-way; when both sides changed the same lines, the approval stops and lists the files, and **`arcwright_merge`** decides: conflict markers to resolve, or the agent's version. The copy and its branch are then removed. Merging writes only inside the project, never in `.git` or `.bridge`, never through a link.
- **Rollback before merging** discards the copy; after merging, it puts the project's files back as before.
- Results tell Claude where the copy is (read and check files there); the console marks such tasks "Own copy" and shows merges in the transcript.
- The task's spec and follow-ups are copied into the worktree for the agent, and its report comes back to the project.
- Checkpoints never include `node_modules`, even when it is not ignored.
- **One agent at a time per local server**: a local model server runs one model on one GPU, so a run now takes a slot for its server first (`server/slots.js`, a lock file claimed with an exclusive create) and waits while it is taken. The wait shows live ("Waiting for Ollama") in the console, the map and the IDE extension; a stop while waiting is honored, and a slot held by a dead process is taken back. `AGB_LOCAL_CONCURRENCY` raises the limit (a custom OpenAI-compatible endpoint takes 4 by default). Antigravity agents are not limited.
- **Project map for local agents**: a fresh conversation starts with a map of the project, built under the sandbox's rules: the files, the functions and classes each source file defines (JavaScript, TypeScript, Python, Go, Rust and more), and the test command from `package.json`, marked as data, within 5000 characters (`AGB_PROJECT_MAP_CHARS`, off with `AGB_NO_PROJECT_MAP`).
- **Leaderboard**: `bench/LEADERBOARD.md` ranks every full benchmark run by first-try passes, then passes within follow-ups, then speed. Results are now kept per model and machine (`results/<model>__<hardware>.json`), runs with `--only` go to a `.partial` file and stay off the board, and `npm run bench -- --model <id> --submit` prints a link that proposes the result on GitHub (a fork and a pull request); nothing is sent unless the user opens it.
- **Plan board**: a third view in the console (next to Transcript and Live map) puts every task in a column, Waiting, Working, In review, Done or Stopped, with its agent, model, "own copy" and the tasks it waits for (green once approved). Clicking a card opens the task.
- **Session export**: `arcwright_export` and an **Export** button on each task in the console save one self-contained HTML file: the spec, every run and step with timings, the agent's replies, checks, Claude's follow-ups and reviews, merges and reverts. File contents are never included and absolute paths are cut to project-relative ones, so it can be attached to a pull request.
- **Windows: no more lost runs from file locking**: task files are replaced with a rename, and on Windows that fails while another process (the console, Claude waiting, the IDE extension) has the file open for a moment. Measured: thousands of failures in three seconds under steady reads. A worker hitting it crashed before it could record anything, and the task showed "The worker process did not start" (found by the benchmark). Reads and replaces now retry briefly on these errors, and a worker that stops on an unexpected error writes it to its run log and marks the run failed with the reason.
- **Benchmark** with the project map and these fixes: `ollama:qwen3.5:9b` passed **12 of 12 tasks on the first try**, median 62 s per task, 16 minutes for all twelve (2.4.0: 11 of 12, median 69 s, and one task needed a follow-up).
- Gemini CLI as a backend was dropped from the roadmap: Google no longer lets personal accounts use Gemini CLI and points to Antigravity; with an API key, Gemini's OpenAI-compatible endpoint already works through `AGB_OPENAI_BASE_URL`.
- Tests: the copy, a three-way merge, a conflict resolved with markers, discard, and a project outside git.

## 2.5.0 (2026-12-01)

Plans with dependencies.

- **`depends_on`**: `arcwright_dispatch` takes the ids of earlier tasks a new one builds on. Until they are all approved, the task waits as `queued` and nothing runs; when Claude approves the last of them, Arcwright starts it on its own and the `arcwright_review` result names it. Claude can dispatch a whole plan in order, in one go, and every step builds on reviewed work.
- A queued task returns at once from `arcwright_wait`, refuses follow-ups (it has not started), shows what it waits for in `arcwright_list_tasks` and the result, and can be cancelled (it then never starts). Its run options are signed when it is queued, so a change to its task file (turning on commands, another model) keeps it from starting instead.
- Console: a **Waiting** status, "Waits for 001, 002" on the task, and the queueing and release in the transcript and on the map.
- Skill: dispatching a plan with `depends_on`.
- Tests: queueing, release on approval, cancel while waiting, changed options, unknown ids.

## 2.4.0 (2026-12-01)

Automatic checks, diffs and rollback, a track record for every model, and fixes from a review by two outside experts.

- **Local agents can read files again**: since 1.5.0, the local agents' `read_file` tool crashed on every call (it assigned to a Buffer's read-only `length`), so a local model could not read its spec or the code and often ran out of steps. Found by a live run of this version with `ollama:qwen3.5:9b`: the same task went from failing after 205 s to passing its checks in 41 s. A line range can now also reach past the first 60 KB of a file. Tests now cover reading.
- **Long model answers no longer fail**: a local model that thought for more than 5 minutes before answering got "fetch failed" (Node's fetch gives up waiting for response headers), although the run allows 10 minutes per request. Model requests now use Node's http module, with the run's own time limit as the only limit. Found by the benchmark.
- **Benchmark rerun** with these fixes: `ollama:qwen3.5:9b` passed 11 of 12 tasks on the first try and 12 of 12 within one follow-up, median 69 s per task (README and `bench/results` updated).
- **Automatic checks**: Claude can give a task the commands that prove it works (`checks: ["npm test"]`). With **Automatic checks** turned on in the console, Arcwright runs them as soon as the agent finishes, shows each one live in the transcript and on the map, and sends failures (command, exit code, end of output) back to the same agent in the same conversation before Claude reviews (`auto_fix`, default 1, up to 3). Claude then gets each check marked PASS or FAIL, the files changed across the automatic fixes, and the output of failed checks fenced as untrusted data. Approving a task whose checks failed adds a warning.
- Checks are off until the user turns them on (the console asks to confirm), are not run when the agent changed files that run code, and are signed when Claude sets them so a command changed in the task file is never run. Check results in the timeline are signed too. When they are off, Claude is told the commands and runs them during review.
- **Commands without secrets**: commands run by local agents (and checks) get an environment without variables that look like tokens, keys or passwords, or the usual cloud and API credentials, and a timeout or a stop now ends every process they started, not just the shell (`server/shell.js`).
- **Local agents stop at their time limit** even in the middle of a model request or a command; before, the limit was only checked between steps.
- **No duplicate task numbers**: a task number is claimed with an exclusive create, so two Claude sessions dispatching at once never collide.
- **Cancel** no longer edits the task file while its worker runs; it leaves a signal file the worker reads. On macOS and Linux, a cancelled task ended as "failed" or stayed "running" (a stopped worker still looks alive until it is reaped); cancel now records the cancellation itself when it stops the worker.
- Test failures on GitHub Actions also show as annotations on the pull request.
- **No false usage limits**: only the provider's own messages are scanned, never the agent's reply, so an agent working on rate limiting does not bench its model.
- **Bounded timeline**: past 50 MB (`AGB_TIMELINE_MAX_BYTES`) a project's live timeline starts over and keeps the previous one; the console reads only its latest 4 MB when it connects.
- **Checkpoints and real diffs**: in a git project, the files are saved before and after every run as private commits (`refs/arcwright/<task>/run<N>-before|after`), with a separate index so the user's index, branch and working tree are untouched. Results show lines added and removed per file and give Claude the `git diff` range; the console shows the totals on each task. `AGB_NO_CHECKPOINTS=1` turns them off.
- **Rollback**: `arcwright_rollback` and a **Revert task** button in the console put every file a task changed back as it was before its first run. Files edited since the task finished are left alone and listed, unless `force`. The task is marked reverted.
- **Track record**: a private log of every run and review (`~/.arcwright/runs.ndjson`, numbers only, projects and tasks hashed) gives each model a record on this machine: tasks approved on the first try, checks passed, failures, time per run. `arcwright_models` shows it to Claude, which routes on evidence; the console's models list shows each model's first-try record.
- **Work kept off Claude**: each run records its tokens and lines; `arcwright_list_tasks` and the console's project view show how many tokens the agents used (and how many on local models, at no cost) instead of Claude.
- Skill: when and how to pass checks, and reviewing their results. Also choosing models on their track record, reading exact diffs, rollback, and reporting the agents' work.
- Tests for every fix and for the checks (off by default, the fix loop, auto_fix 0, changed commands, sensitive files, signed events, cancel).

## 2.3.0 (2026-12-01)

The Antigravity IDE extension keeps itself up to date.

- **Extension updates from the plugin**: the extension is installed from a VSIX, so the editor never updated it. Now, shortly after the editor starts and every few hours, it looks in the Claude Code plugin's folder; when the plugin carries a newer version of the extension, it offers **Update**. One click builds the VSIX on the machine from the plugin's files (nothing is downloaded), installs it and offers to reload the window. "Later" skips that version. The command `Arcwright: Update Extension from the Claude Code Plugin` checks by hand.
- With auto-update on for the plugin, the whole chain follows on its own: Claude Code updates the plugin, the console inside the editor uses it at once, and the extension asks to update.
- `scripts/vsix.js`: the dependency-free VSIX builder, now shared by `scripts/package-extension.js` and the extension.
- README: install the extension straight from the plugin's folder (no clone needed), and how its updates work.
- This first move to 2.3.0 is still by hand (`package-extension.js --install`); later versions update from the plugin.
- Tests: the VSIX builder, and the extension's update check against a stand-in for the editor.

## 2.2.0 (2026-12-01)

Know when there is a new version.

- **Update notice**: Claude Code updates plugins from third-party marketplaces only when the user turns auto-update on, so many users never heard of new versions. The Live Console now checks once a day whether a newer Arcwright is on GitHub and shows one line under its header (with "What's new" and how to update) until dismissed for that version. Claude mentions it once per session, in the result of its first dispatch, console or models call. The MCP server itself never goes online for it.
- The check is a plain GET of the public `.claude-plugin/plugin.json` on GitHub: nothing about the user or their projects is sent. Turn it off with `AGB_NO_UPDATE_CHECK=1`; it is also off with Claude Code's `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` or `DISABLE_UPDATES`. SECURITY.md says so.
- README: a "Get updates on their own" step after installing (turn on auto-update for the arcwright marketplace in `/plugin`), the commands to update by hand, and watching releases on GitHub.
- Tests: version comparison, the daily cache, the switches that turn the check off, and the notice in the console API and in Claude's results.

## 2.1.0 (2026-12-01)

Usage limits: when a model runs out, the work moves to another model instead of stopping.

- **Limits recognized**: when a run fails because its model used up its quota or was rate limited (Antigravity's "Usage limit reached", `QUOTA_EXHAUSTED`, `RATE_LIMITED`, high traffic, or HTTP 429 from a model server), the run is marked **Usage limit reached** in the console, the live map and the IDE extension, with the provider's message, instead of a bare failure.
- **The model is set aside** until it should be back: the time the provider gives, or 5 hours for a quota and 10 minutes for a rate limit (`AGB_LIMIT_QUOTA_MINUTES`, `AGB_LIMIT_RATE_MINUTES`). All levels of an Antigravity model share one limit. Claude is refused that model until then, with the allowed models still available; `arcwright_models` and the console's models list show what is limited and until when. A model that works again is cleared. `ignore_limit: true` uses it anyway when the user says its limit has reset.
- **Hand a task to another model**: `arcwright_followup` with a new `model` after a usage limit, or between Antigravity and a local model, starts a fresh conversation for the new agent with the whole brief, told to check what is already done and finish it. Before, a follow-up across providers passed one provider's conversation to the other, and a task whose first run failed could not be continued.
- **The result tells Claude what to do**: never finish the task itself, hand it to another allowed model at once, and tell the user which model took over and why; stop and ask when every allowed model is limited or the user set one model for every agent. The skill says the same, and no longer suggests Claude Opus as a default for complex code, since its quota in Antigravity can be small.
- The console's transcript and map show which model took over and from which.
- Tests: limit messages recognized (and look-alikes ignored), the run marked and the model refused with the alternatives, the takeover in a fresh conversation, and the limit cleared by a successful run.

## 2.0.0 (2026-11-30)

Antigravity Bridged is now **Arcwright**.

The project is no longer a bridge to one tool: Claude plans, routes and reviews, and a team of agents builds, on Google Antigravity or on any model running on your own machine. The new name says that, and stops using another product's name as ours.

- **New name everywhere**: the repository (`Saifi-DEV-Ux/arcwright`), the plugin and its marketplace (`arcwright`, installed with `/plugin install arcwright --marketplace Saifi-DEV-Ux/arcwright`), the MCP server (`plugin:arcwright:bridge`), the skill (`skills/arcwright/`) and the npm package.
- **Tools renamed** to `arcwright_dispatch`, `arcwright_wait`, `arcwright_followup`, `arcwright_review`, `arcwright_get_task`, `arcwright_list_tasks`, `arcwright_cancel`, `arcwright_models` and `arcwright_console`. The old `antigravity_*` names are still accepted, so existing prompts and scripts keep working.
- **Your data moves on its own**: settings, keys and the project registry now live in `~/.arcwright`. On first start, `~/.antigravity-bridged` is copied there and left in place.
- **IDE extension 2.0.0**: now `saifi-dev-ux.arcwright`, with commands and settings under `arcwright.*` and the panel titled "Arcwright · Live". Uninstall `saifi-dev-ux.antigravity-bridged` and install the new one (`node scripts/package-extension.js --install`). Settings under `antigravityBridged.*` are not carried over.
- `scripts/install.js` removes the old `antigravity-bridged` MCP entry and skill when it installs Arcwright.
- Agent-neutral wording in the console, the skill and the tool descriptions: "agent" instead of "Antigravity" wherever the work may run on a local model.
- README rewritten for what Arcwright is today, with new screenshots and an upgrade section.
- Unchanged: the `.bridge/` folder in your projects, the `AGB_*` environment variables, the console port (4590) and the task format.

**Upgrading:** in Claude Code, uninstall the `antigravity-bridged` plugin and remove its marketplace, then install `arcwright` (see "Upgrading from Antigravity Bridged" in the README).

## 1.5.0 (2026-11-30)

Local agents, and a provider layer under every agent.

- **Security hardening** after an audit by three reviewers (console and web, sandbox and files, agents and prompt injection); every reproduced exploit is now a regression test. See [SECURITY.md](SECURITY.md).
  - The local-agent sandbox checks the canonical path (links, junctions, Windows short names, letter case, data streams), hides credential folders and secret files, refuses writes through links and to files that instruct agents or run on their own, and limits an agent to its own task and report in `.bridge/`.
  - Console settings moved to `~/.antigravity-bridged/projects/`: a `.bridge/config.json` in a project is ignored. Settings saved in a project before this version are not carried over.
  - The Live Console needs a key, new at every start, on every API call; the bridge checks the console proves it holds the key before linking to it. File and document views use the sandbox's rules. CSP with script hashes.
  - Agent output reaches Claude fenced as untrusted data; files that run code are flagged; Claude's and the user's timeline events are signed.
  - Task files, model ids and project folders are validated; cancel only stops the bridge's own processes; `agy` is never looked up in the current folder; no HTTP redirects to model servers.
  - IDE extension 1.3.0: passes the console key, machine-only settings for the console path and port, plain-text notifications, only signed events announced, finds the console of a plugin install.
- **Local agents (experimental)**: Claude can give tasks to any model on your own machine, whatever its family or size. The bridge finds local servers on its own: Ollama (`ollama:<model>`), LM Studio (`lmstudio:`), llama.cpp or LocalAI (`llamacpp:`), vLLM (`vllm:`), Jan (`jan:`), KoboldCpp (`koboldcpp:`), text-generation-webui (`textgen:`) and GPT4All (`gpt4all:`), plus any OpenAI-compatible server through `AGB_OPENAI_BASE_URL` (`openai:`). Every chat model is listed with its size and whether it has native tool calling; embedding models are left out. They show in the console, the live map and the IDE extension like Antigravity agents, and follow-ups continue the same conversation.
- **Text mode** for models without native tool calling: the tools are described in the prompt and the model answers with JSON, which the harness parses. A server that refuses tool definitions is switched to text mode on its own, and a conversation stays in it for follow-ups.
- **Agent harness** (`server/harness.js`): the bridge runs the agent loop for models that only chat. Tools: list, read, search, write, and an exact-snippet edit that refuses missing or ambiguous text. The bridge enforces every limit itself: nothing outside the project, no `.git`, `node_modules` or `.env*`, no bridge files except the task and its report, no terminal unless the user allows commands, read-only in plan mode. Budgets for steps, time and context; malformed tool calls get a corrective message, then fail cleanly.
- **Providers** (`server/providers/`): the worker no longer knows about `agy`. It picks a provider from the model id, hands it the run, and keeps the shared work itself: per-agent file credit, the run's end in the live timeline, and the result. An id without a known prefix still means Antigravity, so every existing task and call works as before.
- **Benchmark** (`bench/`, `npm run bench -- --model <id>`): 12 small real coding tasks run through the bridge, each with an acceptance check verified against a reference solution. `ollama:qwen3.5:9b` on an 8 GB laptop GPU passed 12/12 on the first try, median 65 s per task.
- The skill teaches Claude when to route a task to a local model, when to keep it on Antigravity, and to escalate after two failed follow-ups.
- **You control the models**: Claude decides by default and gives a reason for each choice (`model_reason`, shown on the agent and in the transcript). In the console you can tick the models Claude may use; a model outside the list is refused with the list, so Claude picks again. Setting one model for every agent still overrides everything.
- **Interactive live map**: zoom (wheel, pinch, buttons), pan, Fit, and drag agents, Claude and files to arrange them, with the layout saved per project and Reset layout. Hovering an agent highlights its channel and files; clicking it opens its details (status, model and reason, current step, time, files) with Open transcript, Follow and Stop. Works from the keyboard and in light and dark. Designed and reviewed with an interaction-design pass.
- The task file records the agent process as `child_pid` (was `agy_pid`); cancel still stops runs started by an older version. Run results name their `provider` and `provider_status` (was `agy_status`).
- Tests: the sandbox, Ollama and OpenAI-compatible agents end to end against a fake model server, plan mode, follow-ups, and a clear error when Ollama is not running.

## 1.3.1 (2026-11-29)

- New plugin icon.

## 1.3.0 (2026-11-29)

Install it as a Claude Code plugin.

- **Claude Code plugin**: the repo is now a plugin and its own marketplace (`.claude-plugin/`). `/plugin install antigravity-bridged --marketplace Saifi-DEV-Ux/antigravity-bridged` installs the MCP server and the skill in one step, with no cloning and no changes to `~/.claude.json`. The server registers as `plugin:antigravity-bridged:bridge`.
- The skill moved from `skill/` to `skills/antigravity-bridged/`, the plugin layout. `install.ps1` and `install.sh` still work and copy it from there.
- A worker that dies mid-run is reported with its reason and a pointer to its log, instead of a bare `failed`.
- Tests check that the plugin manifest, the marketplace entry and `package.json` agree.
- Releases: the plugin's version comes from `.claude-plugin/plugin.json`, so bump it with `package.json` to ship an update to plugin users.

## 1.2.0 (2026-11-29)

A team of agents, and a live map of them at work.

- **Agent roles**: `antigravity_dispatch` takes `agent`, a role name ("Front-end engineer", "Technical writer"). Antigravity gets it as its role; the console and the IDE extension show it.
- **The model is always explicit**: dispatch refuses without a `model` (from Claude, the user's console setting or `AGY_DEFAULT_MODEL`), and a follow-up reuses the task's model.
- **Parallel agents**: each run is now credited only with the files it wrote or edited, not with files other agents changed in the same folder meanwhile.
- **Live map** tab in the console: Claude, one card per agent (role, model, current step, clock), files wired per agent, packets for specs, results, reviews, reads and edits, an activity log, and replay at 1×/4×/16×. Reduced motion respected.
- **Redesigned console**: one transcript column naming the speaker on every message, quiet graphite palette, line icons, history from before the live feed rebuilt from `.bridge/` files, a task list you can hide, and accessibility fixes (live region, focus, contrast, keyboard drawers).
- Fixes: failed tool steps (`ERROR`) no longer show as still running; a reconnect no longer replays history as live; a replay stops at once when you switch tasks.
- The IDE extension follows the editor's theme and shows agent names.

## 1.1.0 (2026-11-29)

Watch Claude and Antigravity work together, live.

- **Live Console** (`server/console.js`, `http://localhost:4590`): Claude's specs, reviews and follow-ups, plus every Antigravity step streamed as it happens. Includes a file viewer, a stop button, live counters and a per-task pipeline. Starts on its own with the first task. New tool: `antigravity_console`.
- **User-controlled agent settings**: pick Antigravity's model, mode, terminal-command permission and time limit in the console. They override Claude's arguments, and Claude is told which ones the user set (`.bridge/config.json`).
- **Streaming runs**: the worker uses `agy --output-format stream-json` and writes a live feed to `.bridge/timeline.ndjson`. Blocked commands are reported back to Claude.
- **Antigravity IDE / VS Code extension** (`extension/`): the Live Console in a panel, a status bar that shows the current step, files that open as they are edited with changed lines highlighted, notifications and a live log. `node scripts/package-extension.js --install` builds the `.vsix` with no dependencies and installs it.
- Console security: binds to `127.0.0.1`, refuses foreign `Host` and cross-site `Origin`, serves only registered projects, and never shows `.git`, `node_modules` or `.env*` files.
- Tests cover the timeline, settings precedence, the project registry and console security.

## 1.0.0 (2026-11-29)

First release.

- MCP server with 8 tools: `antigravity_dispatch`, `antigravity_followup`, `antigravity_wait`, `antigravity_get_task`, `antigravity_list_tasks`, `antigravity_review`, `antigravity_cancel`, `antigravity_models`.
- Drives the Antigravity CLI (`agy`) headlessly. Each run happens in a detached worker, so long tasks survive tool-call timeouts.
- Per-project `.bridge/` folder with specs, status, reports and raw logs.
- Follow-ups continue the same Antigravity conversation.
- Detects changed files on every run.
- One-command installer for Windows, macOS and Linux, plus a Claude Code skill that defines the architect workflow.
- Zero dependencies.
