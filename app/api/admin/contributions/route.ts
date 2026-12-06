import { NextResponse } from "next/server";
import { hasAdminSession } from "../../../../lib/admin/auth";
import { getCampaignData } from "../../../../lib/campaign/google-sheets";
import { appendVerifiedContribution, clearAllCampaignContributions, removeAllCampaignParticipants, removeCampaignParticipant } from "../../../../lib/campaign/google-sheets-write";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  return origin === new URL(request.url).origin;
}

export async function GET() {
  if (!await hasAdminSession()) return NextResponse.json({ error: "Organizer session required." }, { status: 401 });
  const data = await getCampaignData(true);
  if (data.status !== "online") return NextResponse.json({ error: "Campaign sheet data is unavailable." }, { status: 503 });
  return NextResponse.json({
    members: data.members,
    targets: data.targets,
    lastUpdated: data.lastUpdated,
  }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Request origin rejected." }, { status: 403 });
  if (!await hasAdminSession()) return NextResponse.json({ error: "Organizer session required." }, { status: 401 });
  let body: { memberId?: unknown; targetId?: unknown; value?: unknown; submissionId?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }

  const memberId = typeof body.memberId === "string" ? body.memberId.trim() : "";
  const targetId = typeof body.targetId === "string" ? body.targetId.trim() : "";
  const value = typeof body.value === "number" ? body.value : Number(body.value);
  const submissionId = typeof body.submissionId === "string" ? body.submissionId : "";
  if (!memberId || !targetId || !Number.isFinite(value) || value <= 0 || !/^[a-f0-9-]{36}$/i.test(submissionId)) {
    return NextResponse.json({ error: "Choose a campaign member and active target, enter a value above zero, and retry." }, { status: 400 });
  }

  const campaign = await getCampaignData(true);
  if (campaign.status !== "online") return NextResponse.json({ error: "Campaign sheet data is unavailable." }, { status: 503 });
  const member = campaign.members.find(item => item.id === memberId);
  if (!member) return NextResponse.json({ error: "That member or team leader is not in the campaign roster." }, { status: 400 });
  const target = campaign.targets.find(item => item.id === targetId);
  if (!target) return NextResponse.json({ error: "That target is not active in the campaign sheet." }, { status: 400 });

  try {
    const result = await appendVerifiedContribution({
      contributionId: `C-ADMIN-${submissionId.toLowerCase()}`,
      memberId: member.id,
      memberName: member.name,
      teamId: member.teamId,
      teamName: member.teamName,
      targetId: target.id,
      targetName: target.name,
      contributionType: target.type,
      value,
      timestamp: new Date().toISOString(),
    });
    return NextResponse.json({ ok: true, duplicate: result.duplicate }, { status: result.duplicate ? 200 : 201, headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Contribution could not be saved.";
    const status = message.includes("not configured") ? 503 : message.includes("missing headers") ? 409 : 502;
    console.error("Organizer contribution write failed", error instanceof Error ? error.name : "unknown error");
    return NextResponse.json({ error: message }, { status });
  }
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Request origin rejected." }, { status: 403 });
  if (!await hasAdminSession()) return NextResponse.json({ error: "Organizer session required." }, { status: 401 });
  let body: { action?: unknown; memberId?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }
  const action = typeof body.action === "string" ? body.action : "";

  try {
    if (action === "clear_contributions") {
      const result = await clearAllCampaignContributions();
      return NextResponse.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store, max-age=0" } });
    }
    if (action === "remove_all_participants") {
      const result = await removeAllCampaignParticipants();
      return NextResponse.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store, max-age=0" } });
    }
    if (action === "remove_participant") {
      const memberId = typeof body.memberId === "string" ? body.memberId.trim() : "";
      if (!memberId) return NextResponse.json({ error: "Select a participant to remove." }, { status: 400 });
      const campaign = await getCampaignData(true);
      if (campaign.status !== "online") return NextResponse.json({ error: "Campaign sheet data is unavailable." }, { status: 503 });
      const participant = campaign.members.find(member => member.id === memberId && !member.isLeader);
      if (!participant) return NextResponse.json({ error: "That participant is not in the active campaign roster." }, { status: 404 });
      const result = await removeCampaignParticipant(memberId);
      return NextResponse.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store, max-age=0" } });
    }
    return NextResponse.json({ error: "Choose a supported removal action." }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Campaign records could not be removed.";
    const status = message.includes("not configured") ? 503 : message.includes("missing") || message.includes("must include") ? 409 : 502;
    console.error("Organizer campaign removal failed", error instanceof Error ? error.name : "unknown error");
    return NextResponse.json({ error: message }, { status });
  }
}
