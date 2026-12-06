import { INCURSION_CONFIG } from "../../app/campaign-config";
import type {
  CampaignSheetTables,
  CampaignMember,
  CampaignSummary,
  CampaignTarget,
  CampaignTeam,
  IndividualRanking,
  OnlineCampaignData,
  RecentContribution,
  TeamRanking,
} from "./types";

type SheetRow = Record<string, string>;
type ScoreRule = { unit: number; points: number };
type RawTarget = CampaignTarget & { scoreRule: ScoreRule | null };
type ZonedParts = { year: number; month: number; day: number; hour: number; minute: number; second: number };

const DEFAULT_SCORE_RULES: Record<string, ScoreRule> = {
  ogv_approval: { unit: 1, points: 100 },
  ogta_approval: { unit: 1, points: 150 },
  ixp_approval: { unit: 1, points: 100 },
  revenue: { unit: 1000, points: 10 },
  sign_ups: { unit: 10, points: 10 },
};

const campaignDateParts = new Intl.DateTimeFormat("en-CA-u-ca-gregory-nu-latn", {
  timeZone: INCURSION_CONFIG.timeZone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function normalizeHeader(value: unknown): string {
  return String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

function rowsFromSheet(values: unknown[][] | undefined): SheetRow[] {
  if (!values || values.length < 2 || !Array.isArray(values[0])) return [];
  const headers = values[0].map(normalizeHeader);
  return values.slice(1).filter(Array.isArray).map((cells) => {
    const row: SheetRow = {};
    headers.forEach((header, index) => {
      if (header) row[header] = String(cells[index] ?? "").trim();
    });
    return row;
  }).filter(row => Object.values(row).some(Boolean));
}

function text(row: SheetRow, field: string): string {
  return String(row[field] ?? "").trim();
}

function key(value: string): string {
  return value.trim().toLowerCase();
}

function parseNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const cleaned = String(value ?? "").trim().replace(/,/g, "").replace(/[^\d.\-]/g, "");
  if (!cleaned || cleaned === "-" || cleaned === ".") return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseActive(value: string): boolean {
  const normalized = key(value);
  return !normalized || !["false", "0", "no", "inactive", "archived"].includes(normalized);
}

function normalizeTargetType(value: string): string {
  const compact = value.toLowerCase().replace(/[^a-z0-9]/g, "");
  const aliases: Record<string, string> = {
    ogv: "ogv_approval",
    ogvapproval: "ogv_approval",
    ogvapprovals: "ogv_approval",
    ogta: "ogta_approval",
    ogtaapproval: "ogta_approval",
    ogtaapprovals: "ogta_approval",
    ixp: "ixp_approval",
    ixpapproval: "ixp_approval",
    ixpapprovals: "ixp_approval",
    revenue: "revenue",
    signup: "sign_ups",
    signups: "sign_ups",
    validsignup: "sign_ups",
    validsignups: "sign_ups",
  };
  if (aliases[compact]) return aliases[compact];
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

function zonedPartsAt(timestamp: number): ZonedParts {
  const parts = Object.fromEntries(
    campaignDateParts.formatToParts(new Date(timestamp)).map(({ type, value }) => [type, Number(value)]),
  ) as Record<string, number>;
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour,
    minute: parts.minute,
    second: parts.second,
  };
}

function resolveCampaignWallTime(parts: ZonedParts, milliseconds: number): number {
  const desired = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second, milliseconds);
  let guess = desired;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const actual = zonedPartsAt(guess);
    const actualAsUtc = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute, actual.second, new Date(guess).getUTCMilliseconds());
    guess += desired - actualAsUtc;
  }
  return guess;
}

function parseCampaignTimestamp(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    // Sheets date serials represent wall time in the spreadsheet timezone.
    const wallTime = new Date(Date.UTC(1899, 11, 30) + value * 86_400_000);
    const timestamp = resolveCampaignWallTime({
      year: wallTime.getUTCFullYear(),
      month: wallTime.getUTCMonth() + 1,
      day: wallTime.getUTCDate(),
      hour: wallTime.getUTCHours(),
      minute: wallTime.getUTCMinutes(),
      second: wallTime.getUTCSeconds(),
    }, wallTime.getUTCMilliseconds());
    return new Date(timestamp).toISOString();
  }

  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const explicitZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw);
  if (explicitZone) {
    const timestamp = Date.parse(raw);
    return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
  }

  const localIso = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?$/);
  if (!localIso) return null;
  const milliseconds = Number((localIso[7] ?? "").padEnd(3, "0")) || 0;
  const timestamp = resolveCampaignWallTime({
    year: Number(localIso[1]),
    month: Number(localIso[2]),
    day: Number(localIso[3]),
    hour: Number(localIso[4] ?? 0),
    minute: Number(localIso[5] ?? 0),
    second: Number(localIso[6] ?? 0),
  }, milliseconds);
  return new Date(timestamp).toISOString();
}

