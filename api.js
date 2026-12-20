// ==========================================
// api.js : GASとの通信・データ連携を専門に扱うファイル（段階認証・お知らせ設定対応）
// ==========================================

const CONFIG = {
    // 最新のGASデプロイURL
    GAS_API_URL: "https://script.google.com/macros/s/AKfycbx7n5ba8e5BVam3wAgE4GdHZlGKBJQilyNUJ9E8r2mRpgJQEcroxumJIhcxmWLV89k6Tg/exec"
};

const AUTH_STORAGE_KEY = "suiri_portal_auth_code_v1";

// 保存済みアクセスコードの取得
window.getAuthCode = function() {
    if (typeof State !== 'undefined' && State.authCode) return State.authCode;
    try { return localStorage.getItem(AUTH_STORAGE_KEY) || ""; } catch (e) { return ""; }
};

// 認証エラー（期限切れ・無効化）時の共通ハンドラ
window.handleAuthFailure = function(msg) {
    try { localStorage.removeItem(AUTH_STORAGE_KEY); } catch (e) {}
    if (typeof State !== 'undefined') {
        State.authCode = "";
        State.authRole = "";
    }
    if (typeof showAuthOverlay === 'function') {
        showAuthOverlay(msg || "アクセスコードが無効か、有効期限が切れました。再度入力してください。");
    } else {
        alert(msg || "認証エラーが発生しました。再読み込みしてください。");
        location.reload();
    }
};

// ★追加：起動時のポータル設定（認証ON/OFF・お知らせID/本文）を取得
window.fetchPortalConfig = async function() {
    const url = `${CONFIG.GAS_API_URL}?action=get_portal_config&t=${Date.now()}`;
    const res = await fetch(url, { method: 'GET', redirect: 'follow', headers: { 'Accept': 'application/json' } });
    if (!res.ok) throw new Error(`通信エラー (${res.status})`);
    return await res.json();
};

// GASへアクセスコードを照合
window.verifyAuthCodeWithGAS = async function(code) {
    const url = `${CONFIG.GAS_API_URL}?action=check_auth&code=${encodeURIComponent(code)}&t=${Date.now()}`;
    const res = await fetch(url, { method: 'GET', redirect: 'follow', headers: { 'Accept': 'application/json' } });
    if (!res.ok) throw new Error(`通信エラー (${res.status})`);
    return await res.json();
};

// キャッシュ回避＋認証コード自動付与URLジェネレーター
function getFetchUrl(baseAction) {
    const code = getAuthCode();
    const codeParam = code ? `&code=${encodeURIComponent(code)}` : "";
    return `${CONFIG.GAS_API_URL}?action=${baseAction}${codeParam}&t=${Date.now()}`;
}

// 共通POSTヘルパー（authCode自動付与・JSONパース安全化・認証エラー検知付き）
window.postToGAS = async function(payload) {
    const bodyWithAuth = Object.assign({}, payload, { authCode: getAuthCode() });
    const res = await fetch(`${CONFIG.GAS_API_URL}?t=${Date.now()}`, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify(bodyWithAuth)
    });
    const text = await res.text();
    let data;
    try {
        data = JSON.parse(text);
    } catch (e) {
        return { success: false, status: "Error", error: "応答の解析に失敗しました。", message: "GASのURLが古い可能性があります。" };
    }
    if (data && data.authError) {
        handleAuthFailure(data.message || data.error);
    }
    return data;
};

