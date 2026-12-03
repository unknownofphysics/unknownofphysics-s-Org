import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';

export function escapePdfHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function renderNodeToPngSafe(
  node: HTMLElement,
  pixelRatio = 1.5,
  backgroundColor = '#ffffff'
): Promise<string> {
  // Replace any broken or un-CORS-able external <img> in the clone with an inline SVG monogram
  const imgs = Array.from(node.querySelectorAll('img'));
  await Promise.all(
    imgs.map(
      (img) =>
        new Promise<void>((resolve) => {
          const src = img.getAttribute('src') || '';
          if (!src || src.startsWith('data:')) {
            resolve();
            return;
          }
          // Same-origin or local relative images usually load quickly
          if (img.complete && img.naturalWidth > 0) {
            resolve();
            return;
          }
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            resolve();
          };
          const timer = window.setTimeout(() => {
            // If slow or blocked, swap external non-data/non-local images to safe data URI so canvas never taints
            if (!img.complete || img.naturalWidth === 0) {
              if (src.startsWith('http://') || src.startsWith('https://')) {
                img.setAttribute(
                  'src',
                  'data:image/svg+xml;utf8,' +
                    encodeURIComponent(
                      '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><rect width="128" height="128" rx="24" fill="#1e293b"/><circle cx="64" cy="48" r="22" fill="#64748b"/><path d="M24 114c4-22 22-34 40-34s36 12 40 34" fill="#64748b"/></svg>'
                    )
                );
              }
            }
            finish();
          }, 1200);

          img.addEventListener(
            'load',
            () => {
              window.clearTimeout(timer);
              finish();
            },
            { once: true }
          );
          img.addEventListener(
            'error',
            () => {
              window.clearTimeout(timer);
              img.setAttribute(
                'src',
                'data:image/svg+xml;utf8,' +
                  encodeURIComponent(
                    '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><rect width="128" height="128" rx="24" fill="#1e293b"/><circle cx="64" cy="48" r="22" fill="#64748b"/><path d="M24 114c4-22 22-34 40-34s36 12 40 34" fill="#64748b"/></svg>'
                  )
              );
              finish();
            },
            { once: true }
          );
        })
    )
  );

  try {
    return await toPng(node, {
      quality: 0.98,
      pixelRatio,
      backgroundColor,
      cacheBust: false,
      skipFonts: false,
    });
  } catch {
    // Fallback if external Google Font stylesheets block cssRules via CORS
    return await toPng(node, {
      quality: 0.98,
      pixelRatio,
      backgroundColor,
      cacheBust: false,
      skipFonts: true,
    });
  }
}

export const downloadAsPdf = async (
  elementId: string,
  fileName: string
): Promise<boolean> => {
  const source = document.getElementById(elementId);
  if (!source) {
    console.error(`Element with id ${elementId} not found`);
    return false;
  }

  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-99999px';
  host.style.top = '0';
  host.style.opacity = '1';
  host.style.visibility = 'visible';
  host.style.pointerEvents = 'none';
  host.style.zIndex = '-1';
  host.style.background = '#ffffff';
  document.body.appendChild(host);

  try {
    const clone = source.cloneNode(true) as HTMLElement;
    clone.removeAttribute('id');
    clone.style.opacity = '1';
    clone.style.visibility = 'visible';
    clone.style.position = 'static';
    clone.style.width = 'auto';
    clone.style.height = 'auto';
    clone.style.overflow = 'visible';
    host.appendChild(clone);

    await new Promise((resolve) => setTimeout(resolve, 120));

    const rect = clone.getBoundingClientRect();
    const width = Math.max(Math.ceil(clone.scrollWidth || rect.width || 800), 320);
    const height = Math.max(Math.ceil(clone.scrollHeight || rect.height || 480), 200);

    const dataUrl = await renderNodeToPngSafe(clone, 1.5);
    const isLandscape = width > height;

    const pdf = new jsPDF({
      orientation: isLandscape ? 'landscape' : 'portrait',
      unit: 'px',
      format: [width, height],
      hotfixes: ['px_scaling'],
    });

    pdf.addImage(dataUrl, 'PNG', 0, 0, width, height);
    const safeFile = fileName.replace(/[^\w\-\u0980-\u09FF]+/g, '_');
    pdf.save(`${safeFile}.pdf`);
    return true;
  } catch (error) {
    console.error('PDF generation failed:', error);
    return false;
  } finally {
    if (host.parentNode) {
      host.parentNode.removeChild(host);
    }
  }
};

