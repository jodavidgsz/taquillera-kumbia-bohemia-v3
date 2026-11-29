import { getCurrentRole } from '@/lib/auth';
import AdminDashboardClient from '@/components/AdminDashboardClient';

export const dynamic = 'force-dynamic';

export default async function AdminPage() {
  const role = await getCurrentRole();
  return <AdminDashboardClient initialAuthorized={role === 'ADMIN'} />;
}
