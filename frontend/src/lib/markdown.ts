const JOURNAL_TOKEN =
  /\[\[note:[0-9a-zA-Z-]+(?:\|[^\]]*)?\]\]|\/date\s+[^\n]+/g;

/**
 * Trim long Markdown without slicing through `/date` or `[[note:…]]` tokens
 * (they would stop rendering as links) or through inline Markdown links.
 */
export function truncateBody(body: string, limit: number): string {
  if (body.length <= limit) return body;

  const tokens: Array<[number, number]> = [];
  for (const match of body.matchAll(JOURNAL_TOKEN)) {
    const start = match.index ?? 0;
    tokens.push([start, start + match[0].length]);
  }

  let cut = limit;
  const crossing = tokens.find(([start, end]) => start < cut && cut < end);
  if (crossing) cut = crossing[0];

  const newline = body.lastIndexOf("\n", cut - 1);
  const space = body.lastIndexOf(" ", cut - 1);
  for (const candidate of [newline, space]) {
    const insideToken = tokens.some(
      ([start, end]) => start < candidate && candidate < end,
    );
    if (candidate > limit / 2 && !insideToken) {
      cut = candidate;
      break;
    }
  }

  // Step back out of a partially written inline link, if the cut landed inside one.
  for (let attempt = 0; attempt < 5 && cut > 0; attempt += 1) {
    const lineStart = body.lastIndexOf("\n", cut - 1) + 1;
    const segment = body.slice(lineStart, cut);
    const openBracket = segment.lastIndexOf("[");
    if (openBracket > segment.lastIndexOf("]")) {
      cut = lineStart + openBracket;
      continue;
    }
    const destination = segment.lastIndexOf("](");
    if (destination >= 0 && segment.indexOf(")", destination) === -1) {
      const linkStart = segment.lastIndexOf("[", destination);
      cut = lineStart + (linkStart >= 0 ? linkStart : destination);
      continue;
    }
    break;
  }

  const trimmed = body.slice(0, cut).trimEnd();
  return trimmed ? `${trimmed}…` : "";
}
