# Phase 2.5: registration and team allocation setup

## Privacy model

The existing dashboard spreadsheet is link-viewable and its tabs share that access. Keep it as the public dashboard destination. Google Forms responses, pending/error/review records, photo file references, portfolios and allocation logs belong in a **separate private operations workbook**. Do not change that workbook to “Anyone with link”. The Apps Script below copies only allocated roster rows and four aggregate counts to the existing dashboard workbook. Photos are shared individually only after a participant answers Yes to the photo consent question. If the Workspace sharing policy blocks this, the participant is still allocated and the dashboard uses an initials avatar.

This repository change does not create Google Forms, workbooks, Apps Script projects, triggers, or sharing permissions. An organizer must complete the steps below. No Google Cloud API changes or new dashboard credentials are required; the Next.js server continues to read only the public dashboard workbook with the existing server-side Sheets API key.

## Google Form fields

Create a form with these exact question titles (the script reads the titles):

1. **Full name** — Short answer, required.
2. **Portfolio** — Dropdown, required. Keep its choices aligned with active values in the private `Portfolios` sheet. The Apps Script validates against that sheet.
3. **Profile photo** — File upload, optional. Google Forms file upload requires respondents to sign in to Google. Uploaded files remain private unless individual photo consent is Yes and Apps Script can grant viewer access.
4. **Photo display consent** — Multiple choice, required: `Yes` / `No`. Description: “If Yes, I agree that my submitted profile photo may be shown on the public DOOMSDAY campaign dashboard. I can choose No and still register.”

In the Form’s Responses tab, choose **Link to Sheets** and create/select the private operations workbook. The setup script normalizes the capitalization of a `Form Responses` tab and automatically renames a single `Form Responses N` tab to **Form Responses**. If there are several such tabs, rename the one linked to this Form manually. Keep original response columns and records intact. Do not link responses directly to the public dashboard workbook.

## Private operations workbook schema

Create a `Portfolios` tab with headers `portfolio | active`, then list organizer-approved portfolio names (active values: TRUE/YES). The script creates private `Members` and `Allocation Log` tabs when setup runs. `Form Responses` is owned by Forms and must be preserved.

Private `Members` fields: `source_response_id, member_id, full_name, portfolio, team_id, team_name, profile_photo_reference, photo_consent, registration_timestamp, allocation_status, allocation_timestamp, error_detail`. Status values are `PENDING`, `ALLOCATED`, `ERROR`, and `MANUAL_REVIEW`. This tab contains personal data and must remain private.

`Allocation Log` fields: `allocation_id, member_id, member_name, portfolio, assigned_team, allocation_method, allocation_timestamp, previous_team, new_team, reason`.

## Public dashboard workbook schema

The script adds missing headers and preserves existing columns/data. `Teams` receives `team_id, team_name, leader_name, leader_portfolio, team_status, created_at, commander, active, leader_photo_url, team_photo_url`. It seeds only missing IDs/names: `T01 / Avengers`, `T02 / X-Men`, `T03 / Fantastic Four`, `T04 / Thunderbolts*`. Fill leader fields yourself; no leaders are invented. Leaders’ portfolios participate in diversity calculations when present. Add public HTTPS image URLs to `leader_photo_url` and `team_photo_url` when those photos are ready. Team logos are supplied by the website from the local `img` assets.

The public `Members` tab receives `member_id, full_name, portfolio, team_id, team_name, profile_photo_url, photo_consent, registration_timestamp, allocation_status, allocation_timestamp, member_name, active`. The script upserts allocated registrations here; it does not publish private pending/review records. Existing campaign rows are left in place. Existing `Campaign`, `Targets`, `Contributions`, and `Missions` are not changed. `Activity` remains derived from verified contributions as before.

The public `Registration Status` tab contains only `metric, value, updated_at` for `total_registered`, `successfully_allocated`, `pending_registrations`, `registrations_requiring_review`. Those aggregate counts are intentionally public because the dashboard workbook is link-viewable.

## Apps Script installation

1. Create the private workbook and Form, and add the `Portfolios` list.
2. In the **private workbook**, open **Extensions → Apps Script**. Replace the editor contents with the complete source in [`apps-script/registration-allocator.gs`](apps-script/registration-allocator.gs), then save.
3. In Apps Script **Project Settings → Script properties**, add `DASHBOARD_SPREADSHEET_ID` with the ID from the existing public dashboard workbook URL. The script does not contain or need the Sheets API key.
4. Ensure the Google account running Apps Script has Editor access to the private workbook and Editor access to the dashboard workbook. The latter is needed for the script to publish rows; public viewers do not receive edit access.
5. Select and run `setupRegistrationSheets`. Review the Google authorization prompt. It creates/extends the destination tabs, adds missing columns, and seeds the four team identifiers. It is safe to run again after updating the script; existing data is preserved. Enter each team leader and any known leader portfolio in `Teams`.
6. In Apps Script, select and run `installFormSubmitTrigger` once and authorize it. Confirm **Triggers** shows `onFormSubmit`, source “From spreadsheet”, event “On form submit”. Do not use a simple trigger.
7. Submit one real, consent-aware registration only after verifying the Form and workbook permissions. Inspect the private status/log and public allocated row. Do not place test records into the live campaign workbook.

