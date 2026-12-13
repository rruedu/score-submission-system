import { useState } from 'react';
import type { ApiClient, AuthenticatedAccount } from '@shared/index.js';
import { runWithPopup } from '../../utils/popup.js';
import { LoadingCard, RefreshButton, RefreshingPill } from '../LoadingFeedback.js';
import { SignaturePadEditor } from '../SignaturePadEditor.js';
import { useCachedQuery } from '../useCachedQuery.js';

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
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(null);
  const [savedSignature, setSavedSignature] = useState<string | null>(null);
  const [actionError, setErrorMessage] = useState<string | null>(null);

  const signatureQuery = useCachedQuery(api, 'getSignatureDirectory', [token], {
    loadingTitle: 'กำลังโหลดข้อมูลลายเซ็น...',
    refreshSuccessToast: 'อัปเดตข้อมูลลายเซ็นล่าสุดแล้ว',
    errorFallback: 'โหลดลายเซ็นไม่สำเร็จ',
    onData: (dir) => {
      const mine =
        dir.teachers.find((t) => t.teacherId === account.id)
          ?.signatureDataUrl ?? null;
      setSignatureDataUrl(mine);
      setSavedSignature(mine);
    },
  });

  const loading = signatureQuery.loading;
  const refreshing = signatureQuery.refreshing;
  const errorMessage = actionError ?? signatureQuery.error;
  const loadSignature = signatureQuery.reload;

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
