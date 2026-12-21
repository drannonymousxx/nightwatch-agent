# Official run preflight

**Pending.** This file does not authorize a run. The operator starts it only after all checks are confirmed. Record results in a separate run manifest.

## Release candidate

- [ ] Record the full clean commit SHA and verify it matches public main.
- [ ] Clean install, build, typecheck, lint, unit, integration and hard-stop recovery checks pass.
- [ ] Main passes the event SonarQube gate on the candidate commit. Verify that a stale or missing result cannot accept a patch.
- [ ] Real Omega handoffs, Tirion coding and failed verification feedback have been observed. Confirm credentials last through the full window.
- [ ] A shorter autonomous rehearsal completed. Review actual duration, cost, failures, retry limits and report.
- [ ] Confirm isolated working branch, no autonomous merges, scope limits, approved workload, model budget, timeouts and backoff.

## Host and window

- [ ] Connect AC power. Inspect sleep and hibernate with PowerShell before launch.

```powershell
powercfg /query SCHEME_CURRENT SUB_SLEEP STANDBYIDLE
powercfg /query SCHEME_CURRENT SUB_SLEEP HIBERNATEIDLE
Get-PSDrive D
Get-Date -Format o
Get-TimeZone
```

- [ ] Confirm the machine will stay awake for the entire window, including lid behavior and pending restarts. Preserve prior settings for restoration. Initial audit found five minutes to sleep on AC and three minutes on battery.
- [ ] Verify free disk space against rehearsal output, reliable network and a writable, fresh run directory.
- [ ] Confirm real-clock scheduling, timestamped redacted logs, checkpoint persistence and report generation. No interactive prompts or operator-dependent stages.
- [ ] Reserve more than six hours plus submission time before December 23 at 23:59 IST. Record expected start and end, timezone and workload.

## During and after

Start once. Leave the run untouched until completion. Test recovery separately. If the qualifying window breaks, retain the failed evidence and reassess whether a fresh full window fits.

- [ ] Verify elapsed time, continuous autonomy, scheduled activity and report against original records.
- [ ] Review artifacts for secrets and private paths before selecting public evidence. Restore any temporary power settings.
