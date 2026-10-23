import { FRESHDESK_PAGE_CAP, FRESHDESK_PAGE_SIZE, parseFreshdeskTicketList } from "./freshdeskModel";
import type { FreshdeskRuntime } from "./freshdeskSettings";

function basicAuth(apiKey: string) {
  const bytes = new TextEncoder().encode(`${apiKey}:X`);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

export async function fetchFreshdeskTickets(
  config: Pick<FreshdeskRuntime, "domain" | "apiKey" | "ingestSince" | "assetTagField">,
  fetchImpl: typeof fetch = fetch,
) {
  const since = new Date(config.ingestSince).toISOString();
  const tickets = [];
  for (let page = 1; page <= FRESHDESK_PAGE_CAP; page += 1) {
    const url = `https://${config.domain}/api/v2/tickets?updated_since=${encodeURIComponent(since)}&per_page=${FRESHDESK_PAGE_SIZE}&page=${page}&order_by=created_at&order_type=desc`;
    const response = await fetchImpl(url, {
      headers: {
        Authorization: `Basic ${basicAuth(config.apiKey)}`,
        Accept: "application/json",
      },
    });
    if (!response.ok) {
      throw new Error(`Freshdesk ticket list failed (${response.status}).`);
    }
    const parsed = parseFreshdeskTicketList(await response.json(), config.assetTagField);
    tickets.push(...parsed);
    if (parsed.length < FRESHDESK_PAGE_SIZE) {
      break;
    }
  }
  return tickets.slice(0, FRESHDESK_PAGE_CAP * FRESHDESK_PAGE_SIZE);
}
