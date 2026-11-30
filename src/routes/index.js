import { Router } from "express";
import { auth, puedeEditar, soloRoles } from "../middlewares/auth.js";
import * as authC from "../controllers/auth.controller.js";
import * as prod from "../controllers/producto.controller.js";
import * as j from "../controllers/jornada.controller.js";

const r = Router();
r.post("/auth/login", authC.login);
r.get("/auth/me", auth, authC.me);
r.get("/productos", auth, prod.listar);

r.get("/jornadas", auth, j.listar);
r.get("/jornadas/:id", auth, j.obtener);
r.post("/jornadas", auth, puedeEditar, j.abrir);
r.post("/jornadas/:id/comandas", auth, puedeEditar, j.crearComanda);
r.post("/jornadas/:id/pagos", auth, puedeEditar, j.registrarPago);
r.post("/jornadas/:id/gastos", auth, puedeEditar, j.registrarGasto);
r.post("/jornadas/:id/cierre", auth, puedeEditar, j.cerrar);
r.get("/auditoria", auth, soloRoles("CONTADORA", "GERENTE"), j.auditoria);

export default r;
