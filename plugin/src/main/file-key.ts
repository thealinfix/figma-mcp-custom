export function getPrivateFileKey(): string | null {
  try {
    return figma.fileKey ?? null;
  } catch {
    // Some editor contexts do not expose the private Plugin API.
    return null;
  }
}
