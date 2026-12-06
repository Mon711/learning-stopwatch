import { getWorkspaceAccess } from '@/app/log-access';
import { withLogWriteAccess } from '@/lib/log-access';
import { database } from '@/db';
import { handleAreaWrite } from '@/lib/areas-api';
export const dynamic='force-dynamic';
export async function POST(request:Request){const access=await getWorkspaceAccess(request);if(access instanceof Response)return access;return withLogWriteAccess(access,owner=>handleAreaWrite(request,owner,database));}
