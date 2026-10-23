import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval("discovery hourly sync", { hours: 1 }, internal.discovery.syncAll, {});
crons.interval("freshdesk new ticket sync", { hours: 1 }, internal.support.syncAll, {});

export default crons;
