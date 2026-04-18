import { Router } from "express";
import authRouter from "./auth";
import usersRouter from "./users";
import inventoryRouter from "./inventory";
import pricingRouter from "./pricing";
import tradingRouter from "./trading";
import withdrawalsRouter from "./withdrawals";
import itemsRouter from "./items";

const v1 = Router();
v1.use("/auth", authRouter);
v1.use("/users", usersRouter);
v1.use("/items", itemsRouter);
v1.use("/inventory", inventoryRouter);
v1.use("/pricing", pricingRouter);
v1.use("/trading/trades", tradingRouter);
v1.use("/withdrawals", withdrawalsRouter);

export default v1;
