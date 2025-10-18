require('dotenv').config();
const express = require('express');
const bodyParser = require('body-parser');
const sqlite3 = require('sqlite3').verbose();
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const crypto = require('crypto');
const twilio = require('twilio');

const app = express();
app.use(bodyParser.urlencoded({ extended: false }));
app.use(bodyParser.json());

const PORT = process.env.PORT || 3000;
const DB_FILE = process.env.DB_FILE || './data/comibot.db';
const MUNICIPALITY = process.env.MUNICIPALITY_NAME || 'Municipio';
const COMISARIA_PHONE = process.env.COMISARIA_PHONE || 'No registrado';
const COMISARIA_ADDRESS = process.env.COMISARIA_ADDRESS || 'No registrado';
const OPERATOR_WHATSAPP = process.env.OPERATOR_WHATSAPP_NUMBER || null;
const TWILIO_WHATSAPP = process.env.TWILIO_WHATSAPP_NUMBER || null;

const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;
const twilioClient = (TWILIO_ACCOUNT_SID && TWILIO_AUTH_TOKEN) ? twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN) : null;

// Load intents
const INTENTS = JSON.parse(fs.readFileSync('./intents.json', 'utf8'));

// Init DB
if (!fs.existsSync('./data')) fs.mkdirSync('./data');
const db = new sqlite3.Database(DB_FILE);
db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS interactions (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    phone TEXT,
    timestamp INTEGER,
    intent TEXT,
    entities TEXT,
    level INTEGER,
    escalated INTEGER,
    operator_handled INTEGER,
    raw_message TEXT
  )`);
});

// Simple intent matcher: finds intent with utterance substring match (case-insensitive)
function matchIntent(message) {
  message = (message || '').toLowerCase().trim();
  if (!message) return { intent: 'saludo', confidence: 0.5 };

  for (const intent of INTENTS) {
    for (const utt of intent.utterances) {
      const pattern = utt.toLowerCase().trim();
      if (pattern.length === 0) continue;
      if (message.includes(pattern)) return { intent: intent.name, confidence: 0.9, intentObj: intent };
    }
  }

  // number menu quick handling
  const menuMap = { '1': 'violencia_intrafamiliar', '2': 'derechos_nna', '3': 'personas_mayores', '4': 'conciliaciones', '5': 'tramites' };
  if (menuMap[message]) return { intent: menuMap[message], confidence: 0.95, intentObj: INTENTS.find(i=>i.name===menuMap[message]) };

  return { intent: 'fallback', confidence: 0.3 };
}

// Helper to store interaction
function logInteraction({ user_id, phone, intent, entities, level, escalated, operator_handled, raw_message }) {
  const id = uuidv4();
  const ts = Date.now();
  db.run(`INSERT INTO interactions (id,user_id,phone,timestamp,intent,entities,level,escalated,operator_handled,raw_message)
    VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [id, user_id||null, phone||null, ts, intent||null, JSON.stringify(entities||{}), level||null, escalated?1:0, operator_handled?1:0, raw_message||null]);
}

// Build response by intent
function buildResponse(intentName, message, from) {
  const intent = INTENTS.find(i => i.name === intentName);
  if (!intent) return { text: "Lo siento, no entendí. Puedes escribir otra vez o escribir 'menu' para ver opciones." };

  let text = intent.response;
  text = text.replace(/\[MUNICIPALITY\]/g, MUNICIPALITY)
             .replace(/\[COMISARIA_PHONE\]/g, COMISARIA_PHONE)
             .replace(/\[COMISARIA_ADDRESS\]/g, COMISARIA_ADDRESS);

  if (intentName === 'violencia_intrafamiliar') {
    text += `\n\nSi estás en riesgo ahora mismo llama 123. ¿Deseas que te comparta teléfonos y la dirección de la Comisaría más cercana? Responde Sí/No.`;
  }

  if (intentName === 'saludo') {
    text += `\n\nSelecciona una opción:\n1️⃣ Violencia intrafamiliar\n2️⃣ Derechos de niños, niñas y adolescentes\n3️⃣ Personas mayores / Discapacidad\n4️⃣ Conciliaciones familiares\n5️⃣ Trámites e información general\nSi estás en peligro llama 123.`;
  }

  if (intentName === 'derivar_operador') {
    text += `\n\nCon tu permiso, te transfiero a un asesor humano. Responde "Sí" para aceptar o "No" para continuar con ComiBot.`;
  }

  if (intentName === 'fallback') {
    text = `Lo siento, no entendí. Puedes escribir 'menu' para ver opciones o escribir brevemente tu necesidad. Si estás en riesgo llama 123.`;
  }

  return { text };
}

