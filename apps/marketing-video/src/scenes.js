(function () {
  const clamp = (v, min = 0, max = 1) => Math.max(min, Math.min(max, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOutExpo = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
  const easeInOutSine = (t) => -(Math.cos(Math.PI * clamp(t)) - 1) / 2;

  const progress = (t, start, end) => clamp((t - start) / Math.max(0.001, end - start));

  function enterAnim(t, start, dur = 0.48) {
    return easeOutExpo(progress(t, start, start + dur));
  }

  function kineticHeadline(words, t, baseDelay, { accentWords = [], redWords = [] } = {}) {
    return words
      .map((w, idx) => {
        const clean = w.replace(/[^a-zA-Z0-9.+]/g, '');
        const p = enterAnim(t, baseDelay + idx * 0.05, 0.38);
        const ty = lerp(14, 0, p);
        const isAccent = accentWords.includes(clean) || accentWords.includes(w);
        const isRed = redWords.includes(clean) || redWords.includes(w);
        const cls = isRed ? 'accent-red' : isAccent ? 'accent-coral' : '';
        return `<span class="kinetic-word ${cls}" style="opacity:${p.toFixed(3)}; transform:translate3d(0,${ty.toFixed(2)}px,0)">${w}</span>`;
      })
      .join('');
  }

  // Strictly aligned to WordBoundary timestamps of master_mix_60s.wav
  const CAPTIONS = [
    { start: 0.40, end: 2.85, html: 'Every team starts with <strong>good intentions.</strong>' },
    { start: 3.15, end: 8.35, html: 'Until notes, slides, and private drafts get <strong>buried across a dozen chats.</strong>' },
    { start: 9.05, end: 11.85, html: 'Your teammates waste hours hunting for answers.' },
    { start: 12.05, end: 14.65, html: 'Meet <strong>TeamVault.</strong>' },
    { start: 15.10, end: 20.15, html: 'Upload public guides for everyone, and <strong>private files</strong> only you control.' },
    { start: 20.40, end: 23.75, html: 'Indexed side by side, with <strong>zero data leaks.</strong>' },
    { start: 24.10, end: 27.30, html: 'Ask any question, and <strong>public answers</strong> stream right away.' },
    { start: 27.45, end: 31.05, html: 'Private knowledge stays locked, until one click <strong>approves access.</strong>' },
    { start: 31.20, end: 34.45, html: 'And instantly <strong>unlocks</strong> the cited answer.' },
    { start: 35.10, end: 38.65, html: 'Adopt team breakthroughs from the <strong>Innovation Feed,</strong>' },
    { start: 38.95, end: 43.55, html: 'or talk naturally in the <strong>full-screen voice chat</strong> across any theme.' },
    { start: 44.10, end: 47.55, html: 'Built for <strong>200+ teammates</strong> at Groq speed,' },
    { start: 47.80, end: 52.50, html: 'and ready inside <strong>Claude or ChatGPT</strong> with one-click MCP.' },
    { start: 53.15, end: 55.60, html: 'Share smarter. <strong>Lock what matters.</strong>' },
    { start: 55.70, end: 59.60, html: 'Unlock your team\'s knowledge with <strong>TeamVault.</strong>' },
  ];

  // Exact spoken speech intervals for live HUD reactivity
  const SPEECH_SPANS = [
    [0.45, 2.15], [3.25, 7.50],
    [9.15, 11.21], [12.15, 12.85],
    [15.20, 18.85], [20.55, 23.14],
    [24.20, 26.87], [27.60, 30.77], [31.35, 33.18],
    [35.20, 37.34], [39.10, 42.09],
    [44.20, 46.60], [47.95, 51.49],
    [53.25, 55.21], [55.85, 57.57],
  ];

  function pillCard(icon, title, sub, t, delay, { dark = false, emerald = false, alert = false } = {}) {
    const p = enterAnim(t, delay, 0.42);
    const ty = lerp(14, 0, p);
    const alertStyle = alert
      ? 'border-color:rgba(239,68,68,0.52); background:rgba(28,16,18,0.92); box-shadow:0 18px 42px rgba(0,0,0,0.52);'
      : '';
    return `
      <div class="bento-pill ${dark ? 'dark' : ''} ${emerald ? 'emerald' : ''}" style="text-align:left; opacity:${p.toFixed(3)}; transform:translate3d(0,${ty.toFixed(2)}px,0); ${alertStyle}">
        <div class="bento-pill-icon" style="${alert ? 'background:rgba(239,68,68,0.18); color:#FCA5A5;' : ''}">${icon}</div>
        <div>
          <div style="font-size:15px; font-weight:800; line-height:1.15;">${title}</div>
          <div style="font-size:12.5px; opacity:0.74; margin-top:2px;">${sub}</div>
        </div>
      </div>`;
  }

  function cursorOverlay(xPct, yPct, clicking) {
    const scale = clicking ? 0.85 : 1;
    const ringOp = clicking ? 0.92 : 0;
    const ringScale = clicking ? 1.5 : 0.72;
    return `
      <div class="cursor-wrap" style="left:${xPct}%; top:${yPct}%; transform:scale(${scale})">
        <div class="cursor-halo"></div>
        <div class="cursor-ring" style="opacity:${ringOp}; transform:scale(${ringScale})"></div>
        <svg width="26" height="32" viewBox="0 0 26 32" fill="none">
          <path d="M2 2L2 25L8.2 19.6L12.8 29L16.5 27.2L12 17.8L21 17.8L2 2Z" fill="#FFFFFF" stroke="#0F1115" stroke-width="2.2" stroke-linejoin="round"/>
        </svg>
      </div>`;
  }

  function renderUIFrame(imgSrc, { dark = false, zoom = 1.008, posY = '50%', posX = '50%', sheenX = -60, width = 960, height = 600, extraHtml = '' } = {}) {
    return `
      <div class="glass-frame ${dark ? 'dark' : ''}" style="width:${width}px; height:${height}px; position:relative;">
        <img class="ui-shot" src="../../../docs/marketing/assets/${imgSrc}" style="object-position:${posX} ${posY}; transform:scale(${zoom.toFixed(4)});" />
        <div class="glass-sheen" style="left:${sheenX.toFixed(1)}%;"></div>
        ${extraHtml}
      </div>`;
  }

  const SCENES = [
    // SCENE 1 (0 - 9s): Synced to s1a (0.45-2.15) & s1b (3.25-7.50)
    {
      id: 'scene1_chaos',
      start: 0,
      end: 9,
      renderBg(t) {
        const campusScale = lerp(1.02, 1.06, progress(t, 0, 4.0));
        const stressScale = lerp(1.01, 1.06, progress(t, 3.1, 9.0));
        // Dissolve to late-night stress cleanly right on "Until the notes..." (3.25s)
        const stressMix = easeInOutSine(progress(t, 3.05, 3.85));
        return `
          <img class="bg-img" src="../../../docs/marketing/assets/story_campus_team.png"
               style="transform:scale(${campusScale.toFixed(4)}); opacity:1; filter:brightness(0.84) saturate(1.03);" />
          <img class="bg-img" src="../../../docs/marketing/assets/story_late_night_stress.png"
               style="transform:scale(${stressScale.toFixed(4)}); opacity:${stressMix.toFixed(3)}; filter:brightness(0.78) contrast(1.04);" />
          <div style="position:absolute; inset:0; background:linear-gradient(180deg, rgba(14,13,12,0.72) 0%, rgba(14,13,12,0.14) 44%, rgba(14,13,12,0.82) 100%);"></div>
          <div class="cinema-vignette"></div>`;
      },
      renderForeground(t, portrait) {
        const hIn = enterAnim(t, 0.20, 0.45);
        // Flip headline precisely on s1b ("Until..." @ 3.25s)
        const shiftLate = easeInOutSine(progress(t, 3.15, 3.70));
        const firstBlockOp = (1 - shiftLate).toFixed(3);
        const lateBlockOp = shiftLate.toFixed(3);
        const driftX = lerp(-6, 6, progress(t, 0, 9));

        // Each pill triggers right as the matching phrase is spoken:
        // "Every team starts..." (0.45) -> "notes, slides" (3.58) -> "private drafts get buried" (5.04)
        const pills = `
          <div style="position:absolute; ${portrait ? 'left:56px; right:56px; bottom:275px;' : 'left:120px; bottom:165px; max-width:1280px;'} display:flex; flex-wrap:wrap; gap:14px; z-index:30; transform:translate3d(${driftX.toFixed(1)}px,0,0);">
            ${pillCard('01', '14 Shared Links', 'Good intentions across Drive & notebooks', t, 0.45, { dark: true })}
            ${pillCard('02', 'Notes & Slides', 'Scattered across channels and folders', t, 3.55, { dark: true })}
            ${pillCard('!', 'Private Drafts Exposed', 'Confidential work buried across group chats', t, 5.04, { dark: true, alert: true })}
          </div>`;

        return `
          <div class="scene-header" style="opacity:${hIn.toFixed(3)};">
            <div class="badge-pill" style="background:rgba(20,17,16,0.82); border-color:rgba(255,255,255,0.24);">
              <span class="badge-dot"></span>THE REALITY FOR EVERY TEAM
            </div>
            <div style="position:relative; width:100%; min-height:${portrait ? 140 : 128}px;">
              <div style="position:absolute; inset:0; opacity:${firstBlockOp};">
                <h1 class="kinetic-title" style="font-size:${portrait ? 54 : 62}px;">
                  ${kineticHeadline(['Knowledge', 'Scattered', 'Everywhere.'], t, 0.35, { accentWords: ['Everywhere'] })}
                </h1>
              </div>
              <div style="position:absolute; inset:0; opacity:${lateBlockOp};">
                <h1 class="kinetic-title" style="font-size:${portrait ? 54 : 62}px;">
                  ${kineticHeadline(['Private', 'Work', 'Never', 'Feels', 'Safe.'], Math.max(0, t - 3.2), 0.05, { redWords: ['Never', 'Safe'] })}
                </h1>
              </div>
            </div>
          </div>
          ${pills}`;
      },
    },

    // SCENE 2 (9 - 15s): Pain beat FIRST (9.15-11.21) -> Meet TeamVault REVEAL RIGHT AT 12.15s!
    {
      id: 'scene2_reveal',
      start: 9,
      end: 15,
      renderBg(t) {
        const glowScale = lerp(0.92, 1.15, progress(t, 12.0, 15.0));
        const warmIntensity = lerp(0.10, 0.32, easeInOutSine(progress(t, 11.9, 12.6)));
        return `
          <div style="position:absolute; inset:0; background:
            radial-gradient(circle at 50% 42%, rgba(232, 93, 63, ${warmIntensity.toFixed(3)}), transparent 52%),
            radial-gradient(circle at 75% 78%, rgba(245, 158, 11, 0.14), transparent 46%),
            linear-gradient(160deg, #161312 0%, #0E0D0C 62%, #131110 100%);"></div>
          <div class="grid-overlay" style="opacity:0.45;"></div>
          <div class="bokeh-orb" style="width:620px; height:620px; left:calc(50% - 310px); top:calc(46% - 310px); background:rgba(232,93,63,0.16); transform:scale(${glowScale.toFixed(3)});"></div>
          <div class="cinema-vignette"></div>`;
      },
      renderForeground(t, portrait) {
        // Phase A (9.0 - 12.05s): "Your teammates waste hours hunting for answers."
        // Phase B (12.15 - 15.0s): "Meet TeamVault." right when spoken!
        const revealMix = easeInOutSine(progress(t, 11.85, 12.15));
        const painOp = (1 - revealMix).toFixed(3);
        const brandOp = revealMix.toFixed(3);
        const brandP = enterAnim(t, 12.05, 0.50);
        const cardScale = lerp(0.92, 1.0, brandP);

        return `
          <div style="position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; padding:${portrait ? '0 56px 110px' : '0 80px 70px'}; text-align:center;">
            <!-- Beat 2A: Hours Lost Searching -->
            <div style="position:absolute; max-width:960px; display:flex; flex-direction:column; align-items:center; gap:24px; opacity:${painOp}; transform:translate3d(0,${(-revealMix * 16).toFixed(1)}px,0);">
              <div class="badge-pill alert"><span class="badge-dot"></span>ZERO SHARED TRUTH</div>
              <h1 class="kinetic-title" style="font-size:${portrait ? 66 : 78}px; letter-spacing:-0.035em;">
                ${kineticHeadline(['Hours', 'Lost', 'Searching.'], t, 9.15, { redWords: ['Lost'] })}
              </h1>
              <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:14px;">
                ${pillCard('?', 'Duplicate Work', 'Rebuilding answers already solved', t, 9.67, { dark: true })}
                ${pillCard('LOCK', 'No Safe Sharing', 'Either exposed or completely hidden', t, 10.27, { dark: true })}
              </div>
            </div>

            <!-- Beat 2B: Meet TeamVault (exact sync at 12.15s) -->
            <div style="opacity:${brandOp}; transform:scale(${cardScale.toFixed(3)}); display:flex; flex-direction:column; align-items:center; gap:20px;">
              <div style="width:94px; height:94px; border-radius:26px; background:linear-gradient(145deg,#E85D3F,#C8472A); display:flex; align-items:center; justify-content:center; box-shadow:0 24px 64px rgba(232,93,63,0.45), inset 0 1px 0 rgba(255,255,255,0.45);">
                <svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="3" y="11" width="18" height="10" rx="2.5"></rect>
                  <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
                  <circle cx="12" cy="16" r="1.4" fill="#FFFFFF"></circle>
                </svg>
              </div>
              <div class="badge-pill" style="background:rgba(232,93,63,0.16); border-color:rgba(232,93,63,0.5); color:#FFB09C;">
                <span class="badge-dot"></span>THE SHARED TEAM BRAIN
              </div>
              <h1 class="kinetic-title" style="font-size:${portrait ? 82 : 96}px; letter-spacing:-0.04em;">
                ${kineticHeadline(['Meet', 'TeamVault.'], Math.max(0, t - 12.0), 0.05, { accentWords: ['TeamVault'] })}
              </h1>
              <div style="max-width:760px; font-size:${portrait ? 24 : 26}px; color:rgba(244,244,245,0.82); font-weight:500; line-height:1.38;">
                Shared knowledge flows. <strong style="color:#FF8566;">Private files stay locked</strong> until you say yes.
              </div>
            </div>
          </div>`;
      },
    },

    // SCENE 3 (15 - 24s): s3a (15.20-18.85) -> s3b (20.55-23.14)
    {
      id: 'scene3_locks',
      start: 15,
      end: 24,
      renderBg(t) {
        const zeroLeakGlow = easeInOutSine(progress(t, 22.0, 22.7));
        return `
          <div class="daylight-canvas"></div>
          <div style="position:absolute; inset:0; background:radial-gradient(circle at 75% 65%, rgba(16,185,129,${(0.14 * zeroLeakGlow).toFixed(3)}), transparent 52%);"></div>
          <div class="grid-overlay light"></div>
          <div class="cinema-vignette light"></div>`;
      },
      renderForeground(t, portrait) {
        const frameP = enterAnim(t, 15.1, 0.50);
        const ty = lerp(18, 0, frameP);
        const zoom = lerp(1.005, 1.032, progress(t, 15.2, 24));
        const sheen = lerp(-40, 120, progress(t, 15.4, 23.0));
        // Cursor clicks Private right as "only you control" (18.0-18.6s) is spoken
        const clickPrivate = t >= 18.05 && t <= 18.55;
        const curX = lerp(42, 61, easeOutExpo(progress(t, 16.9, 17.95)));
        const curY = lerp(65, 50, easeOutExpo(progress(t, 16.9, 17.95)));
        const curOp = progress(t, 16.7, 17.2);

        if (portrait) {
          return `
            <div class="scene-header">
              <div class="badge-pill light"><span class="badge-dot"></span>UPLOAD WITH CLEAR CONTROL</div>
              <h1 class="kinetic-title dark">${kineticHeadline(['Share', 'Publicly.', 'Lock', 'Privately.'], t, 15.15, { accentWords: ['Lock'] })}</h1>
            </div>
            <div style="position:absolute; inset:315px 48px 250px; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:18px; opacity:${frameP.toFixed(3)}; transform:translate3d(0,${ty.toFixed(1)}px,0);">
              ${renderUIFrame('ui_upload_visibility.png', {
                zoom,
                sheenX: sheen,
                width: 960,
                height: 600,
                extraHtml: curOp > 0.05 ? `<div style="opacity:${curOp.toFixed(2)}">${cursorOverlay(curX, curY, clickPrivate)}</div>` : '',
              })}
              <div style="display:grid; grid-template-columns:1fr 1fr; gap:14px; width:960px;">
                ${pillCard('01', 'Public Files', 'Open to every team member', t, 15.52)}
                ${pillCard('02', 'Zero-Leakage ReBAC', 'Private files blocked pre-retrieval', t, 22.0, { emerald: true })}
              </div>
            </div>`;
        }

        return `
          <div class="scene-header">
            <div class="badge-pill light"><span class="badge-dot"></span>UPLOAD WITH CLEAR CONTROL</div>
            <h1 class="kinetic-title dark">${kineticHeadline(['Share', 'Publicly.', 'Lock', 'Privately.'], t, 15.15, { accentWords: ['Lock'] })}</h1>
          </div>
          <div style="position:absolute; inset:196px 76px 104px; display:flex; align-items:center; justify-content:center; gap:36px;">
            <div style="opacity:${frameP.toFixed(3)}; transform:translate3d(0,${ty.toFixed(1)}px,0);">
              ${renderUIFrame('ui_upload_visibility.png', {
                zoom,
                sheenX: sheen,
                width: 960,
                height: 600,
                extraHtml: curOp > 0.05 ? `<div style="opacity:${curOp.toFixed(2)}">${cursorOverlay(curX, curY, clickPrivate)}</div>` : '',
              })}
            </div>
            <div style="display:flex; flex-direction:column; gap:16px; width:440px;">
              ${pillCard('PUB', 'Public Guides', 'Available to your entire team right away', t, 15.52)}
              ${pillCard('PVT', 'Private (Discoverable)', 'Only you control who unlocks secrets', t, 17.17, { dark: true })}
              ${pillCard('PEP', 'Zero-Leakage Guarantee', 'Blocked chunks never touch the AI prompt', t, 22.05, { emerald: true })}
            </div>
          </div>`;
      },
    },

    // SCENE 4 (24 - 35s): Tightly locked to s4a (24.20) -> s4b (27.60 / click@29.75) -> s4c (unlocks@31.35)
    {
      id: 'scene4_unlock',
      start: 24,
      end: 35,
      renderBg(t) {
        const unlockedGlow = easeInOutSine(progress(t, 31.25, 31.85));
        return `
          <div class="daylight-canvas"></div>
          <div style="position:absolute; inset:0; background:radial-gradient(circle at 50% 48%, rgba(16,185,129, ${(0.20 * unlockedGlow).toFixed(3)}), transparent 60%);"></div>
          <div class="grid-overlay light"></div>
          <div class="cinema-vignette light"></div>`;
      },
      renderForeground(t, portrait) {
        // Step 2 dissolves right before "until one click approves" (28.95 -> 29.45)
        // Step 3 dissolves EXACTLY on s4c ("And instantly unlocks" @ 31.35s)
        const s2Mix = easeInOutSine(progress(t, 28.80, 29.35));
        const s3Mix = easeInOutSine(progress(t, 31.25, 31.80));
        const c1 = 1 - s2Mix;
        const c2 = s2Mix * (1 - s3Mix);
        const c3 = s3Mix;

        const frameIn = enterAnim(t, 24.15, 0.48);
        const fw = 960;
        const fh = 600;
        // Click dead-center on Approve exact millisecond "approves" starts (29.75 -> 30.25s)
        const clickApprove = t >= 29.70 && t <= 30.25;

        const stepLabel =
          s3Mix > 0.5
            ? 'STEP 3 · UNLOCKED & CITED AUTOMATICALLY'
            : s2Mix > 0.5
              ? 'STEP 2 · OWNER ONE-CLICK APPROVAL'
              : 'STEP 1 · REQUEST ACCESS CARD (ZERO LEAK)';

        const stackHtml = `
          <div style="position:relative; width:${fw}px; height:${fh}px; opacity:${frameIn.toFixed(3)}; transform:translate3d(0,${lerp(16, 0, frameIn).toFixed(1)}px,0);">
            <div style="position:absolute; inset:0; opacity:${c1.toFixed(3)};">
              ${renderUIFrame('ui_locked_request_card.png', { zoom: lerp(1.005, 1.03, progress(t, 24, 29)), sheenX: lerp(-35, 110, progress(t, 24.5, 28.8)), width: fw, height: fh })}
            </div>
            <div style="position:absolute; inset:0; opacity:${c2.toFixed(3)};">
              ${renderUIFrame('ui_approvals_inbox.png', {
                zoom: lerp(1.005, 1.025, progress(t, 28.9, 31.5)),
                width: fw,
                height: fh,
                extraHtml: cursorOverlay(lerp(56, 81.5, easeOutExpo(progress(t, 29.0, 29.68))), lerp(64, 30.8, easeOutExpo(progress(t, 29.0, 29.68))), clickApprove),
              })}
            </div>
            <div style="position:absolute; inset:0; opacity:${c3.toFixed(3)};">
              ${renderUIFrame('ui_approved_rerun_answer.png', { zoom: lerp(1.005, 1.03, progress(t, 31.3, 35.0)), sheenX: lerp(-35, 115, progress(t, 31.5, 34.2)), width: fw, height: fh })}
            </div>
          </div>`;

        return `
          <div class="scene-header">
            <div class="badge-pill light" style="${s3Mix > 0.5 ? 'border-color:rgba(16,185,129,0.55); color:#047857;' : ''}">
              <span class="badge-dot" style="${s3Mix > 0.5 ? 'background:#10B981; box-shadow:0 0 12px #10B981;' : ''}"></span>${stepLabel}
            </div>
            <h1 class="kinetic-title dark">${kineticHeadline(['Ask.', 'Approve.', 'Unlock.'], t, 24.20, { accentWords: ['Unlock'] })}</h1>
          </div>
          <div style="position:absolute; inset:${portrait ? '305px 48px 250px' : '195px 80px 104px'}; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:18px;">
            ${stackHtml}
            <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:14px;">
              ${pillCard('ASK', 'Public Stream First', 'Instant answers while secrets stay locked', t, 25.34)}
              ${pillCard('TTL', '24h / 7d or Permanent', 'One click approves access in context', t, 29.25, { dark: true })}
              ${pillCard('OK', 'Instant Re-Run', 'Cited private answer appears right away', t, 31.35, { emerald: true })}
            </div>
          </div>`;
      },
    },

    // SCENE 5 (35 - 44s): s5a Feed (35.20) -> s5b Voice Chat (39.10) -> Theme (41.48)
    {
      id: 'scene5_feed_chat',
      start: 35,
      end: 44,
      renderBg() {
        return `
          <div class="midnight-canvas"></div>
          <div class="grid-overlay"></div>
          <div class="cinema-vignette"></div>`;
      },
      renderForeground(t, portrait) {
        const frameIn = enterAnim(t, 35.15, 0.48);
        // Switch right on s5b ("or talk naturally" @ 39.10s) and theme ("across any theme" @ 41.35s)
        const chatMix = easeInOutSine(progress(t, 39.00, 39.55));
        const themeMix = easeInOutSine(progress(t, 41.30, 41.85));
        const feedOp = 1 - chatMix;
        const chatStoneOp = chatMix * (1 - themeMix);
        const chatPaperOp = themeMix;

        const fw = portrait ? 960 : 992;
        const fh = portrait ? 600 : 620;

        return `
          <div class="scene-header">
            <div class="badge-pill"><span class="badge-dot"></span>INNOVATION FEED · /CHAT WORKSPACE</div>
            <h1 class="kinetic-title">${kineticHeadline(['Adopt', 'Ideas.', 'Talk', 'Naturally.'], t, 35.20, { accentWords: ['Ideas', 'Naturally'] })}</h1>
          </div>
          <div style="position:absolute; inset:${portrait ? '305px 48px 250px' : '195px 80px 104px'}; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:18px; opacity:${frameIn.toFixed(3)}; transform:translate3d(0,${lerp(16, 0, frameIn).toFixed(1)}px,0);">
            <div style="position:relative; width:${fw}px; height:${fh}px;">
              <div style="position:absolute; inset:0; opacity:${feedOp.toFixed(3)};">
                ${renderUIFrame('ui_dashboard_feed_stone.png', { dark: true, zoom: lerp(1.005, 1.03, progress(t, 35, 39.5)), width: fw, height: fh })}
              </div>
              <div style="position:absolute; inset:0; opacity:${chatStoneOp.toFixed(3)};">
                ${renderUIFrame('ui_chat_streaming_stone.png', { dark: true, zoom: lerp(1.005, 1.03, progress(t, 39.1, 41.8)), width: fw, height: fh })}
              </div>
              <div style="position:absolute; inset:0; opacity:${chatPaperOp.toFixed(3)};">
                ${renderUIFrame('ui_chat_paper.png', { dark: true, zoom: lerp(1.005, 1.03, progress(t, 41.3, 44.0)), width: fw, height: fh })}
              </div>
            </div>
            <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:14px;">
              ${pillCard('FEED', 'Adopt into Vector DB', 'Share breakthroughs across teams', t, 36.36, { dark: true })}
              ${pillCard('MIC', 'Voice Input & History', 'Full-screen AI chat for everyone', t, 40.00, { dark: true })}
              ${pillCard('UI', 'Stone · Midnight · Paper', 'Instant themes & font scaling', t, 41.48, { dark: true })}
            </div>
          </div>`;
      },
    },

    // SCENE 6 (44 - 53s): s6a Scale + Groq (44.20 -> 46.60) -> s6b Claude/ChatGPT MCP (47.95 -> 51.49)
    {
      id: 'scene6_scale_mcp',
      start: 44,
      end: 53,
      renderBg(t) {
        const drift = lerp(1.02, 1.08, progress(t, 44, 53));
        return `
          <div class="midnight-canvas"></div>
          <img class="bg-img" src="../../../docs/marketing/assets/bg_act2_vault_graph.png"
               style="transform:scale(${drift.toFixed(4)}); opacity:0.24; filter:brightness(0.85);" />
          <div class="grid-overlay"></div>
          <div class="cinema-vignette"></div>`;
      },
      renderForeground(t, portrait) {
        const frameIn = enterAnim(t, 44.15, 0.48);
        // Switch MCP UI cleanly on "inside Claude or ChatGPT" (48.65 -> 49.25)
        const mcpSwitch = easeInOutSine(progress(t, 48.65, 49.25));
        const fw = portrait ? 944 : 928;
        const fh = portrait ? 590 : 580;

        if (portrait) {
          return `
            <div class="scene-header">
              <div class="badge-pill"><span class="badge-dot"></span>200+ TEAMMATES · GROQ · MCP</div>
              <h1 class="kinetic-title">${kineticHeadline(['Built', 'to', 'Scale.', 'Works', 'Everywhere.'], t, 44.20, { accentWords: ['Scale', 'Everywhere'] })}</h1>
            </div>
            <div style="position:absolute; inset:315px 48px 250px; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:18px; opacity:${frameIn.toFixed(3)};">
              <div style="position:relative; width:${fw}px; height:${fh}px;">
                <div style="position:absolute; inset:0; opacity:${(1 - mcpSwitch).toFixed(3)};">
                  ${renderUIFrame('ui_mcp_stdio.png', { dark: true, zoom: 1.015, width: fw, height: fh })}
                </div>
                <div style="position:absolute; inset:0; opacity:${mcpSwitch.toFixed(3)};">
                  ${renderUIFrame('ui_mcp_remote.png', { dark: true, zoom: 1.015, width: fw, height: fh })}
                </div>
              </div>
              <div style="display:grid; grid-template-columns:1fr 1fr; gap:14px; width:${fw}px;">
                ${pillCard('200+', 'Concurrent Members', 'PgBouncer + Redis + SSE', t, 44.51, { dark: true })}
                ${pillCard('MCP', 'Claude & ChatGPT', 'Same private locks inside AI apps', t, 48.75, { dark: true, emerald: true })}
              </div>
            </div>`;
        }

        return `
          <div class="scene-header">
            <div class="badge-pill"><span class="badge-dot"></span>200+ TEAMMATES · GROQ · ONE-CLICK MCP</div>
            <h1 class="kinetic-title">${kineticHeadline(['Fast', 'at', 'Scale.', 'Ready', 'in', 'Your', 'AI.'], t, 44.20, { accentWords: ['Scale', 'AI'] })}</h1>
          </div>
          <div style="position:absolute; inset:196px 76px 104px; display:flex; align-items:center; justify-content:center; gap:34px; opacity:${frameIn.toFixed(3)}; transform:translate3d(0,${lerp(16, 0, frameIn).toFixed(1)}px,0);">
            <div style="display:flex; flex-direction:column; gap:16px; width:450px;">
              ${pillCard('200+', 'Concurrent Members', 'Connection pooling + Redis permission cache', t, 44.51, { dark: true })}
              ${pillCard('GROQ', 'Groq Llama 3.3 70B', 'Sub-second streamed cited answers', t, 45.84, { dark: true })}
              ${pillCard('MCP', 'Claude Desktop & ChatGPT', 'Query TeamVault natively — zero leakage', t, 48.75, { dark: true, emerald: true })}
            </div>
            <div style="position:relative; width:${fw}px; height:${fh}px;">
              <div style="position:absolute; inset:0; opacity:${(1 - mcpSwitch).toFixed(3)};">
                ${renderUIFrame('ui_mcp_stdio.png', { dark: true, zoom: lerp(1.005, 1.028, progress(t, 44.2, 49.0)), width: fw, height: fh })}
              </div>
              <div style="position:absolute; inset:0; opacity:${mcpSwitch.toFixed(3)};">
                ${renderUIFrame('ui_mcp_remote.png', { dark: true, zoom: lerp(1.005, 1.028, progress(t, 48.7, 53.0)), width: fw, height: fh })}
              </div>
            </div>
          </div>`;
      },
    },

    // SCENE 7 (53 - 60s): Exact spoken sequence!
    // s7a: 53.25 "Share smarter." -> 54.23 "Lock what matters."
    // s7b: 55.85 "Unlock your team's knowledge" -> 57.03 "with TeamVault."
    {
      id: 'scene7_finale',
      start: 53,
      end: 60,
      renderBg(t) {
        const s = lerp(1.0, 1.07, progress(t, 53, 60));
        return `
          <div style="position:absolute; inset:0; background:
            radial-gradient(circle at 50% 44%, rgba(232, 93, 63, 0.30), transparent 56%),
            radial-gradient(circle at 22% 82%, rgba(16, 185, 129, 0.14), transparent 46%),
            linear-gradient(160deg, #151211 0%, #0C0D10 100%);"></div>
          <img class="bg-img" src="../../../docs/marketing/assets/bg_act5_finale_bento.png"
               style="transform:scale(${s.toFixed(4)}); opacity:0.22;" />
          <div class="grid-overlay" style="opacity:0.4;"></div>
          <div class="cinema-vignette"></div>`;
      },
      renderForeground(t, portrait) {
        // Beat 7A (53.25 -> 55.60): "Share smarter. Lock what matters."
        const lockMatterIn = enterAnim(t, 54.20, 0.38);
        const toUnlockMix = easeInOutSine(progress(t, 55.55, 55.88));
        const toBrandMix = easeInOutSine(progress(t, 56.78, 57.10));

        const beat7AOp = (enterAnim(t, 53.15, 0.38) * (1 - toUnlockMix)).toFixed(3);
        const unlockOp = (toUnlockMix * (1 - toBrandMix)).toFixed(3);
        const brandOp = toBrandMix.toFixed(3);
        const brandTy = lerp(16, 0, toBrandMix);

        const metricPills = `
          <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:14px; margin-top:8px;">
            ${pillCard('0', 'Private Leaks', 'OpenFGA enforced on every query', t, 57.15, { dark: true, emerald: true })}
            ${pillCard('1x', 'Click Unlock', 'Owner approve -> instant answer', t, 57.35, { dark: true })}
            ${pillCard('AI', 'Groq + MCP', 'Team chat, voice & Claude/ChatGPT', t, 57.55, { dark: true })}
          </div>`;

        return `
          <div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:${portrait ? '0 56px 110px' : '0 80px 70px'}; text-align:center;">
            <!-- Beat 7A: Spoken at 53.25 -> 55.21 -->
            <div style="position:absolute; opacity:${beat7AOp}; transform:translate3d(0,${(-toUnlockMix * 16).toFixed(1)}px,0); max-width:1100px;">
              <h1 class="kinetic-title" style="font-size:${portrait ? 68 : 84}px; letter-spacing:-0.04em; line-height:1.08;">
                ${kineticHeadline(['Share', 'smarter.'], t, 53.25, {})}
                <span style="display:inline-block; margin-left:0.25em; opacity:${lockMatterIn.toFixed(3)}; transform:translate3d(0,${lerp(14, 0, lockMatterIn).toFixed(1)}px,0);" class="accent-coral">Lock what matters.</span>
              </h1>
            </div>

            <!-- Beat 7B Part 1: "Unlock your team's knowledge" @ 55.85s -->
            <div style="position:absolute; opacity:${unlockOp}; transform:scale(${lerp(0.94, 1.04, progress(t, 55.7, 57.1)).toFixed(3)});">
              <div style="font-size:${portrait ? 116 : 148}px; font-weight:900; letter-spacing:-0.05em; color:#FFFFFF; text-shadow:0 24px 64px rgba(232,93,63,0.42);">
                UNLOCK<span class="accent-coral">.</span>
              </div>
            </div>

            <!-- Beat 7B Part 2: "...with TeamVault." @ 57.03s -->
            <div style="opacity:${brandOp}; transform:translate3d(0,${brandTy.toFixed(1)}px,0); display:flex; flex-direction:column; align-items:center; gap:20px; max-width:1120px;">
              <div style="display:inline-flex; align-items:center; gap:14px; padding:10px 22px; border-radius:999px; background:rgba(255,255,255,0.08); border:1px solid rgba(255,255,255,0.18);">
                <div style="width:32px; height:32px; border-radius:9px; background:#E85D3F; display:flex; align-items:center; justify-content:center; font-weight:900; font-size:15px; color:#FFF;">TV</div>
                <span style="font-size:18px; font-weight:800; color:#FFFFFF; letter-spacing:-0.01em;">TeamVault</span>
              </div>
              <h1 class="kinetic-title" style="font-size:${portrait ? 58 : 74}px; letter-spacing:-0.038em; line-height:1.05;">
                Share smarter. <span class="accent-coral">Lock what matters.</span>
              </h1>
              <div style="font-size:${portrait ? 24 : 26}px; color:rgba(244,244,245,0.82); font-weight:500;">
                Docker-ready · Open Source · Your team's trusted AI knowledge base
              </div>
              ${metricPills}
            </div>
          </div>`;
      },
    },
  ];

  function getSceneAt(t) {
    for (let i = SCENES.length - 1; i >= 0; i--) {
      if (t >= SCENES[i].start) return { scene: SCENES[i], index: i };
    }
    return { scene: SCENES[0], index: 0 };
  }

  function renderCaption(t) {
    const active = CAPTIONS.find((c) => t >= c.start && t <= c.end);
    if (!active) return '';
    const fadeIn = easeOutExpo(progress(t, active.start, active.start + 0.16));
    const fadeOut = 1 - progress(t, active.end - 0.14, active.end);
    const op = clamp(Math.min(fadeIn, fadeOut), 0, 1);
    return `<div class="caption-pill" style="opacity:${op.toFixed(3)};"><span>${active.html}</span></div>`;
  }

  function renderWaveHud(t) {
    const activeSpeech = SPEECH_SPANS.some(([s, e]) => t >= s && t <= e);
    const bars = Array.from({ length: 7 }, (_, i) => {
      const wave = 0.45 + 0.5 * Math.sin(t * 11.5 + i * 1.15);
      const h = activeSpeech ? Math.round(6 + wave * 13) : 4;
      return `<span style="height:${h}px"></span>`;
    }).join('');
    return `<div class="wave-hud" style="opacity:${activeSpeech ? 0.92 : 0.36}">${bars}</div>`;
  }

  function renderOverlay(t) {
    const pct = clamp((t / 60.0) * 100, 0, 100);
    return `
      <div class="act-progress" style="width:${pct.toFixed(3)}%;"></div>
      <div class="caption-bar">${renderCaption(t)}</div>
      ${renderWaveHud(t)}`;
  }

  globalThis.TeamVaultScenes = {
    renderAtFrame(frameIndex, mode) {
      const t = clamp(frameIndex / 60, 0, 60);
      const portrait = mode === '9:16';

      const stage = document.getElementById('stage');
      if (stage) stage.className = portrait ? 'portrait' : 'landscape';

      const { scene, index } = getSceneAt(t);
      const transDur = 0.50;
      const inTransition = index > 0 && t < scene.start + transDur;

      if (inTransition) {
        const prevScene = SCENES[index - 1];
        const mix = easeInOutSine(progress(t, scene.start, scene.start + transDur));

        return {
          prevBg: prevScene.renderBg(t, portrait),
          prevBgStyle: 'display:block; opacity:1;',
          currBg: scene.renderBg(t, portrait),
          currBgStyle: `display:block; opacity:${mix.toFixed(4)};`,
          atmosphere: '',
          prevScene: prevScene.renderForeground(t, portrait),
          prevStyle: `display:block; opacity:${(1 - mix).toFixed(4)}; transform:translate3d(0,${(-mix * 10).toFixed(2)}px,0);`,
          currScene: scene.renderForeground(t, portrait),
          currStyle: `display:block; opacity:${mix.toFixed(4)}; transform:translate3d(0,${((1 - mix) * 12).toFixed(2)}px,0);`,
          overlay: renderOverlay(t),
        };
      }

      return {
        prevBg: '',
        prevBgStyle: 'display:none;',
        currBg: scene.renderBg(t, portrait),
        currBgStyle: 'display:block; opacity:1;',
        atmosphere: '',
        prevScene: '',
        prevStyle: 'display:none;',
        currScene: scene.renderForeground(t, portrait),
        currStyle: 'display:block; opacity:1; transform:translate3d(0,0,0);',
        overlay: renderOverlay(t),
      };
    },
  };
})();
