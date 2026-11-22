//! Create and edit forms and the lookups they pick from. Argument names follow
//! the Convex validators in packages/convex/convex/*.ts.

use serde_json::{json, Value};

use crate::model::*;

// MARK: Lookups

fn name_of(row: &Value) -> String {
    ["path", "name", "displayName", "title"]
        .iter()
        .find_map(|k| str_at(row, k))
        .unwrap_or_default()
}

pub static CATEGORIES: Lookup = Lookup {
    query: "categories:list",
    args: |_| json!({}),
    rows: "/categories",
    id: "id",
    label: name_of,
    server_search: false,
};

pub static LOCATIONS: Lookup = Lookup {
    query: "locations:list",
    args: |_| json!({}),
    rows: "/locations",
    id: "id",
    label: |row| match str_at(row, "code") {
        Some(code) => format!("{} ({code})", name_of(row)),
        None => name_of(row),
    },
    server_search: false,
};

/// Account holders and directory people (`people:searchRecipients`).
pub static RECIPIENTS: Lookup = Lookup {
    query: "people:searchRecipients",
    args: |search| json!({ "search": search, "limit": 25, "showHidden": false }),
    rows: "/recipients",
    id: "key",
    label: |row| {
        let name = str_at(row, "displayName").unwrap_or_default();
        match str_at(row, "email").or_else(|| str_at(row, "detail")) {
            Some(extra) => format!("{name} · {extra}"),
            None => name,
        }
    },
    server_search: true,
};

pub static PROJECTS: Lookup = Lookup {
    query: "projects:list",
    args: |_| json!({ "status": "open" }),
    rows: "/projects",
    id: "id",
    label: |row| match str_at(row, "code") {
        Some(code) => format!("{code} · {}", name_of(row)),
        None => name_of(row),
    },
    server_search: false,
};

pub static VEHICLES: Lookup = Lookup {
    query: "vehicles:list",
    args: |_| json!({}),
    rows: "/vehicles",
    id: "id",
    label: name_of,
    server_search: false,
};

// MARK: Choices

pub const STATUSES: &[(&str, &str)] =
    &[("in_stock", "In stock"), ("pending", "Pending"), ("in_repair", "In repair"), ("retired", "Retired"), ("lost", "Lost")];
pub const CONDITIONS: &[(&str, &str)] =
    &[("new", "New"), ("good", "Good"), ("fair", "Fair"), ("poor", "Poor"), ("damaged", "Damaged"), ("unknown", "Unknown")];
const CATEGORY_KINDS: &[(&str, &str)] = &[("asset", "Tagged assets"), ("stock", "Quantity stock"), ("both", "Assets and stock")];
const LOCATION_KINDS: &[(&str, &str)] = &[("office", "Office"), ("room", "Room"), ("shelf", "Shelf"), ("bin", "Bin"), ("other", "Other")];
const LICENSE_KINDS: &[(&str, &str)] = &[("subscription", "Subscription"), ("saas", "SaaS"), ("perpetual", "Perpetual")];
const BILLING: &[(&str, &str)] = &[("yearly", "Yearly"), ("monthly", "Monthly"), ("one_time", "One time")];
const CONTRACT_KINDS: &[(&str, &str)] = &[
    ("support", "Support"),
    ("maintenance", "Maintenance"),
    ("lease", "Lease"),
    ("warranty", "Warranty"),
    ("service", "Service"),
    ("other", "Other"),
];
pub const PROJECT_STATUSES: &[(&str, &str)] =
    &[("planned", "Planned"), ("active", "Active"), ("on_hold", "On hold"), ("done", "Done"), ("cancelled", "Cancelled")];
const OWNERSHIP: &[(&str, &str)] = &[("company", "Company"), ("personal", "Personal")];
const MAINTENANCE_KINDS: &[(&str, &str)] =
    &[("repair", "Repair"), ("maintenance", "Maintenance"), ("upgrade", "Upgrade"), ("inspection", "Inspection")];
const ROLES: &[(&str, &str)] =
    &[("viewer", "Viewer"), ("tech", "Technician"), ("inventory", "Inventory"), ("manager", "Manager"), ("admin", "Admin")];
const MOVES: &[(&str, &str)] = &[("receipt", "Receive"), ("issue", "Issue"), ("return", "Return"), ("transfer", "Transfer"), ("adjustment", "Adjust")];
pub const EXPORT_KINDS: &[(&str, &str)] = &[
    ("assets", "Assets"),
    ("stock", "Stock"),
    ("locations", "Locations"),
    ("categories", "Categories"),
    ("tickets", "Tickets"),
    ("projects", "Projects"),
    ("mileage", "Mileage"),
    ("time_entries", "Time entries"),
    ("mileage_report", "My mileage report"),
    ("time_report", "My time report"),
];
const FORMATS: &[(&str, &str)] = &[("csv", "CSV"), ("xlsx", "Excel")];

