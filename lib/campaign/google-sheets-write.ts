import "server-only";
import { GoogleAuth } from "google-auth-library";

type VerifiedContributionInput = {
  contributionId: string;
  memberId: string;
  memberName: string;
  teamId: string;
  teamName: string;
  targetId: string;
  targetName: string;
  contributionType: string;
  value: number;
  timestamp: string;
};

type SheetValueResponse = { values?: unknown[][] };
let cachedAuth: GoogleAuth | null = null;

function spreadsheetId(): string {
  const id = process.env.GOOGLE_SHEETS_SPREADSHEET_ID?.trim();
  if (!id) throw new Error("Campaign spreadsheet is not configured.");
  return id;
}

async function serviceAccessToken(): Promise<string> {
  if (cachedAuth) {
    const token = await cachedAuth.getAccessToken();
    if (token) return token;
    throw new Error("Google did not return a Sheets access token.");
  }
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim();
  const privateKey = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.replace(/\\n/g, "\n").trim();
  if (!email || !privateKey) throw new Error("Google Sheets write access is not configured on the server.");
  cachedAuth = new GoogleAuth({ credentials: { client_email: email, private_key: privateKey }, scopes: ["https://www.googleapis.com/auth/spreadsheets"] });
  const token = await cachedAuth.getAccessToken();
  if (!token) throw new Error("Google did not return a Sheets access token.");
  return token;
}

function normalizeHeader(value: unknown): string {
  return String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

async function readContributionRows(token: string, id: string): Promise<unknown[][]> {
  const range = encodeURIComponent("'Contributions'!A1:Z");
  const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values/${range}?valueRenderOption=UNFORMATTED_VALUE`, {
    headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`Campaign Contributions sheet could not be read (HTTP ${response.status}).`);
  const result = await response.json() as SheetValueResponse;
  return Array.isArray(result.values) ? result.values : [];
}

export async function appendVerifiedContribution(input: VerifiedContributionInput): Promise<{ duplicate: boolean }> {
  const id = spreadsheetId();
  const token = await serviceAccessToken();
  const rows = await readContributionRows(token, id);
  const headerRow = rows[0] ?? [];
  const headers = headerRow.map(normalizeHeader);
  const fields: Record<string, string | number> = {
    contribution_id: input.contributionId,
    member_id: input.memberId,
    member_name: input.memberName,
    team_id: input.teamId,
    team_name: input.teamName,
    contribution_type: input.contributionType,
    target_id: input.targetId,
    target_name: input.targetName,
    value: input.value,
    verification_status: "VERIFIED",
    timestamp: input.timestamp,
  };
  const missing = Object.keys(fields).filter(field => !headers.includes(field));
  if (missing.length) throw new Error(`Contributions sheet is missing headers: ${missing.join(", ")}. Add the Phase 3 headers from the setup guide.`);

  const contributionIdColumn = headers.indexOf("contribution_id");
  if (rows.slice(1).some(row => String(row[contributionIdColumn] ?? "") === input.contributionId)) return { duplicate: true };
  const row = new Array(headerRow.length).fill("");
  Object.entries(fields).forEach(([field, value]) => { row[headers.indexOf(field)] = value; });
  const range = encodeURIComponent("'Contributions'!A:Z");
  const endpoint = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values/${range}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ majorDimension: "ROWS", values: [row] }),
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`Contribution could not be saved to Google Sheets (HTTP ${response.status}).`);
  return { duplicate: false };
}
