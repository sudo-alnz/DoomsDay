 "use client";

import { useEffect, useState } from "react";
import type {
  CampaignDataResponse,
  CampaignTarget,
  IndividualRanking,
  OnlineCampaignData,
  TeamRanking,
} from "../lib/campaign/types";
import { INCURSION_CONFIG, RECRUITMENT_CONFIG } from "./campaign-config";

type ViewState = { status: "loading" } | CampaignDataResponse;
type Props = { onCountdownTarget: (target: string | null) => void };
const DEFAULT_REFRESH_SECONDS = 60;

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(value);
}

function isCurrency(unit: string, type = ""): boolean {
  const normalized = unit.trim().toLowerCase();
  return type === "revenue" || normalized.includes("₹") || normalized.includes("inr") || normalized.includes("rupee");
}

function formatAmount(value: number, unit: string, type = ""): string {
  if (isCurrency(unit, type)) return `₹${formatNumber(value)}`;
  const amount = formatNumber(value);
  return unit ? `${amount} ${unit}` : amount;
}

function formatLastUpdated(value: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: INCURSION_CONFIG.timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value));
}

function relativeTime(value: string | null): string {
  if (!value) return "TIME NOT RECORDED";
  const elapsedSeconds = Math.max(0, Math.floor((Date.now() - Date.parse(value)) / 1000));
  const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  if (elapsedSeconds < 60) return relative.format(-elapsedSeconds, "second");
  if (elapsedSeconds < 3600) return relative.format(-Math.floor(elapsedSeconds / 60), "minute");
  if (elapsedSeconds < 86_400) return relative.format(-Math.floor(elapsedSeconds / 3600), "hour");
  return relative.format(-Math.floor(elapsedSeconds / 86_400), "day");
}

function PanelEmpty({ children }: { children: React.ReactNode }) {
  return <div className="panel-empty">{children}</div>;
}

function ProfileAvatar({ name, src, leader = false }: { name: string; src: string; leader?: boolean }) {
  const [failed, setFailed] = useState(false);
  return src && !failed
    ? <img className={`profile-avatar ${leader ? "is-leader" : ""}`} src={src} alt={`${name} profile`} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
    : <span className={`profile-avatar avatar-fallback ${leader ? "is-leader" : ""}`} aria-label={`${name} avatar`}>{name.trim().slice(0, 1).toUpperCase() || "?"}</span>;
}

