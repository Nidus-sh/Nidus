//! The sidebar: every Mac section (`apps/ios/NidusMac/Shell/Navigation.swift`,
//! mirroring `NAV_ITEMS` in apps/web/src/lib/navigation.ts) except
//! platform-operator pages, which are web only.

use serde_json::{json, Value};

use crate::forms::*;
use crate::model::*;

const fn col(header: &'static str, key: &'static str, width: f32) -> Col {
    Col { header, key, width, badge: false }
}
const fn tag(header: &'static str, key: &'static str, width: f32) -> Col {
    Col { header, key, width, badge: true }
}

fn page(n: u32) -> Value {
    json!({ "numItems": n, "cursor": null })
}

fn opt_search(search: &str) -> Option<String> {
    Some(search.trim().to_string()).filter(|s| !s.is_empty())
}

fn id(record: &Value) -> Value {
    record.get("id").cloned().unwrap_or(Value::Null)
}

fn archived(r: &Value) -> bool {
    bool_at(r, "isArchived")
}

fn not_archived(r: &Value) -> bool {
    !archived(r)
}

const fn call(label: &'static str, path: &'static str, args: fn(&Value) -> Value) -> Action {
    Action { label, when: always, perms: &[], danger: false, run: Run::Call { kind: "mutation", path, args, confirm: "" } }
}

const fn form(label: &'static str, spec: &'static FormSpec) -> Action {
    Action { label, when: always, perms: &[], danger: false, run: Run::Form(spec) }
}

// MARK: Assets

const ASSET_WRITE: &[&str] = &["assets.write"];
const ASSET_ASSIGN: &[&str] = &["assets.assign"];
const ASSET_ARCHIVE: &[&str] = &["assets.archive"];

static ASSET_ACTIONS: &[Action] = &[
    Action { perms: ASSET_WRITE, when: not_archived, ..form("Edit", &ASSET_EDIT) },
    Action { perms: ASSET_ASSIGN, when: |r| not_archived(r) && str_at(r, "status").as_deref() != Some("assigned"), ..form("Check out", &ASSET_CHECK_OUT) },
    Action { perms: ASSET_ASSIGN, when: |r| not_archived(r) && str_at(r, "status").as_deref() != Some("assigned"), ..form("Assign to location", &ASSET_ASSIGN_LOCATION) },
    Action { perms: ASSET_ASSIGN, when: |r| str_at(r, "status").as_deref() == Some("assigned"), ..form("Return to stock", &ASSET_RETURN) },
    Action { perms: ASSET_WRITE, when: not_archived, ..form("Move", &ASSET_MOVE) },
    Action { perms: ASSET_WRITE, when: not_archived, ..form("Open repair", &REPAIR_OPEN) },
    Action {
        label: "Archive",
        when: not_archived,
        perms: ASSET_ARCHIVE,
        danger: true,
        run: Run::Call { kind: "mutation", path: "assets:archive", args: |r| json!({ "assetId": id(r) }), confirm: "Archive this asset? You can restore it later." },
    },
    Action { perms: ASSET_ARCHIVE, when: archived, ..call("Restore", "assets:restore", |r| json!({ "assetId": id(r) })) },
    Action {
        label: "Delete permanently",
        when: |r| archived(r) && bool_at(r, "hardDeleteEnabled"),
        perms: ASSET_ARCHIVE,
        danger: true,
        run: Run::Call { kind: "mutation", path: "assets:purge", args: |r| json!({ "assetId": id(r) }), confirm: "Delete this asset and its history for good? This cannot be undone." },
    },
];

static ASSETS: ListSpec = ListSpec {
    query: "assets:listPage",
    args: |search| {
        let mut args = json!({ "paginationOpts": page(100), "includeArchived": false });
        put(&mut args, "query", opt_search(search));
        args
    },
    rows: "/page",
    paginated: true,
    server_search: true,
    columns: &[
        col("Tag", "assetTag", 110.),
        col("Name", "name", 0.),
        tag("Status", "statusLabel", 110.),
        col("Category", "categoryName", 130.),
        col("Location", "locationName", 150.),
        col("Holder", "assigneeName", 160.),
    ],
    open: Open::Detail { query: "assets:get", arg: "assetId", id: "id", actions: ASSET_ACTIONS, nested: &[] },
    create: Some(&ASSET_CREATE),
    toolbar: &[],
};

// MARK: Inventory

const STOCK_WRITE: &[&str] = &["inventory.write"];

static STOCK: ListSpec = ListSpec {
    query: "stock:list",
    args: |_| json!({}),
    rows: "/items",
    paginated: false,
    server_search: false,
    columns: &[
        col("SKU", "sku", 150.),
        col("Name", "name", 0.),
        col("Category", "categoryName", 140.),
        col("On hand", "onHand", 90.),
        col("Reorder at", "effectiveReorderPoint", 90.),
        col("Unit", "unit", 70.),
    ],
    open: Open::Detail {
        query: "stock:get",
        arg: "stockItemId",
        id: "id",
        actions: &[
            Action { perms: STOCK_WRITE, when: not_archived, ..form("Move stock", &STOCK_MOVE) },
            Action { perms: STOCK_WRITE, when: not_archived, ..form("Edit", &STOCK_EDIT) },
            Action {
                label: "Archive",
                when: not_archived,
                perms: STOCK_WRITE,
                danger: true,
                run: Run::Call { kind: "mutation", path: "stock:archive", args: |r| json!({ "stockItemId": id(r) }), confirm: "Archive this stock item?" },
            },
            Action { perms: STOCK_WRITE, when: archived, ..call("Restore", "stock:restore", |r| json!({ "stockItemId": id(r) })) },
        ],
        nested: &[],
    },
    create: Some(&STOCK_CREATE),
    toolbar: &[],
};

