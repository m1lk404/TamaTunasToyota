export function redactUrls(value) {
  return String(value || "").replace(/https?:\/\/\S+/gi, "[redacted URL]");
}