/**
 * Captures two or more card elements (e.g. Front + Back of a Student ID Card)
 * and combines them cleanly into a multi-page PDF document.
 */
export const downloadMultiPageCardsToPdf = async (
  elementIds: string[],
  fileName: string
): Promise<boolean> => {
  const sources = elementIds
    .map((id) => document.getElementById(id))
    .filter((el): el is HTMLElement => Boolean(el));

  if (sources.length === 0) {
    console.error('No card elements found for multi-page PDF:', elementIds);
    return false;
  }

  const firstComputedBg = window.getComputedStyle(sources[0]).backgroundColor;
  const pageBg =
    firstComputedBg && firstComputedBg !== 'rgba(0, 0, 0, 0)' && firstComputedBg !== 'transparent'
      ? firstComputedBg
      : '#020618';

  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-99999px';
  host.style.top = '0';
  host.style.opacity = '1';
  host.style.visibility = 'visible';
  host.style.pointerEvents = 'none';
  host.style.zIndex = '-1';
  host.style.background = pageBg;
  host.style.display = 'inline-block';
  document.body.appendChild(host);

  try {
    let pdf: jsPDF | null = null;
    let lockedWidth = 0;
    let lockedHeight = 0;

    for (let i = 0; i < sources.length; i++) {
      const source = sources[i];
      const clone = source.cloneNode(true) as HTMLElement;
      clone.removeAttribute('id');
      clone.style.opacity = '1';
      clone.style.visibility = 'visible';
      clone.style.position = 'static';

      if (lockedWidth > 0 && lockedHeight > 0) {
        clone.style.width = `${lockedWidth}px`;
        clone.style.height = `${lockedHeight}px`;
      } else {
        const srcRect = source.getBoundingClientRect();
        const explicitW = Math.round(source.offsetWidth || srcRect.width || 0);
        const explicitH = Math.round(source.offsetHeight || srcRect.height || 0);
        if (explicitW > 100 && explicitH > 100) {
          clone.style.width = `${explicitW}px`;
          clone.style.height = `${explicitH}px`;
        }
      }

      host.innerHTML = '';
      host.appendChild(clone);
      await new Promise((resolve) => setTimeout(resolve, 140));

      const rect = clone.getBoundingClientRect();
      const width =
        lockedWidth ||
        Math.max(Math.ceil(clone.offsetWidth || clone.scrollWidth || rect.width || 960), 320);
      const height =
        lockedHeight ||
        Math.max(Math.ceil(clone.offsetHeight || clone.scrollHeight || rect.height || 520), 220);

      if (i === 0) {
        lockedWidth = width;
        lockedHeight = height;
      }

      const dataUrl = await renderNodeToPngSafe(clone, 2, pageBg);
      const isLandscape = lockedWidth > lockedHeight;

      if (!pdf) {
        pdf = new jsPDF({
          orientation: isLandscape ? 'landscape' : 'portrait',
          unit: 'px',
          format: [lockedWidth, lockedHeight],
          hotfixes: ['px_scaling'],
        });
      } else {
        pdf.addPage([lockedWidth, lockedHeight], isLandscape ? 'landscape' : 'portrait');
      }

      pdf.addImage(dataUrl, 'PNG', 0, 0, lockedWidth, lockedHeight);
    }

    if (!pdf) return false;
    const safeFile = fileName.replace(/[^\w\-\u0980-\u09FF]+/g, '_');
    pdf.save(`${safeFile}.pdf`);
    return true;
  } catch (error) {
    console.error('Multi-page PDF generation failed:', error);
    return false;
  } finally {
    if (host.parentNode) {
      host.parentNode.removeChild(host);
    }
  }
};

