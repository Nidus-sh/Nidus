/*
  The Nidus app on the marketing pages, built from the running app's own pages (measured at 1440 in the
  demo company): the sidebar, page headers with their buttons, stat tiles, segmented tabs, filters,
  tables with outlined status pills, cards. A full screen is `win(...)`, shown at its real width and
  cut by its frame; a small piece is one real component (the custody card, the label, an alert).
  Styles: `.nxa` in public/kit/nidus.css. Names and numbers follow the demo company's catalog.
*/

const svg = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
export const ICON = {
  dash: svg('<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>'),
  inbox: svg('<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>'),
  assets: svg('<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/>'),
  doc: svg('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8"/>'),
  key: svg('<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>'),
  pin: svg('<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>'),
  stock: svg('<path d="M2 20h20M5 20V8l7-5 7 5v12"/><path d="M9 20v-6h6v6"/>'),
  chart: svg('<path d="M3 3v18h18"/><path d="M7 16v-5M12 16V8M17 16v-8"/>'),
  people: svg('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>'),
  radar: svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="m13.4 10.6 5.7-5.7"/>'),
  download: svg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>'),
  upload: svg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  search: svg('<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>'),
  chev: svg('<path d="m9 18 6-6-6-6"/>'),
  down: svg('<path d="m6 9 6 6 6-6"/>'),
  bell: svg('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>'),
  print: svg('<path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>'),
  check: svg('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
  scan: svg('<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 12h10"/>'),
  person: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>'),
};

type Nav = "dashboard" | "inbox" | "assets" | "inventory" | "discovery" | "people" | "reports" | "exports";
type Brand = { name: string; initials: string; color: string; soft: string; strong: string; ink?: string };

/** The app's sidebar with one item marked. `brand` recolours it as a company's own branding would. */
function side(active: Nav, brand?: Brand) {
  const it = (key: Nav, icon: string, label: string, extra = "") => `<span class="it${key === active ? " is-on" : ""}">${icon}${label}${extra}</span>`;
  const style = brand ? ` style="--co:${brand.color};--co-ink:${brand.ink ?? "#fff"};--co-soft:${brand.soft};--co-strong:${brand.strong}"` : "";
  return `<aside class="nxa-side"${style}>
    <div class="co"><i>${brand?.initials ?? "NF"}</i><span><small>Northfield IT</small><b>Northfield</b></span></div>
    <div class="find">${ICON.search}Search…<kbd>⌘ K</kbd></div>
    <p class="grp">Overview</p>
    ${it("dashboard", ICON.dash, "Dashboard")}
    ${it("inbox", ICON.inbox, "Inbox", "<em>17</em>")}
    <p class="grp">Catalog</p>
    ${it("assets", ICON.assets, "Assets")}
    <span class="it">${ICON.doc}Invoices</span>
    <span class="it">${ICON.key}Licenses</span>
    <span class="it">${ICON.pin}Locations</span>
    ${it("inventory", ICON.stock, "Inventory")}
    <p class="grp">Operations</p>
    ${it("discovery", ICON.radar, "Discovery")}
    ${it("people", ICON.people, "People")}
    ${it("reports", ICON.chart, "Reports")}
    ${it("exports", ICON.download, "Exports")}
  </aside>`;
}

/** A full app screen: the sidebar and the page, at its real width (its frame cuts it). */
function win(active: Nav, page: string, opts: { brand?: Brand; loop?: boolean } = {}) {
  return `<div class="nxa nxa-win nxa-shot" aria-hidden="true"${opts.loop ? " data-m-loop" : ""}>${side(active, opts.brand)}<div class="nxa-page">${page}</div></div>`;
}

const head = (title: string, sub: string, acts = "") => `<div class="nxa-head"><div><h4>${title}</h4><p>${sub}</p></div><div class="nxa-acts">${acts}</div></div>`;
const btn = (label: string, icon = "", kind: "" | "primary" | "dark" | "sm" = "") => `<span class="nxa-btn${kind ? ` nxa-btn--${kind}` : ""}">${icon}${label}</span>`;
const pill = (text: string, tone: "blue" | "green" | "amber" | "grey" | "red") => `<span class="nxa-pill nxa-pill--${tone}">${text}</span>`;
const tiles = (items: [string, string, string?][], on = 0) =>
  `<div class="nxa-tiles">${items
    .map(
      ([label, value, note], i) =>
        `<div class="nxa-tile${i === on ? " is-on" : ""}"><small>${label}</small><b${note === "warn" ? ' class="is-warn"' : ""}>${value}</b>${note && note !== "warn" ? `<em>${note}</em>` : ""}</div>`,
    )
    .join("")}</div>`;
const tabs = (items: string[], on = 0) => `<div class="nxa-tabs">${items.map((t, i) => `<span${i === on ? ' class="is-on"' : ""}>${t}</span>`).join("")}</div>`;
const table = (cols: string[], rows: string[][], right: number[] = [], chev = true) =>
  `<div class="nxa-table"><table><thead><tr>${cols.map((c, i) => `<th${right.includes(i) ? ' class="r"' : ""}>${c}</th>`).join("")}${chev ? "<th></th>" : ""}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((c, i) => `<td${right.includes(i) ? ' class="r"' : ""}>${c}</td>`).join("")}${chev ? `<td class="chev">${ICON.chev}</td>` : ""}</tr>`)
    .join("")}</tbody></table></div>`;
const mono = (s: string) => `<span class="mono">${s}</span>`;
const filters = (search: string, ...selects: string[]) =>
  `<div class="nxa-filters"><span class="nxa-input grow">${ICON.search}${search}</span>${selects.map((s) => `<span class="nxa-input">${s}${ICON.down}</span>`).join("")}</div>`;
const twoLine = (name: string, sub: string) => `<b>${name}</b><br><small style="color:#6b6b74">${sub}</small>`;

function alert(title: string, rule: string, text: string, when: string) {
  return `<div class="nxa-alert">${ICON.bell}<span class="t">${title} ${pill(rule, "grey")}</span><p>${text}</p><span class="a">${when} ${btn("Open", "", "sm")} ${btn("Mark read", "", "sm")}</span></div>`;
}

function exportCard(title: string, text: string, format: string, action = "Export CSV") {
  return `<div class="nxa-card"><h5>${title}</h5><p>${text}</p><span class="nxa-input">${format}${ICON.down}</span><span class="nxa-check"><i></i>Include archived</span><div class="nxa-row">${btn(action, ICON.download)}${btn("Schedule")}</div></div>`;
}

/* ------------------------------------------------------------------ full screens */

/** /dashboard, with the hero's 4 s story: a toast, Assigned 154 → 155, acknowledgments 3 → 4. */
export const DASHBOARD = `<div class="ly-piece nx-dash-hero" aria-hidden="true">${win(
  "dashboard",
  `<p class="nxa-crumb">Northfield</p>
  <div class="nx-dash__toast"><span class="ok">${ICON.check}</span><span><b>LAP-1042 assigned to Inés Varga</b><small>Scanned at Chicago HQ · handoff sent to sign</small></span></div>
  ${head("Good morning, Inés", "Northfield · Admin")}
  <div class="nxa-tiles">
    <div class="nxa-tile"><small>Active assets</small><b>287</b></div>
    <div class="nxa-tile nx-tick"><small>Assigned</small><b class="nx-flip"><span>154</span><span>155</span></b></div>
    <div class="nxa-tile"><small>In stock</small><b>91</b></div>
    <div class="nxa-tile"><small>Missing from source</small><b>0</b><em>0 archived not counted</em></div>
  </div>
  <p class="nxa-crumb" style="color:#18181b;font-weight:600;font-size:14px">Needs attention</p>
  <div class="nx-dash__list">
    <div class="nx-dash__row"><span class="n nx-flip"><span>3</span><span>4</span></span><span><b>Acknowledgments waiting for you</b><small>LAP-1042 is with Inés Varga, not yet signed</small></span>${ICON.chev}</div>
    <div class="nx-dash__row"><span class="n is-hot">2</span><span><b>Open discrepancies</b><small>Open to review</small></span>${ICON.chev}</div>
    <div class="nx-dash__row"><span class="n is-hot">8</span><span><b>Devices waiting for approval</b><small>Open to review</small></span>${ICON.chev}</div>
    <div class="nx-dash__row"><span class="n is-hot">3</span><span><b>Stock below reorder point</b><small>USB-C cables, Ethernet adapters, mice</small></span>${ICON.chev}</div>
  </div>`,
  { loop: true },
)}</div>`;

/** /assets */
export const ASSET_LIST = win(
  "assets",
  `<p class="nxa-crumb">Northfield</p>
  ${head("Assets", "Tagged equipment the company owns, where it is, and who has it.", btn("Export CSV", ICON.download) + btn("Import CSV", ICON.upload) + btn("New asset", ICON.plus, "primary"))}
  ${tiles([["Active assets", "287"], ["Assigned", "154"], ["In stock", "91"], ["In repair", "16", "warn"]])}
  ${filters("Search tag, serial, make, vendor, cost…", "Any status")}
  ${table(
    ["Tag", "Name", "Model", "Status", "With", "Location"],
    [
      [mono("LAP-1042"), "<b>MBP-INESV</b>", "Apple MacBook Pro 14″ M3", pill("Assigned", "blue"), "Inés Varga", "Chicago HQ"],
      [mono("LAP-1043"), "<b>LAP-1043</b>", "Lenovo ThinkPad T14 Gen 4", pill("In stock", "green"), "—", "Shelf A"],
      [mono("PHN-0077"), "<b>PHN-TOMASZW</b>", "Apple iPhone 15", pill("Assigned", "blue"), "Tomasz Wolny", "Austin"],
      [mono("TAB-0031"), "<b>TAB-0031</b>", "Apple iPad Air 11″", pill("In repair", "amber"), "—", "Repair bench"],
      [mono("LAP-0988"), "<b>X1-KEZIAHO</b>", "Lenovo ThinkPad X1 Carbon", pill("Assigned", "blue"), "Keziah Oduya", "Denver"],
      [mono("MON-0318"), "<b>MON-0318</b>", "Dell U2723QE", pill("In stock", "green"), "—", "IT Stockroom"],
      [mono("LAP-0712"), "<b>LAP-0712</b>", "HP EliteBook 840 G10", pill("Retired", "grey"), "—", "Shelf B"],
    ],
  )}`,
);

/** /assets with a company's own branding: Northfield's teal in place of the Nidus amber. */
export const TENANT = win(
  "assets",
  `<p class="nxa-crumb">northfield.nidus.sh</p>
  ${head("Assets", "Tagged equipment the company owns, where it is, and who has it.", btn("New asset", ICON.plus, "dark"))}
  ${tiles([["Active assets", "287"], ["Assigned", "154"], ["In stock", "91"], ["In repair", "16", "warn"]], -1)}
  ${table(
    ["Tag", "Model", "Status", "With"],
    [
      [mono("LAP-1042"), "Apple MacBook Pro 14″ M3", pill("Assigned", "blue"), "Inés Varga"],
      [mono("MON-0318"), "Dell U2723QE", pill("In stock", "green"), "—"],
      [mono("PHN-0077"), "Apple iPhone 15", pill("Assigned", "blue"), "Tomasz Wolny"],
      [mono("TAB-0031"), "Apple iPad Air 11″", pill("In repair", "amber"), "—"],
      [mono("LAP-0988"), "Lenovo ThinkPad X1 Carbon", pill("Assigned", "blue"), "Keziah Oduya"],
    ],
  )}`,
  { brand: { name: "Northfield IT", initials: "NF", color: "#0f766e", soft: "rgb(15 118 110 / .12)", strong: "#0f766e" } },
);

/** /inventory/{item}, its History tab. */
export const LEDGER = win(
  "inventory",
  `<p class="nxa-crumb">Inventory › <b>CBL-USBC-1M</b></p>
  ${head("USB-C to USB-C cable, 1 m", "Counted in units.", btn("Print label", ICON.print))}
  ${tiles([["On hand", "6", "units"], ["Locations", "3", "have stock"], ["Reorder at", "10 or fewer", "Item setting"], ["Last movement", "Today", "Issue"]], -1)}
  ${tabs(["Overview", "History", "Invoices"], 1)}
  ${table(
    ["When", "Movement", "By", "Qty"],
    [
      ["Today 10:05", "Issued to Inés Varga, with LAP-1042", "Tomasz Wolny", mono("−1")],
      ["Mon 16:20", "Transfer to Austin, IT Cage", "Tomasz Wolny", mono("−8")],
      ["Mon 09:02", "Count, Bin 1: variance approved", "Inés Varga", mono("−2")],
      ["Fri 14:47", "Receipt, Amazon Business, PO 5521", "Keziah Oduya", mono("+40")],
      ["Thu 11:10", "Issued to the Boardroom", "Tomasz Wolny", mono("−4")],
      ["Wed 08:31", "Transfer from Denver, Supply closet", "Keziah Oduya", mono("+6")],
    ],
    [3],
  )}`,
);

/** /inventory, its Stock tab. */
export const INVENTORY = win(
  "inventory",
  `<p class="nxa-crumb">Northfield</p>
  ${head("Inventory", "Consumables and spares, counted by location.", btn("Export CSV", ICON.download) + btn("Transfer") + btn("New item", ICON.plus, "primary"))}
  ${tiles([["Items", "48"], ["Units on hand", "3,273"], ["Low stock", "3", "warn"], ["Out of stock", "1"]])}
  ${tabs(["Stock", "Review", "Counts", "Activity"])}
  ${filters("Search SKU, name, or details", "All categories", "Any level")}
  ${table(
    ["SKU", "Item", "Category", "Locations", "Reorder at", "On hand"],
    [
      [mono("ADP-USBC-ETH"), "<b>USB-C to Ethernet adapter</b>", "Adapters", "2", "3 (default)", `${pill("Low", "amber")} ${mono("2")}`],
      [mono("CBL-USBC-1M"), "<b>USB-C to USB-C cable, 1 m</b>", "Cables", "3", "10", `${pill("Low", "amber")} ${mono("6")}`],
      [mono("BAG-BACKPACK"), "<b>Company laptop backpack</b>", "Accessories", "0", "3 (default)", `${pill("Out", "red")} ${mono("0")}`],
      [mono("CBL-HDMI-2M"), "<b>HDMI 2.1 cable, 2 m</b>", "Cables", "2", "3 (default)", mono("24")],
      [mono("CBL-CAT6-7FT"), "<b>Cat6 patch cable, 7 ft</b>", "Cables", "3", "3 (default)", mono("58")],
      [mono("MSE-WL"), "<b>Wireless mouse</b>", "Peripherals", "3", "5", mono("31")],
      [mono("KBD-STD"), "<b>Standard keyboard</b>", "Peripherals", "2", "5", mono("27")],
    ],
    [3, 5],
  )}`,
);

/** /inventory, a count in progress. */
export const COUNT_SHEET = win(
  "inventory",
  `<p class="nxa-crumb">Inventory › Counts › <b>Bin 1 (cables)</b></p>
  ${head("Count, Bin 1 (cables)", "Draft · 14 lines · kept on this device until you sync", btn("Sync count", "", "primary"))}
  ${filters("Scan or type a SKU", "Chicago HQ · Bin 1")}
  ${table(
    ["SKU", "Item", "Expected", "Counted"],
    [
      [mono("CBL-USBC-1M"), "USB-C to USB-C cable, 1 m", mono("8"), `${mono("6")} ${pill("−2", "amber")}`],
      [mono("CBL-HDMI-2M"), "HDMI 2.1 cable, 2 m", mono("24"), mono("24")],
      [mono("CBL-CAT6-7FT"), "Cat6 patch cable, 7 ft", mono("58"), mono("58")],
      [mono("CBL-DP-2M"), "DisplayPort cable, 2 m", mono("20"), mono("20")],
      [mono("4006381333931"), "Unknown code, kept for review", "—", `${mono("1")} ${pill("Unknown", "grey")}`],
    ],
    [2, 3],
  )}`,
);

/** /discovery */
export const DISCOVERY = win(
  "discovery",
  `<p class="nxa-crumb">Northfield</p>
  ${head("Discovery", "Devices your MDM and RMM tools report. Nothing becomes an official asset until someone approves it.", btn("Refresh"))}
  ${tiles([["Waiting for review", "8"], ["Conflicts", "0"], ["Intune", "Synced", "Today 09:00"], ["Jamf Pro", "Synced", "Today 09:00"]])}
  ${tabs(["New 8", "Proposed links", "Conflicts", "Ignored", "Approvals"])}
  ${table(
    ["Device", "Serial", "Source", "Review", "Actions"],
    [
      [twoLine("MBP-INESV", "Apple MacBook Pro 14″ M3"), mono("C02FK3XQ"), pill("Intune", "grey"), "Matches LAP-1042", btn("Link", "", "sm")],
      [twoLine("MBA-FRONTDESK", "Apple MacBook Air 13″"), mono("FVFH21Q0"), pill("Jamf Pro", "grey"), "New device", btn("Approve", "", "sm")],
      [twoLine("IPAD-FRONTDESK", "Apple iPad Air 11″"), mono("F4GXK92M"), pill("Intune", "grey"), pill("Name conflict", "amber"), btn("Review", "", "sm")],
      [twoLine("CHROME-LIB-04", "Acer Chromebook 314"), mono("NXK0QAA04"), pill("Google", "grey"), "New device", btn("Approve", "", "sm")],
    ],
    [],
    false,
  )}`,
);

/** /inbox */
export const ALERTS = win(
  "inbox",
  `<p class="nxa-crumb">Northfield</p>
  ${head("Inbox", "Sync failures, integration health, and other alerts for you. They update live.", btn("Alert rules") + btn("Mark all read"))}
  ${tabs(["Unread 17", "All"])}
  <div class="nxa-alerts">${alert("Warranties expiring", "Warranty expiring", "19 laptops at Chicago HQ reach the end of warranty within 30 days.", "now")}${alert("Low stock", "Low stock", "1 out of stock, 2 at or below the reorder point: CBL-USBC-1M, ADP-USBC-ETH.", "8 min")}${alert("Handoffs unsigned", "Acknowledgment reminder", "PHN-0077 has waited 72 hours for Tomasz Wolny to sign. A reminder went out.", "2 h")}</div>`,
);

/** /reports, the Financial forecast tab. */
export const REPORT = win(
  "reports",
  `<p class="nxa-crumb">Northfield</p>
  ${head("Reports", "Asset, custody, stock, and financial views for this company.", btn("Excel", ICON.download) + btn("PDF", ICON.download))}
  ${tabs(["Asset inventory", "Custody", "Stock balances", "Discovery queue", "Financial forecast"], 4)}
  ${tiles([["Purchase cost", "$412,860"], ["Book value", "$238,140", "straight-line"], ["Warranty within 30 days", "19"], ["Missing purchase data", "4", "warn"]], -1)}
  ${table(
    ["Category", "Assets", "Purchase cost", "Book value", "Next 12 months"],
    [
      ["<b>Laptops</b>", mono("142"), mono("$231,400"), mono("$128,960"), mono("$64,300")],
      ["<b>Monitors</b>", mono("61"), mono("$22,570"), mono("$14,210"), mono("$5,120")],
      ["<b>Phones</b>", mono("48"), mono("$38,880"), mono("$19,440"), mono("$12,960")],
      ["<b>Network gear</b>", mono("21"), mono("$96,600"), mono("$62,790"), mono("$18,400")],
    ],
    [1, 2, 3, 4],
  )}`,
);

/** /reports, the Custody tab. */
export const CUSTODY_REPORT = win(
  "reports",
  `<p class="nxa-crumb">Northfield</p>
  ${head("Reports", "Asset, custody, stock, and financial views for this company.", btn("Excel", ICON.download) + btn("PDF", ICON.download))}
  ${tabs(["Asset inventory", "Custody", "Stock balances", "Discovery queue", "Financial forecast"], 1)}
  ${table(
    ["Tag", "Held by", "Since", "Acknowledgment"],
    [
      [mono("LAP-1042"), "Inés Varga", "Today", pill("Signed", "green")],
      [mono("PHN-0077"), "Tomasz Wolny", "Mon", pill("Pending, reminded", "amber")],
      [mono("LAP-0988"), "Keziah Oduya", "Oct 14", pill("Signed", "green")],
      [mono("TAB-0012"), "Front desk (location)", "Sep 30", pill("Location", "grey")],
      [mono("MON-0402"), "Inés Varga", "Sep 2", pill("Signed", "green")],
      [mono("LAP-0931"), "Tomasz Wolny", "Aug 21", pill("Signed", "green")],
    ],
  )}`,
);

/** /exports */
export const EXPORTS = win(
  "exports",
  `<p class="nxa-crumb">Northfield</p>
  ${head("Exports", "Download company data as CSV, Excel or PDF, now or on a schedule. Files stay here for 7 days.")}
  <div class="nxa-grid3">
    ${exportCard("Assets", "One row per asset with its category, location, people and custom fields.", "CSV")}
    ${exportCard("Stock", "One row per SKU and location with the on-hand quantity and reorder point.", "CSV")}
    ${exportCard("Month-end report", "Receipts, issues, counts and book value for one month.", "Excel (.xlsx)", "Export Excel")}
  </div>`,
);

/** Assets › Import CSV, a dry run. */
export const IMPORT = win(
  "assets",
  `<p class="nxa-crumb">Assets › <b>Import CSV</b></p>
  ${head("Import assets", "assets.csv · dry run, nothing written yet", btn("Import 1,204 rows", "", "primary"))}
  ${tiles([["Create", "1,196"], ["Update", "8"], ["Errors", "0"], ["Rows", "1,204"]], -1)}
  ${table(
    ["Row", "Tag", "Change", "Result"],
    [
      [mono("14"), mono("LAP-1042"), "Location → IT Stockroom", pill("Update", "amber")],
      [mono("15"), mono("MON-0318"), "New asset, Monitors", pill("Create", "green")],
      [mono("16"), mono("MON-0319"), "New asset, Monitors", pill("Create", "green")],
      [mono("17"), mono("PHN-0081"), "New asset, Phones", pill("Create", "green")],
    ],
    [],
    false,
  )}`,
);

/** Administration › Billing */
export const BILLING = win(
  "dashboard",
  `<p class="nxa-crumb">Administration › <b>Billing</b></p>
  <div class="nxa-admintabs"><span>Users</span><span>Integrations</span><span>Alerts</span><span>Features</span><span class="is-on">Billing</span><span>Finance</span><span>Audit</span><span>Branding</span></div>
  <div class="nxa-cols">
    <div class="nxa-card"><h5>Plan</h5><div class="nxa-head"><div><h4 style="font-size:20px;line-height:28px">Team, monthly</h4><p>$129 a month · renews Dec 1</p></div>${pill("Active", "green")}</div><p><b style="color:#18181b">1,034</b> of 1,000 assets · 34 extra on the next invoice</p><div class="nxa-meter" style="--k:1"></div><div class="nxa-row">${btn("Change plan")}${btn("Invoices")}</div></div>
    <div class="nxa-card"><h5>Add-ons</h5>
      <div class="nxa-head"><div><b>Microsoft Entra</b><p>SSO, directory sync, Intune</p></div>${pill("On", "green")}</div>
      <div class="nxa-head"><div><b>Device management</b><p>Jamf, Kandji, Google discovery</p></div>${btn("Add", "", "sm")}</div>
    </div>
  </div>`,
);

/** /people/{person}: role and location scope. */
export const ROLES = win(
  "people",
  `<p class="nxa-crumb">People › <b>Tomasz Wolny</b></p>
  ${head("Tomasz Wolny", "Field technician · Austin · synced from Entra", btn("End sessions"))}
  ${tiles([["Assets held", "3"], ["Stock held", "2"], ["Pending acknowledgments", "1", "warn"], ["Last sign-in", "Today", "Safari on iPhone"]], -1)}
  <div class="nxa-cols">
    <div class="nxa-card"><h5>Access</h5><dl class="nxa-dl"><dt>Role</dt><dt>Location scope</dt><dd>Tech</dd><dd>Austin and below</dd><dt>Sign-in</dt><dt>Two-step</dt><dd>Microsoft Entra</dd><dd>Passkey</dd></dl></div>
    <div class="nxa-card"><h5>Holds</h5>${table(["Tag", "Model"], [[mono("PHN-0077"), "iPhone 15"], [mono("LAP-0931"), "ThinkPad T14"]], [], false)}</div>
  </div>`,
);

/* ------------------------------------------------------------------ real components */

/** The Custody card on an asset's page, its handoff waiting. */
export const HANDOFF = `<div class="nxa nxa-card" aria-hidden="true"><h5>Custody</h5>
  <div class="nxa-who"><span class="nxa-av">IV</span><span><b>Inés Varga</b><small>Since today 10:42 · Finance</small></span></div>
  ${pill("Acknowledgment pending", "amber")}
  <p>Reminders go at 24 and 72 hours. Inés signs with a typed name or a drawn signature.</p>
  <span class="nxa-input">Condition on return: Good${ICON.down}</span>
  ${btn("Return to stock")}</div>`;

/** The History tab of an asset. */
export const AUDIT = `<div class="nxa nxa-card" aria-hidden="true"><h5>History · LAP-1042</h5><div class="nxa-hist">
  <div><i class="is-on"></i><span><b>Acknowledgment signed</b><br><small>Inés Varga</small></span><time>11:05</time></div>
  <div><i></i><span><b>Assigned to Inés Varga</b><br><small>by Tomasz Wolny</small></span><time>10:42</time></div>
  <div><i></i><span><b>Location confirmed, IT Stockroom</b><br><small>Count, Bin 1</small></span><time>Mon</time></div>
  <div><i></i><span><b>Linked to Intune device</b><br><small>Discovery, approved</small></span><time>Fri</time></div>
  <div><i></i><span><b>Received from Apple Business</b><br><small>Invoice attached</small></span><time>Fri</time></div>
