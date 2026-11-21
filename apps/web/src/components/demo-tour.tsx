import { useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, ChevronDown, ChevronUp, Lightbulb, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "~/components/ui/button";
import { marketingHomeUrl } from "~/lib/company-host";
import {
  demoTourIndex,
  demoTourSteps,
  readDemoTourState,
  writeDemoTourState,
  type DemoTourStep,
} from "~/lib/demo-tour";

export type DemoTour = {
  steps: DemoTourStep[];
  /** The step shown, or null while the tour is closed. */
  step: DemoTourStep | null;
  index: number;
  start: () => void;
  close: () => void;
  goTo: (index: number) => void;
};

/**
 * The demo's guided walkthrough. It opens by itself on a visitor's first
 * visit, remembers the step across reloads, and stays closed once closed
 * until "Take the tour" is pressed again.
 */
export function useDemoTour(isDemo: boolean, visiblePaths: readonly string[]): DemoTour {
  const navigate = useNavigate();
  // Keyed on the joined paths so a new array with the same pages keeps the steps.
  const pathsKey = visiblePaths.join("|");
  const steps = useMemo(() => demoTourSteps(pathsKey.split("|")), [pathsKey]);
  const [index, setIndex] = useState<number | null>(null);

  useEffect(() => {
    if (!isDemo) return;
    const saved = readDemoTourState();
    if (saved?.status === "closed") return;
    const next = saved ? demoTourIndex(steps, saved.stepId) : 0;
    setIndex(next);
    if (!saved) writeDemoTourState({ status: "active", stepId: steps[0].id });
  }, [isDemo, steps]);

  const goTo = useCallback(
    (next: number) => {
      const step = steps[Math.max(0, Math.min(next, steps.length - 1))];
      setIndex(steps.indexOf(step));
      writeDemoTourState({ status: "active", stepId: step.id });
      void navigate({ to: step.path });
    },
    [steps, navigate],
  );

  const close = useCallback(() => {
    setIndex(null);
    writeDemoTourState({ status: "closed" });
  }, []);

  return {
    steps,
    step: isDemo && index !== null ? (steps[index] ?? null) : null,
    index: index ?? 0,
    start: () => goTo(0),
    close,
    goTo,
  };
}

function onStepPage(pathname: string, path: string) {
  return pathname === path || pathname.startsWith(`${path}/`);
}

/**
 * A card pinned to the corner (above the tab bar on a phone) that walks
 * through the demo one page at a time. It can shrink to one line so it
 * doesn't cover the page being shown.
 */
export function DemoTourCard({ tour, pathname }: { tour: DemoTour; pathname: string }) {
  const [collapsed, setCollapsed] = useState(false);
  const { step, index, steps } = tour;
  if (!step) return null;
  const first = index === 0;
  const last = index === steps.length - 1;
  const away = !onStepPage(pathname, step.path);
  const counter = `${index + 1} of ${steps.length}`;

  return (
    <section
      aria-label="Demo tour"
      className="fixed inset-x-3 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-40 rounded-xl border bg-popover text-popover-foreground shadow-lg animate-in fade-in slide-in-from-bottom-2 md:inset-x-auto md:right-6 md:bottom-6 md:w-96"
    >
      <header className="flex items-center gap-2 px-4 pt-3 pb-2">
        <span className="font-mono text-[11px] tracking-[0.18em] text-primary uppercase">Tour · {counter}</span>
        <div className="ml-auto flex items-center">
          <Button
            size="icon"
            variant="ghost"
            className="size-8"
            aria-label={collapsed ? "Show tour" : "Shrink tour"}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((value) => !value)}
          >
            {collapsed ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}
          </Button>
          <Button size="icon" variant="ghost" className="size-8" aria-label="Close tour" onClick={tour.close}>
            <X aria-hidden />
          </Button>
        </div>
      </header>

      {collapsed ? (
        <div className="flex items-center gap-2 px-4 pb-3">
          <p className="min-w-0 flex-1 truncate text-sm font-medium">{step.title}</p>
          {last ? null : (
            <Button size="sm" onClick={() => tour.goTo(index + 1)}>
              Next <ArrowRight aria-hidden />
            </Button>
          )}
        </div>
      ) : (
        <div className="px-4 pb-4">
          <h2 className="text-base font-semibold">{step.title}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{step.body}</p>
          {step.tryIt ? (
            <p className="mt-3 flex gap-2 rounded-md bg-muted px-3 py-2 text-sm">
              <Lightbulb className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
              <span>{step.tryIt}</span>
            </p>
          ) : null}
          {away ? (
            <button
              type="button"
              className="mt-3 text-sm font-medium text-primary underline-offset-4 hover:underline"
              onClick={() => tour.goTo(index)}
            >
              Back to {step.page}
            </button>
          ) : null}
          <div className="mt-4 flex items-center gap-2">
            {first ? null : (
              <Button size="sm" variant="ghost" onClick={() => tour.goTo(index - 1)}>
                <ArrowLeft aria-hidden /> Back
              </Button>
            )}
            <div className="ml-auto flex items-center gap-2">
              {last ? (
                <>
                  <Button size="sm" variant="outline" onClick={tour.close}>
                    Finish
                  </Button>
                  <Button size="sm" asChild>
                    <a href={`${marketingHomeUrl().replace(/\/$/, "")}/start`}>Start a free trial</a>
                  </Button>
                </>
              ) : (
                <Button size="sm" onClick={() => tour.goTo(index + 1)}>
                  {first ? "Start the tour" : "Next"} <ArrowRight aria-hidden />
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
