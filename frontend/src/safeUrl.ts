export function safe(url?: string | null) {
  return url && /^https?:\/\//i.test(url) && URL.canParse(url) ? url : undefined
}
