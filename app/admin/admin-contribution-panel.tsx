"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import type { CampaignMember, CampaignTarget } from "../../lib/campaign/types";

type AdminData = { members: CampaignMember[]; targets: CampaignTarget[]; lastUpdated: string };

export default function AdminContributionPanel() {
  const [data, setData] = useState<AdminData | null>(null);
  const [memberId, setMemberId] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [memberPickerOpen, setMemberPickerOpen] = useState(false);
  const [targetId, setTargetId] = useState("");
  const [value, setValue] = useState("");
  const [submissionId, setSubmissionId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/contributions", { cache: "no-store" });
      const result = await response.json() as AdminData & { error?: string };
      if (response.status === 401) { window.location.assign("/admin/login"); return; }
      if (!response.ok) throw new Error(result.error || "Campaign records could not be loaded.");
      setData(result);
      setMemberId(current => result.members.some(member => member.id === current) ? current : result.members[0]?.id || "");
      setMemberSearch("");
      setTargetId(current => result.targets.some(target => target.id === current) ? current : result.targets[0]?.id || "");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Campaign records could not be loaded.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!memberId) {
      setError("Search for and select a campaign member before recording the contribution.");
      return;
    }
    setSaving(true);
    setMessage("");
    setError("");
    try {
      const currentSubmissionId = submissionId || crypto.randomUUID();
      setSubmissionId(currentSubmissionId);
      const response = await fetch("/api/admin/contributions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId, targetId, value: Number(value), submissionId: currentSubmissionId }),
      });
      const result = await response.json() as { error?: string; duplicate?: boolean };
      if (response.status === 401) { window.location.assign("/admin/login"); return; }
      if (!response.ok) throw new Error(result.error || "Contribution could not be recorded.");
      setMessage(result.duplicate ? "This entry was already saved." : "Contribution recorded as VERIFIED.");
      setValue("");
      setSubmissionId("");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Contribution could not be recorded.");
    } finally { setSaving(false); }
  }

  async function logout() {
    await fetch("/api/admin/session", { method: "DELETE" });
    window.location.assign("/admin/login");
  }

  const selectedTarget = data?.targets.find(target => target.id === targetId);
  const selectedMember = data?.members.find(member => member.id === memberId);
  const normalizedSearch = memberSearch.trim().toLocaleLowerCase();
  const matchingMembers = (data?.members || []).filter(member => {
    if (!normalizedSearch) return true;
    return [member.name, member.teamName, member.portfolio, member.isLeader ? "team leader" : ""]
      .some(value => value.toLocaleLowerCase().includes(normalizedSearch));
  }).slice(0, 25);
  return <main className="admin-shell admin-console-shell">
    <header className="admin-console-header">
      <div><p className="section-kicker">RESTRICTED ORGANIZER AREA</p><h1>CONTRIBUTION CONSOLE</h1><p className="admin-subtitle">Entries saved here are marked verified and immediately feed the public campaign totals.</p></div>
      <div className="admin-header-actions"><a href="/">PUBLIC CAMPAIGN ↗</a><button type="button" onClick={logout}>SIGN OUT</button></div>
    </header>
    <section className="admin-workspace">
      <div className="admin-workspace-heading"><div><p className="section-kicker">SHEET-BACKED ENTRY</p><h2>RECORD VERIFIED CONTRIBUTION</h2></div><button className="admin-secondary-button" type="button" onClick={() => void refresh()} disabled={loading}>{loading ? "REFRESHING…" : "↻ REFRESH ROSTER"}</button></div>
      {loading && !data ? <p className="admin-empty">LOADING ALLOCATED MEMBERS AND ACTIVE TARGETS…</p> : error && !data ? <p className="admin-message admin-message-error" role="alert">{error}</p> : !data ? <p className="admin-empty">CAMPAIGN DATA IS UNAVAILABLE.</p> : data.members.length === 0 || data.targets.length === 0 ? <p className="admin-empty">{data.members.length === 0 ? "NO ALLOCATED MEMBERS ARE AVAILABLE." : "NO ACTIVE TARGETS ARE CONFIGURED."}</p> : <form className="admin-form admin-contribution-form" onSubmit={submit}>
        <div className="admin-member-picker"><label htmlFor="campaign-member-search">CAMPAIGN MEMBER</label><div className="admin-member-search-wrap"><input id="campaign-member-search" type="search" role="combobox" aria-autocomplete="list" aria-expanded={memberPickerOpen} aria-controls="campaign-member-results" autoComplete="off" placeholder={selectedMember ? "Search to change selected member" : "Search by name, team, or portfolio"} value={memberSearch} onFocus={() => setMemberPickerOpen(true)} onBlur={() => window.setTimeout(() => setMemberPickerOpen(false), 120)} onChange={event => { setMemberSearch(event.target.value); setMemberId(""); setMemberPickerOpen(true); }} />{memberPickerOpen && <ul className="admin-member-results" id="campaign-member-results" role="listbox">{matchingMembers.length ? matchingMembers.map(member => <li key={member.id}><button type="button" role="option" aria-selected={member.id === memberId} onMouseDown={event => event.preventDefault()} onClick={() => { setMemberId(member.id); setMemberSearch(""); setMemberPickerOpen(false); setError(""); }}>{member.name}<small>{member.teamName}{member.isLeader ? " · TEAM LEADER" : member.portfolio ? ` · ${member.portfolio}` : ""}</small></button></li>) : <li className="admin-member-no-results">NO MATCHING CAMPAIGN MEMBERS</li>}</ul>}</div>{selectedMember && !memberSearch && <p className="admin-selected-member">Selected: {selectedMember.name}{selectedMember.isLeader ? " · TEAM LEADER" : ` · ${selectedMember.teamName}`}</p>}</div>
        <label>CAMPAIGN TARGET<select value={targetId} onChange={event => setTargetId(event.target.value)} required>{data.targets.map(target => <option value={target.id} key={target.id}>{target.name}{target.unit ? ` (${target.unit})` : ""}</option>)}</select></label>
        <label>VERIFIED VALUE<input type="number" min="0.01" step="any" inputMode="decimal" value={value} onChange={event => setValue(event.target.value)} required /></label>
        {selectedTarget && <p className="admin-field-hint">Value is recorded in {selectedTarget.unit || "the target’s configured unit"}. Only this organizer-authenticated entry will be marked verified.</p>}
        {message && <p className="admin-message admin-message-success" role="status">{message}</p>}
        {error && <p className="admin-message admin-message-error" role="alert">{error}</p>}
        <button className="admin-primary-button" type="submit" disabled={saving || loading || !memberId}>{saving ? "SAVING VERIFIED ENTRY…" : "RECORD CONTRIBUTION"}</button>
      </form>}
      <p className="admin-footnote">The record is written to the campaign Contributions sheet. No proof notes or private evidence are collected by this page.</p>
    </section>
    <p className="admin-footer-note">AUTHORIZED ORGANIZER SESSION · AUTOMATIC SIGN-OUT AFTER 8 HOURS</p>
  </main>;
}
