import { createFileRoute, Link } from "@tanstack/react-router";
import { motion } from "framer-motion";

export const Route = createFileRoute("/services")({
  head: () => ({ meta: [{ title: "Custom Orders — GhostBus" }] }),
  component: ServicesPage,
});

function ServicesPage() {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center px-4">
      <div className="text-center max-w-xl">

        {/* Animated Ghost */}
        <motion.div
          animate={{ y: [0, -14, 0] }}
          transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
          className="mb-8 flex justify-center"
        >
          <div className="relative select-none">
            {/* Ghost body */}
            <svg width="120" height="140" viewBox="0 0 120 140" fill="none" xmlns="http://www.w3.org/2000/svg">
              {/* Body */}
              <path d="M20 70 Q20 20 60 20 Q100 20 100 70 L100 115 Q90 108 80 115 Q70 122 60 115 Q50 108 40 115 Q30 122 20 115 Z"
                fill="url(#ghostGrad)" opacity="0.95" />
              {/* Eyes */}
              <ellipse cx="44" cy="68" rx="10" ry="11" fill="#060226" />
              <ellipse cx="76" cy="68" rx="10" ry="11" fill="#060226" />
              <circle cx="47" cy="65" r="3.5" fill="white" />
              <circle cx="79" cy="65" r="3.5" fill="white" />
              {/* Headphones band */}
              <path d="M28 55 Q60 32 92 55" stroke="#060226" strokeWidth="5" fill="none" strokeLinecap="round" />
              {/* Headphone cups */}
              <rect x="21" y="52" width="14" height="20" rx="7" fill="#0a84ff" />
              <rect x="85" y="52" width="14" height="20" rx="7" fill="#0a84ff" />
              {/* Smile */}
              <path d="M46 84 Q60 94 74 84" stroke="#060226" strokeWidth="3" fill="none" strokeLinecap="round" />
              {/* Music notes */}
              <text x="92" y="45" fontSize="16" fill="#0a84ff" opacity="0.8">♪</text>
              <text x="10" y="50" fontSize="12" fill="#0a84ff" opacity="0.6">♫</text>
              <defs>
                <linearGradient id="ghostGrad" x1="20" y1="20" x2="100" y2="130" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#f0f0ff" />
                  <stop offset="100%" stopColor="#d8d8f8" />
                </linearGradient>
              </defs>
            </svg>
          </div>
        </motion.div>

        {/* Heading */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.2 }}
        >
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-primary/10 text-primary text-xs font-semibold uppercase tracking-widest mb-5">
            Coming Soon
          </div>
          <h1 className="font-display text-3xl md:text-4xl font-bold tracking-tight mb-4">
            Custom Orders
          </h1>
          <p className="text-muted-foreground text-lg leading-relaxed mb-2">
            This page is currently under development.
          </p>
          <p className="text-muted-foreground text-base leading-relaxed mb-8">
            We're building a premium enhanced experience for custom ghost production orders — direct collaboration with verified producers, tailored to your vision. The page will be live soon.
          </p>

          {/* CTA */}
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link
              to="/tracks"
              className="h-11 px-6 inline-flex items-center gap-2 rounded-full bg-primary text-primary-foreground font-semibold text-sm hover:bg-[--color-primary-hover] transition shadow-[0_8px_24px_rgba(6,2,38,0.3)]"
            >
              Browse Tracks
            </Link>
            <Link
              to="/contact"
              className="h-11 px-6 inline-flex items-center gap-2 rounded-full border border-border text-sm font-medium hover:bg-muted transition"
            >
              Contact Us Instead
            </Link>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
