const SENSITIVE_NAME =
  /(token|secret|password|passwd|authorization|cookie|private[_-]?key|client[_-]?secret)/i;

export function isSensitiveName(name: string): boolean {
  return SENSITIVE_NAME.test(name);
}

export function sanitizeUrl(value: string): string {
  try {
    const url = new URL(value);
    url.username = "";
    url.password = "";
    for (const key of [...url.searchParams.keys()]) {
      if (isSensitiveName(key)) url.searchParams.set(key, "[REDACTED]");
    }
    return url.toString();
  } catch {
    return value.replace(/\/\/[^/@\s]+@/g, "//[REDACTED]@");
  }
}

export function redactValue(value: unknown, key = ""): unknown {
  if (isSensitiveName(key)) return "[REDACTED]";
  if (Array.isArray(value)) return value.map((item) => redactValue(item));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([childKey, childValue]) => [
        childKey,
        redactValue(childValue, childKey),
      ]),
    );
  }
  if (typeof value !== "string") return value;
  return sanitizeUrl(value)
    .replace(
      /\b(token|secret|password|passwd|authorization|cookie|private[_-]?key|client[_-]?secret)\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
      "$1=[REDACTED]",
    )
    .replace(/\bBearer\s+\S+/gi, "******");
}

export function sanitizeCommandLine(value: string): string {
  const parts = value.split(/\s+/);
  let redactNext = false;
  return parts
    .map((part) => {
      if (redactNext) {
        redactNext = false;
        return "[REDACTED]";
      }
      if (
        /^--?(token|secret|password|passwd|authorization|cookie|private-key|client-secret)$/i.test(
          part,
        )
      ) {
        redactNext = true;
        return part;
      }
      return String(redactValue(part));
    })
    .join(" ");
}