// MARK: Catalog

fn open_url_field(r: &Value) -> Option<String> {
    str_at(r, "url").or_else(|| str_at(r, "downloadUrl"))
}

static INVOICES: ListSpec = ListSpec {
    query: "invoices:search",
    args: |search| json!({ "query": search.trim() }),
    rows: "/invoices",
    paginated: false,
    server_search: true,
    columns: &[
        col("Number", "invoiceNumber", 140.),
        col("Vendor", "vendor", 0.),
        col("Date", "invoiceDate", 130.),
        col("Amount", "amountMinor", 110.),
        col("File", "fileName", 220.),
    ],
    open: Open::Detail {
        query: "invoices:get",
        arg: "invoiceId",
        id: "id",
        actions: &[Action { label: "Open file", when: |r| str_at(r, "url").is_some(), perms: &[], danger: false, run: Run::OpenUrl(open_url_field) }],
        nested: &[],
    },
    create: None,
    toolbar: &[],
};

static LICENSES: ListSpec = ListSpec {
    query: "licenses:list",
    args: |_| json!({}),
    rows: "/licenses",
    paginated: false,
    server_search: false,
    columns: &[
        col("Name", "name", 0.),
        col("Vendor", "vendor", 140.),
        col("Kind", "kind", 100.),
        col("Seats used", "seatsUsed", 90.),
        col("Seats", "seats", 70.),
        col("Renews", "renewalDay", 120.),
        tag("State", "renewalState", 110.),
    ],
    open: Open::Detail {
        query: "licenses:get",
        arg: "licenseId",
        id: "id",
        actions: &[
            Action { perms: ASSET_WRITE, ..form("Assign a seat", &LICENSE_ASSIGN) },
            Action { perms: ASSET_WRITE, when: |r| !bool_at(r, "license.isArchived"), danger: true, ..call("Archive", "licenses:setArchived", |r| json!({ "licenseId": get(r, "license.id"), "archived": true })) },
            Action { perms: ASSET_WRITE, when: |r| bool_at(r, "license.isArchived"), ..call("Restore", "licenses:setArchived", |r| json!({ "licenseId": get(r, "license.id"), "archived": false })) },
        ],
        nested: &[("seats", Action { perms: ASSET_WRITE, when: |s| s.get("releasedAt").map_or(true, Value::is_null), ..call("Release", "licenses:releaseSeat", |s| json!({ "seatId": id(s) })) })],
    },
    create: Some(&LICENSE_CREATE),
    toolbar: &[],
};

static CONTRACTS: ListSpec = ListSpec {
    query: "contracts:list",
    args: |_| json!({}),
    rows: "/contracts",
    paginated: false,
    server_search: false,
    columns: &[
        col("Name", "name", 0.),
        col("Vendor", "vendor", 130.),
        col("Kind", "kind", 100.),
        col("Ends", "endDay", 120.),
        col("Decide by", "decisionDay", 120.),
        tag("State", "state", 130.),
    ],
    open: Open::Detail {
        query: "contracts:get",
        arg: "contractId",
        id: "id",
        actions: &[
            Action { perms: ASSET_WRITE, when: |r| !bool_at(r, "contract.isArchived"), danger: true, ..call("Archive", "contracts:setArchived", |r| json!({ "contractId": get(r, "contract.id"), "archived": true })) },
            Action { perms: ASSET_WRITE, when: |r| bool_at(r, "contract.isArchived"), ..call("Restore", "contracts:setArchived", |r| json!({ "contractId": get(r, "contract.id"), "archived": false })) },
        ],
        nested: &[],
    },
    create: Some(&CONTRACT_CREATE),
    toolbar: &[],
};

static LOCATIONS_LIST: ListSpec = ListSpec {
    query: "locations:list",
    args: |_| json!({}),
    rows: "/locations",
    paginated: false,
    server_search: false,
    columns: &[col("Name", "name", 200.), col("Code", "code", 100.), col("Kind", "kindName", 100.), col("Path", "path", 0.), col("Address", "address", 200.)],
    open: Open::Detail {
        query: "locations:contents",
        arg: "locationId",
        id: "id",
        actions: &[Action {
            label: "Archive",
            when: always,
            perms: ASSET_WRITE,
            danger: true,
            run: Run::Call { kind: "mutation", path: "locations:archive", args: |r| json!({ "locationId": r.get("locationId").or(r.get("id")) }), confirm: "Archive this location?" },
        }],
        nested: &[],
    },
    create: Some(&LOCATION_CREATE),
    toolbar: &[],
};

static CATEGORIES_LIST: ListSpec = ListSpec {
    query: "categories:list",
    args: |_| json!({}),
    rows: "/categories",
    paginated: false,
    server_search: false,
    columns: &[col("Name", "name", 200.), col("Holds", "kind", 120.), col("Description", "description", 0.)],
    open: Open::Detail {
        query: "categories:get",
        arg: "categoryId",
        id: "id",
        actions: &[Action {
            label: "Archive",
            when: not_archived,
            perms: ASSET_WRITE,
            danger: true,
            run: Run::Call { kind: "mutation", path: "categories:archive", args: |r| json!({ "categoryId": id(r) }), confirm: "Archive this category?" },
        }],
        nested: &[("fields", Action {
            label: "Remove field",
            when: |f| !bool_at(f, "isArchived"),
            perms: ASSET_WRITE,
            danger: true,
            run: Run::Call { kind: "mutation", path: "categories:archiveField", args: |f| json!({ "fieldId": id(f) }), confirm: "Remove this custom field?" },
        })],
    },
    create: Some(&CATEGORY_CREATE),
    toolbar: &[],
};

