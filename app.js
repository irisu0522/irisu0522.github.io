// ==========================================
// app.js : UIとアプリのメインロジック（段階認証・お知らせポップアップ・エマージェンシー範囲編集対応）
// ==========================================

function showMessage(msg) {
    document.getElementById('custom-alert-msg').innerText = msg;
    document.getElementById('custom-alert').style.display = 'flex';
}

function parseLocalDate(dateStr) {
    if (!dateStr || dateStr === "00年00月00日" || dateStr === "0") return new Date(2000, 0, 1);
    const s = String(dateStr).trim();
    const parts = s.split(/[-/]/);
    if (parts.length >= 3) return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    const d = new Date(s);
    return isNaN(d.getTime()) ? new Date(2000, 0, 1) : d;
}

function escapeUiHtml(str) {
    return String(str || '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

// 全体の状態管理
const State = {
    allData: [], currentFilteredData: [], targetsData: [], currentTargetFilteredData: [],
    accessAreasData: [], accessAuthorFilter: 'ALL',
    myLogsData: [], myLogAuthorFilter: 'ALL', myLogLevelFilter: 'ALL',
    areaMapping: {}, appMode: 'view', searchTab: 'water', isTracking: false,
    currentLocationMarker: null, pendingMode: null,
    aidBasesData: [], aidBaseCatFilter: 'ALL', aidBaseJuriFilter: null, // ★追加：受援拠点（県全域）
    // ★追加：認証＆ポータル設定
    authCode: "", authRole: "", authExpire: "", authMemo: "",
    authRequired: false, noticeId: "", noticeText: ""
};

// ==========================================
// お知らせポップアップ（「今後このお知らせを表示しない」＋再表示ボタン）
// ==========================================
const NOTICE_DISMISSED_KEY = "suiri_dismissed_notice_id_v1";

window.applyPortalConfig = function(cfg) {
    if (!cfg) return;
    State.authRequired = Boolean(cfg.authRequired);
    State.noticeId = String(cfg.noticeId || "").trim();
    State.noticeText = String(cfg.noticeText || "").trim();
    updatePortalNoticeButtons();
};

function isNoticeDismissed(noticeId) {
    if (!noticeId) return false;
    try {
        return localStorage.getItem(NOTICE_DISMISSED_KEY) === noticeId;
    } catch (e) {
        return false;
    }
}

function updatePortalNoticeButtons() {
    const hasNotice = Boolean(State.noticeText);
    const isGuest = (State.authRole === 'guest');

    // TOP画面左上の「📢 お知らせ」再表示ボタン
    const modeOv = document.getElementById('mode-overlay');
    if (modeOv && !isGuest) {
        let topBtn = document.getElementById('portal-notice-btn');
        if (!topBtn) {
            topBtn = document.createElement('button');
            topBtn.id = 'portal-notice-btn';
            topBtn.type = 'button';
            topBtn.innerText = '📢 お知らせ';
            topBtn.onclick = () => openPortalNoticeModal(false);
            topBtn.style.cssText = 'display:none; position:fixed; top:12px; left:12px; z-index:10002; background:rgba(245,158,11,0.95); color:#fff; border:1px solid rgba(255,255,255,0.55); border-radius:20px; padding:7px 12px; font-size:12px; font-weight:bold; cursor:pointer; box-shadow:0 2px 6px rgba(0,0,0,0.25);';
            modeOv.appendChild(topBtn);
        }
        topBtn.style.display = hasNotice ? 'inline-block' : 'none';
    }

    // ログイン画面内の「📢 お知らせを確認」リンク
    const loginNoticeBtn = document.getElementById('portal-auth-notice-btn');
    if (loginNoticeBtn) {
        loginNoticeBtn.style.display = hasNotice ? 'inline-block' : 'none';
    }
}

function maybeAutoShowPortalNotice() {
    if (State.authRole === 'guest') return;
    if (!State.noticeId || !State.noticeText) return;
    if (isNoticeDismissed(State.noticeId)) return;
    openPortalNoticeModal(true);
}

window.openPortalNoticeModal = function(isAuto) {
    if (!State.noticeText) return;

    let modal = document.getElementById('portal-notice-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'portal-notice-modal';
        modal.style.cssText = 'display:none; position:fixed; inset:0; z-index:1000001; background:rgba(15,23,42,0.72); align-items:center; justify-content:center; padding:16px; box-sizing:border-box;';
        modal.innerHTML = `
            <div style="background:#fff; width:100%; max-width:380px; max-height:85vh; overflow-y:auto; border-radius:14px; padding:20px 18px; box-shadow:0 12px 32px rgba(0,0,0,0.4); box-sizing:border-box;">
                <div style="display:flex; align-items:center; justify-content:center; gap:6px; font-size:17px; font-weight:bold; color:#0f172a; margin-bottom:12px;">
                    <span>📢</span><span>お知らせ・更新情報</span>
                </div>
                <div id="portal-notice-body" style="background:#f8fafc; border:1px solid #e2e8f0; border-left:4px solid #f59e0b; border-radius:8px; padding:12px; font-size:13.5px; color:#1e293b; line-height:1.65; margin-bottom:14px; word-break:break-word;"></div>
                <label id="portal-notice-cb-wrap" style="display:flex; align-items:center; gap:10px; padding:10px 8px; margin-bottom:12px; background:#fffbeb; border:1px solid #fde68a; border-radius:8px; font-size:13px; color:#78350f; font-weight:bold; cursor:pointer;">
                    <input type="checkbox" id="portal-notice-dont-show" style="width:18px; height:18px; accent-color:#d97706; flex-shrink:0;">
                    <span>今後このお知らせを表示しない</span>
                </label>
                <button type="button" onclick="closePortalNoticeModal()" style="width:100%; padding:13px; background:#2563eb; color:#fff; border:none; border-radius:10px; font-size:15px; font-weight:bold; cursor:pointer;">閉じる</button>
            </div>
        `;
        document.body.appendChild(modal);
    }

    document.getElementById('portal-notice-body').innerHTML = escapeUiHtml(State.noticeText).replace(/\r?\n/g, '<br>');

    const cbWrap = document.getElementById('portal-notice-cb-wrap');
    const cb = document.getElementById('portal-notice-dont-show');
    if (State.noticeId) {
        cbWrap.style.display = 'flex';
        // 自動表示時は未チェック、手動再表示時は現在の記憶状態を反映
        cb.checked = isAuto ? false : isNoticeDismissed(State.noticeId);
    } else {
        cbWrap.style.display = 'none';
        cb.checked = false;
    }

    modal.style.display = 'flex';
};

window.closePortalNoticeModal = function() {
    const modal = document.getElementById('portal-notice-modal');
    const cb = document.getElementById('portal-notice-dont-show');
    if (State.noticeId && cb) {
        try {
            if (cb.checked) {
                localStorage.setItem(NOTICE_DISMISSED_KEY, State.noticeId);
            } else {
                // 手動で開き直してチェックを外して閉じた場合は、次回また表示する
                if (localStorage.getItem(NOTICE_DISMISSED_KEY) === State.noticeId) {
                    localStorage.removeItem(NOTICE_DISMISSED_KEY);
                }
            }
        } catch (e) {}
    }
    if (modal) modal.style.display = 'none';
};

// ==========================================
// 🔐 ポータル認証（段階導入 A3=OFF/ON 対応）
// ==========================================
window.showAuthOverlay = function(errorMsg) {
    let overlay = document.getElementById('portal-auth-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'portal-auth-overlay';
        overlay.style.cssText = 'display:flex; position:fixed; inset:0; z-index:999999; background:linear-gradient(135deg,#0f172a 0%,#1e3a8a 100%); align-items:center; justify-content:center; padding:16px; box-sizing:border-box;';
        overlay.innerHTML = `
            <div style="background:#fff; width:100%; max-width:360px; border-radius:16px; padding:24px 20px; box-shadow:0 12px 32px rgba(0,0,0,0.4); text-align:center; box-sizing:border-box;">
                <div style="font-size:36px; margin-bottom:6px;">🚒</div>
                <h2 style="margin:0 0 6px; font-size:18px; color:#0f172a;">地水利・災害対応マップ</h2>
                <p style="margin:0 0 12px; font-size:12px; color:#64748b; line-height:1.5;">
                    和歌山市消防局 職員コード または<br>緊急消防援助隊 受援ゲストコードを入力してください
                </p>
                <div style="margin-bottom:12px;">
                    <button type="button" id="portal-auth-notice-btn" onclick="openPortalNoticeModal(false)"
                        style="display:none; background:#fef3c7; color:#92400e; border:1px solid #fcd34d; border-radius:20px; padding:6px 12px; font-size:12px; font-weight:bold; cursor:pointer;">
                        📢 お知らせを確認
                    </button>
                </div>
                <div id="portal-auth-error" style="display:none; background:#fef2f2; border:1px solid #fecaca; color:#dc2626; font-size:12px; font-weight:bold; padding:8px; border-radius:8px; margin-bottom:12px;"></div>
                <input type="password" id="portal-auth-input" placeholder="アクセスコードを入力" autocomplete="off"
                    style="width:100%; padding:13px; font-size:16px; border:2px solid #cbd5e1; border-radius:10px; box-sizing:border-box; text-align:center; margin-bottom:12px; letter-spacing:1px;">
                <button id="portal-auth-submit" onclick="submitPortalAuth()"
                    style="width:100%; padding:13px; background:#2563eb; color:#fff; border:none; border-radius:10px; font-size:15px; font-weight:bold; cursor:pointer; box-shadow:0 3px 8px rgba(37,99,235,0.35);">
                    🔓 ログイン
                </button>
            </div>
        `;
        document.body.appendChild(overlay);
        document.getElementById('portal-auth-input').addEventListener('keydown', function(e) {
            if (e.key === 'Enter') submitPortalAuth();
        });
    }
    const errEl = document.getElementById('portal-auth-error');
    if (errorMsg) {
        errEl.innerText = errorMsg;
        errEl.style.display = 'block';
    } else {
        errEl.style.display = 'none';
    }
    updatePortalNoticeButtons();
    overlay.style.display = 'flex';
};

window.submitPortalAuth = async function(autoCode) {
    const inputEl = document.getElementById('portal-auth-input');
    const btn = document.getElementById('portal-auth-submit');
    const errEl = document.getElementById('portal-auth-error');
    const code = String(autoCode !== undefined ? autoCode : (inputEl ? inputEl.value : "")).trim();

    if (!code) {
        if (errEl) { errEl.innerText = "アクセスコードを入力してください。"; errEl.style.display = 'block'; }
        return;
    }

    if (btn) { btn.disabled = true; btn.innerText = "⏳ 認証中..."; }
    if (errEl) errEl.style.display = 'none';

    try {
        const res = await verifyAuthCodeWithGAS(code);
        if (res) {
            applyPortalConfig({
                authRequired: res.authRequired,
                noticeId: res.noticeId,
                noticeText: res.noticeText
            });
        }

        if (res && res.valid) {
            State.authCode = code;
            State.authRole = res.role; // 'staff' or 'guest'
            State.authExpire = res.expireDate || "";
            State.authMemo = res.memo || "";
            try { localStorage.setItem(AUTH_STORAGE_KEY, code); } catch (e) {}

            // URLに ?code= が付いていたら履歴から消す
            if (window.location.search.includes('code=')) {
                window.history.replaceState({}, document.title, window.location.pathname);
            }

            const overlay = document.getElementById('portal-auth-overlay');
            if (overlay) overlay.style.display = 'none';

            if (State.authRole === 'staff') {
                addStaffLogoutButton();
                updatePortalNoticeButtons();
                maybeAutoShowPortalNotice();
            } else {
                const modeOv = document.getElementById('mode-overlay');
                if (modeOv) modeOv.style.display = 'none';
            }

            const loadingEl = document.getElementById('loading');
            if (loadingEl) {
                loadingEl.style.display = 'block';
                loadingEl.innerText = (State.authRole === 'guest')
                    ? '🚒 緊急消防援助隊モードを起動中...'
                    : '📡 データを読み込み中...';
            }
            loadData();
        } else {
            try { localStorage.removeItem(AUTH_STORAGE_KEY); } catch (e) {}
            showAuthOverlay((res && res.message) ? res.message : "認証に失敗しました。");
        }
    } catch (e) {
        showAuthOverlay("通信エラーが発生しました。電波状態を確認してください。");
    } finally {
        if (btn) { btn.disabled = false; btn.innerText = "🔓 ログイン"; }
    }
};

window.logoutPortalAuth = function() {
    if (!window.confirm("ログアウトしてコード入力画面に戻りますか？")) return;
    try { localStorage.removeItem(AUTH_STORAGE_KEY); } catch (e) {}
    location.reload();
};

function addStaffLogoutButton() {
    if (document.getElementById('portal-logout-btn')) return;
    const modeOv = document.getElementById('mode-overlay');
    if (!modeOv) return;
    const btn = document.createElement('button');
    btn.id = 'portal-logout-btn';
    btn.type = 'button';
    btn.innerText = '🔓 ログアウト';
    btn.onclick = logoutPortalAuth;
    btn.style.cssText = 'position:fixed; top:12px; right:12px; z-index:10002; background:rgba(15,23,42,0.75); color:#fff; border:1px solid rgba(255,255,255,0.35); border-radius:20px; padding:7px 12px; font-size:12px; font-weight:bold; cursor:pointer;';
    modeOv.appendChild(btn);
}

// ★起動時の制御（URL ?code= ＞ 保存済みコード ＞ 設定!A3のON/OFF判定）
async function initPortalStartup() {
    const urlParams = new URLSearchParams(window.location.search);
    const urlCode = urlParams.get('code');
    const savedCode = getAuthCode();

    if (urlCode) {
        showAuthOverlay();
        await submitPortalAuth(urlCode);
        return;
    }

    if (savedCode) {
        showAuthOverlay();
        await submitPortalAuth(savedCode);
        return;
    }

    // コード未指定の通常アクセス：まず設定シート(A3〜A5)だけ確認
    try {
        const loadingEl = document.getElementById('loading');
        if (loadingEl) {
            loadingEl.style.display = 'block';
            loadingEl.innerText = '📡 起動設定を確認中...';
        }
        const cfg = await fetchPortalConfig();
        applyPortalConfig(cfg);

        if (cfg.authRequired) {
            if (loadingEl) loadingEl.style.display = 'none';
            showAuthOverlay();
        } else {
            // A3=OFF（周知期間）：ログイン画面を出さずそのままTOP画面＋お知らせ表示＋データ取得
            State.authRole = 'staff';
            State.authCode = '';
            updatePortalNoticeButtons();
            maybeAutoShowPortalNotice();
            loadData();
        }
    } catch (err) {
        console.error(err);
        const loadingEl = document.getElementById('loading');
        if (loadingEl) loadingEl.innerText = '❌ 接続エラー';
        document.getElementById('data-update-date').innerText = "📅 設定の取得に失敗しました";
        showMessage("起動設定の取得に失敗しました。\n電波状態を確認して再読み込みしてください。");
    }
}

document.addEventListener('DOMContentLoaded', () => {
    initPortalStartup();
});

// 入口認証に一本化したため、各モード個別のパスワード入力は廃止
window.promptPasscode = function(mode) {
    startApp(mode || 'edit');
};
window.closePinModal = function() {
    const el = document.getElementById('pin-modal');
    if (el) el.style.display = 'none';
};
window.checkPin = function() {};

window.toggleForm = function(id) {
    const form = document.getElementById("form-" + id);
    form.style.display = (form.style.display === "block") ? "none" : "block";
};

function setupAreaDropdowns(areas) {
    const areaDropdown = document.getElementById('filter-area-dropdown');
    areaDropdown.innerHTML = '<label><input type="checkbox" id="area-all-checkbox" checked onchange="toggleAllAreas(this.checked)"> <b>🌐 すべて選択</b></label>';
    areas.forEach(area => { areaDropdown.innerHTML += `<label><input type="checkbox" class="area-checkbox" value="${area}" checked onchange="updateAreaBtnText()"> ${area}</label>`; });
    updateAreaBtnText();
    const testAreaSelect = document.getElementById('test-area-select');
    testAreaSelect.innerHTML = '<option value="">すべての地区（広域テスト）</option>';
    areas.forEach(area => { testAreaSelect.appendChild(new Option(area, area)); });
}

// --- アプリ起動処理 ---
window.startApp = function(mode) {
    if (State.allData.length === 0) {
        State.pendingMode = mode;
        document.getElementById('loading').style.display = 'block';
        return;
    }
    enterApp(mode);
};

function enterApp(mode, skipAuthorModal) {
    if (!skipAuthorModal && mode === 'my_log') {
        if (typeof openMyLogAuthorModal === 'function') {
            openMyLogAuthorModal('my_log');
            return;
        }
    }

    if (!skipAuthorModal && ['view_water', 'view_target', 'edit', 'photo_only'].includes(mode)) {
        if (typeof openAccessAuthorModal === 'function') {
            openAccessAuthorModal(mode);
            return;
        }
    }

    State.appMode = mode;
    document.getElementById('mode-overlay').style.display = 'none';
    document.getElementById('top-info-container').style.display = 'flex';
    const badge = document.getElementById('current-mode-badge');

    if (mode === 'view_water') {
        badge.innerText = '👀 水利 閲覧'; badge.style.backgroundColor = '#3b82f6';
    } else if (mode === 'view_target') {
        badge.innerText = '📍 目標物 閲覧'; badge.style.backgroundColor = '#10b981';
    } else if (mode === 'edit') {
        badge.innerText = '🛠️ 水利 点検'; badge.style.backgroundColor = '#ef4444';
    } else if (mode === 'photo_only') {
        badge.innerText = '📸 非番パトロール'; badge.style.backgroundColor = '#8b5cf6';
    } else if (mode === 'my_log') {
        badge.innerText = '🏃 マイログ'; badge.style.backgroundColor = '#f97316';
    }
　　
    setTimeout(() => {
        map.invalidateSize();

        if (map.hasLayer(markersGroup)) map.removeLayer(markersGroup);
        if (map.hasLayer(targetMarkersGroup)) map.removeLayer(targetMarkersGroup);

        if (mode === 'view_target') {
            map.addLayer(targetMarkersGroup);
            switchSearchTab('target');
        } else if (mode === 'photo_only' || mode === 'my_log') {
            map.addLayer(markersGroup);
            map.addLayer(targetMarkersGroup);
            switchSearchTab('water');
        } else {
            map.addLayer(markersGroup);
            switchSearchTab('water');
        }

        if (mode === 'my_log') {
            if (typeof accessAreasGroup !== 'undefined' && map.hasLayer(accessAreasGroup)) map.removeLayer(accessAreasGroup);
            if (typeof myLogsGroup !== 'undefined' && !map.hasLayer(myLogsGroup)) map.addLayer(myLogsGroup);
        } else {
            if (typeof accessAreasGroup !== 'undefined' && !map.hasLayer(accessAreasGroup)) map.addLayer(accessAreasGroup);
            if (typeof myLogsGroup !== 'undefined' && map.hasLayer(myLogsGroup)) map.removeLayer(myLogsGroup);
        }

        if (typeof toggleAccessControls === 'function') toggleAccessControls(mode !== 'my_log', mode === 'photo_only');
        if (typeof toggleMyLogControls === 'function') toggleMyLogControls(mode === 'my_log');
        if (typeof updateAccessAuthorFilter === 'function') updateAccessAuthorFilter();
        if (typeof renderAccessAreas === 'function') renderAccessAreas();
        if (typeof updateMyLogAuthorFilter === 'function') updateMyLogAuthorFilter();
        if (typeof renderMyLogs === 'function') renderMyLogs();
        // ★追加：通常モード起動時は受援拠点レイヤーを初期OFF（必要なときだけレイヤー切替で手動ON）
        if (typeof aidBasesGroup !== 'undefined' && map.hasLayer(aidBasesGroup)) {
            map.removeLayer(aidBasesGroup);
        }
        if (typeof syncAidBaseControls === 'function') syncAidBaseControls();

        map.locate({ setView: true, maxZoom: 17 });
    }, 100);
}

window.returnToTop = function() {
    State.appMode = 'view';
    document.getElementById('mode-overlay').style.display = 'flex';
    document.getElementById('top-info-container').style.display = 'none';
    document.getElementById('list-container').style.display = 'none';
    document.getElementById('search-panel').style.display = 'none';

    if (State.isTracking) document.getElementById('gps-btn').click();
    map.closePopup();
};

window.switchSearchTab = function(tabName, skipSearch) {
    State.searchTab = tabName;
    document.getElementById('tab-water').classList.toggle('active', tabName === 'water');
    document.getElementById('tab-target').classList.toggle('active', tabName === 'target');
    document.getElementById('filter-group-water').classList.toggle('active', tabName === 'water');
    document.getElementById('filter-group-target').classList.toggle('active', tabName === 'target');
    setTimeout(() => { map.invalidateSize(); }, 50);
    if (!skipSearch) execSearch(false);
};

window.toggleAllAreas = function(isChecked) { document.querySelectorAll('.area-checkbox').forEach(cb => cb.checked = isChecked); updateAreaBtnText(); };
window.updateAreaBtnText = function() {
    const checkboxes = document.querySelectorAll('.area-checkbox');
    const checkedBoxes = document.querySelectorAll('.area-checkbox:checked');
    const btn = document.getElementById('filter-area-btn');
    const allCheckbox = document.getElementById('area-all-checkbox');
    if (allCheckbox) allCheckbox.checked = (checkboxes.length === checkedBoxes.length);
    if (checkedBoxes.length === checkboxes.length) btn.innerText = '🌐 すべての地区';
    else if (checkedBoxes.length === 0) btn.innerText = '⚠️ 地区未選択';
    else if (checkedBoxes.length === 1) btn.innerText = '📍 ' + checkedBoxes[0].value;
    else btn.innerText = `📍 ${checkedBoxes.length}地区を選択中`;
};

window.refreshMapData = function() {
    const loadingEl = document.getElementById('loading');
    if (loadingEl) {
        loadingEl.style.display = 'block';
        loadingEl.innerText = '📡 最新データを再取得中...';
    }
    map.closePopup();
    if (typeof loadData === 'function') loadData();
    else showMessage("データ取得機能が見つかりません。");
};

// --- リスト表示関連 ---
function updateListTable(data, type) {
    const thead = document.getElementById('table-head');
    const tbody = document.getElementById('table-body');
    tbody.innerHTML = '';
    document.getElementById('list-count').innerText = data.length;
    document.getElementById('table-count').innerText = data.length;
    if (type === 'water') {
        thead.innerHTML = '<tr><th>水利番号</th><th>地区</th><th>種別</th><th>区分</th><th>前回調査日</th><th>写真</th><th>要調査</th><th>点検結果</th><th>異常の種類</th><th>コメント</th></tr>';

        data.forEach(row => {
            const tr = document.createElement('tr');
            const badgeClass = (row["要調査"] === "要点検") ? "badge-alert" : "badge-ok";
            const categoryText = isPublicWater(row["水利番号"]) ? "公設" : "私設";

            let photoHtml = '<span style="color:#94a3b8; font-size:10px;">未添付</span>';
            const farImg = row["遠景写真"] || row["近景写真"];
            if (farImg) {
                const match = farImg.match(/\/d\/(.*?)\//);
                if (match && match[1]) {
                    const cdnUrl = `https://lh3.googleusercontent.com/d/${match[1]}`;
                    photoHtml = `<img src="${cdnUrl}" referrerpolicy="no-referrer" style="width:35px; height:35px; object-fit:cover; border-radius:4px; cursor:pointer; border:1px solid #cbd5e1;" onclick="event.stopPropagation(); if(typeof openImageModal === 'function') openImageModal('${cdnUrl}')" onerror="this.style.display='none'">`;
                }
            }

            tr.innerHTML = `<td style="font-weight:bold;">${row["水利番号"]}</td><td>${row["地区"] || "-"}</td><td>${row["水利種別"]}</td><td>${categoryText}</td><td style="font-weight:bold; color:#0369a1;">${row["前回調査日"] || "未実施"}</td><td style="text-align:center; vertical-align:middle;">${photoHtml}</td><td><span class="badge ${badgeClass}">${row["要調査"]}</span></td><td>${row["点検結果"] || "-"}</td><td>${row["異常の種類"] || "-"}</td><td style="max-width:150px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${row["コメント"] || "-"}</td>`;

            tr.addEventListener('click', () => {
                if (row["緯度"] && row["経度"]) {
                    document.getElementById('list-container').style.display = 'none';
                    map.setView([row["緯度"], row["経度"]], 18);
                    setTimeout(() => {
                        markersGroup.eachLayer(marker => {
                            if (marker.getLatLng().lat == row["緯度"] && marker.getLatLng().lng == row["経度"]) {
                                markersGroup.zoomToShowLayer(marker, () => marker.openPopup());
                            }
                        });
                    }, 300);
                }
            });
            tbody.appendChild(tr);
        });
    } else {
        thead.innerHTML = '<tr><th>目標物名称</th><th>種別</th><th>管轄署</th><th>住所</th></tr>';
        data.forEach(row => {
            const color = getTargetColor(row["種別"]);
            const tr = document.createElement('tr');
            tr.innerHTML = `<td style="font-weight:bold; color:${color};">${row["名称"]}</td><td>${row["種別"] || "-"}</td><td>${row["管轄署"] || "-"}</td><td>${row["住所"] || "-"}</td>`;
            tr.addEventListener('click', () => {
                if (row["緯度"] && row["経度"]) {
                    document.getElementById('list-container').style.display = 'none';
                    map.setView([row["緯度"], row["経度"]], 17);
                    setTimeout(() => {
                        targetMarkersGroup.eachLayer(marker => {
                            if (marker.getLatLng().lat == row["緯度"] && marker.getLatLng().lng == row["経度"]) {
                                targetMarkersGroup.zoomToShowLayer(marker, () => marker.openPopup());
                            }
                        });
                    }, 300);
                }
            });
            tbody.appendChild(tr);
        });
    }
}

// --- 検索・抽出処理 ---
function execSearch(skipFit) {
    const selectedCategory = document.getElementById('filter-category').value;
    const selectedAreas = Array.from(document.querySelectorAll('.area-checkbox:checked')).map(cb => cb.value);
    const isAllAreas = document.querySelectorAll('.area-checkbox').length === selectedAreas.length;
    const selectedStatus = document.getElementById('filter-status').value;
    const selectedError = document.getElementById('filter-error').value;
    const selectedPaint = document.getElementById('filter-paint').value;
    const keywordWater = document.getElementById('search-text').value.trim().toLowerCase();
    const filterDateVal = document.getElementById('filter-date').value;
    const filterDateCond = document.getElementById('filter-date-cond').value;
    const filterDateTime = filterDateVal ? parseLocalDate(filterDateVal).getTime() : null;

    const filterPhotoEl = document.getElementById('filter-photo');
    const selectedPhoto = filterPhotoEl ? filterPhotoEl.value : "";
    const filterPhotoDateVal = document.getElementById('filter-photo-date') ? document.getElementById('filter-photo-date').value : "";
    const filterPhotoDateCond = document.getElementById('filter-photo-date-cond') ? document.getElementById('filter-photo-date-cond').value : "after";
    const filterPhotoDateTime = filterPhotoDateVal ? parseLocalDate(filterPhotoDateVal).getTime() : null;

    State.currentFilteredData = State.allData.filter(row => {
        const isPublic = isPublicWater(row["水利番号"]);
        const matchCategory = (selectedCategory === "") || (selectedCategory === "公設" && isPublic) || (selectedCategory === "私設" && !isPublic);
        const matchArea = isAllAreas || selectedAreas.includes(row["地区"]);
        const matchStatus = (selectedStatus === "") || (row["要調査"] === selectedStatus);
        let matchError = true;
        if (selectedError === "異常あり") matchError = (row["異常の種類"] !== "" && row["異常の種類"] !== "なし");
        else if (selectedError !== "") matchError = (row["異常の種類"] === selectedError);
        const matchPaint = (selectedPaint === "") || (row["塗装レベル"] === selectedPaint);
        let matchDate = true;
        if (filterDateTime && row["前回調査日"]) {
            const rowDateTime = parseLocalDate(row["前回調査日"]).getTime();
            if (filterDateCond === "before") matchDate = (rowDateTime <= filterDateTime);
            else if (filterDateCond === "after") matchDate = (rowDateTime >= filterDateTime);
        }
        let matchKeyword = true;
        if (keywordWater !== "") matchKeyword = (row["水利番号"] + row["水利種別"] + (row["コメント"] || "")).toLowerCase().includes(keywordWater);

        const hasPhoto = !!(row["遠景写真"] || row["近景写真"] || row["写真更新日"]);
        let matchPhoto = true;
        if (selectedPhoto === "あり") matchPhoto = hasPhoto;
        else if (selectedPhoto === "なし") matchPhoto = !hasPhoto;
        let matchPhotoDate = true;
        if (filterPhotoDateTime) {
            if (row["写真更新日"]) {
                const rowPhotoDateTime = parseLocalDate(row["写真更新日"]).getTime();
                if (filterPhotoDateCond === "before") matchPhotoDate = (rowPhotoDateTime <= filterPhotoDateTime);
                else if (filterPhotoDateCond === "after") matchPhotoDate = (rowPhotoDateTime >= filterPhotoDateTime);
            } else {
                matchPhotoDate = false;
            }
        }
        return matchCategory && matchArea && matchStatus && matchError && matchPaint && matchDate && matchKeyword && matchPhoto && matchPhotoDate;
    });
    renderMarkers(State.currentFilteredData, skipFit);

    const selectedJuri = document.getElementById('filter-target-jurisdiction').value;
    const selectedType = document.getElementById('filter-target-type').value;
    const keywordTarget = document.getElementById('filter-target-name').value.trim().toLowerCase();

    State.currentTargetFilteredData = State.targetsData.filter(row => {
        const matchJuri = (selectedJuri === "" || row["管轄署"] === selectedJuri);
        const matchType = (selectedType === "" || row["種別"] === selectedType);
        const matchKeyword = (keywordTarget === "" || (row["名称"] || "").toLowerCase().includes(keywordTarget));
        return matchJuri && matchType && matchKeyword;
    });
    renderTargetMarkers(State.currentTargetFilteredData, skipFit);

    if (State.searchTab === 'water') updateListTable(State.currentFilteredData, 'water');
    else updateListTable(State.currentTargetFilteredData, 'target');

    if (window.innerWidth <= 600) document.getElementById('search-panel').style.display = 'none';
}

// --- Excel出力機能 ---
window.downloadCSV = function() {
    if (State.searchTab === 'water') {
        if (State.currentFilteredData.length === 0) return showMessage("リストが空です");
        let csvContent = "\uFEFF水利番号,地区,水利種別,設置区分,前回調査日,要調査,点検結果,異常の種類,塗装レベル,コメント\r\n";
        State.currentFilteredData.forEach(row => {
            const catText = isPublicWater(row["水利番号"]) ? "公設" : "私設";
            csvContent += [row["水利番号"], row["地区"] || "-", row["水利種別"], catText, row["前回調査日"] || "未実施", row["要調査"], row["点検結果"] || "-", row["異常の種類"] || "-", row["塗装レベル"] || "-", (row["コメント"] || "-").replace(/,/g, "，")].join(",") + "\r\n";
        });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }));
        link.download = `地水利点検リスト_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(link); link.click(); document.body.removeChild(link);
    } else {
        if (State.currentTargetFilteredData.length === 0) return showMessage("リストが空です");
        let csvContent = "\uFEFF目標物名称,種別,管轄署,住所\r\n";
        State.currentTargetFilteredData.forEach(row => {
            csvContent += [row["名称"] || "-", row["種別"] || "-", row["管轄署"] || "-", row["住所"] || "-"].join(",") + "\r\n";
        });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }));
        link.download = `目標物リスト_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(link); link.click(); document.body.removeChild(link);
    }
};

