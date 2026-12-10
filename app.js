// ==========================================
// app.js : UIとアプリのメインロジック (State管理・マイログ対応完全版)
// ==========================================

function showMessage(msg) {
    document.getElementById('custom-alert-msg').innerText = msg;
    document.getElementById('custom-alert').style.display = 'flex';
}

function parseLocalDate(dateStr) {
    if (!dateStr || dateStr === "00年00月00日" || dateStr === "0") return new Date(2000, 0, 1);
    let s = String(dateStr).trim(); 
    const parts = s.split(/[-/]/);
    if (parts.length >= 3) { return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10)); }
    let d = new Date(s); return isNaN(d.getTime()) ? new Date(2000, 0, 1) : d;
}

// 🌟 全体の状態管理
const State = {
    allData: [], currentFilteredData: [], targetsData: [], currentTargetFilteredData: [],
    accessAreasData: [], accessAuthorFilter: 'ALL',
    myLogsData: [], myLogAuthorFilter: 'ALL', myLogLevelFilter: 'ALL', // ★マイログ用
    areaMapping: {}, appMode: 'view', searchTab: 'water', isTracking: false,
    currentLocationMarker: null, pendingMode: null
};

// api.js で定義されている loadData を実行
if (CONFIG.GAS_API_URL && CONFIG.GAS_API_URL.indexOf("http") === 0) { loadData(); }

// パスワード入力後にどのモードを開くか覚えておくための変数
let pendingPinMode = 'edit';

window.promptPasscode = function(mode) { 
    pendingPinMode = mode || 'edit'; 
    document.getElementById('pin-input').value = ''; 
    document.getElementById('pin-modal').style.display = 'flex'; 
};
window.closePinModal = function() { document.getElementById('pin-modal').style.display = 'none'; };

// ★変更：マイログモード時は暗証番号「1190」で判定
window.checkPin = function() {
    const inputPin = document.getElementById('pin-input').value;
    const requiredPin = (pendingPinMode === 'my_log') ? '1190' : CONFIG.EDIT_MODE_PIN;
    if (inputPin === requiredPin) { 
        document.getElementById('pin-modal').style.display = 'none'; 
        startApp(pendingPinMode);
    } else {
        showMessage("❌ 暗証番号が違います。");
        document.getElementById('pin-input').value = '';
    }
};

window.toggleForm = function(id) { 
    let form = document.getElementById("form-" + id); 
    form.style.display = (form.style.display === "block") ? "none" : "block"; 
};

