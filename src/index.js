import app from "./app.js";

const PORT = process.env.PORT || 3000;

// En Vercel la app se expone desde api/index.js; aquí solo se escucha en local o en Render
if (!process.env.VERCEL) {
  app.listen(PORT, () => console.log(`Servidor corriendo en http://localhost:${PORT}`));
}