// --- 報告書印刷機能 ---
window.printReport = function() {
    const isWater = (State.searchTab === 'water');
    const targetList = isWater ? State.currentFilteredData : State.currentTargetFilteredData;

    if (!targetList || targetList.length === 0) {
        return showMessage("印刷するデータがありません。リストを抽出してください。");
    }

    const container = document.getElementById('pdf-report-container');
    const now = new Date();
    const todayStr = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日`;
    const titleText = isWater ? '地水利点検状況 一覧報告書' : '目標物 一覧報告書';

    let html = `
        <style>
            @page { size: A4 landscape; margin: 10mm; }
            .simple-print-wrap { font-family: sans-serif; color: #1e293b; width: 100%; }
            .simple-print-header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #1e293b; padding-bottom: 6px; margin-bottom: 10px; }
            .simple-print-header h1 { font-size: 16px; margin: 0; color: #0f172a; }
            .simple-print-meta { font-size: 11px; color: #475569; }
            .simple-print-table { width: 100%; border-collapse: collapse; font-size: 10px; }
            .simple-print-table thead { display: table-header-group; }
            .simple-print-table tr { page-break-inside: avoid; break-inside: avoid; }
            .simple-print-table th { background: #334155 !important; color: #ffffff !important; padding: 6px 4px; border: 1px solid #475569; text-align: center; white-space: nowrap; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            .simple-print-table td { padding: 5px 4px; border: 1px solid #cbd5e1; vertical-align: middle; word-break: break-word; }
            .simple-print-table tbody tr:nth-child(even) { background: #f8fafc !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            .print-badge-ok { display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 9px; font-weight: bold; background: #3b82f6 !important; color: #fff !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            .print-badge-alert { display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 9px; font-weight: bold; background: #ef4444 !important; color: #fff !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            .print-thumb { width: 34px; height: 34px; object-fit: cover; border-radius: 3px; border: 1px solid #cbd5e1; display: block; margin: 0 auto; }
        </style>
        <div class="simple-print-wrap">
            <div class="simple-print-header">
                <h1>${titleText}</h1>
                <div class="simple-print-meta">出力日：${todayStr} ／ 抽出件数：${targetList.length}件</div>
            </div>
            <table class="simple-print-table">
    `;

    if (isWater) {
        html += `
                <thead>
                    <tr>
                        <th>水利番号</th><th>地区</th><th>種別</th><th>区分</th><th>前回調査日</th>
                        <th>写真</th><th>要調査</th><th>点検結果</th><th>異常の種類</th><th>コメント</th>
                    </tr>
                </thead>
                <tbody>
        `;
        targetList.forEach(row => {
            const categoryText = isPublicWater(row["水利番号"]) ? "公設" : "私設";
            const badgeClass = (row["要調査"] === "要点検") ? "print-badge-alert" : "print-badge-ok";

            let photoHtml = '<span style="color:#94a3b8; font-size:9px;">未添付</span>';
            const imgSrc = row["遠景写真"] || row["近景写真"];
            if (imgSrc) {
                const match = imgSrc.match(/\/d\/(.*?)\//);
                if (match && match[1]) {
                    const cdnUrl = `https://lh3.googleusercontent.com/d/${match[1]}`;
                    photoHtml = `<img src="${cdnUrl}" referrerpolicy="no-referrer" class="print-thumb" onerror="this.style.display='none'">`;
                }
            }

            html += `
                    <tr>
                        <td style="font-weight:bold; white-space:nowrap;">${row["水利番号"] || "-"}</td>
                        <td style="text-align:center;">${row["地区"] || "-"}</td>
                        <td style="text-align:center; white-space:nowrap;">${row["水利種別"] || "-"}</td>
                        <td style="text-align:center; white-space:nowrap;">${categoryText}</td>
                        <td style="text-align:center; white-space:nowrap; font-weight:bold; color:#0369a1;">${row["前回調査日"] || "未実施"}</td>
                        <td style="text-align:center;">${photoHtml}</td>
                        <td style="text-align:center; white-space:nowrap;"><span class="${badgeClass}">${row["要調査"] || "-"}</span></td>
                        <td style="text-align:center;">${row["点検結果"] || "-"}</td>
                        <td style="text-align:center;">${row["異常の種類"] || "-"}</td>
                        <td>${row["コメント"] || "-"}</td>
                    </tr>
            `;
        });
    } else {
        html += `
                <thead>
                    <tr><th>目標物名称</th><th>種別</th><th>管轄署</th><th>住所</th></tr>
                </thead>
                <tbody>
        `;
        targetList.forEach(row => {
            html += `
                    <tr>
                        <td style="font-weight:bold;">${row["名称"] || "-"}</td>
                        <td style="text-align:center;">${row["種別"] || "-"}</td>
                        <td style="text-align:center;">${row["管轄署"] || "-"}</td>
                        <td>${row["住所"] || "-"}</td>
                    </tr>
            `;
        });
    }

    html += `</tbody></table></div>`;
    container.innerHTML = html;
    setTimeout(() => { window.print(); }, 400);
};

