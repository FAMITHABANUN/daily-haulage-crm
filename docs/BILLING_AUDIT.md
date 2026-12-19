# Quote and invoice: audit against a billing desk

Reviewed from the code. The bodies of the original database functions (`admin_send_quote`, the delivery/subscription invoice creation) were not in the repo, so their internals are unverified.

## What existed
| Need | Before |
|---|---|
| Quotation | One number typed by admin. No quotation number, lines, validity, GST breakdown, terms or printable document. Revising after a rejection was impossible. |
| Invoice | Row with `amount`, `gst_amount`, `total`, status. No invoice number, due date, payment details, GSTIN, tax split or printable document. |
| Payment | Admin could only press "Mark paid". No mode, reference or date. |
| GST | 18% hard-coded in the browser for plan previews. No CGST/SGST vs IGST, no GSTIN, no SAC, no place of supply. |
| Client billing details | None (name only). |
| Reports | None for receivables. |

## What the Billing desk now does
- **Quotation:** numbered `DH/QT/26-27/0001` (gap-free per financial year), line items, configurable GST rate, validity, terms, notes; revisions supersede the earlier version; printable. Totals are computed in the database, not trusted from the browser.
- **GST:** CGST+SGST when company and client are in the same state, IGST otherwise; client GSTIN (format-checked), state and billing address; company GSTIN, PAN, bank, UPI, SAC (default 996511).
- **Invoice:** numbered `DH/26-27/0001` automatically (database trigger, so it works whichever function creates the invoice); due date from payment terms; printable "Tax invoice" with amount in words, bank details, terms, PAID stamp.
- **Payment:** mode (UPI, bank transfer, cheque, cash), reference/UTR, date; cannot be in the future; cannot be recorded twice.
- **Overview:** awaiting quotation, quotes sent, invoiced/collected this month, outstanding, overdue, ageing buckets, outstanding by client.
- **One path:** the admin dashboard no longer has a separate "type a number" quote; it links to the Billing desk.

## Assumptions to confirm (they affect real invoices)
1. **GST rate and treatment** (forward vs reverse charge, 5% / 12% / 18%) for each service type. The default is 18% and is editable per quotation and in settings. Confirm with your tax advisor.
2. **`requests.quote_amount` is pre-GST.** The quote sets it to the subtotal, matching invoices that keep `amount` and `gst_amount` separately.
3. **Invoice creation** (on delivery / subscription activation) is unchanged. If it computes GST differently from the accepted quotation, invoice and quote will not match. Compare one real example.
4. **Status names:** `Quotation Sent`, `Accepted`, `Cancelled`, anything containing `Reject`, and invoice `Paid`.
5. **Billing desk access** = admin, manager, ops. If your desk is a separate team, add a `billing` role (one line in `is_billing()` and the role list).

## Not built (decide whether you need them)
- Credit notes / debit notes and invoice cancellation.
- Manual invoices not tied to a request or subscription.
- E-invoicing (IRN/QR) and e-way bill generation.
- TDS tracking, partial payments, payment reminders by email/WhatsApp.
- Partner (vehicle owner) payout statements beyond the existing rental records.

## Tell me how your desk actually works
If your desk differs (approval before sending quotes, advance payments, per-trip vs monthly consolidated invoices, different numbering), send the process and I will adapt the builder and documents.


---
## Update: your existing billing desk is now inside the Billing page
Source reviewed: `Daily_Haulage_Billing_Desk.html` (a browser-only tool; nothing was saved). Mapping:

| Billing desk tab | Now in | Change |
|---|---|---|
| Invoice | Invoices and Payments | Saved, sequential per financial year (`DH/26-27/0001`, within the 16-character GST limit), GST rounded so CGST + SGST always equal the GST total, SAC code and place of supply, tax type from the client's state, advance and part payments with balance due, Proforma printed from a quotation (does not use up tax-invoice numbers) |
| Rate sheet | Customer Rate Sheets | Saved with a sheet number (`DH/RS/26-27/0001`), printable |
| Rate calculator | Rate Calculator | Same rules: 50 km minimum trip (round trip doubles it), minimum freight, tolls, loading, waiting hours, other charges, standard services, GST. Moves into a real quotation |
| Rate card | Rate Card and Charges | One saved rate card for all 45 vehicle types and the standard charges; the calculator and quotation builder read it |
| Rental rate card | Partner Rental Rates | Staff-only rates, with and without driver, average monthly km |

**Margin (vehicle owner's rate): staff only.** It is typed in the calculator or quotation builder, stored in `quote_costs`, which only admin/manager/ops can read, and shown only on billing-desk screens. It is never printed, never sent in a quotation, never loaded by client or partner pages (tests check this). Partner rental rates and rate sheets are also staff-only.

**Still to do by you:** enter rates for the market (MK) vehicle types you quote; fill company GSTIN, address, bank and UPI under Company settings; retire the old HTML tool once your rates are entered.
