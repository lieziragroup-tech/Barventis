import express from "express";
import rateLimit from "express-rate-limit";
import { analyzeRecipe } from "./recipe-analysis.mjs";

export function createApiRouter() {
  const api = express.Router();
  api.use(rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100, // limit each IP to 100 requests per windowMs
    message: { error: "Too many requests, please try again later." }
  }));
  api.use(express.json());

  api.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  api.post("/ai/analyze-recipe", async (req, res) => {
    const result = await analyzeRecipe(req.body);
    res.status(result.status).json(result.body);
  });

  api.use((_req, res) => res.status(404).json({ error: "Endpoint API tidak ditemukan." }));
  return api;
}