// --- DOM読み込み後のイベント設定 ---
document.addEventListener('DOMContentLoaded', () => {
    document.addEventListener('click', function(e) {
        const container = document.getElementById('filter-area-container');
        const dropdown = document.getElementById('filter-area-dropdown');
        if (container && dropdown && !container.contains(e.target)) dropdown.style.display = 'none';
    });

    document.getElementById('search-toggle-btn').onclick = function() {
        const panel = document.getElementById('search-panel');
        if (panel.style.display === 'flex') { panel.style.display = 'none'; this.classList.remove('tracking'); }
        else { panel.style.display = 'flex'; this.classList.add('tracking'); }
    };
    document.getElementById('search-btn').onclick = function() { execSearch(false); };
    document.getElementById('reset-btn').onclick = function() {
        if (State.searchTab === 'water') {
            document.getElementById('filter-category').value = "";
            toggleAllAreas(true);
            document.getElementById('filter-status').value = "";
            document.getElementById('filter-error').value = "";
            document.getElementById('filter-paint').value = "";
            document.getElementById('filter-photo').value = "";
            document.getElementById('filter-date').value = "";
            document.getElementById('filter-date-cond').value = "before";
            document.getElementById('search-text').value = "";
        } else {
            document.getElementById('filter-target-jurisdiction').value = "";
            document.getElementById('filter-target-type').value = "";
            document.getElementById('filter-target-name').value = "";
        }
        execSearch(false);
    };

    document.getElementById('list-toggle-btn').onclick = function() {
        const container = document.getElementById('list-container');
        if (container.style.display !== 'flex') {
            if (State.searchTab === 'water') updateListTable(State.currentFilteredData, 'water');
            else updateListTable(State.currentTargetFilteredData, 'target');
            container.style.display = 'flex';
        } else {
            container.style.display = 'none';
        }
    };

    document.getElementById('list-close-btn').onclick = function() {
        document.getElementById('list-container').style.display = 'none';
    };

    document.getElementById('today-list-btn').onclick = function() {
        if (!map.hasLayer(markersGroup)) map.addLayer(markersGroup);
        switchSearchTab('water', true);
        const today = new Date();
        const mm = ("0" + (today.getMonth() + 1)).slice(-2);
        const dd = ("0" + today.getDate()).slice(-2);
        const todayStr1 = `${today.getFullYear()}/${mm}/${dd}`;
        const todayStr2 = `${today.getFullYear()}/${today.getMonth() + 1}/${today.getDate()}`;
        State.currentFilteredData = State.allData.filter(row => row["前回調査日"] === todayStr1 || row["前回調査日"] === todayStr2);
        renderMarkers(State.currentFilteredData, false);
        updateListTable(State.currentFilteredData, 'water');
        document.getElementById('list-container').style.display = 'flex';
        if (window.innerWidth <= 600) document.getElementById('search-panel').style.display = 'none';
    };

    document.getElementById('gps-btn').onclick = function() {
        const btn = document.getElementById('gps-btn');
        if (State.isTracking) {
            State.isTracking = false;
            map.stopLocate();
            btn.classList.remove('tracking');
            btn.innerHTML = '<span class="btn-icon">📍</span><span class="btn-text pc-only">現在地</span><span class="btn-text sp-only">現在地</span>';
        } else {
            State.isTracking = true;
            btn.classList.add('tracking');
            btn.innerHTML = '<span class="btn-icon">🟢</span><span class="btn-text pc-only">追従中</span><span class="btn-text sp-only">追従中</span>';
            map.locate({ setView: false, watch: true, enableHighAccuracy: true });
        }
    };

    // map 初期化完了後にイベント登録
    setTimeout(() => {
        if (typeof map !== 'undefined') {
            map.on('locationfound', function(e) {
                if (State.isTracking) map.setView(e.latlng, map.getZoom());
            });
        }
    }, 0);
});

