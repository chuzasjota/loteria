# 🎴 Lotería familiar

Lotería mexicana para jugar en reuniones: **la tele es el cantor** (enseña la carta en grande y la canta en voz alta con su verso) y **cada celular es una tabla** (se tocan las cartas para ponerles frijolito y se grita "¡Lotería!" con el botón). El servidor revisa que la lotería sea de verdad.

- Hasta 40 jugadores por sala (con 10 va sobrado).
- Formas de ganar: tabla llena, línea (fila, columna o diagonal), cuatro esquinas, centro, o cualquiera de esas.
- Velocidad ajustable (3, 5 o 7 segundos por carta), pausa y "siguiente carta".
- Modo fácil: en el celular brillan las cartas que ya salieron (bueno para niños y abuelos).
- Si alguien grita lotería sin tenerla, la tele lo anuncia 😄.
- Si se bloquea o recarga un celular, el jugador regresa con su misma tabla.
- Si la tele se desconecta, el juego se pausa solo y sigue cuando la tele regresa.
- Control remoto opcional desde un celular, para no andar con el control de la tele.

## Requisitos

- Node.js 24 o más nuevo.
- Que los celulares puedan abrir la dirección del servidor (en el mismo Wi-Fi, o por internet si tu servidor es público).

## Instalar y arrancar

```bash
npm install
npm start
```

Por defecto escucha en el puerto 3000. Puedes cambiarlo:

```bash
PORT=8080 npm start
```

### URL pública (importante si usas dominio o proxy)

El código QR que sale en la tele se arma con la dirección en la que abriste la tele. Si la abres como `localhost`, los celulares no podrán entrar. Arranca indicando la dirección real:

```bash
PUBLIC_URL=https://loteria.midominio.com npm start
```

En red local también sirve, por ejemplo `PUBLIC_URL=http://192.168.1.50:3000`.

### En un VPS con Docker y Nginx Proxy Manager

Se asume que Nginx Proxy Manager (NPM) corre en Docker en el mismo host y que el DNS del dominio apunta al VPS. La lotería no publica puertos en el host: solo NPM le llega, por una red privada.

**1. Conecta los dos servicios.** Crea una vez la red compartida:

```sh
docker network create loteria_proxy
```

En el Compose **de NPM**, agrega la red al servicio del proxy sin quitar las que ya tiene (si el servicio se llama `app`):

```yaml
services:
  app:
    networks:
      - default
      - loteria_proxy
networks:
  loteria_proxy:
    external: true
```

Desde la carpeta de NPM ejecuta `docker compose up -d` (puede cortar el proxy unos segundos).

**2. Construye la lotería.** En la carpeta del proyecto:

```sh
cp -n .env.ejemplo .env
chmod 600 .env   # y pon tu dominio real en PUBLIC_URL
docker compose config --quiet
docker compose up -d --build
docker compose ps
docker compose logs --tail=50 loteria
```

La imagen corre como usuario sin privilegios, con el sistema de archivos de solo lectura y un healthcheck. Si cambias algo (por ejemplo `public/cards.js`), vuelve a ejecutar `docker compose up -d --build`.

**3. Crea el Proxy Host en NPM.**

| Campo | Valor |
| --- | --- |
| Domain Names | El dominio de PUBLIC_URL sin https:// |
| Scheme | http |
| Forward Hostname / IP | loteria |
| Forward Port | 3000 |
| Websockets Support | Activado (obligatorio: el juego solo usa websockets) |
| Block Common Exploits | Activado |
| SSL | Let's Encrypt con Force SSL, HTTP/2 y HSTS |

El servidor confía en la IP que manda el proxy (`TRUST_PROXY=1`) para limitar intentos: 10 salas nuevas por hora y 30 códigos o llaves equivocados cada 10 minutos por IP. También limita a 100 conexiones abiertas por IP (`MAX_CONN_PER_IP`; una familia en el mismo Wi-Fi comparte IP), 20 mensajes por segundo por conexión y 30 códigos QR nuevos por minuto por IP. El contenedor tiene tope de 256 MB de memoria y un CPU. Si corres el servidor sin proxy, no pongas `TRUST_PROXY`. Si recibes un 502, revisa la red compartida y el puerto.

### Pruebas

```bash
npm install
node --test
```

Sin Node instalado: `docker run --rm -v "$PWD":/app -v loteria_test_nm:/app/node_modules -w /app node:24-alpine sh -c "npm install && node --test"`.

## Cómo se juega

Las credenciales se guardan en la pestaña durante la sesión. Para recuperar el control en otro dispositivo, escanea de nuevo el QR privado. Evita compartir fotos del QR.

