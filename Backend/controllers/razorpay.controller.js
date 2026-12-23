/**
 * Razorpay Payment Controller — GhostBus
 * Handles Indian payments via Razorpay (UPI, Cards, NetBanking, Wallets)
 *
 * Flow:
 *  1. POST /payments/razorpay/create-order  → creates Razorpay order + PENDING DB order
 *  2. Frontend opens Razorpay checkout modal (JS SDK)
 *  3. POST /payments/razorpay/verify        → verify HMAC signature + complete order
 *  4. POST /payments/razorpay/webhook       → (backup) Razorpay server-to-server callback
 *
 * Security:
 *  - Prices always fetched from DB — never trusted from client
 *  - EUR→INR conversion via live exchange rate API (cached 10 min)
 *  - Webhook signature verified with HMAC-SHA256
 *  - Atomic DB transaction prevents double-sale race condition
 *  - KEY_SECRET never sent to frontend
 */

import Razorpay from 'razorpay';
import crypto from 'crypto';
import prisma from '../config/database.js';
import { successResponse, errorResponse } from '../utils/response.js';

// ─── Razorpay instance ────────────────────────────────────────────────────────

function getRazorpay() {
  const keyId     = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  if (!keyId || !keySecret) {
    throw new Error('Razorpay credentials not configured (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET)');
  }

  return new Razorpay({ key_id: keyId, key_secret: keySecret });
}

// ─── EUR → INR exchange rate (cached 10 min) ─────────────────────────────────

let _rateCache = null; // { rate: number, fetchedAt: number }

