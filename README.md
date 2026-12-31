# 🎴 Lotería familiar

Lotería mexicana para jugar con la familia, cada quien desde su celular: **un jugador crea la sala y comparte el enlace**, los demás entran con su nombre y **cada celular canta las cartas** en voz alta con su verso (con botón 🔊/🔇 para silenciarlo). Se tocan las cartas para ponerles frijolito y se grita "¡Lotería!" con el botón. El servidor revisa que la lotería sea de verdad.

No hace falta tele, pero si quieren una pantalla grande se puede seguir usando la tele como cantor (`/tv.html`).

- Hasta 40 jugadores por sala (con 10 va sobrado).
- Formas de ganar: tabla llena, línea (fila, columna o diagonal), cuatro esquinas, centro, o cualquiera de esas.
- Velocidad ajustable (3, 5 o 7 segundos por carta), pausa y "siguiente carta".
- Modo fácil: en el celular brillan las cartas que ya salieron (bueno para niños y abuelos).
- Si alguien grita lotería sin tenerla, la tele lo anuncia 😄.
- Si se bloquea o recarga un celular, el jugador regresa con su misma tabla.
- Si el anfitrión se desconecta más de 30 segundos, otro jugador conectado se vuelve anfitrión.
- Si se desconectan todos (o la tele, en salas creadas desde la tele), el juego se pausa solo y sigue cuando alguien regresa.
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
cp -n .env.ejemplo .env   # y pon tu dominio real en PUBLIC_URL
chmod 600 .env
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

1. **El anfitrión** abre `https://tu-servidor/`, escribe su nombre y toca **Crear sala**.
2. Toca **📨 Invitar** para mandar el enlace por WhatsApp (o enseña el QR o el código de 4 letras).
3. **Cada jugador** abre el enlace, escribe su nombre y le sale su tabla. Antes de empezar puede tocar "Cambiar de tabla".
4. El anfitrión elige cómo se gana y la velocidad, y le da **¡Empezar!** Durante el juego puede pausar, pasar a la siguiente carta o terminar la ronda.
5. Cada celular canta las cartas. Con el botón 🔊 de arriba se silencia (o se vuelve a activar) solo en ese celular.
6. Cuando cantan una carta que tienes, tócala para ponerle frijolito. Si te equivocas, tócala otra vez para quitarlo.
7. Cuando completes la figura, el botón **¡LOTERÍA!** empieza a latir: ¡apriétalo!
8. Al final cada quien elige si conserva su tabla o la cambia, y la siguiente ronda empieza sola.

### Con la tele como cantor (opcional)

Abre `https://tu-servidor/tv.html` en la Smart TV o en una laptop conectada por HDMI. La tele crea su propia sala, enseña el QR y canta las cartas; los celulares se unen igual. Si los celulares también suenan, silencien con 🔇. Atajos en la tele (con teclado): **espacio** para pausar o seguir, **flecha derecha** para la siguiente carta.

## Consejos

- **La voz**: se usa la voz en español del navegador. Los navegadores solo dejan hablar después de tocar la pantalla: si recargas a media partida, toca cualquier parte (o el botón 🔇) para que vuelva a sonar. En el iPhone revisa que el interruptor de silencio no esté activado. Algunos navegadores de Smart TV no tienen voz; ahí conviene usar una laptop conectada a la tele.
- **Pantalla del celular**: el juego intenta evitar que la pantalla se apague. Si alguien se sale y vuelve a entrar, conserva su tabla.
- **"Nueva sala"** en la tele crea un código nuevo (los jugadores tienen que volver a entrar).
- Las salas que nadie usa se borran solas después de 12 horas. Si reinicias el servidor o reconstruyes la imagen, se pierden las salas abiertas.

## Archivos

- `server.js`: servidor (Express + Socket.IO); aquí viven las reglas y la baraja.
- `public/index.html`: el celular de cada jugador: crear o unirse a una sala, la tabla y, para el anfitrión, los controles del juego.
- `public/tv.html`: pantalla de la tele (cantor opcional).
- `public/control.html`: control remoto para quien maneja el juego.
- `public/cards.js`: las 54 cartas con sus versos. Puedes cambiar los dibujos (emojis), los colores o los versos aquí.
