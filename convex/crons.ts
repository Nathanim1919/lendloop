import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval("retry due notifications", { seconds: 30 }, internal.notifications.retryDue);

export default crons;
