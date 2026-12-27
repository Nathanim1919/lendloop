import type { ReactNode } from "react";
import { rowBox } from "./ui";

/**
 * Grey shapes shown while data loads. Each one copies the size and layout of
 * the thing it stands for, so nothing jumps when the real content arrives.
 * If you change a card, change its skeleton here too.
 */

const pulse = "animate-pulse motion-reduce:animate-none";

function Bone({ className }: { className: string }) {
  return <span className={`block rounded bg-line ${pulse} ${className}`} />;
}

const LINE = {
  xs: ["h-4", "h-2.5"],
  sm: ["h-5", "h-3"],
  base: ["h-6", "h-3.5"],
  lg: ["h-7", "h-4"],
  "3xl": ["h-9", "h-6"],
} as const;

/** One line of text: as tall as the real line, with a thinner bar inside. */
function Line({ size = "base", className }: { size?: keyof typeof LINE; className: string }) {
  const [line, bar] = LINE[size];
  return (
    <span className={`flex items-center ${line}`}>
      <Bone className={`${bar} ${className}`} />
    </span>
  );
}

const Badge = ({ className = "w-20" }: { className?: string }) => (
  <Bone className={`h-6 ${className}`} />
);
const Button = ({ className }: { className: string }) => (
  <Bone className={`h-11 rounded-md ${className}`} />
);

/** Screen readers hear the label once and skip the shapes. */
function Busy({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="status">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true">{children}</div>
    </div>
  );
}

const times = (count: number) => Array.from({ length: count }, (_, index) => index);

/** Uneven widths look like text. Fixed, so server and browser agree. */
const NAME_WIDTHS = ["w-32", "w-44", "w-36", "w-28", "w-40", "w-24"];
const nameWidth = (index: number) => NAME_WIDTHS[index % NAME_WIDTHS.length];

function DayStripSkeleton() {
  return (
    <div>
      <div className="flex gap-0.5">
        {times(14).map((day) => (
          <Bone key={day} className="h-2.5 flex-1 rounded-sm" />
        ))}
      </div>
      <div className="mt-1 flex justify-between">
        <Line size="xs" className="w-8" />
        <Line size="xs" className="w-24" />
        <Line size="xs" className="w-10" />
      </div>
    </div>
  );
}

/* Tools page */

export function ToolCardSkeleton({ index = 0 }: { index?: number }) {
  return (
    <li
      aria-hidden="true"
      className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4"
    >
      <div>
        <Line size="lg" className={nameWidth(index)} />
        <Line size="sm" className="w-36" />
      </div>
      <Line size="sm" className="w-24" />
      <div className="mt-auto space-y-3">
        <Badge />
        <DayStripSkeleton />
      </div>
    </li>
  );
}

export function ToolGridSkeleton() {
  return (
    <Busy label="Loading tools…">
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {times(6).map((index) => (
          <ToolCardSkeleton key={index} index={index} />
        ))}
      </ul>
    </Busy>
  );
}

export function ToolsPageSkeleton() {
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl font-semibold">Tools to borrow</h1>
        <Button className="w-28" />
      </div>
      <div aria-hidden="true" className="my-6 flex flex-wrap items-end gap-x-6 gap-y-3">
        <div>
          <Line className="w-20" />
          <Bone className="mt-1 h-[46px] w-56 rounded-md" />
        </div>
        <div className="flex min-h-11 items-center gap-2">
          <Bone className="size-5" />
          <Line className="w-28" />
        </div>
      </div>
      <ToolGridSkeleton />
    </>
  );
}

/* One tool */

function CalendarSkeleton() {
  return (
    <div className="w-[280px]">
      <div className="flex h-11 items-center justify-between px-2">
        <Bone className="h-4 w-36" />
        <div className="flex gap-4">
          <Bone className="size-5" />
          <Bone className="size-5" />
        </div>
      </div>
      <div className="grid grid-cols-7">
        {times(7).map((day) => (
          <span key={day} className="flex h-9 items-center justify-center">
            <Bone className="h-2.5 w-5" />
          </span>
        ))}
        {times(35).map((day) => (
          <span key={day} className="flex h-10 items-center justify-center">
            <Bone className="size-6 rounded-full" />
          </span>
        ))}
      </div>
    </div>
  );
}

export function ToolPageSkeleton() {
  return (
    <Busy label="Loading this tool…">
      <div className="grid gap-10 md:grid-cols-[1fr_280px]">
        <div className="space-y-5">
          <div className="space-y-2">
            <Line size="3xl" className="w-56" />
            <Line size="sm" className="w-36" />
            <Line size="sm" className="w-24" />
          </div>
          <Badge />
          <div className="max-w-sm">
            <DayStripSkeleton />
          </div>
          <div className="max-w-prose">
            <Line className="w-full" />
            <Line className="w-3/5" />
          </div>
        </div>
        <div className="space-y-4">
          <CalendarSkeleton />
          <div>
            <Line className="w-64" />
            <Line className="w-48" />
          </div>
          <Button className="w-36" />
        </div>
      </div>
    </Busy>
  );
}

