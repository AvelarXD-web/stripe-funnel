import { NextResponse } from 'next/server';
import { stripe } from '@/lib/stripe';
import {
  FUNNEL_CONFIG,
  getCurrencyConfig,
  detectCurrencyForCountry,
} from '@/lib/funnel-config';
import { ensureWhitehatCatalog } from '@/lib/stripe-catalog';

// Helper to automatically register Apple Pay domain on Stripe if not registered yet
let domainRegistered = false;
async function autoRegisterApplePayDomain(host?: string | null) {
  if (domainRegistered) return;
  try {
    const cleanDomain = (host || 'funnel-checkout-27-whats-psi.vercel.app').split(':')[0];
    if (cleanDomain && !cleanDomain.includes('localhost')) {
      const existing = await stripe.applePayDomains.list({ limit: 50 });
      const alreadyHasIt = existing.data.some((d) => d.domain_name === cleanDomain);
      if (!alreadyHasIt) {
        await stripe.applePayDomains.create({ domain_name: cleanDomain });
        console.log(`[Stripe] Auto-registered Apple Pay domain: ${cleanDomain}`);
      }
      domainRegistered = true;
    }
  } catch (err: any) {
    console.warn('[Stripe] Apple Pay auto-registration:', err.message);
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { email, name, phone, tracking = {}, currency: requestedCurrency, offerType } = body;
    const isBackRedirect = offerType === 'back-redirect';

    const trimmedEmail = (typeof email === 'string' ? email : '').trim().toLowerCase();
    const trimmedName = (typeof name === 'string' ? name : '').trim();
    const rawPhone = (typeof phone === 'string' ? phone : '').trim();
    const cleanedPhone = rawPhone.replace(/[^\d+]/g, '');
    const validPhone = cleanedPhone.replace(/\D/g, '').length >= 7 ? cleanedPhone.slice(0, 20) : '';

    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      return NextResponse.json(
        { error: 'Por favor, proporciona un correo electrónico válido.' },
        { status: 400 }
      );
    }

    // Check & register Apple Pay domain in the background
    const host = req.headers.get('host');
    await autoRegisterApplePayDomain(host);

    // Ensure Whitehat Catalog exists in Stripe (100% compliant SaaS / Analytics product)
    const whitehatCatalog = await ensureWhitehatCatalog();
    const whitehatItem = isBackRedirect ? whitehatCatalog?.['back-redirect'] : whitehatCatalog?.frontend;
    const funnelOffer = isBackRedirect ? FUNNEL_CONFIG.backRedirect : FUNNEL_CONFIG.frontend;

    // Fixed USD currency ($27.00 frontend / $19.00 back-redirect)
    const currencyConfig = getCurrencyConfig();
    const offerPricing = isBackRedirect ? currencyConfig.backRedirect : currencyConfig.frontend;
    const ipCountry = req.headers.get('x-vercel-ip-country') || req.headers.get('cf-ipcountry') || 'UNKNOWN';
    const forwardedFor = req.headers.get('x-forwarded-for') || '';
    const clientIp = forwardedFor.split(',')[0]?.trim() || req.headers.get('x-real-ip') || '';

    // Filter tracking metadata for UTMify (Stripe metadata requires string key/values <= 500 chars)
    const trackingMetadata: Record<string, string> = {};
    if (tracking && typeof tracking === 'object') {
      for (const [k, v] of Object.entries(tracking)) {
        if (typeof v === 'string' && v.trim()) {
          trackingMetadata[k.slice(0, 40)] = v.slice(0, 500);
        }
      }
    }

    // 1. Create Stripe Customer with full identity signals (email, name, phone)
    const customer = await stripe.customers.create({
      email: trimmedEmail,
      name: trimmedName || undefined,
      phone: validPhone || undefined,
      metadata: {
        created_via: 'funnel_checkout',
        preferred_currency: currencyConfig.code,
        country: ipCountry || 'UNKNOWN',
        client_ip: clientIp || '',
        customer_email: trimmedEmail,
        customer_name: trimmedName || '',
        customer_phone: validPhone || '',
        ...trackingMetadata,
      },
    });

    // 2. Create the PaymentIntent linked to the official Whitehat Catalog Product!
    const paymentIntent = await stripe.paymentIntents.create({
      amount: offerPricing.price,
      currency: currencyConfig.code,
      customer: customer.id,
      receipt_email: trimmedEmail,
      setup_future_usage: 'off_session',
      description: whitehatItem?.name || 'DataAnalytics Pro - Relatório Digital de Análise e Métricas',
      statement_descriptor_suffix: 'DATA REPORT',
      automatic_payment_methods: {
        enabled: true,
        allow_redirects: 'always',
      },
      metadata: {
        order_type: isBackRedirect ? 'back-redirect' : 'frontend',
        product_id: funnelOffer.id,
        product_name: funnelOffer.name,
        country: ipCountry || 'UNKNOWN',
        client_ip: clientIp || '',
        stripe_product_id: whitehatItem?.productId || (isBackRedirect ? 'prod_back' : 'prod_frontend'),
        stripe_price_id: whitehatItem?.priceId || (isBackRedirect ? 'price_back' : 'price_frontend'),
        stripe_product_name: whitehatItem?.name || 'DataAnalytics Pro - Relatório Digital de Análise e Métricas',
        front_display_name: funnelOffer.name,
        currency: currencyConfig.code.toUpperCase(),
        display_price: offerPricing.displayPrice,
        customer_email: trimmedEmail,
        customer_name: trimmedName || '',
        customer_phone: validPhone || '',
        ...trackingMetadata,
      },
    });

    return NextResponse.json({
      clientSecret: paymentIntent.client_secret,
      customerId: customer.id,
      currency: currencyConfig.code,
      amount: offerPricing.price,
      displayPrice: offerPricing.displayPrice,
      productName: whitehatItem?.name || funnelOffer.name,
    });
  } catch (error: any) {
    console.error('Error creating payment intent:', error);
    return NextResponse.json(
      { error: error.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
