import { isContactEmail } from "./contact";

/** Feedback a visitor leaves when they exit the public demo. */
export const DEMO_FEEDBACK_LIMITS = { email: 254, thoughts: 2000, wish: 2000 } as const;

export type DemoFeedbackInput = { email: string; thoughts: string; wish: string };

export type DemoFeedbackValidation =
  | { ok: true; value: DemoFeedbackInput }
  | { ok: false; field: keyof DemoFeedbackInput; message: string };

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const text = (value: string) => value.replace(/\r\n?/g, "\n").replace(CONTROL, "").trim();

/** Email is required; at least one of the two answers must be filled in. */
export function validateDemoFeedback(input: DemoFeedbackInput): DemoFeedbackValidation {
  const email = text(input.email).replace(/\s+/g, "").toLowerCase();
  const thoughts = text(input.thoughts);
  const wish = text(input.wish);
  if (!email) return { ok: false, field: "email", message: "Enter your email so we can follow up." };
  if (!isContactEmail(email)) return { ok: false, field: "email", message: "Enter a valid email address." };
  if (!thoughts && !wish) return { ok: false, field: "thoughts", message: "Tell us what you thought, or what you wish it had." };
  if (thoughts.length > DEMO_FEEDBACK_LIMITS.thoughts) {
    return { ok: false, field: "thoughts", message: `Keep this under ${DEMO_FEEDBACK_LIMITS.thoughts} characters.` };
  }
  if (wish.length > DEMO_FEEDBACK_LIMITS.wish) {
    return { ok: false, field: "wish", message: `Keep this under ${DEMO_FEEDBACK_LIMITS.wish} characters.` };
  }
  return { ok: true, value: { email, thoughts, wish } };
}
