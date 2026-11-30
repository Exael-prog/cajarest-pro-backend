import prisma from "./prisma.js";

const n = (v) => Number(v ?? 0);
const redondear = (v) => Math.round(v * 100) / 100;

// Misma lógica de la planilla Excel: ventas (VENTA + PERSONAL) − tarjeta − QR − gastos + fondo
export async function resumenJornada(jornadaId) {
  const jornada = await prisma.jornadaCaja.findUnique({ where: { id: jornadaId } });
  if (!jornada) return null;
  const detalles = await prisma.detalleComanda.findMany({
    where: { comanda: { jornadaId, tipo: { in: ["VENTA", "PERSONAL"] } } },
    include: { producto: { include: { categoria: true } } },
  });
  const porCategoria = {};
  let totalVentas = 0;
  for (const d of detalles) {
    const sub = n(d.cantidad) * n(d.precioUnitario);
    const cat = d.producto.categoria.nombre;
    porCategoria[cat] = redondear((porCategoria[cat] ?? 0) + sub);
    totalVentas += sub;
  }
  const pagos = await prisma.pagoDigital.groupBy({ by: ["medio"], where: { jornadaId }, _sum: { monto: true } });
  const sumaPago = (m) => n(pagos.find((p) => p.medio === m)?._sum.monto);
  const gastos = await prisma.gasto.aggregate({ where: { jornadaId }, _sum: { monto: true } });
  const tarjeta = sumaPago("TARJETA"), qr = sumaPago("QR"), gastosTotal = n(gastos._sum.monto);
  const fondo = n(jornada.fondoInicial);
  const efectivoEsperado = redondear(totalVentas - tarjeta - qr - gastosTotal + fondo);
  return {
    jornadaId, estado: jornada.estado, totalVentas: redondear(totalVentas), porCategoria,
    tarjeta, qr, gastos: gastosTotal, fondoInicial: fondo, efectivoEsperado,
    efectivoContado: jornada.efectivoContado === null ? null : n(jornada.efectivoContado),
    diferencia: jornada.diferencia === null ? null : n(jornada.diferencia),
  };
}

export const totalEfectivo = (conteo = {}) =>
  redondear(Object.entries(conteo).reduce((t, [den, cant]) => t + Number(den) * Number(cant || 0), 0));

export const auditar = (usuarioId, accion, entidad, entidadId, detalle) =>
  prisma.auditoria.create({ data: { usuarioId, accion, entidad, entidadId, detalle } });
