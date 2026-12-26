"use client";

import { SignInButton, UserButton } from "@clerk/nextjs";
import {
  Authenticated,
  AuthLoading,
  Unauthenticated,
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
        <Recognized />
      </Authenticated>
    </>
  );
}

function Recognized() {
  const me = useQuery(api.users.whoami);
  if (me === undefined) return <p>Loading your account…</p>;
  if (me === null) return <p role="alert">Convex did not recognize you.</p>;
  return (
    <div className="flex items-center gap-3">
      <UserButton />
      <p>Convex recognizes you as {me.email ?? me.name ?? "a user with no email"}.</p>
    </div>
  );
}
