export type NegotiableEncoding = "br" | "gzip" | "identity";

const ENCODING_PREFERENCE: readonly NegotiableEncoding[] = ["br", "gzip", "identity"];

const QUALITY_PARAMETER = /^q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/i;

function trimOws(s: string): string { return s.replace(/^[ \t]+|[ \t]+$/g, ""); }

function combine(existing: number | undefined, quality: number): number {
  return existing === undefined ? quality : Math.min(existing, quality);
}

/**
 * Return the highest-quality available representation using the server's
 * preference order to break ties. Callers may disregard a null result and
 * fall back to identity as permitted by RFC 9110 §12.1.
 */
export function negotiateEncoding(
  req: Request | undefined,
  available: readonly NegotiableEncoding[],
): NegotiableEncoding | null {
  const header = req?.headers.get("Accept-Encoding");
  if (header === null || header === undefined) {
    return available.includes("identity")
      ? "identity"
      : ENCODING_PREFERENCE.find((encoding) => available.includes(encoding)) ?? null;
  }
  if (trimOws(header) === "") return available.includes("identity") ? "identity" : null;

  const explicit = new Map<NegotiableEncoding, number>();
  let wildcard: number | undefined;
  for (const rawPart of header.split(",")) {
    const [rawEncoding, ...rawParams] = trimOws(rawPart).split(";");
    if (rawParams.length > 1) continue;

    let quality = 1;
    if (rawParams.length === 1) {
      const match = QUALITY_PARAMETER.exec(trimOws(rawParams[0]));
      if (!match) continue;
      quality = Number(match[1]);
    }

    const rawCoding = trimOws(rawEncoding).toLowerCase();
    const coding = rawCoding === "x-gzip" ? "gzip" : rawCoding;
    if (coding === "*") {
      wildcard = combine(wildcard, quality);
    } else if (ENCODING_PREFERENCE.includes(coding as NegotiableEncoding)) {
      const encoding = coding as NegotiableEncoding;
      explicit.set(encoding, combine(explicit.get(encoding), quality));
    }
  }

  const ranked = ENCODING_PREFERENCE
    .filter((encoding) => available.includes(encoding))
    .map((encoding) => {
      const listed = explicit.get(encoding);
      const quality = listed ?? (encoding === "identity"
        ? (wildcard === 0 ? 0 : 1)
        : (wildcard ?? 0));
      return { encoding, quality };
    })
    .filter(({ quality }) => quality > 0)
    .sort((left, right) => right.quality - left.quality
      || ENCODING_PREFERENCE.indexOf(left.encoding) - ENCODING_PREFERENCE.indexOf(right.encoding));

  return ranked[0]?.encoding ?? null;
}