static REPAIRS: &[ObjectPart] = &[ObjectPart {
    title: "Repairs and disposals",
    query: "maintenance:overview",
    args: no_args,
    actions: &[],
    nested: &[("records", Action { perms: ASSET_WRITE, when: |r| str_at(r, "status").as_deref() == Some("open"), ..form("Close", &REPAIR_CLOSE) })],
}];

// MARK: Work

const PROJECT_WRITE: &[&str] = &["projects.write"];

static PROJECTS_LIST: ListSpec = ListSpec {
    query: "projects:list",
    args: |search| {
        let mut args = json!({});
        put(&mut args, "search", opt_search(search));
        args
    },
    rows: "/projects",
    paginated: false,
    server_search: true,
    columns: &[
        col("Code", "code", 90.),
        col("Name", "name", 0.),
        tag("Status", "status", 100.),
        col("Owner", "ownerName", 140.),
        col("Due", "dueDay", 120.),
        col("Open tasks", "openTasks", 90.),
    ],
    open: Open::Detail {
        query: "projects:get",
        arg: "projectId",
        id: "id",
        actions: &[
            Action { perms: PROJECT_WRITE, ..form("Change status", &PROJECT_STATUS) },
            Action { perms: PROJECT_WRITE, ..form("Add task", &PROJECT_TASK) },
        ],
        nested: &[],
    },
    create: Some(&PROJECT_CREATE),
    toolbar: &[],
};

fn status_is(r: &Value, status: &str) -> bool {
    str_at(r, "status").as_deref() == Some(status)
}

static MILEAGE: ListSpec = ListSpec {
    query: "mileage:list",
    args: |_| json!({}),
    rows: "/trips",
    paginated: false,
    server_search: false,
    columns: &[
        col("Day", "day", 120.),
        col("Driver", "driverName", 140.),
        col("From", "from", 0.),
        col("To", "to", 0.),
        col("Distance", "distance", 80.),
        col("Reimbursement", "reimbursementMinor", 110.),
        tag("Status", "status", 100.),
    ],
    open: Open::Detail {
        query: "mileage:get",
        arg: "tripId",
        id: "id",
        actions: &[
            Action { when: |r| status_is(&r["trip"], "draft"), ..call("Submit", "mileage:decide", |r| json!({ "tripIds": [get(r, "trip.id")], "decision": "submit" })) },
            Action {
                label: "Delete",
                when: |r| status_is(&r["trip"], "draft"),
                perms: &[],
                danger: true,
                run: Run::Call { kind: "mutation", path: "mileage:remove", args: |r| json!({ "tripId": get(r, "trip.id") }), confirm: "Delete this trip?" },
            },
        ],
        nested: &[],
    },
    create: Some(&TRIP_CREATE),
    toolbar: &[],
};

static TIME: ListSpec = ListSpec {
    query: "timeEntries:list",
    args: |_| json!({}),
    rows: "/entries",
    paginated: false,
    server_search: false,
    columns: &[
        col("Day", "day", 120.),
        col("Person", "personName", 140.),
        col("Project", "projectName", 160.),
        col("Time", "minutes", 80.),
        col("Notes", "notes", 0.),
        tag("Status", "status", 100.),
    ],
    open: Open::Inline {
        actions: &[
            Action { when: |r| status_is(r, "draft"), ..call("Submit", "timeEntries:decide", |r| json!({ "entryIds": [id(r)], "decision": "submit" })) },
            Action {
                label: "Delete",
                when: |r| bool_at(r, "editable"),
                perms: &[],
                danger: true,
                run: Run::Call { kind: "mutation", path: "timeEntries:remove", args: |r| json!({ "entryId": id(r) }), confirm: "Delete this time entry?" },
            },
        ],
    },
    create: Some(&TIME_CREATE),
    toolbar: &[],
};

static VEHICLES_LIST: ListSpec = ListSpec {
    query: "vehicles:list",
    args: |_| json!({}),
    rows: "/vehicles",
    paginated: false,
    server_search: false,
    columns: &[
        col("Name", "name", 0.),
        col("Make", "make", 110.),
        col("Model", "model", 130.),
        col("Plate", "plate", 110.),
        col("Driver", "driverName", 140.),
        col("Odometer", "odometer", 90.),
        col("Ownership", "ownership", 100.),
    ],
    open: Open::Inline {
        actions: &[
            form("Edit", &VEHICLE_SAVE),
            Action { when: not_archived, danger: true, ..call("Archive", "vehicles:setArchived", |r| json!({ "vehicleId": id(r), "archived": true })) },
        ],
    },
    create: Some(&VEHICLE_SAVE),
    toolbar: &[],
};

static APPROVALS: &[ObjectPart] = &[ObjectPart {
    title: "Waiting for approval",
    query: "approvals:queue",
    args: || json!({ "status": "submitted" }),
    actions: &[],
    nested: &[
        ("entries", call("Approve", "timeEntries:decide", |r| json!({ "entryIds": [id(r)], "decision": "approve" }))),
        ("entries", form("Reject", &REJECT_TIME)),
        ("trips", call("Approve", "mileage:decide", |r| json!({ "tripIds": [id(r)], "decision": "approve" }))),
        ("trips", form("Reject", &REJECT_TRIP)),
    ],
}];

