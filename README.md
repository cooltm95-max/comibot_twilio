# ComiBot - Chatbot para Comisarías de Familia (WhatsApp/Twilio)

Proyecto listo para desplegar en una plataforma online (Render, Heroku, Railway, etc.) y conectar con WhatsApp vía Twilio.

## Contenido
- index.js: servidor Express + lógica básica de intents + integración Twilio REST.
- intents.json: frases de entrenamiento y respuestas.
- package.json: dependencias.
- .env.example: variables de entorno de ejemplo.
- data/: carpeta donde se crea la base SQLite.
- README.md: este archivo.

## Pasos rápidos de despliegue
1. Clona o descarga el proyecto.
2. `cp .env.example .env` y completa las variables con tus credenciales.
3. `npm install`
4. `npm start`
5. En Twilio Console: configura el webhook de tu número de WhatsApp (Sandbox o número aprobado) apuntando a:
   `https://<TU_DOMINIO>/webhook` (POST).
6. Prueba enviando mensajes al número de WhatsApp; el bot responderá automáticamente.

## Variables de entorno importantes (.env)
- TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN: credenciales Twilio.
- TWILIO_WHATSAPP_NUMBER: número WhatsApp en formato 'whatsapp:+XXXXXXXXXXX' (ej: 'whatsapp:+14155238886' Sandbox).
- OPERATOR_WHATSAPP_NUMBER: número del operador/asesor.
- MUNICIPALITY_NAME, COMISARIA_PHONE, COMISARIA_ADDRESS: datos que aparecerán en respuestas.
- DB_FILE: ruta a la base de datos SQLite.
- SECRET_KEY: clave para proteger endpoint /send en este ejemplo.

## Notas de seguridad y producción
- Agrega autenticación para endpoints administrativos.
- En producción, limita y anonimiza datos personales.
- Solicita aprobación de plantillas en WhatsApp Business para notificaciones estructuradas.
- Realiza pruebas de accesibilidad y flujo con el personal de la Comisaría.

Si quieres, creo también:
- Un script para desplegar en Render o Heroku.
- Plantillas de mensajes aprobables por WhatsApp para notificaciones.
- Un archivo .zip con todo listo para descargar (incluido).
