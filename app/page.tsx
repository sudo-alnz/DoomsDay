import CountdownDisplay from "./countdown-display";

export const dynamic = "force-dynamic";

export default function Home() {
  const initialNow = Date.now();
  return <CountdownDisplay initialNow={initialNow} />;
}
