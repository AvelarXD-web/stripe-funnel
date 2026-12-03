// Helper to notify UTMify Orders API directly
export interface UtmifyOrderPayload {
  orderId: string;
  platform?: string;
  paymentMethod?: 'credit_card' | 'boleto' | 'pix' | 'paypal' | 'free_price';
  status?: 'waiting_payment' | 'paid' | 'refused' | 'refunded' | 'chargedback';
  createdAt?: string;
  approvedDate?: string | null;
  refundedAt?: string | null;
  customer: {
    name?: string;
    email?: string;
    phone?: string | null;
    document?: string | null;
    country?: string;
    ip?: string;
  };
  products: Array<{
    id: string;
    name: string;
    planId?: string | null;
    planName?: string | null;
    quantity: number;
    priceInCents: number;
  }>;
  trackingParameters: {
    src?: string | null;
    sck?: string | null;
    utm_source?: string | null;
    utm_campaign?: string | null;
    utm_medium?: string | null;
    utm_content?: string | null;
    utm_term?: string | null;
  };
  commission?: {
    totalPriceInCents: number;
    gatewayFeeInCents?: number;
    userCommissionInCents?: number;
    currency?: string;
  };
  isTest?: boolean;
}

const UTMIFY_TOKEN =
  process.env.UTMIFY_API_TOKEN || 'zOWBwtyzhJnDx4BHVdUQbWnpo6joGyuwry2Q';

export function computeRealUsdNet(
  grossCents: number,
  chargeCurrency: string,
  balanceTransaction: any
): { netCents: number; feeCents: number } {
  const cur = (chargeCurrency || 'usd').toLowerCase();

  if (balanceTransaction && typeof balanceTransaction === 'object') {
    const btCur = (balanceTransaction.currency || '').toLowerCase();
    const btFee = typeof balanceTransaction.fee === 'number' ? balanceTransaction.fee : null;
    const btNet = typeof balanceTransaction.net === 'number' ? balanceTransaction.net : null;
    const rate = typeof balanceTransaction.exchange_rate === 'number' ? balanceTransaction.exchange_rate : null;

    if (btCur === cur && btFee !== null && btNet !== null) {
      return { feeCents: btFee, netCents: Math.max(1, btNet) };
    }

    if (btFee !== null && rate && rate > 0) {
      const convertedFee = Math.round(btFee / rate);
      return {
        feeCents: convertedFee,
        netCents: Math.max(1, grossCents - convertedFee),
      };
    }
  }

  // Fallback aproximado da taxa Stripe BR internacional (~6.25% + 0)
  const fallbackFee = Math.round(grossCents * 0.0625);
  return {
    feeCents: fallbackFee,
    netCents: Math.max(1, grossCents - fallbackFee),
  };
}

function formatUtcDate(date: Date = new Date()): string {
  return date.toISOString().replace('T', ' ').substring(0, 19);
}

export async function sendOrderToUtmify(payload: UtmifyOrderPayload) {
  try {
    const nowFormatted = formatUtcDate();
    const finalPayload = {
      orderId: payload.orderId,
      platform: payload.platform || 'Stripe',
      paymentMethod: payload.paymentMethod || 'credit_card',
      status: payload.status || 'paid',
      createdAt: payload.createdAt || nowFormatted,
      approvedDate: payload.approvedDate || nowFormatted,
      refundedAt: payload.refundedAt || null,
      customer: {
        name: payload.customer?.name || (payload.customer?.email ? payload.customer.email.split('@')[0] : 'Cliente'),
        email: payload.customer?.email || '',
        phone: payload.customer?.phone ?? null,
        document: payload.customer?.document ?? null,
        country: payload.customer?.country || 'US',
        ip: payload.customer?.ip || '',
      },
      products: (payload.products || []).map((p) => ({
        id: p.id,
        name: p.name,
        planId: p.planId ?? null,
        planName: p.planName ?? null,
        quantity: p.quantity || 1,
        priceInCents: p.priceInCents,
      })),
      trackingParameters: {
        src: payload.trackingParameters?.src || null,
        sck: payload.trackingParameters?.sck || null,
        utm_source: payload.trackingParameters?.utm_source || null,
        utm_campaign: payload.trackingParameters?.utm_campaign || null,
        utm_medium: payload.trackingParameters?.utm_medium || null,
        utm_content: payload.trackingParameters?.utm_content || null,
        utm_term: payload.trackingParameters?.utm_term || null,
      },
      commission: {
        totalPriceInCents:
          payload.commission?.totalPriceInCents ??
          payload.products.reduce((acc, p) => acc + p.priceInCents, 0),
        gatewayFeeInCents:
          payload.commission?.gatewayFeeInCents ??
          Math.round(
            payload.products.reduce((acc, p) => acc + p.priceInCents, 0) * 0.044 + 30
          ),
        userCommissionInCents:
          payload.commission?.userCommissionInCents ??
          Math.round(
            payload.products.reduce((acc, p) => acc + p.priceInCents, 0) -
              (payload.products.reduce((acc, p) => acc + p.priceInCents, 0) * 0.044 + 30)
          ),
        currency: payload.commission?.currency || 'USD',
      },
      isTest: Boolean(payload.isTest),
    };

    const res = await fetch('https://api.utmify.com.br/api-credentials/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'x-api-token': UTMIFY_TOKEN,
      },
      body: JSON.stringify(finalPayload),
    });

    const resData = await res.json().catch(() => ({}));
    console.log(`[UTMify API] Sent order ${payload.orderId}:`, res.status, resData);
    return { success: res.ok, status: res.status, data: resData };
  } catch (err: any) {
    console.error('[UTMify API Error]:', err.message);
    return { success: false, error: err.message };
  }
}