// 起動時のデータ一括読み込み処理
async function loadData() {
    try {
        if (!CONFIG.GAS_API_URL || !CONFIG.GAS_API_URL.startsWith("http")) throw new Error("GASのURLが設定されていません。");
        const response = await fetch(getFetchUrl("get_data"), { method: 'GET', redirect: 'follow', headers: { 'Accept': 'application/json' } });
        if (!response.ok) throw new Error(`通信エラー (${response.status})`);

        const textData = await response.text();
        const result = JSON.parse(textData);

        if (result && result.authError) {
            handleAuthFailure(result.message);
            return;
        }

        // ★追加：最新ポータル設定を反映（再表示ボタンの更新）
        if (result.portalConfig && typeof applyPortalConfig === 'function') {
            applyPortalConfig(result.portalConfig);
        }

        State.allData = result.data || [];
        State.targetsData = result.targets || [];
        State.areaMapping = result.mapping || {};
        State.currentFilteredData = [...State.allData];
        State.currentTargetFilteredData = [...State.targetsData];

        State.accessAreasData = result.accessAreas || [];
        if (typeof updateAccessAuthorFilter === 'function') updateAccessAuthorFilter();
        if (typeof renderAccessAreas === 'function') renderAccessAreas();
        // ★追加：受援拠点（県全域専用シート）のデータを格納して描画
        State.aidBasesData = result.aidBases || [];
        if (typeof updateAidBaseFilterButton === 'function') updateAidBaseFilterButton();
        if (typeof renderAidBases === 'function') renderAidBases();
        State.myLogsData = result.myLogs || [];
        if (typeof updateMyLogAuthorFilter === 'function') updateMyLogAuthorFilter();
        if (typeof renderMyLogs === 'function') renderMyLogs();

        document.getElementById('view-count-badge').innerText = `👁️ 閲覧数: ${result.viewCount || 0}`;
        document.getElementById('data-update-date').innerText = `📅 データ最終更新日: ${result.updateDate || "未設定"}`;

        const areas = [...new Set(State.allData.map(row => row["地区"]).filter(a => a))].sort();
        setupAreaDropdowns(areas);

        const jurisdictions = [...new Set(State.targetsData.map(t => t["管轄署"]).filter(Boolean))].sort();
        const testJSelect = document.getElementById('test-jurisdiction-select');
        const searchJSelect = document.getElementById('filter-target-jurisdiction');
        if (testJSelect && testJSelect.options.length <= 1) {
            jurisdictions.forEach(j => { testJSelect.appendChild(new Option(j, j)); searchJSelect.appendChild(new Option(j, j)); });
        }

        const targetTypes = [...new Set(State.targetsData.map(t => t["種別"]).filter(Boolean))].sort();
        const testTSelect = document.getElementById('test-target-type-select');
        const searchTSelect = document.getElementById('filter-target-type');
        if (testTSelect && testTSelect.options.length <= 1) {
            targetTypes.forEach(t => { testTSelect.appendChild(new Option(t, t)); searchTSelect.appendChild(new Option(t, t)); });
        }

        const loadingEl = document.getElementById('loading');
        if (loadingEl) loadingEl.style.display = 'none';

        // 受援ゲスト（guest）ならTOP画面を飛ばしてエマージェンシーモードへ直行
        if (State.authRole === 'guest') {
            if (!isEmergencyMode && typeof activateEmergencyMode === 'function') {
                activateEmergencyMode();
            }
            return;
        }

        if (State.pendingMode) {
            enterApp(State.pendingMode);
        }
    } catch (error) {
        console.error(error);
        document.getElementById('data-update-date').innerText = "📅 データの取得に失敗しました";
        showMessage(`データの読み込みに失敗しました。\n\n【詳細】\n${error.message}`);
        document.getElementById('loading').innerText = "❌ 読み込みエラー";
    }
}

