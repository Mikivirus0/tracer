# Working on Tracefold

Use Node.js 22.14 or later. Run `node server.cjs` from the repository root, then open the loopback URL shown in the terminal. The project uses Node's built-in test runner.

| Location | Responsibility |
| --- | --- |
| `server.cjs` | Loopback HTTP routes, streaming responses and source aggregation |
| `lib/registry.cjs` | Network metadata, address validation and format selection |
| `lib/` | Network adapters, public datasets, portfolio reads and provider clients |
| `public/history.js` | Page validation, overlap removal and coverage tracking |
| `public/desk.js` | Browser checkpoints, history controls and investigation screens |
| `public/intel.js` · `public/compare.js` | Asset totals, patterns, comparisons and payment paths |
| `tests/` | Offline tests with synthetic inputs and protocol examples |
| `scripts/benchmark.cjs` | Repeatable performance check for loaded data |

## Before proposing a change

1. Describe the behavior and affected network. Use synthetic examples. Keep operational identifiers, personal details, credentials and case data out of commits, issue reports and screenshots.
2. Add tests for the change. Adapter tests should cover missing fields, invalid network responses, pagination, units and throttling. Keep offline tests independent of third-party services.
3. Run `node --test tests/*.test.cjs`. For analysis changes, run `node scripts/benchmark.cjs` and state exactly what you timed.
4. Keep provider URLs under adapter control. Preserve decimal precision and source references. Represent unknown amounts explicitly and report missing coverage.
5. Update the relevant network guide and [data source notes](SOURCES.md). Explain any changes to what leaves the workstation or what is stored.

See [SECURITY.md](SECURITY.md) before reporting sensitive problems. The repository's public visibility does not grant a general redistribution license.
