# NightWatch

NightWatch investigates a failed CI check and proposes a narrowly scoped repair on a separate Git branch. It never merges the patch. This development checkpoint handles one intentionally broken sample retry policy. Main uses automatic SonarQube Cloud analysis. Candidate verification and unattended scheduling are pending.

## Try the team

Use Node.js 24, npm, Git and an authenticated Tirion CLI. Set TIRION_BIN to the absolute executable path if it is outside PATH. Use a trusted checkout and run commands from its root.

- `npm ci`, then `npm run typecheck`, `npm run lint` and `npm test` for local checks.
- `npm run smoke` runs two real Omega agents through Tirion with a sample diagnostic. This consumes model quota.
- `node sample/check.mjs` intentionally exits 1 on main. A cap of 500 ms violates the 8,000 ms policy. The repair is isolated from main.

## Reproduce a hard stop

After building with `npm run build`, use a fresh branch, sibling directory and job ID for each trial. This test calls the live model for triage, investigation and repair. A malformed candidate can cause a second repair request.

```sh
git worktree add -b nightwatch/trial-01 ../trial-01 HEAD
node scripts/recovery.mjs ../trial-01 trial-01
```

The parent kills only its own child after the repaired test passes, at a barrier before a cloud request. A new process reopens the SQLite journal and restores completed results. The harness checks both process IDs and stage counts, deliberately leaves the cloud stage unverified and independently checks the patch. Inspect `runs/trial-01/recovery.json` and the sibling worktree. Keep raw journals private.

## How it works

Omega 1.9.0 runs Scout and Investigator with a previous-output handoff. A Tirion provider uses a single request per reasoning step with tools disabled. The worker asks Tirion for replacement JSON. Schema checks restrict changes to the retry cap. The worker checks repository membership, branch, file types and the sample verifier before replacing the file. The supervisor limits repair to two attempts.

SQLite records the Omega team as one step and checkpoints candidate generation, apply, test and verification separately. Interrupted non-idempotent operations require human review. This is single-machine recovery. Use a trusted worktree without concurrent edits. The journal is local and uses the experimental Node SQLite API.

## Evidence

- [Tirion plan](docs/evidence/tirion/plan.json) and [source generation receipt](docs/evidence/tirion/team.json)
- [Live Omega handoff on sample input](docs/evidence/omega/sample-handoff.json)
- [Live repair and blocked cloud check](docs/evidence/tirion/repair.jsonl)
- [Process interruption and restart](docs/evidence/recovery/pull-the-plug.json)

No qualifying run is claimed. See the [evidence checklist](docs/EVIDENCE_CHECKLIST.md).

## AI disclosure

Tirion generated the team, pipeline, sample, repair worker, journal and associated tests through headless source responses. OpenAI Codex supervised setup, applied the sources, reviewed and adjusted integration and safety checks, wrote the recovery harness and documentation, and ran validation. The live agents and repair worker use Tirion with the configured model provider.

[MIT license](LICENSE)

## Quality gate

[SonarQube Cloud on main](https://sonarcloud.io/summary/overall?id=drannonymousxx_nightwatch-agent&branch=main) analyzes pushes through the GitHub integration. The read-only checks workflow builds and tests first, then looks up the exact push SHA and requests the gate for that analysis ID. Only OK passes. No scanner token or second scanner is needed. Automatic analysis does not upload test coverage.

See the [original findings](docs/evidence/sonar/before.json) and [Omega investigation](docs/evidence/sonar/triage.json). The CLI and recovery test read validated worktree metadata without passing paths to Git. Use a fresh linked sibling worktree with a loose branch ref and a simple name like ../trial-01. Packed refs are unsupported. The worker expects Git in the standard Windows Program Files location or /usr/bin/git.
The [follow-up analysis](docs/evidence/sonar/after.json) passed Sonar way on e34927e after all three security findings were addressed.