function TeamOverview({ data }: { data: OnlineCampaignData }) {
  const [selectedId, setSelectedId] = useState("");
  const selectedTeam = data.teams.find(team => team.id === selectedId);
  const roster = data.members.filter(member => member.teamId === selectedTeam?.id);
  return (
    <section className="dashboard-section" aria-labelledby="team-overview-title">
      <div className="dashboard-section-heading"><div><p className="section-kicker">ROSTER & FIELD UNITS</p><h2 id="team-overview-title">TEAM OVERVIEW</h2></div><span className="section-count">{String(data.teams.length).padStart(2, "0")} UNITS</span></div>
      {data.teams.length === 0 ? <PanelEmpty>TEAM ROSTER HAS NOT BEEN CONFIGURED</PanelEmpty> : <>
        <div className="team-card-grid">{data.teams.map((team, index) => {
          const members = data.members.filter(member => member.teamId === team.id && !member.isLeader);
          const portfolios = new Set(members.map(member => member.portfolio.trim()).filter(Boolean));
          if (team.leaderPortfolio) portfolios.add(team.leaderPortfolio.trim());
          const ranking = data.teamRankings.find(item => item.teamId === team.id);
          return <button className={`team-card ${selectedId === team.id ? "team-card-selected" : ""}`} key={team.id} onClick={() => setSelectedId(selectedId === team.id ? "" : team.id)} aria-pressed={selectedId === team.id}>
            <span className="team-card-index">UNIT {String(index + 1).padStart(2, "0")}</span><span className="team-card-name-row">{team.logoUrl && <img className="team-logo" src={team.logoUrl} alt={`${team.name} logo`} loading="lazy" />}<strong className="team-card-name">{team.name}</strong></span>
            <span className="team-card-leader"><ProfileAvatar key={`${team.id}-leader`} name={team.commander || "Leader"} src={team.leaderPhotoUrl} leader /><span><small>TEAM LEADER</small><b>{team.commander || "ASSIGNMENT PENDING"}</b></span></span>
            <span className="team-card-stats"><span><b>{members.length}</b><small>ALLOCATED</small></span><span><b>{portfolios.size || "—"}</b><small>PORTFOLIOS</small></span><span><b>{ranking ? formatNumber(ranking.points) : "—"}</b><small>{ranking ? `RANK #${ranking.rank}` : "NO SCORE"}</small></span></span>
          </button>;
        })}</div>
        {selectedTeam && <div className="team-roster" aria-live="polite"><div className="roster-heading"><div><p className="section-kicker">ACTIVE ROSTER</p><div className="roster-team-title">{selectedTeam.logoUrl && <img className="roster-team-logo" src={selectedTeam.logoUrl} alt="" />}<h3>{selectedTeam.name}</h3></div></div><span>{roster.length} rostered</span></div>
          {selectedTeam.photoUrl ? <img className="team-roster-photo" src={selectedTeam.photoUrl} alt={`${selectedTeam.name} team`} loading="lazy" referrerPolicy="no-referrer" onError={event => { event.currentTarget.hidden = true; }} /> : <div className="team-photo-pending">TEAM PHOTO WILL APPEAR HERE</div>}
          {selectedTeam.commander && <article className="roster-member roster-leader"><ProfileAvatar key={`${selectedTeam.id}-roster-leader`} name={selectedTeam.commander} src={selectedTeam.leaderPhotoUrl} leader /><div><strong>{selectedTeam.commander}</strong><small>TEAM LEADER{selectedTeam.leaderPortfolio ? ` · ${selectedTeam.leaderPortfolio}` : ""} · CONTRIBUTOR</small></div></article>}
          {roster.filter(member => !member.isLeader).length === 0 ? <PanelEmpty>NO REGISTERED PARTICIPANTS IN THIS UNIT</PanelEmpty> : roster.filter(member => !member.isLeader).map(member => <article className="roster-member" key={member.id}><ProfileAvatar name={member.name} src={member.photoUrl} /><div><strong>{member.name}</strong><small>{member.portfolio || "PORTFOLIO NOT LISTED"}</small></div></article>)}
        </div>}
      </>}
    </section>
  );
}

function TopSurvivors({ data }: { data: OnlineCampaignData }) {
  if (!data.individualRankings.length) return <PanelEmpty>TOP SURVIVORS WILL APPEAR AFTER VERIFIED CONTRIBUTIONS ARE RECORDED</PanelEmpty>;
  return <div className="survivor-grid">{data.individualRankings.slice(0, 5).map(member => <article className="survivor-card" key={member.memberId}><span className="survivor-rank">#{String(member.rank).padStart(2, "0")}</span><ProfileAvatar name={member.memberName} src={member.photoUrl} /><div className="survivor-info"><strong>{member.memberName}</strong><span>{member.teamName}</span><small>{member.portfolio || "PORTFOLIO NOT LISTED"}</small></div><b className="survivor-points">{formatNumber(member.points)}<small>POINTS</small></b></article>)}</div>;
}

function RegistrationStatus({ data }: { data: OnlineCampaignData }) {
  const stats = data.registrationStats;
  if (!stats) return null;
  return <section className="dashboard-panel registration-panel" aria-labelledby="registration-title"><div className="dashboard-section-heading"><div><p className="section-kicker">INTAKE MONITOR</p><h2 id="registration-title">REGISTRATION STATUS</h2></div><span className="panel-mark">LIVE</span></div><div className="registration-stats">{[["TOTAL REGISTERED", stats.total], ["ALLOCATED", stats.allocated], ["PENDING", stats.pending], ["REQUIRES REVIEW", stats.review]].map(([label, value]) => <div className="registration-stat" key={String(label)}><strong>{formatNumber(Number(value))}</strong><span>{label}</span></div>)}</div></section>;
}

const RECRUITMENT_UNLOCK = new Date(RECRUITMENT_CONFIG.unlockTimestamp).getTime();
const STONE_COLORS = ["#39a8ff", "#ffcc3e", "#ff4e56", "#c478ff", "#ff9a38"];

function RecruitmentStone() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const update = () => setNow(Date.now());
    update();
    const interval = window.setInterval(update, 1000);
    return () => window.clearInterval(interval);
  }, []);

  const seconds = now === null ? null : Math.max(0, Math.floor((RECRUITMENT_UNLOCK - now) / 1000));
  const countdown = seconds === null ? "UNLOCKS DEC 15, 2026" : seconds === 0 ? "RECRUITMENT OPEN" : `UNLOCKS IN ${Math.floor(seconds / 86400)}D ${String(Math.floor(seconds / 3600) % 24).padStart(2, "0")}H ${String(Math.floor(seconds / 60) % 60).padStart(2, "0")}M ${String(seconds % 60).padStart(2, "0")}S`;
  return (
    <div className={`relic-node recruitment-node ${seconds === 0 ? "recruitment-open" : "recruitment-locked"}`} style={{ left: "50%", top: "1%", "--stone-progress": seconds === 0 ? 100 : 0 } as React.CSSProperties} tabIndex={0} role="group" aria-label={`Recruitments, Time Stone. ${countdown}`}>
      <span className="relic-name">RECRUITMENTS</span>
      <span className="relic-gem stone-time" aria-hidden="true" />
      <span className="relic-tooltip"><strong>TIME STONE ? RECRUITMENTS</strong><span>{seconds === 0 ? "RECRUITMENT OPEN" : "ACCESS LOCKED"}</span><span>{countdown}</span></span>
    </div>
  );
}

