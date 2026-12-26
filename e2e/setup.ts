import { clerkSetup } from "@clerk/testing/playwright";
import { test as setup } from "@playwright/test";
import { BORROWER, ensureUser, LENDER } from "./users";

setup("prepare Clerk and the two test users", async () => {
  await clerkSetup();
  await ensureUser(LENDER);
  await ensureUser(BORROWER);
});
