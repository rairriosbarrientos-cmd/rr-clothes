# RR Clothes

Tienda de streetwear con panel de admin. Está hecha sobre la base de Fuera de Serie, con marca propia y funciones nuevas.

- **Tienda:** `index.html` + `app.js` (catálogo, ficha, bolsa, Arma tu fit) + `rr.js` (lo nuevo de RR).
- **Admin:** `/admin` (correo y contraseña de Supabase).
- **Página del pedido:** `/pedido/?id=…` (el link que llega por WhatsApp y Telegram).

## Base de datos

RR Clothes vive **dentro del proyecto de Supabase de Fuera de Serie** (`fuera-de-serie-tienda`), porque la cuenta gratis ya no permitía un tercer proyecto. Todo lleva prefijo `rr_`: tablas, funciones, buckets (`rr-products`, `rr-wall`) y el secreto de Telegram (`rr_telegram_bot_token`). **No toca nada de Fuera de Serie.**

El esquema completo está en `supabase/001_rr_clothes.sql` y ya está aplicado.

| Tabla | Para qué |
|---|---|
| `rr_products` | Prendas. Además de lo de FDS: `release_at` (se esconde hasta esa fecha), `edition_size` (“Quedan X de N”) y `customizable` (nombre o número en la espalda). |
| `rr_orders` | Pedidos. Guardan el cupón usado y el texto de la espalda. |
| `rr_coupons` | Cupones. Los que tienen `in_scratch` salen en el rasca y gana. |
| `rr_waitlist` | Lista de “Avísame” del próximo drop. |
| `rr_wall` | Fotos de clientes. Solo se ven cuando el admin las aprueba. |
| `rr_store_settings` | Ajustes: WhatsApp, envío gratis, descuento por fit, próximo drop, precio de personalización y rasca y gana. |
| `rr_admins` | Quién entra al admin. |

Los precios, tallas, inventario, cupones y personalización se validan en la base (`rr_create_order`), no en el navegador.

**Agregar otro admin** (por ejemplo, la cuenta del dueño de la marca). Primero se crea el usuario en Supabase → Authentication → Add user, y luego en el SQL Editor:

```sql
insert into rr_admins (user_id) select id from auth.users where email = 'correo@ejemplo.com';
```

## Funciones nuevas (todas se manejan desde /admin)

1. **Moneda 3D del logo** en la portada. Se gira con el dedo o el mouse (three.js r128 desde cdnjs).
2. **Rasca y gana:** Admin → Promos → Cupones. El cupón se aplica solo a la bolsa y se descuenta al hacer el pedido.
3. **Próximo drop:** Admin → Promos. Muestra una cuenta regresiva con “Avísame”. Las prendas con “Sale a la venta” en el futuro no se ven ni se pueden pedir hasta esa fecha.
4. **Piezas numeradas:** en la prenda, “Edición limitada de” + Inventario activado. Muestra “Quedan X de N” con el inventario real.
5. **¿Qué talla soy?:** estatura, peso y tipo de ajuste. Es aproximado y elige entre las tallas de la prenda.
6. **Personaliza tu prenda:** en la prenda, “Se puede personalizar”. El costo y las letras máximas están en Admin → Promos.
7. **La banda:** los clientes suben su foto y el admin la publica u oculta en Admin → La banda.

## Publicar en Netlify

1. Netlify → Add new site → Import from GitHub → `rr-clothes`. No necesita build: la carpeta a publicar es la raíz.
2. Cambia el nombre del sitio, por ejemplo `rr-clothes.netlify.app`.
3. En Admin → Ajustes pon la **Dirección de la tienda** (`https://rr-clothes.netlify.app`) y el WhatsApp. Así los avisos de Telegram traen el link del pedido.
4. Opcional: en `index.html`, cambia `og:image` a la dirección completa (`https://rr-clothes.netlify.app/assets/og.jpg`) para que WhatsApp muestre la vista previa con el logo.
