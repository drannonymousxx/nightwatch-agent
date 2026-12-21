const base = "https://sonarcloud.io/api/";
const project = "drannonymousxx_nightwatch-agent";

type Gate = {
  ok: boolean;
  detail: string;
  analysisId: string;
  status: string;
  revision: string;
};

type Options = {
  transport?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
};

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function feedback(conditions: unknown): string {
  if (!Array.isArray(conditions)) return "Quality gate failed";
  const messages: string[] = [];
  for (const c of conditions) {
    if (!record(c) || c.status !== "ERROR") continue;
    const { metricKey: m, actualValue: v, errorThreshold: t } = c;
    const numeric = /^-?\d{1,16}(?:\.\d{1,10})?$/;
    if (typeof m !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(m)) continue;
    if (typeof v !== "string" || typeof t !== "string" || !numeric.test(v) || !numeric.test(t)) continue;
    messages.push(`${m}: ${v} (threshold ${t})`);
    if (messages.length === 5) break;
  }
  return messages.join("; ") || "Quality gate failed";
}

export async function pollGate(sha: string, options: Options = {}): Promise<Gate> {
  const result: Gate = { ok: false, detail: "Invalid SHA", analysisId: "", status: "ERROR", revision: "" };
  if (!/^[a-f0-9]{40}$/i.test(sha)) return result;
  const transport = options.transport ?? fetch;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  async function get(path: string): Promise<unknown> {
    const response = await transport(base + path, {
      method: "GET", redirect: "error", credentials: "omit", signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error("Unavailable");
    return response.json();
  }
  for (let attempt = 0; attempt < 24; attempt++) {
    if (attempt) await sleep(15000);
    try {
      const data = await get(`project_analyses/search?project=${project}&ps=30`);
      if (!record(data) || !Array.isArray(data.analyses)) throw new Error("Malformed");
      const match: unknown = data.analyses.find((a: unknown) =>
        record(a) && typeof a.revision === "string" && a.revision.toLowerCase() === sha.toLowerCase(),
      );
      if (!record(match)) {
        result.detail = "No matching analysis";
        result.status = "NONE";
        continue;
      }
      if (typeof match.key !== "string" || !/^[\w-]{1,128}$/.test(match.key)) throw new Error("Malformed");
      result.analysisId = match.key;
      result.revision = sha.toLowerCase();
      const gate = await get(`qualitygates/project_status?analysisId=${encodeURIComponent(match.key)}`);
      if (!record(gate) || !record(gate.projectStatus)) throw new Error("Malformed");
      const { status, conditions } = gate.projectStatus;
      if (status === "OK") return { ...result, ok: true, status, detail: "Quality gate passed" };
      if (status === "ERROR" || status === "WARN") return { ...result, status, detail: feedback(conditions) };
      if (status !== "NONE") throw new Error("Malformed");
      result.status = status;
      result.detail = "Quality gate pending";
    } catch {
      result.status = "ERROR";
      result.detail = "Quality gate unavailable or malformed";
    }
  }
  return result;
}
