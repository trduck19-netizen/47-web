import { handleSponsoredRequest, type SponsoredEnv } from './_router';

export const onRequest: PagesFunction<SponsoredEnv> = async (context) => {
  const rawPath = context.params.path;
  const segments = Array.isArray(rawPath)
    ? rawPath.map(String)
    : typeof rawPath === 'string' && rawPath
      ? rawPath.split('/').filter(Boolean)
      : [];
  return handleSponsoredRequest({ request: context.request, env: context.env }, segments);
};
