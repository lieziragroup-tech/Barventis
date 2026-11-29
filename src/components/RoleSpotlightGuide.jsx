import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { getSpotlightGuideForRole } from '../config/roleSpotlightSteps';

/**
 * Interactive Role-Based Live DOM Spotlight Guide for Barventis.
 * - Phase 1 (prompt): Clean minimal guide sheet with topic grid & "Mulai dari Awal"
 * - Phase 2 (tour): Live SVG cutout spotlight targeting sidebar menus (`targetKind: 'sidebar'`)
 *   and stepping directly into each opened page to highlight real tabs & feature areas
 *   (`targetKind: 'page'`) with automatic `?tab=...` switching, MutationObserver mount tracking,
 *   and collision-free floating card placement.
 */
export default function RoleSpotlightGuide({
  mode = 'idle', // 'idle' | 'prompt' | 'tour'
  role = '',
  isHeadBarUser = false,
  basePath = '/dashboard',
  currentLocation = '',
  onNavigateRoute,
  onMobileSidebarVisibility,
  onAcceptTour,
  onDismiss,
  onComplete
}) {
  const [selectedTopic, setSelectedTopic] = useState('all');
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState(null);
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 720
  }));

  const roleGuide = useMemo(
    () => getSpotlightGuideForRole(role, isHeadBarUser, basePath),
    [role, isHeadBarUser, basePath]
  );

  useEffect(() => {
    if (mode === 'prompt') {
      setSelectedTopic('all');
      setStepIndex(0);
    } else if (mode === 'idle') {
      setTargetRect(null);
    }
  }, [mode]);

  const activeSteps = useMemo(() => {
    if (selectedTopic === 'all') return roleGuide.allSteps;
    const filtered = roleGuide.allSteps.filter((s) => s.topic === selectedTopic);
    return filtered.length > 0 ? filtered : roleGuide.allSteps;
  }, [roleGuide.allSteps, selectedTopic]);

  const safeIndex = Math.min(stepIndex, Math.max(0, activeSteps.length - 1));
  const currentStep = activeSteps[safeIndex];

  // Auto-navigate to the step's target route (including ?tab=... for multi-tab hubs)
  useEffect(() => {
    if (mode !== 'tour' || !currentStep?.route || typeof onNavigateRoute !== 'function') return;
    if (currentLocation !== currentStep.route) {
      onNavigateRoute(currentStep.route);
    }
  }, [mode, currentStep, currentLocation, onNavigateRoute]);

  // Sync mobile drawer visibility: open on sidebar menu steps, close on in-page feature steps
  useEffect(() => {
    if (typeof onMobileSidebarVisibility !== 'function') return;
    if (mode === 'tour' && currentStep) {
      onMobileSidebarVisibility(currentStep.targetKind === 'sidebar');
    } else {
      onMobileSidebarVisibility(false);
    }
  }, [mode, currentStep, onMobileSidebarVisibility]);

  const findTargetElement = useCallback((step, vw) => {
    if (!step) return null;
    const isMobile = vw < 768;
    const isSidebarStep = step.targetKind === 'sidebar';
    const navSlug = step.navTarget || (step.target ? step.target.replace(/^nav-/, '') : '');

    let candidates = [];
    if (isSidebarStep) {
      candidates = isMobile
        ? [
            navSlug ? `[data-tour="mob-${navSlug}"]` : null,
            step.target ? `[data-tour="${step.target}"]` : null,
            '[data-tour="main-workspace"]'
          ]
        : [
            navSlug ? `[data-tour="nav-${navSlug}"]` : null,
            step.target ? `[data-tour="${step.target}"]` : null,
            '[data-tour="sidebar-nav"]'
          ];
    } else {
      const fallbacks = Array.isArray(step.fallbackTargets) ? step.fallbackTargets : [];
      candidates = [
        step.target ? `[data-tour="${step.target}"]` : null,
        ...fallbacks.map((t) => `[data-tour="${t}"]`),
        '[data-tour="main-workspace"]'
      ];
    }

    for (const sel of candidates.filter(Boolean)) {
      const found = document.querySelector(sel);
      if (found) {
        const rect = found.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          return found;
        }
      }
    }
    return null;
  }, []);

  const measureCurrentTarget = useCallback((shouldScroll = false) => {
    if (mode !== 'tour' || !currentStep) {
      setTargetRect(null);
      return false;
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    setViewport({ width: vw, height: vh });

    const el = findTargetElement(currentStep, vw);
    if (!el) {
      setTargetRect(null);
      return false;
    }

    if (shouldScroll && typeof el.scrollIntoView === 'function') {
      const preRect = el.getBoundingClientRect();
      const isTallPanel = preRect.height > vh * 0.52;
      if (preRect.top < 64 || preRect.bottom > vh - 100) {
        el.scrollIntoView({
          behavior: 'smooth',
          block: isTallPanel ? 'start' : 'center',
          inline: 'nearest'
        });
      }
    }

    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) {
      setTargetRect(null);
      return false;
    }

    const isSidebarStep = currentStep.targetKind === 'sidebar';
    // Clamp tall in-page panels so the spotlight highlights the primary upper fold
    // and leaves generous collision-free space for the floating guide card.
    const maxSpotlightH = isSidebarStep
      ? Math.min(r.height, vh - 120)
      : Math.min(r.height, Math.max(160, Math.round(vh * 0.46)));

    const pad = 6;
    const clampedTop = Math.max(8, Math.min(vh - 60, r.top - pad));
    const clampedLeft = Math.max(8, r.left - pad);
    const clampedRight = Math.min(vw - 8, r.right + pad);
    const clampedBottom = Math.min(vh - 8, clampedTop + maxSpotlightH + pad * 2);

    setTargetRect({
      top: clampedTop,
      left: clampedLeft,
      width: Math.max(36, clampedRight - clampedLeft),
      height: Math.max(36, clampedBottom - clampedTop)
    });
    return true;
  }, [mode, currentStep, findTargetElement]);

  // Track lazy-loaded routes, Suspense tab switches, scrolling, and resizing via MutationObserver + timers
  useLayoutEffect(() => {
    if (mode !== 'tour' || !currentStep) return undefined;

    measureCurrentTarget(true);

    const timers = [
      window.setTimeout(() => measureCurrentTarget(true), 80),
      window.setTimeout(() => measureCurrentTarget(true), 240),
      window.setTimeout(() => measureCurrentTarget(false), 520),
      window.setTimeout(() => measureCurrentTarget(false), 900)
    ];

    let rafId = null;
    const scheduleMeasure = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        measureCurrentTarget(false);
      });
    };

    const observer = typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => scheduleMeasure())
      : null;

    if (observer && document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }

    window.addEventListener('resize', scheduleMeasure);
    window.addEventListener('scroll', scheduleMeasure, true);

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (observer) observer.disconnect();
      window.removeEventListener('resize', scheduleMeasure);
      window.removeEventListener('scroll', scheduleMeasure, true);
    };
  }, [mode, currentStep, currentLocation, measureCurrentTarget]);

  useEffect(() => {
    if (mode === 'idle') return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        onDismiss?.();
      } else if (mode === 'tour' && e.key === 'ArrowRight') {
        if (safeIndex < activeSteps.length - 1) setStepIndex((i) => i + 1);
      } else if (mode === 'tour' && e.key === 'ArrowLeft') {
        if (safeIndex > 0) setStepIndex((i) => i - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, safeIndex, activeSteps.length, onDismiss]);

  if (mode === 'idle') return null;

  const startTopicTour = (topicId) => {
    setSelectedTopic(topicId);
    setStepIndex(0);
    onAcceptTour?.(topicId);
  };

  // =========================================================================
  // PHASE 1: CLEAN MINIMAL GUIDE SHEET
  // =========================================================================
  if (mode === 'prompt') {
    return (
      <AnimatePresence>
        <div
          className="fixed inset-0 z-[150] flex items-end sm:items-center justify-center p-0 sm:p-4"
          style={{ background: 'rgba(7, 12, 18, 0.7)', backdropFilter: 'blur(3px)' }}
          onClick={onDismiss}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="guide-prompt-title"
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[440px] rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden"
            style={{
              background: 'var(--bg-secondary)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border)'
            }}
          >
            <div className="px-5 pt-5 pb-4 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--accent)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    Role: {roleGuide.roleLabel}
                  </div>
                  <h2 id="guide-prompt-title" className="text-[17px] font-bold leading-snug" style={{ margin: 0, color: 'var(--text-primary)' }}>
                    Panduan Interaktif Barventis
                  </h2>
                  <p className="text-[13px] leading-relaxed" style={{ margin: 0, color: 'var(--text-secondary)' }}>
                    Panduan akan menyorot tiap menu sidebar lalu langsung masuk menyorot setiap tab dan area fitur utamanya di layar.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onDismiss}
                  aria-label="Tutup panduan"
                  className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                  style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)' }}
                >
                  <X size={16} />
                </button>
              </div>

              {/* Single Divided Grid Container */}
              <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--border)' }}>
                <div
                  className="px-3.5 py-2 flex items-center justify-between text-[12px]"
                  style={{ background: 'var(--bg-tertiary)', borderBottom: '1px solid var(--border)' }}
                >
                  <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>Pilih bagian</span>
                  <span style={{ color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                    {roleGuide.allSteps.length} langkah
                  </span>
                </div>
                <div
                  className={`grid ${roleGuide.sectionCards.length === 3 ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2'} gap-px`}
                  style={{ background: 'var(--border)' }}
                >
                  {roleGuide.sectionCards.map((sec) => (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => startTopicTour(sec.id)}
                      className="p-3.5 text-left transition-colors cursor-pointer flex flex-col justify-start gap-1 hover:opacity-90"
                      style={{ background: 'var(--bg-secondary)', border: 'none' }}
                    >
                      <div className="w-full flex items-baseline justify-between gap-2">
                        <span className="text-[13px] font-bold" style={{ color: 'var(--text-primary)' }}>
                          {sec.label}
                        </span>
                        <span className="text-[11px] shrink-0" style={{ color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                          {sec.stepCount}
                        </span>
                      </div>
                      <p className="text-[11.5px] leading-snug" style={{ margin: 0, color: 'var(--text-secondary)' }}>
                        {sec.subtitle}
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              <p className="text-[12px] leading-relaxed" style={{ margin: 0, color: 'var(--text-muted)' }}>
                Buka kembali kapan saja lewat tombol <strong style={{ color: 'var(--text-primary)' }}>Panduan</strong> di pojok kanan atas.
              </p>
            </div>

            <div
              className="px-5 py-3.5 pb-5 sm:pb-4 flex items-center gap-2.5"
              style={{ borderTop: '1px solid var(--border)', background: 'var(--bg-tertiary)' }}
            >
              <button
                type="button"
                onClick={onDismiss}
                className="flex-1 min-h-[42px] px-3 rounded-xl text-[13px] font-semibold cursor-pointer"
                style={{
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-primary)'
                }}
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => startTopicTour('all')}
                className="flex-[1.45] min-h-[42px] px-4 rounded-xl text-[13px] font-bold cursor-pointer"
                style={{
                  background: 'var(--accent)',
                  border: 'none',
                  color: '#ffffff'
                }}
              >
                Mulai dari Awal
              </button>
            </div>
          </motion.div>
        </div>
      </AnimatePresence>
    );
  }

  // =========================================================================
  // PHASE 2: LIVE IN-PAGE DOM SPOTLIGHT OVERLAY
  // =========================================================================
  if (!currentStep) return null;

  const totalSteps = activeSteps.length;
  const isFirst = safeIndex === 0;
  const isLast = safeIndex >= totalSteps - 1;
  const progressPct = Math.round(((safeIndex + 1) / totalSteps) * 100);
  const sectionText = currentStep.sectionLabel || currentStep.section || roleGuide.roleLabel;
  const descriptionText = currentStep.description || currentStep.body || '';
  const isSidebarStep = currentStep.targetKind === 'sidebar';

  // Find index of next sidebar menu step (for optional quick jump when inside a page's features)
  const nextSidebarStepIndex = (() => {
    if (isSidebarStep) return -1;
    for (let i = safeIndex + 1; i < activeSteps.length; i += 1) {
      if (activeSteps[i].targetKind === 'sidebar') return i;
    }
    return -1;
  })();

  const isDesktop = viewport.width >= 768;
  const margin = isDesktop ? 20 : 12;
  const cardWidth = Math.min(392, viewport.width - margin * 2);
  const estCardHeight = 250;

  const tooltipStyle = (() => {
    if (!targetRect) {
      return {
        left: Math.max(margin, Math.round((viewport.width - cardWidth) / 2)),
        bottom: 24,
        width: cardWidth
      };
    }

    // 1. Desktop sidebar item -> place cleanly to the right of the expanded sidebar
    if (isDesktop && isSidebarStep && targetRect.left < 280) {
      const left = Math.min(
        viewport.width - cardWidth - margin,
        Math.max(264, targetRect.left + targetRect.width + 18)
      );
      const top = Math.max(
        margin,
        Math.min(viewport.height - estCardHeight - margin, targetRect.top - 12)
      );
      return { left, top, width: cardWidth };
    }

    // 2. In-page element -> pick collision-free placement with most available viewport space
    const spaceBelow = viewport.height - (targetRect.top + targetRect.height);
    const spaceAbove = targetRect.top;
    const spaceRight = viewport.width - (targetRect.left + targetRect.width);
    const spaceLeft = targetRect.left;

    const minLeftDesktop = isDesktop ? 260 : margin;
    const idealCenterX = Math.round(targetRect.left + targetRect.width / 2 - cardWidth / 2);
    const clampedX = Math.max(
      minLeftDesktop,
      Math.min(viewport.width - cardWidth - margin, idealCenterX)
    );

    if (spaceBelow >= estCardHeight + 18) {
      return {
        left: clampedX,
        top: Math.min(viewport.height - estCardHeight - margin, targetRect.top + targetRect.height + 14),
        width: cardWidth
      };
    }

    if (spaceAbove >= estCardHeight + 18) {
      return {
        left: clampedX,
        bottom: Math.max(margin, viewport.height - targetRect.top + 14),
        width: cardWidth
      };
    }

    if (isDesktop && spaceRight >= cardWidth + 24) {
      return {
        left: targetRect.left + targetRect.width + 16,
        top: Math.max(margin, Math.min(viewport.height - estCardHeight - margin, targetRect.top)),
        width: cardWidth
      };
    }

    if (isDesktop && spaceLeft >= cardWidth + 24) {
      return {
        left: Math.max(margin, targetRect.left - cardWidth - 16),
        top: Math.max(margin, Math.min(viewport.height - estCardHeight - margin, targetRect.top)),
        width: cardWidth
      };
    }

    // Fallback: anchored neatly at bottom-right (desktop) or bottom-center (mobile)
    return {
      left: isDesktop ? viewport.width - cardWidth - margin : Math.max(margin, Math.round((viewport.width - cardWidth) / 2)),
      bottom: isDesktop ? margin : 16,
      width: cardWidth
    };
  })();

  return (
    <div
      className="fixed inset-0 z-[150] pointer-events-auto"
      role="dialog"
      aria-modal="true"
      aria-label={`Panduan Barventis: ${currentStep.title}`}
    >
      <svg
        className="fixed inset-0 w-full h-full pointer-events-auto"
        width={viewport.width}
        height={viewport.height}
        aria-hidden="true"
      >
        <defs>
          <mask id="barventis-spotlight-cutout-mask">
            <rect x="0" y="0" width={viewport.width} height={viewport.height} fill="white" />
            {targetRect && (
              <rect
                x={targetRect.left}
                y={targetRect.top}
                width={targetRect.width}
                height={targetRect.height}
                rx="14"
                ry="14"
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width={viewport.width}
          height={viewport.height}
          fill="rgba(5, 9, 15, 0.74)"
          mask="url(#barventis-spotlight-cutout-mask)"
        />
      </svg>

      {targetRect && (
        <motion.div
          aria-hidden="true"
          className="fixed pointer-events-none rounded-2xl"
          initial={{ opacity: 0.75 }}
          animate={{
            opacity: [0.88, 1, 0.88],
            boxShadow: [
              '0 0 0 3px rgba(16, 185, 129, 0.35), 0 12px 32px rgba(0, 0, 0, 0.42)',
              '0 0 0 6px rgba(16, 185, 129, 0.55), 0 14px 36px rgba(0, 0, 0, 0.48)',
              '0 0 0 3px rgba(16, 185, 129, 0.35), 0 12px 32px rgba(0, 0, 0, 0.42)'
            ]
          }}
          transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
          style={{
            top: targetRect.top,
            left: targetRect.left,
            width: targetRect.width,
            height: targetRect.height,
            border: '2px solid #ffffff',
            transition: 'top 0.2s ease, left 0.2s ease, width 0.2s ease, height 0.2s ease'
          }}
        />
      )}

      <motion.div
        key={currentStep.id}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.16, ease: 'easeOut' }}
        style={{
          ...tooltipStyle,
          background: 'var(--bg-secondary)',
          color: 'var(--text-primary)',
          border: '1px solid var(--border)'
        }}
        className="fixed z-[151] rounded-2xl shadow-2xl overflow-hidden"
      >
        <div className="h-1 w-full" style={{ background: 'var(--bg-tertiary)' }}>
          <div className="h-full transition-all duration-200" style={{ width: `${progressPct}%`, background: 'var(--accent)' }} />
        </div>

        <div className="p-4 space-y-3">
          <div
            className="flex items-center justify-between gap-2 pb-2"
            style={{ borderBottom: '1px solid var(--border)' }}
          >
            <div className="flex items-center gap-1.5 min-w-0 text-[12px]">
              <span className="font-semibold truncate" style={{ color: 'var(--accent)' }}>
                {sectionText}
              </span>
              <span style={{ color: 'var(--text-muted)' }} aria-hidden="true">·</span>
              <span className="shrink-0" style={{ color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                {safeIndex + 1} / {totalSteps}
              </span>
            </div>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Tutup panduan"
              className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer shrink-0"
              style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)' }}
            >
              <X size={15} />
            </button>
          </div>

          <div className="space-y-1.5">
            <h3 className="text-[15.5px] font-bold leading-snug" style={{ margin: 0, color: 'var(--text-primary)' }}>
              {currentStep.title}
            </h3>
            {descriptionText && (
              <p className="text-[13px] leading-relaxed" style={{ margin: 0, color: 'var(--text-secondary)' }}>
                {descriptionText}
              </p>
            )}
            {currentStep.tip && (
              <p className="text-[12px] leading-snug pt-1" style={{ margin: 0, color: 'var(--text-muted)' }}>
                <strong style={{ color: 'var(--text-primary)' }}>Catatan:</strong> {currentStep.tip}
              </p>
            )}
          </div>

          <div
            className="pt-2.5 flex items-center justify-between gap-2"
            style={{ borderTop: '1px solid var(--border)' }}
          >
            <div className="flex items-center gap-1.5">
              {isFirst ? (
                <button
                  type="button"
                  onClick={onDismiss}
                  className="min-h-[36px] px-3 rounded-xl text-[12.5px] font-semibold cursor-pointer"
                  style={{ background: 'transparent', border: '1px solid var(--border)', color: 'var(--text-secondary)' }}
                >
                  Tutup
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                  className="min-h-[36px] px-3 rounded-xl text-[12.5px] font-semibold cursor-pointer"
                  style={{ background: 'var(--bg-tertiary)', border: '1px solid var(--border)', color: 'var(--text-primary)' }}
                >
                  Kembali
                </button>
              )}

              {nextSidebarStepIndex !== -1 && (
                <button
                  type="button"
                  onClick={() => setStepIndex(nextSidebarStepIndex)}
                  className="min-h-[36px] px-2.5 rounded-xl text-[12px] font-medium cursor-pointer whitespace-nowrap"
                  style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)' }}
                >
                  Menu Berikutnya
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                if (isLast) {
                  onComplete?.();
                } else {
                  setStepIndex((i) => Math.min(totalSteps - 1, i + 1));
                }
              }}
              className="min-h-[36px] px-4 rounded-xl text-[12.5px] font-bold cursor-pointer whitespace-nowrap"
              style={{ background: 'var(--accent)', border: 'none', color: '#ffffff' }}
            >
              {isLast ? 'Selesai' : 'Lanjut'}
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
