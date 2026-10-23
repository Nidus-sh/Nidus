type Store = { slug: string | null };

type Als = {
  run: <T>(store: Store, fn: () => Promise<T>) => Promise<T>;
  getStore: () => Store | undefined;
};

const GLOBAL_KEY = "__itamCompanySlugAls";

function storage(): Als | null {
  const ctor = (globalThis as { AsyncLocalStorage?: new () => Als }).AsyncLocalStorage;
  if (!ctor) {
    return null;
  }
  const host = globalThis as unknown as Record<string, Als | undefined>;
  host[GLOBAL_KEY] ??= new ctor();
  return host[GLOBAL_KEY] ?? null;
}

let fallback: string | null = null;

export function currentCompanySlug() {
  return storage()?.getStore()?.slug ?? fallback;
}

export async function runWithCompanySlug<T>(slug: string | null, fn: () => Promise<T>) {
  const als = storage();
  if (!als) {
    const previous = fallback;
    fallback = slug;
    try {
      return await fn();
    } finally {
      fallback = previous;
    }
  }
  return await als.run({ slug }, fn);
}
