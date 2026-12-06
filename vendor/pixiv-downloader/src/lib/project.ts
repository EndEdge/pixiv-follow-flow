export const isFlowProject = Boolean(globalThis.PFFI18n);
export const upstreamRepository = 'https://github.com/drunkg00se/Pixiv-Downloader';
export const projectRepository = isFlowProject
  ? 'https://github.com/EndEdge/pixiv-follow-flow'
  : upstreamRepository;
export const projectIssues = projectRepository + '/issues';
