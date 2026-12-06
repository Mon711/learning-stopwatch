import { getWorkspaceAccess } from '@/app/log-access';
import { withLogWriteAccess } from '@/lib/log-access';
import { database } from '@/db';
import { handleCourseWrite } from '@/lib/courses-api';
export const dynamic='force-dynamic';
async function write(request:Request){const access=await getWorkspaceAccess(request);if(access instanceof Response)return access;return withLogWriteAccess(access,owner=>handleCourseWrite(request,owner,database));}
export const POST=write;
export const PATCH=write;
