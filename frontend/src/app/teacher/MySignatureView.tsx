import { useCallback, useEffect, useState } from 'react';
import type {
  ApiClient,
  AuthenticatedAccount,
  SignatureDirectory,
} from '@shared/index.js';
import { cacheKeys, peekCached } from '../../api/dataCache.js';
import {
  runWithPopup,
  showSuccessToast,
  withColdLoadingPopup,
} from '../../utils/popup.js';
import { LoadingCard, RefreshButton, RefreshingPill } from '../LoadingFeedback.js';
import { SignaturePadEditor } from '../SignaturePadEditor.js';
import { getErrorMessage } from '../errors.js';

interface MySignatureViewProps {
  api: ApiClient;
  token: string;
  account: AuthenticatedAccount;
}

export function MySignatureView({
  api,
  token,
  account,
}: MySignatureViewProps) {
  const cachedDir = peekCached<SignatureDirectory>(
    api,
    cacheKeys.signatures(token),
  );
  const initialSig =
    cachedDir?.teachers.find((t) => t.teacherId === account.id)
      ?.signatureDataUrl ?? null;

  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(
    initialSig,
  );
  const [savedSignature, setSavedSignature] = useState<string | null>(
    initialSig,
  );
  const [loading, setLoading] = useState(!cachedDir);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadSignature = useCallback(
    async (options?: { manual?: boolean }) => {
      const cached = peekCached<SignatureDirectory>(
        api,
        cacheKeys.signatures(token),
      );
      if (cached && !options?.manual) {
        const mine =
          cached.teachers.find((t) => t.teacherId === account.id)
            ?.signatureDataUrl ?? null;
        setSignatureDataUrl(mine);
        setSavedSignature(mine);
        setLoading(false);
        setRefreshing(true);
      } else {
        setLoading(!cached);
        setRefreshing(Boolean(cached));
      }
      setErrorMessage(null);
      try {
        const dir = await withColdLoadingPopup(
          !cached || Boolean(options?.manual),
          'กำลังโหลดข้อมูลลายเซ็น...',
          () => api.getSignatureDirectory(token),
        );
        const mine =
          dir.teachers.find((t) => t.teacherId === account.id)
            ?.signatureDataUrl ?? null;
        setSignatureDataUrl(mine);
        setSavedSignature(mine);
        if (options?.manual) {
          showSuccessToast('อัปเดตข้อมูลลายเซ็นล่าสุดแล้ว');
        }
      } catch (error) {
        setErrorMessage(getErrorMessage(error, 'โหลดลายเซ็นไม่สำเร็จ'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [api, token, account.id],
  );

  useEffect(() => {
    void loadSignature();
  }, [loadSignature]);

  const handleSave = async () => {
    setErrorMessage(null);
    const res = await runWithPopup({
      loadingTitle: 'กำลังบันทึกลายเซ็นอิเล็กทรอนิกส์...',
      successTitle: signatureDataUrl
        ? 'บันทึกลายเซ็นอิเล็กทรอนิกส์เรียบร้อยแล้ว'
        : 'ลบลายเซ็นอิเล็กทรอนิกส์เรียบร้อยแล้ว',
      errorFallback: 'บันทึกลายเซ็นไม่สำเร็จ',
      onError: setErrorMessage,
      task: () =>
        api.updateMySignature({
          token,
          signatureDataUrl,
        }),
    });
    if (res) {
      setSavedSignature(res.signatureDataUrl);
      setSignatureDataUrl(res.signatureDataUrl);
    }
  };

  if (loading) {
    return <LoadingCard message="กำลังโหลดลายเซ็นของฉัน..." />;
  }

  const hasChanges = signatureDataUrl !== savedSignature;

  return (
    <section className="card">
      <div className="row-between">
        <div className="row-actions" style={{ alignItems: 'center' }}>
          <div>
            <h2 style={{ margin: 0 }}>ลายเซ็นของฉัน</h2>
            <p className="subtitle" style={{ margin: '0.2rem 0 0 0' }}>
              ตั้งค่าลายเซ็นอิเล็กทรอนิกส์สำหรับ {account.fullName} เพื่อใช้ลงนามอัตโนมัติในช่องครูที่ปรึกษาบนใบแจ้งผลคะแนนรายบุคคล
            </p>
          </div>
          <RefreshingPill visible={refreshing} />
        </div>
        <RefreshButton
          onClick={() => void loadSignature({ manual: true })}
          disabled={loading || refreshing}
        />
      </div>

      {errorMessage && (
        <div className="alert alert-error" role="alert" style={{ marginTop: '0.75rem' }}>
          {errorMessage}
        </div>
      )}

      <div className="stack" style={{ marginTop: '1rem' }}>
        <SignaturePadEditor
          value={signatureDataUrl}
          onChange={setSignatureDataUrl}
          title={`ลายเซ็นของ ${account.fullName}`}
          uploadLabel="อัปโหลดไฟล์รูปลายเซ็นของฉัน"
        />

        <div className="row-actions">
          <button
            type="button"
            className="btn-primary"
            onClick={() => void handleSave()}
            disabled={!hasChanges}
          >
            บันทึกลายเซ็นของฉัน
          </button>
        </div>
      </div>
    </section>
  );
}
