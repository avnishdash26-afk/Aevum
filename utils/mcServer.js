'use strict';
// Minecraft Java server list ping, done directly over TCP. Live data, no caching.
const net = require('net');

const PROTOCOL = 47;       // any value works for a status request
const TIMEOUT_MS = 5000;

const varInt = value => {
  const out = [];
  let v = value >>> 0;
  do {
    let byte = v & 0x7f;
    v >>>= 7;
    if (v) byte |= 0x80;
    out.push(byte);
  } while (v);
  return Buffer.from(out);
};

const readVarInt = (buf, start) => {
  let value = 0;
  let shift = 0;
  let i = start;
  for (;;) {
    if (i >= buf.length) return null;
    const byte = buf[i++];
    value |= (byte & 0x7f) << shift;
    shift += 7;
    if (!(byte & 0x80)) return { value, next: i };
    if (shift > 28) throw new Error('VarInt too long');
  }
};

const mcString = text => {
  const bytes = Buffer.from(text, 'utf8');
  return Buffer.concat([varInt(bytes.length), bytes]);
};

const packet = data => Buffer.concat([varInt(data.length), data]);

// "host" or "host:port" -> { host, port }
function parseAddress(input) {
  const text = String(input).trim();
  const idx = text.lastIndexOf(':');
  if (idx > 0 && /^\d{1,5}$/.test(text.slice(idx + 1))) {
    return { host: text.slice(0, idx), port: Number(text.slice(idx + 1)) };
  }
  return { host: text, port: 25565 };
}

// Connects, asks for the status JSON, then measures latency with a ping packet
function ping(address) {
  const { host, port } = parseAddress(address);
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port });
    socket.setTimeout(TIMEOUT_MS);
    let buffer = Buffer.alloc(0);
    let stage = 'status';
    let sentAt = 0;
    let info = null;
    let done = false;

    const finish = (err, result) => {
      if (done) return;
      done = true;
      socket.destroy();
      if (err) reject(err);
      else resolve(result);
    };

    const handle = body => {
      const id = readVarInt(body, 0);
      if (!id) return;
      if (stage === 'status') {
        const len = readVarInt(body, id.next);
        if (!len) return;
        info = JSON.parse(body.subarray(len.next, len.next + len.value).toString('utf8'));
        stage = 'pong';
        sentAt = Date.now();
        const timestamp = Buffer.alloc(8);
        timestamp.writeBigInt64BE(BigInt(sentAt));
        socket.write(packet(Buffer.concat([varInt(0x01), timestamp])));
      } else {
        finish(null, { info, latency: Date.now() - sentAt });
      }
    };

    socket.on('connect', () => {
      const portBytes = Buffer.alloc(2);
      portBytes.writeUInt16BE(port);
      const handshake = packet(Buffer.concat([varInt(0x00), varInt(PROTOCOL), mcString(host), portBytes, varInt(1)]));
      const statusRequest = packet(varInt(0x00));
      socket.write(Buffer.concat([handshake, statusRequest]));
    });

    socket.on('data', chunk => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        const len = readVarInt(buffer, 0);
        if (!len) return;
        const total = len.next + len.value;
        if (buffer.length < total) return;
        const body = buffer.subarray(len.next, total);
        buffer = buffer.subarray(total);
        try {
          handle(body);
        } catch (error) {
          finish(error);
          return;
        }
        if (done) return;
      }
    });

    socket.on('timeout', () => finish(new Error('timed out')));
    socket.on('error', error => finish(error));
    socket.on('close', () => finish(new Error('connection closed')));
  });
}

// Minecraft colour names and legacy colour codes
const NAMED = {
  black: '#000000', dark_blue: '#0000AA', dark_green: '#00AA00', dark_aqua: '#00AAAA',
  dark_red: '#AA0000', dark_purple: '#AA00AA', gold: '#FFAA00', gray: '#AAAAAA',
  dark_gray: '#555555', blue: '#5555FF', green: '#55FF55', aqua: '#55FFFF',
  red: '#FF5555', light_purple: '#FF55FF', yellow: '#FFFF55', white: '#FFFFFF'
};
const LEGACY = {
  '0': '#000000', '1': '#0000AA', '2': '#00AA00', '3': '#00AAAA', '4': '#AA0000', '5': '#AA00AA',
  '6': '#FFAA00', '7': '#AAAAAA', '8': '#555555', '9': '#5555FF', a: '#55FF55', b: '#55FFFF',
  c: '#FF5555', d: '#FF55FF', e: '#FFFF55', f: '#FFFFFF'
};
const DEFAULT_STYLE = { color: '#FFFFFF', bold: false, italic: false, underline: false, strike: false };

// Splits "§a text" style strings into coloured segments
function legacySegments(text, base) {
  const out = [];
  let style = { ...base };
  let buf = '';
  const flush = () => {
    if (buf) out.push({ ...style, text: buf });
    buf = '';
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '§' && i + 1 < text.length) {
      const code = text[++i].toLowerCase();
      flush();
      if (LEGACY[code]) style = { ...base, color: LEGACY[code] };
      else if (code === 'l') style.bold = true;
      else if (code === 'o') style.italic = true;
      else if (code === 'n') style.underline = true;
      else if (code === 'm') style.strike = true;
      else if (code === 'r') style = { ...base };
    } else {
      buf += ch;
    }
  }
  flush();
  return out;
}

// Walks a JSON text component (with its extra parts) into coloured segments
function componentSegments(comp, inherited) {
  if (typeof comp === 'string') return legacySegments(comp, inherited);
  const style = { ...inherited };
  if (comp.color) {
    if (comp.color.startsWith('#')) style.color = comp.color.toUpperCase();
    else if (NAMED[comp.color]) style.color = NAMED[comp.color];
  }
  if (comp.bold !== undefined) style.bold = Boolean(comp.bold);
  if (comp.italic !== undefined) style.italic = Boolean(comp.italic);
  if (comp.underlined !== undefined) style.underline = Boolean(comp.underlined);
  if (comp.strikethrough !== undefined) style.strike = Boolean(comp.strikethrough);
  let out = typeof comp.text === 'string' && comp.text ? legacySegments(comp.text, style) : [];
  for (const child of comp.extra || []) out = out.concat(componentSegments(child, style));
  return out;
}

// MOTD -> array of lines, each an array of segments
function parseMotd(description) {
  const segments = componentSegments(description ?? '', DEFAULT_STYLE);
  const lines = [[]];
  for (const seg of segments) {
    const parts = seg.text.split('\n');
    parts.forEach((part, index) => {
      if (index > 0) lines.push([]);
      if (part) lines[lines.length - 1].push({ ...seg, text: part });
    });
  }
  return lines.filter(line => line.length > 0);
}

// Turns the raw status JSON into the fields the bot shows
function summarize(info, latency) {
  const favicon = typeof info.favicon === 'string' && info.favicon.includes(',')
    ? Buffer.from(info.favicon.split(',')[1], 'base64')
    : null;
  return {
    latency,
    version: info.version?.name || 'Unknown',
    protocol: info.version?.protocol ?? null,
    players: { online: info.players?.online ?? 0, max: info.players?.max ?? 0 },
    motd: parseMotd(info.description),
    favicon
  };
}

module.exports = { ping, summarize };
