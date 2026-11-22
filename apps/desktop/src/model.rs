//! The shapes the section catalog (`sections.rs`) and forms (`forms.rs`) are
//! declared with. Pages, lists, record pages, actions and forms are data, so
//! each Mac section is one entry instead of a hand-built view.

use serde_json::Value;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Group {
    Overview,
    Catalog,
    Work,
    Operations,
    Admin,
}

impl Group {
    pub fn label(self) -> &'static str {
        match self {
            Group::Overview => "Overview",
            Group::Catalog => "Catalog",
            Group::Work => "Projects & field",
            Group::Operations => "Operations",
            Group::Admin => "Administration",
        }
    }
}

pub struct Section {
    pub key: &'static str,
    pub label: &'static str,
    pub group: Group,
    /// Any one of these (`permission` / `anyPermission` in apps/web/src/lib/navigation.ts). Empty: everyone.
    pub perms: &'static [&'static str],
    /// Company module (#86) the section needs.
    pub feature: Option<&'static str>,
    /// Only for companies with Microsoft sign-in (the SSO add-on).
    pub sso_only: bool,
    pub page: Page,
}

pub enum Page {
    Dashboard,
    Inbox,
    Scan,
    Reports,
    Account,
    Imports,
    Branding,
    List(&'static ListSpec),
    /// One or more settings-style queries shown as fields and tables.
    Object(&'static [ObjectPart]),
}

pub struct ObjectPart {
    pub title: &'static str,
    pub query: &'static str,
    pub args: fn() -> Value,
    pub actions: &'static [Action],
    /// Row actions for an array inside the result: (array key, action).
    pub nested: &'static [(&'static str, Action)],
}

pub struct ListSpec {
    pub query: &'static str,
    /// Arguments for the list query; gets the search text when `server_search` is on.
    pub args: fn(&str) -> Value,
    /// JSON pointer to the rows in the result (`/page` when paginated).
    pub rows: &'static str,
    pub paginated: bool,
    pub server_search: bool,
    pub columns: &'static [Col],
    pub open: Open,
    pub create: Option<&'static FormSpec>,
    /// Extra buttons at the top of the list (not tied to a row).
    pub toolbar: &'static [Action],
}

pub struct Col {
    pub header: &'static str,
    /// A field of the row; `a.b` reaches into an object.
    pub key: &'static str,
    /// Fixed width in px; 0 shares the free space.
    pub width: f32,
    pub badge: bool,
}

pub enum Open {
    /// Rows open a record page loaded with `query({ arg: row[id] })`.
    Detail {
        query: &'static str,
        arg: &'static str,
        id: &'static str,
        actions: &'static [Action],
        nested: &'static [(&'static str, Action)],
    },
    /// Rows open a page built from the row itself.
    Inline { actions: &'static [Action] },
}

pub struct Action {
    pub label: &'static str,
    /// Shown only when this is true for the record.
    pub when: fn(&Value) -> bool,
    /// The person needs one of these.
    pub perms: &'static [&'static str],
    pub danger: bool,
    pub run: Run,
}

