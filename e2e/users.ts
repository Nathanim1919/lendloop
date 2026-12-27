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
  // Clerk or the network fails now and then. Retry only what is temporary, and say why.
  for (let attempt = 1; ; attempt++) {
    let problem: string;
    let temporary = true;
    try {
      const response = await fetch(`https://api.clerk.com/v1${path}`, {
        ...init,
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        signal: AbortSignal.timeout(10_000),
      });
      if (response.ok) return await response.json();
      problem = `${response.status} ${await response.text()}`;
      temporary = response.status === 429 || response.status >= 500;
    } catch (error) {
      const { cause, message } = error as Error;
      problem = `${message} (${(cause as { code?: string })?.code ?? "no code"})`;
    }
    const step = path.split("?")[0];
    if (!temporary || attempt === 3) throw new Error(`Clerk ${step}: ${problem}`);
    console.warn(`Clerk ${step} failed, trying again: ${problem}`);
    await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
  }
}

const findUser = async (email: string) =>
  (await clerkApi(`/users?email_address=${encodeURIComponent(email)}`))[0];

/** Creates the user in Clerk unless it is already there. */
export async function ensureUser(user: typeof LENDER) {
  if (await findUser(user.email)) return;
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
  // A one-time ticket from Clerk's server, as `clerk.signIn({ emailAddress })` does,
  // but through `clerkApi`, because that helper neither retries nor reports why it failed.
  const { id } = await findUser(user.email);
  const { token } = await clerkApi("/sign_in_tokens", {
    method: "POST",
    body: JSON.stringify({ user_id: id, expires_in_seconds: 300 }),
  });
  await page.goto("/");
  await clerk.signIn({ page, signInParams: { strategy: "ticket", ticket: token } });
  await expect(page.getByRole("link", { name: "Find a tool" })).toBeVisible();
}
