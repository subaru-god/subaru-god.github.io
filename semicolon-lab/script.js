
(() => {
  const API_BASE        = 'https://chenglailuyin.s341.xrea.com/semicolon-lab/api.php';
  const DRAFT_KEY       = 'quest_editor_draft_v1';
  const COOKIE_NAME_KEY = 'quest_editor_user_name';
  const COOKIE_CID_KEY  = 'quest_editor_client_id';
  const PRESENCE_MS     = 8000;
  const CHAT_POLL_MS    = 2500;
  const AUTOSAVE_MS     = 15000;

  function apiUrl(queryStr = '') {
    if (!queryStr) return API_BASE;
    return API_BASE + (queryStr.startsWith('?') ? queryStr : '?' + queryStr);
  }

  function getCookie(name) {
    const target = encodeURIComponent(name) + '=';
    const parts = document.cookie ? document.cookie.split('; ') : [];
    for (const part of parts) {
      if (part.indexOf(target) === 0) {
        return decodeURIComponent(part.slice(target.length));
      }
    }
    return '';
  }

  function setCookie(name, value, days = 30) {
    const maxAge = days * 24 * 60 * 60;
    const secure = (location.protocol === 'https:') ? '; Secure' : '';
    document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(value)}; Max-Age=${maxAge}; Path=/; SameSite=Lax${secure}`;
  }

  function sanitizeClientId(raw) {
    return String(raw || '').replace(/[^A-Za-z0-9_-]/g, '');
  }

  function parseEnemyIdsInput(raw) {
    if (Array.isArray(raw)) {
      return raw.map(v => parseInt(v, 10)).filter(n => !Number.isNaN(n));
    }
    return String(raw || '')
      .split(/[\s,、]+/)
      .map(s => s.trim())
      .filter(s => s !== '' && /^-?\d+$/.test(s))
      .map(s => parseInt(s, 10));
  }

  function normalizeQuestFields(q) {
    if (!q || typeof q !== 'object') return q;
    if (q.kill_requirement === undefined) q.kill_requirement = 0;
    if (!Array.isArray(q.kill_enemy_ids)) q.kill_enemy_ids = parseEnemyIdsInput(q.kill_enemy_ids);
    if (q.kill_name === undefined) q.kill_name = '';
    if (!Array.isArray(q.script)) {
      q.script = typeof q.script === 'string' && q.script.length > 0 ? q.script.split('\n') : [];
    }
    return q;
  }

  let clientId = sanitizeClientId(getCookie(COOKIE_CID_KEY));
  if (!clientId) {
    clientId = 'c_' + Math.random().toString(36).slice(2, 10) + '_' + Date.now().toString(36);
    setCookie(COOKIE_CID_KEY, clientId);
  }

  let quests = [];
  let selectedIndex = -1;
  let serverHash = '';
  let dirty = false;

  const statusMsg = document.getElementById('statusMsg');
  const draftInfo = document.getElementById('draftInfo');
  const presenceBadge = document.getElementById('presenceBadge');
  const conflictBox = document.getElementById('conflictBox');
  const validationBox = document.getElementById('validationBox');
  const validationCount = document.getElementById('validationCount');
  const validationList = document.getElementById('validationList');
  const editorName = document.getElementById('editorName');
  const chkAutoSave = document.getElementById('chkAutoSave');
  const chkBackup = document.getElementById('chkBackup');

  const questListEl = document.getElementById('questList');
  const questCountEl = document.getElementById('questCount');
  const btnToggleQuestList = document.getElementById('btnToggleQuestList');
  const emptyHint = document.getElementById('emptyHint');
  const editorFields = document.getElementById('editorFields');
  const editingTitle = document.getElementById('editingTitle');

  const qId = document.getElementById('qId');
  const qClient = document.getElementById('qClient');
  const qTitle = document.getElementById('qTitle');
  const qReward = document.getElementById('qReward');
  const qDesc = document.getElementById('qDesc');
  const qCond = document.getElementById('qCond');
  const qKillName = document.getElementById('qKillName');
  const qKillReq = document.getElementById('qKillReq');
  const qKillEnemyIds = document.getElementById('qKillEnemyIds');
  const qScript = document.getElementById('qScript');
  const rawText = document.getElementById('rawText');

  const tabForm = document.getElementById('tabForm');
  const tabRaw = document.getElementById('tabRaw');
  const formView = document.getElementById('formView');
  const rawView = document.getElementById('rawView');
  const lectureModal = document.getElementById('lectureModal');

  const timelineModal = document.getElementById('timelineModal');
  const timelineListEl = document.getElementById('timelineList');

  const backupModal = document.getElementById('backupModal');
  const backupUserFilter = document.getElementById('backupUserFilter');
  const backupSummaryText = document.getElementById('backupSummaryText');
  const backupTableBody = document.getElementById('backupTableBody');
  const backupInspector = document.getElementById('backupInspector');
  const inspectorTitle = document.getElementById('inspectorTitle');
  const diffLegendText = document.getElementById('diffLegendText');
  const diffViewer = document.getElementById('diffViewer');
  const partialQuestList = document.getElementById('partialQuestList');
  const backupPreviewCode = document.getElementById('backupPreviewCode');
  let loadedBackupRecords = [];
  let activeBackupRecord = null;
  let activeInspectorTab = 'diff';

  const chatDrawer = document.getElementById('chatDrawer');
  const chatOnlineBar = document.getElementById('chatOnlineBar');
  const chatMessagesEl = document.getElementById('chatMessages');
  const chatInput = document.getElementById('chatInput');
  const chkChatAttachQuestId = document.getElementById('chkChatAttachQuestId');
  const chatUnreadHeader = document.getElementById('chatUnreadHeader');
  const chatUnreadMobile = document.getElementById('chatUnreadMobile');
  let chatMessages = [];
  let lastChatSeq = 0;
  let unreadChatCount = 0;
  let chatInitialized = false;
  let editingMessageId = null;

  let lastScriptSelection = { start: null, end: null };

  function rememberScriptSelection() {
    if (document.activeElement === qScript) {
      lastScriptSelection = {
        start: qScript.selectionStart ?? qScript.value.length,
        end: qScript.selectionEnd ?? qScript.value.length
      };
    }
  }

  qScript.addEventListener('select', rememberScriptSelection);
  qScript.addEventListener('keyup', rememberScriptSelection);
  qScript.addEventListener('mouseup', rememberScriptSelection);
  qScript.addEventListener('blur', rememberScriptSelection);

  const initialName = (getCookie(COOKIE_NAME_KEY) || ('編集者_' + clientId.slice(2, 6))).slice(0, 24);
  editorName.value = initialName;
  setCookie(COOKIE_NAME_KEY, initialName);

  function setQuestListCollapsed(collapsed) {
    if (collapsed) {
      questListEl.classList.add('collapsed');
      btnToggleQuestList.textContent = '一覧を表示';
    } else {
      questListEl.classList.remove('collapsed');
      btnToggleQuestList.textContent = '一覧を隠す';
    }
  }

  btnToggleQuestList.addEventListener('click', () => {
    setQuestListCollapsed(!questListEl.classList.contains('collapsed'));
  });

  function commitEditorName() {
    const clean = (editorName.value.trim() || 'ゲスト').slice(0, 24);
    editorName.value = clean;
    setCookie(COOKIE_NAME_KEY, clean);
    setCookie(COOKIE_CID_KEY, clientId);
    sendPresence();
  }

  editorName.addEventListener('change', commitEditorName);
  editorName.addEventListener('blur', commitEditorName);

  function setStatus(text, type = 'info') {
    statusMsg.textContent = text;
    statusMsg.className = 'msg ' + type;
  }

  function getCurrentEditorJsonText() {
    return (rawView.style.display !== 'none') ? rawText.value : buildJsonString();
  }

  function buildJsonString() {
    return JSON.stringify({ quests: quests.map(normalizeQuestFields) }, null, 2) + '\n';
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getNextQuestId() {
    return quests.reduce((max, item) => Math.max(max, Number(item && item.id ? item.id : 0)), 0) + 1;
  }

  function collectWarningsFromQuests(list) {
    const warnings = [];
    const seenIds = new Map();

    list.forEach((rawQ, idx) => {
      const q = normalizeQuestFields(rawQ);
      const qid = Number(q.id ?? 0);
      const label = `クエスト #${idx + 1} (ID: ${qid}, 「${q.title || '無題'}」)`;

      if (qid < 0 || qid >= 100) {
        warnings.push(`${label}: id は 0?99 の範囲を指定してください。`);
      }
      if (seenIds.has(qid)) {
        warnings.push(`${label}: id=${qid} が「${seenIds.get(qid)}」と重複しています。`);
      } else {
        seenIds.set(qid, label);
      }

      if (Number(q.kill_requirement || 0) > 0) {
        if (!Array.isArray(q.kill_enemy_ids) || q.kill_enemy_ids.length === 0) {
          warnings.push(`${label}: kill_requirement が 1 以上のときは kill_enemy_ids を1件以上指定してください。`);
        }
        if (!String(q.kill_name || '').trim()) {
          warnings.push(`${label}: kill_requirement が 1 以上のときは kill_name（討伐表示名）を指定してください。`);
        }
      }

      let ifDepth = 0;
      q.script.forEach((line, lineIdx) => {
        const trimmed = String(line || '').trim();
        if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) return;
        const upper = trimmed.toUpperCase();
        if (/^IF_[A-Z0-9_]+(\s|$)/.test(upper)) {
          ifDepth += 1;
        } else if (upper === 'ENDIF' || upper.startsWith('ENDIF ')) {
          if (ifDepth <= 0) {
            warnings.push(`${label} ${lineIdx + 1}行目: 対応する IF_... がない ENDIF があります。`);
          } else {
            ifDepth -= 1;
          }
        } else if (/^VOICE(_PARTS)?(\s|$)/.test(upper)) {
          const rest = trimmed.replace(/^VOICE(_PARTS)?\s*/i, '');
          const parts = rest.split(/\s+/);
          if (parts.length < 2 || !parts[0]) {
            warnings.push(`${label} ${lineIdx + 1}行目: ${upper.startsWith('VOICE_PARTS') ? 'VOICE_PARTS' : 'VOICE'} は「話者名 セリフ」の形式で指定してください。`);
          }
        }
      });
      if (ifDepth > 0) {
        warnings.push(`${label}: ENDIF が ${ifDepth} 個不足しています。`);
      }
    });

    return warnings;
  }

  function refreshValidationWarnings() {
    let warnings = [];
    if (rawView.style.display !== 'none') {
      try {
        const parsed = JSON.parse(rawText.value);
        if (!parsed || !Array.isArray(parsed.quests)) {
          warnings.push('JSONルートに "quests" 配列が見つかりません。');
        } else {
          warnings = collectWarningsFromQuests(parsed.quests);
        }
      } catch (e) {
        warnings.push('JSON構文エラー: ' + e.message);
      }
    } else {
      warnings = collectWarningsFromQuests(quests);
    }

    if (warnings.length === 0) {
      validationBox.classList.remove('show');
      validationList.innerHTML = '';
      validationCount.textContent = '0';
      return warnings;
    }

    validationCount.textContent = String(warnings.length);
    validationList.innerHTML = warnings.map(w => `<li>${escapeHtml(w)}</li>`).join('');
    validationBox.classList.add('show');
    return warnings;
  }

  function saveLocalDraft() {
    const payload = {
      content: getCurrentEditorJsonText(),
      baseHash: serverHash,
      savedAt: new Date().toLocaleTimeString('ja-JP')
    };
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(payload));
      draftInfo.textContent = `ローカル下書き保存: ${payload.savedAt} / 保存ログはタイムラインに記録`;
    } catch (e) {}
  }

  function markDirty() {
    dirty = true;
    saveLocalDraft();
    refreshValidationWarnings();
  }

  function renderQuestList() {
    questCountEl.textContent = `${quests.length}件`;
    if (quests.length === 0) {
      questListEl.innerHTML = '<div style="color:var(--muted);font-size:0.84rem;">クエストがありません</div>';
      return;
    }

    questListEl.innerHTML = quests.map((rawQ, idx) => {
      const q = normalizeQuestFields(rawQ);
      const activeClass = idx === selectedIndex ? 'active' : '';
      const upDisabled = idx === 0 ? 'disabled' : '';
      const downDisabled = idx === quests.length - 1 ? 'disabled' : '';
      const enemiesText = (q.kill_enemy_ids && q.kill_enemy_ids.length > 0)
        ? ` / 敵ID:[${q.kill_enemy_ids.join(',')}]`
        : '';
      const reqText = Number(q.kill_requirement || 0) > 0
        ? ` / 討伐:${q.kill_requirement}${enemiesText}`
        : '';

      return `
        <div class="quest-row">
          <button type="button" class="quest-item ${activeClass}" data-index="${idx}">
            <span class="quest-id">ID: ${escapeHtml(q.id ?? 0)}</span>
            <span class="quest-name">${escapeHtml(q.title || '（無題）')}</span>
            <span class="quest-sub">依頼主: ${escapeHtml(q.client || '-')} / 行数: ${q.script.length}${escapeHtml(reqText)}</span>
          </button>
          <div class="quest-ops">
            <button type="button" class="sm" data-move="up" data-index="${idx}" ${upDisabled} title="上へ移動">↑</button>
            <button type="button" class="sm" data-move="down" data-index="${idx}" ${downDisabled} title="下へ移動">↓</button>
          </div>
        </div>
      `;
    }).join('');

    questListEl.querySelectorAll('.quest-item').forEach(btn => {
      btn.addEventListener('click', () => {
        selectQuest(Number(btn.dataset.index));
        if (window.innerWidth <= 900) {
          setQuestListCollapsed(true);
        }
      });
    });

    questListEl.querySelectorAll('button[data-move]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = Number(btn.dataset.index);
        const dir = btn.dataset.move;
        const target = dir === 'up' ? idx - 1 : idx + 1;
        if (target < 0 || target >= quests.length) return;
        const tmp = quests[idx];
        quests[idx] = quests[target];
        quests[target] = tmp;
        if (selectedIndex === idx) selectedIndex = target;
        else if (selectedIndex === target) selectedIndex = idx;
        renderQuestList();
        markDirty();
      });
    });
  }

  function selectQuest(idx) {
    if (idx < 0 || idx >= quests.length) {
      selectedIndex = -1;
      editorFields.style.display = 'none';
      emptyHint.style.display = 'block';
      renderQuestList();
      return;
    }
    selectedIndex = idx;
    const q = normalizeQuestFields(quests[idx]);
    emptyHint.style.display = 'none';
    editorFields.style.display = 'block';
    editingTitle.textContent = `クエスト編集 #${idx + 1}（ID: ${q.id ?? 0}）`;

    qId.value = q.id ?? 0;
    qClient.value = q.client ?? '';
    qTitle.value = q.title ?? '';
    qReward.value = q.reward ?? '';
    qDesc.value = q.description ?? '';
    qCond.value = q.condition ?? '';
    qKillName.value = q.kill_name ?? '';
    qKillReq.value = Number(q.kill_requirement ?? 0);
    qKillEnemyIds.value = Array.isArray(q.kill_enemy_ids) ? q.kill_enemy_ids.join(', ') : '';
    qScript.value = q.script.join('\n');
    lastScriptSelection = { start: qScript.value.length, end: qScript.value.length };

    renderQuestList();
    refreshValidationWarnings();
  }

  function syncFormToSelectedQuest() {
    if (selectedIndex < 0 || selectedIndex >= quests.length) return;
    const q = normalizeQuestFields(quests[selectedIndex]);
    q.id = Number.isFinite(parseInt(qId.value, 10)) ? parseInt(qId.value, 10) : 0;
    q.client = qClient.value;
    q.title = qTitle.value;
    q.reward = qReward.value;
    q.description = qDesc.value;
    q.condition = qCond.value;
    q.kill_name = qKillName.value;
    q.kill_requirement = Math.max(0, Number.isFinite(parseInt(qKillReq.value, 10)) ? parseInt(qKillReq.value, 10) : 0);
    q.kill_enemy_ids = parseEnemyIdsInput(qKillEnemyIds.value);
    q.script = qScript.value === '' ? [] : qScript.value.split('\n');
    editingTitle.textContent = `クエスト編集 #${selectedIndex + 1}（ID: ${q.id}）`;
    renderQuestList();
    markDirty();
  }

  [qId, qClient, qTitle, qReward, qDesc, qCond, qKillName, qKillReq, qKillEnemyIds, qScript].forEach(el => {
    el.addEventListener('input', syncFormToSelectedQuest);
  });

  function insertTextIntoScript(snippet) {
    if (rawView.style.display !== 'none') {
      switchTab('form');
    }
    if (selectedIndex < 0) {
      addNewQuest();
    }
    const val = qScript.value;
    const start = (lastScriptSelection.start !== null) ? Math.min(lastScriptSelection.start, val.length) : val.length;
    const end = (lastScriptSelection.end !== null) ? Math.min(lastScriptSelection.end, val.length) : val.length;

    const before = val.slice(0, start);
    const after = val.slice(end);
    const needsLeadingNewline = before.length > 0 && !before.endsWith('\n') && !snippet.startsWith('{');
    const prefix = needsLeadingNewline ? '\n' : '';
    const nextVal = before + prefix + snippet + after;

    qScript.value = nextVal;
    const caret = (before + prefix + snippet).length;
    qScript.focus();
    qScript.setSelectionRange(caret, caret);
    lastScriptSelection = { start: caret, end: caret };
    syncFormToSelectedQuest();
  }

  document.querySelectorAll('[data-snippet]').forEach(btn => {
    btn.addEventListener('click', () => insertTextIntoScript(btn.dataset.snippet));
  });
  document.querySelectorAll('[data-insert]').forEach(btn => {
    btn.addEventListener('click', () => {
      insertTextIntoScript(btn.dataset.insert);
      lectureModal.classList.remove('open');
    });
  });

  function applySampleScript(lines) {
    if (rawView.style.display !== 'none') {
      switchTab('form');
    }
    if (selectedIndex < 0) {
      addNewQuest();
    }
    qScript.value = lines.join('\n');
    lastScriptSelection = { start: qScript.value.length, end: qScript.value.length };
    syncFormToSelectedQuest();
    lectureModal.classList.remove('open');
    setStatus('サンプルスクリプトを挿入しました。必要に応じてIDや数値を調整してください。', 'info');
  }

  function addNewQuest() {
    const newId = getNextQuestId();
    const newQuest = normalizeQuestFields({
      id: newId,
      title: `新規クエスト ${newId}`,
      client: '村長',
      description: '依頼内容を入力してください。',
      condition: '達成条件を入力してください。',
      reward: '100G',
      kill_requirement: 0,
      kill_enemy_ids: [],
      kill_name: '',
      script: ['VOICE 村人 依頼を受注したか？', 'END']
    });
    quests.push(newQuest);
    selectQuest(quests.length - 1);
    markDirty();
    setStatus(`新規クエスト（ID: ${newId}）を追加しました。`, 'info');
  }

  function duplicateSelectedQuest() {
    if (selectedIndex < 0 || selectedIndex >= quests.length) return;
    const src = normalizeQuestFields(quests[selectedIndex]);
    const copy = normalizeQuestFields(JSON.parse(JSON.stringify(src)));
    copy.id = getNextQuestId();
    copy.title = `${src.title || 'クエスト'}（コピー）`;
    quests.splice(selectedIndex + 1, 0, copy);
    selectQuest(selectedIndex + 1);
    markDirty();
    setStatus(`クエストを複製しました（新ID: ${copy.id}）。`, 'info');
  }

  document.getElementById('btnAddQuest').addEventListener('click', addNewQuest);
  document.getElementById('btnMobAdd').addEventListener('click', addNewQuest);
  document.getElementById('btnDuplicateQuest').addEventListener('click', duplicateSelectedQuest);

  document.getElementById('btnDeleteQuest').addEventListener('click', () => {
    if (selectedIndex < 0 || selectedIndex >= quests.length) return;
    const target = quests[selectedIndex];
    if (!confirm(`「${target.title || '無題'}」（ID: ${target.id}）を削除しますか？`)) return;
    quests.splice(selectedIndex, 1);
    selectQuest(quests.length > 0 ? Math.min(selectedIndex, quests.length - 1) : -1);
    markDirty();
    setStatus('クエストを削除しました（保存ボタンで反映されます）。', 'warn');
  });

  function switchTab(mode) {
    if (mode === 'raw') {
      rawText.value = buildJsonString();
      formView.style.display = 'none';
      rawView.style.display = 'block';
      tabRaw.classList.add('active-tab');
      tabForm.classList.remove('active-tab');
      refreshValidationWarnings();
    } else {
      try {
        const parsed = JSON.parse(rawText.value);
        if (!parsed || !Array.isArray(parsed.quests)) {
          setStatus('JSONのルートに "quests" 配列が必要です。', 'err');
          return;
        }
        quests = parsed.quests.map(normalizeQuestFields);
        renderQuestList();
        selectQuest(quests.length > 0 ? Math.max(0, Math.min(selectedIndex, quests.length - 1)) : -1);
        formView.style.display = 'block';
        rawView.style.display = 'none';
        tabForm.classList.add('active-tab');
        tabRaw.classList.remove('active-tab');
        refreshValidationWarnings();
      } catch (e) {
        setStatus('JSON構文エラーのためフォームへ戻せません: ' + e.message, 'err');
      }
    }
  }

  tabForm.addEventListener('click', () => switchTab('form'));
  tabRaw.addEventListener('click', () => switchTab('raw'));

  document.getElementById('btnFormatRaw').addEventListener('click', () => {
    try {
      const parsed = JSON.parse(rawText.value);
      rawText.value = JSON.stringify(parsed, null, 2) + '\n';
      markDirty();
      setStatus('JSONを整形しました。', 'ok');
    } catch (e) {
      setStatus('整形できません（JSON構文エラー）: ' + e.message, 'err');
    }
  });

  function applyLoadedContent(rawJsonStr, metaHash, statusText, statusType = 'ok') {
    const parsed = JSON.parse(rawJsonStr);
    quests = Array.isArray(parsed.quests) ? parsed.quests.map(normalizeQuestFields) : [];
    serverHash = metaHash || '';
    dirty = false;
    conflictBox.classList.remove('show');
    renderQuestList();
    selectQuest(quests.length > 0 ? 0 : -1);
    if (rawView.style.display !== 'none') {
      rawText.value = buildJsonString();
    }
    refreshValidationWarnings();
    setStatus(statusText, statusType);
  }

  async function loadFromServer(force = false) {
    if (dirty && !force) {
      if (!confirm('未保存の変更があります。サーバーの内容を再読み込みして上書きしますか？')) {
        return;
      }
    }
    try {
      const res = await fetch(apiUrl(`api=load&_=${Date.now()}`));
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setStatus(data.error || '読み込みに失敗しました。', 'err');
        return;
      }

      let restoredFromLocal = false;
      if (!force) {
        try {
          const rawDraft = localStorage.getItem(DRAFT_KEY);
          if (rawDraft) {
            const draft = JSON.parse(rawDraft);
            const serverHasNewerChanges = draft.baseHash && data.meta && data.meta.hash && draft.baseHash !== data.meta.hash;
            if (draft.content && draft.content !== data.content && !serverHasNewerChanges) {
              if (confirm(`未保存の下書き（${draft.savedAt || '前回'}）があります。復元しますか？`)) {
                applyLoadedContent(draft.content, data.meta ? data.meta.hash : '', 'ローカル下書きを復元しました。', 'warn');
                dirty = true;
                restoredFromLocal = true;
              }
            }
          }
        } catch (e) {}
      }

      if (!restoredFromLocal) {
        applyLoadedContent(
          data.content,
          data.meta ? data.meta.hash : '',
          data.exists ? 'quest.json を読み込みました。' : 'quest.json が見つからないため初期テンプレートを表示しています。',
          data.exists ? 'ok' : 'warn'
        );
      }

      updatePresenceBadge(data.locks || []);
      if (!chatInitialized && Array.isArray(data.messages)) {
        chatInitialized = true;
        applyChatUpdates(data.messages, false);
      }
    } catch (e) {
      setStatus('通信エラー: ' + e.message, 'err');
    }
  }

  async function saveToServer(force = false, isAuto = false) {
    const contentToSave = getCurrentEditorJsonText();

    try {
      JSON.parse(contentToSave);
    } catch (e) {
      if (!isAuto) {
        setStatus('JSON構文エラーのため保存できません: ' + e.message, 'err');
      }
      return;
    }

    const warnings = refreshValidationWarnings();
    if (!isAuto && warnings.length > 0) {
      if (!confirm(`入力チェックの警告が ${warnings.length} 件あります。このまま保存しますか？`)) {
        return;
      }
    }

    try {
      const res = await fetch(apiUrl('api=save'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: contentToSave,
          backup: chkBackup.checked,
          force: force,
          is_auto: isAuto,
          base_hash: serverHash,
          client_id: clientId,
          user_name: (editorName.value.trim() || 'ゲスト').slice(0, 24)
        })
      });
      const data = await res.json();

      if (res.status === 409 && data.conflict) {
        conflictBox.classList.add('show');
        setStatus('更新競合が発生しました。上のバナーから対応を選択してください。', 'warn');
        return;
      }

      if (!res.ok || !data.ok) {
        if (!isAuto) setStatus(data.error || '保存に失敗しました。', 'err');
        return;
      }

      serverHash = data.meta ? data.meta.hash : serverHash;
      dirty = false;
      conflictBox.classList.remove('show');
      try { localStorage.removeItem(DRAFT_KEY); } catch (e) {}

      const prefix = isAuto ? '自動保存完了' : '保存完了';
      const bakNote = chkBackup.checked ? '（Git方式バックアップ記録済み）' : '';
      setStatus(`${prefix}（${data.saved_at}）${bakNote} → タイムラインに記録しました`, 'ok');

      if (timelineModal.classList.contains('open')) {
        openTimelineModal();
      }
    } catch (e) {
      if (!isAuto) setStatus('保存通信エラー: ' + e.message, 'err');
    }
  }

  document.getElementById('btnSave').addEventListener('click', () => saveToServer(false, false));
  document.getElementById('btnMobSave').addEventListener('click', () => saveToServer(false, false));
  document.getElementById('btnReload').addEventListener('click', () => loadFromServer(false));
  document.getElementById('btnLoadServerConflict').addEventListener('click', () => loadFromServer(true));
  document.getElementById('btnForceSaveConflict').addEventListener('click', () => saveToServer(true, false));

  setInterval(() => {
    if (chkAutoSave.checked && dirty) {
      saveToServer(false, true);
    }
  }, AUTOSAVE_MS);

  // ===== タイムライン表示 =====
  async function openTimelineModal() {
    timelineModal.classList.add('open');
    timelineListEl.innerHTML = '<div style="color:var(--muted);font-size:0.84rem;">タイムラインを読み込んでいます...</div>';
    try {
      const res = await fetch(apiUrl(`api=timeline_list&_=${Date.now()}`));
      const data = await res.json();
      if (!res.ok || !data.ok) {
        timelineListEl.innerHTML = `<div style="color:#fca5a5;">${escapeHtml(data.error || '読み込みに失敗しました。')}</div>`;
        return;
      }
      const events = Array.isArray(data.events) ? data.events : [];
      if (events.length === 0) {
        timelineListEl.innerHTML = '<div style="color:var(--muted);font-size:0.84rem;">タイムライン履歴はまだありません。</div>';
        return;
      }
      timelineListEl.innerHTML = events.map(ev => {
        const cat = ev.category === 'restore' ? 'restore' : 'save';
        const badgeLabel = cat === 'restore' ? '復元' : '保存';
        return `
          <div class="tl-item">
            <div>
              <span class="tl-badge ${cat}">${badgeLabel}</span>
              <span style="margin-left:8px;">${escapeHtml(ev.text || '')}</span>
            </div>
            <span class="tl-time">${escapeHtml(ev.time_str || '')}</span>
          </div>
        `;
      }).join('');
    } catch (e) {
      timelineListEl.innerHTML = `<div style="color:#fca5a5;">通信エラー: ${escapeHtml(e.message)}</div>`;
    }
  }

  document.getElementById('btnTimelineToggle').addEventListener('click', openTimelineModal);
  document.getElementById('btnMobTimeline').addEventListener('click', openTimelineModal);
  document.getElementById('btnRefreshTimeline').addEventListener('click', openTimelineModal);
  document.getElementById('btnCloseTimelineModal').addEventListener('click', () => timelineModal.classList.remove('open'));
  timelineModal.addEventListener('click', (e) => {
    if (e.target === timelineModal) timelineModal.classList.remove('open');
  });

  // ===== Git方式差分計算・変更前後各3行ハンク表示 =====
  function computeLineDiff(oldText, newText) {
    const a = String(oldText || '').replace(/\r\n/g, '\n').split('\n');
    const b = String(newText || '').replace(/\r\n/g, '\n').split('\n');
    const m = a.length;
    const n = b.length;

    if (m * n > 160000) {
      const nextPosB = new Map();
      for (let idx = 0; idx < n; idx++) {
        if (!nextPosB.has(b[idx])) nextPosB.set(b[idx], []);
        nextPosB.get(b[idx]).push(idx);
      }
      const ptrB = new Map();

      const ops = [];
      let i = 0;
      let j = 0;
      let oldLineNo = 1;
      let newLineNo = 1;

      while (i < m && j < n) {
        if (a[i] === b[j]) {
          ops.push({ type: 'ctx', text: '  ' + a[i], oldLine: oldLineNo++, newLine: newLineNo++ });
          i++;
          j++;
          continue;
        }

        const candidates = nextPosB.get(a[i]) || [];
        const p = ptrB.get(a[i]) || 0;
        let matchJ = -1;
        for (let k = p; k < candidates.length; k++) {
          if (candidates[k] >= j) {
            matchJ = candidates[k];
            ptrB.set(a[i], k + 1);
            break;
          }
        }

        if (matchJ !== -1 && (matchJ - j) <= 25) {
          while (j < matchJ) {
            ops.push({ type: 'add', text: '+ ' + b[j], oldLine: null, newLine: newLineNo++ });
            j++;
          }
        } else {
          ops.push({ type: 'del', text: '- ' + a[i], oldLine: oldLineNo++, newLine: null });
          i++;
        }
      }

      while (i < m) {
        ops.push({ type: 'del', text: '- ' + a[i], oldLine: oldLineNo++, newLine: null });
        i++;
      }
      while (j < n) {
        ops.push({ type: 'add', text: '+ ' + b[j], oldLine: null, newLine: newLineNo++ });
        j++;
      }
      return ops;
    }

    const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (a[i] === b[j]) {
          dp[i][j] = dp[i + 1][j + 1] + 1;
        } else {
          dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
      }
    }

    const ops = [];
    let i = 0;
    let j = 0;
    let oldLineNo = 1;
    let newLineNo = 1;

    while (i < m || j < n) {
      if (i < m && j < n && a[i] === b[j]) {
        ops.push({ type: 'ctx', text: '  ' + a[i], oldLine: oldLineNo++, newLine: newLineNo++ });
        i++;
        j++;
      } else if (j < n && (i === m || dp[i][j + 1] > dp[i + 1][j])) {
        ops.push({ type: 'add', text: '+ ' + b[j], oldLine: null, newLine: newLineNo++ });
        j++;
      } else if (i < m) {
        ops.push({ type: 'del', text: '- ' + a[i], oldLine: oldLineNo++, newLine: null });
        i++;
      }
    }
    return ops;
  }

  function buildCompactDiffItems(ops, contextLines = 3) {
    const changeIndices = [];
    ops.forEach((op, idx) => {
      if (op.type === 'add' || op.type === 'del') {
        changeIndices.push(idx);
      }
    });

    if (changeIndices.length === 0) {
      return { hasDiff: false, items: [] };
    }

    const ranges = [];
    for (const cIdx of changeIndices) {
      const start = Math.max(0, cIdx - contextLines);
      const end = Math.min(ops.length - 1, cIdx + contextLines);
      if (ranges.length === 0) {
        ranges.push([start, end]);
      } else {
        const prev = ranges[ranges.length - 1];
        if (start <= prev[1] + 1) {
          prev[1] = Math.max(prev[1], end);
        } else {
          ranges.push([start, end]);
        }
      }
    }

    const items = [];
    let cursor = 0;

    ranges.forEach(([start, end], hIdx) => {
      if (start > cursor) {
        const skippedOps = ops.slice(cursor, start);
        items.push({
          type: 'skip',
          id: `skip_${hIdx}_${cursor}_${start}`,
          count: skippedOps.length,
          ops: skippedOps
        });
      }

      const hunkOps = ops.slice(start, end + 1);
      let aStart = null;
      let aCount = 0;
      let bStart = null;
      let bCount = 0;

      for (const o of hunkOps) {
        if (o.oldLine !== null) {
          if (aStart === null) aStart = o.oldLine;
          aCount++;
        }
        if (o.newLine !== null) {
          if (bStart === null) bStart = o.newLine;
          bCount++;
        }
      }

      if (aStart === null) aStart = 0;
      if (bStart === null) bStart = 0;

      items.push({
        type: 'hunk',
        header: `@@ -${aStart},${aCount} +${bStart},${bCount} @@`,
        ops: hunkOps
      });

      cursor = end + 1;
    });

    if (cursor < ops.length) {
      const trailingOps = ops.slice(cursor);
      items.push({
        type: 'skip',
        id: `skip_tail_${cursor}_${ops.length}`,
        count: trailingOps.length,
        ops: trailingOps
      });
    }

    return { hasDiff: true, items };
  }

  function renderDiffViewer(ops) {
    const addCount = ops.filter(o => o.type === 'add').length;
    const delCount = ops.filter(o => o.type === 'del').length;
    diffLegendText.innerHTML =
      `<code>-</code>（赤）: 現在の編集内容で消えた行（<span class="diff-minus">-${delCount}</span>） / ` +
      `<code>+</code>（緑）: 現在の編集内容で増えた行（<span class="diff-plus">+${addCount}</span>） / 変更前後各3行表示`;

    const { hasDiff, items } = buildCompactDiffItems(ops, 3);
    if (!hasDiff) {
      diffViewer.innerHTML = '<div class="diff-line ctx">  現在の編集内容と同一です（差分なし）。</div>';
      return;
    }

    const htmlParts = [];
    for (const item of items) {
      if (item.type === 'skip') {
        htmlParts.push(`
          <div class="diff-skip-row" id="${escapeHtml(item.id)}">
            <button type="button" class="diff-skip-btn" data-expand-id="${escapeHtml(item.id)}">
              ? 変更のない ${item.count} 行を省略中（クリックで展開） ?
            </button>
          </div>
        `);
      } else if (item.type === 'hunk') {
        htmlParts.push(`<div class="diff-hunk">${escapeHtml(item.header)}</div>`);
        for (const o of item.ops) {
          htmlParts.push(`<div class="diff-line ${o.type}">${escapeHtml(o.text)}</div>`);
        }
      }
    }

    diffViewer.innerHTML = htmlParts.join('');

    const skipMap = new Map(items.filter(it => it.type === 'skip').map(it => [it.id, it.ops]));
    diffViewer.querySelectorAll('button[data-expand-id]').forEach(btn => {
      btn.addEventListener('click', () => {
        const skipId = btn.dataset.expandId;
        const rowEl = document.getElementById(skipId);
        const hiddenOps = skipMap.get(skipId) || [];
        if (!rowEl) return;
        const expandedHtml = hiddenOps
          .map(o => `<div class="diff-line ${o.type}">${escapeHtml(o.text)}</div>`)
          .join('');
        rowEl.outerHTML = expandedHtml;
      });
    });
  }

  function renderInspector(record) {
    if (!record) {
      backupInspector.classList.remove('open');
      return;
    }
    activeBackupRecord = record;
    backupInspector.classList.add('open');

    const shortHash = String(record.hash || '').slice(0, 7) || '-------';
    inspectorTitle.textContent = `コミット ${shortHash}（${record.saved_at || ''} / ${record.user_name || 'ゲスト'}）`;

    const currentText = getCurrentEditorJsonText();
    const bakContent = String(record.content || '');

    const ops = computeLineDiff(bakContent, currentText);
    renderDiffViewer(ops);

    let bakQuests = [];
    let curQuests = [];
    try {
      const pBak = JSON.parse(bakContent);
      if (pBak && Array.isArray(pBak.quests)) bakQuests = pBak.quests;
    } catch (e) {}
    try {
      const pCur = JSON.parse(currentText);
      if (pCur && Array.isArray(pCur.quests)) curQuests = pCur.quests;
    } catch (e) {}

    const curMap = new Map();
    curQuests.forEach(q => curMap.set(Number(q.id ?? 0), JSON.stringify(q)));

    if (bakQuests.length === 0) {
      partialQuestList.innerHTML = '<div style="color:var(--muted);font-size:0.8rem;">このバックアップにクエストが含まれていません。</div>';
    } else {
      partialQuestList.innerHTML = bakQuests.map(q => {
        const qid = Number(q.id ?? 0);
        const qJson = JSON.stringify(q);
        let badgeHtml = '<span class="q-status-badge q-status-new">新規追加</span>';
        let isChanged = true;
        if (curMap.has(qid)) {
          if (curMap.get(qid) === qJson) {
            badgeHtml = '<span class="q-status-badge q-status-same">変化なし</span>';
            isChanged = false;
          } else {
            badgeHtml = '<span class="q-status-badge q-status-changed">内容差異あり</span>';
            isChanged = true;
          }
        }
        return `
          <label class="partial-item">
            <span style="display:flex;align-items:center;gap:8px;min-width:0;">
              <input type="checkbox" class="partial-q-check" data-qid="${qid}" data-changed="${isChanged ? '1' : '0'}" ${isChanged ? 'checked' : ''}>
              <span><strong>ID:${qid}</strong> ${escapeHtml(q.title || '（無題）')}</span>
            </span>
            ${badgeHtml}
          </label>
        `;
      }).join('');
    }

    backupPreviewCode.textContent = bakContent;
    setInspectorTab(activeInspectorTab);
  }

  function setInspectorTab(tab) {
    activeInspectorTab = tab;
    document.getElementById('btnInspectDiff').classList.toggle('active-tab', tab === 'diff');
    document.getElementById('btnInspectPartial').classList.toggle('active-tab', tab === 'partial');
    document.getElementById('btnInspectRaw').classList.toggle('active-tab', tab === 'raw');

    document.getElementById('inspectorDiffPane').style.display = tab === 'diff' ? 'block' : 'none';
    document.getElementById('inspectorPartialPane').style.display = tab === 'partial' ? 'block' : 'none';
    document.getElementById('inspectorRawPane').style.display = tab === 'raw' ? 'block' : 'none';
  }

  document.getElementById('btnInspectDiff').addEventListener('click', () => setInspectorTab('diff'));
  document.getElementById('btnInspectPartial').addEventListener('click', () => setInspectorTab('partial'));
  document.getElementById('btnInspectRaw').addEventListener('click', () => setInspectorTab('raw'));

  document.getElementById('btnSelectChangedQuests').addEventListener('click', () => {
    partialQuestList.querySelectorAll('.partial-q-check').forEach(chk => {
      chk.checked = (chk.dataset.changed === '1');
    });
  });

  async function executeRestore(mode, questIds = []) {
    if (!activeBackupRecord) return;
    const label = mode === 'full'
      ? `バックアップ（${activeBackupRecord.saved_at}）の内容で quest.json をフル復元しますか？（現在の内容は自動退避されます）`
      : `選択したクエスト（ID: ${questIds.join(', ')}）を一部復元しますか？（現在の内容は自動退避されます）`;
    if (!confirm(label)) return;

    try {
      const res = await fetch(apiUrl('api=restore'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          backup_id: activeBackupRecord.id,
          mode: mode,
          quest_ids: questIds,
          client_id: clientId,
          user_name: (editorName.value.trim() || 'ゲスト').slice(0, 24)
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setStatus(data.error || '復元に失敗しました。', 'err');
        return;
      }

      applyLoadedContent(
        data.content,
        data.meta ? data.meta.hash : '',
        mode === 'full'
          ? `フル復元を完了しました（${data.saved_at}） → タイムラインに記録しました`
          : `一部復元（ID: ${questIds.join(', ')}）を完了しました（${data.saved_at}） → タイムラインに記録しました`,
        'ok'
      );
      backupModal.classList.remove('open');
      try { localStorage.removeItem(DRAFT_KEY); } catch (e) {}
    } catch (e) {
      setStatus('復元通信エラー: ' + e.message, 'err');
    }
  }

  document.getElementById('btnRestoreFull').addEventListener('click', () => executeRestore('full'));
  document.getElementById('btnRestoreSelectedQuests').addEventListener('click', () => {
    const ids = Array.from(partialQuestList.querySelectorAll('.partial-q-check:checked'))
      .map(el => Number(el.dataset.qid))
      .filter(n => !Number.isNaN(n));
    if (ids.length === 0) {
      alert('復元するクエストを1件以上選択してください。');
      return;
    }
    executeRestore('partial', ids);
  });

  function renderBackupTable() {
    const selectedUser = backupUserFilter.value;
    const filtered = selectedUser
      ? loadedBackupRecords.filter(r => (r.user_name || 'ゲスト') === selectedUser)
      : loadedBackupRecords;

    backupSummaryText.textContent = `表示中: ${filtered.length}件 / 全${loadedBackupRecords.length}件`;

    if (filtered.length === 0) {
      backupTableBody.innerHTML = '<tr><td colspan="5" style="color:var(--muted);">該当するバックアップ履歴がありません。</td></tr>';
      return;
    }

    backupTableBody.innerHTML = filtered.map((rec) => {
      const shortHash = String(rec.hash || '').slice(0, 7) || '-------';
      const parentShort = String(rec.parent_hash || '').slice(0, 7);
      const prevAdd = Number(rec.diff_stats?.added ?? 0);
      const prevDel = Number(rec.diff_stats?.removed ?? 0);
      const curAdd  = Number(rec.diff_vs_current?.added ?? 0);
      const curDel  = Number(rec.diff_vs_current?.removed ?? 0);

      return `
        <tr>
          <td>${escapeHtml(rec.saved_at || '')}</td>
          <td><strong>${escapeHtml(rec.user_name || 'ゲスト')}</strong></td>
          <td>
            <span class="hash-badge">${escapeHtml(shortHash)}</span>
            ${parentShort ? `<div style="font-size:0.7rem;color:var(--muted);margin-top:2px;">← ${escapeHtml(parentShort)}</div>` : ''}
          </td>
          <td>
            <div style="font-size:0.74rem;color:var(--muted);">前比: <span class="diff-plus">+${prevAdd}</span> <span class="diff-minus">-${prevDel}</span></div>
            <div style="font-size:0.74rem;color:var(--muted);">現比: <span class="diff-plus">+${curAdd}</span> <span class="diff-minus">-${curDel}</span></div>
          </td>
          <td>
            <button type="button" class="sm primary" data-inspect-id="${escapeHtml(rec.id)}">差分・復元を開く</button>
          </td>
        </tr>
      `;
    }).join('');

    backupTableBody.querySelectorAll('button[data-inspect-id]').forEach(btn => {
      btn.addEventListener('click', () => {
        const found = loadedBackupRecords.find(r => String(r.id) === String(btn.dataset.inspectId));
        if (found) renderInspector(found);
      });
    });
  }

  async function openBackupModal() {
    backupModal.classList.add('open');
    backupTableBody.innerHTML = '<tr><td colspan="5" style="color:var(--muted);">履歴を読み込んでいます...</td></tr>';
    try {
      const res = await fetch(apiUrl(`api=backups&_=${Date.now()}`));
      const data = await res.json();
      if (!res.ok || !data.ok) {
        backupTableBody.innerHTML = `<tr><td colspan="5" style="color:#fca5a5;">${escapeHtml(data.error || '読み込み失敗')}</td></tr>`;
        return;
      }

      loadedBackupRecords = Array.isArray(data.backups) ? data.backups : [];
      const prevFilter = backupUserFilter.value;
      const users = Object.keys(data.users || {}).sort();
      backupUserFilter.innerHTML = '<option value="">すべてのユーザー</option>' +
        users.map(u => `<option value="${escapeHtml(u)}">${escapeHtml(u)} (${data.users[u]}件)</option>`).join('');
      if (prevFilter && users.includes(prevFilter)) {
        backupUserFilter.value = prevFilter;
      }

      renderBackupTable();
      if (loadedBackupRecords.length > 0) {
        renderInspector(loadedBackupRecords[0]);
      } else {
        renderInspector(null);
      }
    } catch (e) {
      backupTableBody.innerHTML = `<tr><td colspan="5" style="color:#fca5a5;">通信エラー: ${escapeHtml(e.message)}</td></tr>`;
    }
  }

  document.getElementById('btnBackupHistory').addEventListener('click', openBackupModal);
  document.getElementById('btnMobHistory').addEventListener('click', openBackupModal);
  document.getElementById('btnCloseBackupModal').addEventListener('click', () => backupModal.classList.remove('open'));
  document.getElementById('btnRefreshBackups').addEventListener('click', openBackupModal);
  backupUserFilter.addEventListener('change', renderBackupTable);
  backupModal.addEventListener('click', (e) => {
    if (e.target === backupModal) backupModal.classList.remove('open');
  });

  // ===== チャット（編集・削除対応） & 在席確認 =====
  function updateUnreadBadges() {
    const text = unreadChatCount > 99 ? '99+' : String(unreadChatCount);
    const shouldShow = unreadChatCount > 0 && !chatDrawer.classList.contains('open');
    [chatUnreadHeader, chatUnreadMobile].forEach(el => {
      if (!el) return;
      el.textContent = text;
      el.classList.toggle('show', shouldShow);
    });
  }

  function renderChatList() {
    const visibleMsgs = chatMessages.filter(m => m && m.type !== 'system');
    if (visibleMsgs.length === 0) {
      chatMessagesEl.innerHTML = '<div style="color:var(--muted);font-size:0.8rem;text-align:center;margin-top:20px;">メッセージはまだありません</div>';
      return;
    }

    const wasNearBottom = (chatMessagesEl.scrollHeight - chatMessagesEl.scrollTop - chatMessagesEl.clientHeight) < 70;
    chatMessagesEl.innerHTML = visibleMsgs.map(m => {
      const isMine = !!(m.client_id && m.client_id === clientId);
      const isDeleted = !!m.deleted;
      const isEditing = !isDeleted && editingMessageId === m.id;
      const qBadge = (m.quest_id !== null && m.quest_id !== undefined && m.quest_id !== '')
        ? `<span class="chat-qbadge">ID:${escapeHtml(m.quest_id)}</span>`
        : '';
      const editedTag = (!isDeleted && m.edited_at)
        ? `<span class="chat-edited-tag">（編集済み ${escapeHtml(m.edited_at)}）</span>`
        : '';

      let bodyHtml = '';
      if (isDeleted) {
        bodyHtml = `<div class="chat-bubble deleted">このメッセージは削除されました</div>`;
      } else if (isEditing) {
        bodyHtml = `
          <div class="chat-edit-box">
            <textarea id="editChatTextarea_${escapeHtml(m.id)}">${escapeHtml(m.text || '')}</textarea>
            <div class="chat-edit-btns">
              <button type="button" class="sm" data-cancel-edit="${escapeHtml(m.id)}">キャンセル</button>
              <button type="button" class="sm primary" data-save-edit="${escapeHtml(m.id)}">更新</button>
            </div>
          </div>
        `;
      } else {
        bodyHtml = `<div class="chat-bubble">${escapeHtml(m.text || '')}</div>`;
      }

      const actionsHtml = (!isDeleted && !isEditing)
        ? `
          <div class="chat-msg-actions">
            <button type="button" class="chat-link-btn" data-edit-msg="${escapeHtml(m.id)}">編集</button>
            <button type="button" class="chat-link-btn del" data-del-msg="${escapeHtml(m.id)}">削除</button>
          </div>
        `
        : '';

      return `
        <div class="chat-msg ${isMine ? 'mine' : ''}">
          <div class="chat-meta">${qBadge}<span>${escapeHtml(m.user_name || 'ゲスト')}</span><span>${escapeHtml(m.sent_at || '')}</span>${editedTag}</div>
          ${bodyHtml}
          ${actionsHtml}
        </div>
      `;
    }).join('');

    chatMessagesEl.querySelectorAll('button[data-edit-msg]').forEach(btn => {
      btn.addEventListener('click', () => {
        editingMessageId = btn.dataset.editMsg;
        renderChatList();
        const ta = document.getElementById('editChatTextarea_' + editingMessageId);
        if (ta) {
          ta.focus();
          ta.setSelectionRange(ta.value.length, ta.value.length);
        }
      });
    });

    chatMessagesEl.querySelectorAll('button[data-cancel-edit]').forEach(btn => {
      btn.addEventListener('click', () => {
        editingMessageId = null;
        renderChatList();
      });
    });

    chatMessagesEl.querySelectorAll('button[data-save-edit]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const msgId = btn.dataset.saveEdit;
        const ta = document.getElementById('editChatTextarea_' + msgId);
        const newText = ta ? ta.value.trim() : '';
        if (!newText) {
          alert('空のメッセージにはできません。削除を使うか文字を入力してください。');
          return;
        }
        try {
          const res = await fetch(apiUrl('api=chat_edit'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: msgId,
              text: newText,
              client_id: clientId
            })
          });
          const data = await res.json();
          if (res.ok && data.ok && data.message) {
            editingMessageId = null;
            applyChatUpdates([data.message], false);
          } else {
            setStatus(data.error || 'メッセージの編集に失敗しました。', 'err');
          }
        } catch (e) {
          setStatus('編集通信エラー: ' + e.message, 'err');
        }
      });
    });

    chatMessagesEl.querySelectorAll('button[data-del-msg]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const msgId = btn.dataset.delMsg;
        if (!confirm('このチャットメッセージを削除しますか？')) return;
        try {
          const res = await fetch(apiUrl('api=chat_delete'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: msgId,
              client_id: clientId
            })
          });
          const data = await res.json();
          if (res.ok && data.ok && data.message) {
            if (editingMessageId === msgId) editingMessageId = null;
            applyChatUpdates([data.message], false);
          } else {
            setStatus(data.error || 'メッセージの削除に失敗しました。', 'err');
          }
        } catch (e) {
          setStatus('削除通信エラー: ' + e.message, 'err');
        }
      });
    });

    if (wasNearBottom || chatDrawer.classList.contains('open')) {
      chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
    }
  }

  function applyChatUpdates(items, countAsUnread = true) {
    if (!Array.isArray(items) || items.length === 0) return;

    let changed = false;
    let newlyArrivedCount = 0;

    for (const m of items) {
      if (!m || m.type === 'system') continue;
      const seq = Number(m.seq || 0);
      if (seq > lastChatSeq) {
        lastChatSeq = seq;
      }
      const idx = chatMessages.findIndex(existing => String(existing.id) === String(m.id));
      if (idx >= 0) {
        chatMessages[idx] = m;
        changed = true;
      } else {
        chatMessages.push(m);
        changed = true;
        if (countAsUnread && !chatDrawer.classList.contains('open') && m.client_id !== clientId && !m.deleted) {
          newlyArrivedCount++;
        }
      }
    }

    if (!changed) return;

    if (newlyArrivedCount > 0) {
      unreadChatCount += newlyArrivedCount;
      updateUnreadBadges();
    }

    if (!editingMessageId) {
      renderChatList();
    }
  }

  function toggleChatDrawer(forceOpen = null) {
    const nextOpen = (forceOpen !== null) ? forceOpen : !chatDrawer.classList.contains('open');
    chatDrawer.classList.toggle('open', nextOpen);
    if (nextOpen) {
      unreadChatCount = 0;
      updateUnreadBadges();
      renderChatList();
      chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
      setTimeout(() => chatInput.focus(), 50);
    }
  }

  document.getElementById('btnChatToggle').addEventListener('click', () => toggleChatDrawer());
  document.getElementById('btnMobChat').addEventListener('click', () => toggleChatDrawer());
  document.getElementById('btnCloseChat').addEventListener('click', () => toggleChatDrawer(false));

  async function sendChatMessage() {
    const text = chatInput.value.trim();
    if (!text) return;

    let questId = null;
    if (chkChatAttachQuestId.checked && selectedIndex >= 0 && quests[selectedIndex]) {
      questId = Number(quests[selectedIndex].id ?? 0);
    }

    chatInput.value = '';
    chatInput.style.height = '38px';

    try {
      const res = await fetch(apiUrl('api=chat_send'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: clientId,
          user_name: (editorName.value.trim() || 'ゲスト').slice(0, 24),
          text: text,
          quest_id: questId
        })
      });
      const data = await res.json();
      if (res.ok && data.ok && data.message) {
        applyChatUpdates([data.message], false);
        chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
      } else {
        setStatus(data.error || 'チャット送信に失敗しました。', 'err');
      }
    } catch (e) {
      setStatus('チャット送信通信エラー: ' + e.message, 'err');
    }
  }

  document.getElementById('btnSendChat').addEventListener('click', sendChatMessage);
  chatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendChatMessage();
    }
  });

  function updatePresenceBadge(locks) {
    const others = (Array.isArray(locks) ? locks : []).filter(l => l.client_id && l.client_id !== clientId);
    if (others.length === 0) {
      presenceBadge.textContent = '編集中: あなたのみ';
      presenceBadge.classList.remove('warn');
      chatOnlineBar.textContent = `オンライン: ${editorName.value.trim() || 'ゲスト'}（あなたのみ）`;
    } else {
      const names = others.map(l => l.user_name || 'ゲスト');
      presenceBadge.textContent = `同時編集中 (${others.length + 1}人): ${names.join(', ')}`;
      presenceBadge.classList.add('warn');
      chatOnlineBar.textContent = `オンライン (${others.length + 1}人): ${editorName.value.trim() || 'ゲスト'}, ${names.join(', ')}`;
    }
  }

  async function sendPresence() {
    try {
      const res = await fetch(apiUrl('api=presence'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: clientId,
          user_name: (editorName.value.trim() || 'ゲスト').slice(0, 24),
          after_seq: lastChatSeq
        })
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        updatePresenceBadge(data.locks || []);
        if (Array.isArray(data.messages) && data.messages.length > 0) {
          applyChatUpdates(data.messages, true);
        }
        if (!dirty && data.meta && data.meta.hash && serverHash && data.meta.hash !== serverHash) {
          setStatus('サーバー上の quest.json が更新されています。「再読込」で最新を取得できます。', 'warn');
        }
      }
    } catch (e) {}
  }

  setInterval(sendPresence, PRESENCE_MS);
  setInterval(async () => {
    try {
      const res = await fetch(apiUrl(`api=chat_list&after=${lastChatSeq}&_=${Date.now()}`));
      const data = await res.json();
      if (res.ok && data.ok && Array.isArray(data.messages) && data.messages.length > 0) {
        applyChatUpdates(data.messages, true);
      }
    } catch (e) {}
  }, CHAT_POLL_MS);

  window.addEventListener('pagehide', () => {
    try {
      navigator.sendBeacon(apiUrl('api=leave'), JSON.stringify({ client_id: clientId }));
    } catch (e) {}
  });

  function openLecture() { lectureModal.classList.add('open'); }
  document.getElementById('btnLecture').addEventListener('click', openLecture);
  document.getElementById('btnCloseLecture').addEventListener('click', () => lectureModal.classList.remove('open'));
  lectureModal.addEventListener('click', (e) => {
    if (e.target === lectureModal) lectureModal.classList.remove('open');
  });

  document.querySelectorAll('[data-ltab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.ltab;
      document.querySelectorAll('[data-ltab]').forEach(b => b.classList.remove('active-tab'));
      btn.classList.add('active-tab');
      ['grammarTab', 'varsTab', 'allCmdTab', 'sampleTab'].forEach(id => {
        document.getElementById(id).style.display = (id === targetId) ? 'block' : 'none';
      });
    });
  });

  document.getElementById('btnInsertSampleKill').addEventListener('click', () => {
    applySampleScript([
      'IF_STATE 0',
      '  SHOW_INFO',
      '  ASK_ACCEPT',
      '  IF_ACCEPTED',
      '    VOICE_PARTS 村人 {NAME}、 | 依頼を引き受けてくれたか！',
      '    GIVE_ITEM 1 1',
      '  ELSE',
      '    VOICE 村人 また気が向いたら声をかけてくれ。',
      '  ENDIF',
      'ENDIF',
      'IF_STATE 1',
      '  IF_KILL_REQUIRED',
      '    VOICE 村人 よくやった！討伐目標を達成したぞ。',
      '    ADD_MONEY 200',
      '    ADD_EXP 80',
      '    SET_STATE 2',
      '  ELSE',
      '    VOICE_PARTS 村人 現在の討伐数は | {KILL}/{KILL_REQUIRED} | 体だ。あと {REMAINING_KILLS} 体倒そう！',
      '  ENDIF',
      'ENDIF',
      'IF_STATE 2',
      '  VOICE 村人 この依頼はすでに完了しているぞ。',
      'ENDIF',
      'END'
    ]);
  });

  document.getElementById('btnInsertSampleItem').addEventListener('click', () => {
    applySampleScript([
      'IF_STATE 0',
      '  SHOW_INFO',
      '  ASK_ACCEPT 薬草を3個集めてきてくれ！|いつでも声をかけてくれ。',
      'ENDIF',
      'IF_STATE 1',
      '  IF_ITEM 1 >= 3',
      '    GIVE_ITEM 1 -3',
      '    ADD_MONEY 150',
      '    HEAL_FULL',
      '    SET_STATE 2',
      '    ECHO 薬草3個を確認した！報酬と全回復を贈ろう。',
      '  ELSE',
      '    ECHO 薬草がまだ足りないぞ（現在 {ITEM:1} 個 / 必要 3個）。',
      '  ENDIF',
      'ENDIF',
      'END'
    ]);
  });

  document.getElementById('btnInsertSampleBattle').addEventListener('click', () => {
    applySampleScript([
      'IF_STATE 0',
      '  SHOW_INFO',
      '  ASK_ACCEPT 腕試しを受けてみるか？|無理はしなくていいぞ。',
      'ENDIF',
      'IF_STATE 1',
      '  BATTLE 5',
      '  IF_RESULT == 1',
      '    GIVE_WEAPON 3',
      '    ADD_EXP 120',
      '    SET_STATE 2',
      '    ECHO 見事な勝利だ！特別な武器を授けよう。',
      '  ELSE',
      '    ECHO 今回は力及ばずか。体勢を立て直してまた挑戦してくれ！',
      '  ENDIF',
      'ENDIF',
      'END'
    ]);
  });

  document.getElementById('btnInsertSampleStory').addEventListener('click', () => {
    applySampleScript([
      'IF_SP 1 == 0',
      '  ECHO まだ街の門が開いていないようだ。',
      '  END',
      'ENDIF',
      'IF_STATE 0',
      '  SHOW_INFO',
      '  ASK_ACCEPT 次の章の調査に向かうか？|準備ができたら話しかけてくれ。',
      'ENDIF',
      'IF_STATE 1',
      '  SET_SP 1 2',
      '  SET_STATE 2',
      '  ECHO 調査完了！ストーリー進行を更新したぞ。',
      'ENDIF',
      'END'
    ]);
  });

  if (window.innerWidth <= 900) {
    setQuestListCollapsed(true);
  }
  loadFromServer(false).then(() => sendPresence());
})();