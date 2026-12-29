import { ARGUS_BUGS_BASE } from "@/lib/config/endpoints";
import { redactSensitiveText } from "@/lib/diagnostics/redact";

declare const __APP_VERSION__: string;

const ENDPOINT =
  (import.meta.env.VITE_BUG_REPORT_ENDPOINT as string | undefined) || ARGUS_BUGS_BASE;

export type Severity = "low" | "normal" | "high" | "critical";

export type BugReportInput = {
  summary: string;
  severity: Severity;
  steps: string;
  expected: string;
  actual: string;
  reporterName: string;
  reporterGithub: string;
  reporterContact: string;
  consentCredit: boolean;
  files: File[];
};

export type Diagnostics = {
  appVersion: string;
  os: string;
  osVersion: string;
  ua: string;
  viewport: string;
  locale: string;
  flags: {
    playerEngine: string;
    region: string;
    hasTmdb: boolean;
    hasRpdb: boolean;
    hasTrakt: boolean;
    hasStremio: boolean;
    debridCount: number;
    addonCount: number | null;
    iptvCount: number;
  };
  mpvProbe: { available: boolean; version: string | null; error: string | null } | null;
  recentErrors: Array<{ ts: number; msg: string; src?: string }>;
};

const ERR_BUFFER: Array<{ ts: number; msg: string; src?: string }> = [];
const MAX_ERRORS = 50;
let installed = false;

export function installBugReportErrorCapture() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("error", (e) => {
    push(
      `${e.message}${e.filename ? ` (${e.filename}:${e.lineno ?? "?"})` : ""}`,
      "window.onerror",
    );
  });
  window.addEventListener("unhandledrejection", (e) => {
    const r = e.reason as unknown;
    const msg = r instanceof Error ? `${r.name}: ${r.message}` : String(r);
    push(msg, "unhandledrejection");
  });
}

function push(msg: string, src?: string) {
  ERR_BUFFER.push({ ts: Date.now(), msg: redactSensitiveText(msg).slice(0, 600), src });
  while (ERR_BUFFER.length > MAX_ERRORS) ERR_BUFFER.shift();
}

export function getRecentErrors() {
  return ERR_BUFFER.slice();
}

export async function collectDiagnostics(opts: {
  playerEngine: string;
  region: string;
  hasTmdb: boolean;
  hasRpdb: boolean;
  hasTrakt: boolean;
  hasStremio: boolean;
  debridCount: number;
  addonCount: number | null;
  iptvCount: number;
}): Promise<Diagnostics> {
  let osName = "unknown";
  let osVer = "";
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  if (/windows nt 10/i.test(ua)) osName = "Windows";
  else if (/mac os x/i.test(ua)) osName = "macOS";
  else if (/linux/i.test(ua)) osName = "Linux";
  try {
    if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
      const modName = "@tauri-apps/plugin-os";
      const osMod: { platform?: () => Promise<string>; version?: () => Promise<string> } =
        await import(/* @vite-ignore */ modName).catch(() => ({}));
      try {
        osName = (await osMod.platform?.()) || osName;
      } catch {}
      try {
        osVer = (await osMod.version?.()) || "";
      } catch {}
    }
  } catch {}

  const viewport =
    typeof window !== "undefined" ? `${window.innerWidth}x${window.innerHeight}` : "";

  let mpvProbe: Diagnostics["mpvProbe"] = null;
  try {
    if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
      const { probeMpv } = await import("@/lib/player/mpv");
      const probe = await probeMpv();
      mpvProbe = { available: probe.available, version: probe.version, error: probe.error };
    }
  } catch {}

  return {
    appVersion: typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev",
    os: osName,
    osVersion: osVer,
    ua,
    viewport,
    locale: typeof navigator !== "undefined" ? navigator.language : "",
    flags: opts,
    mpvProbe,
    recentErrors: getRecentErrors().slice(-20),
  };
}