// ==========================================
// 🚨 エマージェンシーモード制御（範囲・線・点 選択制 ＆ 頂点編集 ＆ 受援ゲスト対応）
// ==========================================
let isEmergencyMode = false;
let emergencyLatLng = null;
let emergencyMarkers = null;
let emRecordsMap = {};

const EM_API_URL = (typeof CONFIG !== 'undefined' && CONFIG.GAS_API_URL)
    ? CONFIG.GAS_API_URL
    : "https://script.google.com/macros/s/AKfycbx7n5ba8e5BVam3wAgE4GdHZlGKBJQilyNUJ9E8r2mRpgJQEcroxumJIhcxmWLV89k6Tg/exec";

const EmDraw = {
    active: false,
    shape: 'point',
    points: [],
    tempGroup: null
};

const EmGeomEdit = {
    active: false,
    targetRecord: null,
    shape: 'point',
    points: [],
    color: '#ef4444',
    editGroup: null,
    shapeLayer: null
};

let emMapClickBound = false;
function ensureEmMapReady() {
    if (typeof map === 'undefined') return;
    if (!EmDraw.tempGroup) EmDraw.tempGroup = L.featureGroup().addTo(map);
    if (!EmGeomEdit.editGroup) EmGeomEdit.editGroup = L.featureGroup().addTo(map);
    if (!emMapClickBound) {
        emMapClickBound = true;
        map.on('click', function(e) {
            if (!EmDraw.active) return;
            const pt = [Number(e.latlng.lat.toFixed(6)), Number(e.latlng.lng.toFixed(6))];
            EmDraw.points.push(pt);
            redrawTempEmergencyShape();
        });
    }
}

