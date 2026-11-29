import { handlePortalMessagingRequest } from '../../messages/_router';

export const onRequest: PagesFunction<any> = async (context) => {
  const url = new URL(context.request.url);
  const segs = url.pathname.replace(/^\/api\/admin\/messages\/?/, '').split('/').filter(Boolean);
  return await handlePortalMessagingRequest('ADMIN', context as any, segs);
};
