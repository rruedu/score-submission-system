import {
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  exportCanvasToSignatureDataUrl,
  resizeSignatureImageToDataUrl,
} from '../utils/imageResize.js';
import { showErrorModal } from '../utils/popup.js';
import { getErrorMessage } from './errors.js';

interface SignaturePadEditorProps {
  value: string | null;
  onChange: (nextDataUrl: string | null) => void;
  title?: string;
  uploadLabel?: string;
  helperText?: string;
  disabled?: boolean;
}

type InputMode = 'draw' | 'upload';
type InkColor = '#1d4ed8' | '#0f172a';

const CANVAS_WIDTH = 360;
const CANVAS_HEIGHT = 130;

export function SignaturePadEditor({
  value,
  onChange,
  title = 'ลายเซ็นอิเล็กทรอนิกส์',
  uploadLabel = 'อัปโหลดไฟล์รูปลายเซ็น (PNG / JPG / WebP / SVG)',
  helperText = 'สามารถวาดลายเซ็นด้วยเมาส์/นิ้ว หรืออัปโหลดไฟล์รูปลายเซ็นพื้นใสได้',
  disabled = false,
}: SignaturePadEditorProps) {
  const [mode, setMode] = useState<InputMode>('draw');
  const [inkColor, setInkColor] = useState<InkColor>('#1d4ed8');
  const [hasCanvasStrokes, setHasCanvasStrokes] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);

  const getCanvasPoint = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return { x: 0, y: 0 };
    }
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
    const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (disabled) {
      return;
    }
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) {
      return;
    }
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const pt = getCanvasPoint(event);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    ctx.lineTo(pt.x + 0.01, pt.y + 0.01);
    ctx.stroke();
    isDrawingRef.current = true;
    setHasCanvasStrokes(true);
    setErrorMessage(null);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || disabled) {
      return;
    }
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) {
      return;
    }
    const pt = getCanvasPoint(event);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const finishStroke = () => {
    if (!isDrawingRef.current) {
      return;
    }
    isDrawingRef.current = false;
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    try {
      const dataUrl = exportCanvasToSignatureDataUrl(canvas);
      onChange(dataUrl);
    } catch (error) {
      const msg = getErrorMessage(error, 'ไม่สามารถแปลงภาพลายเซ็นได้');
      setErrorMessage(msg);
    }
  };

  const handleClearCanvas = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasCanvasStrokes(false);
  };

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    setErrorMessage(null);
    try {
      const resized = await resizeSignatureImageToDataUrl(file);
      onChange(resized);
    } catch (error) {
      const msg = getErrorMessage(error, 'ไม่สามารถประมวลผลไฟล์รูปลายเซ็นได้');
      setErrorMessage(msg);
      await showErrorModal(msg);
    } finally {
      event.target.value = '';
    }
  };

  return (
    <div className="subcard signature-editor">
      <div className="row-between">
        <div>
          <strong>{title}</strong>
          <p className="subtitle" style={{ margin: '0.15rem 0 0 0' }}>
            {helperText}
          </p>
        </div>
        <div className="row-actions">
          <button
            type="button"
            className={mode === 'draw' ? 'btn-primary btn-compact' : 'btn-secondary btn-compact'}
            onClick={() => setMode('draw')}
            disabled={disabled}
          >
            วาดลายเซ็น
          </button>
          <button
            type="button"
            className={mode === 'upload' ? 'btn-primary btn-compact' : 'btn-secondary btn-compact'}
            onClick={() => setMode('upload')}
            disabled={disabled}
          >
            อัปโหลดไฟล์รูป
          </button>
        </div>
      </div>

      {errorMessage && (
        <div className="alert alert-error" role="alert" style={{ marginTop: '0.6rem' }}>
          {errorMessage}
        </div>
      )}

      {mode === 'draw' ? (
        <div className="signature-pad-area">
          <div className="row-between" style={{ marginBottom: '0.4rem' }}>
            <div className="row-actions" style={{ alignItems: 'center' }}>
              <span className="subtitle">สีหมึก:</span>
              <button
                type="button"
                className={
                  inkColor === '#1d4ed8'
                    ? 'btn-primary btn-compact'
                    : 'btn-secondary btn-compact'
                }
                onClick={() => setInkColor('#1d4ed8')}
                disabled={disabled}
              >
                น้ำเงิน
              </button>
              <button
                type="button"
                className={
                  inkColor === '#0f172a'
                    ? 'btn-primary btn-compact'
                    : 'btn-secondary btn-compact'
                }
                onClick={() => setInkColor('#0f172a')}
                disabled={disabled}
              >
                ดำ
              </button>
            </div>
            <button
              type="button"
              className="btn-secondary btn-compact"
              onClick={handleClearCanvas}
              disabled={disabled || !hasCanvasStrokes}
            >
              ล้างกระดาน
            </button>
          </div>
          <canvas
            ref={canvasRef}
            width={CANVAS_WIDTH}
            height={CANVAS_HEIGHT}
            className="signature-canvas"
            aria-label="พื้นที่วาดลายเซ็นอิเล็กทรอนิกส์"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishStroke}
            onPointerLeave={finishStroke}
            onPointerCancel={finishStroke}
          />
          <p className="subtitle" style={{ margin: '0.35rem 0 0 0' }}>
            วาดลายเซ็นในกรอบด้านบน ลายเซ็นจะถูกอัปเดตลงตัวอย่างอัตโนมัติ (อย่าลืมกดปุ่มบันทึก)
          </p>
        </div>
      ) : (
        <div style={{ marginTop: '0.75rem' }}>
          <label className="field">
            <span>{uploadLabel}</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
              onChange={handleFileUpload}
              disabled={disabled}
            />
          </label>
        </div>
      )}

      <div className="signature-preview-panel">
        <div className="row-between">
          <span className="subtitle">ตัวอย่างลายเซ็นที่จะใช้บนใบแจ้งผลคะแนน:</span>
          {value && (
            <button
              type="button"
              className="btn-secondary btn-compact"
              onClick={() => {
                handleClearCanvas();
                onChange(null);
              }}
              disabled={disabled}
            >
              ลบลายเซ็น
            </button>
          )}
        </div>
        {value ? (
          <div className="signature-preview-stage">
            <img
              src={value}
              alt="ตัวอย่างลายเซ็นอิเล็กทรอนิกส์"
              className="signature-preview-img"
            />
            <div className="signature-preview-line">
              ......................................................
            </div>
          </div>
        ) : (
          <p className="subtitle" style={{ margin: '0.35rem 0 0 0' }}>
            ยังไม่ได้ตั้งค่าลายเซ็นอิเล็กทรอนิกส์
          </p>
        )}
      </div>
    </div>
  );
}
