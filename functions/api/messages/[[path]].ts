import { handlePortalMessagingRequest } from './_router';

export const onRequest: PagesFunction<any> = async (context) => {
  const url = new URL(context.request.url);
  const segs = url.pathname.replace(/^\/api\/messages\/?/, '').split('/').filter(Boolean);
  return await handlePortalMessagingRequest('BUYER', context as any, segs);
};