function TargetRelicWheel({ targets }: { targets: CampaignTarget[] }) {
  const spacing = 360 / (targets.length + 1);
  return (
    <div className="relic-stage">
      <div className="relic-wheel" aria-label="Shared target progress represented by charged stones around a rotating mystic circle">
        <div className="mystic-circle" aria-hidden="true"><img src="/doctor-strange-circle-cutout.png" alt="" /></div>
        <div className="ember-field" aria-hidden="true" />
        <div className="ember-field ember-field-far" aria-hidden="true" />
        <div className="relic-core"><span>SHARED</span><strong>CONVERGENCE</strong><small>VERIFIED ENERGY</small></div>
        <RecruitmentStone />
        {targets.length === 0 && <span className="relic-empty-note">NO ACTIVE TARGETS CONFIGURED</span>}
        {targets.map((target, index) => {
          const angle = (-90 + spacing * (index + 1)) * Math.PI / 180;
          const left = 50 + Math.cos(angle) * 49;
          const top = 50 + Math.sin(angle) * 49;
          const percent = target.progressPercent === null ? 0 : Math.min(100, Math.max(0, target.progressPercent));
          const stoneIndex = [0, 1, 2, 3, 5][index % 5];
          const color = STONE_COLORS[stoneIndex];
          const detail = target.targetValue === null ? "TARGET NOT CONFIGURED" : `${formatAmount(target.currentValue, target.unit, target.type)} / ${formatAmount(target.targetValue, target.unit, target.type)}`;
          const progressLabel = target.progressPercent === null ? "PROGRESS NOT CONFIGURED" : `${Math.round(percent)}% COMPLETE`;
          return (
            <div className={`relic-node target-relic target-relic-${target.status.toLowerCase().replace(/\s+/g, "-")}`} key={target.id} style={{ left: `${left}%`, top: `${top}%`, "--stone-color": color } as React.CSSProperties} tabIndex={0} role="group" aria-label={`${target.name}: ${target.status}, ${detail}, ${progressLabel}`}>
              <span className="relic-name">{target.name}</span>
              <span className="relic-gem" style={{ backgroundPosition: `${stoneIndex * 20}% center`, filter: `grayscale(${35 - percent * 0.35}%) brightness(${0.76 + percent * 0.0034}) saturate(${0.85 + percent * 0.0035}) drop-shadow(0 0 ${4 + percent * 0.09}px ${color})` }} aria-hidden="true" />
              <span className="relic-tooltip"><strong>{target.name}</strong><span>{target.status}</span><span>{detail}</span><span>{progressLabel}</span></span>
            </div>
          );
        })}
      </div>
      <p className="relic-hint">HOVER OR FOCUS A STONE TO VIEW ITS TARGET STATUS</p>
    </div>
  );
}

