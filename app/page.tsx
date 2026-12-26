import { SignInStatus } from "@/components/sign-in-status";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-6 p-6">
      <div>
        <h1 className="text-3xl font-semibold">LendLoop</h1>
        <p className="mt-2 text-lg">Borrow tools from your neighbors, and lend yours.</p>
      </div>
      <SignInStatus />
    </main>
  );
}
