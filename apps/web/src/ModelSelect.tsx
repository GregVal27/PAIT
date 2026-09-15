import type { ModelInfo } from "./types";

export type GeminiLane = "ide" | "api";

const PLATFORM_ORDER = [
  "cursor",
  "antigravity-ide",
  "gemini-api",
  "cloudcode",
  "zcode",
  "other",
] as const;

type PlatformId = (typeof PLATFORM_ORDER)[number];

const PLATFORM_LABEL: Record<PlatformId, string> = {
  cursor: "Cursor — токены Cursor",
  "antigravity-ide": "Antigravity IDE — подписка Google AI Pro",
  "gemini-api": "Gemini API — ключ AI Studio (не Google AI Pro)",
  cloudcode: "CloudCode — токены Google Cloud",
  zcode: "ZCode — токены ZCode",
  other: "Другое",
};

const PER_GROUP = 5;

export function modelCompany(id: string, provider?: string): string {
  const m = id.toLowerCase();
  if (m.includes("composer")) return "Cursor";
  if (m.startsWith("grok")) return "xAI";
  if (m.startsWith("claude")) return "Anthropic";
  if (m.startsWith("gpt-") || /^o[1-4]/.test(m) || m.startsWith("chatgpt")) return "OpenAI";
  if (m.startsWith("gemini") || m.includes("gemini")) return "Google";
  if (m.includes("deepseek") || m.startsWith("zcode")) return "DeepSeek";
  if (m.startsWith("cloudcode") || m.includes("codey")) return "Google Cloud";
  if (m.startsWith("kimi")) return "Moonshot";
  if (m.startsWith("glm")) return "Zhipu";
  if (provider === "antigravity") return "Google";
  if (provider === "zcode") return "DeepSeek";
  if (provider === "cloudcode") return "Google Cloud";
  if (provider === "cursor") return "Cursor";
  return "Другие";
}

/** Where the run is billed — explicit bot provider wins over the model name. */
export function modelPlatform(
  id: string,
  provider?: string,
  geminiLane: GeminiLane = "api",
): PlatformId {
  const p = (provider || "default").toLowerCase();
  const m = id.toLowerCase();
  if (p === "cursor") return "cursor";
  if (p === "antigravity") return geminiLane === "ide" ? "antigravity-ide" : "gemini-api";
  if (p === "cloudcode") return "cloudcode";
  if (p === "zcode") return "zcode";
  if (m.startsWith("gemini") || m.includes("antigravity")) {
    return geminiLane === "ide" ? "antigravity-ide" : "gemini-api";
  }
  if (m.startsWith("cloudcode") || m.includes("codey")) return "cloudcode";
  if (m.startsWith("zcode") || m.includes("deepseek")) return "zcode";
  return "cursor";
}

export function tokenLaneLabel(id: string, provider?: string, geminiLane: GeminiLane = "api"): string {
  const plat = modelPlatform(id, provider, geminiLane);
  if (plat === "cursor") return "токены Cursor";
  if (plat === "antigravity-ide") return "Antigravity IDE · Google AI Pro";
  if (plat === "gemini-api") return "Gemini API · AI Studio";
  if (plat === "cloudcode") return "токены Google Cloud";
  if (plat === "zcode") return "токены ZCode";
  return PLATFORM_LABEL[plat];
}

export function shortLaneLabel(id: string, provider?: string, geminiLane: GeminiLane = "api"): string {
  const plat = modelPlatform(id, provider, geminiLane);
  if (plat === "cursor") return "Cursor";
  if (plat === "antigravity-ide") return "Antigravity IDE";
  if (plat === "gemini-api") return "Gemini API";
  if (plat === "cloudcode") return "CloudCode";
  if (plat === "zcode") return "ZCode";
  return "—";
}

function groupedModels(models: ModelInfo[], currentId: string | undefined, geminiLane: GeminiLane) {
  const list = [...models];
  if (currentId && !list.some((m) => m.id === currentId)) {
    list.unshift({ id: currentId, displayName: currentId });
  }
  const buckets = new Map<PlatformId, ModelInfo[]>();
  for (const m of list) {
    const platform = modelPlatform(m.id, m.provider, geminiLane);
    const arr = buckets.get(platform) ?? [];
    if (!arr.some((x) => x.id === m.id)) arr.push(m);
    buckets.set(platform, arr);
  }
  return PLATFORM_ORDER.filter((p) => buckets.has(p)).map((platform) => {
    const all = buckets.get(platform)!;
    const current = all.find((m) => m.id === currentId);
    const rest = all.filter((m) => m.id !== currentId).slice(0, current ? PER_GROUP - 1 : PER_GROUP);
    return { platform, label: PLATFORM_LABEL[platform], models: current ? [current, ...rest] : rest };
  });
}

export function ModelSelect({
  value,
  models,
  onChange,
  ariaLabel,
  geminiLane = "api",
}: {
  value: string;
  models: ModelInfo[];
  onChange: (modelId: string) => void;
  ariaLabel?: string;
  geminiLane?: GeminiLane;
}) {
  const groups = groupedModels(models, value, geminiLane);
  return (
    <select value={value} aria-label={ariaLabel} onChange={(e) => onChange(e.target.value)}>
      {groups.map((g) => (
        <optgroup key={g.platform} label={g.label}>
          {g.models.map((m) => {
            const company = modelCompany(m.id, m.provider);
            return (
              <option key={`${m.provider ?? ""}:${m.id}`} value={m.id}>
                {company} · {m.displayName}
              </option>
            );
          })}
        </optgroup>
      ))}
    </select>
  );
}
