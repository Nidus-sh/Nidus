# Nidus

Multi-tenant IT asset and inventory management, built by IT, for IT. Live at [nidus.sh](https://nidus.sh).

Nidus tracks tagged devices and quantity-based stock in one place. Each company runs on its own subdomain (such as `acme.nidus.sh`) with isolated data, branding, and Microsoft Entra ID single sign-on. Web, mobile, and desktop clients all share one backend.

## Goals

- **One source of truth for IT hardware and stock.** Replace scattered spreadsheets, MDM exports, and disconnected closet counts with a single record of every device, consumable, location, and holder.
- **Built for day-to-day IT work.** Cover the full hardware lifecycle: reading invoices, pulling new assets from inventory, printing and scanning QR labels, collecting signed staff receipts, tracking repairs and loaners, and reconciling counts offline.
- **Native where it matters.** Keep web, mobile (iPhone, iPad, Android), and desktop (macOS, Windows, Linux) in feature parity while using native capabilities like camera scanning, Dymo label printing, GPS trip tracking, and on-device invoice reading.
- **Modular without bloat.** Keep core asset and inventory tracking fast and focused. Optional modules—such as projects, licenses, contracts, maintenance, loaners, lifecycle checklists, and mileage/time tracking—stay off until a company turns them on.
- **Isolated and secure by default.** Enforce strict tenant boundaries, deny-by-default role-based access mapped from Entra ID groups, per-company encrypted integration secrets, and a full audit log.

## What Nidus Covers

- **Assets & Inventory**: Tagged devices, quantity-based stock, custody history, ownership and lease tracking, QR/barcode scanning, offline inventory counts, and label printing.
- **People & Device Discovery**: Entra ID directory sync, SCIM v2 provisioning, and device discovery from Intune, Jamf, Kandji, and Google Workspace.
- **Finance & Reporting**: Invoice import (on-device via Apple Intelligence or with a company's own AI key), depreciation, cost center budgets, CSV/XLSX exports, scheduled reports, and month-end reports.
- **IT Operations**: Signed staff receipts, maintenance and disposal records, loaner equipment, software licenses, contracts and renewal alerts, onboarding/offboarding checklists, projects, and mileage/time approvals.
- **Platform & Security**: White-label subdomains, Entra ID SSO, deny-by-default RBAC, per-company sealed secrets, public API and webhooks, and a platform operator console.

## Project Structure

```text
apps/web            Web application on TanStack Start and Cloudflare Workers
apps/mobile         Phone and tablet app (Expo: iOS, iPadOS, Android)
apps/desktop        Desktop app (Electron: macOS, Windows, Linux)
packages/convex     Shared backend, auth, permissions, integrations, and R2 file storage
packages/shared     Shared domain logic, roles, permissions, and validation
```

## License

Nidus is licensed under the **Business Source License 1.1 (`BUSL-1.1`)** — see [LICENSE](LICENSE) for full terms.

- You may copy, modify, create derivative works, redistribute, and make **non-production** use of the code.
- Any **production or commercial use** requires a separate commercial license (contact `hello@nidus.sh`).
- Each version converts to the **Apache License, Version 2.0** four years after its release date (see the Change Date in [LICENSE](LICENSE)).
