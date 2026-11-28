/** Pickers that return a choice to the screen that opened them (stock item, asset). */
export type Picked = { id: string; name: string; sku?: string; assetTag?: string; address?: string | null; locationId?: string | null; cleared?: boolean };
let pending: ((picked: Picked | null) => void) | null = null;

export function awaitPick(open: () => void): Promise<Picked | null> {
  pending?.(null);
  return new Promise((resolve) => {
    pending = resolve;
    open();
  });
}

export function deliverPick(picked: Picked | null) {
  const resolve = pending;
  pending = null;
  resolve?.(picked);
}
