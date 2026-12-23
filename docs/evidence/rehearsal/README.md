# Release checks · December 23, 2026

The [rehearsal](morning-report.md) ran on cac52c8. It used real services and a fresh linked worktree. It is separate from the qualifying window. The scout recorded the expected failing baseline. The repair was verified on its first attempt. See the [raw events](events.jsonl), [stage records](stages.jsonl) and [hosted checks](https://github.com/drannonymousxx/nightwatch-agent/actions/runs/51251563913).

The workflow called two investigation roles, one repair worker and two monitoring assessments. These records do not measure price or remaining subscription quota. Provider exhaustion previously interrupted testing. A new request passed after quota recovery. The official schedule has a maximum of 12 single-request calls.

The separate [live crash trial](../recovery/recovery-04.json) on ce0f651 killed process 41008, restored five completed stages in process 41980 and independently checked the resulting retry sequence. Its final cloud step deliberately failed at a test barrier. It did not contact Sonar. Candidate cloud verification ran in the rehearsal.

Local validation covered a clean install, typecheck, build, lint, and 62 tests with 61 passes and one Unix symlink test skipped on Windows. The test suite includes a quota-independent child-process kill. The npm audit returned no known dependency vulnerabilities. Pattern scans of tracked history found no flagged credentials or private paths. The checks do not guarantee the absence of secrets or future provider failures.