const fn f(key: &'static str, label: &'static str, kind: FieldKind) -> Field {
    Field { key, label, kind, required: false, prefill: None }
}
const fn req(key: &'static str, label: &'static str, kind: FieldKind) -> Field {
    Field { key, label, kind, required: true, prefill: None }
}
const fn edit(key: &'static str, label: &'static str, kind: FieldKind, required: bool, prefill: &'static str) -> Field {
    Field { key, label, kind, required, prefill: Some(prefill) }
}

fn choice_req(v: &Values, key: &str, label: &str) -> Result<String, String> {
    v.choice(key).ok_or_else(|| format!("Choose {}.", label.to_lowercase()))
}

/// A picked recipient as `assigneeId` / `assigneePersonId` (or other key names).
fn recipient_args(v: &Values, args: &mut Value, user_key: &str, person_key: &str) -> Result<(), String> {
    let pick = v.pick("recipient").ok_or("Choose a person.")?;
    put(args, user_key, str_at(pick, "userId"));
    if str_at(pick, "userId").is_none() {
        put(args, person_key, str_at(pick, "personId"));
    }
    Ok(())
}

fn id(record: &Value) -> Value {
    record.get("id").cloned().unwrap_or(Value::Null)
}

// MARK: Assets

const ASSET_FIELDS: &[Field] = &[
    edit("assetTag", "Asset tag", FieldKind::Text, true, "assetTag"),
    edit("name", "Name", FieldKind::Text, true, "name"),
    edit("categoryId", "Category", FieldKind::Lookup(&CATEGORIES), true, "categoryId"),
    edit("status", "Status", FieldKind::Choice(STATUSES), true, "status"),
    edit("condition", "Condition", FieldKind::Choice(CONDITIONS), true, "condition"),
    edit("locationId", "Location", FieldKind::Lookup(&LOCATIONS), false, "locationId"),
    edit("make", "Make", FieldKind::Text, false, "make"),
    edit("model", "Model", FieldKind::Text, false, "model"),
    edit("serial", "Serial number", FieldKind::Text, false, "serials.0.serialRaw"),
    edit("vendor", "Vendor", FieldKind::Text, false, "vendor"),
    edit("purchaseCost", "Purchase cost", FieldKind::Money, false, "purchaseCostMinor"),
    edit("purchaseDate", "Purchase date", FieldKind::Day, false, "purchaseDate"),
    edit("warrantyExpiresAt", "Warranty ends", FieldKind::Day, false, "warrantyExpiresAt"),
    edit("costCenter", "Cost center", FieldKind::Text, false, "costCenter"),
    edit("notes", "Notes", FieldKind::Text, false, "notes"),
];

fn asset_args(record: &Value, v: &Values) -> Result<Value, String> {
    let mut args = json!({
        "assetTag": v.req("assetTag", "Asset tag")?,
        "name": v.req("name", "Name")?,
        "categoryId": v.pick_id("categoryId", "id").ok_or("Choose a category.")?,
        "status": choice_req(v, "status", "Status")?,
        "condition": choice_req(v, "condition", "Condition")?,
        "customFields": record.get("customFields").cloned().unwrap_or(json!([])),
    });
    // Keep the other serials of an asset that has several; the first one is the edited one.
    let mut serials: Vec<Value> = record
        .get("serials")
        .and_then(Value::as_array)
        .map(|s| s.iter().skip(1).map(|s| json!({ "serialRaw": str_at(s, "serialRaw").unwrap_or_default(), "isPrimary": false })).collect())
        .unwrap_or_default();
    if let Some(serial) = v.text("serial") {
        serials.insert(0, json!({ "serialRaw": serial, "isPrimary": true }));
    } else if let Some(first) = serials.first_mut() {
        first["isPrimary"] = json!(true);
    }
    args["serials"] = json!(serials);
    put(&mut args, "locationId", v.pick_id("locationId", "id"));
    put(&mut args, "make", v.text("make"));
    put(&mut args, "model", v.text("model"));
    put(&mut args, "vendor", v.text("vendor"));
    put(&mut args, "notes", v.text("notes"));
    put(&mut args, "costCenter", v.text("costCenter"));
    put(&mut args, "purchaseDate", v.day_ms("purchaseDate")?);
    put(&mut args, "warrantyExpiresAt", v.day_ms("warrantyExpiresAt")?);
    if let Some(cost) = v.minor("purchaseCost")? {
        args["purchaseCostMinor"] = json!(cost);
        args["purchaseCurrency"] = json!(str_at(record, "purchaseCurrency").unwrap_or_else(|| "USD".into()));
    }
    if record.get("id").is_some() {
        args["assetId"] = id(record);
    }
    Ok(args)
}

