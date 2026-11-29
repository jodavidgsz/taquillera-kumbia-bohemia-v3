import { getCurrentRole } from '@/lib/auth';
import DoorScannerClient from '@/components/DoorScannerClient';

export const dynamic = 'force-dynamic';

export default async function DoorPage() {
  const role = await getCurrentRole();
  const authorized = role === 'ADMIN' || role === 'DOOR';
  return <DoorScannerClient initialAuthorized={authorized} />;
}
