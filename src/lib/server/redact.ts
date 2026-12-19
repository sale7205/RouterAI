/**
 * Strips credential-looking substrings out of text that came from an upstream
 * provider before it is shown to a user or stored in their chat history.
 * Several providers echo the submitted key (or internal host details) back in
 * error bodies, and those bodies are surfaced in the UI.
 */
const SECRET_PATTERNS: Array<RegExp> = [
  // Provider key formats: OpenAI/DeepSeek/Moonshot sk-…, Anthropic sk-ant-…, xAI xai-…
  /\bsk-[A-Za-z0-9_-]{8,}/g,
  /\bxai-[A-Za-z0-9_-]{8,}/g,
  // Google API keys
  /\bAIza[A-Za-z0-9_-]{10,}/g,
  // Bearer / api-key assignments in prose or JSON
  /\b(bearer|api[_-]?key|x-api-key|authorization)(["'\s:=]+)([A-Za-z0-9._~+/-]{12,}=*)/gi,
  // Long opaque tokens (JWTs and base64/hex blobs)
  /\beyJ[A-Za-z0-9._-]{20,}/g,
  /\b[A-Fa-f0-9]{32,}\b/g,
  // Private/loopback hosts, which can name internal infrastructure when a
  // self-hosted gateway sits behind ANTHROPIC_BASE_URL and friends.
  /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|127\.\d{1,3}\.\d{1,3}\.\d{1,3})(?::\d{1,5})?\b/g,
];

export function redactSecrets(value: string): string {
  let output = value;
  for (const pattern of SECRET_PATTERNS) {
    output = output.replace(pattern, (match, ...groups) => {
      // For the labelled form, keep the label and mask only the value.
      if (groups.length >= 3 && typeof groups[0] === "string") {
        return `${groups[0]}${groups[1]}[redacted]`;
      }
      return "[redacted]";
    });
  }
  return output;
}
