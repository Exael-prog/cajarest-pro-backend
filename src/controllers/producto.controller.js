import prisma from "../lib/prisma.js";

export async function listar(_req, res) {
  const categorias = await prisma.categoria.findMany({
    include: { productos: { where: { activo: true }, orderBy: { id: "asc" } } }, orderBy: { id: "asc" },
  });
  res.json(categorias);
}
