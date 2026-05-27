import { useEffect, useMemo, useRef, useState } from 'react';

const LIGHTING_OPTIONS = [
  { value: '', label: 'leer / nicht angegeben' },
  { value: 'constant_light', label: 'constant_light' },
  { value: 'daylight', label: 'daylight' },
  { value: 'low_light', label: 'low_light' },
  { value: 'mixed_light', label: 'mixed_light' },
  { value: 'reflections', label: 'reflections' }
];

const CAMERA_OPTIONS = [
  { value: '', label: 'leer / nicht angegeben' },
  { value: 'front', label: 'front' },
  { value: 'slightly_left', label: 'slightly_left' },
  { value: 'slightly_right', label: 'slightly_right' },
  { value: 'angled', label: 'angled' },
  { value: 'handheld', label: 'handheld' }
];

const ENV_OPTIONS = [
  { value: 'labor', label: 'labor' },
  { value: 'real', label: 'real' }
];

function App() {
  const [baseUrl, setBaseUrl] = useState('http://192.168.2.196');
  const [connectionMsg, setConnectionMsg] = useState('');
  const [status, setStatus] = useState(null);
  const [codes, setCodes] = useState([]);
  const [selectedCode, setSelectedCode] = useState('');
  const [busy, setBusy] = useState(false);

  const [videoFileName, setVideoFileName] = useState('video_001.webm');
  const [environment, setEnvironment] = useState('labor');
  const [lighting, setLighting] = useState('');
  const [cameraPosition, setCameraPosition] = useState('');
  const [distance, setDistance] = useState('');
  const [notes, setNotes] = useState('');

  const [cameraError, setCameraError] = useState('');
  const [recording, setRecording] = useState(false);
  const [recordingMsg, setRecordingMsg] = useState('');
  const [downloadUrl, setDownloadUrl] = useState('');

  const [roi, setRoi] = useState(null);
  const [roiWarn, setRoiWarn] = useState('');
  const [drawing, setDrawing] = useState(false);
  const [csvLogText, setCsvLogText] = useState('');
  const [logMsg, setLogMsg] = useState('');

  const videoRef = useRef(null);
  const overlayRef = useRef(null);
  const streamRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const draftRectRef = useRef(null);

  const selectedCodeDescription = useMemo(() => {
    return codes.find((c) => c.code === selectedCode)?.description || '-';
  }, [codes, selectedCode]);

  useEffect(() => {
    return () => {
      stopStream();
      if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    };
  }, [downloadUrl]);

  const sanitizeBaseUrl = (url) => url.replace(/\/$/, '');

  const apiGetJson = async (path, params = null) => {
    const normalized = sanitizeBaseUrl(baseUrl.trim());
    const query = params ? `?${new URLSearchParams(params).toString()}` : '';
    const response = await fetch(`${normalized}${path}${query}`);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText}`);
    }
    return response.json();
  };

  const apiGetText = async (path) => {
    const normalized = sanitizeBaseUrl(baseUrl.trim());
    const response = await fetch(`${normalized}${path}`);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText}`);
    }
    return response.text();
  };

  const loadStatus = async () => {
    const data = await apiGetJson('/api/status');
    setStatus(data);
    return data;
  };

  const loadCodes = async () => {
    const data = await apiGetJson('/api/codes');
    const incoming = data?.codes || [];
    setCodes(incoming);
    if (!selectedCode && incoming.length) {
      setSelectedCode(incoming[0].code);
    }
  };

  const testConnection = async () => {
    if (!baseUrl.trim()) {
      setConnectionMsg('Bitte zuerst eine Basis-URL eingeben.');
      return;
    }
    setBusy(true);
    try {
      await Promise.all([loadStatus(), loadCodes()]);
      setConnectionMsg('✅ Verbindung erfolgreich.');
    } catch (error) {
      setConnectionMsg(`❌ Verbindung fehlgeschlagen: ${error.message}`);
    } finally {
      setBusy(false);
    }
  };

  const startCode = async () => {
    if (!selectedCode) return;
    setBusy(true);
    try {
      await apiGetJson('/api/error', { code: selectedCode });
      await loadStatus();
      setLogMsg(`Fehlercode ${selectedCode} gestartet.`);
    } catch (error) {
      setLogMsg(`Fehlercode konnte nicht gestartet werden: ${error.message}`);
    } finally {
      setBusy(false);
    }
  };

  const stopCode = async () => {
    setBusy(true);
    try {
      await apiGetJson('/api/stop');
      await loadStatus();
      setLogMsg('Fehlercode gestoppt.');
    } catch (error) {
      setLogMsg(`Stop fehlgeschlagen: ${error.message}`);
    } finally {
      setBusy(false);
    }
  };

  const startCamera = async () => {
    setCameraError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      drawOverlay();
    } catch (error) {
      setCameraError(`Kamera nicht verfügbar: ${error.message}`);
    }
  };

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const startRecording = () => {
    if (!videoFileName.trim()) {
      setRecordingMsg('Bitte zuerst einen Dateinamen setzen.');
      return;
    }
    if (!streamRef.current) {
      setRecordingMsg('Bitte zuerst die Kamera starten.');
      return;
    }
    if (downloadUrl) {
      URL.revokeObjectURL(downloadUrl);
      setDownloadUrl('');
    }
    chunksRef.current = [];
    const recorder = new MediaRecorder(streamRef.current, { mimeType: 'video/webm' });
    recorderRef.current = recorder;
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunksRef.current.push(event.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: 'video/webm' });
      const url = URL.createObjectURL(blob);
      setDownloadUrl(url);
      setRecordingMsg('Aufnahme beendet. Datei kann lokal heruntergeladen werden.');
    };
    recorder.start();
    setRecording(true);
    setRecordingMsg('Aufnahme läuft...');
  };

  const stopRecording = () => {
    if (recorderRef.current && recording) {
      recorderRef.current.stop();
      setRecording(false);
    }
  };

  const toNormalizedRect = (x0, y0, x1, y1) => {
    const canvas = overlayRef.current;
    if (!canvas) return null;
    const x = Math.min(x0, x1);
    const y = Math.min(y0, y1);
    const w = Math.abs(x1 - x0);
    const h = Math.abs(y1 - y0);
    if (w < 5 || h < 5) return null;
    return {
      x: x / canvas.width,
      y: y / canvas.height,
      w: w / canvas.width,
      h: h / canvas.height
    };
  };

  const getPointerPos = (event) => {
    const canvas = overlayRef.current;
    const rect = canvas.getBoundingClientRect();
    const clientX = event.touches?.[0]?.clientX ?? event.clientX;
    const clientY = event.touches?.[0]?.clientY ?? event.clientY;
    return {
      x: ((clientX - rect.left) / rect.width) * canvas.width,
      y: ((clientY - rect.top) / rect.height) * canvas.height
    };
  };

  const pointerDown = (event) => {
    event.preventDefault();
    const start = getPointerPos(event);
    draftRectRef.current = { x0: start.x, y0: start.y, x1: start.x, y1: start.y };
    setDrawing(true);
    drawOverlay();
  };

  const pointerMove = (event) => {
    if (!drawing || !draftRectRef.current) return;
    event.preventDefault();
    const p = getPointerPos(event);
    draftRectRef.current.x1 = p.x;
    draftRectRef.current.y1 = p.y;
    drawOverlay();
  };

  const pointerUp = (event) => {
    if (!draftRectRef.current) return;
    event.preventDefault();
    const { x0, y0, x1, y1 } = draftRectRef.current;
    const normalized = toNormalizedRect(x0, y0, x1, y1);
    setRoi(normalized);
    setDrawing(false);
    draftRectRef.current = null;
    drawOverlay(normalized);
  };

  const drawOverlay = (forcedRoi = null) => {
    const canvas = overlayRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;

    const width = video.videoWidth || video.clientWidth || 640;
    const height = video.videoHeight || video.clientHeight || 360;
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height);

    const activeRoi = forcedRoi || roi;
    if (activeRoi) {
      ctx.strokeStyle = '#00ff91';
      ctx.lineWidth = 3;
      ctx.strokeRect(
        activeRoi.x * width,
        activeRoi.y * height,
        activeRoi.w * width,
        activeRoi.h * height
      );
    }

    if (draftRectRef.current) {
      const r = draftRectRef.current;
      ctx.strokeStyle = '#ff9f1a';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(Math.min(r.x0, r.x1), Math.min(r.y0, r.y1), Math.abs(r.x1 - r.x0), Math.abs(r.y1 - r.y0));
      ctx.setLineDash([]);
    }
  };

  const clearRoi = () => {
    setRoi(null);
    drawOverlay(null);
  };

  const loadCsv = async () => {
    try {
      const text = await apiGetText('/api/logs');
      setCsvLogText(text);
      setLogMsg('CSV erfolgreich geladen.');
    } catch (error) {
      setLogMsg(`CSV konnte nicht geladen werden: ${error.message}`);
    }
  };

  const saveLog = async () => {
    if (!videoFileName.trim()) {
      setLogMsg('⚠️ Kein Dateiname gesetzt.');
      return;
    }
    if (!roi) {
      setRoiWarn('⚠️ Kein ROI gesetzt. Du kannst trotzdem speichern.');
    } else {
      setRoiWarn('');
    }

    const params = {
      file: videoFileName,
      code: selectedCode || '',
      env: environment,
      roi_x: roi ? roi.x.toFixed(4) : '',
      roi_y: roi ? roi.y.toFixed(4) : '',
      roi_w: roi ? roi.w.toFixed(4) : '',
      roi_h: roi ? roi.h.toFixed(4) : '',
      lighting,
      camera: cameraPosition,
      distance,
      notes
    };

    try {
      await apiGetJson('/api/log', params);
      setLogMsg('✅ Logeintrag gespeichert.');
      await loadCsv();
    } catch (error) {
      setLogMsg(`❌ Logeintrag fehlgeschlagen: ${error.message}`);
    }
  };

  const clearLogOnEsp = async () => {
    if (!window.confirm('CSV-Log auf dem ESP32 wirklich löschen?')) return;
    try {
      await apiGetJson('/api/clear-log');
      setCsvLogText('');
      setLogMsg('Log auf ESP32 gelöscht.');
    } catch (error) {
      setLogMsg(`Löschen fehlgeschlagen: ${error.message}`);
    }
  };

  return (
    <main className="container">
      <h1>LED-Router Datenerzeugung</h1>

      <section>
        <h2>1) Verbindung zum ESP32</h2>
        <div className="row">
          <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="http://192.168.x.x" />
          <button onClick={testConnection} disabled={busy}>Verbindung testen</button>
          <button onClick={loadStatus}>Status aktualisieren</button>
        </div>
        <p>{connectionMsg}</p>
        <p>LED-Status: {status?.leds ? JSON.stringify(status.leds) : '-'}</p>
        <p>Aktiver Fehlercode: {String(status?.active_error_code ?? '-')}</p>
      </section>

      <section>
        <h2>2) Fehlercode steuern</h2>
        <div className="row">
          <button onClick={loadCodes}>Fehlercodes laden</button>
          <select value={selectedCode} onChange={(e) => setSelectedCode(e.target.value)}>
            {codes.map((c) => (
              <option key={c.code} value={c.code}>{c.code} — {c.description}</option>
            ))}
          </select>
          <button onClick={startCode} disabled={!selectedCode}>Fehlercode starten</button>
          <button onClick={stopCode}>Fehlercode stoppen</button>
        </div>
        <p>Beschreibung: {selectedCodeDescription}</p>
      </section>

      <section>
        <h2>3) Kamera und Aufnahme</h2>
        <div className="row">
          <button onClick={startCamera}>Kamera starten</button>
          <button onClick={startRecording} disabled={recording}>Aufnahme starten</button>
          <button onClick={stopRecording} disabled={!recording}>Aufnahme stoppen</button>
        </div>
        <p className="error">{cameraError}</p>
        <p>{recordingMsg}</p>
        <div className="videoWrap">
          <video ref={videoRef} playsInline muted onLoadedMetadata={drawOverlay} />
          <canvas
            ref={overlayRef}
            className="overlay"
            onMouseDown={pointerDown}
            onMouseMove={pointerMove}
            onMouseUp={pointerUp}
            onMouseLeave={pointerUp}
            onTouchStart={pointerDown}
            onTouchMove={pointerMove}
            onTouchEnd={pointerUp}
          />
        </div>
        {downloadUrl && (
          <a href={downloadUrl} download={videoFileName || 'aufnahme.webm'}>Video lokal herunterladen</a>
        )}
      </section>

      <section>
        <h2>4) ROI-Rechteck</h2>
        <div className="row">
          <button onClick={clearRoi}>Rechteck löschen</button>
        </div>
        <p>{roiWarn}</p>
        <pre>{roi ? JSON.stringify(roi, null, 2) : 'Kein ROI gesetzt'}</pre>
      </section>

      <section>
        <h2>5) Metadaten</h2>
        <div className="formGrid">
          <label>Dateiname<input value={videoFileName} onChange={(e) => setVideoFileName(e.target.value)} /></label>
          <label>Fehlercode<input value={selectedCode} onChange={(e) => setSelectedCode(e.target.value)} /></label>
          <label>Umgebung
            <select value={environment} onChange={(e) => setEnvironment(e.target.value)}>
              {ENV_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          <label>Licht
            <select value={lighting} onChange={(e) => setLighting(e.target.value)}>
              {LIGHTING_OPTIONS.map((o) => <option key={o.label} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          <label>Kamera
            <select value={cameraPosition} onChange={(e) => setCameraPosition(e.target.value)}>
              {CAMERA_OPTIONS.map((o) => <option key={o.label} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          <label>Entfernung (cm)<input value={distance} onChange={(e) => setDistance(e.target.value)} type="number" /></label>
          <label className="full">Notizen<textarea rows="3" value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        </div>
      </section>

      <section>
        <h2>6) Log speichern / anzeigen</h2>
        <div className="row">
          <button onClick={saveLog}>Logeintrag speichern</button>
          <button onClick={loadCsv}>CSV vom ESP32 laden</button>
          <button onClick={clearLogOnEsp}>Log auf ESP32 löschen</button>
        </div>
        <p>{logMsg}</p>
        <pre className="csvBlock">{csvLogText || 'Noch keine CSV geladen.'}</pre>
        {csvLogText && (
          <a
            href={URL.createObjectURL(new Blob([csvLogText], { type: 'text/csv;charset=utf-8' }))}
            download="esp32_logs.csv"
          >
            CSV herunterladen
          </a>
        )}
      </section>
    </main>
  );
}

export default App;
