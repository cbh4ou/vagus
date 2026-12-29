This is the **Vagus** Blood workspace (`toolchain: "0.0.26"`).

- Read `docs/ARCHITECTURE.md` for package boundaries and capability rules.
- Read `docs/schemas.md` for the single canonical JSON contract shared across all packages.
- Keep pure core packages (`vagus_core`, `vagus_signals`, `vagus_risk`, `vagus_engine`, `vagus_stats`, `vagus_report`, `vagus_abi`) strictly `caps: []`.
- Never add secrets, credentials, or private repository references.
- Inner loop: `blood test <pkg>`. Finish gate: `blood check` + `blood lint` (+ `blood build` for binaries).
- Blood `v0.0.26` rules: run `blood guide`, `blood guide traps`, `blood guide packages`, `blood guide effects`, `blood guide ffi`, `blood guide testing`.
