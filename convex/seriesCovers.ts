"use node";
import { v } from "convex/values";
import { action } from "./_generated/server";
import type { ActionCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { normalizeJpegCover } from "./coverImage";
import { requireLocalAction } from "./policy";

function jpeg(bytes: Uint8Array) { return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: "image/jpeg" }); }
async function store(ctx: ActionCtx, detail: Uint8Array, gallery: Uint8Array) { const detailId=await ctx.storage.store(jpeg(detail)); try{return {detailId,galleryId:await ctx.storage.store(jpeg(gallery))}}catch(error){await ctx.storage.delete(detailId).catch(()=>undefined);throw error} }
export const saveCustom = action({ args: { id: v.id("items"), intentId: v.string(), expectedRevision: v.number(), jpeg: v.bytes() }, returns: v.null(), handler: async (ctx,args) => {
  await requireLocalAction(ctx); if(!args.intentId.trim()||args.intentId.length>200)throw new Error("Invalid artwork intent"); const input=new Uint8Array(args.jpeg); const renditions=normalizeJpegCover(input); const hash=await crypto.subtle.digest("SHA-256",input); const fingerprint=JSON.stringify({action:"saveCustom",id:args.id,expectedRevision:args.expectedRevision,digest:Array.from(new Uint8Array(hash)).map(b=>b.toString(16).padStart(2,"0")).join("")});
  const job:{revision:number;replay:boolean}|null=await ctx.runMutation(internal.series.beginCustomCover,{id:args.id,intentId:args.intentId,expectedRevision:args.expectedRevision,fingerprint}); if(!job)throw new Error("Series no longer exists"); if(job.replay)return null;
  let stored:{detailId:Id<"_storage">;galleryId:Id<"_storage">}|undefined;try{stored=await store(ctx,renditions.detail.bytes,renditions.gallery.bytes);const attached:boolean=await ctx.runMutation(internal.series.finishCustomCover,{id:args.id,intentId:args.intentId,revision:job.revision,...stored});if(!attached)throw new Error("Artwork changed while processing; keep the current image and retry");return null}catch(error){if(stored)await ctx.runMutation(internal.books.cleanupCoverAssets,{ids:[stored.detailId,stored.galleryId]}).catch(()=>undefined);await ctx.runMutation(internal.series.failCustomCover,{id:args.id,revision:job.revision}).catch(()=>undefined);throw error}
} });
