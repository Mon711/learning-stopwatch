import WorkspaceShell from './workspace-shell';
import { getLogAccess } from './log-access';
import { canReadWork } from '@/lib/log-access';
export const dynamic = 'force-dynamic';
export default async function Home(){
 const access = await getLogAccess();
 return <WorkspaceShell scheduler={!!access?.scheduleOwner||!!access?.readOnly} owner={access?.ownerId??null} readOnly={access?.readOnly??false} ownerName={access?.ownerName??null} allowWork={canReadWork(access)}/>;
}