pub enum Run {
    /// `kind` is "mutation" or "action". A non-empty confirm asks first.
    Call { kind: &'static str, path: &'static str, args: fn(&Value) -> Value, confirm: &'static str },
    Form(&'static FormSpec),
    OpenUrl(fn(&Value) -> Option<String>),
    /// Opens another section's record page.
    Go { section: &'static str, id: fn(&Value) -> Option<String> },
}

pub fn always(_: &Value) -> bool {
    true
}

pub fn no_args() -> Value {
    serde_json::json!({})
}

pub struct FormSpec {
    pub title: &'static str,
    pub submit: &'static str,
    pub kind: &'static str,
    pub path: &'static str,
    pub fields: &'static [Field],
    /// Builds the call's arguments from the record the form opened on and what was typed.
    pub build: fn(&Value, &Values) -> Result<Value, String>,
    /// After a create: the result key holding the new id, and the section to open it in.
    pub open_created: Option<(&'static str, &'static str)>,
}

pub struct Field {
    pub key: &'static str,
    pub label: &'static str,
    pub kind: FieldKind,
    pub required: bool,
    /// Record field to start from (edit forms). For a lookup, the record field with the id.
    pub prefill: Option<&'static str>,
}

pub enum FieldKind {
    Text,
    Password,
    Number,
    /// Typed in major units ("12.99"); `Values::minor` turns it into cents.
    Money,
    /// YYYY-MM-DD.
    Day,
    Bool,
    Choice(&'static [(&'static str, &'static str)]),
    Lookup(&'static Lookup),
}

pub struct Lookup {
    pub query: &'static str,
    pub args: fn(&str) -> Value,
    pub rows: &'static str,
    pub id: &'static str,
    pub label: fn(&Value) -> String,
    /// Run the query again as the person types (people search) instead of filtering locally.
    pub server_search: bool,
}

/// What was typed into a form.
#[derive(Default, Clone)]
pub struct Values {
    pub text: std::collections::HashMap<&'static str, String>,
    pub flags: std::collections::HashMap<&'static str, bool>,
    pub picked: std::collections::HashMap<&'static str, Value>,
}

impl Values {
    pub fn text(&self, key: &str) -> Option<String> {
        self.text.get(key).map(|t| t.trim().to_string()).filter(|t| !t.is_empty())
    }

    pub fn req(&self, key: &str, label: &str) -> Result<String, String> {
        self.text(key).ok_or_else(|| format!("{label} is required."))
    }

    pub fn number(&self, key: &str) -> Result<Option<f64>, String> {
        match self.text(key) {
            None => Ok(None),
            Some(t) => t.replace(',', "").parse::<f64>().map(Some).map_err(|_| format!("“{t}” is not a number.")),
        }
    }

    pub fn minor(&self, key: &str) -> Result<Option<f64>, String> {
        Ok(self.number(key)?.map(|n| (n * 100.).round()))
    }

    pub fn day(&self, key: &str) -> Result<Option<String>, String> {
        match self.text(key) {
            None => Ok(None),
            Some(t) => chrono::NaiveDate::parse_from_str(&t, "%Y-%m-%d")
                .map(|_| Some(t.clone()))
                .map_err(|_| format!("Use YYYY-MM-DD for dates (“{t}”).")),
        }
    }

    /// A day typed as YYYY-MM-DD, as epoch milliseconds (UTC midnight).
    pub fn day_ms(&self, key: &str) -> Result<Option<f64>, String> {
        Ok(self.day(key)?.and_then(|d| {
            chrono::NaiveDate::parse_from_str(&d, "%Y-%m-%d")
                .ok()
                .and_then(|d| d.and_hms_opt(0, 0, 0))
                .map(|d| d.and_utc().timestamp_millis() as f64)
        }))
    }

    pub fn flag(&self, key: &str) -> bool {
        self.flags.get(key).copied().unwrap_or(false)
    }

    pub fn choice(&self, key: &str) -> Option<String> {
        self.picked.get(key).and_then(Value::as_str).map(str::to_owned)
    }

    pub fn pick(&self, key: &str) -> Option<&Value> {
        self.picked.get(key).filter(|v| !v.is_null())
    }

    /// The id of the picked lookup row.
    pub fn pick_id(&self, key: &str, id: &str) -> Option<String> {
        self.pick(key).and_then(|v| v.get(id)).and_then(Value::as_str).map(str::to_owned)
    }
}

/// `a.b` → `record["a"]["b"]`.
pub fn get<'a>(record: &'a Value, path: &str) -> &'a Value {
    let mut current = record;
    for part in path.split('.') {
        current = current.get(part).unwrap_or(&Value::Null);
    }
    current
}

pub fn str_at(record: &Value, path: &str) -> Option<String> {
    get(record, path).as_str().map(str::to_owned)
}

pub fn bool_at(record: &Value, path: &str) -> bool {
    get(record, path).as_bool().unwrap_or(false)
}

/// Inserts `value` when it is Some (Convex `v.optional`: omit, never null).
pub fn put(args: &mut Value, key: &str, value: Option<impl Into<Value>>) {
    if let (Some(value), Some(map)) = (value, args.as_object_mut()) {
        map.insert(key.to_string(), value.into());
    }
}

pub fn idempotency_key() -> String {
    let mut bytes = [0u8; 12];
    let _ = getrandom::fill(&mut bytes);
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}
