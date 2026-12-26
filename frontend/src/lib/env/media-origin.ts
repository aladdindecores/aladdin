/** The media Worker's origin for the CSP allow list. Unset (local, or edge delivery off) is valid. */
export function readMediaEdgeOrigin(): string | undefined {
  const value = process.env.MEDIA_EDGE_ORIGIN?.trim();
  return value && URL.canParse(value) ? value : undefined;
}