1. **En la tele** abre `https://tu-servidor/tv.html`. Puede ser el navegador de la Smart TV o una laptop conectada por HDMI (lo más confiable para que se escuche la voz).
2. **Cada jugador** escanea el código QR con su celular, escribe su nombre y le sale su tabla. Antes de empezar puede tocar "Cambiar de tabla".
3. Elige en la tele cómo se gana y la velocidad, y dale **¡Empezar!**
4. Cuando cantan una carta que tienes, tócala para ponerle frijolito. Si te equivocas, tócala otra vez para quitarlo.
5. Cuando completes la figura, el botón **¡LOTERÍA!** empieza a latir: ¡apriétalo!
6. Al final puedes jugar otra ronda con las mismas tablas o con tablas nuevas. La tele lleva el marcador de quién va ganando.

Atajos en la tele (con teclado): **espacio** para pausar o seguir, **flecha derecha** para la siguiente carta.

## Consejos

- **La voz**: si hay audios grabados (ver "Voz grabada"), la tele los usa; si no, usa la voz en español del navegador, que funciona bien en Chrome y Edge en computadora. Algunos navegadores de Smart TV (como el de las Hisense) no tienen voz: ahí hacen falta los audios grabados o una laptop conectada a la tele. Si la tele se recarga en medio del juego, aparece un botón "🔊 Activar la voz".
- **Pantalla del celular**: el juego intenta evitar que la pantalla se apague. Si alguien se sale y vuelve a entrar, conserva su tabla.
- **"Nueva sala"** en la tele crea un código nuevo (los jugadores tienen que volver a entrar).
- Las salas que nadie usa se borran solas después de 12 horas. Si reinicias el servidor o reconstruyes la imagen, se pierden las salas abiertas.

## Voz grabada

Las teles que no traen voz en el navegador sí reproducen MP3. Los audios del cantor se generan una sola vez con OpenAI TTS (`gpt-4o-mini-tts`) y quedan en `public/audio/`:

Pon la clave en `.env` (no se sube a git ni entra a la imagen) y corre el script leyendo de ahí, para que la clave no quede en el historial de la terminal:

```bash
docker run --rm --env-file .env -v "$PWD":/app -w /app node:24-alpine node scripts/generar-audios.js           # solo los que faltan
docker run --rm --env-file .env -v "$PWD":/app -w /app node:24-alpine node scripts/generar-audios.js --force   # regenerar todos
```

Son 112 audios (cada carta sola y con su verso, más frases fijas) y `manifest.json`. Cuestan centavos de dólar (unos 8 minutos de audio a ~0.015 USD por minuto; revisa los precios de OpenAI). Después haz commit de `public/audio/` y reconstruye la imagen. Los navegadores guardan los MP3 una semana, así que si los regeneras puede tardar en notarse.

**Nombre del ganador:** si el servidor tiene `OPENAI_API_KEY` en `.env`, solo cuando el jugador acepta enviar su nombre o alias a OpenAI se generan en segundo plano "¡Lotería! ¡Ganó …!" y "¡Uy! …, todavía no es lotería." con la misma voz. Los audios viven solo en memoria. Hay topes por hora (80 por sala, 80 por IP y 600 en total) y 2000 al día, para que el peor caso no pase de alrededor de 1 USD diario. Si se alcanza el tope, el servidor lo avisa en los logs.

Recomendado en platform.openai.com: crea un proyecto solo para la lotería, con una clave restringida que únicamente pueda usar audio, y ponle un límite de gasto mensual. Si falla o no alcanza a generarse, la tele dice "¡Lotería! ¡Tenemos ganador!" y el nombre se ve en pantalla.

La casilla es opcional y está desmarcada inicialmente. Solo los anfitriones de la sala pueden solicitar los audios personalizados por Socket.IO. Para desactivarlo, quita `OPENAI_API_KEY` de `.env` y ejecuta `docker compose up -d`. La clave nunca llega al navegador.

## Archivos

- `server.js`: servidor (Express + Socket.IO); aquí viven las reglas y la baraja.
- `voz.js`: llamada a OpenAI TTS y caché de los nombres; la usan el servidor y `scripts/generar-audios.js`.
- `public/audio/`: audios grabados del cantor y su `manifest.json`.
- `public/tv.html`: pantalla de la tele (cantor).
- `public/index.html`: tabla del jugador en el celular.
- `public/control.html`: control remoto para quien maneja el juego.
- `public/cards.js`: las 54 cartas con sus versos. Puedes cambiar los dibujos (emojis), los colores o los versos aquí.
