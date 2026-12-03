import { NextResponse } from 'next/server';
import { stripe } from '@/lib/stripe';
import { sendOrderToUtmify, computeRealUsdNet } from '@/lib/utmify';
import { FUNNEL_CONFIG } from '@/lib/funnel-config';

export async function POST(req: Request) {
  const body = await req.text();
  const signature = req.headers.get('stripe-signature');

  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  let event: any;

  try {
    if (webhookSecret && signature) {
      try {
        event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
      } catch (sigErr: any) {
        console.warn(`[Stripe Webhook] Signature verification warning: ${sigErr.message}. Fallback to direct event parse.`);
        event = JSON.parse(body);
      }
    } else {
      event = JSON.parse(body);
    }
  } catch (err: any) {
    console.error(`⚠️ Webhook parse failed:`, err.message);
    return NextResponse.json({ error: `Webhook Error: ${err.message}` }, { status: 400 });
  }

  // Handle successful payments
  switch (event.type) {
    case 'payment_intent.succeeded': {
      const paymentIntent = event.data.object;
      console.log(`💰 PaymentIntent succeeded: ${paymentIntent.id}, Amount: ${paymentIntent.amount}`);

      try {
        const metadata = paymentIntent.metadata || {};
        let customerEmail = paymentIntent.receipt_email || metadata.customer_email;
        let customerName = metadata.customer_name;
        let customerPhone = metadata.customer_phone || null;

        if (paymentIntent.customer && (!customerEmail || !customerName || !customerPhone)) {
          const customer = await stripe.customers.retrieve(paymentIntent.customer);
          if (!customer.deleted) {
            customerEmail = customerEmail || customer.email;
            customerName = customerName || customer.name;
            customerPhone = customerPhone || customer.phone || null;
          }
        }

        const finalEmail = (customerEmail || '').trim().toLowerCase();
        const finalName = (customerName || '').trim() || (finalEmail ? finalEmail.split('@')[0] : 'Cliente');

        // Accurately separate Frontend, Upsell 1, and Upsell 2
        const orderType = metadata.order_type || 'frontend';
        let productId = metadata.product_id;
        let productName = metadata.product_name;

        if (orderType === 'upsell-1') {
          productId = productId || FUNNEL_CONFIG.upsell1.id;
          productName = productName || FUNNEL_CONFIG.upsell1.name;
        } else if (orderType === 'upsell-2') {
          productId = productId || FUNNEL_CONFIG.upsell2.id;
          productName = productName || FUNNEL_CONFIG.upsell2.name;
        } else if (orderType === 'back-redirect') {
          productId = productId || FUNNEL_CONFIG.backRedirect.id;
          productName = productName || FUNNEL_CONFIG.backRedirect.name;
        } else {
          productId = productId || FUNNEL_CONFIG.frontend.id;
          productName = productName || FUNNEL_CONFIG.frontend.name;
        }

        const grossAmount = paymentIntent.amount;
        const piCurrency = (paymentIntent.currency || 'usd').toLowerCase();

        // Calculate exact net value in USD after real Stripe fees (handling BRL balance_transaction conversion)
        let balanceTx: any = null;
        try {
          const chargeId =
            typeof paymentIntent.latest_charge === 'string'
              ? paymentIntent.latest_charge
              : paymentIntent.latest_charge?.id;

          if (chargeId) {
            const charge = await stripe.charges.retrieve(chargeId, {
              expand: ['balance_transaction'],
            });
            balanceTx = charge.balance_transaction;
          }
        } catch (e: any) {
          console.warn('[Stripe Fee Retrieval]:', e.message);
        }

        const { netCents, feeCents } = computeRealUsdNet(grossAmount, piCurrency, balanceTx);
        console.log(`📊 [UTMify Net] Gross=${grossAmount} | Fee=${feeCents} | Net=${netCents} ${piCurrency.toUpperCase()}`);

        // Envia para a UTMify o valor LÍQUIDO real (já descontadas as taxas da Stripe)
        await sendOrderToUtmify({
          orderId: paymentIntent.id,
          platform: 'Stripe',
          status: 'paid',
          customer: {
            name: finalName,
            email: finalEmail,
            phone: customerPhone,
            document: null,
            country: metadata.country && metadata.country !== 'UNKNOWN' ? metadata.country : 'US',
            ip: metadata.client_ip || '',
          },
          products: [
            {
              id: productId,
              name: productName,
              planId: null,
              planName: null,
              quantity: 1,
              priceInCents: netCents,
            },
          ],
          trackingParameters: {
            src: metadata.src || null,
            sck: metadata.sck || null,
            utm_source: metadata.utm_source || null,
            utm_campaign: metadata.utm_campaign || null,
            utm_medium: metadata.utm_medium || null,
            utm_content: metadata.utm_content || null,
            utm_term: metadata.utm_term || null,
          },
          commission: {
            totalPriceInCents: netCents,
            gatewayFeeInCents: 0,
            userCommissionInCents: netCents,
            currency: piCurrency.toUpperCase(),
          },
        });
      } catch (err: any) {
        console.error('[Webhook UTMify Dispatch Error]:', err.message);
      }
      break;
    }
    case 'payment_intent.payment_failed': {
      const paymentIntent = event.data.object;
      console.warn(`❌ Payment failed: ${paymentIntent.id}`, paymentIntent.last_payment_error?.message);
      break;
    }
    default:
      console.log(`Unhandled event type ${event.type}`);
  }

  return NextResponse.json({ received: true });
}