async function getEurToInrRate() {
  const TEN_MIN = 10 * 60 * 1000;

  if (_rateCache && Date.now() - _rateCache.fetchedAt < TEN_MIN) {
    return _rateCache.rate;
  }

  try {
    const res  = await fetch('https://api.exchangerate-api.com/v4/latest/EUR', {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`Exchange rate API error ${res.status}`);
    const data = await res.json();
    const rate = data.rates?.INR;
    if (!rate) throw new Error('INR rate not found');

    _rateCache = { rate, fetchedAt: Date.now() };
    console.log(`[Razorpay] EUR→INR rate: ${rate}`);
    return rate;
  } catch (err) {
    console.error('[Razorpay] Exchange rate fetch failed:', err.message);
    if (_rateCache) return _rateCache.rate;
    return 90; // conservative fallback
  }
}

// ─── POST /api/v1/payments/razorpay/create-order ─────────────────────────────

/**
 * Creates a Razorpay order and a PENDING DB order.
 * Body: { items: [{ trackId }], buyerPhone }
 * Returns: { razorpayOrderId, amount, amountInr, currency, keyId, exchangeRate, dbOrderId }
 */
export async function createRazorpayOrder(req, res) {
  try {
    const { items, buyerPhone } = req.body;
    const buyer = req.user;

    if (!items || !Array.isArray(items) || items.length === 0) {
      return errorResponse(res, 400, 'No items provided');
    }

    const trackIds = items.map((i) => i.trackId).filter(Boolean);
    if (trackIds.length === 0) return errorResponse(res, 400, 'Invalid item list');

    // ── Re-fetch prices from DB — never trust client prices ──
    const tracks = await prisma.track.findMany({
      where: {
        id:         { in: trackIds },
        status:     'APPROVED',
        isSold:     false,
        orderItems: { none: { order: { status: 'COMPLETED' } } },
      },
      select: { id: true, title: true, price: true },
    });

    if (tracks.length === 0) return errorResponse(res, 400, 'No available tracks found');
    if (tracks.length !== trackIds.length) {
      const found   = tracks.map((t) => t.id);
      const missing = trackIds.filter((id) => !found.includes(id));
      return errorResponse(res, 400, `Some tracks are unavailable: ${missing.join(', ')}`);
    }

    // ── Calculate totals ──
    const subtotalEur = tracks.reduce((sum, t) => sum + parseFloat(t.price), 0);
    const feeEur      = Math.round(subtotalEur * 0.03 * 100) / 100;
    const totalEur    = subtotalEur + feeEur;

    // ── EUR → INR conversion ──
    const eurToInr  = await getEurToInrRate();
    const totalInr  = Math.max(1, Math.round(totalEur * eurToInr * 100) / 100);

    // Razorpay amount is in PAISE (1 INR = 100 paise), minimum 100 paise
    const amountPaise = Math.max(100, Math.round(totalInr * 100));

    // ── Create Razorpay order ──
    const razorpay = getRazorpay();
    const rzpOrder = await razorpay.orders.create({
      amount:   amountPaise,
      currency: 'INR',
      receipt:  `gb_${buyer.id.substring(0, 8)}_${Date.now()}`,
      notes: {
        buyerId:    buyer.id,
        buyerEmail: buyer.email,
        tracks:     tracks.map((t) => t.title).join(', ').substring(0, 200),
      },
    });

    // ── Create PENDING DB order ──
    const dbOrder = await prisma.order.create({
      data: {
        buyerId:        buyer.id,
        totalAmount:    parseFloat(totalInr.toFixed(2)),
        currency:       'INR',
        status:         'PENDING',
        razorpayOrderId: rzpOrder.id,
        paymentMethod:  'RAZORPAY',
        buyerCountry:   'IN',
        buyerEmail:     buyer.email,
        buyerPhone:     buyerPhone || null,
        exchangeRate:   parseFloat(eurToInr.toFixed(4)),
        items: {
          create: tracks.map((t) => ({
            trackId: t.id,
            price:   parseFloat(t.price),
          })),
        },
      },
      select: { id: true },
    });

    console.log(`[Razorpay] Order created: ${rzpOrder.id} | DB: ${dbOrder.id} | ₹${totalInr}`);

    return successResponse(res, 201, 'Razorpay order created', {
      razorpayOrderId: rzpOrder.id,
      amount:          amountPaise,       // paise — for Razorpay SDK
      amountInr:       totalInr,          // rupees — for display
      amountEur:       totalEur,
      currency:        'INR',
      keyId:           process.env.RAZORPAY_KEY_ID, // safe to send to frontend
      exchangeRate:    eurToInr,
      dbOrderId:       dbOrder.id,
      prefill: {
        email: buyer.email,
        name:  buyer.fullName || buyer.username || '',
        contact: buyerPhone || '',
      },
    });
  } catch (err) {
    console.error('[Razorpay] createRazorpayOrder error:', err.message);
    return errorResponse(res, 500, 'Payment initialization failed. Please try again.');
  }
}

// ─── POST /api/v1/payments/razorpay/verify ───────────────────────────────────

/**
 * Verifies Razorpay payment signature after modal success.
 * Body: { razorpayOrderId, razorpayPaymentId, razorpaySignature }
 * Returns: { orderId, status }
 */
export async function verifyRazorpayPayment(req, res) {
  try {
    const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body;
    const buyer = req.user;

    if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      return errorResponse(res, 400, 'razorpayOrderId, razorpayPaymentId and razorpaySignature are required');
    }

    // ── Verify HMAC-SHA256 signature ──
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    const body      = `${razorpayOrderId}|${razorpayPaymentId}`;
    const expected  = crypto.createHmac('sha256', keySecret).update(body).digest('hex');

    if (expected !== razorpaySignature) {
      console.warn('[Razorpay] Signature mismatch — possible tampering');
      return errorResponse(res, 400, 'Payment verification failed — invalid signature');
    }

    // ── Find DB order ──
    const dbOrder = await prisma.order.findUnique({
      where:   { razorpayOrderId },
      include: { items: { include: { track: { select: { id: true, title: true } } } } },
    });

    if (!dbOrder)                          return errorResponse(res, 404, 'Order not found');
    if (dbOrder.buyerId !== buyer.id)      return errorResponse(res, 403, 'Forbidden');
    if (dbOrder.status === 'COMPLETED')    return successResponse(res, 200, 'Already completed', { orderId: dbOrder.id, status: 'COMPLETED' });
    if (dbOrder.status === 'FAILED')       return errorResponse(res, 409, 'Payment failed. Please start a new checkout.');
    if (dbOrder.status !== 'PENDING')      return errorResponse(res, 409, 'Order already processed');

    const trackIds = dbOrder.items.map((i) => i.trackId);

    // ── Atomic DB transaction with race-condition safety ──
    await prisma.$transaction(async (tx) => {
      const conflicting = await tx.track.findMany({
        where:  { id: { in: trackIds }, isSold: true },
        select: { id: true },
      });
      if (conflicting.length > 0) throw new Error('TRACK_ALREADY_SOLD');

      await tx.order.update({
        where: { id: dbOrder.id },
        data:  {
          status:              'COMPLETED',
          razorpayPaymentId,
          razorpaySignature,
        },
      });

      await tx.track.updateMany({
        where: { id: { in: trackIds } },
        data:  { isSold: true },
      });
    });

    console.log(`[Razorpay] Payment verified: ${razorpayPaymentId} | Order: ${dbOrder.id}`);

    return successResponse(res, 200, 'Payment successful', {
      orderId:   dbOrder.id,
      paymentId: razorpayPaymentId,
      status:    'COMPLETED',
    });
  } catch (err) {
    if (err.message === 'TRACK_ALREADY_SOLD') {
      try {
        await prisma.order.update({
          where: { razorpayOrderId: req.body.razorpayOrderId },
          data:  { status: 'FAILED' },
        });
      } catch (_) {}
      return errorResponse(res, 409, 'This track was just purchased by someone else. Your payment will be refunded within 24 hours.');
    }
    console.error('[Razorpay] verifyRazorpayPayment error:', err.message);
    return errorResponse(res, 500, 'Payment verification error. Please contact support.');
  }
}

