import { getWorkspaceAccess } from '@/app/log-access';
import { database } from '@/db';
import { handleTotalsRead } from '@/lib/totals-api';
export const dynamic = 'force-dynamic';
export async function GET(request:Request) { const access=await getWorkspaceAccess(request);return access instanceof Response?access:handleTotalsRead(access?.ownerId ?? null, database); }
