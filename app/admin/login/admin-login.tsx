"use client";

import { FormEvent, useState } from "react";

export default function AdminLogin() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/admin/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "Login failed.");
      window.location.assign("/admin");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to sign in.");
      setPassword("");
    } finally { setBusy(false); }
  }

  return <main className="admin-shell">
    <a className="admin-back-link" href="/">← PUBLIC CAMPAIGN</a>
    <section className="admin-login-card">
      <p className="section-kicker">RESTRICTED ACCESS</p>
      <h1>ORGANIZER LOGIN</h1>
      <p className="admin-subtitle">Sign in to enter verified campaign contributions.</p>
      <form onSubmit={submit} className="admin-form">
        <label>USERNAME<input autoComplete="username" value={username} onChange={event => setUsername(event.target.value)} required /></label>
        <label>PASSWORD<input type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required /></label>
        {message && <p className="admin-message admin-message-error" role="alert">{message}</p>}
        <button className="admin-primary-button" type="submit" disabled={busy}>{busy ? "AUTHENTICATING…" : "ENTER CONSOLE"}</button>
      </form>
    </section>
  </main>;
}