</div></div>`;

const QR = `<svg viewBox="0 0 21 21" shape-rendering="crispEdges" aria-hidden="true" style="stroke:none"><path fill="#18181b" d="M0 0h7v7H0zM14 0h7v7h-7zM0 14h7v7H0z"/><path fill="#fff" d="M1 1h5v5H1zM15 1h5v5h-5zM1 15h5v5H1z"/><path fill="#18181b" d="M2 2h3v3H2zM16 2h3v3h-3zM2 16h3v3H2zM8 0h1v2H8zM10 1h2v1h-2zM9 3h2v2H9zM12 4h1v3h-1zM8 6h2v2H8zM0 8h2v1H0zM3 8h3v1H3zM7 9h3v2H7zM11 8h3v1h-3zM15 8h2v2h-2zM18 9h3v1h-3zM1 10h2v2H1zM4 11h2v1H4zM12 10h2v2h-2zM16 11h1v2h-1zM19 11h2v3h-2zM8 12h2v1H8zM10 13h3v2h-3zM14 13h2v1h-2zM8 15h1v3H8zM10 16h2v1h-2zM13 15h3v1h-3zM17 15h2v2h-2zM14 17h2v2h-2zM9 19h3v2H9zM12 18h1v1h-1zM17 18h1v3h-1zM19 19h2v2h-2z"/></svg>`;

/** The Label card on an asset's page. */
export const DYMO_LABEL = `<div class="nxa nxa-card" aria-hidden="true"><h5>Label</h5><div class="nxa-label">${QR}<span><small>Asset tag</small><b>LAP-1042</b><small>MacBook Pro 14″ · Northfield IT</small></span></div>${btn("Print label", ICON.print)}</div>`;

/** The print dialog for a label. */
export const PRINT_DIALOG = `<div class="nxa nxa-card" aria-hidden="true"><h5>Print label · LAP-1042</h5>
  <dl class="nxa-dl"><dt>Label size</dt><dt>Copies</dt><dd><span class="nxa-input">30252 address${ICON.down}</span></dd><dd><span class="nxa-input">1</span></dd></dl>
  <span class="nxa-input">LabelWriter 550 Turbo, IT desk${ICON.down}</span>
  <small style="color:#6b6b74">Remembered for this label size · prints through DYMO Connect</small>
  <div class="nxa-row">${btn("Print", ICON.print, "primary")}${btn("Cancel")}</div></div>`;

/** Two alerts as /inbox shows them. */
export const ALERT_CARD = `<div class="nxa nxa-alerts" aria-hidden="true">${alert("Warranties expiring", "Warranty expiring", "19 laptops at Chicago HQ reach the end of warranty within 30 days.", "now")}${alert("Low stock", "Low stock", "CBL-USBC-1M at 6, reorder point 10.", "8 min")}</div>`;

/** A transfer on an item's page, received. */
export const STOCK_NOTE = `<div class="nxa nxa-card" aria-hidden="true"><h5>Transfer to Austin</h5>
  <dl class="nxa-dl"><dt>Item</dt><dt>Quantity</dt><dd>${mono("CBL-USBC-1M")}</dd><dd>8</dd><dt>From</dt><dt>To</dt><dd>Chicago HQ · Bin 1</dd><dd>Austin · IT Cage</dd></dl>
  ${pill("Received Tue 16:20", "green")}</div>`;

/** The Scan box with a hand scanner's read. */
export const SCAN_BOX = `<div class="nxa nxa-card" aria-hidden="true"><h5>Scan</h5><span class="nxa-input is-focus">${ICON.scan}<span class="mono">SKU:CBL-USBC-1M</span></span>
  <div class="nxa-who"><span><b>USB-C to USB-C cable, 1 m</b><small>Stock · Bin 1 · 6 on hand</small></span></div>${pill("Stock item", "blue")}
  <small style="color:#6b6b74">Typed by a USB scanner on the IT desk</small></div>`;

/** The formats the Scan page reads. */
export const FORMATS = `<div class="nxa nxa-card" aria-hidden="true"><h5>Scan · formats read</h5><div class="nxa-row">${["QR", "Code 128", "Code 39", "EAN-13", "EAN-8", "UPC-A", "UPC-E", "Data Matrix", "PDF417"]
  .map((f) => pill(f, "grey"))
  .join("")}</div></div>`;

/** An unknown code on a count. */
export const UNKNOWN = `<div class="nxa nxa-card" aria-hidden="true"><h5>${mono("4006381333931")}</h5>${pill("Unresolved", "grey")}<p>No asset, SKU or location has this code. It stays on the count for review; nothing is created.</p>${btn("Review later")}</div>`;

/** The Return dialog for an assigned asset. */
export const RETURN = `<div class="nxa nxa-card" aria-hidden="true"><h5>Return PHN-0077</h5>
  <div class="nxa-who"><span class="nxa-av">TW</span><span><b>Tomasz Wolny</b><small>Field technician · Austin</small></span></div>
  <dl class="nxa-dl"><dt>Back to</dt><dt>Condition</dt><dd><span class="nxa-input">Austin · IT Cage${ICON.down}</span></dd><dd><span class="nxa-input">Good${ICON.down}</span></dd></dl>
  <div class="nxa-row">${btn("Return to stock", "", "primary")}${btn("Cancel")}</div></div>`;

/** The company sign-in page, branded. */
export const SIGN_IN = `<div class="nxa nxa-card nx-signin-card" aria-hidden="true">
  <div class="nx-signin-card__brand"><i></i><b>Sign in to Northfield IT</b><small class="mono">northfield.nidus.sh</small></div>
  <span class="nxa-input">ines.varga@northfield.co</span><span class="nxa-input">••••••••••••••</span>
  ${btn("Continue", "", "dark")}
  <span class="nx-or">or</span>
  ${btn('<img src="/kit/icons/microsoft-icon.svg" alt="" width="14" height="14">Continue with Microsoft')}
  <small style="color:#6b6b74;text-align:center">Then a two-step code or a passkey</small></div>`;

/** A person's Access card. */
export const ROLE_CARD = `<div class="nxa nxa-card" aria-hidden="true"><h5>Access · Tomasz Wolny</h5><dl class="nxa-dl"><dt>Role</dt><dt>Location scope</dt><dd>Tech</dd><dd>Austin and below</dd><dt>Sign-in</dt><dt>Two-step</dt><dd>Microsoft Entra</dd><dd>Passkey</dd></dl>${btn("End sessions")}</div>`;

/** A count's lines, as a card. */
export const COUNT_CARD = `<div class="nxa nxa-card" aria-hidden="true"><h5>Count · Bin 1 (cables)</h5>${table(
  ["SKU", "Expected", "Counted"],
  [
    [mono("CBL-USBC-1M"), mono("8"), `${mono("6")} ${pill("−2", "amber")}`],
    [mono("CBL-HDMI-2M"), mono("24"), mono("24")],
    [mono("CBL-DP-2M"), mono("20"), mono("20")],
  ],
  [1, 2],
  false,
)}${btn("Sync count", "", "primary")}</div>`;

/** The getting-started checklist a new company sees. */
export const ONBOARD = `<div class="nxa nxa-card" aria-hidden="true"><h5>Getting started · Northfield IT</h5><div class="nxa-hist">
  <div><i class="is-on"></i><span><b>Company created</b><br><small class="mono">northfield.nidus.sh</small></span><time>Mon</time></div>
  <div><i class="is-on"></i><span><b>Owner invited</b><br><small>Sets their own password</small></span><time>Mon</time></div>
  <div><i class="is-on"></i><span><b>1,204 assets imported</b><br><small>From CSV, dry run first</small></span><time>Tue</time></div>
  <div><i></i><span><b>Connect Microsoft Entra</b><br><small>Sign-in and people sync</small></span><time></time></div>
