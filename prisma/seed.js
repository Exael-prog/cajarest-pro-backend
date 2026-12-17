import "dotenv/config";
import bcrypt from "bcryptjs";
import { readFileSync } from "node:fs";
import prisma from "../src/lib/prisma.js";

const productos = JSON.parse(readFileSync(new URL("./productos.json", import.meta.url)));
const roles = [
  ["CAJERO", true], ["ENCARGADO_PISO", true], ["CONTADORA", false],
  ["SECRETARIA", false], ["GERENTE", false],
];
const usuarios = [
  ["abiel.portugal", "Abiel Portugal", "CAJERO"], ["encargado", "Encargado de piso", "ENCARGADO_PISO"],
  ["contadora", "Contadora", "CONTADORA"], ["secretaria", "Secretaria", "SECRETARIA"], ["gerente", "Gerente General", "GERENTE"],
];

const turnos = ["MAÑANA", "TARDE", "NOCHE"];
const denominaciones = [[200, "BILLETE"], [100, "BILLETE"], [50, "BILLETE"], [20, "BILLETE"], [10, "BILLETE"], [5, "MONEDA"], [2, "MONEDA"], [1, "MONEDA"], [0.5, "MONEDA"], [0.2, "MONEDA"], [0.1, "MONEDA"]];
for (const nombre of turnos) await prisma.turno.upsert({ where: { nombre }, update: {}, create: { nombre } });
for (const [valor, tipo] of denominaciones) await prisma.denominacion.upsert({ where: { valor }, update: {}, create: { valor, tipo } });
for (const nombre of ["PASAJES", "GASTOS OPERATIVOS"]) await prisma.tipoGasto.upsert({ where: { nombre }, update: {}, create: { nombre } });

const sucursal = await prisma.sucursal.upsert({ where: { nombre: "8 Mi Llamita" }, update: {}, create: { nombre: "8 Mi Llamita" } });
for (const [nombre, puedeEditar] of roles)
  await prisma.rol.upsert({ where: { nombre }, update: { puedeEditar }, create: { nombre, puedeEditar } });
const passwordHash = await bcrypt.hash("Caja2026*", 10);
for (const [username, nombre, rolNombre] of usuarios) {
  const rol = await prisma.rol.findUnique({ where: { nombre: rolNombre } });
  await prisma.usuario.upsert({ where: { username }, update: {}, create: { username, nombre, passwordHash, rolId: rol.id, sucursalId: sucursal.id } });
}
for (const p of productos) {
  const categoria = await prisma.categoria.upsert({ where: { nombre: p.categoria }, update: {}, create: { nombre: p.categoria } });
  await prisma.producto.upsert({
    where: { categoriaId_nombre: { categoriaId: categoria.id, nombre: p.nombre } },
    update: { precio: p.precio }, create: { nombre: p.nombre, precio: p.precio, categoriaId: categoria.id },
  });
}
console.log("Seed listo: usuarios (clave Caja2026*), roles y", productos.length, "productos");
await prisma.$disconnect();
