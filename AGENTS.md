This is the **Vagus** Blood workspace (`toolchain: "0.0.26"`).

- Read `docs/ARCHITECTURE.md` for package boundaries and capability rules.
- Read `docs/schemas.md` for the single canonical JSON contract shared across all packages.
- Keep pure core packages (`vagus_core`, `vagus_signals`, `vagus_risk`, `vagus_engine`, `vagus_stats`, `vagus_report`, `vagus_abi`) strictly `caps: []`.
- Never add secrets, credentials, or private repository references.
- Inner loop: `blood test <pkg>`. Finish gate: `blood check` + `blood lint` (+ `blood build` for binaries).
- Branching workflow: `main` is locked via GitHub Branch Protection (requires PR + green `build-and-test`, no direct or force pushes). Do all work in a `git worktree` feature branch off `dev` (e.g. `git worktree add -b feat/<name> ../worktrees/vagus-<name> dev`), merge into `dev`, and open a PR `dev -> main` once `build-and-test` is green.
- Blood `v0.0.26` rules: run `blood guide`, `blood guide traps`, `blood guide packages`, `blood guide effects`, `blood guide ffi`, `blood guide testing`.