function TeamRankings({ data }: { data: OnlineCampaignData }) {
  if (data.verifiedContributionCount === 0) {
    return <PanelEmpty>RANKINGS WILL APPEAR AFTER THE FIRST VERIFIED CONTRIBUTION</PanelEmpty>;
  }
  if (data.teamRankings.length === 0) return <PanelEmpty>NO ACTIVE TEAMS CONFIGURED</PanelEmpty>;

  return (
    <ol className="ranking-list">
      {data.teamRankings.map((team: TeamRanking) => (
        <li className="ranking-row" key={team.teamId}>
          <span className="ranking-position">{String(team.rank).padStart(2, "0")}</span>
          <span className="ranking-name-block"><strong>{team.teamName}</strong><small>{team.commander || "COMMANDER NOT SET"}</small></span>
          <span className="ranking-score"><strong>{formatNumber(team.points)}</strong><small>POINTS</small></span>
        </li>
      ))}
    </ol>
  );
}

function IndividualRankings({ data }: { data: OnlineCampaignData }) {
  if (data.verifiedContributionCount === 0) {
    return <PanelEmpty>RANKINGS WILL APPEAR AFTER THE FIRST VERIFIED CONTRIBUTION</PanelEmpty>;
  }
  if (data.individualRankings.length === 0) return <PanelEmpty>NO MEMBER ATTRIBUTIONS RECORDED</PanelEmpty>;

  return (
    <ol className="ranking-list individual-list">
      {data.individualRankings.map((member: IndividualRanking) => (
        <li className="ranking-row" key={member.memberId}>
          <span className="ranking-position">{String(member.rank).padStart(2, "0")}</span>
          <span className="ranking-name-block"><strong>{member.memberName}</strong><small>{member.teamName}</small></span>
          <span className="ranking-contributions"><strong>{member.contributionCount}</strong><small>RECORDS</small></span>
          <span className="ranking-score"><strong>{formatNumber(member.points)}</strong><small>POINTS</small></span>
        </li>
      ))}
    </ol>
  );
}

function ContributionsFeed({ data }: { data: OnlineCampaignData }) {
  if (data.verifiedContributionCount === 0 || data.recentContributions.length === 0) {
    return <PanelEmpty>NO VERIFIED ACTIVITY</PanelEmpty>;
  }

  return (
    <div className="activity-list">
      {data.recentContributions.map((entry) => (
        <article className="activity-row" key={entry.id}>
          <div className="activity-person"><strong>{entry.memberName || "MEMBER NOT LISTED"}</strong><span>{entry.teamName || "TEAM NOT LISTED"}</span></div>
          <div className="activity-contribution"><strong>{entry.contributionType}</strong><span>{entry.targetName}</span></div>
          <strong className={`activity-value ${entry.value < 0 ? "activity-negative" : ""}`}>{entry.value > 0 ? "+" : ""}{formatAmount(entry.value, entry.unit, entry.contributionType.toLowerCase().includes("revenue") ? "revenue" : "")}</strong>
          <time className="activity-time" dateTime={entry.timestamp || undefined}>{relativeTime(entry.timestamp)}</time>
        </article>
      ))}
    </div>
  );
}

function LoadingState() {
  return <section className="dashboard-state loading-state" role="status"><span className="loading-orb" />CONNECTING TO DOOMSDAY COMMAND...</section>;
}

function OfflineState({ reason }: { reason: "not_configured" | "unavailable" }) {
  return (
    <section className="dashboard-state offline-state" role="status">
      <span className="offline-mark">!</span>
      <h2>CAMPAIGN DATA OFFLINE</h2>
      <p>{reason === "not_configured" ? "Google Sheets access is not configured on the server." : "Unable to retrieve the latest campaign records."}</p>
    </section>
  );
}