pub static ASSET_CREATE: FormSpec = FormSpec {
    title: "New asset",
    submit: "Create asset",
    kind: "mutation",
    path: "assets:create",
    fields: ASSET_FIELDS,
    build: asset_args,
    open_created: Some(("assetId", "assets")),
};

pub static ASSET_EDIT: FormSpec = FormSpec {
    title: "Edit asset",
    submit: "Save",
    kind: "mutation",
    path: "assets:update",
    fields: ASSET_FIELDS,
    build: asset_args,
    open_created: None,
};

pub static ASSET_CHECK_OUT: FormSpec = FormSpec {
    title: "Check out to a person",
    submit: "Check out",
    kind: "mutation",
    path: "custody:assign",
    fields: &[
        req("recipient", "Person", FieldKind::Lookup(&RECIPIENTS)),
        f("notes", "Notes", FieldKind::Text),
        f("requestReceipt", "Ask them to sign a receipt", FieldKind::Bool),
    ],
    build: |record, v| {
        let mut args = json!({ "assetId": id(record) });
        recipient_args(v, &mut args, "assigneeId", "assigneePersonId")?;
        put(&mut args, "notes", v.text("notes"));
        if v.flag("requestReceipt") {
            args["requestReceipt"] = json!(true);
        }
        Ok(args)
    },
    open_created: None,
};

pub static ASSET_ASSIGN_LOCATION: FormSpec = FormSpec {
    title: "Assign to a location",
    submit: "Assign",
    kind: "mutation",
    path: "custody:assignToLocation",
    fields: &[req("locationId", "Location", FieldKind::Lookup(&LOCATIONS)), f("notes", "Notes", FieldKind::Text)],
    build: |record, v| {
        let mut args = json!({ "assetId": id(record), "locationId": v.pick_id("locationId", "id").ok_or("Choose a location.")? });
        put(&mut args, "notes", v.text("notes"));
        Ok(args)
    },
    open_created: None,
};

pub static ASSET_RETURN: FormSpec = FormSpec {
    title: "Return to stock",
    submit: "Return",
    kind: "mutation",
    path: "custody:returnToStock",
    fields: &[
        f("returnCondition", "Condition", FieldKind::Choice(CONDITIONS)),
        f("locationId", "Put it in", FieldKind::Lookup(&LOCATIONS)),
        f("notes", "Notes", FieldKind::Text),
    ],
    build: |record, v| {
        let mut args = json!({ "assetId": id(record) });
        put(&mut args, "returnCondition", v.choice("returnCondition"));
        put(&mut args, "locationId", v.pick_id("locationId", "id"));
        put(&mut args, "notes", v.text("notes"));
        Ok(args)
    },
    open_created: None,
};

pub static ASSET_MOVE: FormSpec = FormSpec {
    title: "Move to a location",
    submit: "Move",
    kind: "mutation",
    path: "assets:transferLocation",
    fields: &[req("toLocationId", "New location", FieldKind::Lookup(&LOCATIONS)), f("note", "Note", FieldKind::Text)],
    build: |record, v| {
        let mut args = json!({
            "assetId": id(record),
            "toLocationId": v.pick_id("toLocationId", "id").ok_or("Choose a location.")?,
            "idempotencyKey": idempotency_key(),
        });
        put(&mut args, "expectedFromLocationId", str_at(record, "locationId"));
        put(&mut args, "note", v.text("note"));
        Ok(args)
    },
    open_created: None,
};

pub static REPAIR_OPEN: FormSpec = FormSpec {
    title: "Open a repair",
    submit: "Open",
    kind: "mutation",
    path: "maintenance:open",
    fields: &[
        req("title", "What needs doing", FieldKind::Text),
        req("kind", "Kind", FieldKind::Choice(MAINTENANCE_KINDS)),
        f("vendor", "Vendor", FieldKind::Text),
        f("reference", "Reference", FieldKind::Text),
        f("markInRepair", "Set the asset to In repair", FieldKind::Bool),
    ],
    build: |record, v| {
        let mut args = json!({
            "assetId": id(record),
            "title": v.req("title", "Title")?,
            "kind": choice_req(v, "kind", "Kind")?,
            "markInRepair": v.flag("markInRepair"),
        });
        put(&mut args, "vendor", v.text("vendor"));
        put(&mut args, "reference", v.text("reference"));
        Ok(args)
    },
    open_created: None,
};

pub static REPAIR_CLOSE: FormSpec = FormSpec {
    title: "Close repair",
    submit: "Close",
    kind: "mutation",
    path: "maintenance:close",
    fields: &[
        req("outcome", "Outcome", FieldKind::Choice(&[("done", "Done"), ("cancelled", "Cancelled")])),
        f("resolution", "Resolution", FieldKind::Text),
        f("cost", "Cost", FieldKind::Money),
    ],
    build: |record, v| {
        let mut args = json!({ "recordId": id(record), "outcome": choice_req(v, "outcome", "Outcome")? });
        put(&mut args, "resolution", v.text("resolution"));
        if let Some(cost) = v.minor("cost")? {
            args["costMinor"] = json!(cost);
            args["currency"] = json!(str_at(record, "currency").unwrap_or_else(|| "USD".into()));
        }
        Ok(args)
    },
    open_created: None,
};

