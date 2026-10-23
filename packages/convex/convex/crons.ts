import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval("discovery hourly sync", { hours: 1 }, internal.discovery.syncAll, {});
crons.interval("freshdesk new ticket sync", { hours: 1 }, internal.support.syncAll, {});
crons.interval("alert evaluation", { hours: 1 }, internal.alerts.evaluateAll, {});
crons.daily("notification digest", { hourUTC: 7, minuteUTC: 15 }, internal.alerts.digestAll, {});

export default crons;
