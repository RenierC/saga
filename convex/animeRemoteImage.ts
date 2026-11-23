"use node";

import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { BlockList, isIP } from "node:net";
import sharp from "sharp";
import { COVER_LIMITS } from "./coverImage";

const MAX_DOWNLOAD = 8 * 1024 * 1024;
const TIMEOUT_MS = 8_000;
const blocked = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(address, prefix, "ipv4");
for (const [address, prefix] of [
  ["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20],
] as const) blocked.addSubnet(address, prefix, "ipv6");

export function publicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, "ipv4");
  if (family !== 6) return false;
  // Global unicast only; this excludes loopback, private, link-local,
  // IPv4-mapped, multicast and translation prefixes.
  const first = Number.parseInt(address.split(":")[0] || "0", 16);
  return first >= 0x2000 && first <= 0x3fff && !blocked.check(address, "ipv6");
}

type Address = { address: string; family: number };
type Dependencies = {
  resolve: (host: string) => Promise<Address[]>;
  download: (url: URL, address: Address) => Promise<Uint8Array>;
};

function safeUrl(input: string): URL {
  if (input.length > 2000) throw new Error("Artwork URL is too long");
  let url: URL;
  try { url = new URL(input); } catch { throw new Error("Artwork URL is invalid"); }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443") || url.hash) {
    throw new Error("Artwork URL must be a public HTTPS image on port 443");
  }
  return url;
}

async function timeout<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([promise, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Artwork request timed out")), TIMEOUT_MS);
    })]);
  } finally { if (timer) clearTimeout(timer); }
}

function pinnedDownload(url: URL, selected: Address): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    let done = false;
    const deadline = setTimeout(() => { req.destroy(); fail(new Error("Artwork request timed out")); }, TIMEOUT_MS);
    const fail = (error: Error) => { if (!done) { done = true; clearTimeout(deadline); reject(error); } };
    const req = request(url, {
      headers: { accept: "image/jpeg,image/png,image/webp" },
      // Pin the validated address to this socket. Do not resolve it again after
      // validation: that would permit a DNS rebinding between check and use.
      lookup: (_host, _options, callback) => callback(null, selected.address, selected.family),
      family: selected.family, timeout: TIMEOUT_MS,
    }, response => {
      if (!response.statusCode || response.statusCode < 200 || response.statusCode >= 300) {
        fail(new Error("Artwork server returned an error or redirect"));
        response.destroy();
        req.destroy();
        return;
      }
      const type = response.headers["content-type"]?.split(";", 1)[0]?.trim().toLowerCase();
      if (type && !["image/jpeg", "image/png", "image/webp", "application/octet-stream"].includes(type)) {
        fail(new Error("Artwork response is not a supported image"));
        response.destroy();
        req.destroy();
        return;
      }
      const length = Number(response.headers["content-length"]);
      if (Number.isFinite(length) && length > MAX_DOWNLOAD) {
        fail(new Error("Artwork exceeds the download limit"));
        response.destroy();
        req.destroy();
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_DOWNLOAD) {
          fail(new Error("Artwork exceeds the download limit"));
          response.destroy();
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      response.on("error", () => fail(new Error("Artwork download failed")));
      response.on("end", () => {
        if (!done) { done = true; clearTimeout(deadline); resolve(new Uint8Array(Buffer.concat(chunks))); }
      });
    });
    req.on("timeout", () => { req.destroy(); fail(new Error("Artwork request timed out")); });
    req.on("error", () => fail(new Error("Artwork could not be reached")));
    req.end();
  });
}

const defaults: Dependencies = {
  resolve: async host => await lookup(host, { all: true, verbatim: true }),
  download: pinnedDownload,
};

export async function fetchRemoteImage(input: string, dependencies: Dependencies = defaults): Promise<Uint8Array> {
  const url = safeUrl(input);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const literal = isIP(host);
  const addresses = literal ? [{ address: host, family: literal }] : await timeout(dependencies.resolve(host));
  if (!addresses.length || addresses.some(row => !publicAddress(row.address) || isIP(row.address) !== row.family)) {
    throw new Error("Artwork host must resolve only to public addresses");
  }
  const bytes = await timeout(dependencies.download(url, addresses[0]!));
  if (!bytes.length || bytes.length > MAX_DOWNLOAD) throw new Error("Artwork exceeds the download limit");
  return bytes;
}

function supportedSignature(bytes: Uint8Array) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return b.length >= 12 && (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ||
    b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
    b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP");
}

export async function normalizeRemoteImage(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > MAX_DOWNLOAD || !supportedSignature(bytes)) throw new Error("Artwork is not a supported JPEG, PNG or WebP image");
  const source = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const options = { limitInputPixels: COVER_LIMITS.decodedPixels, failOn: "error" as const, sequentialRead: true, animated: false };
  const metadata = await sharp(source, options).metadata();
  if (!metadata.width || !metadata.height || metadata.width * metadata.height > COVER_LIMITS.decodedPixels || (metadata.pages ?? 1) > 1 || !["jpeg", "png", "webp"].includes(metadata.format ?? "")) {
    throw new Error("Artwork dimensions or format are unsupported");
  }
  async function rendition(edge: number, maximum: number): Promise<Uint8Array> {
    for (const quality of [82, 65, 45, 25]) {
      const data = await sharp(source, options).rotate().resize({ width: edge, height: edge, fit: "inside", withoutEnlargement: true }).jpeg({ quality }).toBuffer();
      if (data.length <= maximum) return new Uint8Array(data);
    }
    throw new Error("Artwork could not be reduced within the storage limit");
  }
  return { detail: await rendition(COVER_LIMITS.detailEdge, COVER_LIMITS.detailBytes), gallery: await rendition(COVER_LIMITS.galleryEdge, COVER_LIMITS.galleryBytes) };
}
