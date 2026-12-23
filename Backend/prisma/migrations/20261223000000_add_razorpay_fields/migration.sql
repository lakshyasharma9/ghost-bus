-- Add Razorpay payment fields to orders table
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "razorpay_order_id" TEXT;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "razorpay_payment_id" TEXT;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "razorpay_signature" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "orders_razorpay_order_id_key" ON "orders"("razorpay_order_id");