function getEmStatusColor(status) {
    if (status === "活動中") return "#f59e0b";
    if (status === "完了") return "#64748b";
    return "#dc2626";
}

function calcEmCenter(shape, points) {
    if (!Array.isArray(points) || points.length === 0) return { lat: map.getCenter().lat, lng: map.getCenter().lng };
    if (shape === 'point' || points.length === 1) return { lat: Number(points[0][0]), lng: Number(points[0][1]) };
    if (shape === 'line') {
        let total = 0;
        const segs = [];
        for (let i = 1; i < points.length; i++) {
            const d = map.distance(points[i - 1], points[i]);
            segs.push(d);
            total += d;
        }
        let acc = 0;
        const half = total / 2;
        for (let i = 0; i < segs.length; i++) {
            if (acc + segs[i] >= half && segs[i] > 0) {
                const r = (half - acc) / segs[i];
                return {
                    lat: Number((points[i][0] + (points[i + 1][0] - points[i][0]) * r).toFixed(6)),
                    lng: Number((points[i][1] + (points[i + 1][1] - points[i][1]) * r).toFixed(6))
                };
            }
            acc += segs[i];
        }
        return { lat: Number(points[0][0]), lng: Number(points[0][1]) };
    }
    const b = L.latLngBounds(points).getCenter();
    return { lat: Number(b.lat.toFixed(6)), lng: Number(b.lng.toFixed(6)) };
}

function extractEmDriveFileId(url) {
    if (!url) return "";
    const m1 = url.match(/[?&]id=([^&]+)/);
    if (m1 && m1[1]) return m1[1];
    const m2 = url.match(/\/d\/([^/]+)/);
    if (m2 && m2[1]) return m2[1];
    return "";
}

function loadEmergencyPins() {
    if (!emergencyMarkers) return;
    emergencyMarkers.clearLayers();
    emRecordsMap = {};

    fetch(`${EM_API_URL}?t=${Date.now()}`, {
        method: 'POST',
        redirect: "follow",
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ action: 'get_emergency_data', authCode: getAuthCode() })
    })
    .then(response => response.json())
    .then(data => {
        if (data && data.authError) {
            handleAuthFailure(data.message);
            return;
        }
        if (!Array.isArray(data)) return;

        data.forEach(record => {
            const idStr = String(record.id || "").trim();
            if (!idStr) return;
            emRecordsMap[idStr] = record;

            const color = getEmStatusColor(record.status);
            const shape = record.shape || "point";
            let coords = null;
            if (record.coords) {
                try { coords = (typeof record.coords === 'string') ? JSON.parse(record.coords) : record.coords; } catch (e) {}
            }

            let popupHtml = `<div style="min-width:210px; font-size:13px;">`;
            popupHtml += `<div style="font-weight:bold; font-size:15px; color:${color}; border-bottom:2px solid ${color}; padding-bottom:4px; margin-bottom:6px;">🚨 ${escapeUiHtml(record.type)} <span style="font-size:12px;">(${escapeUiHtml(record.status)})</span></div>`;
            popupHtml += `<div style="max-height:120px; overflow-y:auto; font-size:12px; margin:6px 0; padding:6px; background:#f1f5f9; border-radius:5px; line-height:1.45;">${escapeUiHtml(record.timeline).replace(/\n/g, '<br>')}</div>`;

            if (record.photoUrl) {
                const photoLinks = record.photoUrl.split('\n').filter(u => u.trim() !== '');
                if (photoLinks.length > 0) {
                    popupHtml += `<div style="display:flex; gap:8px; margin-bottom:10px; overflow-x:auto; padding-bottom:4px;">`;
                    photoLinks.forEach((url, idx) => {
                        const fileId = extractEmDriveFileId(url);
                        if (fileId) {
                            const cdnUrl = `https://lh3.googleusercontent.com/d/${fileId}`;
                            popupHtml += `
                            <div onclick="openEmergencyPhotoModal('${cdnUrl}')" style="position:relative; width:76px; height:76px; flex-shrink:0; border-radius:8px; overflow:hidden; cursor:pointer; background:#222; box-shadow:0 2px 4px rgba(0,0,0,0.3);">
                                <div style="position:absolute; top:3px; left:3px; background:rgba(0,0,0,0.65); color:#fff; font-size:10px; padding:1px 4px; border-radius:4px; z-index:10;">📷 ${idx + 1}</div>
                                <img src="${cdnUrl}" referrerpolicy="no-referrer" style="width:100%; height:100%; object-fit:cover;">
                            </div>`;
                        }
                    });
                    popupHtml += `</div>`;
                }
            }

            popupHtml += `<a href="https://www.google.com/maps/dir/?api=1&destination=${record.lat},${record.lng}" target="_blank" rel="noopener noreferrer" style="display:block; text-align:center; margin-bottom:6px; padding:7px; background:#059669; color:#fff; text-decoration:none; border-radius:5px; font-weight:bold; font-size:12px;">🚗 Googleマップでここへナビ</a>`;
            popupHtml += `
                <div style="display:flex; gap:6px;">
                    <button onclick="openEmergencyUpdate('${escapeUiHtml(idStr)}')" style="flex:1.2; padding:8px 4px; background:#d32f2f; color:#fff; border:none; border-radius:5px; font-weight:bold; font-size:12px; cursor:pointer;">✏️ 更新・追記</button>
                    <button onclick="startEmergencyGeometryEdit('${escapeUiHtml(idStr)}')" style="flex:1; padding:8px 4px; background:#0d9488; color:#fff; border:none; border-radius:5px; font-weight:bold; font-size:12px; cursor:pointer;">📐 範囲編集</button>
                </div>
            </div>`;

            if (shape === 'polygon' && Array.isArray(coords) && coords.length >= 3) {
                L.polygon(coords, {
                    color: color, weight: 3, fillColor: color, fillOpacity: (record.status === "完了") ? 0.15 : 0.3
                }).bindPopup(popupHtml).addTo(emergencyMarkers);

                const badgeIcon = L.divIcon({
                    className: '', iconSize: [0, 0],
                    html: `<div style="position:relative; transform:translate(-50%,-50%); display:inline-block; white-space:nowrap; background:${color}; color:#fff; border:2px solid #fff; border-radius:12px; padding:2px 8px; font-size:11px; font-weight:bold; box-shadow:0 2px 5px rgba(0,0,0,0.4); cursor:pointer;">🚨 ${escapeUiHtml(record.type)}</div>`
                });
                L.marker([record.lat, record.lng], { icon: badgeIcon, zIndexOffset: 1200 }).bindPopup(popupHtml).addTo(emergencyMarkers);

            } else if (shape === 'line' && Array.isArray(coords) && coords.length >= 2) {
                L.polyline(coords, { color: color, weight: 5, opacity: 0.9, lineCap: 'round', interactive: false }).addTo(emergencyMarkers);
                L.polyline(coords, { color: color, weight: 24, opacity: 0.001 }).bindPopup(popupHtml).addTo(emergencyMarkers);

                const badgeIcon = L.divIcon({
                    className: '', iconSize: [0, 0],
                    html: `<div style="position:relative; transform:translate(-50%,-50%); display:inline-block; white-space:nowrap; background:${color}; color:#fff; border:2px solid #fff; border-radius:12px; padding:2px 8px; font-size:11px; font-weight:bold; box-shadow:0 2px 5px rgba(0,0,0,0.4); cursor:pointer;">🚨 ${escapeUiHtml(record.type)}</div>`
                });
                L.marker([record.lat, record.lng], { icon: badgeIcon, zIndexOffset: 1200 }).bindPopup(popupHtml).addTo(emergencyMarkers);

            } else {
                L.circleMarker([record.lat, record.lng], {
                    radius: 12, color: 'white', weight: 2, fillColor: color, fillOpacity: 0.9
                }).bindPopup(popupHtml).addTo(emergencyMarkers);
            }
        });
    })
    .catch(err => console.error("データ取得エラー:", err));
}

