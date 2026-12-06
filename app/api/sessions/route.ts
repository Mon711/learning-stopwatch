import { getWorkspaceAccess } from '@/app/log-access';
import { withLogWriteAccess } from '@/lib/log-access';
import { database } from '@/db';
import { handleSessionRead,handleSessionWrite } from '@/lib/session-api';
export const dynamic='force-dynamic';
export async function GET(request:Request){const access=await getWorkspaceAccess(request);return access instanceof Response?access:handleSessionRead(access?.ownerId??null,database);}
export async function POST(request:Request){const access=await getWorkspaceAccess(request);if(access instanceof Response)return access;return withLogWriteAccess(access,owner=>handleSessionWrite(request,owner,database));}
