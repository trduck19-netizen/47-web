import { handleDigitalPublicRequest, DigitalPublicEnv } from './_router';

export const onRequest: PagesFunction<DigitalPublicEnv> = async (context) => {
  const pathParam = context.params.path;
  const subpath = Array.isArray(pathParam) ? pathParam.join('/') : String(pathParam || '');
  return handleDigitalPublicRequest(context.request, context.env, subpath);
};
