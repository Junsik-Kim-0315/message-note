// 최종 정리 JSON → A4 페이지들 → PDF
(function () {
  const { mark } = window.Markup;
  const esc = (s) => window.Markup.esc(window.Markup.strip(s)); // 제목·태그 같은 칸에 표시 문법이 섞여 와도 기호가 보이지 않게
  const arr = (v) => (Array.isArray(v) ? v : v ? [v] : []);
  const paras = (list) => arr(list).map((p) => `<p>${mark(p)}</p>`);
  const bullets = (list, tag = 'ul') => {
    const items = arr(list);
    return items.length ? `<${tag}>${items.map((x) => `<li>${mark(x)}</li>`).join('')}</${tag}>` : '';
  };

  // 정리본에 담을 블록들. drop에 든 항목은 넣지 않는다 (넘칠 때 덜 중요한 것부터 뺌)
  function buildBlocks(d, drop = new Set()) {
    const b = [];
    const meta = [
      d.date && `<b>${esc(d.date)}</b>`,
      d.service_type && esc(d.service_type),
      d.preacher && esc(d.preacher),
      d.scripture_main && `본문 <b>${esc(d.scripture_main)}</b>`,
    ].filter(Boolean).join(' · ');
    b.push(`<h1>${esc(d.title || '제목 없음')}</h1><div class="doc-meta">${meta}</div>`);
    b.push(`<div class="legend">
      <span><span class="m-g">초록</span> 핵심 메시지</span>
      <span><span class="m-r">빨강</span> 마귀·사단 관련 핵심</span>
      <span><span class="m-y">노랑</span> 중요한 문장</span>
      <span><span class="m-t">굵게+밑줄</span> 핵심 용어</span>
      <span><span class="m-v">파랑</span> 성경 구절</span></div>`);
    // 설교자가 직접 밝힌 핵심은 원문 그대로 한 줄로 늘 보여 준다
    const core = String(d.stated_core || '').trim();
    b.push(`<div class="summary-box">${core ? `<div class="core">설교자가 밝힌 핵심 <q>${mark(core)}</q></div>` : ''}<div class="one">${mark(d.one_line || '')}</div>${drop.has('summary') ? '' : bullets(d.summary)}</div>`);
    const tags = arr(d.tags);
    if (!drop.has('tags') && (tags.length || d.category || arr(d.scriptures).length)) {
      b.push(`<div class="tagline">${d.category ? `분류 <b>${esc(d.category)}</b> · ` : ''}${tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}${arr(d.scriptures).length ? ` <span class="m-v">${arr(d.scriptures).map(esc).join(', ')}</span>` : ''}</div>`);
    }
    b.push('<h2>서론</h2>');
    b.push(...paras(d.intro));
    b.push('<h2>본론</h2>');
    arr(d.body).forEach((sec, i) => {
      const v = arr(sec.verses).length ? ` <span class="verses">(${arr(sec.verses).map(esc).join(', ')})</span>` : '';
      b.push(`<h3>${esc(sec.heading || `대지 ${i + 1}`)}${v}</h3>`);
      b.push(...paras(sec.paragraphs));
    });
    b.push('<h2>결론</h2>');
    b.push(...paras(d.conclusion));

    const pv = d.perspectives || {};
    // 여러 관점·핵심 용어 뜻·묵상 질문에는 색을 칠하지 않는다(예전 정리본에 든 표시도 여기서 지움)
    const plain = (x) => esc(arr(x).join(' '));
    const pvItems = [
      !drop.has('context') && pv.context && `<li><span class="lbl">문맥</span> ${plain(pv.context)}</li>`,
      !drop.has('theology') && pv.theology && `<li><span class="lbl">신학</span> ${plain(pv.theology)}</li>`,
      pv.application && `<li><span class="lbl">적용</span> ${plain(pv.application)}</li>`,
    ].filter(Boolean);
    if (pvItems.length) b.push(`<h2>여러 관점</h2><ul>${pvItems.join('')}</ul>`);
    if (!drop.has('terms') && arr(d.key_terms).length) {
      b.push(`<p><span class="lbl">핵심 용어</span> ${arr(d.key_terms).map((t) => `<span class="m-t">${esc(t.term)}</span> ${plain(t.meaning)}`).join(' · ')}</p>`);
    }
    if (!drop.has('questions') && arr(d.questions).length) {
      b.push(`<h2>묵상 질문</h2>${bullets(drop.has('questions2') ? arr(d.questions).slice(0, 2).map(window.Markup.strip) : arr(d.questions).map(window.Markup.strip), 'ol')}`);
    }
    return b;
  }

  function newPage(stage, footLeft) {
    const page = document.createElement('div');
    page.className = 'page';
    page.innerHTML = `<div class="content"></div><div class="foot"><span>${esc(footLeft)}</span><span class="pn">말씀 정리 앱 ${esc(window.APP_VERSION || '')}</span></div>`;
    stage.appendChild(page);
    return page;
  }

  // 한글 웹글꼴은 글자 묶음별로 나뉘어 있어, 이 정리본에 쓰인 글자로 불러야 재는 동안 다른 글꼴로 바뀌지 않는다
  async function ensureFonts(d) {
    const text = [...new Set(`가${JSON.stringify(d)}`)].join('');
    try {
      await Promise.all([
        document.fonts.load('400 15px "Noto Serif KR"', text),
        document.fonts.load('700 15px "Noto Serif KR"', text),
        document.fonts.load('700 15px "Noto Sans KR"', text),
        document.fonts.load('900 15px "Noto Sans KR"', text),
      ]);
      await document.fonts.ready;
    } catch (e) { /* 글꼴을 못 받아도 기본 글꼴로 진행 */ }
  }

  // html2canvas는 여러 줄에 걸친 형광 표시를 한 덩어리 사각형으로 칠해 앞 글자를 가린다.
  // 그래서 표시를 단어 단위 조각으로 나눠 줄이 바뀌어도 바르게 칠해지게 한다.
  function splitMarks(root) {
    const MARK = /\bm-[grytv]\b/;
    const BG = ['m-g', 'm-r', 'm-y'];
    const outer = [...root.querySelectorAll('.m-g,.m-r,.m-y,.m-t,.m-v')].filter((el) => !el.parentElement.closest('.m-g,.m-r,.m-y,.m-t,.m-v'));
    outer.forEach((top) => {
      // 안에 든 글자 조각마다, 감싼 표시들 중 가장 안쪽 형광색을 조각에 직접 입힌다(안에 다른 표시가 섞여도 줄바꿈이 바르게 칠해지게)
      const walker = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
      const texts = []; let n; while ((n = walker.nextNode())) texts.push(n);
      texts.forEach((t) => {
        let bg = '', under = false;
        for (let a = t.parentElement; a && a !== top.parentElement; a = a.parentElement) {
          const c = BG.find((k) => a.classList.contains(k)); if (c && !bg) bg = c;
          if (a.classList.contains('m-t')) under = true; // 밑줄은 물려받지 않으니 조각에 직접 준다
        }
        if (under) bg = `${bg} m-t`.trim();
        const frag = document.createDocumentFragment();
        t.textContent.split(/(?<=\s)/).forEach((w) => {
          const m = w.match(/^(\S*)(\s*)$/) || [w, w, ''];
          if (m[1]) { const sp = document.createElement('span'); sp.className = `${bg} piece`.trim(); sp.textContent = m[1]; frag.appendChild(sp); }
          if (m[2]) { const gap = document.createElement('span'); gap.className = `${bg} gap`.trim(); gap.textContent = m[2]; frag.appendChild(gap); }
        });
        t.replaceWith(frag);
      });
      // 바깥 표시들은 색을 빼고(조각이 대신 칠함) 글자 모양만 남긴다
      [top, ...top.querySelectorAll('.m-g,.m-r,.m-y')].forEach((el) => { if (BG.some((k) => el.classList.contains(k)) && !el.classList.contains('piece') && !el.classList.contains('gap')) el.classList.add('nobg'); });
      if (!MARK.test(top.className)) return;
    });
  }

  // 넘친 문단을 줄 단위로 나눈다. 앞쪽은 그대로 두고 다음 장으로 넘길 뒷부분을 돌려준다(두 줄 미만으로 쪼개지면 나누지 않음)
  function splitParagraph(p, limit) {
    const lh = parseFloat(getComputedStyle(p).lineHeight);
    const box = p.getBoundingClientRect();
    const total = Math.round(box.height / lh);
    let fit = Math.min(Math.floor((limit - box.top + 1) / lh), total - 2);
    if (!(fit >= 2)) return null;
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let n;
    while ((n = walker.nextNode())) {
      for (const m of n.textContent.matchAll(/\S+/g)) {
        range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length);
        const r = range.getBoundingClientRect();
        if (Math.floor(((r.top + r.bottom) / 2 - box.top) / lh) < fit) continue;
        range.setStart(n, m.index); range.setEnd(p, p.childNodes.length);
        const rest = p.cloneNode(false);
        rest.appendChild(range.extractContents());
        return rest;
      }
    }
    return null;
  }

  // 넘친 목록은 항목 단위로 다음 장에 넘긴다
  function splitList(list, limit) {
    const items = [...list.children];
    const k = items.findIndex((li) => li.getBoundingClientRect().bottom > limit + 1);
    if (k < 1) return null;
    const rest = list.cloneNode(false);
    if (list.tagName === 'OL') rest.start = k + 1;
    items.slice(k).forEach((li) => rest.appendChild(li));
    return rest;
  }

  // 블록을 차례로 채우고 넘치면 다음 장으로 잇는다. max장을 넘으면 null
  function render(d, drop, size, max, stage) {
    stage.innerHTML = '';
    const foot = `${d.date || ''} ${d.title || ''}`.trim();
    const pages = [];
    let content, limit;
    const open = () => {
      const page = newPage(stage, foot);
      page.style.fontSize = `${size}px`;
      pages.push(page);
      content = page.querySelector('.content');
      limit = content.getBoundingClientRect().bottom;
    };
    const over = (el) => el.getBoundingClientRect().bottom > limit + 1;
    open();
    const tmp = document.createElement('div');
    tmp.innerHTML = buildBlocks(d, new Set(drop)).join('');
    splitMarks(tmp);
    const queue = [...tmp.children];
    while (queue.length) {
      const el = queue.shift();
      content.appendChild(el);
      if (!over(el)) continue;
      const rest = el.tagName === 'P' ? splitParagraph(el, limit) : /^[UO]L$/.test(el.tagName) ? splitList(el, limit) : null;
      if (rest) queue.unshift(rest);
      else if (content.children.length > 1) {
        // 통째로 넘긴다. 바로 앞 제목만 장 끝에 홀로 남지 않게 함께 넘긴다
        const move = [el];
        while (/^H[23]$/.test(move[0].previousElementSibling?.tagName || '') && move[0].previousElementSibling !== content.firstElementChild) move.unshift(move[0].previousElementSibling);
        move.forEach((x) => x.remove());
        queue.unshift(...move);
      } else continue; // 한 장보다 큰 블록 하나: 더 나눌 수 없다
      if (pages.length >= max) return null;
      open();
    }
    if (pages.length > 1) pages.forEach((p, i) => p.querySelector('.pn').prepend(`${i + 1}/${pages.length} · `));
    return pages;
  }

  // 최대 A4 두 장. 내용이 끝나는 데서 그대로 끝내고, 빈 곳을 채우려고 글자나 간격을 키우지 않는다.
  // 한 장에 거의 들어가면 글자를 조금만 줄여 한 장으로(몇 줄만 둘째 장으로 넘어가지 않게), 아니면 보통 크기로 둘째 장에 잇는다.
  // 두 장도 넘치면 글자를 줄이고, 그래도 넘치면 덜 중요한 항목부터 뺀다.
  const MAX_PAGES = 2;
  const SIZES = [14, 13.5, 13, 12.5, 12, 11.5, 11];
  const ONE_PAGE_SIZES = SIZES.slice(0, 3);
  const DROPS = [[], ['terms'], ['terms', 'questions2'], ['terms', 'questions2', 'context'],
    ['terms', 'questions', 'context', 'theology'], ['terms', 'questions', 'context', 'theology', 'tags', 'summary']];
  async function layout(d, stage) {
    const pages = await fitPages(d, stage);
    // 배치가 이상할 때 원인을 알 수 있게 남긴다. 문단 높이가 글자 크기 × 1.7의 배수가 아니면 브라우저가 글자를 키운 것
    const text = (el) => el.textContent.replace(/\s+/g, '').length;
    const all = document.createElement('div');
    all.innerHTML = buildBlocks(d).join('');
    window.MNDebug?.log('pdf-layout', { size: pages[0].style.fontSize, chars: pages.map((x) => text(x.querySelector('.content'))), allChars: text(all),
      paraHeights: [...pages[0].querySelectorAll('.content > p')].slice(0, 3).map((x) => Math.round(x.getBoundingClientRect().height * 10) / 10) });
    return pages;
  }
  async function fitPages(d, stage) {
    await ensureFonts(d);
    let pages;
    for (const s of ONE_PAGE_SIZES) if ((pages = render(d, [], s, 1, stage))) return pages;
    for (const drop of DROPS.slice(0, 5)) { // 요약·태그를 빼는 마지막 단계는 문장 덜어 내기 뒤로 미룬다
      for (const s of SIZES) if ((pages = render(d, drop, s, MAX_PAGES, stage))) return pages;
    }
    // 그래도 넘치면 가장 긴 문단의 마지막 문장부터 덜어 낸다(정리본 원본은 그대로 두고 그리기용 사본만)
    const small = SIZES[SIZES.length - 1];
    const c = JSON.parse(JSON.stringify(d));
    const paraLists = () => [c.intro, ...(c.body || []).map((b) => b.paragraphs), c.conclusion].filter(Array.isArray);
    for (let i = 0; i < 80; i++) {
      let best = null, bi = -1, len = 0;
      paraLists().forEach((list) => list.forEach((t, j) => { if (String(t).length > len) { len = String(t).length; best = list; bi = j; } }));
      if (!best) break;
      const sents = String(best[bi]).split(/(?<=[.!?。]\]{0,2})\s+/);
      if (sents.length < 2) break;
      sents.pop(); best[bi] = sents.join(' ');
      if ((pages = render(c, DROPS[4], small, MAX_PAGES, stage))) return pages;
    }
    // 마지막 수단: 요약·태그까지 빼고 가장 작은 글자로. 여기서도 넘치면 내용을 잘라 버리지 않고 장을 잇는다
    return render(c, DROPS[5], small, Infinity, stage);
  }

  async function toPdfBlob(d, stage) {
    const pages = await layout(d, stage);
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    for (let i = 0; i < pages.length; i++) {
      const canvas = await html2canvas(pages[i], { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false });
      const img = canvas.toDataURL('image/jpeg', 0.9);
      if (i > 0) pdf.addPage();
      pdf.addImage(img, 'JPEG', 0, 0, 210, 297);
      canvas.width = canvas.height = 0; // 아이폰 메모리 반환
    }
    pdf.setProperties({ title: d.title || '말씀 정리', subject: d.scripture_main || '', creator: `말씀 정리 앱 ${window.APP_VERSION || ''}` });
    return pdf.output('blob');
  }

  // 화면 미리보기: 같은 페이지를 폭에 맞게 축소해서 보여준다
  async function preview(d, container) {
    const stage = document.createElement('div');
    stage.style.cssText = 'position:fixed;left:-10000px;top:0';
    document.body.appendChild(stage);
    const pages = await layout(d, stage);
    container.innerHTML = '';
    const w = container.clientWidth || 360;
    const scale = Math.min(1, w / 794);
    pages.forEach((p) => {
      const wrap = document.createElement('div');
      wrap.className = 'page-wrap';
      wrap.style.height = `${1123 * scale + 12}px`;
      p.style.transform = `scale(${scale})`;
      wrap.appendChild(p);
      container.appendChild(wrap);
    });
    stage.remove();
  }

  window.SermonPdf = { toPdfBlob, preview, buildBlocks };
})();