// MARK: Stock

pub static STOCK_CREATE: FormSpec = FormSpec {
    title: "New stock item",
    submit: "Create",
    kind: "mutation",
    path: "stock:create",
    fields: &[
        req("sku", "SKU", FieldKind::Text),
        req("name", "Name", FieldKind::Text),
        f("unit", "Unit (each, box, m…)", FieldKind::Text),
        f("categoryId", "Category", FieldKind::Lookup(&CATEGORIES)),
        f("reorderPoint", "Reorder point", FieldKind::Number),
        f("description", "Description", FieldKind::Text),
    ],
    build: |_, v| {
        let mut args = json!({ "sku": v.req("sku", "SKU")?, "name": v.req("name", "Name")?, "unit": v.text("unit").unwrap_or_else(|| "each".into()) });
        put(&mut args, "categoryId", v.pick_id("categoryId", "id"));
        put(&mut args, "reorderPoint", v.number("reorderPoint")?);
        put(&mut args, "description", v.text("description"));
        Ok(args)
    },
    open_created: Some(("stockItemId", "inventory")),
};

pub static STOCK_EDIT: FormSpec = FormSpec {
    title: "Edit stock item",
    submit: "Save",
    kind: "mutation",
    path: "stock:update",
    fields: &[
        edit("name", "Name", FieldKind::Text, true, "name"),
        edit("unit", "Unit", FieldKind::Text, true, "unit"),
        edit("categoryId", "Category", FieldKind::Lookup(&CATEGORIES), false, "categoryId"),
        edit("description", "Description", FieldKind::Text, false, "description"),
    ],
    build: |record, v| {
        let mut args = json!({ "stockItemId": id(record), "name": v.req("name", "Name")?, "unit": v.req("unit", "Unit")? });
        put(&mut args, "categoryId", v.pick_id("categoryId", "id"));
        put(&mut args, "description", v.text("description"));
        put(&mut args, "condition", str_at(record, "condition"));
        Ok(args)
    },
    open_created: None,
};

pub static STOCK_MOVE: FormSpec = FormSpec {
    title: "Move stock",
    submit: "Save",
    kind: "mutation",
    path: "stock:move",
    fields: &[
        req("movementType", "Movement", FieldKind::Choice(MOVES)),
        req("quantity", "Quantity", FieldKind::Number),
        f("fromLocationId", "From", FieldKind::Lookup(&LOCATIONS)),
        f("toLocationId", "To", FieldKind::Lookup(&LOCATIONS)),
        f("recipient", "Issued to (issue only)", FieldKind::Lookup(&RECIPIENTS)),
        f("reason", "Reason", FieldKind::Text),
    ],
    build: |record, v| {
        let kind = choice_req(v, "movementType", "Movement")?;
        let quantity = v.number("quantity")?.ok_or("Quantity is required.")?;
        let from = v.pick_id("fromLocationId", "id");
        let to = v.pick_id("toLocationId", "id");
        match kind.as_str() {
            "receipt" | "return" if to.is_none() => return Err("Choose where it goes (To).".into()),
            "issue" if from.is_none() => return Err("Choose where it comes from (From).".into()),
            "transfer" if from.is_none() || to.is_none() => return Err("A transfer needs From and To.".into()),
            "adjustment" if from.is_none() && to.is_none() => return Err("Choose the location to adjust.".into()),
            _ => {}
        }
        let mut args = json!({ "stockItemId": id(record), "movementType": kind, "quantity": quantity, "idempotencyKey": idempotency_key() });
        put(&mut args, "fromLocationId", from);
        put(&mut args, "toLocationId", to);
        put(&mut args, "reason", v.text("reason"));
        if kind == "issue" && v.pick("recipient").is_some() {
            recipient_args(v, &mut args, "recipientUserId", "recipientPersonId")?;
        }
        Ok(args)
    },
    open_created: None,
};

// MARK: Catalog setup

pub static LOCATION_CREATE: FormSpec = FormSpec {
    title: "New location",
    submit: "Create",
    kind: "mutation",
    path: "locations:create",
    fields: &[
        req("name", "Name", FieldKind::Text),
        req("kind", "Kind", FieldKind::Choice(LOCATION_KINDS)),
        f("parentId", "Inside", FieldKind::Lookup(&LOCATIONS)),
        f("code", "Code", FieldKind::Text),
        f("address", "Address", FieldKind::Text),
    ],
    build: |_, v| {
        let mut args = json!({ "name": v.req("name", "Name")?, "kind": choice_req(v, "kind", "Kind")? });
        put(&mut args, "parentId", v.pick_id("parentId", "id"));
        put(&mut args, "code", v.text("code"));
        put(&mut args, "address", v.text("address"));
        Ok(args)
    },
    open_created: None,
};

