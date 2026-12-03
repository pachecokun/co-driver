/**
 * Zero-cost P2P WebRTC Networking + Voice Chat via PeerJS (with BroadcastChannel local bridge
 * for instant same-browser two-tab testing).
 */

const ICE_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};

function hostPeerId(roomCode) {
  return `codriver-rally-${roomCode.toUpperCase()}-driver`;
}

export function createNetworkSession({
  role, // 'driver' | 'navigator'
  roomCode,
  enableVoice,
  remoteAudioEl,
  onStatus,
  onConnected,
  onDisconnected,
  onMessage,
  onVoiceState,
}) {
  const code = roomCode.trim().toUpperCase();
  const senderId = `${role}-${Math.random().toString(36).slice(2, 7)}`;

  let peer = null;
  let dataConn = null;
  let mediaCall = null;
  let localStream = null;
  let bc = null;
  let peerConnected = false;
  let bcConnected = false;
  let micMuted = false;
  let destroyed = false;
  let voiceActive = false;
  let voiceError = null;

  const isVoiceEnabled = () => (typeof enableVoice === 'function' ? !!enableVoice() : !!enableVoice);

  function emitVoice() {
    onVoiceState?.({
      enabled: isVoiceEnabled(),
      active: voiceActive,
      muted: micMuted,
      error: voiceError,
    });
  }

  async function initMic() {
    if (!isVoiceEnabled()) return null;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      voiceError = 'HTTPS required for mic';
      emitVoice();
      return null;
    }
    try {
      localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      emitVoice();
      return localStream;
    } catch (err) {
      voiceError = err?.name === 'NotAllowedError' ? 'Mic permission denied' : 'Mic unavailable';
      emitVoice();
      return null;
    }
  }

  function attachRemoteStream(stream) {
    if (!remoteAudioEl || !stream) return;
    remoteAudioEl.srcObject = stream;
    remoteAudioEl.play().catch(() => {});
    voiceActive = true;
    voiceError = null;
    emitVoice();
  }

  function setupBroadcastChannel() {
    if (typeof BroadcastChannel === 'undefined') return;
    bc = new BroadcastChannel(`codriver-rally-bc-${code}`);
    bc.onmessage = (ev) => {
      if (destroyed) return;
      const packet = ev.data;
      if (!packet || packet._from === senderId) return;

      if (packet.type === '__hello') {
        bcConnected = true;
        bc.postMessage({ _from: senderId, type: '__welcome' });
        if (!peerConnected) {
          onStatus?.('connected', `LOCAL · ${code}`);
          onConnected?.('local');
        }
        return;
      }
      if (packet.type === '__welcome') {
        bcConnected = true;
        if (!peerConnected) {
          onStatus?.('connected', `LOCAL · ${code}`);
          onConnected?.('local');
        }
        return;
      }
      if (packet.type === '__bye') {
        bcConnected = false;
        if (!peerConnected) onDisconnected?.();
        return;
      }

      // If WebRTC data channel is already active, ignore duplicate BC traffic
      if (!peerConnected) {
        onMessage?.(packet);
      }
    };

    bc.postMessage({ _from: senderId, type: '__hello' });
  }

  function setupDataConn(conn) {
    dataConn = conn;
    conn.on('open', () => {
      if (destroyed) return;
      peerConnected = true;
      onStatus?.('connected', `P2P · ${code}`);
      onConnected?.('p2p');
    });
    conn.on('data', (data) => {
      if (destroyed) return;
      onMessage?.(data);
    });
    conn.on('close', () => {
      peerConnected = false;
      if (!destroyed && !bcConnected) {
        onStatus?.('waiting', `WAIT · ${code}`);
        onDisconnected?.();
      }
    });
    conn.on('error', () => {
      peerConnected = false;
    });
  }

  async function start() {
    onStatus?.('connecting', `JOIN · ${code}`);
    setupBroadcastChannel();
    // Only request mic upfront on Navigator (who initiates the call);
    // Driver requests mic lazily when a Navigator actually calls so solo drivers never get a mic prompt!
    if (role !== 'driver') {
      await initMic();
    }

    if (destroyed) return;

    if (typeof window.Peer === 'undefined') {
      if (!bcConnected) {
        onStatus?.('waiting', `LOCAL · ${code}`);
      }
      return;
    }

    const myId =
      role === 'driver'
        ? hostPeerId(code)
        : `codriver-rally-${code}-nav-${Math.random().toString(36).slice(2, 6)}`;

    try {
      peer = new window.Peer(myId, {
        debug: 0,
        config: ICE_CONFIG,
      });
    } catch {
      onStatus?.('waiting', `LOCAL · ${code}`);
      return;
    }

    peer.on('open', () => {
      if (destroyed) return;
      if (role === 'driver') {
        if (!bcConnected) onStatus?.('waiting', `ROOM · ${code}`);
      } else {
        // Navigator connects to Driver's Peer ID
        const targetId = hostPeerId(code);
        const conn = peer.connect(targetId, { reliable: false });
        setupDataConn(conn);

        if (localStream) {
          try {
            mediaCall = peer.call(targetId, localStream);
            mediaCall.on('stream', attachRemoteStream);
            mediaCall.on('close', () => {
              voiceActive = false;
              emitVoice();
            });
          } catch {
            // Voice call optional if peer doesn't answer
          }
        }
      }
    });

    peer.on('connection', (conn) => {
      if (destroyed) return;
      setupDataConn(conn);
    });

    peer.on('call', async (call) => {
      if (destroyed) return;
      mediaCall = call;
      if (isVoiceEnabled() && !localStream) {
        await initMic();
      }
      if (destroyed) return;
      call.answer(localStream || undefined);
      call.on('stream', attachRemoteStream);
      call.on('close', () => {
        voiceActive = false;
        emitVoice();
      });
    });

    peer.on('error', (err) => {
      if (destroyed) return;
      if (bcConnected) return;
      if (err?.type === 'peer-unavailable') {
        onStatus?.('error', `NO ROOM ${code}`);
      } else if (err?.type === 'unavailable-id') {
        onStatus?.('error', `ROOM IN USE`);
      } else {
        onStatus?.('waiting', `ROOM · ${code}`);
      }
    });
  }

  function send(payload) {
    if (destroyed) return;
    if (peerConnected && dataConn && dataConn.open) {
      try {
        dataConn.send(payload);
        return;
      } catch {
        // fallback to BC
      }
    }
    if (bc && bcConnected) {
      bc.postMessage({ ...payload, _from: senderId });
    }
  }

  function toggleMute() {
    if (!localStream) return false;
    micMuted = !micMuted;
    for (const track of localStream.getAudioTracks()) {
      track.enabled = !micMuted;
    }
    emitVoice();
    return micMuted;
  }

  function destroy() {
    destroyed = true;
    try {
      if (bc) {
        bc.postMessage({ _from: senderId, type: '__bye' });
        bc.close();
      }
    } catch {}
    try { mediaCall?.close(); } catch {}
    try { dataConn?.close(); } catch {}
    try { peer?.destroy(); } catch {}
    if (localStream) {
      for (const t of localStream.getTracks()) t.stop();
    }
    if (remoteAudioEl) remoteAudioEl.srcObject = null;
  }

  start();

  return {
    code,
    send,
    toggleMute,
    destroy,
    isConnected: () => peerConnected || bcConnected,
  };
}
