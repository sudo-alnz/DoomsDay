import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { hasAdminSession } from "../../lib/admin/auth";
import AdminContributionPanel from "./admin-contribution-panel";

export const metadata: Metadata = { title: "Organizer Console | DOOMSDAY", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function AdminPage() {
  if (!await hasAdminSession()) redirect("/admin/login");
  return <AdminContributionPanel />;
}
