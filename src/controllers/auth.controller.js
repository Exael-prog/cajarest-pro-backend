import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import prisma from "../lib/prisma.js";
import { auditar } from "../lib/calculo.js";

export async function login(req, res) {
  const { username, password, rol } = req.body;
  if (!username || !password) return res.status(400).json({ message: "Usuario y contraseña requeridos" });
  const u = await prisma.usuario.findUnique({ where: { username }, include: { rol: true } });
  const ok = u && u.activo && (await bcrypt.compare(password, u.passwordHash));
  if (!ok || (rol && rol !== u.rol.nombre)) return res.status(401).json({ message: "Credenciales incorrectas" });
  const token = jwt.sign(
    { id: u.id, nombre: u.nombre, rol: u.rol.nombre, puedeEditar: u.rol.puedeEditar, sucursalId: u.sucursalId },
    process.env.JWT_SECRET, { expiresIn: "10h" });
  await auditar(u.id, "LOGIN", "Usuario", u.id);
  res.json({ token, usuario: { id: u.id, nombre: u.nombre, rol: u.rol.nombre, puedeEditar: u.rol.puedeEditar } });
}

export const me = (req, res) => res.json(req.user);