export default function CampaignDashboard({ onCountdownTarget }: Props) {
  const [state, setState] = useState<ViewState>({ status: "loading" });
  const [refreshToken, setRefreshToken] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let refreshTimer: number | undefined;
    let controller: AbortController | undefined;
    let refreshIntervalSeconds = DEFAULT_REFRESH_SECONDS;

    const refresh = async () => {
      controller = new AbortController();
      try {
        const response = await fetch(refreshToken ? `/api/campaign?refresh=1&ts=${Date.now()}` : "/api/campaign", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Campaign endpoint unavailable");
        const result = await response.json() as CampaignDataResponse;
        if (cancelled) return;
        refreshIntervalSeconds = result.refreshIntervalSeconds || DEFAULT_REFRESH_SECONDS;
        setState(result);
        setRefreshing(false);
        if (result.status === "online") onCountdownTarget(result.campaign.countdownTarget);
      } catch {
        if (!cancelled) { setState({ status: "offline", reason: "unavailable", refreshIntervalSeconds }); setRefreshing(false); }
      } finally {
        if (!cancelled) refreshTimer = window.setTimeout(refresh, refreshIntervalSeconds * 1000);
      }
    };

    void refresh();
    return () => {
      cancelled = true;
      controller?.abort();
      if (refreshTimer) window.clearTimeout(refreshTimer);
    };
  }, [onCountdownTarget, refreshToken]);

  return (
    <section className="command-center" aria-labelledby="command-center-title">
      <div className="command-center-heading">
        <div><p className="section-kicker">{state.status === "online" && state.campaign.name ? state.campaign.name : "LIVE CAMPAIGN FEED"}</p><h2 id="command-center-title">DASHBOARD</h2></div>
        {state.status === "online" && <div className="dashboard-controls"><p className="last-updated"><span className="status-led" /> LAST UPDATED <strong>{formatLastUpdated(state.lastUpdated)} IST</strong></p><button className="refresh-button" type="button" disabled={refreshing} onClick={() => { setRefreshing(true); setRefreshToken(token => token + 1); }}>{refreshing ? "REFRESHING…" : "↻ REFRESH"}</button></div>}
      </div>

      {state.status === "loading" ? <LoadingState /> : state.status === "offline" ? <OfflineState reason={state.reason} /> : (
        <>
          <section className="dashboard-section targets-section" aria-labelledby="targets-title">
            <div className="dashboard-section-heading"><div><p className="section-kicker">SHARED OBJECTIVES</p><h2 id="targets-title">TARGET STATUS</h2></div><span className="section-count">{String(state.targets.length).padStart(2, "0")} ACTIVE</span></div>
            <TargetRelicWheel targets={state.targets} />
            {state.verifiedContributionCount === 0 && <p className="verified-empty-note">NO VERIFIED CONTRIBUTIONS YET — CAMPAIGN RECORDS WILL APPEAR HERE ONCE THE FIRST CONTRIBUTION IS VERIFIED.</p>}
          </section>

          <TeamOverview data={state} />
          <RegistrationStatus data={state} />
          <section className="dashboard-panel survivors-panel" aria-labelledby="survivors-title"><div className="dashboard-section-heading"><div><p className="section-kicker">VERIFIED CONTRIBUTION LEADERS</p><h2 id="survivors-title">TOP SURVIVORS</h2></div><span className="panel-mark">TOP 05</span></div><TopSurvivors data={state} /></section>

          <div className="ranking-grid">
            <section className="dashboard-panel" aria-labelledby="team-rankings-title">
              <div className="dashboard-section-heading"><div><p className="section-kicker">ENTITY WIDE</p><h2 id="team-rankings-title">TEAM RANKINGS</h2></div><span className="panel-mark">01</span></div>
              <TeamRankings data={state} />
            </section>
            <section className="dashboard-panel" aria-labelledby="individual-rankings-title">
              <div className="dashboard-section-heading"><div><p className="section-kicker">VERIFIED CONTRIBUTORS</p><h2 id="individual-rankings-title">INDIVIDUAL RANKINGS</h2></div><span className="panel-mark">02</span></div>
              <IndividualRankings data={state} />
            </section>
          </div>

          <section className="dashboard-panel activity-panel" aria-labelledby="activity-title">
            <div className="dashboard-section-heading"><div><p className="section-kicker">AUDITABLE CAMPAIGN RECORDS</p><h2 id="activity-title">RECENT VERIFIED CONTRIBUTIONS</h2></div><span className="panel-mark">{String(state.recentContributions.length).padStart(2, "0")}</span></div>
            <ContributionsFeed data={state} />
          </section>
          <p className="refresh-note">RECORDS REFRESH EVERY {state.refreshIntervalSeconds} SECONDS · SCORES DERIVED FROM VERIFIED CONTRIBUTIONS</p>
        </>
      )}
    </section>
  );
}
