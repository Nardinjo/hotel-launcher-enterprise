/** Saves a blob as a file through the browser's download. */
export function saveBlob(blob: Blob, fileName: string): void {
  const href = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href, download: fileName });
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(href);
}

/** The file name from a Content-Disposition header, or the fallback. */
export const dispositionName = (header: unknown, fallback: string) => /filename="([^"]+)"/.exec(String(header ?? ''))?.[1] ?? fallback;
