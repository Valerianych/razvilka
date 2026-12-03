// The invitation and reply travel through the authors' messenger. Only ICE
// address discovery uses STUN. The story travels on the negotiated data channel.
const peerText = new TextEncoder();
const peerReader = new TextDecoder('utf-8', {fatal:true});
const peerPacketLimit = 2 * 1024 * 1024;
const peerChunkSize = 12 * 1024;

async function peerTransform(bytes, stream, limit) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const pieces = [];
  let length = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    length += part.value.length;
    if (length > limit) { await reader.cancel(); throw new Error('Код слишком длинный.'); }
    pieces.push(part.value);
  }
  const result = new Uint8Array(length);
  let offset = 0;
  for (const piece of pieces) { result.set(piece, offset); offset += piece.length; }
  return result;
}

async function packPeerSignal(id, description) {
  let bytes = peerText.encode(description.sdp);
  let format = 'u';
  if (typeof CompressionStream === 'function' && typeof DecompressionStream === 'function') {
    bytes = await peerTransform(bytes, new CompressionStream('deflate'), 64000);
    format = 'z';
  }
  const data = btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  return ['rv1', id, (description.type === 'offer' ? 'o' : 'a') + format, data].join('.');
}

async function unpackPeerSignal(input, type) {
  const invalid = type === 'offer' ? 'Вставь приглашение, которое прислал ведущий.' : 'Вставь ответный код соавтора для этого приглашения.';
  const text = String(input).trim().split('#peer=').at(-1).replace(/\s/g,'');
  const match = text.length <= 96000 && /^rv1\.([a-f0-9]{24})\.([oa])([zu])\.([\w-]+)$/.exec(text);
  if (!match || match[2] !== (type === 'offer' ? 'o' : 'a')) throw new Error(invalid);
  try {
    let bytes = Uint8Array.from(atob(match[4].replaceAll('-','+').replaceAll('_','/')), c => c.charCodeAt(0));
    if (match[3] === 'z') bytes = await peerTransform(bytes, new DecompressionStream('deflate'), 64000);
    const sdp = peerReader.decode(bytes);
    const media = sdp.split(/\r?\n/).filter(line => line.startsWith('m='));
    if (bytes.length > 64000 || media.length !== 1 || !media[0].startsWith('m=application ') || !sdp.includes('a=fingerprint:')) throw new Error();
    return {id:match[1], description:{type, sdp}};
  } catch { throw new Error(invalid); }
}

async function gatherPeerSignal(pc, description, id) {
  await pc.setLocalDescription(description);
  if (pc.iceGatheringState !== 'complete') {
    await new Promise(resolve => {
      function finish() { clearTimeout(timer); pc.removeEventListener('icegatheringstatechange', changed); resolve(); }
      function changed() { if (pc.iceGatheringState === 'complete' || pc.signalingState === 'closed') finish(); }
      const timer = setTimeout(finish, 5500);
      pc.addEventListener('icegatheringstatechange', changed);
      changed();
    });
  }
  if (!pc.localDescription?.sdp.includes('a=candidate:')) throw new Error('Браузер не нашёл сетевой адрес. Проверь подключение или открой редактор в другой сети.');
  return packPeerSignal(id, pc.localDescription);
}

function openPeerWire(isHost, handlers) {
  const pc = new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});
  let channel, buffer, received = 0, closed = false, disconnectTimer;
  function close(reason = '') {
    if (closed) return;
    closed = true; clearTimeout(disconnectTimer); buffer = null;
    channel?.close(); pc.close();
    handlers.close(reason);
  }
  function send(message) {
    if (closed || channel?.readyState !== 'open') throw new Error('Связь с участником прервалась.');
    const bytes = peerText.encode(JSON.stringify(message));
    if (bytes.length > peerPacketLimit) throw new Error('Проект слишком большой для передачи.');
    if (channel.bufferedAmount + bytes.length > peerPacketLimit * 4) throw new Error('Канал занят. Дождись отправки предыдущих правок.');
    try {
      channel.send(String(bytes.length));
      for (let i=0; i<bytes.length; i+=peerChunkSize) channel.send(bytes.subarray(i, i+peerChunkSize));
    } catch (error) { close('Не удалось передать правки.'); throw error; }
  }
  function bind(data) {
    if (channel || data.label !== 'razvilka-v1') { data.close(); return; }
    channel = data;
    channel.binaryType = 'arraybuffer';
    channel.onopen = () => handlers.open();
    channel.onclose = () => close();
    channel.onerror = () => close('Связь с участником прервалась.');
    channel.onmessage = event => {
      try {
        if (typeof event.data === 'string') {
          if (buffer || !/^[1-9]\d{0,6}$/.test(event.data) || Number(event.data)>peerPacketLimit) throw new Error();
          buffer = new Uint8Array(Number(event.data)); received = 0; return;
        }
        const part = new Uint8Array(event.data);
        if (!buffer || !part.length || part.length>peerChunkSize || received+part.length>buffer.length) throw new Error();
        buffer.set(part, received); received += part.length;
        if (received === buffer.length) {
          const value = JSON.parse(peerReader.decode(buffer));
          buffer = null; handlers.message(value);
        }
      } catch { close('Получены некорректные данные. Открой новое приглашение.'); }
    };
  }
  pc.onconnectionstatechange = () => {
    clearTimeout(disconnectTimer);
    if (pc.connectionState === 'failed') close('Не удалось соединить устройства. Попробуйте другую сеть или общий VPN.');
    if (pc.connectionState === 'disconnected') disconnectTimer = setTimeout(() => close(), 12000);
  };
  if (isHost) bind(pc.createDataChannel('razvilka-v1', {ordered:true}));
  else pc.ondatachannel = event => bind(event.channel);
  return {pc, close, send};
}