function parseScoreRule(row: SheetRow, targetType: string): ScoreRule | null {
  const defaultRule = DEFAULT_SCORE_RULES[targetType];
  const unit = parseNumber(row.score_unit);
  const points = parseNumber(row.points_per_unit);
  const resolved = {
    unit: unit !== null && unit > 0 ? unit : defaultRule?.unit,
    points: points !== null && points >= 0 ? points : defaultRule?.points,
  };
  return resolved.unit !== undefined && resolved.points !== undefined ? resolved as ScoreRule : null;
}

function makeCampaign(rows: SheetRow[]): CampaignSummary {
  const row = rows[0] ?? {};
  const parseDate = (field: string) => parseCampaignTimestamp(row[field]);
  return {
    name: text(row, "campaign_name"),
    status: text(row, "campaign_status"),
    startDate: parseDate("start_date"),
    endDate: parseDate("end_date"),
    countdownTarget: parseDate("countdown_target"),
    incursionLevel: text(row, "incursion_level"),
  };
}

function makeTargets(rows: SheetRow[]): RawTarget[] {
  return rows.map((row) => {
    const name = text(row, "target_name");
    const id = text(row, "target_id") || normalizeTargetType(name);
    const type = normalizeTargetType(text(row, "target_type") || name);
    const targetValue = parseNumber(row.target_value);
    return {
      id,
      name,
      type,
      targetValue: targetValue !== null && targetValue >= 0 ? targetValue : null,
      currentValue: 0,
      unit: text(row, "unit"),
      progressPercent: null,
      status: "NOT CONFIGURED",
      scoreRule: parseScoreRule(row, type),
      active: parseActive(text(row, "active")),
    } as RawTarget & { active: boolean };
  }).filter(target => target.id && target.name && (target as RawTarget & { active: boolean }).active);
}

type RawTeam = CampaignTeam & { active: boolean };
type RawMember = CampaignMember & { active: boolean };

const TEAM_LOGOS: Record<string, string> = {
  avengers: "/team-logos/avengers-seeklogo.png",
  "x-men": "/team-logos/x-men-seeklogo.png",
  "fantastic four": "/team-logos/fantastic-four-seeklogo.png",
  "thunderbolts*": "/team-logos/thunderbolts-seeklogo.png",
};

function safePhotoUrl(value: string): string {
  return /^https:\/\//i.test(value) ? value : "";
}

function makeTeams(rows: SheetRow[]): RawTeam[] {
  return rows.map(row => ({
    id: text(row, "team_id"),
    name: text(row, "team_name"),
    commander: text(row, "leader_name") || text(row, "commander"),
    leaderPortfolio: text(row, "leader_portfolio"),
    leaderPhotoUrl: safePhotoUrl(text(row, "leader_photo_url")),
    photoUrl: safePhotoUrl(text(row, "team_photo_url")),
    logoUrl: TEAM_LOGOS[key(text(row, "team_name"))] || "",
    status: text(row, "team_status") || text(row, "active"),
    active: parseActive(text(row, "team_status") || text(row, "active")),
  })).filter(team => team.id && team.name && team.active);
}

function makeMembers(rows: SheetRow[]): RawMember[] {
  return rows.map(row => ({
    id: text(row, "member_id"),
    name: text(row, "full_name") || text(row, "member_name"),
    portfolio: text(row, "portfolio"),
    teamId: text(row, "team_id"),
    teamName: text(row, "team_name"),
    photoUrl: text(row, "photo_consent").toLowerCase() === "yes" && /^https:\/\//i.test(text(row, "profile_photo_url")) ? text(row, "profile_photo_url") : "",
    isLeader: false,
    active: text(row, "allocation_status") ? key(text(row, "allocation_status")) === "allocated" : parseActive(text(row, "active")),
  })).filter(member => member.id && member.name);
}

