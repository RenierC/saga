import { createHash } from "node:crypto";
import { ConvexHttpClient } from "convex/browser";
import * as jpeg from "jpeg-js";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";

const [operation, personalUrl, demoUrl] = process.argv.slice(2);
if (!['create', 'verify'].includes(operation) || !personalUrl || !demoUrl) {
  throw new Error('Usage: bun scripts/convex-isolation-proof.ts create|verify <personal-loopback-url> <demo-loopback-url>');
}
for (const url of [personalUrl, demoUrl]) {
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(url)) throw new Error('Isolation proof accepts only IPv4 loopback endpoints.');
}
const personal = new ConvexHttpClient(personalUrl);
const demo = new ConvexHttpClient(demoUrl);
const retryKey = 'eng05-owned-personal-fixture-v1';
const coverBytes = (() => {
  const rgba = new Uint8Array(64 * 96 * 4);
  for (let i = 0; i < rgba.length; i += 4) { rgba[i] = 47; rgba[i + 1] = 109; rgba[i + 2] = 141; rgba[i + 3] = 255; }
  const encoded = jpeg.encode({ width: 64, height: 96, data: rgba }, 80).data;
  return encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength) as ArrayBuffer;
})();
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

if (operation === 'create') {
  const existing = (await personal.query(api.books.list, { paginationOpts: { numItems: 100, cursor: null } })).page.find(book => book.title === 'ENG-05 personal durability fixture');
  if (existing) throw new Error('Task-owned personal fixture already exists; refusing to overwrite it.');
  const result = await personal.mutation(api.books.create, {
    title: 'ENG-05 personal durability fixture', author: 'Task-owned fixture', retryKey,
    source: { provider: 'manual', id: '', summary: '' },
  });
  const id = result.id
  await personal.mutation(api.books.saveNote, { id, note: 'Private test note that must survive demo reset and restart.', expectedNote: '' });
  await personal.action(api.bookCovers.saveCustom, { id, bytes: coverBytes });
  const book = await personal.query(api.books.get, { id });
  if (!book?.coverUrl || !book.coverThumbUrl) throw new Error('Custom personal cover URLs were not returned.');
  const asset = new Uint8Array(await (await fetch(book.coverUrl)).arrayBuffer());
  const thumb = new Uint8Array(await (await fetch(book.coverThumbUrl)).arrayBuffer());
  if (asset.byteLength === 0 || thumb.byteLength === 0) throw new Error('Stored cover rendition was empty.');
  console.log(JSON.stringify({ result: 'created', retryKey, id, title: book.title, note: book.note, coverSha256: digest(asset), coverBytes: asset.byteLength, thumbnailSha256: digest(thumb), thumbnailBytes: thumb.byteLength }));
} else {
  const before = (await personal.query(api.books.list, { paginationOpts: { numItems: 100, cursor: null } })).page.find(book => book.title === 'ENG-05 personal durability fixture');
  if (!before?.coverUrl || !before.coverThumbUrl) throw new Error('Personal fixture or cover is missing before demo reset.');
  const coverBefore = new Uint8Array(await (await fetch(before.coverUrl)).arrayBuffer());
  const thumbBefore = new Uint8Array(await (await fetch(before.coverThumbUrl)).arrayBuffer());
  if (before.title !== 'ENG-05 personal durability fixture' || before.note !== 'Private test note that must survive demo reset and restart.') throw new Error('Personal fixture fields changed before demo reset.');

  await demo.mutation(api.books.resetDemo, { confirmation: "RESET_FICTIONAL_BOOKS_DEMO" });
  const demoRows = await demo.query(api.books.list, { paginationOpts: { numItems: 100, cursor: null } }).then(page => page.page);
  if (!demoRows.some(book => book.source?.provider === 'saga-demo-fixture' && book.source?.id === 'fixture-moon-sail')) throw new Error('Demo reset did not restore the demo record.');

  const after = (await personal.query(api.books.list, { paginationOpts: { numItems: 100, cursor: null } })).page.find(book => book.title === 'ENG-05 personal durability fixture');
  if (!after || after._id !== before._id || after.title !== before.title || after.note !== before.note || after.coverUrl !== before.coverUrl || after.coverThumbUrl !== before.coverThumbUrl) {
    throw new Error('Demo reset changed personal record identity, fields, or cover references.');
  }
  const coverAfter = new Uint8Array(await (await fetch(after.coverUrl!)).arrayBuffer());
  const thumbAfter = new Uint8Array(await (await fetch(after.coverThumbUrl!)).arrayBuffer());
  if (digest(coverBefore) !== digest(coverAfter) || digest(thumbBefore) !== digest(thumbAfter)) throw new Error('Demo reset changed or deleted personal cover bytes.');
  console.log(JSON.stringify({ result: 'isolated', personalId: after._id, coverSha256: digest(coverAfter), coverBytes: coverAfter.byteLength, thumbnailSha256: digest(thumbAfter), thumbnailBytes: thumbAfter.byteLength, demoReset: 'restored' }));

  await personal.mutation(api.books.remove, { id: after._id as Id<'items'> });
  if ((await personal.query(api.books.list, { paginationOpts: { numItems: 100, cursor: null } }).then(page => page.page)).some(book => book.title === 'ENG-05 personal durability fixture')) throw new Error('Task-owned personal fixture cleanup failed.');
  console.log('PASS task-owned personal fixture and covers removed after isolation proof');
}