function setupAreaDropdowns(areas) {
    let areaDropdown = document.getElementById('filter-area-dropdown');
    areaDropdown.innerHTML = '<label><input type="checkbox" id="area-all-checkbox" checked onchange="toggleAllAreas(this.checked)"> <b>🌐 すべて選択</b></label>';
    areas.forEach(area => { areaDropdown.innerHTML += `<label><input type="checkbox" class="area-checkbox" value="${area}" checked onchange="updateAreaBtnText()"> ${area}</label>`; });
    updateAreaBtnText();
    let testAreaSelect = document.getElementById('test-area-select'); testAreaSelect.innerHTML = '<option value="">すべての地区（広域テスト）</option>';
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

// --- ★変更：アプリ起動時の処理（全モード＆マイログ対応） ---
function enterApp(mode, skipAuthorModal) {
    // マイログ開始時：マイログ用のニックネーム複数選択モーダルを表示
    if (!skipAuthorModal && mode === 'my_log') {
        if (typeof openMyLogAuthorModal === 'function') {
            openMyLogAuthorModal('my_log');
            return;
        }
    }

    // 他4モード開始時：進入可否の登録者複数選択モーダルを表示
    if (!skipAuthorModal && ['view_water', 'view_target', 'edit', 'photo_only'].includes(mode)) {
        if (typeof openAccessAuthorModal === 'function') {
            openAccessAuthorModal(mode);
            return;
        }
    }

    State.appMode = mode; 
    document.getElementById('mode-overlay').style.display = 'none'; 
    document.getElementById('top-info-container').style.display = 'flex'; 
    let badge = document.getElementById('current-mode-badge');
    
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
        
        // いったん地図上のピンをすべてリセット
        if (map.hasLayer(markersGroup)) map.removeLayer(markersGroup);
        if (map.hasLayer(targetMarkersGroup)) map.removeLayer(targetMarkersGroup);

        // モードに応じたピンの配置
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

        // マイログ時は進入可否レイヤーを基本OFF・マイログレイヤーをONにする
        if (mode === 'my_log') {
            if (typeof accessAreasGroup !== 'undefined' && map.hasLayer(accessAreasGroup)) map.removeLayer(accessAreasGroup);
            if (typeof myLogsGroup !== 'undefined' && !map.hasLayer(myLogsGroup)) map.addLayer(myLogsGroup);
        } else {
            if (typeof accessAreasGroup !== 'undefined' && !map.hasLayer(accessAreasGroup)) map.addLayer(accessAreasGroup);
            if (typeof myLogsGroup !== 'undefined' && map.hasLayer(myLogsGroup)) map.removeLayer(myLogsGroup);
        }

        // モードごとの右上UI・サマリー表示切替
        if (typeof toggleAccessControls === 'function') toggleAccessControls(mode !== 'my_log', mode === 'photo_only');
        if (typeof toggleMyLogControls === 'function') toggleMyLogControls(mode === 'my_log');
        if (typeof updateAccessAuthorFilter === 'function') updateAccessAuthorFilter();
        if (typeof renderAccessAreas === 'function') renderAccessAreas();
        if (typeof updateMyLogAuthorFilter === 'function') updateMyLogAuthorFilter();
        if (typeof renderMyLogs === 'function') renderMyLogs();

        map.locate({setView: true, maxZoom: 17}); 
    }, 100);
}

// --- トップページ（モード選択）に戻る処理 ---
window.returnToTop = function() {
    pendingPinMode = 'view';
    State.appMode = 'view';
    
    document.getElementById('mode-overlay').style.display = 'flex';
    document.getElementById('top-info-container').style.display = 'none';
    document.getElementById('list-container').style.display = 'none';
    document.getElementById('search-panel').style.display = 'none';
    
    if (State.isTracking) {
        document.getElementById('gps-btn').click(); 
    }
    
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
    let checkboxes = document.querySelectorAll('.area-checkbox'); let checkedBoxes = document.querySelectorAll('.area-checkbox:checked');
    let btn = document.getElementById('filter-area-btn'); let allCheckbox = document.getElementById('area-all-checkbox');
    if(allCheckbox) { allCheckbox.checked = (checkboxes.length === checkedBoxes.length); }
    if (checkedBoxes.length === checkboxes.length) btn.innerText = '🌐 すべての地区'; else if (checkedBoxes.length === 0) btn.innerText = '⚠️ 地区未選択'; else if (checkedBoxes.length === 1) btn.innerText = '📍 ' + checkedBoxes[0].value; else btn.innerText = `📍 ${checkedBoxes.length}地区を選択中`;
};

// --- 画面を維持したままデータだけを最新に更新する処理 ---
window.refreshMapData = function() {
    let loadingEl = document.getElementById('loading');
    if (loadingEl) {
        loadingEl.style.display = 'block';
        loadingEl.innerText = '📡 最新データを再取得中...';
    }
    map.closePopup();
    if (typeof loadData === 'function') {
        loadData();
    } else {
        showMessage("データ取得機能が見つかりません。");
    }
};

