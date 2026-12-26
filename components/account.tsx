"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { SignInButton, useUser } from "@clerk/nextjs";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { ErrorNote, primaryButton } from "./ui";

type Me = NonNullable<FunctionReturnType<typeof api.users.me>>;
type Account =
  | { status: "loading" | "signed-out" | "setting-up" | "failed" }
  | { status: "ready"; me: Me };

const AccountContext = createContext<Account>({ status: "loading" });
export const useAccount = () => useContext(AccountContext);

/** Saves the account on sign-in, and shares who is signed in with every page. */
export function AccountProvider({ children }: { children: ReactNode }) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const { user } = useUser();
  const store = useMutation(api.users.store);
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip");
  const [failed, setFailed] = useState(false);

  // Runs again if a different person signs in.
  const clerkId = isAuthenticated ? user?.id : undefined;
  useEffect(() => {
    if (!clerkId) return;
    store().then(
      () => setFailed(false),
      () => setFailed(true),
    );
  }, [clerkId, store]);

  let account: Account;
  if (isLoading) account = { status: "loading" };
  else if (!isAuthenticated) account = { status: "signed-out" };
  else if (me) account = { status: "ready", me };
  else account = { status: failed ? "failed" : "setting-up" };

  return <AccountContext value={account}>{children}</AccountContext>;
}

/**
 * Shows its content only to people with an account. This is a convenience for
 * visitors, not security: Convex refuses the data on its own.
 */
export function SignedIn({
  loading,
  children,
}: {
  /** The skeleton of this page. */
  loading: ReactNode;
  children: ReactNode;
}) {
  const account = useAccount();
  switch (account.status) {
    case "loading":
    case "setting-up":
      return loading;
    case "failed":
      return <ErrorNote>We could not set up your account. Please reload the page.</ErrorNote>;
    case "signed-out":
      return (
        <div className="py-8">
          <p className="mb-4">Sign in to see this page.</p>
          <SignIn />
        </div>
      );
    case "ready":
      return children;
  }
}

export function SignIn() {
  return (
    <SignInButton mode="modal">
      <button type="button" className={primaryButton}>
        Sign in to lend or borrow
      </button>
    </SignInButton>
  );
}
