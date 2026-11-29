import { handlePortalMessagingRequest } from '../../messages/_router';

export const onRequest: PagesFunction<any> = async (context) => {
  const url = new URL(context.request.url);
  const segs = url.pathname.replace(/^\/api\/seller\/messages\/?/, '').split('/').filter(Boolean);
  return await handlePortalMessagingRequest('SELLER', context as any, segs);
};
