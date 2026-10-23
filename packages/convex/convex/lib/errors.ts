import { ConvexError } from "convex/values";

export type ItamErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "BAD_REQUEST"
  | "MISCONFIGURED";

export function itamError(code: ItamErrorCode, message: string) {
  return new ConvexError({ code, message });
}
