This is the **Vagus** Blood workspace (`toolchain: "0.0.28"`, `VAGUS_VERSION: "0.6.0"`).

- Read `docs/ARCHITECTURE.md` for the single-source-of-truth package graph, capability rules, CLI commands, and MCP tools.
- Read `docs/schemas.md` for the canonical v1.0 JSON contracts shared across all packages.
- Keep pure core packages (`vagus_core`, `vagus_signals`, `vagus_risk`, `vagus_engine`, `vagus_stats`, `vagus_report`, `vagus_lob`, `vagus_audit`, `vagus_rpc`, `vagus_abi`) strictly `caps: []`.
- Never add secrets, credentials, or private repository references.
- Every directory under `examples/` MUST have a short `README.md` explaining what it is and how to run it; keep `examples/README.md` updated as an index.
- Keep browser UI components isolated in the zero-dependency ES-module package `packages/vagus-ui/` (never mix UI code into pure Blood `caps: []` packages).
- Inner loop: `blood test <pkg>`. Finish gate: `blood check` + `blood lint` (+ `blood build` for binaries).
- Branching workflow: `main` is locked via GitHub Branch Protection (requires PR + green `build-and-test`, no direct or force pushes). Do all work in a `git worktree` feature branch off `dev` (e.g. `git worktree add -b feat/<name> ../worktrees/vagus-<name> dev`), merge into `dev`, and open a PR `dev -> main` once `build-and-test` is green.
- Blood `v0.0.28` rules: run `blood guide`, `blood guide traps`, `blood guide packages`, `blood guide effects`, `blood guide ffi`, `blood guide testing`.