// 現場からの点検結果送信処理
window.submitReport = async function(id) {
    if (!window.confirm("データを送信しますか？\n（※写真が2枚ある場合は、両方セットしてから「OK」を押してください）")) {
        return;
    }

    const btn = document.getElementById("btn-" + id);
    const resultVal = document.getElementById("input-result-" + id).value;
    const errorVal = document.getElementById("input-error-" + id).value;
    const paintVal = document.getElementById("input-paint-" + id).value;
    const commentVal = document.getElementById("input-comment-" + id).value;

    const farFile = document.getElementById("input-far-" + id).files[0];
    const nearFile = document.getElementById("input-near-" + id).files[0];

    btn.disabled = true;
    btn.innerText = "送信中... (写真がある場合は数秒かかります)";
    btn.style.backgroundColor = "#f59e0b";

    try {
        if (farFile || nearFile) {
            const farBase64 = farFile ? await resizeImageBase64(farFile) : null;
            const nearBase64 = nearFile ? await resizeImageBase64(nearFile) : null;

            const postData = await postToGAS({
                action: "upload_photos",
                id: id,
                farImage: farBase64,
                nearImage: nearBase64
            });
            if (postData.status === "Error" || postData.authError) {
                alert("【GASエラー】\n" + postData.message);
                btn.disabled = false; btn.innerText = "スプレッドシートへ送信";
                return;
            }
        }

        const code = getAuthCode();
        const codeParam = code ? `&code=${encodeURIComponent(code)}` : "";
        const requestUrl = `${CONFIG.GAS_API_URL}?action=update${codeParam}&id=${encodeURIComponent(id)}&result=${encodeURIComponent(resultVal)}&error=${encodeURIComponent(errorVal)}&paint=${encodeURIComponent(paintVal)}&comment=${encodeURIComponent(commentVal)}&t=${Date.now()}`;
        const res = await (await fetch(requestUrl, { redirect: 'follow' })).json();

        if (res.authError) {
            handleAuthFailure(res.message);
            return;
        }
        if (res.status === "Success") {
            btn.innerText = "送信完了！";
            btn.style.backgroundColor = "#28a745";
            setTimeout(() => { map.closePopup(); execSearch(true); }, 1500);
        } else {
            alert("【文字データ送信エラー】\n" + res.message);
            btn.disabled = false; btn.innerText = "送信失敗（再試行）";
        }
    } catch (err) {
        alert("送信に失敗しました。\n詳細: " + err.message);
        btn.disabled = false; btn.innerText = "スプレッドシートへ送信";
    }
};

// 不具合・要望の送信処理
window.submitReportForm = async function() {
    const typeVal = document.getElementById("report-type").value;
    const contentVal = document.getElementById("report-content").value.trim();

    if (!contentVal) {
        showMessage("内容を入力してください。");
        return;
    }

    const btn = document.getElementById("submit-report-btn");
    btn.disabled = true;
    btn.innerText = "送信中...";

    const code = getAuthCode();
    const codeParam = code ? `&code=${encodeURIComponent(code)}` : "";
    const requestUrl = `${CONFIG.GAS_API_URL}?action=report${codeParam}&type=${encodeURIComponent(typeVal)}&content=${encodeURIComponent(contentVal)}&t=${Date.now()}`;

    try {
        const res = await (await fetch(requestUrl, { redirect: 'follow' })).json();
        if (res.authError) { handleAuthFailure(res.message); return; }
        if (res.status === "Success") {
            showMessage("報告を送信しました。ご協力ありがとうございます！");
            document.getElementById("report-content").value = "";
            document.getElementById("report-modal").style.display = 'none';
        } else {
            showMessage("送信エラー: " + res.message);
        }
    } catch (err) {
        showMessage("送信に失敗しました。電波状態を確認してください。");
    } finally {
        btn.disabled = false;
        btn.innerText = "送信する";
    }
};

// 画像圧縮（長辺800px・画質70%）
async function resizeImageBase64(file) {
    return new Promise((resolve) => {
        if (!file) { resolve(null); return; }
        const reader = new FileReader();
        reader.onload = function(e) {
            const img = new Image();
            img.onload = function() {
                const canvas = document.createElement('canvas');
                const ctx = canvas.getContext('2d');
                const MAX_SIZE = 800;
                let width = img.width, height = img.height;
                if (width > height) {
                    if (width > MAX_SIZE) { height *= MAX_SIZE / width; width = MAX_SIZE; }
                } else {
                    if (height > MAX_SIZE) { width *= MAX_SIZE / height; height = MAX_SIZE; }
                }
                canvas.width = width; canvas.height = height;
                ctx.drawImage(img, 0, 0, width, height);
                resolve(canvas.toDataURL('image/jpeg', 0.7));
            };
            img.src = e.target.result;
        };
        reader.readAsDataURL(file);
    });
}

// --- 進入可否・マイログ通信（すべて認証コード自動付与） ---
window.saveAccessAreaToGAS     = (payload) => postToGAS(payload);
window.deleteAccessAreaFromGAS = (id)      => postToGAS({ action: 'delete_access_area', id: id });
window.updateAccessAreaInGAS   = (payload) => postToGAS(payload);
window.saveMyLogToGAS          = (payload) => postToGAS(payload);
window.updateMyLogInGAS        = (payload) => postToGAS(payload);
window.deleteMyLogFromGAS      = (id)      => postToGAS({ action: 'delete_my_log', id: id });
