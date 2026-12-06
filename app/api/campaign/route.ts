import { NextResponse } from "next/server";
import { getCampaignData } from "../../../lib/campaign/google-sheets";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const forceRefresh = new URL(request.url).searchParams.get("refresh") === "1";
  const campaignData = await getCampaignData(forceRefresh);
  return NextResponse.json(campaignData, {
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}