pub static CATEGORY_CREATE: FormSpec = FormSpec {
    title: "New category",
    submit: "Create",
    kind: "mutation",
    path: "categories:create",
    fields: &[
        req("name", "Name", FieldKind::Text),
        req("kind", "Holds", FieldKind::Choice(CATEGORY_KINDS)),
        f("description", "Description", FieldKind::Text),
    ],
    build: |_, v| {
        let mut args = json!({ "name": v.req("name", "Name")?, "kind": choice_req(v, "kind", "Kind")? });
        put(&mut args, "description", v.text("description"));
        Ok(args)
    },
    open_created: None,
};

pub static LICENSE_CREATE: FormSpec = FormSpec {
    title: "New license",
    submit: "Create",
    kind: "mutation",
    path: "licenses:create",
    fields: &[
        req("name", "Name", FieldKind::Text),
        req("kind", "Kind", FieldKind::Choice(LICENSE_KINDS)),
        f("vendor", "Vendor", FieldKind::Text),
        f("seats", "Seats", FieldKind::Number),
        f("cost", "Cost", FieldKind::Money),
        f("billing", "Billing", FieldKind::Choice(BILLING)),
        f("renewalDay", "Renews on", FieldKind::Day),
        f("autoRenews", "Renews automatically", FieldKind::Bool),
        f("notes", "Notes", FieldKind::Text),
    ],
    build: |_, v| {
        let mut args = json!({ "name": v.req("name", "Name")?, "kind": choice_req(v, "kind", "Kind")?, "autoRenews": v.flag("autoRenews") });
        put(&mut args, "vendor", v.text("vendor"));
        put(&mut args, "seats", v.number("seats")?);
        if let Some(cost) = v.minor("cost")? {
            args["costMinor"] = json!(cost);
            args["currency"] = json!("USD");
        }
        put(&mut args, "billing", v.choice("billing"));
        put(&mut args, "renewalDay", v.day("renewalDay")?);
        put(&mut args, "notes", v.text("notes"));
        Ok(args)
    },
    open_created: Some(("licenseId", "licenses")),
};

pub static LICENSE_ASSIGN: FormSpec = FormSpec {
    title: "Assign a seat",
    submit: "Assign",
    kind: "mutation",
    path: "licenses:assignSeat",
    fields: &[req("recipient", "Person", FieldKind::Lookup(&RECIPIENTS))],
    build: |record, v| {
        let license = get(record, "license.id").as_str().map(str::to_owned).or_else(|| str_at(record, "id"));
        let mut args = json!({ "licenseId": license });
        recipient_args(v, &mut args, "userId", "personId")?;
        Ok(args)
    },
    open_created: None,
};

pub static CONTRACT_CREATE: FormSpec = FormSpec {
    title: "New contract",
    submit: "Create",
    kind: "mutation",
    path: "contracts:create",
    fields: &[
        req("name", "Name", FieldKind::Text),
        req("kind", "Kind", FieldKind::Choice(CONTRACT_KINDS)),
        f("vendor", "Vendor", FieldKind::Text),
        f("reference", "Reference", FieldKind::Text),
        f("startDay", "Starts", FieldKind::Day),
        f("endDay", "Ends", FieldKind::Day),
        f("noticeDays", "Notice (days)", FieldKind::Number),
        f("cost", "Cost", FieldKind::Money),
        f("billing", "Billing", FieldKind::Choice(BILLING)),
        f("autoRenews", "Renews automatically", FieldKind::Bool),
        f("notes", "Notes", FieldKind::Text),
    ],
    build: |_, v| {
        let mut args = json!({ "name": v.req("name", "Name")?, "kind": choice_req(v, "kind", "Kind")?, "autoRenews": v.flag("autoRenews") });
        put(&mut args, "vendor", v.text("vendor"));
        put(&mut args, "reference", v.text("reference"));
        put(&mut args, "startDay", v.day("startDay")?);
        put(&mut args, "endDay", v.day("endDay")?);
        put(&mut args, "noticeDays", v.number("noticeDays")?);
        if let Some(cost) = v.minor("cost")? {
            args["costMinor"] = json!(cost);
            args["currency"] = json!("USD");
        }
        put(&mut args, "billing", v.choice("billing"));
        put(&mut args, "notes", v.text("notes"));
        Ok(args)
    },
    open_created: Some(("contractId", "contracts")),
};

// MARK: Work