/**
 * Multi-page A4 Bengali-safe PDF exporter that paginates discrete HTML blocks cleanly
 * so no MCQ question card or merit row is sliced horizontally across page breaks.
 */
export async function exportStructuredBlocksToA4Pdf(options: {
  fileName: string;
  headerHtml: string;
  blockHtmlList: string[];
  footerNote?: string;
}): Promise<void> {
  const PAGE_WIDTH_PX = 794;
  const PAGE_HEIGHT_PX = 1122;
  const PADDING_PX = 34;
  const MAX_CONTENT_HEIGHT_PX = PAGE_HEIGHT_PX - PADDING_PX * 2 - 28;

  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-99999px';
  host.style.top = '0';
  host.style.width = `${PAGE_WIDTH_PX}px`;
  host.style.background = '#ffffff';
  host.style.color = '#0f172a';
  host.style.fontFamily = '"Plus Jakarta Sans", "Hind Siliguri", system-ui, sans-serif';
  host.style.zIndex = '-1';
  document.body.appendChild(host);

  try {
    // 1. Measure header + every block height cleanly
    const measureBox = document.createElement('div');
    measureBox.style.width = `${PAGE_WIDTH_PX - PADDING_PX * 2}px`;
    host.appendChild(measureBox);

    const headerProbe = document.createElement('div');
    headerProbe.innerHTML = options.headerHtml;
    measureBox.appendChild(headerProbe);
    const headerHeight = headerProbe.getBoundingClientRect().height + 16;

    const blockHeights: number[] = [];
    for (const blockHtml of options.blockHtmlList) {
      const probe = document.createElement('div');
      probe.style.marginBottom = '10px';
      probe.innerHTML = blockHtml;
      measureBox.appendChild(probe);
      blockHeights.push(probe.getBoundingClientRect().height + 10);
    }

    host.removeChild(measureBox);

    // 2. Group blocks into A4 page buckets
    const pages: string[][] = [];
    let currentBucket: string[] = [];
    let currentHeight = headerHeight;

    for (let i = 0; i < options.blockHtmlList.length; i++) {
      const bh = blockHeights[i];
      if (currentBucket.length > 0 && currentHeight + bh > MAX_CONTENT_HEIGHT_PX) {
        pages.push(currentBucket);
        currentBucket = [];
        currentHeight = 36;
      }
      currentBucket.push(options.blockHtmlList[i]);
      currentHeight += bh;
    }
    if (currentBucket.length > 0 || pages.length === 0) {
      pages.push(currentBucket);
    }

    // 3. Render each page container -> PNG -> A4 PDF page
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });
    const pdfW = pdf.internal.pageSize.getWidth();
    const pdfH = pdf.internal.pageSize.getHeight();

    for (let pIdx = 0; pIdx < pages.length; pIdx++) {
      const pageEl = document.createElement('div');
      pageEl.style.width = `${PAGE_WIDTH_PX}px`;
      pageEl.style.minHeight = `${PAGE_HEIGHT_PX}px`;
      pageEl.style.padding = `${PADDING_PX}px`;
      pageEl.style.backgroundColor = '#ffffff';
      pageEl.style.color = '#0f172a';
      pageEl.style.boxSizing = 'border-box';
      pageEl.style.display = 'flex';
      pageEl.style.flexDirection = 'column';
      pageEl.style.justifyContent = 'space-between';
      pageEl.style.fontFamily = '"Plus Jakarta Sans", "Hind Siliguri", system-ui, sans-serif';

      const topSection = document.createElement('div');
      if (pIdx === 0) {
        const hdr = document.createElement('div');
        hdr.style.marginBottom = '16px';
        hdr.innerHTML = options.headerHtml;
        topSection.appendChild(hdr);
      } else {
        const contHdr = document.createElement('div');
        contHdr.style.display = 'flex';
        contHdr.style.justifyContent = 'space-between';
        contHdr.style.fontSize = '11px';
        contHdr.style.fontWeight = '700';
        contHdr.style.color = '#64748b';
        contHdr.style.borderBottom = '1px solid #e2e8f0';
        contHdr.style.paddingBottom = '8px';
        contHdr.style.marginBottom = '14px';
        contHdr.innerHTML = `<span>Unknown Of Physics · Academic Report</span><span>পৃষ্ঠা ${
          pIdx + 1
        } / ${pages.length}</span>`;
        topSection.appendChild(contHdr);
      }

      for (const html of pages[pIdx]) {
        const item = document.createElement('div');
        item.style.marginBottom = '10px';
        item.innerHTML = html;
        topSection.appendChild(item);
      }

      const footer = document.createElement('div');
      footer.style.marginTop = '16px';
      footer.style.paddingTop = '10px';
      footer.style.borderTop = '1px solid #e2e8f0';
      footer.style.display = 'flex';
      footer.style.justifyContent = 'space-between';
      footer.style.fontSize = '10px';
      footer.style.color = '#64748b';
      footer.innerHTML = `<span>${escapePdfHtml(
        options.footerNote || 'Unknown Of Physics · Official Academic Report'
      )}</span><span>Page ${pIdx + 1} of ${pages.length}</span>`;

      pageEl.appendChild(topSection);
      pageEl.appendChild(footer);

      host.innerHTML = '';
      host.appendChild(pageEl);

      await new Promise((r) => setTimeout(r, 40));
      const dataUrl = await renderNodeToPngSafe(pageEl, 1.5);

      if (pIdx > 0) pdf.addPage();
      pdf.addImage(dataUrl, 'PNG', 0, 0, pdfW, pdfH);
    }

    const safeFile = options.fileName.replace(/[^\w\-\u0980-\u09FF]+/g, '_');
    pdf.save(`${safeFile}.pdf`);
  } finally {
    if (host.parentNode) {
      host.parentNode.removeChild(host);
    }
  }
}