</div></div>`;

/** The iPhone app's scan result (the iOS app, not the web dashboard). */
export const SCAN_PHONE = `
<div class="nx-phone" aria-hidden="true">
  <div class="nx-phone__screen">
    <div class="nx-phone__cam"><span class="nx-phone__target"></span><span class="nx-phone__code">LAP-1042</span></div>
    <div class="nx-phone__sheet">
      <small>Found by QR code</small>
      <b>MacBook Pro 14</b>
      <span class="nx-phone__line">${ICON.person}Inés Varga · Finance</span>
      <span class="nx-phone__line">${ICON.pin}Chicago HQ · IT Stockroom</span>
      <span class="nx-phone__btns"><span class="is-primary">Open asset</span><span>Print label</span></span>
    </div>
  </div>
</div>`;

/** A full app screen is shown at its real width and cut by its frame; a component sits whole. */
export const isScreen = (html: string) => html.includes("nxa-win");

/** /assets/{asset}: status tiles, the tabs, Details beside the Custody card. */
export const ASSET_DETAIL = win(
  "assets",
  `<p class="nxa-crumb">Assets › <b>LAP-1042</b></p>
  ${head("MBP-INESV", `${pill("Assigned", "blue")} ${pill("Good", "grey")} ${pill("Handoff pending", "amber")} &nbsp;Apple MacBook Pro 14″ M3`, btn("Print label", ICON.print) + btn("Archive"))}
  ${tiles([["Status", "Assigned"], ["With", "Inés Varga", "Since today 10:42"], ["Location", "Chicago HQ"], ["Warranty", "448 days left", "Ends 2028-02-14"]], -1)}
  ${tabs(["Overview", "History", "Photos and invoices", "Repairs", "Support"])}
  <div class="nxa-cols">
    <div class="nxa-card"><h5>Details</h5><dl class="nxa-dl"><dt>Tag</dt><dt>Category</dt><dd>${mono("LAP-1042")}</dd><dd>Laptops</dd><dt>Serial</dt><dt>Vendor</dt><dd>${mono("C02FK3XQ")}</dd><dd>Apple Business</dd><dt>Purchased</dt><dt>Cost</dt><dd>2025-02-14</dd><dd>USD 1,999.00</dd></dl></div>
    ${HANDOFF.replace('<div class="nxa nxa-card" aria-hidden="true">', '<div class="nxa-card">')}
  </div>`,
);

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The 404 page's picture: the address the visitor followed, scanned and not found, like an unknown code. */
export function notFoundScan(path: string) {
  const shown = path.length > 42 ? `${path.slice(0, 41)}…` : path;
  return `<div class="nxa nxa-card nx-404-card" aria-hidden="true"><h5>Scan</h5><span class="nxa-input is-focus">${ICON.scan}<span class="mono">nidus.sh${escapeHtml(shown)}</span></span>
  ${pill("No match", "grey")}<p>No page, feature or guide has this address. Nothing was created.</p>
  <div class="nxa-row">${btn("Home", "", "primary")}${btn("Features")}${btn("Docs")}</div></div>`;
}
