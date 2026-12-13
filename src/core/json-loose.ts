/** Parses JSON that may start with a byte-order mark, which Windows PowerShell and many editors write. */
export function parseJsonLoose<T = unknown>(text: string): T {
  return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text) as T;
}
