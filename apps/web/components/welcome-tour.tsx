"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

const storageKey = "geeksja-welcome-tour";

const steps = [
  {
    title: "This is where your project stands",
    body: "Every release moves through six stages, from backlog to released. The overview is the place to see which stage the current work is in.",
  },
  {
    title: "Updates land here",
    body: "When the team posts progress, it shows on this page. If something needs you, it is marked in words, not just colour.",
  },
  {
    title: "Tickets and releases",
    body: "Open a ticket to report a bug or ask for a change. Releases collect the notes for everything that ships.",
  },
];

export function WelcomeTour({ enabled }: { enabled: boolean }) {
  const titleId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState(0);
  const [open, setOpen] = useState(false);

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
    if (open) headingRef.current?.focus();
  }, [open, step]);

  function dismiss() {
    try {
      window.localStorage.setItem(storageKey, "done");
    } catch {
      // The tour can still close for this visit.
    }
    setOpen(false);
  }

  if (!open) return null;
  const current = steps[step] ?? steps[0];

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      className="mt-6 max-w-[440px] rounded-[22px] bg-card p-5 text-foreground shadow-pop"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          dismiss();
        } else if (event.key === "ArrowRight") {
          event.preventDefault();
          setStep((value) => Math.min(steps.length - 1, value + 1));
        } else if (event.key === "ArrowLeft") {
          event.preventDefault();
          setStep((value) => Math.max(0, value - 1));
        }
      }}
    >
      <p className="text-[13px] font-bold text-ink-3">
        Step {step + 1} of {steps.length}
      </p>
      <h2 id={titleId} ref={headingRef} tabIndex={-1} className="font-display mt-1 text-[22px] font-bold outline-none">
        {current?.title}
      </h2>
      <p className="mt-1.5 text-[15px] leading-relaxed text-muted-foreground">{current?.body}</p>
      <div className="mt-4 flex items-center gap-2">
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
    </div>
  );
}
