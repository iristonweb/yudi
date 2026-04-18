import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./v1/auth";
import usersRouter from "./v1/users";
import inventoryRouter from "./v1/inventory";
import pricingRouter from "./v1/pricing";
import tradingRouter from "./v1/trading";
import withdrawalsRouter from "./v1/withdrawals";
import itemsRouter from "./v1/items";

const router: IRouter = Router();

router.use(healthRouter);

const v1 = Router();
v1.use("/auth", authRouter);
v1.use("/users", usersRouter);
v1.use("/items", itemsRouter);
v1.use("/inventory", inventoryRouter);
v1.use("/pricing", pricingRouter);
v1.use("/trading/trades", tradingRouter);
v1.use("/withdrawals", withdrawalsRouter);

router.use("/v1", v1);

export default router;
