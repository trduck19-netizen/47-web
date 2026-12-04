import { CORS_HEADERS, Env } from '../../services/mission_service';
import { calculateCarrierFee } from '../../services/shipping_carrier_service';

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * GET / POST /api/shipping/calculate-fee
 * Tính cước phí vận chuyển thời gian thực từ API mạng hãng bưu chính (GHTK / GHN / Viettel Post)
 * Đọc token tự động theo thứ tự ưu tiên: Cloudflare Environment Variables > D1 AES-256-GCM Encrypted Config
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  return handleCalculateFee(context);
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  return handleCalculateFee(context);
};

async function handleCalculateFee(context: EventContext<Env, any, any>): Promise<Response> {
  const { request, env } = context;

  try {
    const url = new URL(request.url);
    let params: any = {};

    if (request.method === 'POST') {
      try {
        params = await request.json();
      } catch {
        params = {};
      }
    } else {
      params = {
        carrier: url.searchParams.get('carrier'),
        pick_province: url.searchParams.get('pick_province'),
        pick_district: url.searchParams.get('pick_district'),
        province: url.searchParams.get('province'),
        district: url.searchParams.get('district'),
        address: url.searchParams.get('address'),
        weight: url.searchParams.get('weight'),
        value: url.searchParams.get('value'),
        to_district_id: url.searchParams.get('to_district_id'),
        to_ward_code: url.searchParams.get('to_ward_code'),
        from_district_id: url.searchParams.get('from_district_id'),
        service_type_id: url.searchParams.get('service_type_id'),
      };
    }

    const result = await calculateCarrierFee(env as any, {
      carrier: params.carrier || 'GHTK',
      pickProvince: params.pick_province || params.pickProvince,
      pickDistrict: params.pick_district || params.pickDistrict,
      province: params.province,
      district: params.district,
      address: params.address,
      weightGrams: params.weight ? parseInt(String(params.weight), 10) : 500,
      orderValueVnd: params.value ? parseInt(String(params.value), 10) : 100000,
      toDistrictId: params.to_district_id ? parseInt(String(params.to_district_id), 10) : undefined,
      toWardCode: params.to_ward_code || undefined,
      fromDistrictId: params.from_district_id ? parseInt(String(params.from_district_id), 10) : undefined,
      serviceTypeId: params.service_type_id ? parseInt(String(params.service_type_id), 10) : undefined,
    });

    return new Response(JSON.stringify(result.payload), {
      status: result.httpStatus,
      headers: CORS_HEADERS,
    });
  } catch (error: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: error?.message || 'Lỗi khi tính cước vận chuyển.',
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
}
