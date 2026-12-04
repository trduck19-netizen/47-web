import { CORS_HEADERS, Env } from '../../services/mission_service';

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * GET / POST /api/shipping/calculate-fee
 * Tính cước phí vận chuyển thời gian thực từ API mạng hãng bưu chính (GHTK / GHN / Viettel Post)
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
        to_district_id: url.searchParams.get('to_district_id'),
        to_ward_code: url.searchParams.get('to_ward_code'),
        sender_province_id: url.searchParams.get('sender_province_id'),
        receiver_province_id: url.searchParams.get('receiver_province_id'),
        weight: url.searchParams.get('weight'),
        value: url.searchParams.get('value'),
      };
    }

    const carrier = String(params.carrier || 'GHTK').toUpperCase().trim();
    const pickProvince = String(params.pick_province || '').trim();
    const pickDistrict = String(params.pick_district || '').trim();
    const province = String(params.province || '').trim();
    const district = String(params.district || '').trim();
    const address = String(params.address || '').trim();
    const weight = Number(params.weight);
    const orderValue = Number(params.value ?? 0);
    if (!pickProvince || !pickDistrict || !province || !district || !Number.isSafeInteger(weight) || weight <= 0 ||
      !Number.isSafeInteger(orderValue) || orderValue < 0) {
      return Response.json({ success: false, code: 'SHIPPING_ADDRESS_OR_PARCEL_REQUIRED' }, { status: 422 });
    }
    // 1. XỬ LÝ HÃNG GHTK (Giao Hàng Tiết Kiệm)
    if (carrier === 'GHTK') {
      const ghtkToken = (env.GHTK_API_TOKEN || '').trim();
      const trackingLookupUrl = 'https://giaohangtietkiem.vn/tra-cuu-van-don?order=';

      if (!ghtkToken) {
        return new Response(
          JSON.stringify({
            success: false,
            configured: false,
            carrier: 'GHTK',
            carrierName: 'Giao Hàng Tiết Kiệm (GHTK Express)',
            error: 'MISSING_CARRIER_TOKEN',
            message: 'Chưa cấu hình biến môi trường GHTK_API_TOKEN trên Cloudflare Pages. Vui lòng thêm token API bưu chính chính thức vào Cloudflare Settings > Environment Variables để gọi trực tiếp mạng bưu cục GHTK.',
            trackingLookupUrl,
            requiredCredentials: [
              'GHTK_API_TOKEN: Mã token đối tác cung cấp tại trang https://khachhang.giaohangtietkiem.vn'
            ],
            timestamp: new Date().toISOString(),
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }

      // Khi có token GHTK thật: Gọi API mạng trực tiếp tới hệ thống GHTK
      try {
        const queryParams = new URLSearchParams({
          pick_province: pickProvince,
          pick_district: pickDistrict,
          province,
          district,
          address,
          weight: String(weight),
          value: String(orderValue),
          transport: 'road',
        });

        const ghtkRes = await fetch(`https://services.giaohangtietkiem.vn/services/shipment/fee?${queryParams.toString()}`, {
          method: 'GET',
          signal: AbortSignal.timeout(8000),
          headers: {
            Token: ghtkToken,
            'Content-Type': 'application/json',
          },
        });

        const ghtkData: any = await ghtkRes.json();
        if (ghtkRes.ok && ghtkData?.success && ghtkData.fee?.delivery !== false && Number.isSafeInteger(ghtkData.fee?.fee) && ghtkData.fee.fee >= 0) {
          return new Response(
            JSON.stringify({
              success: true,
              configured: true,
              carrier: 'GHTK',
              carrierName: 'Giao Hàng Tiết Kiệm (GHTK Express)',
              source: 'LIVE_GHTK_NETWORK_API',
              fee: ghtkData.fee.fee,
              insurance_fee: ghtkData.fee.insurance_fee || 0,
              delivery_type: ghtkData.fee.delivery_type,
              trackingLookupUrl,
              timestamp: new Date().toISOString(),
            }),
            { status: 200, headers: CORS_HEADERS }
          );
        } else {
          return new Response(
            JSON.stringify({
              success: false,
              configured: true,
              carrier: 'GHTK',
              source: 'LIVE_GHTK_NETWORK_API',
              error: ghtkData?.message || 'Lỗi phản hồi từ API bưu cục GHTK',
              trackingLookupUrl,
              timestamp: new Date().toISOString(),
            }),
            { status: 200, headers: CORS_HEADERS }
          );
        }
      } catch (netErr: any) {
        return new Response(
          JSON.stringify({
            success: false,
            configured: true,
            carrier: 'GHTK',
            error: `Lỗi kết nối mạng tới bưu cục GHTK: ${netErr?.message}`,
            timestamp: new Date().toISOString(),
          }),
          { status: 502, headers: CORS_HEADERS }
        );
      }
    }

    // 2. XỬ LÝ HÃNG GHN (Giao Hàng Nhanh)
    if (carrier === 'GHN') {
      const ghnToken = (env.GHN_API_TOKEN || '').trim();
      const ghnShopId = (env.GHN_SHOP_ID || '').trim();
      const trackingLookupUrl = 'https://tracking.ghn.vn/?order_code=';

      if (!ghnToken || !ghnShopId) {
        return new Response(
          JSON.stringify({
            success: false,
            configured: false,
            carrier: 'GHN',
            carrierName: 'Giao Hàng Nhanh (GHN Express)',
            error: 'MISSING_CARRIER_TOKEN',
            message: 'Chưa cấu hình biến môi trường GHN_API_TOKEN trên Cloudflare Pages. Vui lòng thêm token API GHN vào Cloudflare Settings > Environment Variables để gọi trực tiếp mạng bưu cục GHN.',
            trackingLookupUrl,
            requiredCredentials: [
              'GHN_API_TOKEN: Mã token đối tác cung cấp tại trang https://khachhang.ghn.vn',
              'GHN_SHOP_ID: Mã cửa hàng ShopId đăng ký tại GHN'
            ],
            timestamp: new Date().toISOString(),
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }

      // Khi có token GHN thật: Gọi API mạng GHN
      try {
        if (!Number.isSafeInteger(Number(params.to_district_id)) || Number(params.to_district_id) <= 0 || !params.to_ward_code) {
          return Response.json({ success: false, code: 'CARRIER_ADDRESS_MAPPING_REQUIRED' }, { status: 422 });
        }
        const ghnRes = await fetch('https://online-gateway.ghn.vn/shiip/public-api/v2/shipping-order/fee', {
          method: 'POST',
          signal: AbortSignal.timeout(8000),
          headers: {
            Token: ghnToken,
            ShopId: ghnShopId,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            service_type_id: 2, // Chuẩn thương mại điện tử
            insurance_value: orderValue,
            weight,
            to_district_id: Number(params.to_district_id),
            to_ward_code: String(params.to_ward_code),
          }),
        });
        const ghnData: any = await ghnRes.json();
        return new Response(
          JSON.stringify({
            success: ghnRes.ok && ghnData?.code === 200 && Number.isSafeInteger(ghnData.data?.total) && ghnData.data.total >= 0,
            configured: true,
            carrier: 'GHN',
            source: 'LIVE_GHN_NETWORK_API',
            data: ghnData?.data,
            trackingLookupUrl,
            timestamp: new Date().toISOString(),
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      } catch (netErr: any) {
        return new Response(
          JSON.stringify({
            success: false,
            configured: true,
            carrier: 'GHN',
            error: `Lỗi kết nối mạng tới bưu cục GHN: ${netErr?.message}`,
            timestamp: new Date().toISOString(),
          }),
          { status: 502, headers: CORS_HEADERS }
        );
      }
    }

    // 3. XỬ LÝ HÃNG VIETTEL POST (VTP / VIETTEL_POST)
    if (carrier === 'VTP' || carrier === 'VIETTEL_POST' || carrier === 'VIETTELPOST') {
      const vtpToken = (env.VIETTEL_POST_TOKEN || '').trim();
      const trackingLookupUrl = 'https://viettelpost.vn/tra-cuu-hanh-trinh-don-hang?id=';

      if (!vtpToken) {
        return new Response(
          JSON.stringify({
            success: false,
            configured: false,
            carrier: 'VTP',
            carrierName: 'Viettel Post (Bưu Chính Viettel)',
            error: 'MISSING_CARRIER_TOKEN',
            message: 'Chưa cấu hình biến môi trường VIETTEL_POST_TOKEN trên Cloudflare Pages. Vui lòng thêm token API Viettel Post vào Cloudflare Settings > Environment Variables để gọi trực tiếp mạng bưu cục Viettel Post.',
            trackingLookupUrl,
            requiredCredentials: [
              'VIETTEL_POST_TOKEN: Token API đối tác cung cấp tại trang https://partner.viettelpost.vn'
            ],
            timestamp: new Date().toISOString(),
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }

      // Khi có token Viettel Post thật: Gọi API mạng trực tiếp tới Viettel Post
      try {
        if (![params.sender_province_id, params.receiver_province_id].every(id => Number.isSafeInteger(Number(id)) && Number(id) > 0)) {
          return Response.json({ success: false, code: 'CARRIER_ADDRESS_MAPPING_REQUIRED' }, { status: 422 });
        }
        const vtpRes = await fetch('https://partner.viettelpost.vn/v2/order/getPrice', {
          method: 'POST',
          signal: AbortSignal.timeout(8000),
          headers: {
            Token: vtpToken,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            PRODUCT_WEIGHT: weight,
            PRODUCT_PRICE: orderValue,
            MONEY_COLLECTION: 0,
            ORDER_SERVICE: 'VCN', // Chuyển phát nhanh bưu chính
            SENDER_PROVINCE: Number(params.sender_province_id),
            RECEIVER_PROVINCE: Number(params.receiver_province_id),
          }),
        });

        const vtpData: any = await vtpRes.json();
        if (vtpRes.ok && vtpData?.status === 200 && vtpData.error !== true && Number.isSafeInteger(vtpData.data?.MONEY_TOTAL) && vtpData.data.MONEY_TOTAL >= 0) {
          return new Response(
            JSON.stringify({
              success: true,
              configured: true,
              carrier: 'VTP',
              carrierName: 'Viettel Post (Bưu Chính Viettel)',
              source: 'LIVE_VIETTEL_POST_NETWORK_API',
              fee: vtpData.data.MONEY_TOTAL,
              insurance_fee: vtpData.data.MONEY_FEE_INSURANCE || 0,
              trackingLookupUrl,
              timestamp: new Date().toISOString(),
            }),
            { status: 200, headers: CORS_HEADERS }
          );
        } else {
          return new Response(
            JSON.stringify({
              success: false,
              configured: true,
              carrier: 'VTP',
              source: 'LIVE_VIETTEL_POST_NETWORK_API',
              error: vtpData?.message || 'Lỗi phản hồi từ API bưu cục Viettel Post',
              trackingLookupUrl,
              timestamp: new Date().toISOString(),
            }),
            { status: 200, headers: CORS_HEADERS }
          );
        }
      } catch (netErr: any) {
        return new Response(
          JSON.stringify({
            success: false,
            configured: true,
            carrier: 'VTP',
            error: `Lỗi kết nối mạng tới bưu cục Viettel Post: ${netErr?.message}`,
            timestamp: new Date().toISOString(),
          }),
          { status: 502, headers: CORS_HEADERS }
        );
      }
    }

    // Trường hợp mã hãng không hợp lệ
    return new Response(
      JSON.stringify({
        success: false,
        error: 'INVALID_CARRIER',
        message: `Hãng vận chuyển '${carrier}' không được hỗ trợ. Các hãng hợp lệ: GHTK, GHN, VTP.`,
      }),
      { status: 400, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Lỗi khi tính cước vận chuyển.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
