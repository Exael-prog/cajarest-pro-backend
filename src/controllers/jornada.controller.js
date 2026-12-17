import prisma from "../lib/prisma.js";
import { auditar, resumenJornada, totalEfectivo } from "../lib/calculo.js";

const TURNOS = ["MAÑANA", "TARDE", "NOCHE"];
const msg = (res, code, message, extra = {}) => res.status(code).json({ message, ...extra });
const fechaValida = (f) => /^\d{4}-\d{2}-\d{2}$/.test(f ?? "") && !Number.isNaN(Date.parse(f));
const dia = (f) => new Date(`${f}T00:00:00.000Z`);
const entero = (v) => Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 100000;
const conteoValido = (c) =>
  c === undefined || (typeof c === "object" && c !== null && Object.entries(c).every(([d, q]) => Number(d) > 0 && entero(q)));
const abierta = async (id) => {
  const j = Number.isInteger(id) ? await prisma.jornadaCaja.findUnique({ where: { id } }) : null;
  return j?.estado === "ABIERTA" ? j : null;
};

// Convierte {"200": 6, "0.5": 9} en filas de arqueo ligadas al catálogo de denominaciones
async function filasArqueo(jornadaId, conteo = {}, tipo, momento) {
  const filas = [];
  for (const [valor, cant] of Object.entries(conteo)) {
    if (Number(cant) <= 0) continue;
    const d = await prisma.denominacion.upsert({ where: { valor: Number(valor) }, update: {}, create: { valor: Number(valor), tipo } });
    filas.push({ jornadaId, denominacionId: d.id, cantidad: Number(cant), momento });
  }
  return filas;
}

// M2 · Apertura de caja
export async function abrir(req, res) {
  const { fecha, turno = "TARDE", billetes, monedas } = req.body ?? {};
  if (!fechaValida(fecha)) return msg(res, 400, "La fecha es obligatoria (AAAA-MM-DD)");
  if (!TURNOS.includes(turno)) return msg(res, 400, "Turno inválido");
  if (!conteoValido(billetes) || !conteoValido(monedas)) return msg(res, 400, "Conteo de efectivo inválido");
  const t = await prisma.turno.upsert({ where: { nombre: turno }, update: {}, create: { nombre: turno } });
  const existe = await prisma.jornadaCaja.findFirst({ where: { cajeroId: req.user.id, fecha: dia(fecha), turnoId: t.id } });
  if (existe) return msg(res, 409, "Ya existe una jornada para ese cajero, fecha y turno", { id: existe.id });
  const j = await prisma.jornadaCaja.create({
    data: { fecha: dia(fecha), turnoId: t.id, cajeroId: req.user.id, sucursalId: req.user.sucursalId },
  });
  const filas = [...(await filasArqueo(j.id, billetes, "BILLETE", "APERTURA")), ...(await filasArqueo(j.id, monedas, "MONEDA", "APERTURA"))];
  if (filas.length) await prisma.arqueoDetalle.createMany({ data: filas });
  await auditar(req.user.id, "APERTURA", "JornadaCaja", j.id, `fondo ${totalEfectivo(billetes) + totalEfectivo(monedas)}`);
  res.status(201).json(j);
}

export async function listar(req, res) {
  if (req.query.fecha && !fechaValida(req.query.fecha)) return msg(res, 400, "Fecha inválida");
  const where = req.query.fecha ? { fecha: dia(req.query.fecha) } : {};
  res.json(await prisma.jornadaCaja.findMany({
    where, orderBy: { id: "desc" }, take: 100,
    include: { cajero: { select: { nombre: true } }, turno: true, cierre: true },
  }));
}

export async function obtener(req, res) {
  const resumen = await resumenJornada(Number(req.params.id));
  if (!resumen) return msg(res, 404, "Jornada no encontrada");
  res.json(resumen);
}

