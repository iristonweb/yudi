export function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, "\\$&");
}

export function makeContainsLikePattern(raw: string): string {
  return `%${escapeLikePattern(raw)}%`;
}
