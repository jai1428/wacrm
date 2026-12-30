"use client";

import { useId, useRef, useState } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import { BRAND } from "@/lib/brand";

type UseCase = {
  id: string;
  label: string;
  scenario: string;
  steps: string[];
  uses: string[];
  /** Solution page for this use case. */
  href: string;
};

const USE_CASES: UseCase[] = [
  {
    id: "shops",
    href: "/solutions/retail-ecommerce",
    label: "Shops and D2C brands",
    scenario:
      "Customers ask about stock, delivery and returns all day. Your team answers from one inbox while the AI agent handles the repeat questions.",
    steps: [
      "Broadcast new arrivals and festival offers to opted-in customers",
      "AI agent answers delivery and return questions from your policy",
      "Hand a chat to a teammate when a customer is ready to order",
    ],
    uses: ["Shared inbox", "Broadcasts", "AI agent"],
  },
  {
    id: "coaching",
    href: "/solutions/education",
    label: "Coaching and education",
    scenario:
      "Course enquiries arrive in bursts after every ad or exam result. Each enquiry becomes a lead your counsellors can follow up.",
    steps: [
      "A chat flow collects the student's name, class and course",
      "Every enquiry lands in a pipeline from new lead to enrolled",
      "Template reminders go out before fees are due",
    ],
    uses: ["Flows", "Pipelines", "Templates"],
  },
  {
    id: "real-estate",
    href: "/solutions/real-estate",
    label: "Real estate",
    scenario:
      "Buyers message several agents at once and expect quick answers. Leads are assigned fairly and nobody misses a site visit.",
    steps: [
      "New leads are tagged by project and budget",
      "Chats are assigned to the right agent with internal notes",
      "Automations send a reminder the day before a site visit",
    ],
    uses: ["Tags", "Assignment", "Automations"],
  },
  {
    id: "clinics",
    href: "/solutions/healthcare",
    label: "Clinics and wellness",
    scenario:
      "Patients book, reschedule and ask for timings on WhatsApp. Front-desk staff share one number instead of a personal phone.",
    steps: [
      "Confirm appointments with an approved template",
      "Quick replies for timings, location and fees",
      "Follow-up messages a few days after a visit",
    ],
    uses: ["Templates", "Quick replies", "Automations"],
  },
  {
    id: "travel",
    href: "/solutions/travel",
    label: "Travel and tours",
    scenario:
      "Travellers compare packages over long chats. The whole conversation stays attached to the deal until the trip is paid.",
    steps: [
      "Broadcast seasonal packages to past travellers",
      "Track each booking as a deal with its value",
      "Send payment and document reminders before departure",
    ],
    uses: ["Broadcasts", "Deals", "Templates"],
  },
  {
    id: "local",
    href: "/solutions/local-services",
    label: "Salons and local services",
    scenario:
      `Bookings, reschedules and price questions come in while you are with a customer. ${BRAND.name} keeps them organised until you are free.`,
    steps: [
      "AI agent shares prices and open slots from your knowledge base",
      "Reminders reduce no-shows",
      "Ask happy customers for a review after their visit",
    ],
    uses: ["AI agent", "Automations", "Contacts"],
  },
];

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

export function UseCaseTabs() {
  const [active, setActive] = useState(0);
  const base = useId();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, i: number) {
    let next = i;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (i + 1) % USE_CASES.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = (i - 1 + USE_CASES.length) % USE_CASES.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = USE_CASES.length - 1;
    else return;
    e.preventDefault();
    setActive(next);
    tabRefs.current.at(next)?.focus();
  }

  return (
    <div className="mt-10 grid gap-6 lg:grid-cols-[260px_1fr]">
      <div
        role="tablist"
        aria-label="Use cases"
        aria-orientation="vertical"
        className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible"
      >
        {USE_CASES.map((u, i) => {
          const selected = i === active;
          return (
            <button
              key={u.id}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              role="tab"
              id={`${base}-tab-${u.id}`}
              aria-selected={selected}
              aria-controls={`${base}-panel-${u.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActive(i)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={`shrink-0 rounded-lg px-4 py-3 text-left text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none ${
                selected
                  ? "bg-primary text-primary-foreground"
                  : "bg-background text-foreground ring-1 ring-border hover:bg-muted"
              }`}
            >
              {u.label}
            </button>
          );
        })}
      </div>
      {USE_CASES.map((current, i) => (
        <div
          key={current.id}
          role="tabpanel"
          id={`${base}-panel-${current.id}`}
          aria-labelledby={`${base}-tab-${current.id}`}
          hidden={i !== active}
          className="rounded-2xl bg-background p-7 ring-1 ring-border"
        >
          <h3 className="text-xl font-bold">WhatsApp for {lowerFirst(current.label)}</h3>
          <p className="mt-2 max-w-2xl leading-7 text-muted-foreground">{current.scenario}</p>
          <ul className="mt-6 space-y-3">
            {current.steps.map((s) => (
              <li key={s} className="flex gap-3">
                <Check className="mt-1 h-4 w-4 shrink-0 text-brand-green" aria-hidden="true" />
                <span>{s}</span>
              </li>
            ))}
          </ul>
          <div className="mt-6 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">Uses</span>
            {current.uses.map((u) => (
              <span key={u} className="rounded-full bg-primary/10 px-2.5 py-1 font-medium text-primary">
                {u}
              </span>
            ))}
          </div>
          <Link
            href={current.href}
            className="mt-6 inline-flex text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            See how {lowerFirst(current.label)} use {BRAND.name}
          </Link>
        </div>
      ))}
    </div>
  );
}
