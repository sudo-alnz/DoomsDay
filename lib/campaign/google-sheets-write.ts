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
type SheetMetadataResponse = { sheets?: Array<{ properties?: { sheetId?: number; title?: string } }> };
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

async function readSheetRows(token: string, id: string, title: string): Promise<unknown[][]> {
  const range = encodeURIComponent(`'${title}'!A1:Z`);
  const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values/${range}?valueRenderOption=UNFORMATTED_VALUE`, {
    headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`Campaign ${title} sheet could not be read (HTTP ${response.status}).`);
  const result = await response.json() as SheetValueResponse;
  return Array.isArray(result.values) ? result.values : [];
}

async function getSheetId(token: string, id: string, title: string): Promise<number> {
  const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}?fields=sheets.properties(sheetId,title)`, {
    headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`Campaign spreadsheet metadata could not be read (HTTP ${response.status}).`);
  const result = await response.json() as SheetMetadataResponse;
  const sheetId = result.sheets?.find(sheet => sheet.properties?.title === title)?.properties?.sheetId;
  if (typeof sheetId !== "number") throw new Error(`Campaign ${title} sheet was not found.`);
  return sheetId;
}

async function applySheetRequests(token: string, id: string, requests: unknown[]): Promise<void> {
  if (!requests.length) return;
  const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}:batchUpdate`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ requests }), cache: "no-store", signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Campaign records could not be removed from Google Sheets (HTTP ${response.status}).`);
}

function deleteRowRequests(sheetId: number, rows: unknown[][], matches: (row: unknown[]) => boolean): unknown[] {
  return rows.slice(1).flatMap((row, index) => matches(row) ? [{
    deleteDimension: { range: { sheetId, dimension: "ROWS", startIndex: index + 1, endIndex: index + 2 } },
  }] : []).reverse();
}

function removeMemberRowRequest(sheetId: number, headers: string[], rowIndex: number, memberId: string): unknown {
  const memberIdColumn = headers.indexOf("member_id");
  const statusColumn = headers.indexOf("allocation_status");
  const activeColumn = headers.indexOf("active");
  if (memberIdColumn < 0 || statusColumn < 0 || activeColumn < 0) {
    throw new Error("Public Members sheet must include member_id, allocation_status, and active columns before removing participants.");
  }
  const values = headers.map((_, column) => column === memberIdColumn
    ? { userEnteredValue: { stringValue: memberId } }
    : column === statusColumn ? { userEnteredValue: { stringValue: "REMOVED" } }
    : column === activeColumn ? { userEnteredValue: { stringValue: "FALSE" } }
    : {});
  return { updateCells: {
    range: { sheetId, startRowIndex: rowIndex + 1, endRowIndex: rowIndex + 2, startColumnIndex: 0, endColumnIndex: headers.length },
    rows: [{ values }], fields: "userEnteredValue",
  } };
}

export async function removeCampaignParticipant(memberId: string): Promise<{ removed: boolean; contributionsRemoved: number }> {
  const id = spreadsheetId();
  const token = await serviceAccessToken();
  const [memberRows, contributionRows] = await Promise.all([
    readSheetRows(token, id, "Members"), readContributionRows(token, id),
  ]);
  const memberHeaders = (memberRows[0] ?? []).map(normalizeHeader);
  const memberIdColumn = memberHeaders.indexOf("member_id");
  const statusColumn = memberHeaders.indexOf("allocation_status");
  const activeColumn = memberHeaders.indexOf("active");
  if ([memberIdColumn, statusColumn, activeColumn].some(column => column < 0)) {
    throw new Error("Public Members sheet must include member_id, allocation_status, and active columns before removing participants.");
  }
  const rowIndex = memberRows.slice(1).findIndex(row => String(row[memberIdColumn] ?? "") === memberId);
  if (rowIndex < 0) return { removed: false, contributionsRemoved: 0 };
  if (normalizeHeader(memberRows[rowIndex + 1][statusColumn]) === "removed") return { removed: false, contributionsRemoved: 0 };
  const contributionHeaders = (contributionRows[0] ?? []).map(normalizeHeader);
  const contributionMemberColumn = contributionHeaders.indexOf("member_id");
  if (contributionMemberColumn < 0) throw new Error("Contributions sheet is missing the member_id column.");
  const matchesMember = (row: unknown[]) => String(row[contributionMemberColumn] ?? "") === memberId;
  const contributionCount = contributionRows.slice(1).filter(matchesMember).length;
  const [membersSheetId, contributionsSheetId] = await Promise.all([
    getSheetId(token, id, "Members"), getSheetId(token, id, "Contributions"),
  ]);
  const requests = [
    removeMemberRowRequest(membersSheetId, memberHeaders, rowIndex, memberId),
    ...deleteRowRequests(contributionsSheetId, contributionRows, matchesMember),
  ];
  await applySheetRequests(token, id, requests);
  return { removed: true, contributionsRemoved: contributionCount };
}

export async function removeAllCampaignParticipants(): Promise<{ removed: number; contributionsRemoved: number }> {
  const id = spreadsheetId();
  const token = await serviceAccessToken();
  const [memberRows, contributionRows] = await Promise.all([
    readSheetRows(token, id, "Members"), readContributionRows(token, id),
  ]);
  const memberHeaders = (memberRows[0] ?? []).map(normalizeHeader);
  const memberIdColumn = memberHeaders.indexOf("member_id");
  const statusColumn = memberHeaders.indexOf("allocation_status");
  const activeColumn = memberHeaders.indexOf("active");
  if ([memberIdColumn, statusColumn, activeColumn].some(column => column < 0)) {
    throw new Error("Public Members sheet must include member_id, allocation_status, and active columns before removing participants.");
  }
  const removals = memberRows.slice(1).flatMap((row, index) => {
    const participantId = String(row[memberIdColumn] ?? "");
    return participantId && normalizeHeader(row[statusColumn]) !== "removed" ? [{ rowIndex: index, memberId: participantId }] : [];
  });
  if (!removals.length) return { removed: 0, contributionsRemoved: 0 };
  const removedIds = new Set(removals.map(member => member.memberId));
  const contributionHeaders = (contributionRows[0] ?? []).map(normalizeHeader);
  const contributionMemberColumn = contributionHeaders.indexOf("member_id");
  if (contributionMemberColumn < 0) throw new Error("Contributions sheet is missing the member_id column.");
  const matchesMembers = (row: unknown[]) => removedIds.has(String(row[contributionMemberColumn] ?? ""));
  const contributionCount = contributionRows.slice(1).filter(matchesMembers).length;
  const [membersSheetId, contributionsSheetId] = await Promise.all([
    getSheetId(token, id, "Members"), getSheetId(token, id, "Contributions"),
  ]);
  const requests = [
    ...removals.map(member => removeMemberRowRequest(membersSheetId, memberHeaders, member.rowIndex, member.memberId)),
    ...deleteRowRequests(contributionsSheetId, contributionRows, matchesMembers),
  ];
  await applySheetRequests(token, id, requests);
  return { removed: removals.length, contributionsRemoved: contributionCount };
}

export async function clearAllCampaignContributions(): Promise<{ removed: number }> {
  const id = spreadsheetId();
  const token = await serviceAccessToken();
  const rows = await readContributionRows(token, id);
  if (!rows.length) return { removed: 0 };
  const sheetId = await getSheetId(token, id, "Contributions");
  const requests = deleteRowRequests(sheetId, rows, () => true);
  await applySheetRequests(token, id, requests);
  return { removed: rows.length - 1 };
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
