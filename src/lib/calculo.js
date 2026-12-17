import prisma from "./prisma.js";

const n = (v) => Number(v ?? 0);
const redondear = (v) => Math.round(v * 100) / 100;

// Misma lógica de la planilla Excel: ventas (VENTA + PERSONAL) − tarjeta − QR − gastos + fondo
export async function resumenJornada(jornadaId) {
  const jornada = await prisma.jornadaCaja.findUnique({ where: { id: jornadaId }, include: { cierre: true } });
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
  // El fondo inicial no se guarda: se calcula desde el arqueo de apertura (evita datos duplicados)
  const apertura = await prisma.arqueoDetalle.findMany({ where: { jornadaId, momento: "APERTURA" }, include: { denominacion: true } });
  const fondo = redondear(apertura.reduce((t, a) => t + n(a.denominacion.valor) * a.cantidad, 0));
  const tarjeta = sumaPago("TARJETA"), qr = sumaPago("QR"), gastosTotal = n(gastos._sum.monto);
  const efectivoEsperado = redondear(totalVentas - tarjeta - qr - gastosTotal + fondo);
  const c = jornada.cierre;
  return {
    jornadaId, estado: jornada.estado, totalVentas: redondear(totalVentas), porCategoria,
    tarjeta, qr, gastos: gastosTotal, fondoInicial: fondo, efectivoEsperado,
    efectivoContado: c ? n(c.efectivoContado) : null,
    diferencia: c ? n(c.diferencia) : null,
  };
}

export const totalEfectivo = (conteo = {}) =>
  redondear(Object.entries(conteo).reduce((t, [den, cant]) => t + Number(den) * Number(cant || 0), 0));

export const auditar = (usuarioId, accion, entidad, entidadId, detalle) =>
  prisma.auditoria.create({ data: { usuarioId, accion, entidad, entidadId, detalle } });
