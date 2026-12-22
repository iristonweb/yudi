import { Router, type IRouter } from "express";

const v1 = Router();

function lazyMount(
  mountPath: string,
  loader: () => Promise<{ default: IRouter }>,
): void {
  let loaded: IRouter | undefined;
  let load: Promise<void> | undefined;

  v1.use(mountPath, (req, res, next) => {
    if (loaded) {
      loaded(req, res, next);
      return;
    }

    load ??= loader().then((mod) => {
      loaded = mod.default;
    });

    void load
      .then(() => {
        if (!loaded) {
          next(new Error("v1 sub-router failed to load"));
          return;
        }
        loaded(req, res, next);
      })
      .catch(next);
  });
}

lazyMount("/auth", () => import("./auth.js"));
lazyMount("/users", () => import("./users.js"));
lazyMount("/items", () => import("./items.js"));
lazyMount("/market", () => import("./market.js"));
lazyMount("/reviews", () => import("./reviews.js"));
lazyMount("/inventory", () => import("./inventory.js"));
lazyMount("/pricing", () => import("./pricing.js"));
lazyMount("/trading/trades", () => import("./trading.js"));
lazyMount("/withdrawals", () => import("./withdrawals.js"));
lazyMount("/wallet", () => import("./wallet.js"));
lazyMount("/payouts", () => import("./payouts.js"));
lazyMount("/kyc", () => import("./kyc.js"));
lazyMount("/support", () => import("./support.js"));
lazyMount("/notifications", () => import("./notifications.js"));
lazyMount("/admin", () => import("./admin.js"));
lazyMount("/ops", () => import("./ops.js"));
lazyMount("/legal", () => import("./legal.js"));

export default v1;
