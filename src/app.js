import "dotenv/config";
import express from "express";
import cors from "cors";
import prisma from "./lib/prisma.js";
import routes from "./routes/index.js";

const app = express();

// Middlewares globales
const origenes = (process.env.CORS_ORIGIN || "*").split(",").map((o) => o.trim());
app.use(cors({ origin: origenes.includes("*") ? true : origenes }));
app.use(express.json({ limit: "1mb" }));

// Rutas de la API (auth, productos, jornadas)
app.use("/api", routes);

// Endpoint de salud para verificar el servidor y la conexión a Neon
app.get("/api/health", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({
      status: "ok",
      database: "connected",
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Error al conectar con la base de datos:", error);
    res.status(500).json({
      status: "error",
      database: "disconnected",
      message: "No se pudo conectar con la base de datos",
    });
  }
});

// Ruta no encontrada
app.use((_req, res) => res.status(404).json({ message: "Ruta no encontrada" }));

// Manejo de errores (Express 5 captura errores async)
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(err.status || 500).json({ message: err.status === 400 ? "JSON inválido" : "Error interno del servidor" });
});

export default app;
