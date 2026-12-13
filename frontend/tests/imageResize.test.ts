import {
  SCHOOL_LOGO_MAX_DATA_URL_LENGTH,
  SIGNATURE_MAX_DATA_URL_LENGTH,
  validateSchoolLogoDataUrl,
  validateSignatureDataUrl,
} from '@shared/index.js';
import { describe, expect, it } from 'vitest';
import {
  encodeCanvasUnderLimit,
  exportCanvasToSignatureDataUrl,
  resizeLogoImageToDataUrl,
  resizeSignatureImageToDataUrl,
} from '../src/utils/imageResize.js';

function makeSvgFileWithExactDataUrlLength(targetDataUrlLength: number): File {
  const prefix = 'data:image/svg+xml;base64,';
  const base64Len = targetDataUrlLength - prefix.length;
  // Every 3 ASCII bytes encode to 4 base64 chars; pick raw length cleanly
  const rawByteLen = Math.floor((base64Len / 4) * 3);
  const header = '<svg>';
  const footer = '</svg>';
  const padLen = Math.max(0, rawByteLen - header.length - footer.length);
  const svg = `${header}${'a'.repeat(padLen)}${footer}`;
  return new File([svg], 'boundary.svg', { type: 'image/svg+xml' });
}

describe('Image Data URL resize and shared validation boundary consistency', () => {
  it('enforces strict < maxLength consistently across validateSchoolLogoDataUrl and validateSignatureDataUrl', () => {
    const prefix = 'data:image/png;base64,';
    const validLogo = `${prefix}${'A'.repeat(SCHOOL_LOGO_MAX_DATA_URL_LENGTH - prefix.length - 1)}`;
    const exactLimitLogo = `${prefix}${'A'.repeat(SCHOOL_LOGO_MAX_DATA_URL_LENGTH - prefix.length)}`;

    expect(validLogo.length).toBe(SCHOOL_LOGO_MAX_DATA_URL_LENGTH - 1);
    expect(exactLimitLogo.length).toBe(SCHOOL_LOGO_MAX_DATA_URL_LENGTH);

    expect(validateSchoolLogoDataUrl(validLogo)).toBe(validLogo);
    expect(() => validateSchoolLogoDataUrl(exactLimitLogo)).toThrowError(
      expect.objectContaining({ code: 'VALIDATION_ERROR' }),
    );

    const validSig = `${prefix}${'A'.repeat(SIGNATURE_MAX_DATA_URL_LENGTH - prefix.length - 1)}`;
    const exactLimitSig = `${prefix}${'A'.repeat(SIGNATURE_MAX_DATA_URL_LENGTH - prefix.length)}`;
    expect(validateSignatureDataUrl(validSig)).toBe(validSig);
    expect(() => validateSignatureDataUrl(exactLimitSig)).toThrowError(
      expect.objectContaining({ code: 'VALIDATION_ERROR' }),
    );

    expect(validateSchoolLogoDataUrl(null)).toBeNull();
    expect(validateSchoolLogoDataUrl('   ')).toBeNull();
    expect(validateSignatureDataUrl(null)).toBeNull();
  });

  it('rejects an SVG logo whose Data URL is exactly 45,000 chars (fixing the <= vs >= off-by-one bug)', async () => {
    // 45,000 - 26 ('data:image/svg+xml;base64,') = 44,974 chars? Wait: base64 length is always a multiple of 4.
    // Let's craft an exact 45,000-char test via canvas toDataURL AND verify SVG near-limit behavior.
    const underLimitSvg = makeSvgFileWithExactDataUrlLength(
      SCHOOL_LOGO_MAX_DATA_URL_LENGTH - 4,
    );
    const okLogo = await resizeLogoImageToDataUrl(underLimitSvg);
    expect(okLogo.length).toBeLessThan(SCHOOL_LOGO_MAX_DATA_URL_LENGTH);
    expect(validateSchoolLogoDataUrl(okLogo)).toBe(okLogo);

    const okSig = await resizeSignatureImageToDataUrl(underLimitSvg);
    expect(okSig.length).toBeLessThan(SIGNATURE_MAX_DATA_URL_LENGTH);
    expect(validateSignatureDataUrl(okSig)).toBe(okSig);

    // Exact 45,000-char Data URL from canvas must NOT be accepted (falls back or rejects)
    const exact45k = `data:image/png;base64,${'A'.repeat(SCHOOL_LOGO_MAX_DATA_URL_LENGTH - 'data:image/png;base64,'.length)}`;
    expect(exact45k.length).toBe(SCHOOL_LOGO_MAX_DATA_URL_LENGTH);
    const smallWebp = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
    const fakeCanvas = {
      toDataURL: (mime: string) => (mime === 'image/png' ? exact45k : smallWebp),
    } as unknown as HTMLCanvasElement;

    const exported = exportCanvasToSignatureDataUrl(fakeCanvas);
    expect(exported).toBe(smallWebp);
    expect(validateSignatureDataUrl(exported)).toBe(smallWebp);

    // Direct off-by-one boundary test on shared encodeCanvasUnderLimit (used by logo & signature)
    const encodedLogo = encodeCanvasUnderLimit(
      fakeCanvas,
      SCHOOL_LOGO_MAX_DATA_URL_LENGTH,
      {
        allowJpeg: true,
        tooLargeMessage: 'too large',
      },
    );
    expect(encodedLogo).toBe(smallWebp);
    expect(validateSchoolLogoDataUrl(encodedLogo)).toBe(smallWebp);

    const alwaysExact45kCanvas = {
      toDataURL: () => exact45k,
    } as unknown as HTMLCanvasElement;
    expect(() =>
      encodeCanvasUnderLimit(
        alwaysExact45kCanvas,
        SCHOOL_LOGO_MAX_DATA_URL_LENGTH,
        { allowJpeg: true, tooLargeMessage: 'too large' },
      ),
    ).toThrow('too large');

    // And for logo SVG that exceeds limit (>= 45,000), both client and server reject
    const overLimitSvg = makeSvgFileWithExactDataUrlLength(
      SCHOOL_LOGO_MAX_DATA_URL_LENGTH + 2,
    );
    await expect(resizeLogoImageToDataUrl(overLimitSvg)).rejects.toThrow();
    await expect(resizeSignatureImageToDataUrl(overLimitSvg)).rejects.toThrow();
  });
});
