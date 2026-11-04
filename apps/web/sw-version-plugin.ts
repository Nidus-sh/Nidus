import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Plugin } from "vite";

const PLACEHOLDER = "__NIDUS_SW_VERSION__";

/**
 * Stamps `sw.js` in the client build with a hash of the emitted file names,
 * the worker's own source, and the offline page. Every deploy that changes a
 * hashed bundle, the worker, or the offline page gets a new service worker
 * byte string, so browsers install it and drop the old caches on activate.
 */
export function swVersionPlugin(): Plugin {
  return {
    name: "nidus-sw-version",
    apply: "build",
    applyToEnvironment: (environment) => environment.name === "client",
    async writeBundle(options, bundle) {
      const outDir = options.dir ?? "dist/client";
      const file = path.join(outDir, "sw.js");
      let source: string;
      try {
        source = await readFile(file, "utf8");
      } catch {
        return;
      }
      if (!source.includes(PLACEHOLDER)) return;
      const hash = createHash("sha256");
      for (const name of Object.keys(bundle).sort()) hash.update(name);
      hash.update(source);
      hash.update(await readFile(path.join(outDir, "offline.html"), "utf8").catch(() => ""));
      const version = hash.digest("hex").slice(0, 12);
      await writeFile(file, source.replaceAll(PLACEHOLDER, version));
    },
  };
}