function makeRegistrationStats(rows: SheetRow[]) {
  if (!rows.length) return null;
  const values = new Map(rows.map(row => [key(text(row, "metric")), parseNumber(row.value)]));
  const get = (metric: string) => values.get(metric) ?? null;
  const total = get("total_registered");
  const allocated = get("successfully_allocated");
  const pending = get("pending_registrations");
  const review = get("registrations_requiring_review");
  if ([total, allocated, pending, review].some(value => value === null)) return null;
  return { total: total!, allocated: allocated!, pending: pending!, review: review! };
}

function formatType(value: string): string {
  return value.replace(/[_-]+/g, " ").replace(/\b\w/g, letter => letter.toUpperCase());
}

export function normalizeCampaignData(
  tables: CampaignSheetTables,
  refreshIntervalSeconds: number,
  now = new Date(),
): OnlineCampaignData {
  const campaign = makeCampaign(rowsFromSheet(tables.Campaign));
  const targets = makeTargets(rowsFromSheet(tables.Targets));
  const allTeams = makeTeams(rowsFromSheet(tables.Teams));
  const members = makeMembers(rowsFromSheet(tables.Members));
  const teamById = new Map(allTeams.map(team => [key(team.id), team]));
  const teamByName = new Map(allTeams.map(team => [key(team.name), team]));
  const targetById = new Map(targets.map(target => [key(target.id), target]));
  const targetByType = new Map<string, RawTarget>();
  const targetByName = new Map(targets.map(target => [key(target.name), target]));
  const publicMembers: CampaignMember[] = members.filter(member => member.active).map(member => {
    const team = teamById.get(key(member.teamId));
    return { ...member, teamName: member.teamName || team?.name || "", isLeader: false };
  });
  allTeams.forEach(team => {
    if (team.commander) publicMembers.unshift({ id: `leader:${team.id}`, name: team.commander, portfolio: team.leaderPortfolio, teamId: team.id, teamName: team.name, photoUrl: team.leaderPhotoUrl, isLeader: true });
  });
  const memberById = new Map(publicMembers.map(member => [key(member.id), member]));
  targets.forEach(target => { if (!targetByType.has(target.type)) targetByType.set(target.type, target); });

  const seenContributionIds = new Set<string>();
  const verified: RecentContribution[] = [];
  const targetProgress = new Map<string, number>();
  const individualCounts = new Map<string, number>();
  const individuals = new Map<string, { id: string; name: string; teamName: string; points: number; count: number; portfolio: string; photoUrl: string }>();
  const scoreGroups = new Map<string, { memberKey: string; teamKey: string; type: string; amount: number; rule: ScoreRule }>();

  const contributionRows = rowsFromSheet(tables.Contributions);
  for (const row of contributionRows) {
    if (key(text(row, "verification_status")) !== "verified") continue;
    const id = text(row, "contribution_id");
    if (!id || seenContributionIds.has(key(id))) continue;
    seenContributionIds.add(key(id));

    const value = parseNumber(row.value);
    if (value === null || value === 0) continue;

    const memberId = text(row, "member_id");
    const member = memberById.get(key(memberId));
    const memberName = text(row, "member_name") || member?.name || "";
    const memberKey = memberId ? `id:${key(memberId)}` : memberName ? `name:${key(memberName)}` : "";

    const inputTeamId = text(row, "team_id") || member?.teamId || "";
    const teamBySnapshotId = teamById.get(key(inputTeamId));
    const teamBySnapshotName = teamByName.get(key(text(row, "team_name")));
    const team = teamBySnapshotId ?? teamBySnapshotName;
    const teamId = team?.id || inputTeamId;
    const teamName = text(row, "team_name") || team?.name || "";
    const teamKey = teamId ? `id:${key(teamId)}` : teamName ? `name:${key(teamName)}` : "";

    const rawTargetId = text(row, "target_id");
    const rawType = text(row, "contribution_type") || text(row, "target_type");
    const target = targetById.get(key(rawTargetId))
      ?? targetByType.get(normalizeTargetType(rawType))
      ?? targetByName.get(key(text(row, "target_name")));
    const type = target?.type || normalizeTargetType(rawType);
    const targetName = target?.name || text(row, "target_name") || formatType(type);
    const unit = target?.unit || (type === "revenue" ? "INR" : "");
    const timestamp = parseCampaignTimestamp(row.timestamp);

    verified.push({
      id,
      memberName,
      teamName,
      contributionType: text(row, "contribution_type") || formatType(type),
      targetName,
      value,
      unit,
      timestamp,
    });

    if (target) targetProgress.set(target.id, (targetProgress.get(target.id) ?? 0) + value);
    if (memberKey) {
      individualCounts.set(memberKey, (individualCounts.get(memberKey) ?? 0) + 1);
      if (!individuals.has(memberKey)) {
        individuals.set(memberKey, {
          id: memberId || memberKey.slice("name:".length),
          name: memberName,
          teamName: team?.name || teamName,
          points: 0,
          count: 0,
          portfolio: member?.portfolio ?? "",
          photoUrl: member?.photoUrl ?? "",
        });
      }
    }

    const rule = target?.scoreRule ?? DEFAULT_SCORE_RULES[type];
    if (memberKey && rule) {
      const groupKey = JSON.stringify([memberKey, teamKey, type, rule.unit, rule.points]);
      const group = scoreGroups.get(groupKey);
      if (group) group.amount += value;
      else scoreGroups.set(groupKey, { memberKey, teamKey, type, amount: value, rule });
    }
  }

  const teamPoints = new Map(allTeams.map(team => [key(team.id), 0]));
  for (const group of scoreGroups.values()) {
    const points = Math.max(0, Math.floor(group.amount / group.rule.unit) * group.rule.points);
    const individual = individuals.get(group.memberKey);
    if (individual) individual.points += points;
    if (group.teamKey.startsWith("id:")) {
      const teamId = group.teamKey.slice(3);
      if (teamPoints.has(teamId)) teamPoints.set(teamId, (teamPoints.get(teamId) ?? 0) + points);
    }
  }
  individuals.forEach((individual, memberKey) => {
    individual.count = individualCounts.get(memberKey) ?? 0;
  });

  const hasVerified = verified.length > 0;
  const teamRankings: TeamRanking[] = hasVerified
    ? allTeams.map(team => ({
      rank: 0,
      teamId: team.id,
      teamName: team.name,
      commander: team.commander,
      points: teamPoints.get(key(team.id)) ?? 0,
    })).sort((a, b) => b.points - a.points || a.teamName.localeCompare(b.teamName))
      .map((team, index) => ({ ...team, rank: index + 1 }))
    : [];

  const individualRankings: IndividualRanking[] = hasVerified
    ? [...individuals.values()].sort((a, b) => b.points - a.points || a.name.localeCompare(b.name))
      .map((individual, index) => ({
        rank: index + 1,
        memberId: individual.id,
        memberName: individual.name || "Member not listed",
        teamName: individual.teamName || "Team not listed",
        points: individual.points,
        contributionCount: individual.count,
        portfolio: individual.portfolio,
        photoUrl: individual.photoUrl,
      }))
    : [];

  const normalizedTargets: CampaignTarget[] = targets.map((target) => {
    const currentValue = Math.max(0, targetProgress.get(target.id) ?? 0);
    const configured = target.targetValue !== null && target.targetValue > 0;
    const progressPercent = configured ? currentValue / target.targetValue! * 100 : null;
    const status: CampaignTarget["status"] = !configured
      ? "NOT CONFIGURED"
      : progressPercent! >= 100 ? "SECURED" : currentValue > 0 ? "UNSTABLE" : "DORMANT";
    return {
      id: target.id,
      name: target.name,
      type: target.type,
      targetValue: target.targetValue,
      currentValue,
      unit: target.unit,
      progressPercent,
      status,
    };
  });

  verified.sort((a, b) => (b.timestamp ? Date.parse(b.timestamp) : 0) - (a.timestamp ? Date.parse(a.timestamp) : 0));

  return {
    status: "online",
    campaign,
    targets: normalizedTargets,
    teams: allTeams.map(({ id, name, commander, leaderPortfolio, leaderPhotoUrl, photoUrl, logoUrl, status }) => ({ id, name, commander, leaderPortfolio, leaderPhotoUrl, photoUrl, logoUrl, status })),
    members: publicMembers,
    registrationStats: makeRegistrationStats(rowsFromSheet(tables["Registration Status"])),
    teamRankings,
    individualRankings,
    recentContributions: verified.slice(0, 8),
    verifiedContributionCount: verified.length,
    lastUpdated: now.toISOString(),
    refreshIntervalSeconds,
  };
}
