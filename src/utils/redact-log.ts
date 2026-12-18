export interface LogRedactionInput {
  value: unknown;
  depth?: number;
  seen?: WeakSet<object>;
}

const sensitive =
  /^(authorization|cookie|set-cookie|password|secret|apiKey|api_key|accessKeyId|secretAccessKey|token|accessToken|refreshToken|attemptToken|.*session[_-]?token|.*api[_-]?key|.*access[_-]?key[_-]?id|.*secret.*|.*password.*|connectionString|database[_-]?url|redis[_-]?url|signedUrl|url|query|prompt|documentText|text|content|body)$/i;
const redactLog = ({
  value,
  depth = 0,
  seen = new WeakSet<object>(),
}: LogRedactionInput): unknown => {
  if (typeof value === "string") {
    if (/X-Amz-(?:Signature|Credential)=/i.test(value))
      return "[REDACTED_SIGNED_URL]";
    return value
      .replace(/(postgres(?:ql)?|rediss?):\/\/[^\s@]+@/gi, "$1://[REDACTED]@")
      .replace(/Bearer\s+[^\s]+/gi, "Bearer [REDACTED]");
  }
  if (!value || typeof value !== "object") return value;
  if (depth > 8 || seen.has(value)) return "[REDACTED_NESTED_VALUE]";
  seen.add(value);
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value))
    return value
      .slice(0, 100)
      .map((entry) => redactLog({ value: entry, depth: depth + 1, seen }));
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      sensitive.test(key)
        ? "[REDACTED]"
        : redactLog({ value: entry, depth: depth + 1, seen }),
    ]),
  );
};
export default redactLog;
