// 설교 구조 학습: 정리할 때마다 그 설교의 구조·용어 교정을 뽑아 설교자별로 쌓고, 다음 정리에 넣는다.
// 휴대폰(localStorage)과 구글 드라이브(말씀 정리/설교 분석/설교패턴_설교자.json)에 함께 보관.
(function () {
  const FIELDS = ['start_cue', 'end_cue', 'intro', 'point_markers', 'transitions', 'illustrations', 'application', 'closing', 'structure'];
  const LABELS = {
    structure: '전체 구조', start_cue: '설교 시작 신호', end_cue: '설교 끝 신호', intro: '도입 방식', point_markers: '대지 나누는 표현',
    transitions: '자주 쓰는 연결·강조 표현', illustrations: '예화·간증', application: '적용·결단 촉구', closing: '마무리',
  };
  // '홍길동 목사', '홍길동목사님' 모두 같은 사람으로 본다
  const keyOf = (preacher) => (preacher || '').trim().replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s*(담임|원로|부)?\s*(목사|전도사|강도사|선교사|장로|교수)님?$/, '').trim() || '공통';
  const fileOf = (preacher) => `설교패턴_${keyOf(preacher)}.json`;
  // 저장소(공개)에 둔 기본 패턴 파일은 실명 대신 이름에서 만든 코드로 찾는다(FNV-1a 32비트). 실명은 휴대폰·드라이브에만 둔다.
  const codeOf = (preacher) => { let h = 0x811c9dc5; for (const b of new TextEncoder().encode(keyOf(preacher))) { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); };
  const empty = (preacher) => ({ preacher: keyOf(preacher), sermons: 0, updated: '', patterns: {}, term_fixes: {}, history: [] });

  // 받아쓰기 교정 목록 다듬기: 쌓이다 보면 교정이 아닌 설명('식양→식양(설계 양식)'), 한 글자 교정('통→동', 통역·통치까지 바꿈),
  // 'A / B' 묶음 키, 서로 반대로 고친 짝(A→B와 B→A)이 섞인다. 사용자 표기대로 '동(놋)'처럼 괄호 덧붙임은 뗀다.
  function tidyFixes(obj) {
    const out = {};
    for (const [k0, r0] of Object.entries(obj || {})) {
      const right = String(r0 || '').replace(/\s*\([^)]*\)/g, '').replace(/\s{2,}/g, ' ').trim();
      for (let w of String(k0 || '').split(/\s+\/\s+/)) {
        w = w.trim();
        if (!w || !right || w === right) continue;
        if (w.replace(/\s/g, '').length < 2) continue;
        if (right.startsWith(w) && /^\s*(목사|목사님|사모|장로|장로님)?$/.test(right.slice(w.length))) continue; // 설명·호칭만 붙인 것
        delete out[w]; out[w] = right; // 나중 것이 앞선 것을 이기고 뒤로 간다
      }
    }
    for (const [w, r] of Object.entries(out)) if (out[r] === w) { delete out[w]; delete out[r]; } // 서로 반대로 고친 짝은 어느 쪽이 맞는지 몰라 뺀다
    return out;
  }

  // 사용자가 설정의 '받아쓰기 맞춤 용어'에 적은 교정('잘못 → 바름' 한 줄씩). 실명 교정은 저장소에 두지 않고 이렇게 휴대폰 설정에 적는다.
  // 학습한 교정보다 우선하고, 이와 반대로 고친 학습 교정(예: 바름→잘못)은 지운다. 'A → A'는 A를 고치지 말라는 뜻.
  function userFixes() {
    const out = {};
    const src = typeof window.MN_USER_TERMS === 'function' ? window.MN_USER_TERMS() : window.MN_USER_TERMS;
    for (const line of String(src || '').split(/\n+/)) {
      const m = line.split(/\s*(?:→|->|=>)\s*/);
      if (m.length === 2 && m[0].trim() && m[1].trim()) out[m[0].trim()] = m[1].trim();
    }
    return out;
  }
  function applyUser(fixes) {
    const u = userFixes();
    const out = { ...(fixes || {}) };
    for (const [w, r] of Object.entries(u)) {
      for (const [k, v] of Object.entries(out)) {
        if (k === w || (v.includes(w) && k.includes(r) && w !== r)) delete out[k]; // 같은 말의 다른 교정·반대 방향 교정
      }
      if (w !== r) out[w] = r;
    }
    return out;
  }

  function localGet(preacher) {
    try { return JSON.parse(localStorage.getItem('mn_profile_' + keyOf(preacher))) || null; } catch (e) { return null; }
  }
  function localSet(p) { try { localStorage.setItem('mn_profile_' + p.preacher, JSON.stringify(p)); } catch (e) {} }

  // 휴대폰과 드라이브 중 더 많이 학습된 쪽을 쓴다
  async function load(preacher) {
    let p = localGet(preacher);
    try {
      const d = await window.Drive.loadJson(fileOf(preacher));
      if (d && (!p || (d.sermons || 0) > (p.sermons || 0))) p = d;
    } catch (e) {}
    p = p || empty(preacher);
    p.term_fixes = applyUser(tidyFixes(p.term_fixes));
    // 직접 분석해 둔 기본 패턴(profiles/p-코드.json)이 있으면 합쳐 둔다. 기본 패턴이 고쳐지면(version) 다시 합친다.
    {
      try {
        const r = await fetch(`profiles/p-${codeOf(preacher)}.json?v=${window.APP_VERSION || ''}`);
        if (r.ok) {
          const s = await r.json();
          const ver = s.version || s.updated || '1';
          if (p.seedVer === ver) return p;
          p.seedVer = ver;
          p.guide = s.guide || []; p.vocab = s.vocab || [];
          delete p.refs;
          for (const f of FIELDS) p.patterns[f] = [...(p.patterns[f] || []), ...((s.patterns || {})[f] || [])].filter((v, i, a) => a.indexOf(v) === i).slice(0, 12);
          p.term_fixes = applyUser(tidyFixes({ ...(s.term_fixes || {}), ...(p.term_fixes || {}) }));
          p.seedFrom = (s.history || []).map((h) => h.title).join(', '); // 기본 패턴의 출처 (편수에는 넣지 않음)
        }
      } catch (e) {}
      p.seeded = true;
    }
    return p;
  }

  const uniqPush = (list, items, cap) => {
    const out = [...(list || [])];
    for (const it of items) {
      const s = String(it || '').trim();
      if (!s) continue;
      const i = out.indexOf(s);
      if (i >= 0) out.splice(i, 1);
      out.unshift(s); // 최근 것이 앞으로
    }
    return out.slice(0, cap);
  };

  // 이번 정리의 분석 결과를 쌓는다. 같은 기록을 다시 정리하면 한 번만 센다.
  // '주의 환기'처럼 핵심과 상관없는 도입 행동·인사·광고는 패턴으로 배우지 않는다(농담 자체는 흐름에 이어지면 배워도 된다)
  const NOISE = /주의를\s*(환기|집중|끌)|분위기를\s*(풀|환기|띄|부드럽)|웃음을\s*(주|자아|유발)|(농담|우스갯소리)(으)?로\s*(시작|문을\s*열|주의|분위기)|인사말|광고|안부/;
  function dropNoise(v) {
    if (typeof v !== 'string' || !NOISE.test(v)) return v;
    return v.replace(/\(([^)]*)\)/g, (m, inner) => { const k = inner.split(/[·,]\s*/).filter((x) => !NOISE.test(x)); return k.length ? `(${k.join('·')})` : ''; })
      .split(/[,·]\s*/).filter((x) => !NOISE.test(x)).join(', ').trim();
  }

  function merge(profile, notes, meta, sessionId) {
    const p = JSON.parse(JSON.stringify(profile || empty(meta.preacher)));
    const st = notes?.style || {};
    for (const f of FIELDS) {
      const v = st[f];
      p.patterns[f] = uniqPush(p.patterns[f], (Array.isArray(v) ? v : [v]).map(dropNoise), f === 'point_markers' || f === 'transitions' ? 12 : 6);
    }
    for (const t of notes?.term_fixes || []) {
      const w = String(t.wrong || '').trim(), r = String(t.right || '').trim();
      if (w && r && w !== r) p.term_fixes[w] = r;
    }
    p.term_fixes = applyUser(tidyFixes(p.term_fixes));
    const keys = Object.keys(p.term_fixes);
    if (keys.length > 120) keys.slice(0, keys.length - 120).forEach((k) => delete p.term_fixes[k]);
    const h = { id: sessionId, date: meta.date, title: meta.title || notes?.title_guess || '', points: (notes?.points || []).length };
    p.history = [h, ...(p.history || []).filter((x) => x.id !== sessionId)].slice(0, 50);
    p.sermons = p.history.length;
    p.updated = new Date().toISOString();
    return p;
  }

  async function save(p) {
    localSet(p);
    try { return await window.Drive.saveJson(fileOf(p.preacher), p); } catch (e) { return false; }
  }

  // 프롬프트에 넣을 요약
  function toText(p) {
    if (!p || (!p.sermons && !p.guide?.length && !p.patterns?.structure?.length)) return '';
    const lines = [`(지금까지 ${p.sermons}편을 분석함)`];
    if (p.guide?.length) lines.push('[설교 구조 지침]', ...p.guide.map((g) => `- ${g}`), '[관찰된 패턴]');
    if (p.vocab?.length) lines.push(`- 이 설교자가 지난 설교들에서 쓴 어휘(받아쓰기 교정과 뜻 이해에만 쓸 것. 이번 설교에서 힘줘 말하지 않았으면 정리에 넣지 말 것): ${p.vocab.join(', ')}`);
    for (const f of ['structure', 'start_cue', 'end_cue', 'intro', 'point_markers', 'transitions', 'illustrations', 'application', 'closing']) {
      const v = (p.patterns?.[f] || []).map(dropNoise).filter(Boolean); // 예전에 쌓인 '주의 환기' 패턴도 프롬프트에는 넣지 않는다
      if (v?.length) lines.push(`- ${LABELS[f]}: ${v.slice(0, f === 'point_markers' || f === 'transitions' ? 8 : 3).join(' / ')}`);
    }
    if (termsText(p)) lines.push(`- 자주 잘못 받아쓰는 말: ${termsText(p)}`);
    return lines.join('\n');
  }
  const termsText = (p) => Object.entries(applyUser(tidyFixes(p?.term_fixes))).slice(-60).map(([w, r]) => `${w}→${r}`).join(', ');

  function toHtml(p, esc) {
    if (!p || (!p.sermons && !p.guide?.length && !p.patterns?.structure?.length)) return '<p class="hint">아직 학습한 설교가 없어요. 정리를 한 번 하면 여기에 쌓여요.</p>';
    let h = `<p class="hint"><b>${esc(p.preacher)}</b> · ${p.sermons}편 분석 · 마지막 ${esc((p.updated || '').slice(0, 10))}</p><dl class="learn">`;
    if (p.seedFrom) h += `<dt>기본 패턴 출처</dt><dd>${esc(p.seedFrom)} 받아쓰기 직접 분석</dd>`;
    if (p.guide?.length) h += `<dt>설교 구조 지침</dt><dd>${p.guide.map(esc).join('<br>')}</dd>`;
    if (p.vocab?.length) h += `<dt>핵심 어휘</dt><dd>${p.vocab.map(esc).join(' · ')}</dd>`;
    for (const f of ['structure', 'start_cue', 'end_cue', 'intro', 'point_markers', 'transitions', 'illustrations', 'application', 'closing']) {
      const v = p.patterns?.[f];
      if (v?.length) h += `<dt>${LABELS[f]}</dt><dd>${v.map(esc).join('<br>')}</dd>`;
    }
    const tf = Object.entries(p.term_fixes || {});
    if (tf.length) h += `<dt>받아쓰기 교정 (${tf.length}개)</dt><dd>${tf.map(([w, r]) => `${esc(w)} → <b>${esc(r)}</b>`).join('<br>')}</dd>`;
    h += `<dt>분석한 설교</dt><dd>${(p.history || []).map((x) => `${esc(x.date || '')} ${esc(x.title || '')} (대지 ${x.points})`).join('<br>')}</dd></dl>`;
    return h;
  }

  // 정리 전에 받아쓰기 잡음을 걷어낸다
  // - 줄 앞의 시간 표시(05:00, 0:00), 'church 138-163 11:21:40~…', '유튜브: (17:30)', 홀로 남은 괄호
  // - 여러 녹음을 겹쳐 붙이거나 받아쓰기가 같은 말을 되풀이해 생긴 중복 문장 (가까운 곳에서 다시 나온 긴 문장만)
  // 받아쓰기 모델이 지시문을 영어로 되읊어 한국어 문장 앞에 붙이는 일(2026-11-29: 'Conclusion: The final output must be exactly the Korean transcript …정말 종교 심지 말고')
  const ENGLISH_META = /(^|(?<=[.!?]\s?))\s*(?:[A-Za-z][A-Za-z0-9'’,;()\- ]*[A-Za-z0-9)][.:!]\s*){1,3}(?=[가-힣])/g;
  const dropEnglish = (m) => ((m.match(/[A-Za-z]{2,}/g) || []).length >= 4 ? '' : m); // 영어 낱말 4개 이상일 때만(이름·약어는 지킴)
  // 받아쓰기 모델이 지시문을 어떻게 적용할지 '소리 내어 고민한' 글을 답에 섞는 일(2026-11-29 2부: 'Wait! … (찬양)?', '다시 규칙 확인:',
  // 지시문 되풀이, '00:07: …' 시간 붙은 초안, '[Lyrics:' 등). 그런 줄·문장을 걷어 낸다.
  const META_KO = /(한 줄로만 표시|찬양·연주는|통역 부분(만)? 건너뛰|규칙 확인|규칙에서|규칙입니다|규칙:|지침[:에]|지침이|규정에 따라|처리해야 (할지|하는지)|처리하는 것이|축약해야|받아쓰기 규칙|고유명사, 표준어|예배 녹음 한국어 받아쓰기|이 오디오는 한국 교회|들리는 말을 한국어로 처음부터|요약하거나 줄이지 마세요|직전 구간의 끝부분|자주 잘못 받아쓴 말|구간(은|이므로)[^.]{0,30}(찬양|음악|연주)|인도자가 멘트|추임새|찬양 섹션|찬양 가사\s*:|"\s*vs\.?\s*")/;
  const META_EN = /^\s*[-*]?\s*(wait|rules?|let'?s|then|follow|notice|so,|yes[!,]|ok(ay)?[,!]|should|if (it|you|the|a)|are these|some prompts|when (praise|singing)|in (standard|this)|usually|check|actually|hmm|now,?|here|like|the (congregation|pastor|speaker|lyrics|whole)|pastor|congregation|sung|he is|she is|or just|writing|transcrib\w*)\b/i;
  const englishHeavy = (t) => { const en = (t.match(/[A-Za-z]{2,}/g) || []).length; const ko = (t.match(/[가-힣]/g) || []).length; return en >= 3 && en * 2 > ko; };
  const isMeta = (t) => META_KO.test(t) || META_EN.test(t) || englishHeavy(t);
  const deliberating = (text) => String(text || '').split(/\n+/).filter((l) => isMeta(l)).length >= 3;
  function scrubMeta(text) {
    const delib = deliberating(text);
    return String(text || '').split('\n').map((l) => {
      l = l.replace(/^\s*\[?\s*(lyrics|가사)\s*:?\s*/i, '').replace(/^\s*\]\s*$/, '')
        .replace(/^\s*\d{1,2}:\d{2}(\s*[~\-]\s*\d{1,2}:\d{2})?\s*:?\s*(?=\S)/, '') // '00:07: …', '02:08~05:15 …'
        .replace(/^\s*\((찬양|기도|광고)\)\s*(?=[가-힣])/, ''); // '(찬양)갈등은 …'처럼 표시 뒤에 붙은 말
      if (/^\s*(\.{3}|…)\s*$/.test(l)) return '';
      if (delib && /^\s*~/.test(l)) return '';
      if (delib && /^\s*["“'][^"”']*["”']?\s*[.,]?\s*$/.test(l)) return ''; // 고민하며 따옴표로 옮겨 적은 초안 조각
      if (!isMeta(l)) return l;
      // 줄 전체를 버리지 않고, 지시문·고민이 든 문장만 뺀다(뒤에 붙은 실제 말은 지킨다)
      return l.split(/(?<=[.!?])\s+/).filter((sen) => !isMeta(sen)).join(' ');
    }).join('\n');
  }
  function clean(text) {
    const norm = (s) => s.replace(/[\s.,!?'"“”‘’·…~()\-\/:]+/g, '');
    let removed = 0;
    const lines = scrubMeta(text).split(/\n/).map((line) => {
      const before = line;
      line = line
        .replace(/^\s*church\s+[\d\-]+\s+[\d:]+\s*~\s*[\d:]+\s*/i, '')
        .replace(/^\s*(유튜브|youtube)\s*[:：]\s*\(?\d{1,2}:\d{2}(:\d{2})?\)?\s*/i, '')
        .replace(/^\s*[{}\[\]]+\s*/, '')
        .replace(/^\s*\(?\d{1,2}:\d{2}(:\d{2})?\)?\s*/, '')
        .replace(/^\s*(thought|thinking)\s*$/i, '') // 모델이 흘린 생각 표시
        .replace(ENGLISH_META, dropEnglish) // 한국어 앞에 붙어 나온 영어 지시문 되읊기
        .replace(/(^|[\s가-힣.,?!])0\d:[0-5]\d(?=[\s가-힣"“'])/g, '$1 '); // 문장 사이에 끼어든 구간 시간(02:42)
      if (line !== before) removed++;
      return line;
    });
    const recent = []; // 최근 문장들
    const out = lines.map((line) => line.split(/(?<=[.?!])\s+/).filter((sent) => {
      const k = norm(sent);
      if (k.length < 15) return true;
      if (recent.includes(k)) { removed++; return false; }
      recent.push(k); if (recent.length > 80) recent.shift();
      return true;
    }).join(' '));
    return { text: out.join('\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(), removed };
  }

  // 문맥 신호: 설교자가 '…이 말이에요', '…이겁니다', '…축복합니다'처럼 한 단락을 결론짓는 문장을 순서대로 뽑는다.
  // 한 번만 나온 말이라도 결론 자리에 나오면 핵심이다(예: 2부의 '무아지경으로 드디어 살게 된다 이 말이에요').
  // 설교를 앞·중간·끝 셋으로 나눠 표시해, 중간의 문제 진단·해법이 끝부분에 묻히지 않게 한다.
  function signals(text) {
    const sents = String(text || '').replace(/\s+/g, ' ').split(/(?<=[.?!])\s+/);
    const end = /(이\s*말이에요|이\s*말이야|이\s*말입니다|이겁니다|이거예요|이게\s*핵심|핵심입니다|비밀입니다|축복합니다|하시기를|돼야\s*돼요|해야\s*돼요|해야\s*됩니다|하는\s*거예요|된다는\s*거예요)[.!]?$/;
    const n = sents.length || 1;
    const picked = [];
    // 힘준 말('진짜·반드시·핵심·비밀')과 바로 되풀이한 말('중독입니다, 중독.')도 함께 고른다
    const emph = /(진짜|반드시|핵심|비밀|명심|기억하|잊지)/;
    const again = (t, nx) => nx.length < 20 && (t.match(/[가-힣]{2,}/g) || []).some((w) => nx.startsWith(w.slice(0, 2)));
    sents.forEach((s, i) => { const t = s.trim(); if (t.length >= 12 && t.length <= 220 && (end.test(t) || emph.test(t) || again(t, (sents[i + 1] || '').trim()))) picked.push([i, t]); });
    // 너무 많으면 앞·중간·끝에서 고르게 덜어 낸다
    const thirds = [0, 1, 2].map((k) => picked.filter(([i]) => Math.min(2, Math.floor((i * 3) / n)) === k));
    const per = 25;
    const thin = (arr) => arr.length <= per ? arr : arr.filter((_, j) => j % Math.ceil(arr.length / per) === 0);
    const label = ['앞', '중간', '끝'];
    return thirds.map((a, k) => a.length ? `(${label[k]}) ` + thin(a).map(([, t]) => t).join(' / ') : '').filter(Boolean).join('\n');
  }

  // 반복 상위어: 받아쓰기에서 내용어(명사 위주)를 직접 세어 많이 반복된 순서로 돌려준다.
  // 그리스도·하나님·예수처럼 어느 설교에나 많은 말은 뺀다(예: 2026-11-22 2부는 가치 31회, 사실 28회 / 1부는 성막 38회).
  const STOP = new Set(('여러분 우리 그래서 그러니까 이제 지금 오늘 이렇게 그렇게 그런데 그러면 정말 진짜 이런 그런 저런 무엇 뭐예요 그거 이거 이것 그것 저거 너무 다시 같은 모든 이미 그리고 하지만 때문 사람 사람들 이게 그냥 어떻게 얼마나 가지고 자꾸 계속 여기 거기 저기 하나 한번 아멘 목사님 교회 말씀 이름 너희 우리들 자기 마음 세상 문제 함께 축복 할렐루야 성도 가족 그분 당신 저희 나라 생각 여러분들 이번 보세 그랬어 그랬잖아 있어 없어 그때 아니 바로 항상 언제나 맞아 정도 순간 모습 이야기 얘기 부분 경우 시간 오늘날 처음 마지막 다음 이상 무슨 어디 누구 언제 왜냐 정말로 겁니다 그래 축복합니다 된다 주신 말이 거예 그게 이건 저건 뭐냐 거기서 어느 날마다 다른 이유 년도 그대로 이대로 제대로 마음대로').split(' '));
  const ALWAYS = new Set(['예수', '하나님', '그리스도', '예수님', '주님', '그리스']);
  const particle = /(으로부터|에게서|으로서|으로써|이라는|라는|이라고|라고|에서는|에게는|으로는|까지|부터|에서|에게|으로|이랑|처럼|보다|이다|이고|이며|이요|이죠|입니다|이에요|예요|이야|이나|이든|만큼|들이|들은|들을|들의|들도|들에|은|는|이|가|을|를|의|에|와|과|도|만|로|들|요|야)$/;
  const verbish = /(하|되|있|없|했|됐|봤|줬|갔|왔|겠|시|고|서|게|지|면|니|며|던|는데|어|아|여|자|죠|네|데|까|든|러|려|도록|면서|다|요|라)$/;
  // '용서할·용서해·용서받은'처럼 하다·되다가 붙은 말도 '용서'로 모은다(2026-12-27 2부: 용서 24회가 9회로 세어지고 헌신 14회는 빠져, 핵심이 뒤로 밀렸다)
  const verbTail = /(하|할|해|한|했|합|되|될|된|돼|됐|됩|받|시키|시킬|시켜|드리|드릴|드려)[가-힣]*$/;
  // 조사를 뗀 말. '모양대로·말씀대로'는 뜻이 '대로'에 있으니 떼지 않는다(2026-12-27 1부: '모양대로' 15회가 '모양대'로 깨졌다)
  function stem(w) {
    if (/대로$/.test(w) && w.length >= 3) return w;
    const b = w.replace(particle, '');
    const v = b.replace(verbTail, '');
    return v.length >= 2 && v !== b ? v : b;
  }
  function repeated(text, n = 10) {
    const words = String(text || '').split(/[^가-힣]+/).filter((w) => w.length >= 2);
    const m = new Map();
    for (const w of words) {
      const b = stem(w);
      if (b.length < 2 || STOP.has(b) || ALWAYS.has(b) || ALWAYS.has(w.slice(0, 4)) || (b === w && !/대로$/.test(w) && verbish.test(w))) continue;
      m.set(b, (m.get(b) || 0) + 1);
    }
    return [...m].sort((a, b) => b[1] - a[1]).slice(0, n);
  }
  // 되풀이된 구절(두세 낱말 묶음, 3번 이상). 낱말 하나로는 안 보이는 핵심('보여 주신 모양대로', '종의 도리')을 잡는다
  function phrases(text, n = 12) {
    const m = new Map();
    for (const sent of String(text || '').split(/[.?!\n]+/)) {
      const ws = sent.split(/[^가-힣0-9]+/).filter(Boolean);
      for (let i = 0; i < ws.length; i++) for (const len of [2, 3]) {
        if (i + len > ws.length) continue;
        const part = ws.slice(i, i + len);
        const st = part.map(stem);
        const good = (x) => x.length >= 2 && !STOP.has(x) && !ALWAYS.has(x) && !/^\d/.test(x);
        if (!st.some((x, k) => good(x) && !(x === part[k] && !/대로$/.test(x) && verbish.test(x)))) continue;
        if (/^(이|그|저|뭐|안|좀|더|또|막|수|것|거|때|제가|내가|네가|너는|나는|우리|여러분|이제|지금|자꾸|진짜|정말)/.test(part[0]) || STOP.has(st[0]) || /^(말|이|그|저|수|것|거|있|없|하|되|그런|이런|거예요|겁니다)/.test(part[len - 1])) continue;
        const k = st.join(' ');
        const e = m.get(k) || { n: 0, forms: new Map() };
        e.n++; const f = part.join(' '); e.forms.set(f, (e.forms.get(f) || 0) + 1); m.set(k, e);
      }
    }
    const list = [...m.values()].filter((e) => e.n >= 3).map((e) => [[...e.forms].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0], e.n]).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length);
    // 더 긴 구절이 비슷하게 자주 나오면 짧은 조각은 뺀다
    return list.filter(([p, c]) => !list.some(([q, d]) => q !== p && q.includes(p) && d >= c * 0.7)).slice(0, n);
  }

  // 설교자가 '어떤 사람'을 짚은 말('실천하는 사람에게 조각목이 보인다', '기도는 행동하는 사람에게만…').
  // 상징 풀이(널판=인간, 은 받침=반석)는 정리본에 잘 담기는데, 듣는 사람이 어떻게 해야 하는지는 여러 낱말(실천 7·실행 3·행동 2)로
  // 흩어져 반복 세기에 안 잡히고 '순종' 한마디로 뭉개졌다(2026-12-28 1부).
  const ACT = /실천|실행|행동|옮기|옮길|결단|순종|순복|도전|움직/;
  function people(text, n = 10) {
    const m = new Map();
    for (const raw of String(text || '').split(/[.?!\n]+/)) {
      const sent = raw.replace(/\s+/g, ' ').trim();
      for (const x of sent.matchAll(/((?:[가-힣]+ ){0,2})([가-힣]+(?:는|은|한|할|던)) (?:사람|자)(?:들)?(에게는|에게만|에게|은|는|이|가|만)(?![가-힣])/g)) {
        if (/^(그런|이런|저런|다른|수많은|많은|모든|젊은|어떤|엉뚱한|한|그|이)$/.test(x[2])) continue;
        const act = ACT.test(x[2]);
        const k = act ? (x[2].match(ACT) || [])[0] : x[1] + x[2];
        const e = m.get(k) || { who: `${x[1]}${x[2]} 사람`.trim(), n: 0, act, w: 0, text: sent.slice(0, 160) };
        e.n++; e.w += (/에게/.test(x[3]) ? 2 : 1) + (act ? 2 : 0);
        m.set(k, e);
      }
    }
    return [...m.values()].sort((a, b) => b.w - a.w).slice(0, n);
  }
  // 실천·실행·행동처럼 같은 요구를 여러 낱말로 한 횟수
  const actCount = (text) => ['실천', '실행', '행동', '순종'].map((w) => [w, String(text || '').split(w).length - 1]).filter(([, c]) => c);

  // 설교자가 순서를 매겨 말한 요점(첫째·두 번째·세 번째는…)과 그 자리의 구절.
  // 2026-11-25 수요예배: 끝부분 '세 번째는 꼭 가져야 될 일이 있어요. 고린도후서 12장 9절…(약할 때 강함)'이 정리본에서 빠졌다.
  const ORD = /(첫째|첫\s*번째|둘째|두\s*번째|셋째|세\s*번째|넷째|네\s*번째|다섯째|다섯\s*번째)(는|로|가|,|\s*(꼭|가장|중요|비밀|단어|말씀|이|은))/g;
  const REF = /([가-힣]{1,7})\s*(\d{1,3})\s*장\s*(\d{1,3})\s*절/g;
  function numbered(text) {
    const t = String(text || '').replace(/\s+/g, ' ').replace(/\b\d{1,2}:\d{2}(?=\S)/g, '');
    const out = [];
    for (const m of t.matchAll(ORD)) {
      const win = t.slice(m.index, m.index + 400);
      const refs = [...win.matchAll(REF)].slice(0, 2).map((r) => ({ book: r[1], ref: `${r[2]}:${r[3]}`, text: r[0] }));
      out.push({ mark: m[1].replace(/\s+/g, ' '), at: m.index / (t.length || 1), text: win.split(/(?<=[.?!])\s+/).filter((x) => x.length > 3).slice(0, 6).join(' ').slice(0, 320), refs });
    }
    return out.slice(-10);
  }

  // 설교자가 '다섯 가지', '두 번째는…'처럼 번호를 붙여 늘어놓은 자리. '첫 번째'나 마지막 번호는 말하지 않고 넘어가는 일이 잦아
  // (2026-12-27 2부: '두·세·네 번째'만 말함) 앞뒤를 넉넉히 떼어 모델이 빠진 번호를 문맥으로 찾게 한다.
  function lists(text) {
    const t = String(text || '').replace(/\s+/g, ' ');
    const out = [];
    for (const m of t.matchAll(/(세|네|다섯|여섯|일곱|[3-7])\s*가지/g)) out.push({ at: m.index / (t.length || 1), mark: m[0], text: t.slice(Math.max(0, m.index - 60), m.index + 260) });
    for (const m of t.matchAll(ORD)) out.push({ at: m.index / (t.length || 1), mark: m[1].replace(/\s+/g, ' '), text: t.slice(m.index, m.index + 160) });
    return out.sort((a, b) => a.at - b.at).slice(0, 16);
  }

  // 설교자가 직접 핵심을 밝혔을 가능성이 높은 문장 후보: '오늘 메시지의 핵심', '세 가지 비밀', '오늘 하나님이 말씀하신 거예요', '이 비밀 하나만' 등
  // (2026-11-22 1부는 '핵심'이라는 말 없이 '…몸에 성막을 지으라고 오늘 하나님이 말씀하신 거예요'로 밝혀 노트가 놓쳤다)
  function coreCands(text) {
    const sents = String(text || '').replace(/\s+/g, ' ').split(/(?<=[.?!])\s+/);
    // 설교자가 요지를 못 박는 말. 세 번째 값은 앞 문장을 몇 개 함께 가져올지('이게 오늘 메시지 전체'처럼 요지가 바로 앞에 있는 경우)
    const cues = [[/이(게|것이)\s*(바로\s*)?오늘\s*(메시지|말씀)/, 7, 3], [/(메시지|말씀)의\s*핵심/, 6, 1], [/오늘\s*(명령|메시지|말씀)(입니다|이에요|이다)/, 6, 1], [/핵심(입니다|이에요|이다)/, 5, 1],
      [/본문\s*\d+\s*절.{0,60}(그랬|했습니다|말씀)/, 5, 0], [/한\s*마디로\s*말하(면|자면)/, 5, 0], [/하나님의\s*뜻이라는|본질(입니다|이에요)|본질로\s*돌아가/, 5, 0],
      [/(세|두|네|다섯)\s*가지\s*비밀/, 4, 0], [/오늘\s*.{0,60}(말씀하신|하신|주신)\s*거(예요|야)/, 3, 0], [/이\s*비밀\s*하나만|이\s*비밀을\s*알아야/, 3, 0], [/^그래서\s*(오늘[,\s]|여러분\s)/, 2, 0]];
    const out = [];
    sents.forEach((s, i) => {
      for (const [re, w, back] of cues) {
        if (!re.test(s)) continue;
        const t = sents.slice(Math.max(0, i - (back || (s.trim().length < 25 ? 1 : 0))), i + 1).join(' ').trim();
        out.push({ score: w, at: i / (sents.length || 1), text: back ? t.slice(-260) : t.slice(0, 260) });
        break;
      }
    });
    return out.sort((a, b) => b.score - a.score || b.at - a.at).slice(0, 10);
  }

  // 설교자가 자주 쓰는 어휘(받아쓰기에 도움. 정리본에는 이번 설교에서 되풀이한 것만 넣는다)
  const vocabOf = (p) => (p?.vocab || []).map((v) => String(v).split(/[(]/)[0].trim());
  window.Learn = { scrubMeta, deliberating, tidyFixes, ENGLISH_META, dropEnglish, coreCands, numbered, lists, repeated, phrases, people, actCount, signals, vocabOf, load, merge, save, toText, termsText, toHtml, keyOf, clean };
})();
