import { handlePeerMarketRequest, PeerMarketEnv } from './_router';

export const onRequest: PagesFunction<PeerMarketEnv> = async (context) => {
  const rawPath = context.params.path;
  const segments = Array.isArray(rawPath)
    ? rawPath.map(String)
    : typeof rawPath === 'string' && rawPath
      ? rawPath.split('/').filter(Boolean)
      : [];
  return handlePeerMarketRequest({ request: context.request, env: context.env }, segments);
};
