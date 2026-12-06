"use client";

import { useCallback, useEffect, useState } from "react";
import CampaignDashboard from "./campaign-dashboard";
import { INCURSION_CONFIG } from "./campaign-config";

type Countdown = { months: number; days: number; hours: number; minutes: number; seconds: number };
type Props = { initialNow: number };

const targetDateFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: INCURSION_CONFIG.timeZone,
  day: "2-digit",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZoneName: "short",
});
const zonedDateTime = new Intl.DateTimeFormat("en-CA-u-ca-gregory-nu-latn", {
  timeZone: INCURSION_CONFIG.timeZone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

type ZonedParts = { year: number; month: number; day: number; hour: number; minute: number; second: number };

function getZonedParts(timestamp: number): ZonedParts {
  const values = Object.fromEntries(
    zonedDateTime.formatToParts(new Date(timestamp)).map(({ type, value }) => [type, Number(value)]),
  );
  return {
    year: values.year,
    month: values.month,
    day: values.day,
    hour: values.hour,
    minute: values.minute,
    second: values.second,
  };
}

function fromZonedParts(parts: ZonedParts, milliseconds: number): number {
  const desiredAsUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second, milliseconds);
  let guess = desiredAsUtc;

  // Resolve the timezone offset from the configured campaign zone, not the visitor's device zone.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const observed = getZonedParts(guess);
    const observedAsUtc = Date.UTC(observed.year, observed.month - 1, observed.day, observed.hour, observed.minute, observed.second, new Date(guess).getUTCMilliseconds());
    guess += desiredAsUtc - observedAsUtc;
  }

  return guess;
}

function addCalendarMonths(timestamp: number, months: number): number {
  const current = getZonedParts(timestamp);
  const monthIndex = current.year * 12 + current.month - 1 + months;
  const year = Math.floor(monthIndex / 12);
  const month = ((monthIndex % 12) + 12) % 12 + 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();

  return fromZonedParts(
    { ...current, year, month, day: Math.min(current.day, lastDay) },
    new Date(timestamp).getUTCMilliseconds(),
  );
}

function getCountdown(now: number, targetTimestamp: string): Countdown | null {
  const targetTime = new Date(targetTimestamp).getTime();
  const remaining = targetTime - now;
  if (remaining <= 0) return null;

  const currentParts = getZonedParts(now);
  const targetParts = getZonedParts(targetTime);
  let months = Math.max(0, (targetParts.year - currentParts.year) * 12 + targetParts.month - currentParts.month);
  while (months > 0 && addCalendarMonths(now, months) > targetTime) months -= 1;

  const monthAnchor = addCalendarMonths(now, months);
  const totalSeconds = Math.ceil((targetTime - monthAnchor) / 1000);
  return {
    months,
    days: Math.floor(totalSeconds / 86_400),
    hours: Math.floor((totalSeconds % 86_400) / 3_600),
    minutes: Math.floor((totalSeconds % 3_600) / 60),
    seconds: totalSeconds % 60,
  };
}

const units: { key: keyof Countdown; label: string }[] = [
  { key: "months", label: "Months" },
  { key: "days", label: "Days" },
  { key: "hours", label: "Hours" },
  { key: "minutes", label: "Minutes" },
  { key: "seconds", label: "Seconds" },
];

export default function CountdownDisplay({ initialNow }: Props) {
  const [targetTimestamp, setTargetTimestamp] = useState<string>(INCURSION_CONFIG.targetTimestamp);
  const [countdown, setCountdown] = useState<Countdown | null>(() => getCountdown(initialNow, INCURSION_CONFIG.targetTimestamp));
  const active = countdown === null;
  const targetDate = targetDateFormatter.format(new Date(targetTimestamp));

  const handleCountdownTarget = useCallback((target: string | null) => {
    setTargetTimestamp(target || INCURSION_CONFIG.targetTimestamp);
  }, []);

  useEffect(() => {
    const update = () => setCountdown(getCountdown(Date.now(), targetTimestamp));
    update();
    const interval = window.setInterval(update, 1000);
    return () => window.clearInterval(interval);
  }, [targetTimestamp]);

  return (
    <main className="war-room">
      <section className="incursion-hero">
        <div className="reactor-scene" aria-hidden="true" />
        <div className="atmosphere" aria-hidden="true" />
        <div className="scan-lines" aria-hidden="true" />

        <section className="countdown-display" aria-labelledby="hero-title">
        <p className="signal-label"><span /> EMERGENCY SIGNAL / AMARAVATI <span /></p>
        <h1 id="hero-title">{active ? "THE INCURSION IS ACTIVE" : "DOOMSDAY IS COMING"}</h1>

        {active ? (
          <div className="live-state" role="status" aria-live="polite">
            <span className="live-pulse" /> INCURSION ACTIVE <span className="live-divider">/</span> CAMPAIGN LIVE
          </div>
        ) : (
          <div
            className="countdown"
            role="timer"
            aria-label={`${countdown.months} months, ${countdown.days} days, ${countdown.hours} hours, ${countdown.minutes} minutes, ${countdown.seconds} seconds until the Incursion`}
          >
            {units.map(({ key, label }, index) => (
              <div className={`time-unit time-unit-${key}`} key={key}>
                <div className="time-value">{String(countdown[key]).padStart(2, "0")}</div>
                <div className="time-label">{label}</div>
                {index < units.length - 1 && <span className="time-separator" aria-hidden="true">:</span>}
              </div>
            ))}
          </div>
        )}

        <p className="target-time"><span className="target-marker" aria-hidden="true" /> INCURSION AT <strong>{targetDate}</strong></p>
        </section>

        <div className="frame-mark frame-top-left" aria-hidden="true" />
        <div className="frame-mark frame-top-right" aria-hidden="true" />
        <div className="frame-mark frame-bottom-left" aria-hidden="true" />
        <div className="frame-mark frame-bottom-right" aria-hidden="true" />
        <p className="scene-code" aria-hidden="true">AMR / DEFCON 01</p>
      </section>
      <CampaignDashboard onCountdownTarget={handleCountdownTarget} />
    </main>
  );
}
