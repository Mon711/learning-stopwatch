import { getLogAccess } from '@/app/log-access';
import { database } from '@/db';
import { scheduleRequest, allowsSchedule } from '@/lib/schedule-store';
import { PlanError } from '@/lib/schedule';
export const dynamic = 'force-dynamic';
export async function POST(request: Request) {
  const reply = (value: unknown, status = 200) =>
    Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
  const access = await getLogAccess();
  if (!access) return reply({ error: 'Sign in required.' }, 401);
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return reply({ error: 'Invalid origin.' }, 403);
  const name = new URL(request.url).searchParams.get('tool');
  if (!name || !['get_schedule', 'change_schedule', 'preview_schedule'].includes(name))
    return reply({ error: 'Unknown operation.' }, 400);
  if (!allowsSchedule(access, name)) return reply({ error: 'Owner access required.' }, 403);
  try {
    return reply(await scheduleRequest(database(), access, name, await request.json()));
  } catch (e) {
    if (e instanceof SyntaxError) return reply({ error: 'Invalid JSON.' }, 400);
    if (e instanceof PlanError) return reply({ error: e.message }, 409);
    return reply({ error: 'Could not confirm. Retry the same request.' }, 503);
  }
}
