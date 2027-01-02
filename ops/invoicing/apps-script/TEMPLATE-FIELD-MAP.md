# PostGrid Invoice Template Field Map

This is the contract between the PostGrid visual template and the Zoho invoice
mapping in `Code.gs`. A real, redacted Zoho sample must be reviewed before this
map is treated as final.

| Template field | Source | Notes |
| --- | --- | --- |
| `{{invoice_number}}` | Zoho `invoice_number` | Required |
| `{{assessment_period}}` | Derived from invoice year | `Jan 1 – Dec 31` |
| `{{customer_name}}` | Zoho `customer_name` | Required |
| `{{primary_homeowner_name}}` | Zoho custom field `Primary Homeowner`; falls back to `customer_name` | Confirm exact custom-field label |
| `{{secondary_homeowner_name}}` | Zoho custom field `Secondary Homeowner` | May be blank |
| `{{household_name}}` | Primary and secondary homeowner names formatted for the household | If the last names match, compress to `First and First Last`; otherwise retain both full names |
| `{{payment_email}}` | Script Property `PAYMENT_EMAIL` | Defaults to treasurer@westminsterhoa.com |
| `{{assessment_year}}` | Derived from the Zoho invoice date |
| `{{notice_date}}` | Script Property `NOTICE_DATE` |
| `{{approval_date}}` | Script Property `BOARD_APPROVAL_DATE` |
| `{{declaration_reference}}` | Script Property `DECLARATION_REFERENCE` |
| `{{budget_summary}}` | Script Property `BUDGET_SUMMARY` |
| `{{late_fee_terms}}` | Script Property `LATE_FEE_TERMS` |
| `{{officer_name}}` | Script Property `OFFICER_NAME` |
| `{{officer_title}}` | Script Property `OFFICER_TITLE` |
| `{{property_address}}` | `billing_address.address` | Required for mail |
| `{{city_state_zip}}` | Billing address components | Required for mail |
| `{{lot_number}}` | Zoho customer custom field `LOT` (or configured `LOT_NUMBER_FIELD`), then invoice field fallback | Customer field is authoritative |
| `{{due_date}}` | Zoho `due_date` | Required |
| `{{prior_year_rate}}` | Script Property `PRIOR_YEAR_ASSESSMENT_AMOUNT` | Confirm annual value |
| `{{adjustment}}` | Calculated: current total minus prior-year rate | Confirm expected sign/display |
| `{{adjustment_percentage}}` | Calculated percentage change | Confirm display format |
| `{{annual_assessment}}` | Zoho `total` | Confirm this equals current dues |
| `{{prior_balance}}` | Calculated from Zoho balance fields | Confirm schema after sample export |
| `{{amount_due}}` | Zoho `balance` or total | Confirm whether prior balance belongs here |
| `{{invoice_url}}` | Zoho `invoice_url` | Optional for email/payment CTA |
| `{{line_items_html}}` | Rendered from Zoho `line_items` | HTML is generated and escaped |

## Mockup corrections required before PostGrid publication

1. Replace literal `$[Prior Year Rate]`, `$[Difference]`, and `[X]%` with the
   corresponding variables above.
2. Confirm the HOA return address shown in the supplied document is the approved
   PostGrid sender address.
3. Confirm that each Zoho customer record has a populated `LOT` custom field.
4. Confirm whether `amount_due` must include prior balance/late fees or only the
   current assessment.
5. Confirm the check-payment and Zelle instructions, including whether Zelle is
   intended to remain visible on the mailed invoice.
6. Keep the #10 envelope window clear; only the script address overlay and
   PostGrid address placement may use that area.
7. Keep each homeowner in a separate Zoho field. Do not split or rewrite names
   programmatically; the two display variables support shared surnames and
   distinct surnames without guessing.
8. Keep Zoho recurring profiles set to create drafts without sending Zoho's
   own email/template. Apps Script detects those drafts by annual billing date;
   this pipeline owns outbound email and physical mail.
9. Preserve the mockup typography: use Arial/Helvetica for the invoice body and
   Courier New for the HOA/recipient mailing blocks, invoice number, period and
   property metadata, and detachable-stub addresses. PDF rendering must retain
   explicit font-family fallbacks rather than substituting a proportional body
   font for monospaced mailing data.
10. PostGrid's letter API currently exposes address placement but no font
    option for its server-stamped return/recipient addresses. Its
    `addressPlacement: top_first_page` block therefore cannot be configured as
    Courier through the API. Before production, confirm PostGrid's stamped
    address typography in the test PDF; if it is not Courier, ask PostGrid
    support for an organization-level font setting or an approved custom
    address-rendering approach rather than placing a second address under the
    reserved region.

## Hidden Zoho customer/CRM evidence fields

Create these as internal/hidden customer custom fields before the annual run:

- `Last PostGrid Letter ID`
- `Last PostGrid Mail Status`
- `Last PostGrid Updated At`
- `Last PostGrid Send Date`
- `Last PostGrid IMB Status`

Do not place these fields on the resident-facing invoice. They are the durable
audit trail for PostGrid acceptance and later mail-stream evidence on the
CRM-synced customer record.