// MARK: Operations

const DISCOVERY_APPROVE_PERM: &[&str] = &["discovery.approve"];

static DISCOVERY: ListSpec = ListSpec {
    query: "discovery:queue",
    args: |search| {
        let mut args = json!({ "bucket": "new" });
        put(&mut args, "search", opt_search(search));
        args
    },
    rows: "/candidates",
    paginated: false,
    server_search: true,
    columns: &[
        col("Device", "displayName", 0.),
        col("Serial", "serialRaw", 150.),
        col("Make", "manufacturer", 120.),
        col("Model", "model", 150.),
        col("Source", "source", 90.),
        col("Proposed match", "proposedAssetTag", 120.),
        tag("Status", "status", 90.),
    ],
    open: Open::Inline {
        actions: &[
            Action { perms: DISCOVERY_APPROVE_PERM, ..form("Add as new asset", &DISCOVERY_APPROVE) },
            Action {
                perms: DISCOVERY_APPROVE_PERM,
                when: |r| str_at(r, "proposedAssetId").is_some(),
                ..call("Link to proposed asset", "discovery:decide", |r| {
                    json!({ "candidateId": id(r), "decision": "approve_link", "assetId": r.get("proposedAssetId") })
                })
            },
            Action { perms: DISCOVERY_APPROVE_PERM, ..call("Ignore", "discovery:decide", |r| json!({ "candidateId": id(r), "decision": "ignore" })) },
        ],
    },
    create: None,
    toolbar: &[
        Action { perms: DISCOVERY_APPROVE_PERM, ..call("Sync Intune", "discovery:syncNow", |_| json!({ "provider": "intune" })) },
        Action { perms: DISCOVERY_APPROVE_PERM, ..call("Sync Datto", "discovery:syncNow", |_| json!({ "provider": "datto" })) },
    ],
};

const PEOPLE_WRITE: &[&str] = &["people.write"];

static PEOPLE: ListSpec = ListSpec {
    query: "people:listPage",
    args: |search| {
        let mut args = json!({ "paginationOpts": page(100) });
        put(&mut args, "search", opt_search(search));
        args
    },
    rows: "/page",
    paginated: true,
    server_search: true,
    columns: &[
        col("Name", "displayName", 180.),
        col("Email", "email", 0.),
        col("Department", "department", 150.),
        col("Job title", "jobTitle", 160.),
        tag("Lifecycle", "lifecycle", 100.),
        col("Assets", "activeAssignmentCount", 70.),
    ],
    open: Open::Detail {
        query: "people:get",
        arg: "userId",
        id: "id",
        actions: &[
            Action { perms: &["assets.assign"], ..form("Ask to sign a receipt", &RECEIPT_REQUEST) },
            Action { perms: PEOPLE_WRITE, when: |r| str_at(r, "person.lifecycle").as_deref() == Some("active"), ..call("Start offboarding", "people:setLifecycle", |r| json!({ "userId": get(r, "person.id"), "lifecycle": "offboarding" })) },
            Action { perms: PEOPLE_WRITE, when: |r| str_at(r, "person.lifecycle").as_deref() != Some("active"), ..call("Mark active", "people:setLifecycle", |r| json!({ "userId": get(r, "person.id"), "lifecycle": "active" })) },
        ],
        nested: &[("currentAssets", Action { label: "Open asset", when: always, perms: &[], danger: false, run: Run::Go { section: "assets", id: |r| str_at(r, "assetId") } })],
    },
    create: None,
    toolbar: &[],
};

static DIRECTORY: ListSpec = ListSpec {
    query: "directory:listPeople",
    args: |search| {
        let mut args = json!({ "paginationOpts": page(100) });
        put(&mut args, "search", opt_search(search));
        args
    },
    rows: "/page",
    paginated: true,
    server_search: true,
    columns: &[
        col("Name", "displayName", 180.),
        col("Email", "mail", 0.),
        col("Department", "department", 150.),
        col("Job title", "jobTitle", 170.),
        col("Office", "officeLocation", 120.),
        tag("Status", "status", 90.),
    ],
    open: Open::Detail {
        query: "directory:getPerson",
        arg: "personId",
        id: "id",
        actions: &[],
        nested: &[],
    },
    create: None,
    toolbar: &[Action { perms: PEOPLE_WRITE, ..call("Sync directory now", "directory:syncNow", |_| json!({})) }],
};

static RECEIPTS: ListSpec = ListSpec {
    query: "receipts:list",
    args: |search| {
        let mut args = json!({});
        put(&mut args, "search", opt_search(search));
        args
    },
    rows: "/receipts",
    paginated: false,
    server_search: true,
    columns: &[
        col("Reference", "reference", 120.),
        col("Recipient", "recipientName", 0.),
        col("Items", "lineCount", 70.),
        col("Requested", "requestedAt", 180.),
        col("Signed", "signedAt", 180.),
        tag("Status", "status", 100.),
    ],
    open: Open::Detail {
        query: "receipts:get",
        arg: "receiptId",
        id: "id",
        actions: &[Action { perms: &["assets.assign"], when: |r| str_at(r, "receipt.status").as_deref() == Some("signed") || str_at(r, "status").as_deref() == Some("signed"), ..call("Email the signed copy again", "receipts:resendSignedCopy", |r| json!({ "receiptId": r.get("receipt").map_or_else(|| id(r), id) })) }],
        nested: &[],
    },
    create: None,
    toolbar: &[],
};

