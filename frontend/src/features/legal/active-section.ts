/**
 * Which section the reader is in and how far through it (0 to 1), from the sections' viewport edges and a reading line.
 * `atEnd` picks the last section: a short one can never reach the reading line at the bottom of the page.
 * Above the first section the index is 0 and `started` is false.
 */
export function activeSection(edges: readonly { top: number; bottom: number }[], line: number, atEnd: boolean): { index: number; progress: number; started: boolean } {
  let index = 0;
  edges.forEach((edge, i) => { if (edge.top <= line) index = i; });
  if (atEnd && edges.length > 0) return { index: edges.length - 1, progress: 1, started: true };
  const edge = edges[index];
  if (!edge || edge.top > line) return { index, progress: 0, started: false };
  const height = edge.bottom - edge.top;
  return { index, progress: height > 0 ? Math.min(1, (line - edge.top) / height) : 1, started: true };
}
