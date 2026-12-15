# MixyBot — Panel de subbots (Cloudflare Worker + D1)

Panel web que coordina los subbots que corren en tu host (Cafirexos) y reparte los códigos
de vinculación. **No corre bots**: solo el cerebro/panel. Los bots siguen en Cafirexos.

## Qué trae
- `public/index.html` — el panel MixyBot (BIOS boot, orbe, stats, PEDIR CODIGO, ULTRA, temas).
- `src/worker.js` — la API: habla con tu host por `/api/host/sync`, da códigos y stats.
- `src/schema.js` — las tablas de la base de datos (se crean solas al primer request).
- `wrangler.toml` — la config de Cloudflare.

## Cómo subirlo (una sola vez)
1. Instala wrangler si no lo tienes: `npm i -g wrangler` y `wrangler login`.
2. Crea la base de datos:
   ```
   wrangler d1 create mixybot
   ```
   Copia el `database_id` que te da y pégalo en `wrangler.toml`.
3. Pon la llave secreta que compartirá el host (invéntala, guárdala bien):
   ```
   wrangler secret put HOST_KEY
   ```
4. Publica:
   ```
   wrangler deploy
   ```
   Te da una URL tipo `https://mixybot-panel.TUCUENTA.workers.dev`.

## Conectar tu host (el bot en Cafirexos)
En el `.env` del servidor host pon:
```
SUBBOTS_PANEL=https://mixybot-panel.TUCUENTA.workers.dev
SUBBOTS_KEY=<la misma HOST_KEY de arriba>
```
Reinícialo. En unos segundos el host empieza a sincronizar y el panel muestra los números reales.

## Cómo funciona el PEDIR CODIGO
1. El cliente pone su número en el panel → `POST /api/pair`.
2. El panel le sube el `pairSeq` a ese subbot.
3. Tu host ve el `pairSeq` nuevo → genera el código de vinculación → lo reporta.
4. El panel se lo muestra al cliente. El cliente lo mete en WhatsApp → queda conectado.

## Nota sobre "Usuarios"
El número de **Usuarios** sale real en cuanto el host reporte cuántos usuarios atiende cada subbot
(campo `users` en el reporte). Hay que agregar esa línea en `src/subbots/instance.js` del bot
(1 línea). Mientras, Grupos y Bots conectados ya salen reales.

## API (resumen)
- `POST /api/host/sync` (Bearer HOST_KEY) — protocolo del host.
- `POST /api/pair` `{number}` — pide código.
- `GET /api/sub?id=` — estado + código (para hacer poll).
- `GET /api/stats` — usuarios, grupos, bots conectados.
