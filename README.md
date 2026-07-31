# GitHub Agent — desktop employee for your issues

Electron + TypeScript desktop app. You give it a repo + PAT, assign GitHub issues,
and it works like an employee: investigates, edits code in a sandboxed git worktree,
opens a PR, then notifies you to **approve** or **deny**.

## How it works (end to end)
1. You assign a GitHub issue (it must be assigned to your account; the app resolves your login via `GET /user` and filters issues by that assignee).
2. Click **Run agent**. The app clones the repo into an isolated worktree at `agent/issue-N` (off `origin/main`).
3. The local LLM runs a ReAct loop: `list_files` → `read_file` → `search_code` → `edit_file` → `run_tests` → `git_commit` (optional checkpoint) → `open_pr`.
4. `open_pr` stages everything, commits, pushes the branch to origin, and opens the PR against `main`.
5. You get a native macOS notification + the Tasks board shows **Approve** / **Deny**.
   - **Approve**: posts an approving review, squash-merges the PR, comments on the issue.
   - **Deny**: asks what to change, comments on the issue; the agent can pick it up again.

## Local LLM (llama.cpp)
Start a server exposing the OpenAI-compatible API:
```
./llama-server --model your-model.gguf --host 127.0.0.1 --port 8080
```
The app calls `http://127.0.0.1:8080/v1/chat/completions`. Configure base URL + model in Settings.

Note: small local models often struggle with native tool-calling. The agent uses `tool_choice: auto`;
if your model doesn't emit tool calls reliably, use a 7B+ instruct model or point the base URL at a
remote OpenAI-compatible endpoint. The loop is structured to keep working regardless.

## GitHub token
Settings → create a PAT with `repo` scope. The app stores it in `userData/config.json` (local only).
The clone uses the PAT so private repos work.

## Run
```
npm install
npm start          # electron-forge dev
npm run build      # package .dmg
```

## Safety
- Edits happen in a per-issue git worktree branch; nothing is committed to `main` until you approve the PR.
- `autoOpenPr` (default on) opens the PR; merging happens only after you click **Approve**.
- The agent can `ask_user` to pause for clarification.
- Pushes use `--force-with-lease` so the agent branch can be updated if you request changes, without clobbering others.

## Limitations / next steps
- No OAuth flow (PAT only, by design).
- macOS only tested for notifications; Windows/Linux use the same `Notification` API.
- For repos where the default branch isn't `main`, set the base branch in `open_pr` accordingly (currently hardcoded to `main`).
