# RX intake and qualification

10 December 2026. Merged to main and deployed. Migration 080 is applied. Existing Production credentials remain unchanged; none copied to preview.

This release adds the medication count and mixed carrier dropdown to this app's RX form(s). Valid contact/consent opt-ins are stored first. Count >=6 plus an offered non-excluded carrier is required before Carelink; Other qualifies. Below-minimum, excluded, missing or malformed new answers remain stored with status unqualified, never sent. Existing contact, consent, TrustedForm, origin, idempotency and unknown-delivery protections remain. No changes to the host's main campaign delivery path.

Both answers and computed qualification reasons/version enter the protected payload and hash. No health answers in logs. Form confirmation stays the same across outcomes; it does not promise enrollment or a callback for an unqualified record. Carelink mapping adds medication_count and insurance_carrier. Only HTTP 201 + success=true + lead.id means delivered, not a sale.

Command Center migration 080_rx_optin_qualification.sql was applied before application deployment. It adds unqualified status and independently guards capture/claims. Only pristine pending unqualified backlog is reclassified; original evidence, delivered receipts, rejected QA and ambiguous states are preserved. The shared replay utility must use the updated qualification policy and both fields. Do not blindly replay or reset unqualified rows.

Tests: node --test test/rx-intake.test.cjs test/rx-form-qualification.test.cjs. Local browser verification used actual handlers with draft 080 in isolated PostgreSQL and mocked Carelink; that rehearsal made no production submissions. All five live forms require both new answers. One qualifying and one non-qualifying fictitious opt-in per site passed after deployment: delivered once with Carelink receipt versus unqualified with zero buyer attempts. All six QA rows flagged to prevent replay. See Command Center docs/RX-QUALIFICATION-REVIEW.md for exact rules, Node checks, SQL/browser evidence and release order.