static LIFECYCLE: ListSpec = ListSpec {
    query: "lifecycle:list",
    args: |_| json!({ "status": "open" }),
    rows: "/checklists",
    paginated: false,
    server_search: false,
    columns: &[
        col("Person", "personName", 0.),
        col("Kind", "kind", 110.),
        col("Progress", "progress", 90.),
        col("Due", "dueDay", 120.),
        col("Owner", "ownerName", 140.),
        tag("Status", "status", 90.),
    ],
    open: Open::Detail {
        query: "lifecycle:get",
        arg: "checklistId",
        id: "id",
        actions: &[
            Action { perms: PEOPLE_WRITE, when: |r| str_at(r, "checklist.status").as_deref() == Some("open"), ..call("Mark done", "lifecycle:close", |r| json!({ "checklistId": get(r, "checklist.id"), "outcome": "done" })) },
            Action { perms: PEOPLE_WRITE, danger: true, when: |r| str_at(r, "checklist.status").as_deref() == Some("open"), ..call("Cancel checklist", "lifecycle:close", |r| json!({ "checklistId": get(r, "checklist.id"), "outcome": "cancelled" })) },
        ],
        nested: &[
            ("tasks", Action { when: |t| !bool_at(t, "done"), ..call("Done", "lifecycle:setTaskDone", |t| json!({ "taskId": id(t), "done": true })) }),
            ("tasks", Action { when: |t| bool_at(t, "done"), ..call("Reopen", "lifecycle:setTaskDone", |t| json!({ "taskId": id(t), "done": false })) }),
        ],
    },
    create: None,
    toolbar: &[],
};

fn loan_state(r: &Value) -> Option<String> {
    str_at(r, "state")
}

static LOANERS: ListSpec = ListSpec {
    query: "loaners:pool",
    args: |_| json!({}),
    rows: "/loaners",
    paginated: false,
    server_search: false,
    columns: &[
        col("Tag", "assetTag", 110.),
        col("Name", "name", 0.),
        tag("State", "state", 110.),
        col("Borrower", "current.borrowerName", 160.),
        col("Due back", "current.endAt", 180.),
    ],
    open: Open::Inline {
        actions: &[
            Action { when: |r| loan_state(r).as_deref() == Some("available"), ..form("Check out", &LOANER_CHECK_OUT) },
            Action { when: |r| matches!(loan_state(r).as_deref(), Some("checked_out") | Some("overdue")), ..call("Check in", "loaners:checkIn", |r| json!({ "assetId": r.get("assetId") })) },
            Action { label: "Open asset", when: always, perms: &[], danger: false, run: Run::Go { section: "assets", id: |r| str_at(r, "assetId") } },
        ],
    },
    create: None,
    toolbar: &[],
};

static SUPPORT: &[ObjectPart] = &[ObjectPart {
    title: "Support",
    query: "support:overview",
    args: no_args,
    actions: &[Action { perms: &["support.write"], ..call("Sync Freshdesk", "support:syncNow", |_| json!({})) }],
    nested: &[("reviews", Action { label: "Open asset", when: always, perms: &[], danger: false, run: Run::Go { section: "assets", id: |r| str_at(r, "assetId") } })],
}];

static BUDGETS: &[ObjectPart] = &[ObjectPart { title: "Budgets", query: "fiscal:budgets", args: no_args, actions: &[], nested: &[] }];

static EXPORTS: ListSpec = ListSpec {
    query: "dataExports:listMine",
    args: |_| json!({}),
    rows: "/jobs",
    paginated: false,
    server_search: false,
    columns: &[col("Export", "kind", 0.), col("Format", "format", 80.), tag("Status", "status", 100.), col("Rows", "rowCount", 80.), col("File", "fileName", 200.), col("Started", "createdAt", 180.)],
    open: Open::Inline { actions: &[Action { label: "Download", when: |r| open_url_field(r).is_some(), perms: &[], danger: false, run: Run::OpenUrl(open_url_field) }] },
    create: Some(&EXPORT_START),
    toolbar: &[],
};

static BUG_REPORTS: ListSpec = ListSpec {
    query: "bugReports:listForCompany",
    args: |_| json!({}),
    rows: "/reports",
    paginated: false,
    server_search: false,
    columns: &[col("Summary", "title", 0.), col("From", "reporterName", 160.), tag("Status", "status", 100.), col("Sent", "createdAt", 180.)],
    open: Open::Inline { actions: &[] },
    create: Some(&BUG_REPORT),
    toolbar: &[],
};

// MARK: Admin

static USERS_LIST: ListSpec = ListSpec {
    query: "companyUsers:listUsers",
    args: |_| json!({}),
    rows: "/users",
    paginated: false,
    server_search: false,
    columns: &[col("Name", "displayName", 180.), col("Email", "email", 0.), col("Role", "roles", 140.), tag("Lifecycle", "lifecycle", 110.), col("Owner", "isOwner", 70.), col("Invite pending", "invitePending", 110.)],
    open: Open::Detail {
        query: "companyUsers:getUser",
        arg: "userId",
        id: "id",
        actions: &[
            form("Change role", &USER_ROLE),
            call("Email a password reset link", "passwordReset:sendCompanyResetLink", |r| json!({ "userId": get(r, "user.id").as_str().map(str::to_owned).or_else(|| str_at(r, "id")) })),
        ],
        nested: &[],
    },
    create: Some(&USER_CREATE),
    toolbar: &[],
};

