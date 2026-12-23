# NightWatch

**Tagline** — An overnight CI crew that leaves a reviewable fix and a record of what it checked.

## Problem and solution

A failing check is easy to notice. The time-consuming part is reproducing it, checking a proposed repair, and knowing whether a failed job can be resumed safely. NightWatch takes a deliberately narrow example, a retry cap of 500 ms where the policy requires 8,000 ms. It isolates the work, verifies the replacement and leaves the decision to merge with a person.

## Implementation

- Tirion generated the core TypeScript workflow and proposes the replacement configuration. Its headless sessions have no shell or editing tools. The supervisor validates and writes the proposal.
- Omega runs Scout and Investigator with an explicit handoff. It also runs scheduled assessments of live repository and policy observations.
- [SonarQube Cloud](https://sonarcloud.io/summary/overall?id=drannonymousxx_nightwatch-agent&branch=main) analyzes GitHub pushes. Main CI requires OK for the matching analysis ID. Candidate verification compares the proposed bytes against the isolated [review PR](https://github.com/drannonymousxx/nightwatch-agent/pull/1) and checks Sonar’s PR revision.
- SQLite commits completed results and events together. The [hard-stop test](docs/evidence/recovery/recovery-04.json) restored five stages without repeating the repair. It intentionally stopped before cloud verification.
- [Failed gate](docs/evidence/sonar/failed-review.json) → [Tirion correction](docs/evidence/tirion/directBytes.json) → [passing analysis](docs/evidence/sonar/repaired-review.json).

## Run and review

Use [the public repository](https://github.com/drannonymousxx/nightwatch-agent) and its [setup guide](README.md). Install Node 24 and Git, connect Tirion, run `npm ci --ignore-scripts` and `npm test`, then follow the Windows rehearsal instructions. The CLI writes JSONL events and a Markdown morning report. Keep private journals local.

The demo workload targets one authorized sample project and an existing draft PR. A different repair needs another reviewed revision. The team is checkpointed as a unit. Ambiguous interrupted writes require human review. No automatic merge, deployment or changes to the quality gate.

OpenAI Codex assisted with setup, source application, review, integration, debugging, recovery testing, documentation and release checks.

[Rehearsal report](docs/evidence/rehearsal/morning-report.md) · [Rehearsal events](docs/evidence/rehearsal/events.jsonl)

## Pending submission fields

- Unattended run log and measured duration — pending actual run
- Morning report — pending actual run
- Demo URL — pending recording and upload
- Organizer feedback form — pending human submission
- Optional social links — pending qualification