window.openEmergencyPhotoModal = function(imgUrl) {
    let modal = document.getElementById('em-photo-modal');
    if (!modal) {
        const modalHtml = `
        <div id="em-photo-modal" style="display:none; position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.85); z-index:10000; justify-content:center; align-items:center; flex-direction:column;">
            <div onclick="document.getElementById('em-photo-modal').style.display='none'" style="position:absolute; top:15px; right:20px; color:white; font-size:35px; cursor:pointer; font-weight:bold; z-index:10001; text-shadow:0 0 5px black;">×</div>
            <img id="em-photo-img" referrerpolicy="no-referrer" style="max-width:95%; max-height:85%; border-radius:8px; box-shadow:0 4px 15px rgba(0,0,0,0.5); object-fit:contain;">
        </div>`;
        document.body.insertAdjacentHTML('beforeend', modalHtml);
        modal = document.getElementById('em-photo-modal');
    }
    document.getElementById('em-photo-img').src = imgUrl;
    modal.style.display = 'flex';
};

window.openEmergencyUpdate = function(id) {
    const rec = emRecordsMap[String(id).trim()];
    if (!rec) return alert("事案データが見つかりません。");
    emergencyLatLng = { lat: rec.lat, lng: rec.lng };
    const modal = document.getElementById('emergency-modal');
    modal.dataset.incidentId = rec.id;
    modal.dataset.shape = rec.shape || "point";
    modal.dataset.coords = rec.coords || "";
    document.getElementById('em-type').value = rec.type;
    document.getElementById('em-status').value = rec.status;
    document.getElementById('em-memo').value = "";
    document.getElementById('em-photo').value = "";
    modal.style.display = 'flex';
    map.closePopup();
};

window.activateEmergencyMode = function() {
    isEmergencyMode = true;
    const isGuest = (State.authRole === 'guest');

    document.getElementById('mode-overlay').style.display = 'none';

    if (!emergencyMarkers) emergencyMarkers = L.featureGroup().addTo(map);
    ensureEmMapReady();

    if (typeof markersGroup !== 'undefined' && map.hasLayer(markersGroup)) map.removeLayer(markersGroup);
    if (document.getElementById('search-panel')) document.getElementById('search-panel').style.display = 'none';

    // ★変更：エマージェンシー起動時は「作図表示」をすべて非表示（非選択）でスタート
    // （あとからボタンで選択したらすぐ出せるようレイヤー自体は地図に乗せたまま中身を空にする）
    State.accessAuthorFilter = [];
    if (typeof accessAreasGroup !== 'undefined' && !map.hasLayer(accessAreasGroup)) {
        map.addLayer(accessAreasGroup);
    }
    if (typeof toggleAccessControls === 'function') toggleAccessControls(true, false);
    if (typeof updateAccessAuthorFilter === 'function') updateAccessAuthorFilter();
    if (typeof renderAccessAreas === 'function') renderAccessAreas();

    // ★変更：エマージェンシー起動時は「受援拠点」もすべて非表示（非選択）でスタート
    if (typeof resetAidBaseFilterToEmpty === 'function') {
        resetAidBaseFilterToEmpty();
    } else if (typeof aidBasesGroup !== 'undefined' && map.hasLayer(aidBasesGroup)) {
        map.removeLayer(aidBasesGroup);
    }

    document.getElementById('emergency-crosshair').style.display = 'block';
    document.getElementById('emergency-action-panel').style.display = 'block';

    // 災害収束（全リセット）は職員のみ表示・受援ゲストは非表示
    const archiveBtn = document.getElementById('emergency-archive-btn');
    if (archiveBtn) archiveBtn.style.display = isGuest ? 'none' : 'block';

    if (isGuest && !document.getElementById('em-guest-badge')) {
        const expText = State.authExpire ? `（期限: ${State.authExpire}）` : '';
        const badge = document.createElement('div');
        badge.id = 'em-guest-badge';
        badge.innerText = `🚒 緊急消防援助隊（受援ゲスト）${expText}`;
        badge.style.cssText = 'position:fixed; top:10px; left:50%; transform:translateX(-50%); z-index:9990; background:#ea580c; color:#fff; padding:5px 12px; border-radius:20px; font-size:11px; font-weight:bold; box-shadow:0 2px 6px rgba(0,0,0,0.35); white-space:nowrap; pointer-events:none;';
        document.body.appendChild(badge);
    }

    const toggleBtn = document.getElementById('emergency-toggle-btn');
    if (toggleBtn) {
        toggleBtn.style.display = 'block';
        toggleBtn.style.backgroundColor = "#424242";
        if (isGuest) {
            toggleBtn.innerText = "🔓 ログアウト";
            toggleBtn.onclick = function() { logoutPortalAuth(); };
        } else {
            toggleBtn.innerText = "✖ 終了して戻る";
            toggleBtn.onclick = function() { location.reload(); };
        }
    }

    setTimeout(() => { map.invalidateSize(); }, 100);
    loadEmergencyPins();
};
const emRecordBtn = document.getElementById('emergency-record-btn');
if (emRecordBtn) {
    emRecordBtn.onclick = function() {
        if (EmGeomEdit.active) cancelEmergencyGeometryEdit();
        openEmergencyShapeMenu();
    };
}

window.openEmergencyShapeMenu = function() {
    let modal = document.getElementById('em-shape-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'em-shape-modal';
        modal.style.cssText = 'display:none; position:fixed; z-index:9999; left:0; top:0; width:100%; height:100%; background:rgba(0,0,0,0.68); align-items:center; justify-content:center;';
        modal.innerHTML = `
            <div style="background:#fff; width:90%; max-width:330px; border-radius:12px; padding:18px; text-align:center; box-shadow:0 4px 18px rgba(0,0,0,0.35); box-sizing:border-box;">
                <h3 style="margin:0 0 6px; font-size:17px; color:#dc2626;">🚨 発災地点の登録方法</h3>
                <p style="font-size:12px; color:#64748b; margin:0 0 14px;">※登録後も「範囲編集」からいつでも変更できます</p>
                <button onclick="startEmergencyDrawing('polygon')" style="display:block; width:100%; padding:13px; margin-bottom:10px; background:#dc2626; color:#fff; border:none; border-radius:8px; font-size:14px; font-weight:bold; cursor:pointer;">⬟ 範囲で囲む（延焼・土砂・浸水域）</button>
                <button onclick="startEmergencyDrawing('line')" style="display:block; width:100%; padding:13px; margin-bottom:10px; background:#f59e0b; color:#fff; border:none; border-radius:8px; font-size:14px; font-weight:bold; cursor:pointer;">〰️ 線で引く（道路寸断・河川氾濫）</button>
                <button onclick="startEmergencyPointRecord()" style="display:block; width:100%; padding:13px; margin-bottom:14px; background:#2563eb; color:#fff; border:none; border-radius:8px; font-size:14px; font-weight:bold; cursor:pointer;">📍 点で打つ（画面中央の十字線）</button>
                <button onclick="document.getElementById('em-shape-modal').style.display='none'" style="display:block; width:100%; padding:10px; background:#e2e8f0; color:#475569; border:none; border-radius:8px; font-weight:bold; cursor:pointer;">キャンセル</button>
            </div>
        `;
        document.body.appendChild(modal);
    }
    modal.style.display = 'flex';
};

window.startEmergencyPointRecord = function() {
    document.getElementById('em-shape-modal').style.display = 'none';
    emergencyLatLng = map.getCenter();
    const modal = document.getElementById('emergency-modal');
    modal.dataset.incidentId = "";
    modal.dataset.shape = "point";
    modal.dataset.coords = "";
    document.getElementById('em-memo').value = "";
    document.getElementById('em-photo').value = "";
    modal.style.display = 'flex';
};

window.startEmergencyDrawing = function(shape) {
    ensureEmMapReady();
    document.getElementById('em-shape-modal').style.display = 'none';
    EmDraw.active = true;
    EmDraw.shape = shape;
    EmDraw.points = [];
    if (EmDraw.tempGroup) EmDraw.tempGroup.clearLayers();

    const ch = document.getElementById('emergency-crosshair');
    if (ch) ch.style.display = 'none';
    const ap = document.getElementById('emergency-action-panel');
    if (ap) ap.style.display = 'none';

    let bar = document.getElementById('em-draw-bar');
    if (!bar) {
        bar = document.createElement('div');
        bar.id = 'em-draw-bar';
        bar.style.cssText = 'display:none; position:fixed; bottom:15px; left:50%; transform:translateX(-50%); width:94%; max-width:420px; background:rgba(15,23,42,0.96); color:#fff; border-radius:12px; padding:12px; z-index:9998; box-shadow:0 4px 16px rgba(0,0,0,0.45); box-sizing:border-box;';
        document.body.appendChild(bar);
    }

    const guideText = (shape === 'polygon')
        ? '被災範囲の角を地図上でタップ（3点以上）'
        : '被災区間（道路・河川等）を地図上でタップ（2点以上）';

    bar.innerHTML = `
        <div style="font-size:12px; font-weight:bold; color:#fca5a5; text-align:center; margin-bottom:4px;">🚨 ${shape === 'polygon' ? '被災範囲を作図中' : '被災ラインを作図中'}</div>
        <div style="font-size:11px; color:#e2e8f0; text-align:center; margin-bottom:8px;">${guideText}</div>
        <div style="display:flex; gap:8px;">
            <button onclick="undoEmergencyPoint()" style="flex:1; padding:10px; background:#475569; color:#fff; border:none; border-radius:6px; font-weight:bold; cursor:pointer;">↩ 1つ戻る</button>
            <button onclick="cancelEmergencyDrawing()" style="flex:1; padding:10px; background:#64748b; color:#fff; border:none; border-radius:6px; font-weight:bold; cursor:pointer;">✖ 中止</button>
            <button onclick="finishEmergencyDrawing()" style="flex:1.3; padding:10px; background:#dc2626; color:#fff; border:none; border-radius:6px; font-weight:bold; cursor:pointer;">✅ 確定</button>
        </div>
    `;
    bar.style.display = 'block';
};

