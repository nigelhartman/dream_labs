# Dream Labs — SPECS Hack Brussels '26 (team Waffle Vision)

Look at the real world, hold the watch on your wrist, say what you dream, and a 3D Gaussian-splat dream
appears in place. Main project: [`projects/p1-worldpatch`](projects/p1-worldpatch) (Lens Studio 5.25, SPECS).

## How we work together

- **`main` is Nigel's branch.** Only Nigel merges into `main`. He tests on the glasses and merges locally.
- **For each new thing, create a feature branch** from the latest `main`, then push it:
  ```bash
  git checkout main && git pull
  git checkout -b feature/<short-name>
  # ... work, commit ...
  git push -u origin feature/<short-name>
  ```
- Then tell Nigel the branch name. He pulls it, tests it on the SPECS, and merges it.
- Never push to `main` directly, and never force-push.
- Keep a branch to one feature and stay inside its project folder (see `AGENTS.md`).

## Secrets

Keys are **not** in this repo:
- Server URL and key: `projects/p1-worldpatch/Assets/Scripts/Secrets.ts`, copied from `Secrets.example.ts`.
- Other local values: `.secrets/` (gitignored).

Ask Nigel for the values.

## Agents

`AGENTS.md` (also loaded via `CLAUDE.md`) holds the rules for coding agents. Shared notes are in `knowledge/`.
