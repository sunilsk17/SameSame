/**
 * File size limits for the browser. Everything is held in the tab's memory (the raw bytes,
 * the parsed rows and the matching indexes), so very large files can exhaust it.
 */
export const MAX_FILE_BYTES = 300 * 1024 * 1024;
export const LARGE_FILE_BYTES = 50 * 1024 * 1024;

export function formatBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(n >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} bytes`;
}

export function checkFileSize(size: number): { error?: string; warning?: string } {
  if (size > MAX_FILE_BYTES) {
    return {
      error:
        `This file is ${formatBytes(size)}, above the ${formatBytes(MAX_FILE_BYTES)} a browser tab can safely handle. ` +
        "Split it (for example by month) or remove columns you do not need, then try again.",
    };
  }
  if (size > LARGE_FILE_BYTES) {
    return { warning: `Large file (${formatBytes(size)}). Reading and matching may take a minute and use a lot of memory.` };
  }
  return {};
}