// Send WhatsApp message via Twilio REST
async function sendWhatsAppMessage(to, body) {
  if (!twilioClient) {
    console.warn('Twilio client not configured. Message to', to, 'not sent. Body:', body);
    return false;
  }
  try {
    const msg = await twilioClient.messages.create({
      from: TWILIO_WHATSAPP,
      to: to,
      body: body
    });
    return msg;
  } catch (err) {
    console.error('Twilio send error', err);
    return false;
  }
}

// Webhook endpoint for incoming messages (Twilio will POST here)
app.post('/webhook', async (req, res) => {
  const body = req.body;
  const from = (body.From || body.from || '').toString();
  const text = (body.Body || body.body || body.message || '').toString().trim();

  const user_id = from ? crypto.createHash('sha256').update(from + (process.env.SECRET_KEY||'k')).digest('hex') : uuidv4();

  const match = matchIntent(text);
  const intentName = match.intent;

  let levelSuggested = null;
  let escalated = false;

  // Quick risk detection keywords
  const riskKeywords = ['peligro','me están agrediendo','me agredieron','me pegó','arma','amenaz','estoy en riesgo','estoy en peligro','llame 123','intento de suicidio','me estan agrediendo','me estan pegando','me están pegando'];
  const lowMsg = text.toLowerCase();
  const riskHit = riskKeywords.some(k => lowMsg.includes(k));

  if (riskHit) { levelSuggested = 1; escalated = true; }

  const resp = buildResponse(intentName, text, from);

  // Log interaction
  logInteraction({ user_id, phone: from, intent: intentName, entities: {}, level: levelSuggested, escalated, operator_handled: false, raw_message: text });

  // Send reply via Twilio
  if (twilioClient && TWILIO_WHATSAPP) {
    await sendWhatsAppMessage(from, resp.text);
    // Respond 200 to Twilio
    res.send('<Response></Response>');
  } else {
    // Return JSON for debugging if Twilio not configured
    res.json({ ok: true, reply: resp.text });
  }
});

// Simple endpoint to send messages from operator (secured by a simple secret in query for demo)
app.post('/send', bodyParser.json(), async (req, res) => {
  const secret = req.query.secret || req.headers['x-secret'];
  if (process.env.SECRET_KEY && secret !== process.env.SECRET_KEY) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const { to, message } = req.body;
  if (!to || !message) return res.status(400).json({ error: 'to and message required' });

  const result = await sendWhatsAppMessage(to, message);
  if (!result) return res.status(500).json({ error: 'send failed' });
  res.json({ ok: true, sid: result.sid });
});

// Admin stats
app.get('/admin/stats', async (req, res) => {
  db.all(`SELECT intent, COUNT(*) as cnt FROM interactions GROUP BY intent ORDER BY cnt DESC LIMIT 50`, [], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    db.get(`SELECT COUNT(*) as total FROM interactions`, [], (err2, total) => {
      if (err2) return res.status(500).json({ error: err2.message });
      res.json({ total_interactions: total.total, top_intents: rows });
    });
  });
});

app.get('/health', (req,res) => res.send('ComiBot OK'));

app.listen(PORT, () => {
  console.log(`ComiBot server running on port ${PORT}`);
});
