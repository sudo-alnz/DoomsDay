import type { Metadata } from "next";
import AdminLogin from "./admin-login";

export const metadata: Metadata = { title: "Organizer Login | DOOMSDAY", robots: { index: false, follow: false } };

export default function AdminLoginPage() {
  return <AdminLogin />;
}
