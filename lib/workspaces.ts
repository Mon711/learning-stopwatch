export type Workspace = 'personal' | 'work';

const workPrefix = 'work:';
export const workOwner = (owner: string) => workPrefix + owner;
export const isWorkOwner = (owner: string) => owner.startsWith(workPrefix);
export const otherWorkspaceOwner = (owner: string) => isWorkOwner(owner)
  ? owner.slice(workPrefix.length)
  : workOwner(owner);

export function workspaceApi(path: string, work: boolean) {
  return work ? path + '?workspace=work' : path;
}

export function workspaceLink(workspace: Workspace, page: string) {
  return '#' + workspace + '/' + page;
}
