(function () {
  const clamp = (v, min = 0, max = 1) => Math.max(min, Math.min(max, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOutExpo = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
  const easeInOutSine = (t) => -(Math.cos(Math.PI * clamp(t)) - 1) / 2;

  const progress = (t, start, end) => clamp((t - start) / Math.max(0.001, end - start));

  function enterAnim(t, start, dur = 0.55) {
    return easeOutExpo(progress(t, start, start + dur));
  }

  function kineticHeadline(words, t, baseDelay, { accentWords = [], redWords = [] } = {}) {
    return words
      .map((w, idx) => {
        const clean = w.replace(/[^a-zA-Z0-9.+]/g, '');
        const p = enterAnim(t, baseDelay + idx * 0.055, 0.42);
        const ty = lerp(16, 0, p);
        const isAccent = accentWords.includes(clean) || accentWords.includes(w);
        const isRed = redWords.includes(clean) || redWords.includes(w);
        const cls = isRed ? 'accent-red' : isAccent ? 'accent-coral' : '';
        return `<span class="kinetic-word ${cls}" style="opacity:${p.toFixed(3)}; transform:translate3d(0,${ty.toFixed(2)}px,0)">${w}</span>`;
      })
      .join('');
  }

  const CAPTIONS = [
    { start: 0.4, end: 4.1, html: 'Every team starts with <strong>good intentions.</strong>' },
    { start: 4.1, end: 8.8, html: 'Until notes, slides, and private drafts get buried across a dozen chats.' },
    { start: 9.3, end: 12.5, html: 'Your teammates waste hours hunting for answers.' },
    { start: 12.5, end: 14.9, html: 'Meet <strong>TeamVault.</strong>' },
    { start: 15.3, end: 19.8, html: 'Upload public guides for everyone, and private files only you control —' },
    { start: 19.8, end: 23.8, html: 'indexed side by side, with <strong>zero data leaks.</strong>' },
    { start: 24.3, end: 29.2, html: 'Ask freely: public answers appear instantly while private files stay <strong>locked.</strong>' },
    { start: 29.2, end: 34.8, html: 'One click approves access — and immediately <strong>unlocks</strong> the cited answer.' },
    { start: 35.3, end: 39.8, html: 'Adopt team breakthroughs from the <strong>Innovation Feed,</strong>' },
    { start: 39.8, end: 43.8, html: 'or collaborate with <strong>voice-enabled chat</strong> across every theme.' },
    { start: 44.3, end: 48.8, html: 'Built for <strong>200+ teammates</strong> at Groq speed —' },
    { start: 48.8, end: 52.8, html: 'and ready inside <strong>Claude or ChatGPT</strong> with one-click MCP.' },
    { start: 53.3, end: 59.8, html: 'Share smarter. Lock what matters. Unlock your knowledge with <strong>TeamVault.</strong>' },
  ];

  function pillCard(icon, title, sub, t, delay, { dark = false, emerald = false, alert = false } = {}) {
    const p = enterAnim(t, delay, 0.46);
    const ty = lerp(16, 0, p);
    const alertStyle = alert
      ? 'border-color:rgba(239,68,68,0.48); background:rgba(28,16,18,0.92); box-shadow:0 18px 42px rgba(0,0,0,0.52);'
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

  function renderUIFrame(imgSrc, { dark = false, zoom = 1.01, posY = '50%', posX = '50%', sheenX = -60, width = 960, height = 600, extraHtml = '' } = {}) {
    return `
      <div class="glass-frame ${dark ? 'dark' : ''}" style="width:${width}px; height:${height}px; position:relative;">
        <img class="ui-shot" src="../../../docs/marketing/assets/${imgSrc}" style="object-position:${posX} ${posY}; transform:scale(${zoom.toFixed(4)});" />
        <div class="glass-sheen" style="left:${sheenX.toFixed(1)}%;"></div>
        ${extraHtml}
      </div>`;
  }

  const SCENES = [
    // SCENE 1 (0 - 9s): Relatable Campus & Team Chaos -> Late-Night Search Stress
    {
      id: 'scene1_chaos',
      start: 0,
      end: 9,
      renderBg(t) {
        const campusScale = lerp(1.02, 1.07, progress(t, 0, 5.2));
        const stressScale = lerp(1.01, 1.06, progress(t, 4.0, 9.0));
        const stressMix = easeInOutSine(progress(t, 4.0, 5.1));
        return `
          <img class="bg-img" src="../../../docs/marketing/assets/story_campus_team.png"
               style="transform:scale(${campusScale.toFixed(4)}); opacity:1; filter:brightness(0.84) saturate(1.03);" />
          <img class="bg-img" src="../../../docs/marketing/assets/story_late_night_stress.png"
               style="transform:scale(${stressScale.toFixed(4)}); opacity:${stressMix.toFixed(3)}; filter:brightness(0.78) contrast(1.04);" />
          <div style="position:absolute; inset:0; background:linear-gradient(180deg, rgba(14,13,12,0.72) 0%, rgba(14,13,12,0.14) 44%, rgba(14,13,12,0.82) 100%);"></div>
          <div class="cinema-vignette"></div>`;
      },
      renderForeground(t, portrait) {
        const hIn = enterAnim(t, 0.15, 0.55);
        const shiftLate = progress(t, 4.1, 4.9);
        const firstBlockOp = (1 - easeInOutSine(shiftLate)).toFixed(3);
        const lateBlockOp = easeInOutSine(shiftLate).toFixed(3);
        const driftX = lerp(-6, 6, progress(t, 0, 9));

        const pills = `
          <div style="position:absolute; ${portrait ? 'left:56px; right:56px; bottom:275px;' : 'left:120px; bottom:165px; max-width:1280px;'} display:flex; flex-wrap:wrap; gap:14px; z-index:30; transform:translate3d(${driftX.toFixed(1)}px,0,0);">
            ${pillCard('01', '14 Shared Links', 'Lecture notes, lab PDFs & Drive folders', t, 0.7, { dark: true })}
            ${pillCard('02', 'Buried in Group Chats', 'Answers lost behind hundreds of messages', t, 1.8, { dark: true })}
            ${pillCard('!', 'Private Drafts Exposed', 'Shared folders mix secrets & team docs', t, 4.5, { dark: true, alert: true })}
          </div>`;

        return `
          <div class="scene-header" style="opacity:${hIn.toFixed(3)};">
            <div class="badge-pill" style="background:rgba(20,17,16,0.82); border-color:rgba(255,255,255,0.24);">
              <span class="badge-dot"></span>THE REALITY FOR EVERY TEAM
            </div>
            <div style="position:relative; width:100%; min-height:${portrait ? 140 : 128}px;">
              <div style="position:absolute; inset:0; opacity:${firstBlockOp};">
                <h1 class="kinetic-title" style="font-size:${portrait ? 54 : 62}px;">
                  ${kineticHeadline(['Knowledge', 'Scattered', 'Everywhere.'], t, 0.25, { accentWords: ['Everywhere'] })}
                </h1>
              </div>
              <div style="position:absolute; inset:0; opacity:${lateBlockOp};">
                <h1 class="kinetic-title" style="font-size:${portrait ? 54 : 62}px;">
                  ${kineticHeadline(['Private', 'Work', 'Never', 'Feels', 'Safe.'], Math.max(0, t - 4.1), 0.05, { redWords: ['Never', 'Safe'] })}
                </h1>
              </div>
            </div>
          </div>
          ${pills}`;
      },
    },

    // SCENE 2 (9 - 15s): Warm Charcoal-Obsidian Reveal — Meet TeamVault
    {
      id: 'scene2_reveal',
      start: 9,
      end: 15,
      renderBg(t) {
        const glowScale = lerp(0.92, 1.15, progress(t, 9, 15));
        return `
          <div style="position:absolute; inset:0; background:
            radial-gradient(circle at 50% 42%, rgba(232, 93, 63, 0.28), transparent 52%),
            radial-gradient(circle at 75% 78%, rgba(245, 158, 11, 0.14), transparent 46%),
            linear-gradient(160deg, #161312 0%, #0E0D0C 62%, #131110 100%);"></div>
          <div class="grid-overlay" style="opacity:0.45;"></div>
          <div class="bokeh-orb" style="width:620px; height:620px; left:calc(50% - 310px); top:calc(46% - 310px); background:rgba(232,93,63,0.16); transform:scale(${glowScale.toFixed(3)});"></div>
          <div class="cinema-vignette"></div>`;
      },
      renderForeground(t, portrait) {
        const iconP = enterAnim(t, 9.2, 0.65);
        const cardScale = lerp(0.92, 1.0, iconP);
        const subP = enterAnim(t, 11.4, 0.6);

        return `
          <div style="position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; padding:${portrait ? '0 56px 110px' : '0 80px 70px'}; gap:24px; text-align:center;">
            <div style="opacity:${iconP.toFixed(3)}; transform:scale(${cardScale.toFixed(3)}); display:flex; flex-direction:column; align-items:center; gap:20px;">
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
                ${kineticHeadline(['Meet', 'TeamVault.'], t, 9.4, { accentWords: ['TeamVault'] })}
              </h1>
            </div>

            <div style="opacity:${subP.toFixed(3)}; transform:translate3d(0,${lerp(14, 0, subP).toFixed(1)}px,0); max-width:780px; font-size:${portrait ? 26 : 28}px; color:rgba(244,244,245,0.82); font-weight:500; line-height:1.38;">
              One fast AI workspace where <strong style="color:#FFFFFF;">shared knowledge flows</strong> — and <strong style="color:#FF8566;">private work stays locked</strong> until you say yes.
            </div>
          </div>`;
      },
    },

    // SCENE 3 (15 - 24s): Smart Locks — Public & Private Together
    {
      id: 'scene3_locks',
      start: 15,
      end: 24,
      renderBg() {
        return `
          <div class="daylight-canvas"></div>
          <div class="grid-overlay light"></div>
          <div class="cinema-vignette light"></div>`;
      },
      renderForeground(t, portrait) {
        const frameP = enterAnim(t, 15.2, 0.6);
        const ty = lerp(22, 0, frameP);
        const zoom = lerp(1.005, 1.035, progress(t, 15.2, 24));
        const sheen = lerp(-40, 120, progress(t, 15.4, 21.5));
        const clickPrivate = progress(t, 18.8, 19.3) > 0.25 && progress(t, 18.8, 19.3) < 0.72;
        const curX = lerp(42, 61, easeOutExpo(progress(t, 17.5, 19.0)));
        const curY = lerp(65, 50, easeOutExpo(progress(t, 17.5, 19.0)));
        const curOp = progress(t, 17.3, 17.8);

        if (portrait) {
          return `
            <div class="scene-header">
              <div class="badge-pill light"><span class="badge-dot"></span>UPLOAD WITH CLEAR CONTROL</div>
              <h1 class="kinetic-title dark">${kineticHeadline(['Share', 'Publicly.', 'Lock', 'Privately.'], t, 15.2, { accentWords: ['Lock'] })}</h1>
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
                ${pillCard('01', 'Public Files', 'Open to every team member', t, 16.0)}
                ${pillCard('02', 'OpenFGA ReBAC', 'Private files blocked pre-retrieval', t, 17.4, { emerald: true })}
              </div>
            </div>`;
        }

        return `
          <div class="scene-header">
            <div class="badge-pill light"><span class="badge-dot"></span>UPLOAD WITH CLEAR CONTROL</div>
            <h1 class="kinetic-title dark">${kineticHeadline(['Share', 'Publicly.', 'Lock', 'Privately.'], t, 15.2, { accentWords: ['Lock'] })}</h1>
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
              ${pillCard('PUB', 'Public Guides', 'Available to your entire team right away', t, 15.8)}
              ${pillCard('PVT', 'Private (Discoverable)', 'Title & snippet visible — secrets stay sealed', t, 17.0, { dark: true })}
              ${pillCard('PEP', 'Zero-Leakage Guarantee', 'Blocked chunks never touch the AI prompt', t, 18.4, { emerald: true })}
            </div>
          </div>`;
      },
    },

    // SCENE 4 (24 - 35s): Ask -> Request Access -> Approve -> Answer Unlocks
    {
      id: 'scene4_unlock',
      start: 24,
      end: 35,
      renderBg(t) {
        const step3 = easeInOutSine(progress(t, 31.0, 31.8));
        return `
          <div class="daylight-canvas"></div>
          <div style="position:absolute; inset:0; background:radial-gradient(circle at 50% 48%, rgba(16,185,129, ${(0.18 * step3).toFixed(3)}), transparent 60%);"></div>
          <div class="grid-overlay light"></div>
          <div class="cinema-vignette light"></div>`;
      },
      renderForeground(t, portrait) {
        const s2Mix = easeInOutSine(progress(t, 27.6, 28.2));
        const s3Mix = easeInOutSine(progress(t, 31.0, 31.6));
        const c1 = 1 - s2Mix;
        const c2 = s2Mix * (1 - s3Mix);
        const c3 = s3Mix;

        const frameIn = enterAnim(t, 24.15, 0.55);
        const fw = portrait ? 960 : 960;
        const fh = portrait ? 600 : 600;
        const clickApprove = progress(t, 30.2, 30.8) > 0.2 && progress(t, 30.2, 30.8) < 0.72;

        const stepLabel =
          s3Mix > 0.5
            ? 'STEP 3 · UNLOCKED & CITED AUTOMATICALLY'
            : s2Mix > 0.5
              ? 'STEP 2 · OWNER ONE-CLICK APPROVAL'
              : 'STEP 1 · REQUEST ACCESS CARD (ZERO LEAK)';

        const stackHtml = `
          <div style="position:relative; width:${fw}px; height:${fh}px; opacity:${frameIn.toFixed(3)}; transform:translate3d(0,${lerp(18, 0, frameIn).toFixed(1)}px,0);">
            <div style="position:absolute; inset:0; opacity:${c1.toFixed(3)};">
              ${renderUIFrame('ui_locked_request_card.png', { zoom: lerp(1.005, 1.03, progress(t, 24, 28)), sheenX: lerp(-35, 110, progress(t, 24.5, 27.8)), width: fw, height: fh })}
            </div>
            <div style="position:absolute; inset:0; opacity:${c2.toFixed(3)};">
              ${renderUIFrame('ui_approvals_inbox.png', {
                zoom: lerp(1.005, 1.03, progress(t, 27.8, 31.2)),
                width: fw,
                height: fh,
                extraHtml: cursorOverlay(lerp(56, 82, easeOutExpo(progress(t, 28.5, 30.1))), lerp(64, 37.5, easeOutExpo(progress(t, 28.5, 30.1))), clickApprove),
              })}
            </div>
            <div style="position:absolute; inset:0; opacity:${c3.toFixed(3)};">
              ${renderUIFrame('ui_approved_rerun_answer.png', { zoom: lerp(1.005, 1.03, progress(t, 31.2, 35.0)), sheenX: lerp(-35, 115, progress(t, 31.4, 34.4)), width: fw, height: fh })}
            </div>
          </div>`;

        return `
          <div class="scene-header">
            <div class="badge-pill light" style="${s3Mix > 0.5 ? 'border-color:rgba(16,185,129,0.55); color:#047857;' : ''}">
              <span class="badge-dot" style="${s3Mix > 0.5 ? 'background:#10B981; box-shadow:0 0 12px #10B981;' : ''}"></span>${stepLabel}
            </div>
            <h1 class="kinetic-title dark">${kineticHeadline(['Ask.', 'Approve.', 'Unlock.'], t, 24.2, { accentWords: ['Unlock'] })}</h1>
          </div>
          <div style="position:absolute; inset:${portrait ? '305px 48px 250px' : '195px 80px 104px'}; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:18px;">
            ${stackHtml}
            <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:14px;">
              ${pillCard('REQ', 'Request in Context', 'Right inside chat', t, 24.6)}
              ${pillCard('TTL', '24h / 7d or Permanent', 'Owner stays in charge', t, 28.0, { dark: true })}
              ${pillCard('OK', 'Instant Re-Run', 'Cited answer appears', t, 31.3, { emerald: true })}
            </div>
          </div>`;
      },
    },

    // SCENE 5 (35 - 44s): Innovation Feed & Full-Screen Voice AI Chat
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
        const frameIn = enterAnim(t, 35.15, 0.55);
        const chatMix = easeInOutSine(progress(t, 38.8, 39.6));
        const themeMix = easeInOutSine(progress(t, 41.6, 42.3));
        const feedOp = 1 - chatMix;
        const chatStoneOp = chatMix * (1 - themeMix);
        const chatPaperOp = themeMix;

        const fw = portrait ? 960 : 992;
        const fh = portrait ? 600 : 620;

        return `
          <div class="scene-header">
            <div class="badge-pill"><span class="badge-dot"></span>INNOVATION FEED · /CHAT WORKSPACE</div>
            <h1 class="kinetic-title">${kineticHeadline(['Adopt', 'Ideas.', 'Talk', 'Naturally.'], t, 35.2, { accentWords: ['Ideas', 'Naturally'] })}</h1>
          </div>
          <div style="position:absolute; inset:${portrait ? '305px 48px 250px' : '195px 80px 104px'}; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:18px; opacity:${frameIn.toFixed(3)}; transform:translate3d(0,${lerp(18, 0, frameIn).toFixed(1)}px,0);">
            <div style="position:relative; width:${fw}px; height:${fh}px;">
              <div style="position:absolute; inset:0; opacity:${feedOp.toFixed(3)};">
                ${renderUIFrame('ui_dashboard_feed_stone.png', { dark: true, zoom: lerp(1.005, 1.03, progress(t, 35, 39.2)), width: fw, height: fh })}
              </div>
              <div style="position:absolute; inset:0; opacity:${chatStoneOp.toFixed(3)};">
                ${renderUIFrame('ui_chat_streaming_stone.png', { dark: true, zoom: lerp(1.005, 1.03, progress(t, 39.0, 42.2)), width: fw, height: fh })}
              </div>
              <div style="position:absolute; inset:0; opacity:${chatPaperOp.toFixed(3)};">
                ${renderUIFrame('ui_chat_paper.png', { dark: true, zoom: lerp(1.005, 1.03, progress(t, 41.6, 44.0)), width: fw, height: fh })}
              </div>
            </div>
            <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:14px;">
              ${pillCard('FEED', 'Adopt into Vector DB', 'Share breakthroughs across teams', t, 35.6, { dark: true })}
              ${pillCard('MIC', 'Voice Input & History', 'Full-screen AI chat for everyone', t, 39.1, { dark: true })}
              ${pillCard('UI', 'Stone · Midnight · Paper', 'Instant themes & font scaling', t, 41.7, { dark: true })}
            </div>
          </div>`;
      },
    },

    // SCENE 6 (44 - 53s): 200+ Teammates · Groq Speed · Claude & ChatGPT MCP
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
        const frameIn = enterAnim(t, 44.2, 0.55);
        const mcpSwitch = easeInOutSine(progress(t, 48.6, 49.4));
        const fw = portrait ? 944 : 928;
        const fh = portrait ? 590 : 580;

        if (portrait) {
          return `
            <div class="scene-header">
              <div class="badge-pill"><span class="badge-dot"></span>200+ TEAMMATES · GROQ · MCP</div>
              <h1 class="kinetic-title">${kineticHeadline(['Built', 'to', 'Scale.', 'Works', 'Everywhere.'], t, 44.2, { accentWords: ['Scale', 'Everywhere'] })}</h1>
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
                ${pillCard('200+', 'Concurrent Members', 'PgBouncer + Redis + SSE', t, 45.0, { dark: true })}
                ${pillCard('MCP', 'Claude & ChatGPT', 'Same private locks inside AI apps', t, 47.4, { dark: true, emerald: true })}
              </div>
            </div>`;
        }

        return `
          <div class="scene-header">
            <div class="badge-pill"><span class="badge-dot"></span>200+ TEAMMATES · GROQ · ONE-CLICK MCP</div>
            <h1 class="kinetic-title">${kineticHeadline(['Fast', 'at', 'Scale.', 'Ready', 'in', 'Your', 'AI.'], t, 44.2, { accentWords: ['Scale', 'AI'] })}</h1>
          </div>
          <div style="position:absolute; inset:196px 76px 104px; display:flex; align-items:center; justify-content:center; gap:34px; opacity:${frameIn.toFixed(3)}; transform:translate3d(0,${lerp(18, 0, frameIn).toFixed(1)}px,0);">
            <div style="display:flex; flex-direction:column; gap:16px; width:450px;">
              ${pillCard('200+', 'Concurrent Members', 'Connection pooling + Redis permission cache', t, 44.7, { dark: true })}
              ${pillCard('GROQ', 'Groq Llama 3.3 70B', 'Sub-second streamed cited answers', t, 46.0, { dark: true })}
              ${pillCard('MCP', 'Claude Desktop & ChatGPT', 'Query TeamVault natively — zero leakage', t, 47.4, { dark: true, emerald: true })}
            </div>
            <div style="position:relative; width:${fw}px; height:${fh}px;">
              <div style="position:absolute; inset:0; opacity:${(1 - mcpSwitch).toFixed(3)};">
                ${renderUIFrame('ui_mcp_stdio.png', { dark: true, zoom: lerp(1.005, 1.03, progress(t, 44.2, 48.8)), width: fw, height: fh })}
              </div>
              <div style="position:absolute; inset:0; opacity:${mcpSwitch.toFixed(3)};">
                ${renderUIFrame('ui_mcp_remote.png', { dark: true, zoom: lerp(1.005, 1.03, progress(t, 48.8, 53.0)), width: fw, height: fh })}
              </div>
            </div>
          </div>`;
      },
    },

    // SCENE 7 (53 - 60s): UNLOCK. Bold Iconic Finale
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
        const unlockIn = enterAnim(t, 53.1, 0.55);
        const phase2 = easeInOutSine(progress(t, 54.9, 55.6));
        const unlockOp = (unlockIn * (1 - phase2)).toFixed(3);
        const brandOp = phase2.toFixed(3);
        const brandTy = lerp(18, 0, phase2);

        const metricPills = `
          <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:14px; margin-top:8px;">
            ${pillCard('0', 'Private Leaks', 'OpenFGA enforced on every query', t, 55.2, { dark: true, emerald: true })}
            ${pillCard('1x', 'Click Unlock', 'Owner approve -> instant answer', t, 55.35, { dark: true })}
            ${pillCard('AI', 'Groq + MCP', 'Team chat, voice & Claude/ChatGPT', t, 55.5, { dark: true })}
          </div>`;

        return `
          <div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:${portrait ? '0 56px 110px' : '0 80px 70px'}; text-align:center;">
            <div style="position:absolute; opacity:${unlockOp}; transform:scale(${lerp(0.92, 1.04, progress(t, 53, 55.5)).toFixed(3)});">
              <div style="font-size:${portrait ? 116 : 148}px; font-weight:900; letter-spacing:-0.05em; color:#FFFFFF; text-shadow:0 24px 64px rgba(232,93,63,0.4);">
                UNLOCK<span class="accent-coral">.</span>
              </div>
            </div>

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
    const fadeIn = easeOutExpo(progress(t, active.start, active.start + 0.24));
    const fadeOut = 1 - progress(t, active.end - 0.16, active.end);
    const op = clamp(Math.min(fadeIn, fadeOut), 0, 1);
    return `<div class="caption-pill" style="opacity:${op.toFixed(3)};"><span>${active.html}</span></div>`;
  }

  function renderWaveHud(t) {
    const activeSpeech = CAPTIONS.some((c) => t >= c.start && t <= c.end);
    const bars = Array.from({ length: 7 }, (_, i) => {
      const wave = 0.45 + 0.5 * Math.sin(t * 9.5 + i * 1.15);
      const h = activeSpeech ? Math.round(5 + wave * 13) : 4;
      return `<span style="height:${h}px"></span>`;
    }).join('');
    return `<div class="wave-hud" style="opacity:${activeSpeech ? 0.92 : 0.42}">${bars}</div>`;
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
      const transDur = 0.56;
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
