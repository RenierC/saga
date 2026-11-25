export function safeUrl(input: string): URL {
  if (input.length > 2000) throw new Error("Artwork URL is too long");
  let url: URL;
  try { url = new URL(input); } catch { throw new Error("Artwork URL is invalid"); }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443") || url.hash) {
    throw new Error("Artwork URL must be a public HTTPS image on port 443");
  }
  return url;
}
