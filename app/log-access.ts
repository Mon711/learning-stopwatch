import { env } from 'cloudflare:workers';
import { getChatGPTUser } from './chatgpt-auth';
import { resolveLogAccess, resolveWorkspaceAccess } from '@/lib/log-access';

export async function getLogAccess() {
  const access=resolveLogAccess(await getChatGPTUser(), {
    ownerId: env.LEARNING_SHARED_OWNER_ID,
    viewerEmail: env.LEARNING_SHARED_VIEWER_EMAIL,
    workViewerEmail: env.LEARNING_SHARED_WORK_VIEWER_EMAIL,
    ownerName: env.LEARNING_SHARED_OWNER_NAME,
  });
  // Only the portable dev server supplies the synthetic loopback identity.
  const owner = env.LEARNING_SHARED_OWNER_ID?.trim() ||
    (process.env.NODE_ENV === 'development' ? 'local_seedy' : '');
  return access && {...access, scheduleOwner: !access.readOnly && access.ownerId === owner};
}

export async function getWorkspaceAccess(request: Request) {
  return resolveWorkspaceAccess(await getLogAccess(), new URL(request.url).searchParams.get('workspace'));
}
