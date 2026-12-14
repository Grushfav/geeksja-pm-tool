"use client";

import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";

const storageKey = "geeksja-welcome-tour";

const steps = [
  {
    title: "This is where your project stands",
    body: "The coloured stage is the furthest work. A white stage still has cards in it, so it is not finished.",
    anchor: "project-stages",
  },
  {
    title: "Updates land here",
    body: "When the team posts progress, it shows on this page. If something needs you, it is marked in words.",
    anchor: "latest-update",
  },
  {
    title: "Tickets and releases",
    body: "Open a ticket to report a bug or ask for a change. Releases collect the notes for everything that ships.",
    anchor: "open-tickets",
  },
];

export function WelcomeTour({ enabled }: { enabled: boolean }) {
  const titleId = useId();
  const [step, setStep] = useState(0);
  const [open, setOpen] = useState(false);
  const current = steps[step] ?? steps[0];

  useEffect(() => {
    if (!enabled) return;
    try {
      if (window.localStorage.getItem(storageKey) === "done") return;
    } catch {
      return;
    }
    setOpen(true);
  }, [enabled]);

  useEffect(() => {
    if (!open || !current) return;
    const node = document.getElementById(current.anchor);
    node?.scrollIntoView({ block: "nearest" });
    node?.classList.add("rounded-[24px]", "ring-2", "ring-mango");
    return () => node?.classList.remove("ring-2", "ring-mango");
  }, [open, current]);

  function dismiss() {
    try {
      window.localStorage.setItem(storageKey, "done");
    } catch {
      // The tour can still close for this visit.
    }
    setOpen(false);
  }

  if (!open || !current) return null;

  return (
    <section aria-labelledby={titleId} className="mt-4 rounded-[22px] bg-card p-5 text-foreground">
      <p className="text-[13px] font-bold text-ink-3">
        Step {step + 1} of {steps.length}
      </p>
      <h2 id={titleId} className="font-display mt-1 text-[22px] font-bold">
        {current.title}
      </h2>
      <p className="mt-1.5 text-[15px] leading-relaxed text-muted-foreground">{current.body}</p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button type="button" variant="quiet" onClick={dismiss}>
          Skip tour
        </Button>
        {step > 0 ? (
          <Button type="button" variant="outline" onClick={() => setStep((value) => value - 1)}>
            Back
          </Button>
        ) : null}
        {step < steps.length - 1 ? (
          <Button type="button" className="ml-auto" onClick={() => setStep((value) => value + 1)}>
            Next
          </Button>
        ) : (
          <Button type="button" className="ml-auto" onClick={dismiss}>
            Done
          </Button>
        )}
      </div>
    </section>
  );
}
