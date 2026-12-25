/** Market data from NSE, for signed-in people only. The browser never talks to NSE itself. */
import { Router } from "express";
import { h } from "./core.js";
import { HttpError, limit } from "../auth.js";
import { isServer, nseCall, nseHistory, nseQuote, nseTools } from "../services/nse.js";

export const nse = Router();
nse.get("/nse/tools", h(async (req, res) => {
  await limit(`nse:${req.user.id}`, 90, 60e3);
  const [live, history] = await Promise.all([nseTools("live"), nseTools("history")]);
  res.json({ tools: [...live, ...history] });
}));
nse.post("/nse/call", h(async (req, res) => {
  const { server, tool, args, quick } = req.body ?? {};
  if (!isServer(server)) throw new HttpError(400, 'Choose the "live" or "history" server.');
  if (typeof tool !== "string") throw new HttpError(400, "Choose a tool.");
  await limit(`nse:${req.user.id}`, 90, 60e3);
  res.json(await nseCall(server, tool, args, quick === true));
}));
/** One stock for the market page: its price now and daily closes for 1, 3 or 12 months. */
nse.get("/nse/stock/:symbol", h(async (req, res) => {
  const symbol = String(req.params.symbol).toUpperCase();
  if (!/^[A-Z0-9&.\-]{1,24}$/.test(symbol)) throw new HttpError(400, "Enter a valid symbol.");
  await limit(`nse:${req.user.id}`, 90, 60e3);
  const months = ({ "1M": 1, "3M": 3, "1Y": 12 } as Record<string, number>)[String(req.query.range)] ?? 1;
  const quick = req.query.quick === "1", q = await nseQuote(symbol, quick);
  res.json({ symbol, quote: q.data, fetchedAt: q.fetchedAt, stale: q.stale, updating: q.updating, points: await nseHistory(symbol, months, quick).catch(() => []) });
}));
