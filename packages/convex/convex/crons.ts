import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval("discovery hourly sync", { hours: 1 }, internal.discovery.syncAll, {});

export default crons;
