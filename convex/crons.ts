import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval("retry due notifications", { seconds: 30 }, internal.notifications.retryDue);
crons.hourly("check reminders ran", { minuteUTC: 20 }, internal.notifications.checkRemindersRan);

export default crons;
