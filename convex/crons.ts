import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Storage cleanup is age-gated and reference-checked by the paginated worker.
crons.interval("reconcile orphan Books cover renditions", { hours: 1 }, internal.books.reconcileCoverStorage, { cursor: null });

export default crons;
