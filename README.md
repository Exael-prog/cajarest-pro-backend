# CajaRest Pro — Backend

API REST para el control de apertura y cierre de cajas de un restaurante (Sucursal 8 Mi Llamita).
Stack: Node.js (ES Modules) · Express 5 · Prisma ORM 7 · PostgreSQL (Neon) · JWT.
Proyecto base: https://github.com/Gonchi1414/backend-base

## Módulos
| Módulo | Endpoints |
|---|---|
| M1 Autenticación y roles | `POST /api/auth/login`, `GET /api/auth/me` |
| Catálogo | `GET /api/productos` |
| M2 Apertura | `POST /api/jornadas` |
| M3 Ventas y consumos | `POST /api/jornadas/:id/comandas` (tipo VENTA, PERSONAL o CORTESIA) |
| M4 Pagos digitales | `POST /api/jornadas/:id/pagos` (QR o TARJETA) |
| M5 Cierre y arqueo | `POST /api/jornadas/:id/gastos`, `POST /api/jornadas/:id/cierre` |
| M6 Reportes y auditoría | `GET /api/jornadas?fecha=`, `GET /api/jornadas/:id`, `GET /api/auditoria` |

Roles: CAJERO y ENCARGADO_PISO editan; CONTADORA, SECRETARIA y GERENTE solo consultan.

## Fórmula del cierre (igual que la planilla Excel)
`efectivo esperado = ventas (VENTA + PERSONAL) − tarjeta − QR − gastos + fondo inicial`
`diferencia = efectivo contado − efectivo esperado` (0 = cuadra, positivo = sobrante, negativo = faltante)

## Puesta en marcha
```bash
npm install
cp .env.example .env        # completar DATABASE_URL (Neon) y JWT_SECRET
npx prisma generate --config prisma7.config.js
npx prisma db push --config prisma7.config.js
npm run seed                # roles, usuarios demo (clave Caja2026*) y 146 productos
npm run dev
```
Prueba: `GET http://localhost:3000/api/health`.

Usuarios demo (clave `Caja2026*`): abiel.portugal (CAJERO), encargado, contadora, secretaria, gerente.
