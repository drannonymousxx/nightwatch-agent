import { createHash } from "node:crypto";

const github = "https://api.github.com/repos/drannonymousxx/nightwatch-agent";
const sonar = "https://sonarcloud.io/api";
const project = "drannonymousxx_nightwatch-agent";
const branch = "nightwatch/policy-review";
const file = "sample/backoff.json";
const hex = /^[0-9a-f]{40}$/i;

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
  return value as Record<string, unknown>;
}

function rows(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new Error();
  return value.map(object);
}

export async function verifyReview(
  base: string,
  candidate: string,
  transport: typeof fetch = fetch,
): Promise<{ ok: boolean; detail: string; revision?: string }> {
  const fail = (detail: string) => ({ ok: false, detail });
  if (!hex.test(base)) return fail("Invalid base revision.");
  const signal = AbortSignal.timeout(15000);
  async function get(url: string) {
    const response = await transport(url, { method: "GET", redirect: "error", signal });
    if (!response.ok || response.redirected) throw new Error();
    return object(await response.json());
  }
  try {
    const pr = await get(`${github}/pulls/1`);
    const head = object(pr.head);
    const sha = head.sha;
    if (
      pr.state !== "open" || pr.draft !== true || object(pr.base).ref !== "main" ||
      head.ref !== branch || object(head.repo).full_name !== "drannonymousxx/nightwatch-agent" ||
      typeof sha !== "string" || !hex.test(sha)
    ) return fail("Review PR identity or state mismatch.");

    const comparison = await get(`${github}/compare/${base}...${sha}`);
    const files = rows(comparison.files);
    const bytes = Buffer.from(candidate, "utf8");
    const blob = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
    if (
      object(comparison.merge_base_commit).sha !== base || comparison.ahead_by !== 1 ||
      files.length !== 1 || files[0]?.filename !== file ||
      files[0]?.status !== "modified" || files[0]?.sha !== blob
    ) return fail("Review revision or candidate content mismatch.");

    for (const revision of [base, sha]) {
      const tree = await get(`${github}/git/trees/${revision}?recursive=1`);
      const entries = rows(tree.tree).filter((entry) => entry.path === file);
      const entry = entries[0];
      if (
        tree.truncated !== false || entries.length !== 1 || entry?.type !== "blob" ||
        entry.mode !== "100644" || (revision === sha && entry.sha !== blob)
      ) return fail("Review file mode or tree mismatch.");
    }

    const analysis = await get(`${sonar}/project_pull_requests/list?project=${project}`);
    const matches = rows(analysis.pullRequests).filter((entry) => entry.key === "1");
    const review = matches[0];
    if (
      matches.length !== 1 || !review || review.branch !== branch || review.base !== "main" ||
      !review.commit || object(review.commit).sha !== sha
    ) return fail("SonarQube analysis pending or stale.");
    const gate = review.status && object(review.status).qualityGateStatus;
    if (gate === "OK") return { ok: true, detail: "Review verified; quality gate OK.", revision: sha };
    if (gate !== "ERROR") return fail("SonarQube quality gate pending or unavailable.");
    const failure = "SonarQube quality gate failed.";
    try {
      const result = await get(`${sonar}/issues/search?componentKeys=${project}&pullRequest=1&resolved=false`);
      const rules = rows(result.issues).map((issue) => issue.rule).filter(
        (rule): rule is string => typeof rule === "string" && /^[A-Za-z0-9_-]{1,40}:S[0-9]{1,10}$/.test(rule),
      );
      const ids = [...new Set(rules)].slice(0, 8).join(", ");
      return fail(ids ? `${failure} Unresolved rules: ${ids}.` : failure);
    } catch {
      return fail(`${failure} Issue details unavailable.`);
    }
  } catch {
    return fail("Review evidence unavailable or invalid.");
  }
}
