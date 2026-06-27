import express from "express";

import { asyncHandler } from "../lib/async-handler.js";
import { buildDataResponse } from "../lib/api-response.js";
import { auditInfo } from "../lib/audit.js";
import { getOverview, getLatest, getCharts } from "../services/stats.js";

const router = express.Router();

router.get(
  "/overview",
  asyncHandler(async (req, res) => {
    const data = await getOverview(req);

    auditInfo(req, "STATS_OVERVIEW_READ", "stats");

    res.status(200).json(buildDataResponse(data));
  }),
);

router.get(
  "/latest",
  asyncHandler(async (req, res) => {
    const limit = Number(req.query.limit ?? 5);
    const data = await getLatest(req, limit);

    auditInfo(req, "STATS_LATEST_READ", "stats", { limit });

    res.status(200).json(buildDataResponse(data));
  }),
);

router.get(
  "/charts",
  asyncHandler(async (req, res) => {
    const data = await getCharts(req);

    auditInfo(req, "STATS_CHARTS_READ", "stats");

    res.status(200).json(buildDataResponse(data));
  }),
);

export default router;