Organizer actions are in **DOOMSDAY Organizers** in the private workbook. **Reassign participant…** requires a member ID, a different active team ID and a reason; it changes only that participant, records previous/new teams, and republishes the public roster. It never reshuffles other members. **Retry allocation lock timeouts** reprocesses submissions retained in private script properties. **Retry eligible manual-review registrations** retries entries held for missing name or unapproved portfolio after the source issue is corrected; it uses the original private Form response and applies the same portfolio validation and balancing rules. A lock timeout preserves the original Form response and queues its response-row reference in private Apps Script properties.

## Phase 3: protected website organizer console

The website’s `/admin` and `/admin/login` routes provide a single organizer login and manual contribution entry. Public dashboard visitors remain unauthenticated. The server validates the organizer session for every admin page/API request; an unlisted URL alone is not treated as access control. Sessions use an HttpOnly, SameSite=Strict cookie and expire after eight hours. Login attempts are rate-limited.

The organizer selects an allocated participant or a configured team leader and an active target from the campaign sheet, enters a positive contribution value, and records it as `VERIFIED`. The server derives the person’s team and the target’s type/name from sheet data; the browser cannot choose those attribution fields. The website appends only the verified contribution fields to the existing public `Contributions` sheet. Team leader contributions count toward both individual and team scores. No evidence or notes are collected by this manual-entry screen. The dashboard’s existing refresh behavior then updates target progress and scores.

The admin console’s destructive-action area can remove one participant, remove all registered participants, or clear all contribution rows. Participant removal clears their personal fields from the public `Members` tab and removes contributions attributed to those participant IDs; it leaves a `REMOVED` tombstone so the private registration sync will not republish them. Private Form responses and private registration records are retained. Clearing all contributions deletes every data row from the public `Contributions` tab while preserving its header row. Each action requires an in-browser confirmation.

### Required server configuration

Set these server-only environment variables in `.env.local` for local use and in the hosting provider’s secret settings for deployment:

- `DOOMSDAY_ADMIN_USERNAME`
- `DOOMSDAY_ADMIN_PASSWORD_SALT` and `DOOMSDAY_ADMIN_PASSWORD_HASH` — a scrypt password hash; never put the raw password in source control.
- `DOOMSDAY_ADMIN_SESSION_SECRET` — a long random secret used to sign sessions.
- `GOOGLE_SERVICE_ACCOUNT_EMAIL` and `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` — used only by the server to write to Sheets. In the private key value, represent newlines as `\\n` if the host requires a single-line variable.

The existing `GOOGLE_SHEETS_API_KEY` remains read-only and server-side. It cannot write contributions. Create a Google Cloud service account, enable the Google Sheets API, and share the **public campaign spreadsheet** with the service account email as an Editor. Store its private key only in server environment settings; do not commit it or expose it with `NEXT_PUBLIC_`. No separate database or dashboard authentication for public users is added.

### Local verification

Restart the Next.js server after changing `.env.local`, then open `http://localhost:3000/admin/login`. Sign in with the configured organizer credentials, add a contribution, then verify its row in the public `Contributions` sheet has `verification_status` set to `VERIFIED`. Without service-account credentials and spreadsheet Editor access, login can work but contribution saves will return a setup error.

## Allocation behavior

The script holds a `LockService` script lock while processing. `source_response_id` (response tab ID plus row) makes trigger retries idempotent. Possible duplicate full-name + portfolio submissions are placed in `MANUAL_REVIEW` rather than silently merged; legitimate same-name participants can be cleared by an organizer after review. Missing required values, unapproved portfolios, a non-four-team configuration, and processing failures are recorded for review/error.

For a new portfolio, the allocator chooses among teams without that portfolio, preferring the smallest team and using random selection for a tie. If all teams already have that portfolio (including a leader’s known portfolio), it chooses the team with the fewest members from that portfolio, then the smallest team, then random. Existing assignments are never automatically changed.

## Photo handling

The API key used by Next.js cannot fetch private Google Drive upload files. Apps Script runs under an authorized Google account; only for explicit Yes consent does it attempt `DriveApp` sharing on that individual uploaded file as `ANYONE` / `VIEW`. It publishes a direct thumbnail URL for that file, never a folder URL. If Drive sharing is restricted, a file reference is missing, or the image fails in the browser, no photo URL is published or the browser falls back to initials. A public direct photo means anyone with the dashboard link can view that photo; ensure this aligns with campaign policy. No Google Cloud API enablement or API-key restriction change is needed for this Apps Script approach.

## Local checks and review

From the project folder run:

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
npm.cmd run dev
```

Then open `http://localhost:3000`. The dashboard’s normal refresh interval and **Refresh** button load the sheet-backed registration state. Empty sheets show empty states; no sample campaign participants or scores are generated.