// M3 · Ventas y consumos (VENTA, PERSONAL o CORTESIA)
export async function crearComanda(req, res) {
  const id = Number(req.params.id);
  if (!(await abierta(id))) return msg(res, 409, "La jornada no está abierta");
  const { numero, tipo = "VENTA", mesa, nombrePersonal, autorizadoPorId, detalles = [] } = req.body ?? {};
  if (!Number.isInteger(numero) || numero <= 0) return msg(res, 400, "Número de comanda inválido");
  if (!["VENTA", "PERSONAL", "CORTESIA"].includes(tipo)) return msg(res, 400, "Tipo de comanda inválido");
  if (!Array.isArray(detalles) || !detalles.length) return msg(res, 400, "La comanda necesita al menos un producto");
  if (detalles.some((d) => !Number.isInteger(d.productoId) || !Number.isInteger(d.cantidad) || d.cantidad <= 0 || (d.precioUnitario !== undefined && !(Number(d.precioUnitario) >= 0))))
    return msg(res, 400, "Detalle de comanda inválido");
  if (tipo === "PERSONAL" && !String(nombrePersonal ?? "").trim()) return msg(res, 400, "Indique el nombre del personal");
  if (tipo === "CORTESIA" && !(await prisma.usuario.findUnique({ where: { id: Number(autorizadoPorId) || 0 } })))
    return msg(res, 400, "La cortesía requiere un usuario que la autorice");
  const productos = await prisma.producto.findMany({ where: { id: { in: detalles.map((d) => d.productoId) } } });
  if (detalles.some((d) => !productos.some((p) => p.id === d.productoId))) return msg(res, 400, "Producto inexistente en el detalle");
  const precio = (d) => d.precioUnitario ?? productos.find((p) => p.id === d.productoId).precio;
  const c = await prisma.comanda.create({
    data: {
      numero, tipo, mesa, jornadaId: id,
      personal: tipo === "PERSONAL" ? { create: { nombrePersonal: String(nombrePersonal).trim() } } : undefined,
      cortesia: tipo === "CORTESIA" ? { create: { autorizadoPorId: Number(autorizadoPorId) } } : undefined,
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
  if (!(await abierta(id))) return msg(res, 409, "La jornada no está abierta");
  const { medio, monto, cliente, banco, referencia, factura, comandaNumero } = req.body ?? {};
  if (!["QR", "TARJETA"].includes(medio) || !(Number(monto) > 0)) return msg(res, 400, "Medio y monto válidos requeridos");
  const nombreBanco = String(banco ?? "").trim();
  const comanda = comandaNumero ? await prisma.comanda.findFirst({ where: { jornadaId: id, numero: Number(comandaNumero) } }) : null;
  const p = await prisma.pagoDigital.create({
    data: {
      jornadaId: id, comandaId: comanda?.id, medio, monto: Number(monto), cliente, referencia, factura,
      banco: nombreBanco ? { connectOrCreate: { where: { nombre: nombreBanco }, create: { nombre: nombreBanco } } } : undefined,
    },
  });
  await auditar(req.user.id, "REGISTRAR_PAGO", "PagoDigital", p.id, `${medio} ${monto}`);
  res.status(201).json(p);
}

export async function registrarGasto(req, res) {
  const id = Number(req.params.id);
  if (!(await abierta(id))) return msg(res, 409, "La jornada no está abierta");
  const concepto = String(req.body?.concepto ?? "").trim().toUpperCase();
  if (!concepto || !(Number(req.body?.monto) > 0)) return msg(res, 400, "Concepto y monto requeridos");
  const g = await prisma.gasto.create({
    data: { jornadaId: id, monto: Number(req.body.monto), tipoGasto: { connectOrCreate: { where: { nombre: concepto }, create: { nombre: concepto } } } },
  });
  await auditar(req.user.id, "REGISTRAR_GASTO", "Gasto", g.id, concepto);
  res.status(201).json(g);
}

// M5 · Cierre y arqueo
export async function cerrar(req, res) {
  const id = Number(req.params.id);
  if (!(await abierta(id))) return msg(res, 409, "La jornada no está abierta");
  const { billetes, monedas } = req.body ?? {};
  if (!conteoValido(billetes) || !conteoValido(monedas)) return msg(res, 400, "Conteo de efectivo inválido");
  const contado = totalEfectivo(billetes) + totalEfectivo(monedas);
  const r = await resumenJornada(id);
  const diferencia = Math.round((contado - r.efectivoEsperado) * 100) / 100;
  const filas = [...(await filasArqueo(id, billetes, "BILLETE", "CIERRE")), ...(await filasArqueo(id, monedas, "MONEDA", "CIERRE"))];
  await prisma.$transaction([
    prisma.arqueoDetalle.createMany({ data: filas }),
    prisma.cierreCaja.create({ data: { jornadaId: id, totalVentas: r.totalVentas, efectivoEsperado: r.efectivoEsperado, efectivoContado: contado, diferencia } }),
    prisma.jornadaCaja.update({ where: { id }, data: { estado: "CERRADA" } }),
  ]);
  await auditar(req.user.id, "CIERRE", "JornadaCaja", id, `diferencia ${diferencia}`);
  res.json({ ...r, estado: "CERRADA", efectivoContado: contado, diferencia,
    resultado: diferencia === 0 ? "CUADRA" : diferencia > 0 ? "SOBRANTE" : "FALTANTE" });
}

// M6 · Auditoría (Contadora y Gerente)
export async function auditoria(_req, res) {
  res.json(await prisma.auditoria.findMany({ include: { usuario: { select: { nombre: true } } }, orderBy: { id: "desc" }, take: 200 }));
}