pub static PROJECT_CREATE: FormSpec = FormSpec {
    title: "New project",
    submit: "Create",
    kind: "mutation",
    path: "projects:create",
    fields: &[
        req("name", "Name", FieldKind::Text),
        f("code", "Code", FieldKind::Text),
        req("status", "Status", FieldKind::Choice(PROJECT_STATUSES)),
        f("startDay", "Starts", FieldKind::Day),
        f("dueDay", "Due", FieldKind::Day),
        f("costCenter", "Cost center", FieldKind::Text),
        f("budget", "Budget", FieldKind::Money),
        f("description", "Description", FieldKind::Text),
    ],
    build: |_, v| {
        let mut args = json!({ "name": v.req("name", "Name")?, "status": choice_req(v, "status", "Status")?, "members": [], "locationIds": [] });
        put(&mut args, "code", v.text("code"));
        put(&mut args, "startDay", v.day("startDay")?);
        put(&mut args, "dueDay", v.day("dueDay")?);
        put(&mut args, "costCenter", v.text("costCenter"));
        put(&mut args, "description", v.text("description"));
        if let Some(budget) = v.minor("budget")? {
            args["budgetMinor"] = json!(budget);
            args["budgetCurrency"] = json!("USD");
        }
        Ok(args)
    },
    open_created: Some(("projectId", "projects")),
};

pub static PROJECT_STATUS: FormSpec = FormSpec {
    title: "Change status",
    submit: "Save",
    kind: "mutation",
    path: "projects:setStatus",
    fields: &[edit("status", "Status", FieldKind::Choice(PROJECT_STATUSES), true, "project.status")],
    build: |record, v| Ok(json!({ "projectId": get(record, "project.id"), "status": choice_req(v, "status", "Status")? })),
    open_created: None,
};

pub static PROJECT_TASK: FormSpec = FormSpec {
    title: "Add a task",
    submit: "Add",
    kind: "mutation",
    path: "projects:addTask",
    fields: &[req("title", "Task", FieldKind::Text)],
    build: |record, v| Ok(json!({ "projectId": get(record, "project.id"), "title": v.req("title", "Task")? })),
    open_created: None,
};

fn today() -> String {
    chrono::Local::now().format("%Y-%m-%d").to_string()
}

pub static TIME_CREATE: FormSpec = FormSpec {
    title: "Log time",
    submit: "Save",
    kind: "mutation",
    path: "timeEntries:create",
    fields: &[
        f("day", "Day (YYYY-MM-DD, blank for today)", FieldKind::Day),
        req("hours", "Hours", FieldKind::Number),
        f("projectId", "Project", FieldKind::Lookup(&PROJECTS)),
        f("notes", "Notes", FieldKind::Text),
        f("billable", "Billable", FieldKind::Bool),
        f("submit", "Submit for approval", FieldKind::Bool),
    ],
    build: |_, v| {
        let hours = v.number("hours")?.ok_or("Hours is required.")?;
        let mut args = json!({
            "day": v.day("day")?.unwrap_or_else(today),
            "minutes": (hours * 60.).round(),
            "billable": v.flag("billable"),
            "submit": v.flag("submit"),
        });
        put(&mut args, "projectId", v.pick_id("projectId", "id"));
        put(&mut args, "notes", v.text("notes"));
        Ok(args)
    },
    open_created: None,
};

pub static TRIP_CREATE: FormSpec = FormSpec {
    title: "Log a trip",
    submit: "Save",
    kind: "mutation",
    path: "mileage:create",
    fields: &[
        f("day", "Day (YYYY-MM-DD, blank for today)", FieldKind::Day),
        req("purpose", "Purpose", FieldKind::Text),
        f("fromLocationId", "From (company location)", FieldKind::Lookup(&LOCATIONS)),
        f("fromText", "From (address)", FieldKind::Text),
        f("toLocationId", "To (company location)", FieldKind::Lookup(&LOCATIONS)),
        f("toText", "To (address)", FieldKind::Text),
        req("distance", "Distance", FieldKind::Number),
        f("roundTrip", "Round trip", FieldKind::Bool),
        f("vehicleId", "Vehicle", FieldKind::Lookup(&VEHICLES)),
        f("projectId", "Project", FieldKind::Lookup(&PROJECTS)),
        f("notes", "Notes", FieldKind::Text),
        f("submit", "Submit for approval", FieldKind::Bool),
    ],
    build: |_, v| {
        let mut args = json!({
            "day": v.day("day")?.unwrap_or_else(today),
            "purpose": v.req("purpose", "Purpose")?,
            "distance": v.number("distance")?.ok_or("Distance is required.")?,
            "roundTrip": v.flag("roundTrip"),
            "submit": v.flag("submit"),
        });
        put(&mut args, "fromLocationId", v.pick_id("fromLocationId", "id"));
        put(&mut args, "fromText", v.text("fromText"));
        put(&mut args, "toLocationId", v.pick_id("toLocationId", "id"));
        put(&mut args, "toText", v.text("toText"));
        put(&mut args, "vehicleId", v.pick_id("vehicleId", "id"));
        put(&mut args, "projectId", v.pick_id("projectId", "id"));
        put(&mut args, "notes", v.text("notes"));
        Ok(args)
    },
    open_created: None,
};

