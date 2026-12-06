import { normalizeCampaignData } from "./normalize";
import type { CampaignDataResponse, CampaignSheetName, CampaignSheetTables } from "./types";

const SHEET_NAMES: CampaignSheetName[] = ["Campaign", "Targets", "Teams", "Members", "Contributions", "Missions"];

function getRefreshInterval(): number {
  const configured = Number(process.env.GOOGLE_SHEETS_REFRESH_SECONDS);
  return Number.isInteger(configured) && configured >= 30 && configured <= 3600 ? configured : 60;
}

export async function getCampaignData(forceRefresh = false): Promise<CampaignDataResponse> {
  const refreshIntervalSeconds = getRefreshInterval();
  const spreadsheetId = process.env.GOOGLE_SHEETS_SPREADSHEET_ID?.trim();
  const apiKey = process.env.GOOGLE_SHEETS_API_KEY?.trim();

  if (!spreadsheetId || !apiKey) {
    return { status: "offline", reason: "not_configured", refreshIntervalSeconds };
  }

  try {
    const metadataUrl = new URL(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}`);
    metadataUrl.searchParams.set("fields", "sheets.properties.title");
    metadataUrl.searchParams.set("key", apiKey);
    const cacheOptions: RequestInit & { next?: { revalidate: number } } = forceRefresh
      ? { cache: "no-store" }
      : { next: { revalidate: refreshIntervalSeconds } };
    const metadataResponse = await fetch(metadataUrl, { ...cacheOptions, signal: AbortSignal.timeout(10_000) });
    if (!metadataResponse.ok) {
      console.error("Google Sheets metadata request failed with status", metadataResponse.status);
      return { status: "offline", reason: "unavailable", refreshIntervalSeconds };
    }
    const metadata: { sheets?: Array<{ properties?: { title?: string } }> } = await metadataResponse.json();
    const existing = new Set((metadata.sheets ?? []).map(sheet => sheet.properties?.title).filter((title): title is string => Boolean(title)));
    const requested = [...SHEET_NAMES.filter(name => existing.has(name)), ...(existing.has("Registration Status") ? ["Registration Status" as const] : [])];
    const endpoint = new URL(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchGet`);
    for (const sheetName of requested) endpoint.searchParams.append("ranges", `'${sheetName.replace(/'/g, "''")}'!A1:Z`);
    endpoint.searchParams.set("valueRenderOption", "UNFORMATTED_VALUE");
    endpoint.searchParams.set("dateTimeRenderOption", "SERIAL_NUMBER");
    endpoint.searchParams.set("key", apiKey);

    const response = await fetch(endpoint, {
      ...cacheOptions,
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      // Do not log the request URL; it contains the server-only API key.
      console.error("Google Sheets request failed with status", response.status);
      return { status: "offline", reason: "unavailable", refreshIntervalSeconds };
    }

    const result: { valueRanges?: Array<{ values?: unknown[][] }> } = await response.json();
    if (!Array.isArray(result.valueRanges)) {
      return { status: "offline", reason: "unavailable", refreshIntervalSeconds };
    }

    const tables: CampaignSheetTables = {};
    requested.forEach((name, index) => {
      tables[name] = result.valueRanges?.[index]?.values ?? [];
    });

    return normalizeCampaignData(tables, refreshIntervalSeconds);
  } catch (error) {
    console.error("Google Sheets campaign data could not be loaded", error instanceof Error ? error.name : "unknown error");
    return { status: "offline", reason: "unavailable", refreshIntervalSeconds };
  }
}