static GROUPS: &[ObjectPart] = &[ObjectPart {
    title: "Entra groups to roles",
    query: "authz:listGroupMappings",
    args: no_args,
    actions: &[],
    nested: &[("mappings", Action { danger: true, ..call("Remove", "authz:removeGroupMapping", |r| json!({ "mappingId": id(r) })) })],
}];

static ENTRA: &[ObjectPart] = &[ObjectPart {
    title: "Microsoft Entra",
    query: "entraConfig:getSettings",
    args: no_args,
    actions: &[],
    nested: &[],
}];

static INTEGRATIONS: &[ObjectPart] = &[
    ObjectPart {
        title: "Intune and Datto",
        query: "discovery:getSettings",
        args: no_args,
        actions: &[call("Load sample devices", "discovery:loadSample", |_| json!({}))],
        nested: &[],
    },
    ObjectPart { title: "Jamf, Kandji and Google", query: "deviceSources:getSettings", args: no_args, actions: &[], nested: &[] },
    ObjectPart { title: "Freshdesk", query: "support:getSettings", args: no_args, actions: &[], nested: &[] },
    ObjectPart { title: "Directory sync", query: "directory:status", args: no_args, actions: &[call("Sync now", "directory:syncNow", |_| json!({}))], nested: &[] },
];

fn rule_args(r: &Value, enabled: bool) -> Value {
    json!({
        "key": r.get("key"),
        "enabled": enabled,
        "severity": r.get("severity"),
        "email": bool_at(r, "email"),
        "teams": bool_at(r, "teams"),
        "push": bool_at(r, "push"),
    })
}

static ALERTS: &[ObjectPart] = &[ObjectPart {
    title: "Alert rules",
    query: "alerts:listRules",
    args: no_args,
    actions: &[call("Check now", "alerts:evaluateNow", |_| json!({}))],
    nested: &[
        ("rules", Action { when: |r| bool_at(r, "enabled"), ..call("Turn off", "alerts:updateRule", |r| rule_args(r, false)) }),
        ("rules", Action { when: |r| !bool_at(r, "enabled"), ..call("Turn on", "alerts:updateRule", |r| rule_args(r, true)) }),
    ],
}];

static FEATURES: &[ObjectPart] = &[ObjectPart { title: "Company modules", query: "companyModules:settings", args: no_args, actions: &[], nested: &[] }];

fn billing_page(_: &Value) -> Option<String> {
    None // Filled in by the app with the company host: plans are bought on the website.
}

static BILLING: &[ObjectPart] = &[ObjectPart {
    title: "Billing",
    query: "billing:mine",
    args: no_args,
    actions: &[Action { label: "Manage on the website", when: always, perms: &[], danger: false, run: Run::OpenUrl(billing_page) }],
    nested: &[],
}];

static FINANCE: &[ObjectPart] = &[ObjectPart { title: "Depreciation and fiscal year", query: "fiscal:policy", args: no_args, actions: &[], nested: &[] }];
static AI: &[ObjectPart] = &[ObjectPart { title: "AI provider", query: "ai:settings", args: no_args, actions: &[], nested: &[] }];

static API: &[ObjectPart] = &[
    ObjectPart {
        title: "API keys",
        query: "publicApi:listKeys",
        args: no_args,
        actions: &[],
        nested: &[("keys", Action {
            label: "Revoke",
            when: |k| k.get("revokedAt").map_or(true, Value::is_null),
            perms: &[],
            danger: true,
            run: Run::Call { kind: "mutation", path: "publicApi:revokeKey", args: |k| json!({ "keyId": id(k) }), confirm: "Revoke this API key? Anything using it stops working." },
        })],
    },
    ObjectPart {
        title: "Webhooks",
        query: "publicApi:listWebhooks",
        args: no_args,
        actions: &[],
        nested: &[("endpoints", call("Send test", "publicApi:sendTest", |w| json!({ "endpointId": id(w) })))],
    },
    ObjectPart { title: "SCIM tokens", query: "scim:listTokens", args: no_args, actions: &[], nested: &[] },
];

static AUDIT: &[ObjectPart] = &[ObjectPart { title: "Audit log", query: "reporting:listAudit", args: no_args, actions: &[], nested: &[] }];

static OWNER_RECOVERY: &[ObjectPart] = &[ObjectPart { title: "Owner recovery", query: "ownerRecovery:getStatus", args: no_args, actions: &[], nested: &[] }];

static FEATURE_REQUESTS: &[ObjectPart] = &[ObjectPart {
    title: "Feature requests",
    query: "featureRequests:listForCompany",
    args: no_args,
    actions: &[form("Request a feature", &FEATURE_REQUEST)],
    nested: &[("popular", Action { when: |r| !bool_at(r, "votedByUs"), ..call("Upvote", "featureRequests:upvote", |r| json!({ "requestId": id(r) })) })],
}];

const fn section(key: &'static str, label: &'static str, group: Group, perms: &'static [&'static str], feature: Option<&'static str>, page: Page) -> Section {
    Section { key, label, group, perms, feature, sso_only: false, page }
}

const CATALOG_READ: &[&str] = &["assets.read", "inventory.read"];
const ADMIN: &[&str] = &["admin.access"];