// --- リスト表示関連 ---
function updateListTable(data, type) {
    let thead = document.getElementById('table-head'); let tbody = document.getElementById('table-body'); tbody.innerHTML = ''; 
    document.getElementById('list-count').innerText = data.length; document.getElementById('table-count').innerText = data.length;
    if (type === 'water') {
        thead.innerHTML = '<tr><th>水利番号</th><th>地区</th><th>種別</th><th>区分</th><th>前回調査日</th><th>写真</th><th>要調査</th><th>点検結果</th><th>異常の種類</th><th>コメント</th></tr>';
        
        data.forEach(row => {
            let tr = document.createElement('tr'); 
            let badgeClass = (row["要調査"] === "要点検") ? "badge-alert" : "badge-ok"; 
            let categoryText = isPublicWater(row["水利番号"]) ? "公設" : "私設";
            
            let photoHtml = '<span style="color:#94a3b8; font-size:10px;">未添付</span>';
            let farImg = row["遠景写真"] || row["近景写真"];
            if (farImg) {
                let match = farImg.match(/\/d\/(.*?)\//);
                if (match && match[1]) {
                    let cdnUrl = `https://lh3.googleusercontent.com/d/${match[1]}`;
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
            let color = getTargetColor(row["種別"]);
            let tr = document.createElement('tr'); tr.innerHTML = `<td style="font-weight:bold; color:${color};">${row["名称"]}</td><td>${row["種別"] || "-"}</td><td>${row["管轄署"] || "-"}</td><td>${row["住所"] || "-"}</td>`;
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
    let selectedCategory = document.getElementById('filter-category').value; 
    let selectedAreas = Array.from(document.querySelectorAll('.area-checkbox:checked')).map(cb => cb.value); 
    let isAllAreas = document.querySelectorAll('.area-checkbox').length === selectedAreas.length; 
    let selectedStatus = document.getElementById('filter-status').value; 
    let selectedError = document.getElementById('filter-error').value; 
    let selectedPaint = document.getElementById('filter-paint').value; 
    let keywordWater = document.getElementById('search-text').value.trim().toLowerCase(); 
    let filterDateVal = document.getElementById('filter-date').value; 
    let filterDateCond = document.getElementById('filter-date-cond').value; 
    let filterDateTime = filterDateVal ? parseLocalDate(filterDateVal).getTime() : null;
    
    let filterPhotoEl = document.getElementById('filter-photo');
    let selectedPhoto = filterPhotoEl ? filterPhotoEl.value : "";
    let filterPhotoDateVal = document.getElementById('filter-photo-date') ? document.getElementById('filter-photo-date').value : ""; 
    let filterPhotoDateCond = document.getElementById('filter-photo-date-cond') ? document.getElementById('filter-photo-date-cond').value : "after"; 
    let filterPhotoDateTime = filterPhotoDateVal ? parseLocalDate(filterPhotoDateVal).getTime() : null;

    State.currentFilteredData = State.allData.filter(row => {
        let isPublic = isPublicWater(row["水利番号"]); 
        let matchCategory = (selectedCategory === "") || (selectedCategory === "公設" && isPublic) || (selectedCategory === "私設" && !isPublic); 
        let matchArea = isAllAreas || selectedAreas.includes(row["地区"]); 
        let matchStatus = (selectedStatus === "") || (row["要調査"] === selectedStatus);
        let matchError = true; 
        if (selectedError === "異常あり") matchError = (row["異常の種類"] !== "" && row["異常の種類"] !== "なし"); 
        else if (selectedError !== "") matchError = (row["異常の種類"] === selectedError); 
        let matchPaint = (selectedPaint === "") || (row["塗装レベル"] === selectedPaint);
        let matchDate = true; 
        if (filterDateTime && row["前回調査日"]) { 
            let rowDateTime = parseLocalDate(row["前回調査日"]).getTime(); 
            if (filterDateCond === "before") matchDate = (rowDateTime <= filterDateTime); 
            else if (filterDateCond === "after") matchDate = (rowDateTime >= filterDateTime); 
        }
        let matchKeyword = true; 
        if (keywordWater !== "") matchKeyword = (row["水利番号"] + row["水利種別"] + (row["コメント"] || "")).toLowerCase().includes(keywordWater);
        
        let hasPhoto = !!(row["遠景写真"] || row["近景写真"] || row["写真更新日"]);
        let matchPhoto = true;
        if (selectedPhoto === "あり") matchPhoto = hasPhoto;
        else if (selectedPhoto === "なし") matchPhoto = !hasPhoto;
        let matchPhotoDate = true;
        if (filterPhotoDateTime) {
            if (row["写真更新日"]) {
                let rowPhotoDateTime = parseLocalDate(row["写真更新日"]).getTime();
                if (filterPhotoDateCond === "before") matchPhotoDate = (rowPhotoDateTime <= filterPhotoDateTime);
                else if (filterPhotoDateCond === "after") matchPhotoDate = (rowPhotoDateTime >= filterPhotoDateTime);
            } else {
                matchPhotoDate = false; 
            }
        }
        return matchCategory && matchArea && matchStatus && matchError && matchPaint && matchDate && matchKeyword && matchPhoto && matchPhotoDate;
    });
    renderMarkers(State.currentFilteredData, skipFit);

    let selectedJuri = document.getElementById('filter-target-jurisdiction').value; 
    let selectedType = document.getElementById('filter-target-type').value; 
    let keywordTarget = document.getElementById('filter-target-name').value.trim().toLowerCase();
    
    State.currentTargetFilteredData = State.targetsData.filter(row => {
        let matchJuri = (selectedJuri === "" || row["管轄署"] === selectedJuri); 
        let matchType = (selectedType === "" || row["種別"] === selectedType); 
        let matchKeyword = (keywordTarget === "" || (row["名称"] || "").toLowerCase().includes(keywordTarget));
        return matchJuri && matchType && matchKeyword;
    });
    renderTargetMarkers(State.currentTargetFilteredData, skipFit);

    if (State.searchTab === 'water') {
        updateListTable(State.currentFilteredData, 'water');
    } else {
        updateListTable(State.currentTargetFilteredData, 'target');
    }
    
    if (window.innerWidth <= 600) document.getElementById('search-panel').style.display = 'none';
}

// --- Excel出力機能 ---
window.downloadCSV = function() {
    if (State.searchTab === 'water') {
        if (State.currentFilteredData.length === 0) return showMessage("リストが空です");
        let csvContent = "\uFEFF水利番号,地区,水利種別,設置区分,前回調査日,要調査,点検結果,異常の種類,塗装レベル,コメント\r\n"; State.currentFilteredData.forEach(row => { let catText = isPublicWater(row["水利番号"]) ? "公設" : "私設"; csvContent += [row["水利番号"], row["地区"]||"-", row["水利種別"], catText, row["前回調査日"]||"未実施", row["要調査"], row["点検結果"]||"-", row["異常の種類"]||"-", row["塗装レベル"]||"-", (row["コメント"]||"-").replace(/,/g, "，")].join(",") + "\r\n"; });
        let link = document.createElement("a"); link.href = URL.createObjectURL(new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })); link.download = `地水利点検リスト_${new Date().toISOString().slice(0,10)}.csv`; document.body.appendChild(link); link.click(); document.body.removeChild(link);
    } else {
        if (State.currentTargetFilteredData.length === 0) return showMessage("リストが空です");
        let csvContent = "\uFEFF目標物名称,種別,管轄署,住所\r\n"; State.currentTargetFilteredData.forEach(row => { csvContent += [row["名称"]||"-", row["種別"]||"-", row["管轄署"]||"-", row["住所"]||"-"].join(",") + "\r\n"; });
        let link = document.createElement("a"); link.href = URL.createObjectURL(new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })); link.download = `目標物リスト_${new Date().toISOString().slice(0,10)}.csv`; document.body.appendChild(link); link.click(); document.body.removeChild(link);
    }
};

// --- ★変更：報告書印刷機能（抽出一覧リストと同じシンプルな一覧表レイアウト） ---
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

    // 印刷専用のシンプル一覧レイアウトCSS（A4横向き・各ページにヘッダー自動表示）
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

            // 写真サムネイル（LGWAN対応のGoogle CDN形式を維持）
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
        // 目標物タブ表示時の印刷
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

    // 画像の読み込みを少し待ってから印刷ダイアログを開く
    setTimeout(() => { window.print(); }, 400);
};

// --- DOM読み込み後のイベント設定 ---
document.addEventListener('DOMContentLoaded', () => {
    document.addEventListener('click', function(e) {
        let container = document.getElementById('filter-area-container'); let dropdown = document.getElementById('filter-area-dropdown');
        if (container && dropdown && !container.contains(e.target)) dropdown.style.display = 'none';
    });

    document.getElementById('search-toggle-btn').onclick = function() { let panel = document.getElementById('search-panel'); if (panel.style.display === 'flex') { panel.style.display = 'none'; this.classList.remove('tracking'); } else { panel.style.display = 'flex'; this.classList.add('tracking'); } };
    document.getElementById('search-btn').onclick = function() { execSearch(false); };
    document.getElementById('reset-btn').onclick = function() { 
        if (State.searchTab === 'water') { document.getElementById('filter-category').value = ""; toggleAllAreas(true); document.getElementById('filter-status').value = ""; document.getElementById('filter-error').value = ""; document.getElementById('filter-paint').value = ""; document.getElementById('filter-photo').value = ""; document.getElementById('filter-date').value = ""; document.getElementById('filter-date-cond').value = "before"; document.getElementById('search-text').value = ""; }
        else { document.getElementById('filter-target-jurisdiction').value = ""; document.getElementById('filter-target-type').value = ""; document.getElementById('filter-target-name').value = ""; }
        execSearch(false); 
    };
    
    document.getElementById('list-toggle-btn').onclick = function() {
        let container = document.getElementById('list-container');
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
        let today = new Date(); 
        let mm = ("0" + (today.getMonth() + 1)).slice(-2);
        let dd = ("0" + today.getDate()).slice(-2);
        let todayStr1 = `${today.getFullYear()}/${mm}/${dd}`; 
        let todayStr2 = `${today.getFullYear()}/${today.getMonth() + 1}/${today.getDate()}`; 
        State.currentFilteredData = State.allData.filter(row => row["前回調査日"] === todayStr1 || row["前回調査日"] === todayStr2); 
        renderMarkers(State.currentFilteredData, false); 
        updateListTable(State.currentFilteredData, 'water'); 
        
        document.getElementById('list-container').style.display = 'flex'; 
        if (window.innerWidth <= 600) document.getElementById('search-panel').style.display = 'none'; 
    };

    document.getElementById('gps-btn').onclick = function() {
        let btn = document.getElementById('gps-btn');
        if (State.isTracking) {
            State.isTracking = false; 
            map.stopLocate(); 
            btn.classList.remove('tracking'); 
            btn.innerHTML = '<span class="btn-icon">📍</span><span class="btn-text pc-only">現在地</span><span class="btn-text sp-only">現在地</span>';
        } else {
            State.isTracking = true; 
            btn.classList.add('tracking'); 
            btn.innerHTML = '<span class="btn-icon">🟢</span><span class="btn-text pc-only">追従中</span><span class="btn-text sp-only">追従中</span>';
            map.locate({setView: false, watch: true, enableHighAccuracy: true});
        }
    };

    map.on('locationfound', function(e) {
        if (State.isTracking) {
            map.setView(e.latlng, map.getZoom());
        }
    });
});

// ==========================================
// 🚨 エマージェンシーモード制御（完全版）
// ==========================================
let isEmergencyMode = false;
let emergencyLatLng = null;
let emergencyMarkers = null; 

const EM_API_URL = "https://script.google.com/macros/s/AKfycbxFSNIyJ9hFpbqSDWC8UPpsNdpe1k7E8nri7IZpE7HIXkv7VXmFpTB1J_-uUOkXlBVgcA/exec"; 

function loadEmergencyPins() {
    if (!emergencyMarkers) return;
    emergencyMarkers.clearLayers();

    fetch(EM_API_URL, {
        method: 'POST',
        body: JSON.stringify({ action: 'get_emergency_data' }),
        redirect: "follow"
    })
    .then(response => response.json())
    .then(data => {
        if (Array.isArray(data)) {
            data.forEach(record => {
                let pinColor = record.status === "活動中" ? "yellow" : (record.status === "完了" ? "gray" : "red");
                
                let popupHtml = `<b style="font-size:16px;">${record.type}</b> (${record.status})<br>`;
                popupHtml += `<div style="max-height:120px; overflow-y:auto; font-size:12px; margin:8px 0; padding:5px; background:#f1f5f9; border-radius:5px;">${record.timeline.replace(/\n/g, '<br>')}</div>`;
                
                if (record.photoUrl) {
                    let photoLinks = record.photoUrl.split('\n').filter(url => url.trim() !== '');
                    if (photoLinks.length > 0) {
                        popupHtml += `<div style="display:flex; gap:8px; margin-bottom:12px; overflow-x:auto; padding-bottom:5px;">`;
                        photoLinks.forEach((url, idx) => {
                            let fileId = "";
                            let match = url.match(/id=([^&]+)/);
                            if (match) fileId = match[1];

                            if (fileId) {
                                let cdnUrl = `https://lh3.googleusercontent.com/d/${fileId}`;
                                popupHtml += `
                                <div onclick="openEmergencyPhotoModal('${cdnUrl}')" style="position:relative; width:80px; height:80px; flex-shrink:0; border-radius:8px; overflow:hidden; cursor:pointer; background:#222; box-shadow:0 2px 4px rgba(0,0,0,0.3);">
                                    <div style="position:absolute; top:4px; left:4px; background:rgba(0,0,0,0.6); color:white; font-size:10px; padding:2px 5px; border-radius:4px; z-index:10;">📷 写真${idx+1}</div>
                                    <img src="${cdnUrl}" referrerpolicy="no-referrer" style="width:100%; height:100%; object-fit:cover;">
                                </div>`;
                            }
                        });
                        popupHtml += `</div>`;
                    }
                }
                
                popupHtml += `<button onclick="openEmergencyUpdate('${record.id}', '${record.type}', '${record.status}', ${record.lat}, ${record.lng})" style="width:100%; padding:8px; background:#d32f2f; color:white; border:none; border-radius:5px; font-weight:bold; cursor:pointer;">✏️ この事案を更新・追記</button>`;
                
                L.circleMarker([record.lat, record.lng], {
                    radius: 12, color: 'white', weight: 2, fillColor: pinColor, fillOpacity: 0.9
                }).bindPopup(popupHtml).addTo(emergencyMarkers);
            });
        }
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

window.openEmergencyUpdate = function(id, type, status, lat, lng) {
    emergencyLatLng = { lat: lat, lng: lng };
    document.getElementById('emergency-modal').dataset.incidentId = id;
    document.getElementById('em-type').value = type;
    document.getElementById('em-status').value = status;
    document.getElementById('em-memo').value = "";
    document.getElementById('em-photo').value = "";
    document.getElementById('emergency-modal').style.display = 'flex';
    map.closePopup();
};

window.activateEmergencyMode = function() {
    let pass = prompt("🚨 緊急モードのパスワードを入力してください");
    if (pass !== "1190") {
        alert("パスワードが間違っています。");
        return;
    }
    isEmergencyMode = true;
    document.getElementById('mode-overlay').style.display = 'none';
    
    if (!emergencyMarkers) emergencyMarkers = L.featureGroup().addTo(map);
    
    if (typeof markersGroup !== 'undefined' && map.hasLayer(markersGroup)) map.removeLayer(markersGroup);
    if (document.getElementById('search-panel')) document.getElementById('search-panel').style.display = 'none';
    
    document.getElementById('emergency-crosshair').style.display = 'block';
    document.getElementById('emergency-archive-btn').style.display = 'block';
    document.getElementById('emergency-action-panel').style.display = 'block';
    
    let toggleBtn = document.getElementById('emergency-toggle-btn');
    if (toggleBtn) {
        toggleBtn.style.display = 'block';
        toggleBtn.style.backgroundColor = "#424242"; 
        toggleBtn.innerText = "✖ 終了して戻る";
        toggleBtn.onclick = function() { location.reload(); };
    }

    loadEmergencyPins();
};
    
let refreshBtn = document.querySelector('button[onclick="refreshMapData()"]');
if(refreshBtn) {
    refreshBtn.onclick = function(e) {
        e.preventDefault();
        if (refreshBtn.style.pointerEvents === "none") return;
        
        if (isEmergencyMode) {
            let originalText = refreshBtn.innerHTML;
            refreshBtn.innerHTML = "⏳ 取得中...";
            refreshBtn.style.pointerEvents = "none";
            refreshBtn.style.opacity = "0.7";
            
            loadEmergencyPins();
            
            let toast = document.createElement('div');
            toast.innerText = "最新の災害情報を取得しました";
            toast.style.cssText = "position:fixed; top:20px; left:50%; transform:translateX(-50%); background:#4caf50; color:white; padding:10px 20px; border-radius:30px; z-index:10000; font-weight:bold; box-shadow:0 4px 6px rgba(0,0,0,0.3);";
            document.body.appendChild(toast);
            
            setTimeout(() => {
                refreshBtn.innerHTML = originalText;
                refreshBtn.style.pointerEvents = "auto";
                refreshBtn.style.opacity = "1";
                if(toast) toast.remove();
            }, 2500);
        } else {
            refreshBtn.style.pointerEvents = "none";
            setTimeout(() => { refreshBtn.style.pointerEvents = "auto"; }, 3000);
            if (typeof refreshMapData === 'function') {
                refreshMapData();
            }
        }
    };
}

document.getElementById('emergency-record-btn').onclick = function() {
    emergencyLatLng = map.getCenter(); 
    document.getElementById('emergency-modal').dataset.incidentId = "";
    document.getElementById('em-memo').value = ""; 
    document.getElementById('em-photo').value = "";
    document.getElementById('emergency-modal').style.display = 'flex';
};

document.getElementById('em-cancel-btn').onclick = function() {
    document.getElementById('emergency-modal').style.display = 'none';
};

document.getElementById('em-submit-btn').onclick = async function() {
    let team = document.getElementById('em-team').value;
    if (!team || team === "未定") {
        alert("担当隊を選択または手入力してください。");
        return;
    }

    let fileInput = document.getElementById('em-photo');
    let files = fileInput.files;
    let btn = document.getElementById('em-submit-btn');

    let payload = {
        action: 'emergency_report',
        id: document.getElementById('emergency-modal').dataset.incidentId || "",
        lat: emergencyLatLng.lat,
        lng: emergencyLatLng.lng,
        type: document.getElementById('em-type').value,
        team: team,
        status: document.getElementById('em-status').value,
        memo: document.getElementById('em-memo').value,
        photosBase64: []
    };

    btn.innerText = "圧縮中...";
    btn.disabled = true;

    if (files.length > 0) {
        let promises = [];
        for (let i = 0; i < files.length; i++) {
            promises.push(new Promise((resolve) => {
                let reader = new FileReader();
                reader.onload = function(e) {
                    let img = new Image();
                    img.onload = function() {
                        let canvas = document.createElement('canvas');
                        let max_size = 1024;
                        let width = img.width;
                        let height = img.height;

                        if (width > height) {
                            if (width > max_size) { height = Math.round(height * max_size / width); width = max_size; }
                        } else {
                            if (height > max_size) { width = Math.round(width * max_size / height); height = max_size; }
                        }

                        canvas.width = width; canvas.height = height;
                        let ctx = canvas.getContext('2d');
                        ctx.drawImage(img, 0, 0, width, height);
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

function sendEmergencyData(payload, btn) {
    fetch(EM_API_URL, {
        method: 'POST',
        body: JSON.stringify(payload),
        redirect: "follow"
    })
    .then(response => response.json())
    .then(result => {
        alert("災害情報を記録しました！");
        document.getElementById('emergency-modal').style.display = 'none';
        btn.innerText = "送信する";
        btn.disabled = false;
        loadEmergencyPins();
    })
    .catch(error => {
        alert("通信エラーが発生しました。");
        btn.innerText = "送信する";
        btn.disabled = false;
    });
}

document.getElementById('emergency-archive-btn').onclick = function() {
    let confirmText = prompt("【警告】すべての災害事案をアーカイブし、地図をリセットします。\nよろしければ「収束」と入力してください。");
    if (confirmText !== "収束") {
        return;
    }
    
    let btn = this;
    btn.innerText = "処理中...";
    btn.disabled = true;

    fetch(EM_API_URL, {
        method: 'POST',
        body: JSON.stringify({ action: 'emergency_archive' }),
        redirect: "follow"
    })
    .then(response => response.json())
    .then(result => {
        alert("すべての記録をアーカイブしました。");
        if (emergencyMarkers) emergencyMarkers.clearLayers(); 
        btn.innerText = "📁 災害収束（リセット）";
        btn.disabled = false;
    })
    .catch(error => {
        alert("通信エラーが発生しました。");
        btn.innerText = "📁 災害収束（リセット）";
        btn.disabled = false;
    });
};

// --- 「トップへ」ボタンを押した際に記憶を完全にリセットする処理 ---
document.addEventListener('click', function(e) {
    let target = e.target.closest('a, button, div'); 
    if (target && target.innerText && target.innerText.includes('トップへ')) {
        e.preventDefault();
        e.stopPropagation();
        location.reload();
    }
}, true);

// --- 目標物の写真をGASに送信する処理（undefined対策版） ---
window.submitTargetPhoto = function(targetName, safeId) {
    let fileInput = document.getElementById(`input-target-photo-${safeId}`);
    let btn = document.getElementById(`btn-target-${safeId}`);
    
    if (!fileInput || !fileInput.files || fileInput.files.length === 0) {
        return showMessage("📸 写真を選択してください。");
    }

    btn.innerText = '送信中...（画面を閉じないでください）';
    btn.disabled = true;

    let file = fileInput.files[0];
    let reader = new FileReader();
    
    reader.onload = function(e) {
        if (!e.target.result || !e.target.result.includes(',')) {
            showMessage("❌ 写真データの読み込みに失敗しました。");
            btn.innerText = 'スプレッドシートへ送信';
            btn.disabled = false;
            return;
        }

        let base64Data = e.target.result.split(',')[1];
        let payload = {
            action: 'update_target_photo',
            name: targetName,
            mimeType: file.type || 'image/jpeg',
            filename: file.name || 'photo.jpg',
            fileData: base64Data
        };

        fetch(CONFIG.GAS_API_URL, {
            method: 'POST',
            body: JSON.stringify(payload)
        })
        .then(res => res.json())
        .then(res => {
            if (res.success || res.status === "Success") {
                showMessage("✅ 目標物の写真を保存しました！");
                refreshMapData(); 
            } else {
                let errMsg = res.error || res.message || "原因不明のエラー";
                showMessage("❌ エラー: " + errMsg);
                btn.innerText = 'スプレッドシートへ送信';
                btn.disabled = false;
            }
        })
        .catch(err => {
            console.error(err);
            showMessage("❌ 通信エラーが発生しました。");
            btn.innerText = 'スプレッドシートへ送信';
            btn.disabled = false;
        });
    };
    reader.readAsDataURL(file);
};
