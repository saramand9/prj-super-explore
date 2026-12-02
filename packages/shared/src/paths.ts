export function normalizeWindowsDriveRoot(path: string): string {
  return /^[A-Za-z]:$/.test(path) ? `${path}\\` : path;
}
