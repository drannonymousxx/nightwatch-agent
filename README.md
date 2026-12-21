# NightWatch

An overnight CI maintenance crew for repositories you control.

## Development status

Bootstrap only. The planned Omega workflow will investigate failing tests, delegate bounded repairs to Tirion and record test and SonarQube results for morning review. No qualifying run or quality gate result yet.

## Local checks

Use Node.js 22.18+ and npm. Run `npm ci`, `npm run typecheck` and `npm run build`. The initial build checks package metadata only.

## Tool disclosure

OpenAI Codex assisted with rules research, environment checks and repository scaffolding.

## License

[MIT](LICENSE)
