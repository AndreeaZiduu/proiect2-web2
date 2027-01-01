import React, { useEffect, useRef, useState } from 'react';
import { StudioDialog } from '../studio/Editorial.jsx';
import { api, errorMessage } from '../studio/http.js';
import { Feedback, Field } from '../manager/ManagerData.jsx';

const scanErrors = {
  INVALID_QR: 'Cod invalid sau expirat. Cere un card nou.',
  CHECK_IN_UNAVAILABLE: 'Check-in-ul nu este disponibil pentru această clasă.',
  ALREADY_CHECKED_IN: 'Prezența este deja înregistrată.',
  INELIGIBLE: 'Dreptul alocat nu permite accesul la această clasă.',
  NOT_FOUND: 'Codul nu corespunde unei rezervări confirmate la această clasă.',
};

const cameraErrors = {
  NotAllowedError: 'Accesul la cameră a fost refuzat. Poți folosi un scaner USB.',
  NotFoundError: 'Nu am găsit o cameră. Poți folosi un scaner USB.',
  NotReadableError: 'Camera este ocupată sau indisponibilă. Poți folosi un scaner USB.',
};

function releaseCamera(camera) {
  camera.generation++;
  window.cancelAnimationFrame(camera.frame);
  camera.removeListeners?.();
  camera.removeListeners = null;
  camera.stream?.getTracks().forEach(track => track.stop());
  camera.stream = null;
}

export default function ReceptionistQr({ row, onClose, onCheckedIn }) {
  const camera = useRef({ generation: 0, stream: null, frame: 0 });
  const video = useRef(null);
  const input = useRef(null);
  const request = useRef(null);
  const starting = useRef(false);
  const restoreInputFocus = useRef(false);
  const [status, setStatus] = useState('idle');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');

  useEffect(() => {
    const capture = camera.current;
    return () => {
      releaseCamera(capture);
      request.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!busy && restoreInputFocus.current) {
      restoreInputFocus.current = false;
      input.current?.focus();
    }
  }, [busy, failure]);

  function stopCamera() {
    releaseCamera(camera.current);
    starting.current = false;
    if (video.current) video.current.srcObject = null;
    setStatus('idle');
  }

  async function checkIn(token) {
    if (request.current || !token) return;
    if (input.current) input.current.value = '';
    stopCamera();
    if (token.length > 1024) {
      setFailure(scanErrors.INVALID_QR);
      input.current?.focus();
      return;
    }
    setFailure('');
    setBusy(true);
    const controller = new AbortController();
    request.current = controller;
    try {
      await api('/classes/' + row.id + '/check-ins', {
        method: 'POST', body: { token }, idempotencyKey: crypto.randomUUID(), signal: controller.signal,
      });
      if (!controller.signal.aborted) onCheckedIn();
    } catch (error) {
      if (!controller.signal.aborted) {
        setFailure(scanErrors[error.code] ?? (error.status < 500
          ? errorMessage(error, 'Check-in-ul nu a putut fi efectuat.')
          : 'Nu am putut confirma rezultatul. Verifică lista participanților înainte de a scana din nou.'));
        restoreInputFocus.current = true;
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function startCamera() {
    if (starting.current || camera.current.stream || request.current) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setFailure('Camera este disponibilă numai într-un browser compatibil, prin HTTPS. Poți folosi un scaner USB.');
      return;
    }
    const capture = camera.current;
    const generation = ++capture.generation;
    starting.current = true;
    setFailure('');
    setStatus('starting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' } } });
      if (capture.generation !== generation) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      capture.stream = stream;
      const tracks = stream.getVideoTracks();
      function interrupted() {
        if (capture.generation !== generation) return;
        stopCamera();
        setFailure('Camera s-a întrerupt. Repornește camera sau folosește un scaner USB.');
      }
      capture.removeListeners = () => tracks.forEach(track => track.removeEventListener('ended', interrupted));
      tracks.forEach(track => track.addEventListener('ended', interrupted));
      if (tracks.every(track => track.readyState === 'ended')) {
        interrupted();
        return;
      }
      const { default: decode } = await import('jsqr');
      if (capture.generation !== generation) return;
      const view = video.current;
      view.srcObject = stream;
      setStatus('scanning');
      await view.play();
      if (capture.generation !== generation) return;
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('CAMERA_UNAVAILABLE');
      let last = -Infinity;
      function scan(now) {
        if (capture.generation !== generation) return;
        try {
          if (view.videoWidth && now - last >= 120) {
            last = now;
            const scale = Math.min(1, 960 / Math.max(view.videoWidth, view.videoHeight));
            canvas.width = Math.round(view.videoWidth * scale);
            canvas.height = Math.round(view.videoHeight * scale);
            context.drawImage(view, 0, 0, canvas.width, canvas.height);
            const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
            const code = decode(pixels.data, pixels.width, pixels.height, { inversionAttempts: 'attemptBoth' });
            if (code?.data) {
              void checkIn(code.data);
              return;
            }
          }
        } catch {
          interrupted();
          return;
        }
        capture.frame = window.requestAnimationFrame(scan);
      }
      capture.frame = window.requestAnimationFrame(scan);
    } catch (error) {
      if (capture.generation !== generation) return;
      stopCamera();
      setFailure(cameraErrors[error.name] ?? 'Camera nu a putut fi pornită. Poți folosi un scaner USB.');
    } finally {
      if (capture.generation === generation) starting.current = false;
    }
  }

  return <StudioDialog onDismiss={onClose}>
    <div className="dialog-body reception-stack">
      <h2 id="dialog-title">Check-in prin QR</h2>
      <p className="small muted">{row.serviceName} · {row.roomName}</p>
      <p>Membrul afișează cardul digital pe telefon. Codul este valabil 60 de secunde.</p>
      <video ref={video} className="reception-video" muted playsInline hidden={status !== 'scanning'} aria-label="Previzualizare cameră" />
      {status === 'starting' && <p role="status">Se așteaptă accesul la cameră…</p>}
      <div className="actions">
        {status === 'idle' ? <button className="button secondary" type="button" disabled={busy}
          onClick={startCamera}>Pornește camera</button> : <button className="button secondary" type="button"
          onClick={stopCamera}>Oprește camera</button>}
      </div>
      <form className="access-form" onSubmit={event => {
        event.preventDefault();
        void checkIn(input.current.value.trim());
      }}>
        <Field label="Codul citit la scanare">
          <input ref={input} type="password" autoComplete="off" spellCheck={false} maxLength={1024} required disabled={busy} />
        </Field>
        <Feedback error={failure} />
        <button className="button primary" type="submit" disabled={busy}>
          {busy ? 'Se verifică…' : 'Înregistrează check-in'}
        </button>
      </form>
    </div>
  </StudioDialog>;
}
