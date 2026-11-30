import jwt from "jsonwebtoken";

export function auth(req, res, next) {
  const token = (req.headers.authorization || "").replace("Bearer ", "");
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ message: "Sesión inválida o vencida" });
  }
}

// Solo roles con puedeEditar (Cajero, Encargado de piso) pueden modificar la jornada
export function puedeEditar(req, res, next) {
  if (!req.user?.puedeEditar) return res.status(403).json({ message: "Su rol es de solo consulta" });
  next();
}

export const soloRoles = (...roles) => (req, res, next) =>
  roles.includes(req.user?.rol) ? next() : res.status(403).json({ message: "Rol no autorizado" });
