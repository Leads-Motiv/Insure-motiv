# Carelink acceptance and repeat opt-ins - 30 December 2026

## Acceptance contract

The RX handler on Disability Motiv, Insure Motiv and standalone RX, and the operator replay utility, now use the same acceptedCarelinkLeadId policy: HTTP 200 or 201, literal Boolean success=true, and a non-empty scalar lead.id. A positive safe integer ID is stringified; strings are trimmed. Missing/empty/object/zero IDs, success='true', false success, non-JSON, unrelated HTTP statuses and transport errors are not acceptance. Responses remain retained in buyer_delivery_response before classification. Existing dedup/claim behavior, consent, qualification, no automatic resend of uncertain deliveries and original evidence protections remain unchanged. No migration or billing change.

Actual Carelink evidence shows HTTP 200 can update/reuse an existing record and HTTP 201 can create one. The earlier 23 authorized resends returned 22 explicit successful 200 responses and one successful 201 response; all are already reconciled delivered. Those 23 refer to 18 distinct Carelink lead IDs, not 23 new people.

## Other uncertain records

At 2026-12-30T15:50:55.754Z, only three records still have delivery_unknown/carelink_http_200, all on standalone rx-delivery: 058efae7-64a1-48dc-9492-aed7b3443680 (16 December), 1564371c-d68b-4e94-a5ea-30ab6a112a79 (22 December), 81bc659e-bc90-4fab-a55d-a903500db05c (23 December). None has a retained original response body. Zero additional records can therefore be definitively reclassified from response evidence. Each shares exact normalized phone/email contact evidence with a separately confirmed delivered record, but the uncertain attempt's own outcome/returned ID is not known. They were not resent and their status was not changed. Do not infer delivery from a 200 or a contact match alone. The 22 successful 200 responses in the earlier approved replay were already corrected; no further financial or delivery rewrite is needed from retained evidence at this snapshot.

## Repeat contact analysis

All RX intake from 2026-12-09T23:47:55.109852+00:00 through 2026-12-30T15:44:21.231807+00:00, excluding 14 tagged/obvious QA records. This is a dated warehouse snapshot, not real-time numbers. Phone normalized to ten US digits, email lowercased/trimmed. Exact phone OR email links form transitive groups. Shared details suggest a contact group, not independently verified identity. No fuzzy name matching or platform requests. Separate buyer-ID counting provides stronger evidence of Carelink record reuse; none of this proves invoiced/payable revenue.

| Population | Opt-in records | Linked contact groups | Repeat groups | Extra opt-ins beyond first |
|---|---:|---:|---:|---:|
| All real captured RX | 356 | 259 | 65 | 97 |
| Sent to Carelink at least once | 124 | 95 | 24 | 29 |
| Confirmed delivered | 116 | 92 | 19 | 24 |
| Disability Motiv captures | 343 | 259 | 57 | 84 |
| Disability Motiv sent | 121 | 95 | 21 | 26 |

Confirmed delivery records map to 94 distinct Carelink lead IDs: 22 extra accepted opt-in rows reuse an ID, across 17 repeated-ID groups. Contact-based linkage differs from buyer-ID grouping; do not conflate 92 contact groups with 94 platform records. There were 147 actual outbound attempts: 124 original attempts plus the 23 explicitly approved resends. Thus 29 repeats are repeated opt-in records, whereas 23 additional sends are operator-approved retries; do not describe all 52 extra calls beyond one per contact as consumer resubmissions.

Current intake idempotency is per property/submission_id, not phone/email: retrying the same form ID cannot double-send, but a fresh ID/new session or another RX property can create and send another opt-in for the same contact. No new cross-session/contact suppression is part of this acceptance fix. No duplicate records were deleted.

Of sent contacts, 71 groups submitted once, 20 twice, three three times and one four times. Of all captures, one contact group submitted nine times, but unqualified captures are included and are not all sent. Phone-only grouping gives 28 extra sent opt-ins, email-only gives 27, and the combined linkage gives 29. The subsequent repeat-reporting release adds a buyer-wide optional suppression switch, off by default; it does not change this dated analysis.

## Verification and release

Shared policy and actual-handler tests cover 200/201 acceptance, non-JSON/incomplete/false responses, retained full body and repeated request send-once behavior. Operator replay retains original consent and skips previously delivered or ambiguous records. This change was reviewed on fix/carelink-200-acceptance, merged to main and verified READY in production on 30 December 2026.


## Subsequent repeat-reporting release - 30 December 2026

Migration 085 adds private buyer_contact_send metadata and buyer_delivery_policy (default suppress_repeat_contacts=false). The handler now calls prepare_rx_optin_delivery before dispatch, recording is_repeat and previous_sent_at across all RX properties. Repeats continue sending. Legacy claim_rx_optin delegates to the same implementation for replay. New dash_buyer_delivery separates delivered submissions, unique exact-linked contacts and distinct buyer IDs, excluding QA. Historical timestamp estimates remain labelled; no billing inference. SQL fixture and handler tests passed; production release verification is recorded centrally in docs/BUYER-REPEAT-REPORTING.md and docs/SYSTEM.md in the Command Center repo. No automatic resend or new consumer test submission.