window.undoEmergencyPoint = function() {
    if (EmDraw.points.length > 0) {
        EmDraw.points.pop();
        redrawTempEmergencyShape();
    }
};

function redrawTempEmergencyShape() {
    if (!EmDraw.tempGroup) return;
    EmDraw.tempGroup.clearLayers();
    EmDraw.points.forEach(pt => {
        L.circleMarker(pt, { radius: 5, color: '#fff', weight: 2, fillColor: '#dc2626', fillOpacity: 1 }).addTo(EmDraw.tempGroup);
    });
    if (EmDraw.shape === 'line' && EmDraw.points.length >= 2) {
        L.polyline(EmDraw.points, { color: '#dc2626', weight: 4, dashArray: '6, 6' }).addTo(EmDraw.tempGroup);
    } else if (EmDraw.shape === 'polygon' && EmDraw.points.length >= 3) {
        L.polygon(EmDraw.points, { color: '#dc2626', weight: 3, fillColor: '#dc2626', fillOpacity: 0.3 }).addTo(EmDraw.tempGroup);
    }
}

window.cancelEmergencyDrawing = function() {
    EmDraw.active = false;
    EmDraw.points = [];
    if (EmDraw.tempGroup) EmDraw.tempGroup.clearLayers();
    const bar = document.getElementById('em-draw-bar');
    if (bar) bar.style.display = 'none';
    if (isEmergencyMode) {
        const ch = document.getElementById('emergency-crosshair');
        if (ch) ch.style.display = 'block';
        const ap = document.getElementById('emergency-action-panel');
        if (ap) ap.style.display = 'block';
    }
};

window.finishEmergencyDrawing = function() {
    const minPts = (EmDraw.shape === 'polygon') ? 3 : 2;
    if (EmDraw.points.length < minPts) {
        return alert(`${EmDraw.shape === 'polygon' ? '範囲を囲むには3点' : '線を引くには2点'}以上タップしてください。`);
    }
    emergencyLatLng = calcEmCenter(EmDraw.shape, EmDraw.points);
    const modal = document.getElementById('emergency-modal');
    modal.dataset.incidentId = "";
    modal.dataset.shape = EmDraw.shape;
    modal.dataset.coords = JSON.stringify(EmDraw.points);
    document.getElementById('em-memo').value = "";
    document.getElementById('em-photo').value = "";
    modal.style.display = 'flex';
};

// --- エマージェンシー事案の頂点・位置編集機能 ---
window.startEmergencyGeometryEdit = function(id) {
    ensureEmMapReady();
    if (EmDraw.active) cancelEmergencyDrawing();
    const rec = emRecordsMap[String(id).trim()];
    if (!rec) return alert("対象の事案が見つかりません。");

    map.closePopup();

    const shape = rec.shape || "point";
    let pts = [];
    if (shape === 'polygon' || shape === 'line') {
        try {
            const parsed = (typeof rec.coords === 'string') ? JSON.parse(rec.coords) : rec.coords;
            if (Array.isArray(parsed)) pts = parsed.map(p => [Number(p[0]), Number(p[1])]);
        } catch (e) {}
    }
    if (pts.length === 0) pts = [[Number(rec.lat), Number(rec.lng)]];

    EmGeomEdit.active = true;
    EmGeomEdit.targetRecord = rec;
    EmGeomEdit.shape = (pts.length >= 2) ? shape : 'point';
    EmGeomEdit.points = pts;
    EmGeomEdit.color = getEmStatusColor(rec.status);

    const ch = document.getElementById('emergency-crosshair');
    if (ch) ch.style.display = 'none';
    const ap = document.getElementById('emergency-action-panel');
    if (ap) ap.style.display = 'none';

    renderEmergencyGeomEditBar();
    redrawEmergencyGeomEditor();
};

function renderEmergencyGeomEditBar() {
    let bar = document.getElementById('em-geom-edit-bar');
    if (!bar) {
        bar = document.createElement('div');
        bar.id = 'em-geom-edit-bar';
        bar.style.cssText = 'display:none; position:fixed; bottom:15px; left:50%; transform:translateX(-50%); width:94%; max-width:420px; background:rgba(15,23,42,0.96); color:#fff; border-radius:12px; padding:12px; z-index:9998; box-shadow:0 4px 16px rgba(0,0,0,0.45); box-sizing:border-box;';
        document.body.appendChild(bar);
    }

    const isPoint = (EmGeomEdit.shape === 'point');
    const guideText = isPoint
        ? '白い丸をドラッグして発災地点の位置を調整'
        : '●ドラッグで移動 ／ ●タップで削除 ／ ＋タップで頂点追加';

    bar.innerHTML = `
        <div style="font-size:12px; font-weight:bold; color:#5eead4; text-align:center; margin-bottom:4px;">📐 被災範囲・位置を編集中（${escapeUiHtml(EmGeomEdit.targetRecord.type)}）</div>
        <div style="font-size:11px; color:#e2e8f0; text-align:center; margin-bottom:8px;">${guideText}</div>
        <div style="display:flex; gap:8px;">
            <button onclick="cancelEmergencyGeometryEdit()" style="flex:1; padding:10px; background:#64748b; color:#fff; border:none; border-radius:6px; font-weight:bold; cursor:pointer;">✖ キャンセル</button>
            <button id="em-geom-save-btn" onclick="saveEmergencyGeometryEdit()" style="flex:1.4; padding:10px; background:#0d9488; color:#fff; border:none; border-radius:6px; font-weight:bold; cursor:pointer;">✅ 範囲・位置を保存</button>
        </div>
    `;
    bar.style.display = 'block';
}

function redrawEmergencyGeomEditor() {
    if (!EmGeomEdit.editGroup) return;
    EmGeomEdit.editGroup.clearLayers();
    const pts = EmGeomEdit.points;
    const shape = EmGeomEdit.shape;
    const color = EmGeomEdit.color;

    if (shape === 'polygon' && pts.length >= 3) {
        EmGeomEdit.shapeLayer = L.polygon(pts, {
            color: color, weight: 3, dashArray: '6, 4', fillColor: color, fillOpacity: 0.3
        }).addTo(EmGeomEdit.editGroup);
    } else if (shape === 'line' && pts.length >= 2) {
        EmGeomEdit.shapeLayer = L.polyline(pts, {
            color: color, weight: 5, dashArray: '6, 4', opacity: 0.95
        }).addTo(EmGeomEdit.editGroup);
    } else {
        EmGeomEdit.shapeLayer = null;
    }

    pts.forEach((pt, idx) => {
        const icon = L.divIcon({
            className: '', iconSize: [24, 24], iconAnchor: [12, 12],
            html: `<div style="width:22px; height:22px; background:#fff; border:3px solid ${color}; border-radius:50%; box-shadow:0 2px 6px rgba(0,0,0,0.45); box-sizing:border-box;"></div>`
        });
        const marker = L.marker(pt, { icon: icon, draggable: true, zIndexOffset: 2200 }).addTo(EmGeomEdit.editGroup);

        let wasDragged = false;
        marker.on('dragstart', () => { wasDragged = true; });
        marker.on('drag', (e) => {
            const pos = e.target.getLatLng();
            EmGeomEdit.points[idx] = [Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6))];
            if (EmGeomEdit.shapeLayer) EmGeomEdit.shapeLayer.setLatLngs(EmGeomEdit.points);
        });
        marker.on('dragend', () => {
            setTimeout(() => { wasDragged = false; }, 100);
            redrawEmergencyGeomEditor();
        });

        if (shape !== 'point') {
            marker.on('click', () => {
                if (wasDragged) return;
                const minPts = (shape === 'polygon') ? 3 : 2;
                if (EmGeomEdit.points.length <= minPts) {
                    return alert(`これ以上頂点を減らせません（最低${minPts}点必要です）。`);
                }
                if (window.confirm(`頂点 #${idx + 1} を削除しますか？`)) {
                    EmGeomEdit.points.splice(idx, 1);
                    redrawEmergencyGeomEditor();
                }
            });
        }
    });

    if (shape === 'line' || shape === 'polygon') {
        const segCount = (shape === 'polygon') ? pts.length : pts.length - 1;
        for (let i = 0; i < segCount; i++) {
            const p1 = pts[i];
            const p2 = pts[(i + 1) % pts.length];
            const midPt = [
                Number(((p1[0] + p2[0]) / 2).toFixed(6)),
                Number(((p1[1] + p2[1]) / 2).toFixed(6))
            ];
            const plusIcon = L.divIcon({
                className: '', iconSize: [20, 20], iconAnchor: [10, 10],
                html: `<div style="width:18px; height:18px; background:rgba(255,255,255,0.9); color:${color}; border:2px dashed ${color}; border-radius:50%; font-size:13px; font-weight:bold; line-height:14px; text-align:center; box-shadow:0 1px 3px rgba(0,0,0,0.35); box-sizing:border-box;">+</div>`
            });
            const midMarker = L.marker(midPt, { icon: plusIcon, zIndexOffset: 1800 }).addTo(EmGeomEdit.editGroup);
            midMarker.on('click', () => {
                EmGeomEdit.points.splice(i + 1, 0, midPt);
                redrawEmergencyGeomEditor();
            });
        }
    }
}