pub static SECTIONS: &[Section] = &[
    section("dashboard", "Dashboard", Group::Overview, &[], None, Page::Dashboard),
    section("inbox", "Inbox", Group::Overview, &["notifications.read"], None, Page::Inbox),
    section("scan", "Scan", Group::Overview, CATALOG_READ, None, Page::Scan),
    section("assets", "Assets", Group::Catalog, &["assets.read"], None, Page::List(&ASSETS)),
    section("inventory", "Inventory", Group::Catalog, &["inventory.read"], Some("inventory"), Page::List(&STOCK)),
    section("invoices", "Invoices", Group::Catalog, CATALOG_READ, Some("invoices"), Page::List(&INVOICES)),
    section("licenses", "Licenses", Group::Catalog, &["assets.read"], Some("licenses"), Page::List(&LICENSES)),
    section("contracts", "Contracts", Group::Catalog, &["assets.read"], Some("contracts"), Page::List(&CONTRACTS)),
    section("repairs", "Repairs", Group::Catalog, &["assets.read"], Some("maintenance"), Page::Object(REPAIRS)),
    section("locations", "Locations", Group::Catalog, CATALOG_READ, None, Page::List(&LOCATIONS_LIST)),
    section("categories", "Categories", Group::Catalog, CATALOG_READ, None, Page::List(&CATEGORIES_LIST)),
    section("projects", "Projects", Group::Work, &["projects.read"], Some("projects"), Page::List(&PROJECTS_LIST)),
    section("mileage", "Mileage", Group::Work, &[], Some("mileage"), Page::List(&MILEAGE)),
    section("time", "Time", Group::Work, &[], Some("timeLog"), Page::List(&TIME)),
    section("vehicles", "Vehicles", Group::Work, &[], Some("vehicles"), Page::List(&VEHICLES_LIST)),
    section("approvals", "Approvals", Group::Work, &["timesheets.approve"], Some("approvals"), Page::Object(APPROVALS)),
    section("discovery", "Discovery", Group::Operations, &["discovery.read"], Some("discovery"), Page::List(&DISCOVERY)),
    section("people", "People", Group::Operations, &["people.read"], None, Page::List(&PEOPLE)),
    section("directory", "Directory", Group::Operations, &["people.read"], None, Page::List(&DIRECTORY)),
    section("receipts", "Receipts", Group::Operations, &["acknowledgments.respond"], Some("receipts"), Page::List(&RECEIPTS)),
    section("lifecycle", "Onboarding", Group::Operations, &["people.read"], Some("lifecycle"), Page::List(&LIFECYCLE)),
    section("loaners", "Loaners", Group::Operations, &[], Some("loaners"), Page::List(&LOANERS)),
    section("support", "Support", Group::Operations, &["support.read"], Some("support"), Page::Object(SUPPORT)),
    section("reports", "Reports", Group::Operations, &["reports.read"], Some("reports"), Page::Reports),
    section("budgets", "Budgets", Group::Operations, &["reports.read"], Some("reports"), Page::Object(BUDGETS)),
    section("exports", "Exports", Group::Operations, &["assets.read", "inventory.read", "support.read"], Some("exports"), Page::List(&EXPORTS)),
    section("imports", "Import", Group::Operations, &["assets.write", "inventory.write"], Some("imports"), Page::Imports),
    section("bugReports", "Bug reports", Group::Operations, &[], None, Page::List(&BUG_REPORTS)),
    section("users", "Users", Group::Admin, ADMIN, None, Page::List(&USERS_LIST)),
    Section { sso_only: true, ..section("groups", "Groups", Group::Admin, ADMIN, None, Page::Object(GROUPS)) },
    Section { sso_only: true, ..section("entra", "Entra", Group::Admin, ADMIN, None, Page::Object(ENTRA)) },
    section("integrations", "Integrations", Group::Admin, ADMIN, None, Page::Object(INTEGRATIONS)),
    section("alerts", "Alerts", Group::Admin, ADMIN, None, Page::Object(ALERTS)),
    section("features", "Features", Group::Admin, ADMIN, None, Page::Object(FEATURES)),
    section("billing", "Billing", Group::Admin, ADMIN, None, Page::Object(BILLING)),
    section("finance", "Finance", Group::Admin, ADMIN, None, Page::Object(FINANCE)),
    section("ai", "AI", Group::Admin, ADMIN, None, Page::Object(AI)),
    section("api", "API and webhooks", Group::Admin, ADMIN, Some("api"), Page::Object(API)),
    section("audit", "Audit", Group::Admin, ADMIN, None, Page::Object(AUDIT)),
    section("branding", "Branding", Group::Admin, ADMIN, None, Page::Branding),
    section("ownerRecovery", "Owner recovery", Group::Admin, ADMIN, None, Page::Object(OWNER_RECOVERY)),
    section("featureRequests", "Feature requests", Group::Admin, ADMIN, None, Page::Object(FEATURE_REQUESTS)),
    section("account", "Account", Group::Admin, &[], None, Page::Account),
];

