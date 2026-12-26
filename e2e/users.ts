import { clerk } from "@clerk/testing/playwright";
import { expect, type Page } from "@playwright/test";

/** Clerk never sends real email to addresses that contain "+clerk_test". */
export const LENDER = {
  email: "lendloop_tara+clerk_test@example.com",
  firstName: "Tara",
  lastName: "Test",
};
export const BORROWER = {
  email: "lendloop_ben+clerk_test@example.com",
  firstName: "Ben",
  lastName: "Test",
};

async function clerkApi(path: string, init?: RequestInit) {
  const key = process.env.CLERK_SECRET_KEY;
  if (!key?.startsWith("sk_test_")) {
    throw new Error("Test users are only created with a Clerk test key (sk_test_...)");
  }
  const response = await fetch(`https://api.clerk.com/v1${path}`, {
    ...init,
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
  });
  if (!response.ok) throw new Error(`Clerk ${response.status}: ${await response.text()}`);
  return await response.json();
}

/** Creates the user in Clerk unless it is already there. */
export async function ensureUser(user: typeof LENDER) {
  const found = await clerkApi(`/users?email_address=${encodeURIComponent(user.email)}`);
  if (found.length > 0) return;
  await clerkApi("/users", {
    method: "POST",
    body: JSON.stringify({
      email_address: [user.email],
      first_name: user.firstName,
      last_name: user.lastName,
      skip_password_requirement: true,
    }),
  });
}

export async function signIn(page: Page, user: typeof LENDER) {
  await page.goto("/");
  await clerk.signIn({ page, emailAddress: user.email });
  await expect(page.getByRole("link", { name: "Find a tool" })).toBeVisible();
}