// ─── POST /api/v1/payments/razorpay/webhook ──────────────────────────────────

/**
 * Razorpay webhook — backup server-to-server confirmation.
 * Fires even if user closes browser after payment.
 * Signature: HMAC-SHA256(rawBody, webhookSecret)
 */
export async function razorpayWebhook(req, res) {
  try {
    const signature     = req.headers['x-razorpay-signature'];
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;

    if (!webhookSecret) {
      // Webhook secret not configured — skip signature check in dev/test
      console.warn('[Razorpay Webhook] RAZORPAY_WEBHOOK_SECRET not set — skipping signature check');
    } else if (!signature) {
      return res.status(400).json({ success: false, message: 'Missing signature' });
    } else {
      // Verify signature
      const rawBody = JSON.stringify(req.body);
      const expected = crypto
        .createHmac('sha256', webhookSecret)
        .update(rawBody)
        .digest('hex');

      if (expected !== signature) {
        console.warn('[Razorpay Webhook] Signature mismatch');
        return res.status(401).json({ success: false, message: 'Invalid signature' });
      }
    }

    const event   = req.body;
    const entity  = event?.payload?.payment?.entity;

    if (event.event === 'payment.captured' && entity) {
      const rzpOrderId  = entity.order_id;
      const rzpPayId    = entity.id;

      if (!rzpOrderId) return res.status(200).json({ success: true });

      const dbOrder = await prisma.order.findUnique({
        where:   { razorpayOrderId: rzpOrderId },
        include: { items: { select: { trackId: true } } },
      });

      if (!dbOrder || dbOrder.status === 'COMPLETED') {
        return res.status(200).json({ success: true });
      }

      const trackIds = dbOrder.items.map((i) => i.trackId);

      try {
        await prisma.$transaction(async (tx) => {
          const conflicting = await tx.track.findMany({
            where:  { id: { in: trackIds }, isSold: true },
            select: { id: true },
          });
          if (conflicting.length > 0) throw new Error('TRACK_ALREADY_SOLD');

          await tx.order.update({
            where: { id: dbOrder.id },
            data:  { status: 'COMPLETED', razorpayPaymentId: rzpPayId },
          });
          await tx.track.updateMany({
            where: { id: { in: trackIds } },
            data:  { isSold: true },
          });
        });
        console.log(`[Razorpay Webhook] Order completed: ${rzpOrderId}`);
      } catch (txErr) {
        console.error('[Razorpay Webhook] Transaction error:', txErr.message);
      }
    }

    if (event.event === 'payment.failed' && entity) {
      await prisma.order.updateMany({
        where: { razorpayOrderId: entity.order_id, status: 'PENDING' },
        data:  { status: 'FAILED' },
      });
    }

    return res.status(200).json({ success: true });
  } catch (err) {
    console.error('[Razorpay Webhook] Error:', err.message);
    return res.status(200).json({ success: true });
  }
}

// ─── Refund (used by admin) ───────────────────────────────────────────────────

/**
 * Issues a full Razorpay refund.
 * Returns { ok, refundId?, error? }
 */
export async function refundRazorpayPayment(razorpayPaymentId, amountPaise) {
  if (!razorpayPaymentId) return { ok: false, error: 'No payment ID' };
  try {
    const razorpay = getRazorpay();
    const refund   = await razorpay.payments.refund(razorpayPaymentId, {
      amount: amountPaise, // paise
      notes:  { reason: 'GhostBus refund — track returned to marketplace' },
    });
    return { ok: true, refundId: refund.id, status: refund.status };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