pub fn index_of(key: &str) -> Option<usize> {
    SECTIONS.iter().position(|s| s.key == key)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn section_keys_are_unique_and_go_targets_exist() {
        let mut keys: Vec<_> = SECTIONS.iter().map(|s| s.key).collect();
        keys.sort();
        keys.dedup();
        assert_eq!(keys.len(), SECTIONS.len());
        assert!(index_of("assets").is_some());
    }

    #[test]
    fn asset_form_builds_create_args() {
        let mut values = Values::default();
        values.text.insert("assetTag", "LT-9".into());
        values.text.insert("name", "Laptop".into());
        values.text.insert("serial", "SN1".into());
        values.text.insert("purchaseCost", "1,299.50".into());
        values.picked.insert("categoryId", json!({ "id": "cat1" }));
        values.picked.insert("status", json!("in_stock"));
        values.picked.insert("condition", json!("new"));
        let args = (ASSET_CREATE.build)(&json!({}), &values).unwrap();
        assert_eq!(args["purchaseCostMinor"], json!(129950.0));
        assert_eq!(args["serials"][0]["serialRaw"], "SN1");
        assert!(args.get("assetId").is_none());
        assert!(args.get("locationId").is_none());
    }
}

/// Runs every section's queries against the dev deployment as the shared demo
/// Manager: `NIDUS_LIVE=1 cargo test live -- --nocapture`. Admin pages need an
/// admin and report "not allowed" for the demo user, which is expected.
#[cfg(test)]
mod live {
    use super::*;
    use crate::backend::{self, Client, Env};

    #[test]
    fn live_sections_load_against_dev() {
        if std::env::var("NIDUS_LIVE").is_err() {
            return;
        }
        let client = Client::new(backend::sign_in_demo(Env::Development).expect("demo sign-in"));
        let mut failures = Vec::new();
        for section in SECTIONS {
            match &section.page {
                Page::List(spec) => match client.query(spec.query, (spec.args)("")) {
                    Ok(value) => {
                        let rows = value.pointer(spec.rows).and_then(Value::as_array).cloned();
                        let Some(rows) = rows else {
                            failures.push(format!("{}: no rows at {}", section.key, spec.rows));
                            continue;
                        };
                        println!("{:<16} {:>4} rows", section.key, rows.len());
                        if let (Open::Detail { query, arg, id, .. }, Some(first)) = (&spec.open, rows.first()) {
                            let id = str_at(first, id).unwrap_or_default();
                            if let Err(e) = client.query(query, json!({ *arg: id })) {
                                failures.push(format!("{} detail: {}", section.key, e.message));
                            }
                        }
                    }
                    Err(e) => println!("{:<16} error: {}", section.key, e.message),
                },
                Page::Object(parts) => {
                    for part in *parts {
                        match client.query(part.query, (part.args)()) {
                            Ok(_) => println!("{:<16} ok ({})", section.key, part.query),
                            Err(e) => println!("{:<16} error ({}): {}", section.key, part.query, e.message),
                        }
                    }
                }
                _ => {}
            }
        }
        for lookup in [&CATEGORIES, &LOCATIONS, &RECIPIENTS, &PROJECTS, &VEHICLES] {
            let value = client.query(lookup.query, (lookup.args)("a")).expect(lookup.query);
            assert!(value.pointer(lookup.rows).is_some(), "lookup rows at {} for {}", lookup.rows, lookup.query);
        }
        assert!(failures.is_empty(), "{failures:#?}");

        // Writes (dev demo data, rebuilt nightly): an unchanged asset edit, and a time entry made then removed.
        let first = client.query("assets:listPage", (ASSETS.args)("")).unwrap()["page"][0].clone();
        let asset = client.query("assets:get", json!({ "assetId": first["id"] })).unwrap();
        let values = prefilled(&ASSET_EDIT, &asset);
        let args = (ASSET_EDIT.build)(&asset, &values).expect("asset edit args");
        client.call("mutation", "assets:update", args).expect("assets:update with unchanged values");

        let mut time = Values::default();
        time.text.insert("hours", "1.5".into());
        time.text.insert("notes", "desktop live test".into());
        let created = client.call("mutation", "timeEntries:create", (TIME_CREATE.build)(&json!({}), &time).unwrap()).expect("timeEntries:create");
        println!("time entry created: {created}");
        let entries = client.query("timeEntries:list", json!({})).unwrap();
        let mine = entries["entries"].as_array().unwrap().iter().find(|e| str_at(e, "notes").as_deref() == Some("desktop live test")).cloned().expect("new entry listed");
        client.call("mutation", "timeEntries:remove", json!({ "entryId": mine["id"] })).expect("timeEntries:remove");
    }

    /// What the form view would hold after opening on `record` (text, choices, lookups by id).
    fn prefilled(spec: &FormSpec, record: &Value) -> Values {
        let mut values = Values::default();
        for field in spec.fields {
            let Some(path) = field.prefill else { continue };
            let value = get(record, path);
            match &field.kind {
                FieldKind::Choice(_) => {
                    if let Some(code) = value.as_str() {
                        values.picked.insert(field.key, json!(code));
                    }
                }
                FieldKind::Lookup(lookup) => {
                    if let Some(id) = value.as_str() {
                        values.picked.insert(field.key, json!({ lookup.id: id }));
                    }
                }
                FieldKind::Money => {
                    if let Some(n) = value.as_f64() {
                        values.text.insert(field.key, format!("{:.2}", n / 100.));
                    }
                }
                FieldKind::Day => {
                    if let Some(ms) = value.as_f64() {
                        let day = chrono::DateTime::from_timestamp_millis(ms as i64).unwrap().format("%Y-%m-%d").to_string();
                        values.text.insert(field.key, day);
                    }
                }
                _ => {
                    if let Some(text) = value.as_str() {
                        values.text.insert(field.key, text.to_string());
                    }
                }
            }
        }
        values
    }
}
