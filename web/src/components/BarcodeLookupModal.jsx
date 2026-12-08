import { useEffect, useRef, useState } from 'react';

export function BarcodeLookupModal({ open, onClose, onLookup, busy = false }) {
  const dialogRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const controlsRef = useRef(null);
  const scanGenerationRef = useRef(0);
  const [code, setCode] = useState('');
  const [grams, setGrams] = useState('100');
  const [scannerAvailable, setScannerAvailable] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setCode('');
      setGrams('100');
      setError('');
      setScannerAvailable(Boolean(window.isSecureContext && navigator.mediaDevices?.getUserMedia));
      if (!dialog.open) dialog.showModal();
    } else {
      stopCamera();
      if (dialog.open) dialog.close();
    }
  }, [open]);

  useEffect(() => () => stopCamera(), []);

  function stopCamera() {
    scanGenerationRef.current += 1;
    controlsRef.current?.stop();
    controlsRef.current = null;
    const stream = streamRef.current || videoRef.current?.srcObject;
    stream?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setScanning(false);
  }

  async function startCamera() {
    const scanGeneration = ++scanGenerationRef.current;
    setError('');
    try {
      const { BarcodeFormat, BrowserMultiFormatReader } = await import('@zxing/browser');
      const reader = new BrowserMultiFormatReader();
      reader.possibleFormats = [
        BarcodeFormat.EAN_13,
        BarcodeFormat.EAN_8,
        BarcodeFormat.UPC_A,
        BarcodeFormat.UPC_E,
        BarcodeFormat.ITF
      ];
      const controls = await reader.decodeFromConstraints(
        { video: { facingMode: { ideal: 'environment' } }, audio: false },
        videoRef.current,
        (result, _error, scannerControls) => {
          if (!result || scanGeneration !== scanGenerationRef.current) return;
          controlsRef.current = scannerControls;
          setCode(result.getText());
          stopCamera();
        }
      );
      if (scanGeneration !== scanGenerationRef.current) {
        controls.stop();
        return;
      }
      controlsRef.current = controls;
      streamRef.current = videoRef.current?.srcObject;
      setScanning(true);
    } catch (scanError) {
      if (scanGeneration !== scanGenerationRef.current) return;
      stopCamera();
      setError(scanError?.name === 'NotAllowedError'
        ? 'Accesso alla fotocamera negato. Inserisci il codice manualmente.'
        : 'Fotocamera non disponibile. Inserisci il codice manualmente.');
    }
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    try {
      await onLookup(code, grams);
    } catch (lookupError) {
      setError(lookupError.message || 'Ricerca del prodotto non riuscita.');
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      className="bg-sf text-tx border border-ln rounded-2xl p-6 max-w-md w-[calc(100%-28px)] m-auto"
    >
      <h2 className="text-lg font-bold mb-2">Aggiungi da codice a barre</h2>
      <p className="text-xs text-mt mb-4">
        Cerca il prodotto su Open Food Facts senza IA. Usa la fotocamera oppure inserisci il codice manualmente.
      </p>
      {scannerAvailable && (
        <div className="mb-4">
          <video ref={videoRef} className={`${scanning ? 'block' : 'hidden'} w-full rounded-xl bg-bg`} playsInline muted />
          <button
            type="button"
            onClick={scanning ? stopCamera : startCamera}
            className="bg-bg border border-ln hover:border-ac rounded-xl px-3 py-2 text-sm"
          >
            {scanning ? 'Ferma scansione' : 'Scansiona con la fotocamera'}
          </button>
        </div>
      )}
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className="block text-xs text-mt mb-1">Codice EAN/UPC</label>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength="14"
            required
            value={code}
            onChange={event => setCode(event.target.value.replace(/\D/g, ''))}
            placeholder="Es. 8000500037560"
            className="w-full bg-bg text-tx border border-ln focus:border-ac rounded-xl px-3 py-2 text-sm outline-none"
          />
        </div>
        <div>
          <label className="block text-xs text-mt mb-1">Quantità (g)</label>
          <input
            type="number"
            min="1"
            max="5000"
            step="1"
            required
            value={grams}
            onChange={event => setGrams(event.target.value)}
            className="w-full bg-bg text-tx border border-ln focus:border-ac rounded-xl px-3 py-2 text-sm outline-none"
          />
        </div>
        {error && <p role="alert" className="text-xs text-wa">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="bg-bg border border-ln hover:border-ac rounded-xl px-4 py-2 text-sm"
          >
            Annulla
          </button>
          <button
            type="submit"
            disabled={busy}
            className="bg-ac text-acdark font-semibold disabled:opacity-50 rounded-xl px-4 py-2 text-sm"
          >
            {busy ? 'Ricerca…' : 'Cerca prodotto'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
