# DOOMSDAY campaign sheet setup

The dashboard reads one Google spreadsheet through the server-side Sheets API. It does not write to the sheet, and dashboard visitors do not sign in. Share the spreadsheet as **Anyone with the link — Viewer** so the public dashboard can read it; grant organizer edit access to named Google accounts only. Restrict the API key to the Google Sheets API and keep it in the server environment.

Copy `.env.example` to `.env.local` and set:

- `GOOGLE_SHEETS_SPREADSHEET_ID`: the ID between `/d/` and `/edit` in the spreadsheet URL.
- `GOOGLE_SHEETS_API_KEY`: a Google Cloud API key with the Sheets API enabled.
- `GOOGLE_SHEETS_REFRESH_SECONDS`: optional polling/cache interval from 30 to 3600 seconds (default 60).

The API key is read only by `/api/campaign`; it is never sent to browser code. Without the spreadsheet ID or key, the dashboard shows **CAMPAIGN DATA OFFLINE**.

## Tabs and headers

Each tab uses its first row for the header names below. Header matching ignores capitalization and spaces. Keep the tab names exact.

### Campaign

One campaign row:

`campaign_name`, `campaign_status`, `start_date`, `end_date`, `countdown_target`, `incursion_level`

Dates can be Google Sheets date/time values or ISO-8601 strings. The countdown uses `countdown_target` when it parses; otherwise it keeps the existing configured Incursion timestamp. It uses the existing `Asia/Kolkata` timezone for date-only and local wall-time values.

### Targets

`target_id`, `target_name`, `target_type`, `target_value`, `current_value`, `unit`, `active`

`current_value` is ignored: current progress is calculated from verified contributions. Optional columns `score_unit` and `points_per_unit` override the default scoring for that target type. Supported default score rules are OGV approval (1 → 100), OGTA approval (1 → 150), IXP approval (1 → 100), revenue (₹1,000 → 10), and sign-ups (10 → 10). Revenue/sign-up points use complete units summed per member, team, and target type; remainders remain visible in target progress and carry across records in that group.

Add only confirmed campaign target rows. The dashboard renders active rows dynamically; it does not seed targets or progress.

### Teams

`team_id`, `team_name`, `commander`, `active`

Enter the campaign's real teams here. The dashboard does not seed team names or ranks.

### Members

`member_id`, `member_name`, `team_id`, `active`

### Contributions

`contribution_id`, `timestamp`, `member_id`, `member_name`, `team_id`, `team_name`, `target_id`, `target_name`, `contribution_type`, `value`, `verification_status`, `verified_by`, `mission_id`, `notes`

Only rows whose `verification_status` is `verified` affect target progress, scores, rankings, and recent activity. Contribution IDs must be unique. Use positive numeric values; for date/time text use ISO-8601 with a timezone, or enter a real Sheets date/time cell.

### Missions

`mission_id`, `mission_name`, `description`, `start_time`, `end_time`, `status`, `multiplier`, `active`

This tab is read as part of the campaign sheet contract. Phase 2 does not render missions or apply multipliers to the official scoring rules.

Activity is derived from the latest verified Contributions rows; no separate Activity tab is required.
# Participant registration and automatic team allocation

For the private Google Form intake workbook, Apps Script source, privacy boundary, exact schemas and trigger setup, see [PHASE_2_5_SETUP.md](PHASE_2_5_SETUP.md). The campaign dashboard workbook is link-viewable; never put raw Form Responses, private photo references, review records, or the private allocation log in that workbook.
