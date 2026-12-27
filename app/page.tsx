import { AvailableTools, HomeActions } from "@/components/home-page";

export default function Page() {
  return (
    <>
      <section className="max-w-2xl space-y-6 py-8 sm:py-14">
        <h1 className="text-4xl font-semibold text-balance sm:text-5xl">
          Borrow what you need. Lend what you don’t.
        </h1>
        <p className="text-lg text-muted">
          LendLoop is where neighbors share tools they only need now and then. Pick your dates, ask
          the owner, and bring it back on time.
        </p>
        <HomeActions />
      </section>
      <section>
        <h2 className="mb-2 text-xl font-semibold">Available today</h2>
        <AvailableTools />
      </section>
    </>
  );
}
