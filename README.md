# Boletería — Poetas Renacidxs

Plataforma autónoma de inscripción previa y boletería directa (**0% comisión de pasarela**) con estética brutalista fiel a [poetasrenacidos.com](https://poetasrenacidos.com/).

## Rutas principales

- **`/`** — Cartelera pública con evento destacado y grilla de eventos activos.
- **`/e/[slug]`** — Link directo del evento (ej. `/e/5-diciembre`) con vista previa OpenGraph para WhatsApp, tarifas múltiples (Fija, Aporte voluntario, Gratis), cuestionario configurable y salto a WhatsApp.
- **`/boleta/[token]`** — Boleta digital brutalista con QR grupal único y botón `[ DESCARGAR BOLETA (PNG) ]` para uso sin internet.
- **`/admin`** — Panel privado para organizadores (`ADMIN_PASSWORD`): aprobar pagos en 1 clic con respuesta armada a WhatsApp, cancelar y liberar cupos, crear/editar eventos, cortesías, cuentas/WhatsApp globales o por evento, y exportar CSV.
- **`/puerta`** — Vista rápida para staff (`DOOR_PIN`): escáner QR con cámara e ingreso parcial para grupos, lista buscable por nombre y `[ + VENTA EN PUERTA ]`.

## Correr en local (Windows PowerShell)

```powershell
npm.cmd install
npm.cmd run dev
```

Abre `http://localhost:3000`.
Por defecto usa SQLite local (`./data/boleteria.sqlite`) precargado con un evento editable del **5 de diciembre (40 cupos)** y credenciales locales de prueba:
- **Admin (`/admin`):** `poetas-admin-2026`
- **Puerta (`/puerta`):** `2026`

## Publicar en producción gratis (Vercel + Supabase/Neon)

1. Crea una base PostgreSQL gratuita en **Supabase** o **Neon** y copia su `DATABASE_URL`.
2. Sube esta carpeta a GitHub e impórtala en **Vercel** (obtienes **HTTPS automático**, obligatorio para que la cámara QR funcione en celulares).
3. Configura las variables de entorno en Vercel (basadas en `.env.example`):
   - `ADMIN_PASSWORD`
   - `DOOR_PIN`
   - `SESSION_SECRET`
   - `DATABASE_URL` (PostgreSQL de Supabase o Neon)
   - `NEXT_PUBLIC_SITE_URL` (ej. `https://boletas.poetasrenacidos.com`)
4. Las tablas y la configuración inicial se crean automáticamente al primer arranque.

## Pruebas

```powershell
npm.cmd run build
npm.cmd test
```
# Taqillera de Kumbia bohemia Vol. 3, presentada por POETAS RENACIDOS