/* Listing form */

function FieldSkeleton({ label, box = "h-[46px]" }: { label: string; box?: string }) {
  return (
    <div>
      <Line className={label} />
      <Bone className={`mt-1 w-full rounded-md ${box}`} />
    </div>
  );
}

export function ToolFormSkeleton({ title }: { title: string }) {
  return (
    <>
      <h1 className="mb-6 text-3xl font-semibold">{title}</h1>
      <Busy label="Loading the form…">
        <div className="max-w-xl space-y-5">
          <FieldSkeleton label="w-14" />
          <div className="grid gap-5 sm:grid-cols-2">
            <FieldSkeleton label="w-20" />
            <FieldSkeleton label="w-20" />
          </div>
          <FieldSkeleton label="w-40" box="h-[118px]" />
          <Button className="w-32" />
        </div>
      </Busy>
    </>
  );
}

/* Rows on the dashboard and admin pages */

type RowShape = {
  /** Second line under the name. */
  detail?: boolean;
  /** The line about the latest email. */
  email?: boolean;
  badge?: boolean;
  /** One width for each button. */
  buttons?: string[];
};

function RowsSkeleton({
  label,
  count,
  detail = false,
  email = false,
  badge = false,
  buttons = [],
}: RowShape & { label: string; count: number }) {
  return (
    <Busy label={label}>
      <ul className={rowBox}>
        {times(count).map((index) => (
          <li
            key={index}
            className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 p-4"
          >
            <div>
              <Line className={nameWidth(index)} />
              {detail && <Line size="sm" className="w-52" />}
              {email && <Line size="sm" className="w-40" />}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {badge && <Badge className="w-24" />}
              {buttons.map((width, position) => (
                <Button key={position} className={width} />
              ))}
            </div>
          </li>
        ))}
      </ul>
    </Busy>
  );
}

export const IncomingSkeleton = () => (
  <RowsSkeleton
    label="Loading incoming requests…"
    count={1}
    detail
    email
    badge
    buttons={["w-24", "w-24"]}
  />
);
export const MyRequestsSkeleton = () => (
  <RowsSkeleton label="Loading your requests…" count={2} detail email badge />
);
export const MyListingsSkeleton = () => (
  <RowsSkeleton label="Loading your listings…" count={4} badge />
);
export const AdminLoansSkeleton = () => (
  <RowsSkeleton label="Loading loans…" count={4} detail email badge />
);
export const AdminListingsSkeleton = () => (
  <RowsSkeleton label="Loading listings…" count={4} detail buttons={["w-24"]} />
);
export const AdminAutomationSkeleton = () => (
  <RowsSkeleton label="Checking automation…" count={1} detail buttons={["w-28"]} />
);
export const AdminPeopleSkeleton = () => (
  <RowsSkeleton label="Loading people…" count={4} detail buttons={["w-36"]} />
);

function SectionSkeleton({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function DashboardSectionsSkeleton() {
  return (
    <div className="mt-8 space-y-10">
      <SectionSkeleton title="Incoming requests">
        <IncomingSkeleton />
      </SectionSkeleton>
      <SectionSkeleton title="My requests">
        <MyRequestsSkeleton />
      </SectionSkeleton>
      <SectionSkeleton title="My listings">
        <MyListingsSkeleton />
      </SectionSkeleton>
    </div>
  );
}

export function DashboardPageSkeleton() {
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl font-semibold">Dashboard</h1>
        <Button className="w-28" />
      </div>
      <DashboardSectionsSkeleton />
    </>
  );
}

/** Plain, because we do not know yet whether this person is an admin. */
export function AdminPageSkeleton() {
  return (
    <Busy label="Checking your access…">
      <Line size="3xl" className="w-32" />
    </Busy>
  );
}

/* Home page and header */

export function HomeActionsSkeleton() {
  return (
    <Busy label="Checking your sign-in…">
      <Button className="w-52" />
    </Busy>
  );
}

export function PublicToolsSkeleton() {
  return (
    <Busy label="Loading tools…">
      <ul className="grid gap-x-8 sm:grid-cols-2">
        {times(8).map((index) => (
          <li key={index} className="flex justify-between gap-4 border-b border-line py-3">
            <Line className={nameWidth(index)} />
            <Line className="w-20" />
          </li>
        ))}
      </ul>
    </Busy>
  );
}

export const AvatarSkeleton = () => (
  <span aria-hidden="true">
    <Bone className="size-7 rounded-full" />
  </span>
);