pub static VEHICLE_SAVE: FormSpec = FormSpec {
    title: "Vehicle",
    submit: "Save",
    kind: "mutation",
    path: "vehicles:save",
    fields: &[
        edit("name", "Name", FieldKind::Text, true, "name"),
        edit("ownership", "Ownership", FieldKind::Choice(OWNERSHIP), true, "ownership"),
        edit("make", "Make", FieldKind::Text, false, "make"),
        edit("model", "Model", FieldKind::Text, false, "model"),
        edit("year", "Year", FieldKind::Number, false, "year"),
        edit("plate", "Plate", FieldKind::Text, false, "plate"),
        edit("odometer", "Odometer", FieldKind::Number, false, "odometer"),
        edit("notes", "Notes", FieldKind::Text, false, "notes"),
    ],
    build: |record, v| {
        let mut args = json!({ "name": v.req("name", "Name")?, "ownership": choice_req(v, "ownership", "Ownership")? });
        put(&mut args, "vehicleId", str_at(record, "id"));
        put(&mut args, "make", v.text("make"));
        put(&mut args, "model", v.text("model"));
        put(&mut args, "year", v.number("year")?);
        put(&mut args, "plate", v.text("plate"));
        put(&mut args, "odometer", v.number("odometer")?);
        put(&mut args, "notes", v.text("notes"));
        put(&mut args, "driverUserId", str_at(record, "driverUserId"));
        Ok(args)
    },
    open_created: None,
};

pub static REJECT: FormSpec = FormSpec {
    title: "Reject",
    submit: "Reject",
    kind: "mutation",
    path: "",
    fields: &[req("reason", "Reason", FieldKind::Text)],
    build: |_, _| Err("unused".into()),
    open_created: None,
};

pub static REJECT_TIME: FormSpec = FormSpec {
    path: "timeEntries:decide",
    build: |record, v| Ok(json!({ "entryIds": [id(record)], "decision": "reject", "reason": v.req("reason", "Reason")? })),
    ..REJECT
};

pub static REJECT_TRIP: FormSpec = FormSpec {
    path: "mileage:decide",
    build: |record, v| Ok(json!({ "tripIds": [id(record)], "decision": "reject", "reason": v.req("reason", "Reason")? })),
    ..REJECT
};

// MARK: Operations

pub static LOANER_CHECK_OUT: FormSpec = FormSpec {
    title: "Lend this loaner",
    submit: "Check out",
    kind: "mutation",
    path: "loaners:checkOut",
    fields: &[req("recipient", "Borrower", FieldKind::Lookup(&RECIPIENTS)), f("endDay", "Due back", FieldKind::Day)],
    build: |record, v| {
        let mut args = json!({ "assetId": str_at(record, "assetId") });
        recipient_args(v, &mut args, "userId", "personId")?;
        put(&mut args, "endAt", v.day_ms("endDay")?);
        Ok(args)
    },
    open_created: None,
};

pub static DISCOVERY_APPROVE: FormSpec = FormSpec {
    title: "Add as a new asset",
    submit: "Approve",
    kind: "mutation",
    path: "discovery:decide",
    fields: &[req("assetTag", "Asset tag", FieldKind::Text), req("categoryId", "Category", FieldKind::Lookup(&CATEGORIES))],
    build: |record, v| {
        Ok(json!({
            "candidateId": id(record),
            "decision": "approve_create",
            "assetTag": v.req("assetTag", "Asset tag")?,
            "categoryId": v.pick_id("categoryId", "id").ok_or("Choose a category.")?,
        }))
    },
    open_created: None,
};

pub static RECEIPT_REQUEST: FormSpec = FormSpec {
    title: "Ask to sign a receipt",
    submit: "Send",
    kind: "mutation",
    path: "receipts:request",
    fields: &[f("note", "Note", FieldKind::Text)],
    build: |record, v| {
        let assignments: Vec<Value> = record
            .get("currentAssets")
            .and_then(Value::as_array)
            .map(|rows| rows.iter().filter_map(|r| r.get("assignmentId").cloned()).collect())
            .unwrap_or_default();
        if assignments.is_empty() {
            return Err("This person holds nothing to sign for.".into());
        }
        let mut args = json!({ "assignmentIds": assignments, "stockMovementIds": [] });
        match (get(record, "person.id").as_str(), str_at(record, "personId")) {
            (Some(user), _) => args["userId"] = json!(user),
            (None, Some(person)) => args["personId"] = json!(person),
            _ => return Err("Could not tell who this is.".into()),
        }
        put(&mut args, "note", v.text("note"));
        Ok(args)
    },
    open_created: None,
};

