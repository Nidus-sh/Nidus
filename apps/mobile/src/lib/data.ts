import { useMutation, useAction, useQueries } from "convex/react";
import { type FunctionArgs, type FunctionReference, type FunctionReturnType, getFunctionName } from "convex/server";
import { useCallback, useMemo, useState } from "react";
import { Alert } from "react-native";
import { isCancelled } from "./safety";

type AnyQuery = FunctionReference<"query">;

export type Live<T> =
  | { status: "loading"; data: undefined; error: null }
  | { status: "error"; data: undefined; error: string }
  | { status: "ready"; data: T; error: null };

/** Server errors arrive as "[Request ID: …] Server Error\nUncaught Error: message\n at …"; keep the message. */
export function errorMessage(error: unknown): string {
  if (!error) return "Something went wrong.";
  const data = (error as { data?: unknown }).data;
  if (data && typeof data === "object" && typeof (data as { message?: unknown }).message === "string") {
    return (data as { message: string }).message;
  }
  if (typeof data === "string" && data.trim()) return data;
  const raw = error instanceof Error ? error.message : String(error);
  const lines = raw.split("\n").map((line) => line.trim());
  const line =
    lines.find((l) => l.startsWith("Uncaught ")) ??
    lines.find((l) => !l.startsWith("[Request ID") && !l.startsWith("at ") && l !== "Server Error");
  if (!line) return "Something went wrong on the server. Try again.";
  const index = line.indexOf("Error: ");
  return index >= 0 ? line.slice(index + 7) : line;
}

/**
 * A live query that reports failures instead of throwing during render
 * (`useQuery` throws, which would take the whole screen down when, say, a
 * permission is missing).
 */
export function useLive<Q extends AnyQuery>(query: Q, args: FunctionArgs<Q> | "skip"): Live<FunctionReturnType<Q>> {
  // `api.x.y` is a new proxy on every access, so key the memo by the function's name.
  const name = getFunctionName(query);
  const key = args === "skip" ? "skip" : JSON.stringify(args);
  const queries = useMemo(
    () => (args === "skip" ? {} : { value: { query, args } }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [name, key],
  );
  const result = useQueries(queries as Parameters<typeof useQueries>[0]).value as unknown;
  if (result === undefined) return { status: "loading", data: undefined, error: null };
  if (result instanceof Error) return { status: "error", data: undefined, error: errorMessage(result) };
  return { status: "ready", data: result as FunctionReturnType<Q>, error: null };
}

/** Wraps a mutation or action: tracks `busy` and shows failures in a native alert. */
export function useRun() {
  const [busy, setBusy] = useState(false);
  const run = useCallback(async <T>(work: () => Promise<T>, failureTitle = "Couldn't save"): Promise<T | undefined> => {
    setBusy(true);
    try {
      return await work();
    } catch (error) {
      if (!isCancelled(error)) Alert.alert(failureTitle, errorMessage(error));
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, run };
}

export { useAction, useMutation };
