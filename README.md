# DominoLatino.es 🇩🇴
### Plataforma de Dominó Dominicano y Latino Multijugador (100% Personas Reales • Cero Bots)

Plataforma Web Mobile-First optimizada para jugar desde smartphones (Android e iOS) sin necesidad de descargar apps nativas pesadas. Desarrollada con tecnologías web modernas y respaldada por **Firebase (Firestore & Authentication)** para una experiencia multijugador fluida en tiempo real con latencia mínima.

---

## 📱 Características Mobile-First (98% Tráfico Celular)

- **Diseño Táctil y Ergonómico:** Controles optimizados para jugar con una sola mano (área del pulgar).
- **Atril 3D con Feedback Visual:** Fichas con relieve, sombreado y detección automática de jugadas válidas.
- **Doble Modo de Jugada:** Juega tocando directamente la ficha o arrastrándola (Drag & Drop) a los extremos del paño verde.
- **Reloj de Turno 25s:** Temporizador oficial para evitar partidas congeladas.
- **Chat Rápido Dominicano:** Botones de frases instantáneas (*¡Paso! ✋*, *¡Agua! 💧*, *¡Capicúa! 🔥*, *¡Trancado! 🔒*, *¡A correr! 🏃*).
- **Efectos de Audio Realistas:** Sonidos sintetizados por Web Audio API (golpe de ficha pesada, doble, paso y fanfarria de victoria) sin consumir ancho de banda en archivos MP3 pesados.

---

## 🎮 Modos de Juego

1. **Búsqueda Rápida 1 vs 1:** Emparejamiento automático por cola. Al haber 2 jugadores reales, la mesa se abre de inmediato (meta 100 pts con pozo de reserva).
2. **Búsqueda Rápida 2 vs 2:** Clásico dominó en parejas (4 humanos, 7 fichas cada uno, meta 200 pts).
3. **Mesa Privada con Código:** Crea una sala con código de 6 caracteres (ej. `#DOM48A`) o enlace directo para jugar exclusivamente con tus amigos.
4. **Reglamento:** Soporta **Modo Casual** (con bonos de Agua de Salida +10, Capicúa +25 y Pozo en Mano Ahogada) y **Formal Torneo FDD** (sin puntos extra).

---

## 🚀 Despliegue Gratis en GitHub Pages en 3 Pasos

### 1. Activar GitHub Pages en el Repositorio
1. En tu repositorio `victorfilmz/DominoLatino.es` en GitHub, entra a **Settings** > **Pages**.
2. En **Build and deployment** > **Branch**, selecciona `main` (o `master`) y carpeta `/(root)`.
3. Haz clic en **Save**. En un par de minutos tu juego estará en línea en:
   `https://victorfilmz.github.io/DominoLatino.es/`

### 2. Configurar Firebase (Base de Datos en Tiempo Real)
1. Entra a [Firebase Console](https://console.firebase.google.com/) y crea un proyecto gratuito (ej. `domino-latino-online`).
2. En el menú lateral, ve a **Authentication** > **Sign-in method** y activa **Anónimo (Anonymous)**.
3. En **Firestore Database**, crea una base de datos en modo producción o de prueba.
4. En las **Reglas de Seguridad** de Firestore, agrega:
   ```javascript
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /artifacts/{appId}/public/data/{document=**} {
         allow read, write: if request.auth != null;
       }
     }
   }
   ```
5. En la configuración del proyecto (ícono de engranaje ⚙️), registra una aplicación web y copia el objeto `firebaseConfig`.

### 3. Conectar Firebase al Juego
Al abrir tu web por primera vez desde el celular o navegador, toca el ícono de engranaje ⚙️ en la esquina superior derecha, pega tu JSON de `firebaseConfig` y pulsa **Guardar y Conectar**. ¡Listo! Los datos se guardan de forma persistente y el multijugador quedará 100% activo.
