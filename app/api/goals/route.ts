import { getLogAccess } from '@/app/log-access';
import { withLogWriteAccess } from '@/lib/log-access';
import { database } from '@/db';
import { handleGoalsRead, handleGoalsWrite } from '@/lib/goals-api';
export const dynamic = 'force-dynamic';
function workspaceError(request: Request) {
 const workspace = new URL(request.url).searchParams.get('workspace');
 return workspace !== null && workspace !== 'personal'
  ? Response.json({error:'Goals are available in Personal.'}, {status:400,headers:{'Cache-Control':'no-store'}})
  : null;
}
export async function GET(request: Request) {
 return workspaceError(request) ?? handleGoalsRead((await getLogAccess())?.ownerId ?? null, database);
}
export async function POST(request: Request) {
 return workspaceError(request) ?? withLogWriteAccess(await getLogAccess(), owner => handleGoalsWrite(request, owner, database));
}
