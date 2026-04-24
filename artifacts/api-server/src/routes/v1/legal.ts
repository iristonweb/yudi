import { Router } from "express";
import { defaultRateLimit } from "../../middleware/rate-limit.js";

const router = Router();

const documents = [
  {
    slug: "privacy-policy",
    title: "Privacy Policy",
    version: "2026-04-24",
    content:
      "We process account, transaction, and security data to operate the marketplace and prevent fraud.",
  },
  {
    slug: "terms-of-service",
    title: "Terms of Service",
    version: "2026-04-24",
    content:
      "By using the marketplace, you agree to pricing rules, trade execution constraints, and fraud controls.",
  },
  {
    slug: "refund-policy",
    title: "Refund Policy",
    version: "2026-04-24",
    content:
      "Completed digital-item trades are generally non-refundable, except SLA compensation and platform errors.",
  },
  {
    slug: "cookie-policy",
    title: "Cookie Policy",
    version: "2026-04-24",
    content:
      "We use essential cookies for session security and optional analytics cookies for product improvements.",
  },
];

router.get("/documents", defaultRateLimit, (_req, res) => {
  res.json({ documents });
});

export default router;
