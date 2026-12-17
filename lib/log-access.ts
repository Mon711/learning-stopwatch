import { isWorkOwner, workOwner } from './workspaces';

export type LogIdentity = { userId: string; email: string };
export type LogAccess = { ownerId: string; readOnly: boolean; ownerName: string | null; scheduleOwner?:boolean; sharedWork?: true };
export type LogSharing = {
  ownerId?: string;
  viewerEmail?: string;
  workViewerEmail?: string;
  ownerName?: string;
};

// Identity comes only from Sites' verified request headers. Never accept a
// viewer email or a target owner from a URL, request body, or MCP arguments.
export function resolveLogAccess(user: LogIdentity | null, sharing: LogSharing): LogAccess | null {
  if (!user?.userId || !user.email || isWorkOwner(user.userId)) return null;
  if (sharing.viewerEmail?.split(',').some(email => email.trim().toLowerCase() === user.email.trim().toLowerCase())) {
    // An incomplete grant fails closed, including for write requests.
    if (!sharing.ownerId?.trim() || isWorkOwner(sharing.ownerId.trim())) return null;
    return {
      ownerId: sharing.ownerId.trim(), readOnly: true, ownerName: sharing.ownerName?.trim() || 'Shared learner',
      ...(sharing.workViewerEmail?.trim().toLowerCase() === user.email.trim().toLowerCase() ? { sharedWork: true as const } : {}),
    };
  }
  return { ownerId: user.userId, readOnly: false, ownerName: null };
}

export function canReadWork(access: LogAccess | null): boolean {
  return !!access && (!access.readOnly || access.sharedWork === true);
}

// The requested workspace selects a storage key for the verified account.
export function resolveWorkspaceAccess(access: LogAccess | null, workspace: unknown) {
  if (workspace === undefined || workspace === null || workspace === 'personal') return access;
  const deny = (error: string, status: number) => Response.json({error},{status,headers:{'Cache-Control':'no-store'}});
  if (workspace !== 'work') return deny('Unknown workspace.',400);
  if (!access) return deny('Please sign in to open Work.',401);
  if (!canReadWork(access)) return deny('Work has not been shared with this account.',403);
  return {...access, ownerId:workOwner(access.ownerId)};
}

// All browser mutations use this gate before reading input or touching D1.
export function withLogWriteAccess(access: LogAccess | null, write: (ownerId: string) => Promise<Response>): Promise<Response> {
  if (!access || access.readOnly) {
    return Promise.resolve(Response.json({ error: access ? 'These learning logs are shared with you as read-only.' : 'Please sign in to change your records.' }, {
      status: access ? 403 : 401, headers: { 'Cache-Control': 'no-store' },
    }));
  }
  return write(access.ownerId);
}
