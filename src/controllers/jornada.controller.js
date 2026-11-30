import prisma from "../lib/prisma.js";
import { auditar, resumenJornada, totalEfectivo } from "../lib/calculo.js";

const dia = (f) => new Date(`${f}T00:00:00.000Z`);
const arqueoRows = (jornadaId, conteo = {}, tipo, momento) =>
  Object.entries(conteo).filter(([, c]) => Number(c) > 0)
    .map(([den, c]) => ({ jornadaId, tipo, denominacion: Number(den), cantidad: Number(c), momento }));
const abierta = async (id) => {
  const j = await prisma.jornadaCaja.findUnique({ where: { id } });
  return j?.estado === "ABIERTA" ? j : null;
};

// M2 · Apertura de caja
export async function abrir(req, res) {
  const { fecha, turno = "TARDE", billetes, monedas } = req.body;
  if (!fecha) return res.status(400).json({ message: "La fecha es obligatoria" });
  const existe = await prisma.jornadaCaja.findFirst({ where: { cajeroId: req.user.id, fecha: dia(fecha), turno } });
  if (existe) return res.status(409).json({ message: "Ya existe una jornada para ese cajero, fecha y turno", id: existe.id });
  const fondo = totalEfectivo(billetes) + totalEfectivo(monedas);
  const j = await prisma.jornadaCaja.create({
    data: { fecha: dia(fecha), turno, cajeroId: req.user.id, sucursalId: req.user.sucursalId, fondoInicial: fondo },
  });
  await prisma.arqueoDetalle.createMany({
    data: [...arqueoRows(j.id, billetes, "BILLETE", "APERTURA"), ...arqueoRows(j.id, monedas, "MONEDA", "APERTURA")],
  });
  await auditar(req.user.id, "APERTURA", "JornadaCaja", j.id, `fondo ${fondo}`);
  res.status(201).json(j);
}

export async function listar(req, res) {
  const where = req.query.fecha ? { fecha: dia(req.query.fecha) } : {};
  res.json(await prisma.jornadaCaja.findMany({ where, include: { cajero: { select: { nombre: true } } }, orderBy: { id: "desc" } }));
}

export async function obtener(req, res) {
  const resumen = await resumenJornada(Number(req.params.id));
  if (!resumen) return res.status(404).json({ message: "Jornada no encontrada" });
  res.json(resumen);
}

// M3 · Ventas y consumos (VENTA, PERSONAL o CORTESIA)
export async function crearComanda(req, res) {
  const id = Number(req.params.id);
  if (!(await abierta(id))) return res.status(409).json({ message: "La jornada no está abierta" });
  const { numero, tipo = "VENTA", mesa, nombrePersonal, autorizadoPorId, detalles = [] } = req.body;
  if (!numero || !detalles.length) return res.status(400).json({ message: "Número de comanda y detalles requeridos" });
  if (tipo === "CORTESIA" && !autorizadoPorId) return res.status(400).json({ message: "La cortesía requiere autorización" });
  const productos = await prisma.producto.findMany({ where: { id: { in: detalles.map((d) => d.productoId) } } });
  const precio = (d) => d.precioUnitario ?? productos.find((p) => p.id === d.productoId)?.precio;
  if (detalles.some((d) => !productos.some((p) => p.id === d.productoId)))
    return res.status(400).json({ message: "Producto inexistente en el detalle" });
  const c = await prisma.comanda.create({
    data: {
      numero, tipo, mesa, nombrePersonal, autorizadoPorId, jornadaId: id,
      detalles: { create: detalles.map((d) => ({ productoId: d.productoId, cantidad: d.cantidad, precioUnitario: precio(d) })) },
    },
    include: { detalles: true },
  });
  await auditar(req.user.id, "CREAR_COMANDA", "Comanda", c.id, tipo);
  res.status(201).json(c);
}

// M4 · Pagos digitales (QR y tarjeta)
export async function registrarPago(req, res) {
  const id = Number(req.params.id);
  if (!(await abierta(id))) return res.status(409).json({ message: "La jornada no está abierta" });
  const { medio, monto, cliente, banco, referencia, factura, comandaNumero } = req.body;
  if (!["QR", "TARJETA"].includes(medio) || !(monto > 0)) return res.status(400).json({ message: "Medio y monto válidos requeridos" });
  const comanda = comandaNumero ? await prisma.comanda.findFirst({ where: { jornadaId: id, numero: comandaNumero } }) : null;
  const p = await prisma.pagoDigital.create({
    data: { jornadaId: id, comandaId: comanda?.id, medio, monto, cliente, banco, referencia, factura },
  });
  await auditar(req.user.id, "REGISTRAR_PAGO", "PagoDigital", p.id, `${medio} ${monto}`);
  res.status(201).json(p);
}

export async function registrarGasto(req, res) {
  const id = Number(req.params.id);
  if (!(await abierta(id))) return res.status(409).json({ message: "La jornada no está abierta" });
  const { concepto, monto } = req.body;
  if (!concepto || !(monto > 0)) return res.status(400).json({ message: "Concepto y monto requeridos" });
  const g = await prisma.gasto.create({ data: { jornadaId: id, concepto, monto } });
  await auditar(req.user.id, "REGISTRAR_GASTO", "Gasto", g.id, concepto);
  res.status(201).json(g);
}

// M5 · Cierre y arqueo
export async function cerrar(req, res) {
  const id = Number(req.params.id);
  if (!(await abierta(id))) return res.status(409).json({ message: "La jornada no está abierta" });
  const { billetes, monedas } = req.body;
  const contado = totalEfectivo(billetes) + totalEfectivo(monedas);
  const r = await resumenJornada(id);
  const diferencia = Math.round((contado - r.efectivoEsperado) * 100) / 100;
  await prisma.arqueoDetalle.createMany({
    data: [...arqueoRows(id, billetes, "BILLETE", "CIERRE"), ...arqueoRows(id, monedas, "MONEDA", "CIERRE")],
  });
  await prisma.jornadaCaja.update({
    where: { id },
    data: { estado: "CERRADA", cerradaEn: new Date(), totalVentas: r.totalVentas, efectivoEsperado: r.efectivoEsperado, efectivoContado: contado, diferencia },
  });
  await auditar(req.user.id, "CIERRE", "JornadaCaja", id, `diferencia ${diferencia}`);
  res.json({ ...r, estado: "CERRADA", efectivoContado: contado, diferencia,
    resultado: diferencia === 0 ? "CUADRA" : diferencia > 0 ? "SOBRANTE" : "FALTANTE" });
}

// M6 · Auditoría (Contadora y Gerente)
export async function auditoria(_req, res) {
  res.json(await prisma.auditoria.findMany({ include: { usuario: { select: { nombre: true } } }, orderBy: { id: "desc" }, take: 200 }));
}
