# Page map: who sees what

## Roles
| Role | Purpose | Home page |
|---|---|---|
| Admin | Everything, creates logins, company settings | `index.html` (CRM) + links to all dashboards |
| Manager | Oversees all sales activity, reporting lines, billing | `manager.html` |
| Team Lead | Runs a team of tele callers | `teamlead.html` |
| Tele Caller | Calls, leads, follow-ups, daily log | `telecaller.html` |
| Intern | Same as Tele Caller | `telecaller.html` |
| Operations (ops) | Requests, fleet, subscriptions, billing | `admin.html`, `billing.html` |
| Client | Requests quotes, accepts, tracks, pays | `client.html` |
| Fleet Partner | Vehicles, trips, GPS, rentals | `partner.html` |

`employee` has been removed. Existing employees become Tele Callers when migration 0002 runs.

## Pages
| File | Status | Sections |
|---|---|---|
| `index.html` | updated | Sign in; Admin CRM: Dashboard, Leads, Team (create users, reporting line), Tasks, Daily log, link to Logistics dashboard. Everyone else is redirected to their own page. |
| `manager.html` | NEW | Overview, Leads (all, reassign, export), Team (reporting lines + performance), Tasks (assign anyone), Daily Log (all), Logistics Snapshot (read-only), My Profile. Link: Billing desk |
| `teamlead.html` | NEW | Overview (team), Leads (own + team), Team (performance), Tasks (assign to team), Daily Log (team), My Profile |
| `telecaller.html` | NEW | Overview (today's follow-ups), Leads (own), Tasks (own, update status), Daily Log (own), My Profile |
| `billing.html` | NEW | Billing Overview (ageing, collected, outstanding), Quotations (builder with vehicle, distance, 50 km rule, standard charges, private margin; print + proforma), Rate Calculator, Rate Card and Charges (45 vehicle types), Customer Rate Sheets, Partner Rental Rates, Invoices and Payments (part payments, print), Client Billing Details (GSTIN, state, address), Company Settings (admin only), My Profile |
| `admin.html` | updated | Overview, Requests (now sends you to the Billing desk to quote), Fleet verification (view documents), Subscriptions (view proofs), Billing and Rentals, Support. Link: Billing desk |
| `client.html` | updated | Overview, Request a Quote, My Requests (Quotation PDF), Subscription, Invoices (Print) |
| `partner.html` | updated | Overview, Vehicles, Trips, Rentals |

## Data scope (enforced by database policies, migration 0002)
| Data | Admin / Manager | Team Lead | Tele Caller / Intern | Ops | Client | Partner |
|---|---|---|---|---|---|---|
| Leads | all (edit, delete) | own + team | own | none | none | none |
| Tasks | all (assign, delete) | own + team (assign) | own (update status) | none | none | none |
| Daily logs | all | own + team | own | none | none | none |
| Staff names (directory) | yes | yes | yes | no | no | no |
| Quotations | all | none | none | all | own | none |
| Invoices | all | none | none | all | own | none |
| Company settings | read (admin edits) | none | none | read | read | none |
| Client billing details | edit | none | none | edit | own | none |

## Navigation
- Admin: CRM sidebar > "Logistics dashboard"; Admin dashboard sidebar > "Billing desk"; Billing sidebar > Operations / Manager dashboards.
- Opening a page that is not yours sends you to your own dashboard (you are not signed out).

## Staff-only billing data (never visible to clients or partners)
| Data | Who can read it |
|---|---|
| Vehicle owner's rate and margin (`quote_costs`) | admin, manager, ops |
| Partner rental rates (`category_rental_rates`) | admin, manager, ops |
| Customer rate sheets (`rate_sheets`) | admin, manager, ops |
| Rate per km and standard charges (the public rate card) | everyone signed in |
