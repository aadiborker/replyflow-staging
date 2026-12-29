import { matchesWholeWord } from "@/lib/text/whole-word";

export function matchTextRoute(text: string, raw: unknown): string | null {
  if (!Array.isArray(raw)) return null;
  const matches: { phrase: string; target: string }[] = [];
  for (const rule of raw) {
    if (!rule || typeof rule.next_node_key !== "string" || !Array.isArray(rule.phrases)) continue;
    for (const phrase of rule.phrases) {
      if (typeof phrase === "string" && phrase.trim() && matchesWholeWord(text, phrase)) {
        matches.push({ phrase: phrase.toLowerCase(), target: rule.next_node_key });
      }
    }
  }
  const targets = new Set(matches.filter((match) => !matches.some((other) =>
    other.phrase.length > match.phrase.length && other.phrase.includes(match.phrase),
  )).map((match) => match.target));
  return targets.size === 1 ? [...targets][0] : null;
}
