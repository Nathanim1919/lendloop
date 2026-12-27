# Decisions and trade-offs

What I chose, what I rejected, and what it costs.

## 1. Convex is the security boundary
**Chose:** check permissions in every Convex function, through shared wrappers. Lint blocks the unprotected builders.
**Rejected:** relying on hidden buttons or Next.js route protection, because anyone can call the backend directly.
**Cost:** more checks to write and test.

## 2. Roles live in Convex, not Clerk
**Chose:** Clerk proves who you are; Convex decides what you can do.
**Rejected:** roles in Clerk metadata, because a role change could wait for a token refresh.
**Cost:** a users table to keep in step with Clerk.

## 3. A request and a loan are one record
**Chose:** one `loans` table with a status.
**Rejected:** separate request and loan tables that need syncing.
**Cost:** some fields are empty at some stages.

## 4. Overdue is calculated, not stored
**Chose:** approved, and the end date has passed.
**Rejected:** an overdue flag, which is wrong whenever the job that updates it fails.
**Cost:** each check needs today's date in the right timezone.

## 5. Approval prevents double-booking
**Chose:** check for overlaps and approve in one transaction, then decline overlapping requests.
**Rejected:** checking only in the UI, where two approvals can race.
**Cost:** automatic declines may surprise someone, so they are told by email.

## 6. Save the notification with the loan change
**Chose:** the outbox pattern.
**Rejected:** calling n8n right after saving, because a failure there loses the message.
**Cost:** an extra table that keeps growing. Production needs a cleanup job.

## 7. n8n claims a message before sending
**Chose:** one execution wins the claim; the others stop.
**Rejected:** trusting that each webhook arrives once. If a response is lost, the retry sends a duplicate.
**Cost:** one extra request per message.

## 8. Prefer a missed email over a duplicate
**Chose:** if n8n crashes between sending and reporting, mark it unconfirmed and do not resend automatically. An admin can. For medical alerts the opposite choice could be right.
**Rejected:** claiming "exactly once", which email cannot offer.
**Cost:** a rare message may need a manual resend.

## 9. The webhook carries no personal data
**Chose:** send an event ID and type; n8n fetches details with a signed claim.
**Rejected:** sending names and emails in the webhook, which spreads them into more logs.
**Cost:** n8n depends on Convex being reachable.

## 10. Sign both directions, with separate secrets
**Chose:** HMAC over the timestamp, method, path and raw body.
**Rejected:** a shared token in a header, which doesn't detect a changed body.
**Cost:** the raw body must be preserved exactly.

## 11. Detect the job that never ran
**Chose:** Convex checks that the daily reminder job checked in.
**Rejected:** relying only on n8n's error workflow, which cannot run if n8n is down.
**Cost:** one more scheduled check.

## 12. Email through Mailpit
**Chose:** real email flow with a local test inbox.
**Rejected:** Discord, where one shared channel exposes private loans.
**Cost:** production needs a real email provider.

## 13. Email comes from the signed Clerk token
**Chose:** add email and name as claims in the Clerk session token.
**Rejected:** letting the browser send the email, because a user could send someone else's.
**Cost:** one manual Clerk setting that every new environment needs.
**What surprised me:** sign-in worked but the email was missing, because Clerk leaves it out by default. I checked early, before notifications depended on it.

## 14. Convex validators, not Zod, for the database
**Chose:** Convex's `v` for tables, arguments and return values, plus one small function for text lengths.
**Rejected:** Zod for the schema. Convex tables only accept `v`, so Zod would be a second description of the same data to keep in step.
**Cost:** `v` checks types, not rules like "2 to 80 characters", so those are written by hand.

## 15. Retry an email only when nothing was sent
**Chose:** n8n tries again when it could not reach the mail server at all. Any other error is reported as failed.
**Rejected:** retrying every error, because a timeout can happen after the email has left.
**Cost:** a temporary refusal by the mail server needs an admin to press "Send again".

## 16. Run the daily job twice
**Chose:** 9:00 and 13:00, with a key made of the loan and the date.
**Rejected:** one run, which skips a whole day if n8n is off at that minute.
**Cost:** one extra request a day. A second run sends nothing twice.