async function postReportForm(fd: FormData): Promise<Response> {
  const url = `${ENDPOINT}/v1/reports`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
      try {
        const modName = "@tauri-apps/plugin-http";
        const httpMod = (await import(/* @vite-ignore */ modName)) as {
          fetch?: typeof fetch;
        };
        if (typeof httpMod.fetch === "function") {
          return await httpMod.fetch(url, { method: "POST", body: fd, signal: ctrl.signal });
        }
      } catch {
        // Fall back to WebView fetch if plugin-http is unavailable
      }
    }
    return await fetch(url, { method: "POST", body: fd, signal: ctrl.signal });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/load failed|failed to fetch|abort|network/i.test(msg)) {
      throw new Error("Report server unreachable. Use 'Report on GitHub' or 'Copy report'.");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function submitErrorReport(args: {
  code: string;
  title: string;
  message: string;
  detail?: string;
}): Promise<{ id: string }> {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const winMatch = ua.match(/Windows NT ([\d.]+)/i);
  const macMatch = ua.match(/Mac OS X ([\d_.]+)/i);
  let os = "unknown";
  let osVersion = "";
  if (winMatch) {
    os = "Windows";
    osVersion = winMatch[1] === "10.0" ? "10/11" : winMatch[1];
  } else if (macMatch) {
    os = "macOS";
    osVersion = macMatch[1].replace(/_/g, ".");
  } else if (/linux/i.test(ua)) {
    os = "Linux";
  }
  const safeMessage = redactSensitiveText(args.message);
  const safeDetail = args.detail ? redactSensitiveText(args.detail) : null;
  const summary = `[${args.code}] ${args.title}: ${safeMessage}`.slice(0, 240);
  const fd = new FormData();
  fd.set("summary", summary);
  fd.set("severity", "high");
  fd.set("steps", "");
  fd.set("expected", "");
  fd.set("actual", safeMessage);
  fd.set("reporter_name", "");
  fd.set("reporter_github", "");
  fd.set("reporter_contact", "");
  fd.set("consent_credit", "0");
  fd.set("app_version", typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev");
  fd.set("os", os);
  fd.set("os_version", osVersion);
  fd.set("ua", ua);
  fd.set(
    "viewport",
    typeof window !== "undefined" ? `${window.innerWidth}x${window.innerHeight}` : "",
  );
  fd.set("locale", typeof navigator !== "undefined" ? navigator.language : "");
  fd.set(
    "diagnostics",
    JSON.stringify({
      source: "auto-error-report",
      code: args.code,
      title: args.title,
      detail: safeDetail,
      path:
        typeof window !== "undefined"
          ? redactSensitiveText(window.location.pathname + window.location.hash)
          : "",
      recentErrors: getRecentErrors().slice(-20),
    }),
  );
  const res = await postReportForm(fd);
  if (!res.ok) {
    const j = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(j.error || `HTTP ${res.status}`);
  }
  return (await res.json()) as { id: string };
}

export async function submitBugReport(
  input: BugReportInput,
  diag: Diagnostics,
): Promise<{ id: string }> {
  const fd = new FormData();
  fd.set("summary", input.summary);
  fd.set("severity", input.severity);
  fd.set("steps", input.steps);
  fd.set("expected", input.expected);
  fd.set("actual", input.actual);
  fd.set("reporter_name", input.reporterName);
  fd.set("reporter_github", input.reporterGithub);
  fd.set("reporter_contact", input.reporterContact);
  fd.set("consent_credit", input.consentCredit ? "1" : "0");
  fd.set("app_version", diag.appVersion);
  fd.set("os", diag.os);
  fd.set("os_version", diag.osVersion);
  fd.set("ua", diag.ua);
  fd.set("viewport", diag.viewport);
  fd.set("locale", diag.locale);
  fd.set(
    "diagnostics",
    JSON.stringify({
      flags: diag.flags,
      mpvProbe: diag.mpvProbe,
      recentErrors: diag.recentErrors,
    }),
  );
  for (const f of input.files) fd.append("files", f, f.name);

  const res = await postReportForm(fd);
  if (!res.ok) {
    const j = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(j.error || `HTTP ${res.status}`);
  }
  return (await res.json()) as { id: string };
}

export const ARGUS_GITHUB_REPO = "https://github.com/archiboltmusk/Argus";

function clampIssueBody(body: string, maxLen = 5200): string {
  if (body.length <= maxLen) return body;
  return `${body.slice(0, maxLen - 24)}\n\n...(truncated for URL)`;
}

export function buildGitHubErrorIssueUrl(args: {
  code: string;
  title: string;
  message: string;
  detail?: string;
}): string {
  const version = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev";
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const platform = typeof navigator !== "undefined" ? navigator.platform : "";
  const safeMessage = redactSensitiveText(args.message);
  const safeDetail = redactSensitiveText(args.detail || `${args.code}: ${args.message}`);
  const title = `[Bug][${args.code}] ${args.title}: ${safeMessage}`.slice(0, 120);
  const body = clampIssueBody(
    [
      "### Summary",
      safeMessage,
      "",
      "### Environment",
      `- **App Version:** ${version}`,
      `- **Platform:** ${platform || "unknown"}`,
      `- **User-Agent:** ${ua}`,
      `- **Path:** ${typeof window !== "undefined" ? redactSensitiveText(window.location.pathname + window.location.hash) : ""}`,
      "",
      "### Technical Detail",
      "```",
      safeDetail,
      "```",
    ].join("\n"),
  );
  const url = new URL(`${ARGUS_GITHUB_REPO}/issues`);
  url.pathname = `${url.pathname}/new`;
  url.searchParams.set("labels", "bug");
  url.searchParams.set("title", title);
  url.searchParams.set("body", body);
  return url.toString();
}

export function buildGitHubBugIssueUrl(
  input: Pick<BugReportInput, "summary" | "severity" | "steps" | "expected" | "actual">,
  diag: Diagnostics | null,
): string {
  const version =
    diag?.appVersion ?? (typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev");
  const safeSummary = redactSensitiveText(input.summary.trim() || "Issue report");
  const title = `[Bug] ${safeSummary}`.slice(0, 120);
  const body = clampIssueBody(
    [
      "### Summary",
      input.summary.trim() ? safeSummary : "(Please describe what broke)",
      "",
      `- **Severity:** ${input.severity}`,
      `- **App Version:** ${version}`,
      `- **OS:** ${diag ? `${diag.os} ${diag.osVersion}`.trim() : "unknown"}`,
      `- **Player Engine:** ${diag?.flags.playerEngine ?? "unknown"}`,
      "",
      "### Steps to Reproduce",
      input.steps.trim() ? redactSensitiveText(input.steps.trim()) : "1. ",
      "",
      "### Expected",
      input.expected.trim() ? redactSensitiveText(input.expected.trim()) : "-",
      "",
      "### Actual",
      input.actual.trim() ? redactSensitiveText(input.actual.trim()) : "-",
      ...(diag?.recentErrors.length
        ? [
            "",
            "### Recent Errors",
            "```",
            ...diag.recentErrors
              .slice(-8)
              .map((e) => `[${e.src ?? "err"}] ${redactSensitiveText(e.msg)}`),
            "```",
          ]
        : []),
    ].join("\n"),
  );
  const url = new URL(`${ARGUS_GITHUB_REPO}/issues`);
  url.pathname = `${url.pathname}/new`;
  url.searchParams.set("labels", "bug");
  url.searchParams.set("title", title);
  url.searchParams.set("body", body);
  return url.toString();
}
