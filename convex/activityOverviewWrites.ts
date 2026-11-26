import type { MutationBuilder } from "convex/server";
import { internalMutation as baseInternalMutation, mutation as baseMutation, type MutationCtx } from "./_generated/server";
import type { DataModel } from "./_generated/dataModel";


const watched = new Set(["items", "activity", "animeActions", "seriesActions"]);
type AnyArgs = Record<string, unknown>;

function canonical(value: any): any {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}
function same(a: unknown, b: unknown) {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

async function tableForId(ctx: MutationCtx, id: any) {
  for (const table of watched) if (await ctx.db.normalizeId(table as "items" | "activity" | "animeActions" | "seriesActions", id)) return table;
  return null;
}

function tracked(builder: MutationBuilder<DataModel, "public" | "internal">): MutationBuilder<DataModel, "public" | "internal"> {
  return ((definition: any) => builder({
    ...definition,
    handler: async (ctx: MutationCtx, args: AnyArgs) => {
      const restoreState = await ctx.db.query("demoRestoreControl").first();
      if (restoreState && (restoreState.status === "capturing" || restoreState.status === "restoring" || (restoreState.status === "failed" && restoreState.baselineGeneration !== undefined))) {
        throw new Error("Demo library writes are paused while a restore operation is active.");
      }
      const intentId = typeof args.intentId === "string" ? args.intentId : typeof args.retryKey === "string" ? args.retryKey : null;
      // Known receipts are tombstoned during restore. A never-submitted offline
      // create has no server receipt to identify; its client must carry a library
      // generation token before a future cross-tab/offline write is accepted.
      if (intentId) {
        const tombstone = await ctx.db.query("demoRestoreTombstones").withIndex("by_intent", q => q.eq("intentId", intentId)).unique();
        if (tombstone) throw new Error("This write intent predates the last demo restore and cannot be replayed.");
      }
      if (typeof args.title === "string" && args.id === undefined && args.expectedGeneration !== undefined) {
        if (!Number.isSafeInteger(args.expectedGeneration) || (args.expectedGeneration as number) < 0) throw new Error("Invalid expected demo library generation.");
      }
      if (typeof args.title === "string" && args.id === undefined) {
        const library = await ctx.db.query("libraryRuntime").first();
        if (library) {
          const generation = library.restoreGeneration ?? 0;
          if (args.expectedGeneration !== undefined && args.expectedGeneration !== generation) throw new Error("The library changed; refresh before creating this item.");
          if (library.mode === "demo" && args.expectedGeneration === undefined && generation > 0) throw new Error("A current expectedGeneration is required to create items after a demo restore.");
        }
      }
      let changed = false;
      const rawDb = ctx.db;
      const db = new Proxy(rawDb, {
        get(target, property) {
          const original = Reflect.get(target, property, target);
          if (!["insert", "patch", "replace", "delete"].includes(String(property))) return typeof original === "function" ? original.bind(target) : original;
          return async (...callArgs: any[]) => {
            const explicitTable = typeof callArgs[0] === "string" && watched.has(callArgs[0]);
            const id = explicitTable ? callArgs[1] : callArgs[0];
            const patchValue = explicitTable ? callArgs[2] : callArgs[1];
            let willChange = false;
            if (property === "insert") willChange = watched.has(String(callArgs[0]));
            else {
              const before = await target.get(id);
              const table = explicitTable ? String(callArgs[0]) : await tableForId(ctx, id);
              if (table && watched.has(table)) {
                if (property === "delete") willChange = before !== null;
                else if (before) {
                  const next = property === "replace" ? { ...patchValue, _id: before._id, _creationTime: before._creationTime } : { ...before, ...patchValue };
                  willChange = !same(before, next);
                }
              }
            }
            if (property === "insert" && (callArgs[0] === "activity" || callArgs[0] === "animeActions" || callArgs[0] === "seriesActions") && callArgs[1]?.recordedAt === undefined) {
              callArgs[1] = { ...callArgs[1], recordedAt: Date.now() };
            }
            if (property === "insert" && callArgs[0] === "items" && callArgs[1]?.originalCreationTime === undefined) {
              callArgs[1] = { ...callArgs[1], originalCreationTime: Date.now() };
            }
            const result = await original.apply(target, callArgs);
            changed ||= willChange;
            return result;
          };
        },
      });
      const wrapped = new Proxy(ctx, { get(target, property) { return property === "db" ? db : Reflect.get(target, property, target); } });
      const result = await definition.handler(wrapped, args);
      if (changed) {
        const state = await rawDb.query("activityOverviewControl").first();
        if (state) await rawDb.patch(state._id, { revision: state.revision + 1 });
        else await rawDb.insert("activityOverviewControl", { revision: 1 });
      }
      return result;
    },
  } as any)) as MutationBuilder<DataModel, "public" | "internal">;
}

export const mutation = tracked(baseMutation as MutationBuilder<DataModel, "public" | "internal">) as MutationBuilder<DataModel, "public">;
export const internalMutation = tracked(baseInternalMutation as MutationBuilder<DataModel, "public" | "internal">) as MutationBuilder<DataModel, "internal">;