export function formatTimerSecondsLabel(sec: number): string {
  const s = Math.max(0, Math.round(sec || 0));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export async function downloadIndividualExamResultPdf(params: {
  examTitle: string;
  courseTitle?: string;
  mode: 'LIVE' | 'PRACTICE' | 'OFFLINE';
  studentName: string;
  studentRoll?: string;
  rank?: number | null;
  submission: {
    score: number;
    totalMarks: number;
    correctCount: number;
    wrongCount: number;
    unansweredCount: number;
    accuracyPct: number;
    timeTakenSeconds: number;
    submittedAt: string;
    answers: Record<string, number>;
  };
  questions: Array<{
    id: string;
    questionText: string;
    options: string[];
    correctIndex?: number;
    explanation?: string;
  }>;
}): Promise<void> {
  const {
    examTitle,
    courseTitle,
    mode,
    studentName,
    studentRoll,
    rank,
    submission,
    questions,
  } = params;

  const isOffline = mode === 'OFFLINE';
  const modeDisplayLabel =
    mode === 'LIVE'
      ? 'Live Exam'
      : mode === 'OFFLINE'
      ? 'Offline Exam'
      : 'Practice Exam';

  const fifthMetricCard = isOffline
    ? `<div style="padding:8px 10px;border-radius:8px;background:#f8fafc;border:1px solid #cbd5e1;">
          <div style="font-size:10px;font-weight:700;color:#475569;">নির্ভুলতা</div>
          <div style="font-size:15px;font-weight:900;color:#0f172a;">${submission.accuracyPct}%</div>
        </div>`
    : `<div style="padding:8px 10px;border-radius:8px;background:#f8fafc;border:1px solid #cbd5e1;">
          <div style="font-size:10px;font-weight:700;color:#475569;">সময় ও নির্ভুলতা</div>
          <div style="font-size:13px;font-weight:900;color:#0f172a;">${escapePdfHtml(
            formatTimerSecondsLabel(submission.timeTakenSeconds)
          )} (${submission.accuracyPct}%)</div>
        </div>`;

  const headerHtml = `
    <div style="border-bottom:2px solid #0f172a;padding-bottom:12px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;">
        <div>
          <div style="font-size:10.5px;font-weight:800;letter-spacing:0.12em;color:#e11d48;text-transform:uppercase;">Unknown Of Physics &middot; Student Exam Transcript</div>
          <h1 style="font-size:19px;font-weight:900;color:#0f172a;margin:4px 0;">${escapePdfHtml(
            examTitle
          )}</h1>
          ${
            courseTitle
              ? `<div style="font-size:11px;font-weight:700;color:#2563eb;margin-bottom:2px;">কোর্স: ${escapePdfHtml(
                  courseTitle
                )}</div>`
              : ''
          }
          <div style="font-size:12px;font-weight:700;color:#334155;">শিক্ষার্থী: ${escapePdfHtml(
            studentName
          )}${studentRoll ? ` (${escapePdfHtml(studentRoll)})` : ''}${
    typeof rank === 'number' ? ` &middot; মেরিট র‍্যাংক: #${rank}` : ''
  }</div>
        </div>
        <div style="text-align:right;font-size:11px;color:#475569;font-weight:700;">
          <div>মোড: ${modeDisplayLabel}</div>
          <div>${isOffline ? 'প্রকাশ:' : 'সাবমিট:'} ${escapePdfHtml(
            new Date(submission.submittedAt).toLocaleString('bn-BD', {
              dateStyle: 'medium',
              timeStyle: 'short',
            })
          )}</div>
        </div>
      </div>

      <div style="margin-top:12px;display:grid;grid-template-columns:repeat(5,1fr);gap:8px;">
        <div style="padding:8px 10px;border-radius:8px;background:#eff6ff;border:1px solid #bfdbfe;">
          <div style="font-size:10px;font-weight:700;color:#1d4ed8;">প্রাপ্ত নম্বর</div>
          <div style="font-size:15px;font-weight:900;color:#0f172a;">${submission.score} / ${
    submission.totalMarks
  }</div>
        </div>
        <div style="padding:8px 10px;border-radius:8px;background:#ecfdf5;border:1px solid #a7f3d0;">
          <div style="font-size:10px;font-weight:700;color:#047857;">সঠিক</div>
          <div style="font-size:15px;font-weight:900;color:#047857;">${
            submission.correctCount
          } টি</div>
        </div>
        <div style="padding:8px 10px;border-radius:8px;background:#fef2f2;border:1px solid #fecaca;">
          <div style="font-size:10px;font-weight:700;color:#b91c1c;">ভুল</div>
          <div style="font-size:15px;font-weight:900;color:#b91c1c;">${
            submission.wrongCount
          } টি</div>
        </div>
        <div style="padding:8px 10px;border-radius:8px;background:#f8fafc;border:1px solid #cbd5e1;">
          <div style="font-size:10px;font-weight:700;color:#475569;">স্কিপড</div>
          <div style="font-size:15px;font-weight:900;color:#334155;">${
            submission.unansweredCount
          } টি</div>
        </div>
        ${fifthMetricCard}
      </div>
    </div>
  `;

  const blockHtmlList =
    questions.length > 0
      ? questions.map((q, idx) => {
          const correctIdx = typeof q.correctIndex === 'number' ? q.correctIndex : -1;
          const chosenIdx = submission.answers?.[q.id];
          const isSkipped = typeof chosenIdx !== 'number';
          const isCorrect = !isSkipped && correctIdx >= 0 && chosenIdx === correctIdx;

          const statusLabel = isSkipped
            ? '<span style="color:#64748b;font-weight:800;">○ স্কিপড</span>'
            : isCorrect
            ? '<span style="color:#059669;font-weight:800;">✓ সঠিক</span>'
            : '<span style="color:#dc2626;font-weight:800;">✗ ভুল</span>';

          const optionsHtml = q.options
            .map((opt, oIdx) => {
              const isAnsKey = oIdx === correctIdx;
              const isUserPick = oIdx === chosenIdx;
              const bg = isAnsKey ? '#ecfdf5' : isUserPick ? '#fef2f2' : '#f8fafc';
              const border = isAnsKey ? '#6ee7b7' : isUserPick ? '#fca5a5' : '#e2e8f0';
              const tag = isAnsKey ? ' ✓ সঠিক' : isUserPick ? ' ✗ আপনার উত্তর' : '';
              return `<div style="padding:6px 8px;border-radius:6px;background:${bg};border:1px solid ${border};font-size:11px;font-weight:600;color:#0f172a;">${String.fromCharCode(
                65 + oIdx
              )}. ${escapePdfHtml(opt)}${
                tag ? `<strong style="margin-left:6px;">${tag}</strong>` : ''
              }</div>`;
            })
            .join('');

          return `
            <div style="border:1px solid #cbd5e1;border-radius:10px;padding:10px 12px;background:#ffffff;">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:7px;">
                <div style="font-size:12px;font-weight:800;color:#0f172a;line-height:1.45;">${
                  idx + 1
                }. ${escapePdfHtml(q.questionText)}</div>
                <div style="font-size:11px;white-space:nowrap;">${statusLabel}</div>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
                ${optionsHtml}
              </div>
              ${
                q.explanation
                  ? `<div style="margin-top:7px;padding:6px 9px;background:#f8fafc;border-radius:6px;border:1px solid #e2e8f0;font-size:10.5px;color:#334155;line-height:1.4;"><strong>ব্যাখ্যা:</strong> ${escapePdfHtml(
                      q.explanation
                    )}</div>`
                  : ''
              }
            </div>
          `;
        })
      : [
          `
            <div style="border:1px solid #cbd5e1;border-radius:12px;padding:18px;background:#f8fafc;">
              <h2 style="font-size:14px;font-weight:900;color:#0f172a;margin:0 0 8px 0;">অফলাইন পরীক্ষার মূল্যায়ন বিবরণী (Offline Exam Summary)</h2>
              <p style="font-size:12px;color:#475569;margin:0 0 14px 0;line-height:1.5;">
                এই পরীক্ষাটি অফলাইনে অনুষ্ঠিত হয়েছে এবং প্রশিক্ষক কর্তৃক প্রদত্ত ফলাফলের ভিত্তিতে মেধাক্রম নির্ধারিত হয়েছে।
              </p>
              <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;font-size:12px;">
                <div style="padding:10px;border-radius:8px;background:#ffffff;border:1px solid #e2e8f0;">
                  <div style="font-size:10.5px;color:#64748b;font-weight:700;">সঠিক উত্তর</div>
                  <div style="font-size:16px;font-weight:900;color:#047857;margin-top:2px;">${submission.correctCount} টি</div>
                </div>
                <div style="padding:10px;border-radius:8px;background:#ffffff;border:1px solid #e2e8f0;">
                  <div style="font-size:10.5px;color:#64748b;font-weight:700;">ভুল উত্তর</div>
                  <div style="font-size:16px;font-weight:900;color:#b91c1c;margin-top:2px;">${submission.wrongCount} টি</div>
                </div>
                <div style="padding:10px;border-radius:8px;background:#ffffff;border:1px solid #e2e8f0;">
                  <div style="font-size:10.5px;color:#64748b;font-weight:700;">অনুত্তরিত / স্কিপড</div>
                  <div style="font-size:16px;font-weight:900;color:#334155;margin-top:2px;">${submission.unansweredCount} টি</div>
                </div>
              </div>
              <div style="margin-top:12px;padding:10px 12px;border-radius:8px;background:#eff6ff;border:1px solid #bfdbfe;display:flex;justify-content:space-between;font-size:12px;font-weight:800;color:#1e3a8a;">
                <span>মোট প্রাপ্ত নম্বর: ${submission.score} / ${submission.totalMarks} (${submission.accuracyPct}%)</span>
                <span>${typeof rank === 'number' ? `মেরিট র‍্যাংক: #${rank}` : 'মেরিট লিস্ট প্রকাশিত'}</span>
              </div>
            </div>
          `,
        ];

  await exportStructuredBlocksToA4Pdf({
    fileName: `Result_${examTitle}_${studentName}`,
    headerHtml,
    blockHtmlList,
    footerNote: `${studentName} · ${examTitle} · Unknown Of Physics`,
  });
}
