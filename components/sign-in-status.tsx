"use client";

import { useEffect, useState } from "react";
import { SignInButton, UserButton, useUser } from "@clerk/nextjs";
import {
  Authenticated,
  AuthLoading,
  Unauthenticated,
  useMutation,
  useQuery,
} from "convex/react";
import { api } from "@/convex/_generated/api";

export function SignInStatus() {
  return (
    <>
      <AuthLoading>
        <p>Checking your sign-in…</p>
      </AuthLoading>
      <Unauthenticated>
        <SignInButton mode="modal">
          <button className="rounded-md bg-foreground px-4 py-2 font-medium text-background">
            Sign in to lend or borrow
          </button>
        </SignInButton>
      </Unauthenticated>
      <Authenticated>
        <Account />
      </Authenticated>
    </>
  );
}

function Account() {
  const { user } = useUser();
  const store = useMutation(api.users.store);
  const me = useQuery(api.users.me);
  const [failed, setFailed] = useState(false);

  // Save the account on sign-in, and again if a different person signs in.
  const clerkId = user?.id;
  useEffect(() => {
    if (!clerkId) return;
    store().then(
      () => setFailed(false),
      () => setFailed(true),
    );
  }, [clerkId, store]);

  return (
    <div className="flex items-center gap-3">
      <UserButton />
      {failed ? (
        <p role="alert">We could not set up your account. Please reload the page.</p>
      ) : me ? (
        <p>
          Signed in as {me.name} ({me.email}){me.role === "admin" && ", admin"}
        </p>
      ) : (
        <p>Setting up your account…</p>
      )}
    </div>
  );
}
