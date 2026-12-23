# NightWatch

NightWatch investigates a failed CI check and proposes a narrowly scoped repair on a separate Git branch. It never merges the patch. The current workload is one intentionally broken deployment retry policy. After repair, the crew monitors the working copy, the draft PR, main and SonarQube Cloud for regressions.

## December 23 official run · 6 h 11 min 33.379 s · REVIEW

[Timestamped run log](runs/published/nw-official-20261223-111851/events.jsonl) · [Stage log](runs/published/nw-official-20261223-111851/stages.jsonl) · [Original Morning Report](runs/published/nw-official-20261223-111851/morning-report.md) · [SHA-256](runs/published/nw-official-20261223-111851/SHA256SUMS)

The worker started at **11:19:25.788 UTC** and reached RUN_COMPLETED at **17:30:59.167 UTC** on December 23, 2026. One process (37840) recorded the stages. The duration covers repair, scheduled monitoring and waits between checks. The logs preserve the original **passed=false** result. Hold the merge.

- Scout reproduced the broken policy. Omega coordinated the investigation and Tirion proposed a repair. The first attempt passed the local test and the Sonar check for [draft PR #1](https://github.com/drannonymousxx/nightwatch-agent/pull/1) at 58b924f7. No repair was retried or skipped.
- All 19 returned inspections saw main at 08955538, gate OK, zero open issues and successful local and PR checks. At 13:40:37.096 UTC one inspection threw after both local reproduction and PR review completed. The exception detail was not logged. The next inspection succeeded at 14:00:30 UTC. The largest scheduler interval was 1,201,740 ms. Two successful snapshots were about 40 minutes apart across the exception.
- The Omega monitor called Tirion eight times. Seven REVIEW verdicts on healthy snapshots each counted as an assessment failure. One verdict was CLEAR. REVIEW is an allowed response, though the prompt expected CLEAR on these inputs. The log contains no model explanation. No operator response was required to continue.
- The [shift policy](src/shift.ts) requires zero failures and all 20 inspections. Seven review flags plus the exception made eight failures and left 19 successful inspections. No scheduler failure was logged. The [monitor implementation](src/night.ts) and the original report separate the verified repair from the failed monitoring verdict.

The [separate hard-stop trial](docs/evidence/recovery/recovery-04.json) killed PID 41008 and restored five completed stages under PID 41980 without repeating them. Its resumed cloud step deliberately failed. The six-hour run was not used for the crash test.

## Try the team

Use Node.js 24, npm, Git and an authenticated Tirion CLI. Set TIRION_BIN to the absolute executable path if it is outside PATH. Use a trusted checkout and run commands from its root.

- `npm ci`, then `npm run typecheck`, `npm run lint` and `npm test` for local checks.
- `npm run smoke` runs two real Omega agents through Tirion with a sample diagnostic. This consumes model quota.
- `node sample/check.mjs` intentionally exits 1 on main. A cap of 500 ms violates the 8,000 ms policy. The repair is isolated from main.

## Run a rehearsal on Windows

Use a full clone on main with a clean working tree. Build first with `npm ci --ignore-scripts` and `npm run build`. Authenticate with `tirion auth login --setup` and set `$env:TIRION_BIN` to your Tirion executable. The Windows launcher also recognizes a sibling tools/tirion installation.

```powershell
.\scripts\shift.ps1 -Mode rehearsal
```

The launcher checks public main and its analysis, creates a new sibling worktree from the [original review base](https://github.com/drannonymousxx/nightwatch-agent/commit/5a66e081a75b347ac209b58c4d396dd80e2e71d8) and requests wakefulness only for this process. Keep the lid open. The rehearsal makes three fresh inspections over two minutes after the repair and two Omega assessments. Inspect the run directory printed by the launcher.

| Artifact | What to inspect |
| --- | --- |
| `events.jsonl` | UTC observations, main revision, gate, issue count and assessments |
| `stages.jsonl` | Local and cloud checks, candidate revision and repair attempts |
| `morning-report.md` | Repair totals, attempt history, inspections and operator action |
| `journal.sqlite` | Private recovery data. Never publish this file. |

The qualifying schedule calls for 20 inspections over 370 minutes after the initial repair. Omega assesses the first snapshot, six hourly observations and the last snapshot. At most 12 single-request Tirion invocations are planned, including two possible repair attempts. Provider limits, transient API failures or a late inspection can fail a shift. A broken unattended window needs a fresh run. See the [preflight](OFFICIAL_RUN_CHECKLIST.md).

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

## Verification boundary

```mermaid
flowchart LR
  A[Reproduce] --> B[Omega Scout]
  B --> C[Omega Investigator]
  C --> D[Tirion proposal]
  D --> E[Validate and apply]
  E --> F[Local policy test]
  F --> G[Match GitHub PR and Sonar revision]
  G --> H[Monitor and report]
  F -->|Bounded feedback| D
  G -->|Bounded feedback| D
```

[Draft PR #1](https://github.com/drannonymousxx/nightwatch-agent/pull/1) contains the original Tirion correction. The verifier requires the expected branch and base, one changed regular file, byte-for-byte matching content at the immutable revision and an OK gate for that PR SHA. Different proposals need a separate human-reviewed branch. The sample check enforces JSON semantics. Sonar checks the repository and PR, without deciding whether a retry cap is correct. The crew neither publishes arbitrary model output nor merges PRs.

## Evidence

- [Tirion plan](docs/evidence/tirion/plan.json) and [source generation receipt](docs/evidence/tirion/team.json)
- [Live Omega handoff on sample input](docs/evidence/omega/sample-handoff.json)
- [Live repair and blocked cloud check](docs/evidence/tirion/repair.jsonl)
- [Process interruption and restart](docs/evidence/recovery/pull-the-plug.json)

- [Verified candidate](docs/evidence/sonar/verified-candidate.jsonl)
- [Failed security gate and Omega diagnosis](docs/evidence/sonar/failed-review.json), [Tirion correction](docs/evidence/tirion/directBytes.json) and [passing follow-up](docs/evidence/sonar/repaired-review.json)

The [real rehearsal report](docs/evidence/rehearsal/morning-report.md) covers one verified repair, three inspections and two monitoring assessments. [Release checks](docs/evidence/rehearsal/README.md) describe the scope. The official run is documented separately above. See the [evidence checklist](docs/EVIDENCE_CHECKLIST.md).

## AI disclosure

Tirion generated the team, pipeline, sample, repair worker, journal and associated tests through headless source responses. OpenAI Codex supervised setup, applied the sources, reviewed and adjusted integration and safety checks, wrote the recovery harness and documentation, and ran validation. The live agents and repair worker use Tirion with the configured model provider.

[MIT license](LICENSE)

## Quality gate

[SonarQube Cloud on main](https://sonarcloud.io/summary/overall?id=drannonymousxx_nightwatch-agent&branch=main) analyzes pushes through the GitHub integration. The read-only checks workflow builds and tests first, then looks up the exact push SHA and requests the gate for that analysis ID. Only OK passes. No scanner token or second scanner is needed. Automatic analysis does not upload test coverage.

See the [original findings](docs/evidence/sonar/before.json) and [Omega investigation](docs/evidence/sonar/triage.json). The CLI and recovery test read validated worktree metadata without passing paths to Git. Use a fresh linked sibling worktree with a loose branch ref and a simple name like ../trial-01. Packed refs are unsupported. The worker expects Git in the standard Windows Program Files location or /usr/bin/git.
The [follow-up analysis](docs/evidence/sonar/after.json) passed Sonar way on e34927e after all three security findings were addressed.