window.cancelEmergencyGeometryEdit = function() {
    EmGeomEdit.active = false;
    EmGeomEdit.targetRecord = null;
    EmGeomEdit.points = [];
    if (EmGeomEdit.editGroup) EmGeomEdit.editGroup.clearLayers();
    EmGeomEdit.shapeLayer = null;
    const bar = document.getElementById('em-geom-edit-bar');
    if (bar) bar.style.display = 'none';
    if (isEmergencyMode) {
        const ch = document.getElementById('emergency-crosshair');
        if (ch) ch.style.display = 'block';
        const ap = document.getElementById('emergency-action-panel');
        if (ap) ap.style.display = 'block';
    }
};

window.saveEmergencyGeometryEdit = async function() {
    const btn = document.getElementById('em-geom-save-btn');
    const rec = EmGeomEdit.targetRecord;
    if (!rec) return;

    btn.disabled = true;
    btn.innerText = '保存中...';

    const center = calcEmCenter(EmGeomEdit.shape, EmGeomEdit.points);
    const payload = {
        action: 'emergency_update_geometry',
        authCode: getAuthCode(),
        id: rec.id,
        lat: center.lat,
        lng: center.lng,
        shape: EmGeomEdit.shape,
        coords: (EmGeomEdit.shape === 'point') ? '' : EmGeomEdit.points
    };

    try {
        const response = await fetch(`${EM_API_URL}?t=${Date.now()}`, {
            method: 'POST',
            redirect: 'follow',
            headers: { 'Content-Type': 'text/plain' },
            body: JSON.stringify(payload)
        });
        const res = await response.json();
        if (res && res.authError) {
            handleAuthFailure(res.message);
            return;
        }
        if (res && res.success) {
            cancelEmergencyGeometryEdit();
            alert('✅ 被災範囲・位置を保存しました！');
            loadEmergencyPins();
        } else {
            alert('❌ 保存エラー: ' + (res.error || '不明なエラー'));
        }
    } catch (err) {
        console.error(err);
        alert('❌ 通信エラーが発生しました。');
    } finally {
        btn.disabled = false;
        btn.innerText = '✅ 範囲・位置を保存';
    }
};

// --- 更新ボタン・モーダル送信・アーカイブ ---
const refreshBtn = document.querySelector('button[onclick="refreshMapData()"]');
if (refreshBtn) {
    refreshBtn.onclick = function(e) {
        e.preventDefault();
        if (refreshBtn.style.pointerEvents === "none") return;

        if (isEmergencyMode) {
            const originalText = refreshBtn.innerHTML;
            refreshBtn.innerHTML = "⏳ 取得中...";
            refreshBtn.style.pointerEvents = "none";
            refreshBtn.style.opacity = "0.7";

            loadEmergencyPins();

            const toast = document.createElement('div');
            toast.innerText = "最新の災害情報を取得しました";
            toast.style.cssText = "position:fixed; top:20px; left:50%; transform:translateX(-50%); background:#4caf50; color:white; padding:10px 20px; border-radius:30px; z-index:10000; font-weight:bold; box-shadow:0 4px 6px rgba(0,0,0,0.3);";
            document.body.appendChild(toast);

            setTimeout(() => {
                refreshBtn.innerHTML = originalText;
                refreshBtn.style.pointerEvents = "auto";
                refreshBtn.style.opacity = "1";
                if (toast) toast.remove();
            }, 2500);
        } else {
            refreshBtn.style.pointerEvents = "none";
            setTimeout(() => { refreshBtn.style.pointerEvents = "auto"; }, 3000);
            if (typeof refreshMapData === 'function') refreshMapData();
        }
    };
}

const emCancelBtn = document.getElementById('em-cancel-btn');
if (emCancelBtn) {
    emCancelBtn.onclick = function() {
        document.getElementById('emergency-modal').style.display = 'none';
    };
}

const emSubmitBtn = document.getElementById('em-submit-btn');
if (emSubmitBtn) {
    emSubmitBtn.onclick = async function() {
        const team = document.getElementById('em-team').value;
        if (!team || team === "未定") {
            alert("担当隊を選択または手入力してください。");
            return;
        }

        const modal = document.getElementById('emergency-modal');
        const files = document.getElementById('em-photo').files;
        const btn = document.getElementById('em-submit-btn');

        const payload = {
            action: 'emergency_report',
            authCode: getAuthCode(),
            id: modal.dataset.incidentId || "",
            lat: emergencyLatLng.lat,
            lng: emergencyLatLng.lng,
            shape: modal.dataset.shape || "point",
            coords: modal.dataset.coords || "",
            type: document.getElementById('em-type').value,
            team: team,
            status: document.getElementById('em-status').value,
            memo: document.getElementById('em-memo').value,
            photosBase64: []
        };

        btn.innerText = "圧縮中...";
        btn.disabled = true;

        if (files.length > 0) {
            const promises = [];
            for (let i = 0; i < files.length; i++) {
                promises.push(new Promise((resolve) => {
                    const reader = new FileReader();
                    reader.onload = function(e) {
                        const img = new Image();
                        img.onload = function() {
                            const canvas = document.createElement('canvas');
                            const max_size = 1024;
                            let width = img.width;
                            let height = img.height;
                            if (width > height) {
                                if (width > max_size) { height = Math.round(height * max_size / width); width = max_size; }
                            } else {
                                if (height > max_size) { width = Math.round(width * max_size / height); height = max_size; }
                            }
                            canvas.width = width; canvas.height = height;
                            canvas.getContext('2d').drawImage(img, 0, 0, width, height);
                            resolve(canvas.toDataURL('image/jpeg', 0.7));
                        };
                        img.src = e.target.result;
                    };
                    reader.readAsDataURL(files[i]);
                }));
            }
            payload.photosBase64 = await Promise.all(promises);
        }

        btn.innerText = "送信中...";
        sendEmergencyData(payload, btn);
    };
}

function sendEmergencyData(payload, btn) {
    fetch(`${EM_API_URL}?t=${Date.now()}`, {
        method: 'POST',
        redirect: "follow",
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify(payload)
    })
    .then(response => response.json())
    .then(result => {
        if (result && result.authError) {
            handleAuthFailure(result.message);
            return;
        }
        if (result && result.success === false) {
            alert("❌ エラー: " + (result.error || result.message || "保存に失敗しました。"));
            return;
        }
        alert("災害情報を記録しました！");
        document.getElementById('emergency-modal').style.display = 'none';
        if (EmDraw.active) cancelEmergencyDrawing();
        loadEmergencyPins();
    })
    .catch(() => {
        alert("通信エラーが発生しました。");
    })
    .finally(() => {
        btn.innerText = "送信する";
        btn.disabled = false;
    });
}

const emArchiveBtn = document.getElementById('emergency-archive-btn');
if (emArchiveBtn) {
    emArchiveBtn.onclick = function() {
        const confirmText = prompt("【警告】すべての災害事案をアーカイブし、地図をリセットします。\nよろしければ「収束」と入力してください。");
        if (confirmText !== "収束") return;

        const btn = this;
        btn.innerText = "処理中...";
        btn.disabled = true;

        fetch(`${EM_API_URL}?t=${Date.now()}`, {
            method: 'POST',
            redirect: "follow",
            headers: { 'Content-Type': 'text/plain' },
            body: JSON.stringify({ action: 'emergency_archive', authCode: getAuthCode() })
        })
        .then(response => response.json())
        .then(result => {
            if (result && result.authError) {
                handleAuthFailure(result.message);
                return;
            }
            if (result && result.success === false) {
                alert("❌ エラー: " + (result.error || result.message || "実行できませんでした。"));
                return;
            }
            alert("すべての記録をアーカイブしました。");
            if (emergencyMarkers) emergencyMarkers.clearLayers();
        })
        .catch(() => {
            alert("通信エラーが発生しました。");
        })
        .finally(() => {
            btn.innerText = "📁 災害収束（リセット）";
            btn.disabled = false;
        });
    };
}

// --- 「トップへ」ボタンを押した際に記憶をリセットする処理 ---
document.addEventListener('click', function(e) {
    const target = e.target.closest('a, button, div');
    if (target && target.innerText && target.innerText.includes('トップへ')) {
        e.preventDefault();
        e.stopPropagation();
        location.reload();
    }
}, true);

// --- 目標物の写真をGASに送信する処理 ---
window.submitTargetPhoto = function(targetName, safeId) {
    const fileInput = document.getElementById(`input-target-photo-${safeId}`);
    const btn = document.getElementById(`btn-target-${safeId}`);

    if (!fileInput || !fileInput.files || fileInput.files.length === 0) {
        return showMessage("📸 写真を選択してください。");
    }

    btn.innerText = '送信中...（画面を閉じないでください）';
    btn.disabled = true;

    const file = fileInput.files[0];
    const reader = new FileReader();

    reader.onload = async function(e) {
        if (!e.target.result || !e.target.result.includes(',')) {
            showMessage("❌ 写真データの読み込みに失敗しました。");
            btn.innerText = 'スプレッドシートへ送信';
            btn.disabled = false;
            return;
        }

        try {
            const res = await postToGAS({
                action: 'update_target_photo',
                name: targetName,
                mimeType: file.type || 'image/jpeg',
                filename: file.name || 'photo.jpg',
                fileData: e.target.result.split(',')[1]
            });
            if (res.authError) return;
            if (res.success || res.status === "Success") {
                showMessage("✅ 目標物の写真を保存しました！");
                refreshMapData();
            } else {
                showMessage("❌ エラー: " + (res.error || res.message || "原因不明のエラー"));
                btn.innerText = 'スプレッドシートへ送信';
                btn.disabled = false;
            }
        } catch (err) {
            console.error(err);
            showMessage("❌ 通信エラーが発生しました。");
            btn.innerText = 'スプレッドシートへ送信';
            btn.disabled = false;
        }
    };
    reader.readAsDataURL(file);
};
