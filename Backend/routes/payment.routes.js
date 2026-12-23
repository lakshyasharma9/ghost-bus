import express from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { paymentRateLimit } from '../middleware/rateLimit.middleware.js';
import { createPayPalOrder, capturePayPalOrder } from '../controllers/payment.controller.js';
import {
  createRazorpayOrder,
  verifyRazorpayPayment,
  razorpayWebhook,
} from '../controllers/razorpay.controller.js';

const router = express.Router();

// ── PayPal (International — non-India) ───────────────────────────────────────
router.post('/paypal/create-order',  authenticate, paymentRateLimit, createPayPalOrder);
router.post('/paypal/capture-order', authenticate, paymentRateLimit, capturePayPalOrder);

// ── Razorpay (India) ─────────────────────────────────────────────────────────
router.post('/razorpay/create-order', authenticate, paymentRateLimit, createRazorpayOrder);
router.post('/razorpay/verify',       authenticate, paymentRateLimit, verifyRazorpayPayment);

// Webhook — NO auth (Razorpay calls this directly), signature verified inside
router.post('/razorpay/webhook', razorpayWebhook);

export default router;