pub static EXPORT_START: FormSpec = FormSpec {
    title: "New export",
    submit: "Start",
    kind: "mutation",
    path: "dataExports:start",
    fields: &[
        req("kind", "What", FieldKind::Choice(EXPORT_KINDS)),
        f("format", "Format", FieldKind::Choice(FORMATS)),
        f("includeArchived", "Include archived", FieldKind::Bool),
    ],
    build: |_, v| {
        let mut args = json!({ "kind": choice_req(v, "kind", "What")?, "includeArchived": v.flag("includeArchived") });
        put(&mut args, "format", v.choice("format"));
        Ok(args)
    },
    open_created: None,
};

pub static BUG_REPORT: FormSpec = FormSpec {
    title: "Report a bug",
    submit: "Send",
    kind: "mutation",
    path: "bugReports:submit",
    fields: &[
        req("title", "Summary", FieldKind::Text),
        req("details", "What happened", FieldKind::Text),
        f("expected", "What you expected", FieldKind::Text),
    ],
    build: |_, v| {
        let mut args = json!({
            "title": v.req("title", "Summary")?,
            "details": v.req("details", "What happened")?,
            "includeRecentErrors": true,
            "path": "desktop",
            "userAgent": format!("NidusDesktop/{} {}", env!("CARGO_PKG_VERSION"), std::env::consts::OS),
        });
        put(&mut args, "expected", v.text("expected"));
        Ok(args)
    },
    open_created: None,
};

pub static FEATURE_REQUEST: FormSpec = FormSpec {
    title: "Request a feature",
    submit: "Send",
    kind: "mutation",
    path: "featureRequests:submit",
    fields: &[req("title", "Title", FieldKind::Text), f("description", "Details", FieldKind::Text)],
    build: |_, v| {
        let mut args = json!({ "title": v.req("title", "Title")? });
        put(&mut args, "description", v.text("description"));
        Ok(args)
    },
    open_created: None,
};

// MARK: Admin

pub static USER_CREATE: FormSpec = FormSpec {
    title: "New user",
    submit: "Create",
    kind: "mutation",
    path: "companyUsers:createUser",
    fields: &[
        req("displayName", "Name", FieldKind::Text),
        req("email", "Email", FieldKind::Text),
        req("roleKey", "Role", FieldKind::Choice(ROLES)),
        f("password", "Temporary password (blank emails an invite)", FieldKind::Password),
    ],
    build: |_, v| {
        let mut args = json!({
            "displayName": v.req("displayName", "Name")?,
            "email": v.req("email", "Email")?,
            "roleKey": choice_req(v, "roleKey", "Role")?,
        });
        put(&mut args, "password", v.text("password"));
        Ok(args)
    },
    open_created: None,
};

pub static USER_ROLE: FormSpec = FormSpec {
    title: "Change role",
    submit: "Save",
    kind: "mutation",
    path: "companyUsers:setUserRole",
    fields: &[req("roleKey", "Role", FieldKind::Choice(ROLES))],
    build: |record, v| {
        let user = get(record, "user.id").as_str().map(str::to_owned).or_else(|| str_at(record, "id"));
        Ok(json!({ "userId": user, "roleKey": choice_req(v, "roleKey", "Role")? }))
    },
    open_created: None,
};

pub static BRANDING: FormSpec = FormSpec {
    title: "Branding",
    submit: "Save",
    kind: "mutation",
    path: "tenants:updateBranding",
    fields: &[
        edit("name", "Company name", FieldKind::Text, true, "company.name"),
        edit("brandName", "Brand name", FieldKind::Text, true, "company.brandName"),
        edit("primaryColor", "Primary color (#rrggbb)", FieldKind::Text, true, "company.primaryColor"),
        edit("accentColor", "Accent color (#rrggbb)", FieldKind::Text, true, "company.accentColor"),
    ],
    build: |_, v| {
        let color = |key: &str, label: &str| -> Result<String, String> {
            let c = v.req(key, label)?;
            let ok = c.len() == 7 && c.starts_with('#') && c[1..].chars().all(|ch| ch.is_ascii_hexdigit());
            if ok { Ok(c.to_lowercase()) } else { Err(format!("{label} must look like #1a2b3c.")) }
        };
        Ok(json!({
            "name": v.req("name", "Company name")?,
            "brandName": v.req("brandName", "Brand name")?,
            "primaryColor": color("primaryColor", "Primary color")?,
            "accentColor": color("accentColor", "Accent color")?,
        }))
    },
    open_created: None,
};

pub static DISPLAY_NAME: FormSpec = FormSpec {
    title: "Your name",
    submit: "Save",
    kind: "mutation",
    path: "profile:updateMyDisplayName",
    fields: &[edit("displayName", "Display name (blank uses the directory name)", FieldKind::Text, false, "user.displayName")],
    build: |_, v| Ok(json!({ "displayName": v.text("displayName") })),
    open_created: None,
};
