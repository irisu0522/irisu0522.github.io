// ==========================================
// map.js : Leaflet地図の制御・描画を専門に扱うファイル（受援拠点・マイログ対応 リファクタリング版）
// ==========================================

// --- 地図タイルの設定 ---
const googleRoad = L.tileLayer('https://mt1.google.com/vt/lyrs=m&hl=ja&x={x}&y={y}&z={z}', { attribution: '© Google', maxZoom: 21 });
const googleSatellite = L.tileLayer('https://mt1.google.com/vt/lyrs=y&hl=ja&x={x}&y={y}&z={z}', { attribution: '© Google', maxZoom: 21 });
const gsiStd = L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png', { attribution: "<a href='https://maps.gsi.go.jp/development/ichiran.html' target='_blank'>国土地理院</a>", maxZoom: 18 });
const gsiPale = L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png', { attribution: "<a href='https://maps.gsi.go.jp/development/ichiran.html' target='_blank'>国土地理院</a>", maxZoom: 18 });

// --- 地図の初期化 ---
const map = L.map('map', { center: [34.2305, 135.1705], zoom: 14, layers: [googleRoad] });

// --- クラスターグループの設定 ---
let markersGroup = L.markerClusterGroup({ disableClusteringAtZoom: 16, maxClusterRadius: 50 });
let targetMarkersGroup = L.markerClusterGroup({ disableClusteringAtZoom: 16, maxClusterRadius: 60 });

// --- レイヤー階層（zIndex）の整理：下から 地区(320) → 受援拠点(335) → 進入可否(350) → マイログ(360) ---
map.createPane('districtPane');
map.getPane('districtPane').style.zIndex = 320;

map.createPane('basePane');
map.getPane('basePane').style.zIndex = 335; // ★修正：accessPane(350)より背面に配置

map.createPane('accessPane');
map.getPane('accessPane').style.zIndex = 350;

map.createPane('myLogPane');
map.getPane('myLogPane').style.zIndex = 360;

// --- オーバーレイグループ ---
let accessAreasGroup = L.featureGroup().addTo(map);
let aidBasesGroup = L.featureGroup();                             // ★変更：初期OFF（エマージェンシー時のみ自動ON・通常時は手動ON可）
let aidBasesManualLayer = L.featureGroup().addTo(aidBasesGroup);  // 進入可否シートの手描き拠点
let aidBasesSheetLayer  = L.featureGroup().addTo(aidBasesGroup);  // 受援拠点専用シート（県全域）
let myLogsGroup = L.featureGroup();                               // 初期OFF・マイログモード時に自動ON

// ★追加：受援拠点（県全域・多数描画）用の軽量Canvasレンダラー
const aidBaseCanvasRenderer = L.canvas({ pane: 'basePane', padding: 0.5 });
// --- レイヤーコントロールの追加（全モードでチェックボックス切替可能） ---
const baseMaps = {
    "Google マップ": googleRoad,
    "Google 航空写真": googleSatellite,
    "地理院地図 (標準)": gsiStd,
    "地理院地図 (淡色：見易い)": gsiPale
};
const overlays = {
    "🚰 水利ピン": markersGroup,
    "📍 目標物ラベル": targetMarkersGroup,
    "🚒 進入可否・通り・地区": accessAreasGroup,
    "⛺ 受援拠点": aidBasesGroup, // ★追加：全モードでチェックボックスON/OFF可能
    "🏃 マイログ": myLogsGroup
};
L.control.layers(baseMaps, overlays, { position: 'topright' }).addTo(map);

// --- 凡例（Legend）とテストモード起動の隠しコマンド ---
const legend = L.control({ position: 'bottomleft' });
legend.onAdd = function() {
    const div = L.DomUtil.create('div', 'info legend');
    div.innerHTML = `
        <div style="background: rgba(255,255,255,0.9); padding: 8px; border-radius: 5px; box-shadow: 0 0 15px rgba(0,0,0,0.2); font-size: 11px; margin-bottom: 20px; margin-left: 10px; cursor: pointer;">
            <b style="font-size:12px; color:#1e293b;">📍 ピンの見方</b><br>
            <span style="color:#ff3b30; font-size:14px;">●</span> 消火栓<br>
            <span style="color:#007aff; font-size:14px;">■</span> 防火水槽<br>
            <span style="color:#ffcc00; font-weight:bold;">⚠️</span> 点滅は「要点検」
        </div>
    `;
    L.DomEvent.disableClickPropagation(div);

    // 隠しコマンド（3回タップでテストモード）
    let tapCount = 0;
    let lastTap = 0;
    div.addEventListener('click', function() {
        const now = Date.now();
        if (now - lastTap < 500) {
            tapCount++;
            if (tapCount === 3) {
                if (State.appMode !== 'test') document.getElementById('test-setup-modal').style.display = 'flex';
                tapCount = 0;
            }
        } else {
            tapCount = 1;
        }
        lastTap = now;
    });
    return div;
};
legend.addTo(map);

// --- GPSトラッキングのイベント設定 ---
map.on('locationfound', function(e) {
    if (State.currentLocationMarker) map.removeLayer(State.currentLocationMarker);
    State.currentLocationMarker = L.circleMarker(e.latlng, {
        radius: 8,
        fillColor: State.isTracking ? "#28a745" : "#007bff",
        color: "#ffffff",
        weight: 2,
        opacity: 1,
        fillOpacity: 0.9
    }).addTo(map).bindPopup("<b>現在地</b>");
});

map.on('dragstart', function() {
    if (State.isTracking) {
        State.isTracking = false;
        map.stopLocate();
        const btn = document.getElementById('gps-btn');
        btn.classList.remove('tracking');
        btn.innerHTML = '<span class="btn-icon">📍</span><span class="btn-text pc-only">現在地</span><span class="btn-text sp-only">現在地</span>';
    }
});

// --- 共通ヘルパー関数 ---
function isPublicWater(suiriNumber) {
    const str = String(suiriNumber || "");
    if (!str || !str.includes("-")) return true;
    const parts = str.split("-");
    return parts.length > 1 && parts[1].trim().length > 0 && parts[1].trim().charAt(0) !== "6";
}

function getTargetColor(type) {
    if (!type) return '#64748b';
    if (type.includes('交差点')) return '#3b82f6';
    if (type.includes('幼') || type.includes('保') || type.includes('学')) return '#ec4899';
    if (type.includes('ヘリ') || type.includes('消防')) return '#f59e0b';
    if (type.includes('病院') || type.includes('医療') || type.includes('医大')) return '#10b981';
    if (type.includes('警察') || type.includes('交番')) return '#8b5cf6';
    return '#64748b';
}

// Googleドライブの共有URLをLGWAN対応の直接画像表示用URL（Google CDN）に変換
function getDriveImageUrl(url) {
    if (!url) return "";
    const match = url.match(/\/d\/(.*?)\//);
    return (match && match[1]) ? `https://lh3.googleusercontent.com/d/${match[1]}` : url;
}

function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

// 図形（線・円・多角形）の中心座標を算出する共通ヘルパー
function getShapeCenter(shape, coords, layer) {
    if (shape === 'line' && Array.isArray(coords) && coords.length >= 2) {
        let totalDist = 0;
        const segDists = [];
        for (let i = 1; i < coords.length; i++) {
            const d = map.distance(coords[i - 1], coords[i]);
            segDists.push(d);
            totalDist += d;
        }
        const halfDist = totalDist / 2;
        let acc = 0;
        for (let i = 0; i < segDists.length; i++) {
            if (acc + segDists[i] >= halfDist && segDists[i] > 0) {
                const ratio = (halfDist - acc) / segDists[i];
                return [
                    coords[i][0] + (coords[i + 1][0] - coords[i][0]) * ratio,
                    coords[i][1] + (coords[i + 1][1] - coords[i][1]) * ratio
                ];
            }
            acc += segDists[i];
        }
        return coords[0];
    }
    if (shape === 'circle') return coords;
    if (shape === 'polygon' && layer) return layer.getBounds().getCenter();
    return null;
}

// --- 水利ピンの描画処理 ---
function renderMarkers(dataToRender, skipFit) {
    markersGroup.clearLayers();
    if (State.appMode === 'test') return;

    dataToRender.forEach(function(row) {
        if (!row["緯度"] || !row["経度"]) return;

        const isAlert = (row["要調査"] === "要点検");
        let className = (row["水利種別"] === "消火栓") ? "marker-hydrant" : "marker-tank";
        if (isAlert) className += " alert-marker";

        const customIcon = L.divIcon({ className: className, iconSize: [24, 24], iconAnchor: [12, 12] });
        const categoryText = isPublicWater(row["水利番号"]) ? "公設" : "私設";
        const farImageUrl = getDriveImageUrl(row["遠景写真"]);
        const nearImageUrl = getDriveImageUrl(row["近景写真"]);

        let popupContent = `<div class="popup-title">${row["水利種別"]} (${row["水利番号"]})</div>${isAlert ? `<div class="popup-alert">⚠️ 要点検</div>` : ''}<table class="popup-table"><tr><th>地区</th><td>${row["地区"] || "-"}</td></tr><tr><th>区分</th><td>${categoryText}</td></tr><tr><th>前回点検</th><td>${row["前回調査日"] || "未実施"}</td></tr><tr><th>写真更新</th><td>${row["写真更新日"] || "未添付"}</td></tr><tr><th>点検結果</th><td>${row["点検結果"] || "未入力"}</td></tr><tr><th>異常の種類</th><td>${row["異常の種類"] || "-"}</td></tr><tr><th>塗装レベル</th><td>${row["塗装レベル"] || "-"}</td></tr><tr><th>コメント</th><td>${row["コメント"] || "-"}</td></tr></table>`;

        if (farImageUrl || nearImageUrl) {
            const photoDateStr = row["写真更新日"] ? `<span style="font-size:9px; font-weight:normal;">(${row["写真更新日"]})</span>` : "";
            popupContent += `<div style="display: flex; gap: 5px; margin-top: 10px; flex-wrap: wrap;">`;
            if (farImageUrl) {
                popupContent += `<div style="flex: 1; min-width: 45%;"><div style="font-size: 10px; color: #666; margin-bottom: 2px;">📸 遠景 ${photoDateStr}</div><img src="${farImageUrl}" referrerpolicy="no-referrer" style="width: 100%; border-radius: 4px; border: 1px solid #ddd; cursor: pointer;" onclick="openImageModal('${farImageUrl}')" onerror="this.parentNode.style.display='none'"></div>`;
            }
            if (nearImageUrl) {
                popupContent += `<div style="flex: 1; min-width: 45%;"><div style="font-size: 10px; color: #666; margin-bottom: 2px;">📸 近景 ${photoDateStr}</div><img src="${nearImageUrl}" referrerpolicy="no-referrer" style="width: 100%; border-radius: 4px; border: 1px solid #ddd; cursor: pointer;" onclick="openImageModal('${nearImageUrl}')" onerror="this.parentNode.style.display='none'"></div>`;
            }
            popupContent += `</div>`;
        }

        if (State.appMode === 'edit' || State.appMode === 'photo_only') {
            const isPhotoMode = (State.appMode === 'photo_only');
            popupContent += `
            <button class="form-toggle" onclick="toggleForm('${row["水利番号"]}')">${isPhotoMode ? '📸 写真を追加する' : '✏️ 点検結果を入力する'}</button>
            <div class="input-form" id="form-${row["水利番号"]}">
                <div style="${isPhotoMode ? 'display:none;' : ''}">
                    <div class="form-group">
                        <label>点検結果</label>
                        <select id="input-result-${row["水利番号"]}">
                            <option value="写真のみ追加" ${isPhotoMode ? 'selected' : ''}>📸 写真のみ追加（点検日は更新しない）</option>
                            <option value="点検済（良好）" ${!isPhotoMode ? 'selected' : ''}>✅ 点検済（良好）</option>
                            <option value="要調査">⚠️ 要調査（要対応）</option>
                        </select>
                    </div>
                    <div class="form-group">
                        <label>異常の種類</label>
                        <select id="input-error-${row["水利番号"]}">
                            <option value="異常なし">✅ 異常なし</option>
                            <option value="蓋開閉困難">🔧 蓋開閉困難</option>
                            <option value="土没">🍂 土没</option>
                            <option value="水没">💧 水没</option>
                            <option value="バルブ不良">⚙️ バルブ不良</option>
                            <option value="陥没 (大)">🕳️ 陥没 (大)</option>
                            <option value="陥没 (小)">🕳️ 陥没 (小)</option>
                            <option value="塗装剥がれ">🎨 塗装剥がれ</option>
                            <option value="塗装間違い">❌ 塗装間違い</option>
                            <option value="その他">❓ その他</option>
                        </select>
                    </div>
                    <div class="form-group">
                        <label>塗装レベル</label>
                        <select id="input-paint-${row["水利番号"]}"><option value="100%">100%</option><option value="50%">50%</option><option value="0%">0%</option></select>
                    </div>
                    <div class="form-group">
                        <label>コメント</label>
                        <input type="text" id="input-comment-${row["水利番号"]}" placeholder="状況など">
                    </div>
                </div>
                <div class="form-group" style="margin-top:10px;">
                    <label style="color:#0369a1;">📸 遠景写真（全体）</label>
                    <input type="file" id="input-far-${row['水利番号']}" accept="image/*" style="font-size:11px; padding:5px; background:#fff; border:1px solid #ccc; width:100%; box-sizing:border-box;">
                </div>
                <div class="form-group">
                    <label style="color:#0369a1;">📸 近景写真（異常箇所）</label>
                    <input type="file" id="input-near-${row['水利番号']}" accept="image/*" style="font-size:11px; padding:5px; background:#fff; border:1px solid #ccc; width:100%; box-sizing:border-box;">
                </div>
                <button class="form-submit-btn" id="btn-${row["水利番号"]}" onclick="submitReport('${row["水利番号"]}')">スプレッドシートへ送信</button>
            </div>
            `;
        }

        L.marker([row["緯度"], row["経度"]], { icon: customIcon }).bindPopup(popupContent, { closeOnClick: false, autoClose: false }).addTo(markersGroup);
    });

    if (!skipFit && State.searchTab === 'water' && markersGroup.getLayers().length > 0) {
        map.fitBounds(markersGroup.getBounds(), { padding: [50, 50], maxZoom: 17 });
    }
}

// --- 目標物ピンの描画処理（undefined対策版） ---
function renderTargetMarkers(dataToRender, skipFit) {
    targetMarkersGroup.clearLayers();
    if (State.appMode === 'test') return;

    dataToRender.forEach(function(row) {
        if (!row["緯度"] || !row["経度"]) return;

        const color = getTargetColor(row["種別"]);
        const iconHtml = `<div class="marker-target-wrapper"><div class="marker-target-label" style="border-left: 4px solid ${color}; color: #0f172a; border-color: ${color};">${row["名称"]}</div></div>`;
        const customIcon = L.divIcon({ className: 'marker-target-container', html: iconHtml, iconSize: [0, 0] });

        const photoDateDisplay = (row["写真更新日"] && row["写真更新日"] !== "undefined") ? row["写真更新日"] : "未添付";
        let popupContent = `<div class="popup-title target" style="border-bottom-color:${color};">${row["名称"]}</div><table class="popup-table"><tr><th>種別</th><td>${row["種別"] || "-"}</td></tr><tr><th>管轄署</th><td>${row["管轄署"] || "-"}</td></tr><tr><th>住所</th><td>${row["住所"] || "-"}</td></tr><tr><th>写真更新</th><td>${photoDateDisplay}</td></tr></table>`;

        if (row["写真"] && row["写真"] !== "undefined") {
            const targetImgUrl = getDriveImageUrl(row["写真"]);
            if (targetImgUrl && targetImgUrl !== "undefined") {
                const photoDateStr = (row["写真更新日"] && row["写真更新日"] !== "undefined") ? `<span style="font-size:9px; font-weight:normal;">(${row["写真更新日"]})</span>` : "";
                popupContent += `<div style="margin-top: 10px;"><div style="font-size: 10px; color: #666; margin-bottom: 2px;">📸 写真 ${photoDateStr}</div><img src="${targetImgUrl}" referrerpolicy="no-referrer" style="width: 100%; border-radius: 4px; border: 1px solid #ddd; cursor: pointer;" onclick="openImageModal('${targetImgUrl}')" onerror="this.parentNode.style.display='none'"></div>`;
            }
        }

        if (State.appMode === 'edit' || State.appMode === 'photo_only') {
            const safeId = String(row["名称"]).replace(/[^a-zA-Z0-9ぁ-んァ-ヶ亜-熙]/g, "") || "unknown";
            popupContent += `
            <button class="form-toggle" onclick="toggleForm('target-${safeId}')">📸 写真を追加する</button>
            <div class="input-form" id="form-target-${safeId}">
                <div class="form-group">
                    <label style="color:#0369a1;">📸 目標物の写真</label>
                    <input type="file" id="input-target-photo-${safeId}" accept="image/*" style="font-size:11px; padding:5px; background:#fff; border:1px solid #ccc; width:100%; box-sizing:border-box;">
                </div>
                <button class="form-submit-btn" id="btn-target-${safeId}" onclick="submitTargetPhoto('${row["名称"]}', '${safeId}')">スプレッドシートへ送信</button>
            </div>
            `;
        }

        L.marker([row["緯度"], row["経度"]], { icon: customIcon, zIndexOffset: 1000 }).bindPopup(popupContent, { closeOnClick: false, autoClose: false }).addTo(targetMarkersGroup);
    });

    if (!skipFit && State.searchTab === 'target' && targetMarkersGroup.getLayers().length > 0) {
        map.fitBounds(targetMarkersGroup.getBounds(), { padding: [50, 50], maxZoom: 16 });
    }
}

// --- テスト用の特殊マーカー描画処理 ---
function renderTargetMarkersForTest(centerLatLng) {
    targetMarkersGroup.clearLayers();
    const pool = State.targetsData.filter(row => {
        if (!row["緯度"] || !row["経度"]) return false;
        return map.distance(centerLatLng, L.latLng(row["緯度"], row["経度"])) < 1500;
    });

    pool.forEach(function(row) {
        const color = getTargetColor(row["種別"]);
        const safeName = (row["名称"] || "").replace(/'/g, "\\'");
        const iconHtml = `<div class="marker-target-wrapper"><div class="marker-target-label test-hidden-label" onclick="this.innerText='${safeName}'; this.style.borderColor='${color}'; this.style.borderLeft='4px solid ${color}'; this.style.color='#0f172a'; this.classList.remove('test-hidden-label'); event.stopPropagation();"></div></div>`;
        const customIcon = L.divIcon({ className: 'marker-target-container', html: iconHtml, iconSize: [0, 0] });
        const marker = L.marker([row["緯度"], row["経度"]], { icon: customIcon, zIndexOffset: 900 }).addTo(targetMarkersGroup);
        TestManager.elements.push(marker);
    });
}

// --- 画像を画面いっぱいに拡大表示する機能 ---
function openImageModal(imgUrl) {
    let modal = document.getElementById('image-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'image-modal';
        modal.style.cssText = 'display:none; position:fixed; z-index:9999; left:0; top:0; width:100%; height:100%; background-color:rgba(0,0,0,0.8); align-items:center; justify-content:center; flex-direction:column;';
        modal.innerHTML = `
            <span style="position:absolute; top:20px; right:30px; color:white; font-size:35px; font-weight:bold; cursor:pointer;" onclick="document.getElementById('image-modal').style.display='none'">&times;</span>
            <img id="image-modal-img" referrerpolicy="no-referrer" style="max-width:95%; max-height:85%; object-fit:contain; border-radius:8px; box-shadow: 0 4px 15px rgba(0,0,0,0.5);">
        `;
        modal.addEventListener('click', function(e) {
            if (e.target === modal) modal.style.display = 'none';
        });
        document.body.appendChild(modal);
    }
    document.getElementById('image-modal-img').src = imgUrl;
    modal.style.display = 'flex';
}

// ==========================================
// 🚒 進入可否・通り・地区・受援拠点 描画・作図・編集機能
// ==========================================

const ACCESS_CATEGORIES = {
    // グループ1：進入可否・冠水
    blue:       { group: 'access',   label: '🔵 大型車両可能',       color: '#2563eb', placeholder: '例：見た目は狭いが大型進入可' },
    green:      { group: 'access',   label: '🟢 中型車両可能',       color: '#16a34a', placeholder: '例：中型ポンプ車まで進入可' },
    yellow:     { group: 'access',   label: '🟡 救急車ギリギリ',     color: '#f59e0b', placeholder: '例：幅員2.1m・夜間路駐注意' },
    red:        { group: 'access',   label: '🔴 車両進入不能',       color: '#dc2626', placeholder: '例：幅員1.5m・ホース延長のみ' },
    flood:      { group: 'access',   label: '🌊 冠水箇所（注意）',   color: '#06b6d4', dashArray: '8, 6', placeholder: '例：大雨時にアンダーパス冠水・通行不可' },
    purple:     { group: 'access',   label: '🟣 その他（自由）',     color: '#9333ea', placeholder: '例：奥の空き地で転回可能' },
    // グループ2：地図情報（通り・地区）
    pink:       { group: 'mapinfo',  label: '🩷 通り名・幹線道路',   color: '#ec4899', isHighlighter: true, showLabel: true, placeholder: '例：けやき大通り（1行目が地図にラベル表示されます）' },
    district:   { group: 'mapinfo',  label: '🗺️ 地区エリア',         color: '#0f766e', isDistrict: true, showLabel: true, placeholder: '例：宮地区（1行目がバッジ表示＆自動で色分けされます）' },
    // グループ3：緊急消防援助隊 受援拠点（不要なものは1行削除で調整可能）
    base_land:  { group: 'aidbase',  label: '⛺ 陸上隊進出拠点',     color: '#ea580c', icon: '⛺', isAidBase: true, showLabel: true, placeholder: '例：紀三井寺公園\n収容500台・進入:海南IC/R42・073-444-7565' },
    base_water: { group: 'aidbase',  label: '⚓ 水上小隊進出拠点',   color: '#0369a1', icon: '⚓', isAidBase: true, showLabel: true, placeholder: '例：和歌山本港（西浜第3岸壁）\n目標:南海フェリーターミナル' },
    base_camp:  { group: 'aidbase',  label: '🏕️ 宿営・宿泊場所',     color: '#0f766e', icon: '🏕️', isAidBase: true, showLabel: true, placeholder: '例：和歌山競輪場\nAP舗装・水道10・トイレ10・駐車50台' },
    base_heli:  { group: 'aidbase',  label: '🚁 航空拠点・ヘリ場',   color: '#1e293b', icon: '🚁', isAidBase: true, showLabel: true, placeholder: '例：コスモパーク加太（FB）\n最大駐機9機・給油30,000L・照明有' },
    base_fuel:  { group: 'aidbase',  label: '⛽ 燃料補給（陸・水）', color: '#b45309', icon: '⛽', isAidBase: true, showLabel: true, placeholder: '例：セルフ和歌山インター\nガソリン144kl・軽油16kl・073-472-4223' },
    base_hq:    { group: 'aidbase',  label: '🏛️ 調整・指揮本部',     color: '#9f1239', icon: '🏛️', isAidBase: true, showLabel: true, placeholder: '例：県調整本部（県庁南別館）\n連絡先:073-441-2262' }
};

const ACCESS_CATEGORY_GROUPS = [
    { key: 'access',  title: '🚒 進入可否・冠水' },
    { key: 'mapinfo', title: '🗺️ 地図情報（通り・地区）' },
    { key: 'aidbase', title: '⛺ 緊急消防援助隊 受援拠点' }
];

// 地区名から自動で8色のパレットを割り当てる関数
const DISTRICT_PALETTE = [
    '#2563eb', '#059669', '#d97706', '#7c3aed',
    '#db2777', '#0891b2', '#65a30d', '#ea580c'
];

function getDistrictColor(name) {
    const str = String(name || '').trim();
    if (!str) return DISTRICT_PALETTE[0];
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
    }
    return DISTRICT_PALETTE[hash % DISTRICT_PALETTE.length];
}

const ACCESS_FILTER_STORAGE_KEY = 'suiri_access_author_filter_v2';
let accessFilterInitialized = false;

function ensureAccessFilterLoaded() {
    if (accessFilterInitialized || typeof State === 'undefined') return;
    accessFilterInitialized = true;
    try {
        const raw = localStorage.getItem(ACCESS_FILTER_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed === 'ALL' || Array.isArray(parsed)) {
                State.accessAuthorFilter = parsed;
                return;
            }
        }
    } catch (e) {}
    State.accessAuthorFilter = 'ALL';
}

// --- 右上コントロール（複数選択ボタン＆作図ボタン） ---
const accessControl = L.control({ position: 'topright' });
accessControl.onAdd = function() {
    const div = L.DomUtil.create('div', 'access-map-controls');
    div.style.cssText = 'display:flex; flex-direction:column; gap:6px; align-items:flex-end; margin-top:6px;';
    div.innerHTML = `
        <button id="access-author-filter-btn" onclick="openAccessAuthorModal(null)"
            style="background:#fff; color:#1e293b; border:2px solid #cbd5e1; border-radius:6px; padding:7px 10px; font-size:12px; font-weight:bold; box-shadow:0 2px 6px rgba(0,0,0,0.2); cursor:pointer;">
            🚒 作図表示: 全員
        </button>
        <button id="access-draw-start-btn" onclick="openAccessShapeMenu()"
            style="display:none; background:#8b5cf6; color:#fff; border:2px solid #fff; border-radius:8px; padding:8px 12px; font-size:13px; font-weight:bold; box-shadow:0 3px 8px rgba(0,0,0,0.3); cursor:pointer;">
            ✏️ 作図する
        </button>
    `;
    L.DomEvent.disableClickPropagation(div);
    return div;
};
accessControl.addTo(map);

window.toggleAccessDrawButton = function(show) {
    const btn = document.getElementById('access-draw-start-btn');
    if (btn) btn.style.display = show ? 'block' : 'none';
};

window.updateAccessAuthorFilter = function() {
    ensureAccessFilterLoaded();
    const btn = document.getElementById('access-author-filter-btn');
    if (!btn || typeof State === 'undefined') return;
    const filter = State.accessAuthorFilter;
    if (filter === 'ALL') {
        btn.innerText = '🚒 作図表示: 全員';
    } else if (Array.isArray(filter)) {
        if (filter.length === 0) btn.innerText = '🚒 作図表示: 非表示';
        else if (filter.length === 1) btn.innerText = `🚒 ${filter[0]}`;
        else btn.innerText = `🚒 作図表示: ${filter.length}名`;
    }
};

// --- 登録者（ニックネーム）複数選択モーダル ---
let pendingAccessModalMode = null;

window.openAccessAuthorModal = function(targetMode) {
    ensureAccessFilterLoaded();
    pendingAccessModalMode = targetMode || null;

    let modal = document.getElementById('access-author-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'access-author-modal';
        modal.style.cssText = 'display:none; position:fixed; z-index:99999; left:0; top:0; width:100%; height:100%; background:rgba(0,0,0,0.7); align-items:center; justify-content:center;';
        modal.innerHTML = `
            <div style="background:#fff; width:92%; max-width:340px; border-radius:12px; padding:18px; box-shadow:0 4px 20px rgba(0,0,0,0.35); box-sizing:border-box;">
                <h3 style="margin:0 0 6px; font-size:16px; color:#1e293b; text-align:center;">🚒 表示する作図の登録者</h3>
                <p style="margin:0 0 12px; font-size:12px; color:#64748b; text-align:center;">チェックを入れた登録者のデータのみ表示します（複数選択可）</p>
                <div style="display:flex; gap:8px; margin-bottom:10px;">
                    <button type="button" onclick="toggleAllAccessAuthors(true)" style="flex:1; padding:8px; background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe; border-radius:6px; font-size:12px; font-weight:bold; cursor:pointer;">✅ 全員選択</button>
                    <button type="button" onclick="toggleAllAccessAuthors(false)" style="flex:1; padding:8px; background:#f8fafc; color:#475569; border:1px solid #cbd5e1; border-radius:6px; font-size:12px; font-weight:bold; cursor:pointer;">⬜ すべて解除</button>
                </div>
                <div id="access-author-checkbox-list" style="max-height:42vh; overflow-y:auto; border:1px solid #e2e8f0; border-radius:8px; padding:8px; margin-bottom:14px; background:#f8fafc;"></div>
                <div style="display:flex; gap:8px;">
                    <button type="button" onclick="document.getElementById('access-author-modal').style.display='none'" style="flex:1; padding:11px; background:#e2e8f0; color:#475569; border:none; border-radius:8px; font-weight:bold; cursor:pointer;">キャンセル</button>
                    <button type="button" id="access-author-confirm-btn" onclick="applyAccessAuthorSelection()" style="flex:1.6; padding:11px; background:#2563eb; color:#fff; border:none; border-radius:8px; font-weight:bold; cursor:pointer;">決定</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
    }

    const savedMe = localStorage.getItem('suiri_access_author') || '';
    let authors = [...new Set((State.accessAreasData || []).map(r => String(r["登録者"] || "匿名").trim()).filter(Boolean))].sort();
    if (savedMe && authors.includes(savedMe)) {
        authors = [savedMe, ...authors.filter(a => a !== savedMe)];
    }

    const listEl = document.getElementById('access-author-checkbox-list');
    const currentFilter = State.accessAuthorFilter;

    if (authors.length === 0) {
        listEl.innerHTML = '<div style="text-align:center; color:#64748b; font-size:12px; padding:16px 4px;">まだ作図データがありません。<br>そのままマップを開けます。</div>';
    } else {
        listEl.innerHTML = authors.map(author => {
            const isChecked = (currentFilter === 'ALL') || (Array.isArray(currentFilter) && currentFilter.includes(author));
            const meTag = (savedMe && author === savedMe) ? ' <span style="font-size:10px; background:#dbeafe; color:#1d4ed8; padding:2px 5px; border-radius:4px; margin-left:4px;">自分</span>' : '';
            return `
                <label style="display:flex; align-items:center; gap:10px; padding:9px 8px; border-bottom:1px solid #e2e8f0; font-size:14px; color:#1e293b; cursor:pointer; background:#fff; border-radius:4px; margin-bottom:4px;">
                    <input type="checkbox" class="access-author-cb" value="${escapeHtml(author)}" ${isChecked ? 'checked' : ''} style="width:18px; height:18px; accent-color:#2563eb;">
                    <span>👤 ${escapeHtml(author)}${meTag}</span>
                </label>
            `;
        }).join('');
    }

    document.getElementById('access-author-confirm-btn').innerText = pendingAccessModalMode ? '🗺️ マップを開く' : '✅ 表示を更新';
    modal.style.display = 'flex';
};

window.toggleAllAccessAuthors = function(checked) {
    document.querySelectorAll('.access-author-cb').forEach(cb => { cb.checked = checked; });
};

window.applyAccessAuthorSelection = function() {
    const allCbs = Array.from(document.querySelectorAll('.access-author-cb'));
    if (allCbs.length === 0) {
        State.accessAuthorFilter = 'ALL';
    } else {
        const checkedVals = allCbs.filter(cb => cb.checked).map(cb => cb.value);
        State.accessAuthorFilter = (checkedVals.length === allCbs.length) ? 'ALL' : checkedVals;
    }

    try { localStorage.setItem(ACCESS_FILTER_STORAGE_KEY, JSON.stringify(State.accessAuthorFilter)); } catch (e) {}

    document.getElementById('access-author-modal').style.display = 'none';
    updateAccessAuthorFilter();

    if (pendingAccessModalMode) {
        const nextMode = pendingAccessModalMode;
        pendingAccessModalMode = null;
        enterApp(nextMode, true);
    } else {
        renderAccessAreas();
    }
};

// --- 進入可否・通り・地区・受援拠点の地図描画 ---
window.renderAccessAreas = function() {
    ensureAccessFilterLoaded();
    accessAreasGroup.clearLayers();
    aidBasesManualLayer.clearLayers(); // ★追加：受援拠点グループもクリア
    if (typeof State === 'undefined' || State.appMode === 'test') return;

    const list = State.accessAreasData || [];
    const filter = State.accessAuthorFilter;
    if (Array.isArray(filter) && filter.length === 0) return;

    list.forEach(row => {
        const author = String(row["登録者"] || "匿名").trim();
        if (filter !== 'ALL' && (!Array.isArray(filter) || !filter.includes(author))) return;

        const cat = ACCESS_CATEGORIES[row["区分"]] || ACCESS_CATEGORIES.purple;
        const shape = row["図形"];
        let coords;
        try { coords = (typeof row["座標"] === 'string') ? JSON.parse(row["座標"]) : row["座標"]; } catch (e) { return; }
        if (!coords) return;

        const rawMemo = String(row["メモ"] || "").trim();
        const labelText = rawMemo ? rawMemo.split(/\r?\n/)[0].trim() : '';

        const isDistrict = Boolean(cat.isDistrict);
        const isAidBase  = Boolean(cat.isAidBase);
        const isAreaOnly = isDistrict || isAidBase;

        // ★変更：受援拠点は専用グループ（aidBasesGroup）へ描画して右上チェックボックスで独立切替
        const targetGroup = isAidBase ? aidBasesManualLayer : accessAreasGroup;
        const drawColor   = isDistrict ? getDistrictColor(labelText) : cat.color;
        const targetPane  = isDistrict ? 'districtPane' : (isAidBase ? 'basePane' : 'accessPane');
        const lineWeight  = isAreaOnly ? 2.5 : (cat.isHighlighter ? 6 : (cat.dashArray ? 4 : 3));
        const lineOpacity = isAreaOnly ? 0.9 : (cat.isHighlighter ? 0.55 : (cat.dashArray ? 0.9 : 0.85));
        const fillOpacity = isDistrict ? 0.12 : (isAidBase ? 0.18 : 0.25);
        const dashOpt     = cat.dashArray || null;

        let layer = null;
        if (shape === 'line' && Array.isArray(coords) && coords.length >= 2) {
            L.polyline(coords, {
                pane: targetPane, color: drawColor, weight: lineWeight,
                opacity: lineOpacity, dashArray: dashOpt,
                lineCap: 'round', lineJoin: 'round', interactive: false
            }).addTo(targetGroup);

            layer = L.polyline(coords, {
                pane: targetPane, color: drawColor, weight: 24,
                opacity: 0.001, interactive: !isAreaOnly
            });
        } else if (shape === 'circle' && Array.isArray(coords) && coords.length === 2) {
            layer = L.circle(coords, {
                pane: targetPane, radius: Number(row["半径"]) || 30,
                color: drawColor, weight: lineWeight, opacity: lineOpacity,
                dashArray: dashOpt, fillColor: drawColor, fillOpacity: fillOpacity,
                interactive: !isAreaOnly
            });
        } else if (shape === 'polygon' && Array.isArray(coords) && coords.length >= 3) {
            layer = L.polygon(coords, {
                pane: targetPane, color: drawColor, weight: lineWeight,
                opacity: lineOpacity, dashArray: dashOpt, fillColor: drawColor,
                fillOpacity: fillOpacity, interactive: !isAreaOnly
            });
        }
        if (!layer) return;

        const labelPos = getShapeCenter(shape, coords, layer);
        const memoHtml = rawMemo ? escapeHtml(rawMemo).replace(/\n/g, '<br>') : '（メモなし）';
        const isPhotoMode = (State.appMode === 'photo_only');

        let navBtnHtml = '';
        if (isAidBase && labelPos) {
            const navLat = Array.isArray(labelPos) ? labelPos[0] : labelPos.lat;
            const navLng = Array.isArray(labelPos) ? labelPos[1] : labelPos.lng;
            navBtnHtml = `<a href="https://www.google.com/maps/dir/?api=1&destination=${navLat},${navLng}" target="_blank" rel="noopener noreferrer" style="display:block; text-align:center; margin-top:8px; padding:9px; background:#059669; color:#fff; text-decoration:none; border-radius:6px; font-weight:bold; font-size:13px;">🚗 Googleマップでここへナビ</a>`;
        }

       const actionBtnsHtml = isPhotoMode
            ? `<div style="display:flex; gap:5px; margin-top:8px;">
                   <button onclick="openAccessEditModal('${escapeHtml(row["ID"])}')" style="flex:1; padding:8px 4px; background:#2563eb; color:#fff; border:none; border-radius:6px; font-size:12px; font-weight:bold; cursor:pointer;">✏️ 情報</button>
                   <button onclick="startAccessGeometryEdit('${escapeHtml(row["ID"])}')" style="flex:1; padding:8px 4px; background:#0d9488; color:#fff; border:none; border-radius:6px; font-size:12px; font-weight:bold; cursor:pointer;">📐 形</button>
                   <button onclick="confirmDeleteAccessArea('${escapeHtml(row["ID"])}')" style="flex:0.8; padding:8px 4px; background:#ef4444; color:#fff; border:none; border-radius:6px; font-size:12px; font-weight:bold; cursor:pointer;">🗑️ 削除</button>
               </div>`
            : '';

        const popupHtml = `
            <div style="min-width:200px; font-size:13px;">
                <div style="font-weight:bold; font-size:14px; color:${drawColor}; border-bottom:2px solid ${drawColor}; padding-bottom:4px; margin-bottom:6px;">
                    ${cat.label}
                </div>
                <div style="margin-bottom:6px; color:#1e293b; line-height:1.45;">${memoHtml}</div>
                <div style="font-size:11px; color:#64748b;">
                    👤 登録者: ${escapeHtml(author)}<br>
                    📅 更新日: ${escapeHtml(row["更新日"] || "-")}
                </div>
                ${navBtnHtml}
                ${actionBtnsHtml}
            </div>
        `;

        if (isAreaOnly) {
            layer.addTo(targetGroup);
        } else {
            layer.bindPopup(popupHtml).addTo(targetGroup);
        }

        // ★変更：受援拠点・地区・通り名のすべてをズーム連動バッジ化（ズーム13以下は丸アイコンのみ）
        const baseFallback = isAidBase ? cat.label : (isDistrict ? '（地区名未入力）' : '');
        const displayLabel = labelText || baseFallback;

        if (cat.showLabel && displayLabel && labelPos) {
            const canTapBadge = isAidBase || (isDistrict && isPhotoMode);
            const iconChar = isAidBase ? (cat.icon || '📍') : (isDistrict ? '🗺️' : '🛣️');
            const cleanText = displayLabel.startsWith(iconChar)
                ? displayLabel.slice(iconChar.length).trim()
                : displayLabel;

            const badgeTypeClass = isAidBase ? 'aidbase-badge' : (isDistrict ? 'district-badge' : 'street-badge');
            const textColor      = isAidBase || isDistrict ? drawColor : '#be185d';
            const borderColor    = isAidBase || isDistrict ? drawColor : '#ec4899';
            const borderWidth    = isAidBase || isDistrict ? '2px' : '1.5px';
            const fontSize       = isAidBase || isDistrict ? '12px' : '11px';
            const padding        = isAidBase || isDistrict ? '2px 8px' : '1px 6px';
            const radius         = isAidBase || isDistrict ? '6px' : '4px';

            const badgeHtml = `
                <div class="zoom-badge ${badgeTypeClass}" title="${escapeHtml(displayLabel)}" style="position:relative; transform:translate(-50%,-50%); display:inline-flex; align-items:center; justify-content:center; gap:3px; white-space:nowrap; background:rgba(255,255,255,0.95); color:${textColor}; border:${borderWidth} solid ${borderColor}; border-radius:${radius}; padding:${padding}; font-size:${fontSize}; font-weight:bold; box-shadow:0 2px 5px rgba(0,0,0,0.25); pointer-events:${canTapBadge ? 'auto' : 'none'}; cursor:${canTapBadge ? 'pointer' : 'default'}; box-sizing:border-box;">
                    <span class="zoom-badge-icon">${iconChar}</span>
                    <span class="zoom-badge-text">${escapeHtml(cleanText)}</span>
                </div>
            `;

            const labelIcon = L.divIcon({
                className: '',
                iconSize: [0, 0],
                html: badgeHtml
            });
            const labelMarker = L.marker(labelPos, {
                pane: 'accessPane',
                icon: labelIcon,
                interactive: canTapBadge
            });
            if (canTapBadge) labelMarker.bindPopup(popupHtml);
            labelMarker.addTo(targetGroup);
        }
    });
};

// --- 作図ステート管理 ---
const AccessDraw = {
    active: false,
    shape: null,
    points: [],
    radius: 30,
    tempGroup: L.featureGroup().addTo(map),
    selectedCategory: 'red',
    editingId: null
};

window.openAccessShapeMenu = function() {
    let modal = document.getElementById('access-shape-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'access-shape-modal';
        modal.style.cssText = 'display:none; position:fixed; z-index:9999; left:0; top:0; width:100%; height:100%; background:rgba(0,0,0,0.65); align-items:center; justify-content:center;';
        modal.innerHTML = `
            <div style="background:#fff; width:90%; max-width:320px; border-radius:12px; padding:20px; text-align:center; box-shadow:0 4px 15px rgba(0,0,0,0.3);">
                <h3 style="margin:0 0 8px; font-size:17px; color:#1e293b;">✏️ 描く図形を選択</h3>
                <p style="font-size:12px; color:#64748b; margin:0 0 16px;">※幹線道路は登録不要です</p>
                <button onclick="startAccessDrawing('line')" style="display:block; width:100%; padding:13px; margin-bottom:10px; background:#2563eb; color:#fff; border:none; border-radius:8px; font-size:14px; font-weight:bold; cursor:pointer;">〰️ 線を描く（道路・通り）</button>
                <button onclick="startAccessDrawing('circle')" style="display:block; width:100%; padding:13px; margin-bottom:10px; background:#10b981; color:#fff; border:none; border-radius:8px; font-size:14px; font-weight:bold; cursor:pointer;">⭕ 円で囲む（エリア・拠点）</button>
                <button onclick="startAccessDrawing('polygon')" style="display:block; width:100%; padding:13px; margin-bottom:14px; background:#f59e0b; color:#fff; border:none; border-radius:8px; font-size:14px; font-weight:bold; cursor:pointer;">⬟ 多角形で囲む（地区・拠点）</button>
                <button onclick="document.getElementById('access-shape-modal').style.display='none'" style="display:block; width:100%; padding:11px; background:#e2e8f0; color:#475569; border:none; border-radius:8px; font-weight:bold; cursor:pointer;">キャンセル</button>
            </div>
        `;
        document.body.appendChild(modal);
    }
    modal.style.display = 'flex';
};

window.startAccessDrawing = function(shape) {
    document.getElementById('access-shape-modal').style.display = 'none';
    AccessDraw.active = true;
    AccessDraw.shape = shape;
    AccessDraw.points = [];
    AccessDraw.radius = 30;
    AccessDraw.tempGroup.clearLayers();

    let bar = document.getElementById('access-draw-bar');
    if (!bar) {
        bar = document.createElement('div');
        bar.id = 'access-draw-bar';
        bar.style.cssText = 'display:none; position:fixed; bottom:15px; left:50%; transform:translateX(-50%); width:94%; max-width:420px; background:rgba(15,23,42,0.95); color:#fff; border-radius:12px; padding:12px; z-index:9998; box-shadow:0 4px 16px rgba(0,0,0,0.4); box-sizing:border-box;';
        document.body.appendChild(bar);
    }

    const guideText = (shape === 'circle')
        ? '地図をタップして中心を決め、スライダーで広さを調整'
        : (shape === 'line' ? '道路に沿って地図をタップ（2点以上）' : '囲みたいエリアの角をタップ（3点以上）');

    const sliderHtml = (shape === 'circle')
        ? `<div style="margin:8px 0; display:flex; align-items:center; gap:8px; font-size:12px;">
               <span>半径: <b id="access-radius-label">30</b>m</span>
               <input type="range" id="access-radius-slider" min="10" max="200" step="5" value="30" oninput="updateCircleRadius(this.value)" style="flex:1;">
           </div>`
        : '';

    const undoBtnHtml = (shape !== 'circle')
        ? `<button onclick="undoAccessPoint()" style="flex:1; padding:10px; background:#475569; color:#fff; border:none; border-radius:6px; font-weight:bold; cursor:pointer;">↩ 1つ戻る</button>`
        : '';

    bar.innerHTML = `
        <div id="access-draw-guide" style="font-size:12px; color:#e2e8f0; margin-bottom:6px; text-align:center;">${guideText}</div>
        ${sliderHtml}
        <div style="display:flex; gap:8px; margin-top:6px;">
            ${undoBtnHtml}
            <button onclick="cancelAccessDrawing()" style="flex:1; padding:10px; background:#64748b; color:#fff; border:none; border-radius:6px; font-weight:bold; cursor:pointer;">✖ 中止</button>
            <button onclick="finishAccessDrawing()" style="flex:1.2; padding:10px; background:#10b981; color:#fff; border:none; border-radius:6px; font-weight:bold; cursor:pointer;">✅ 確定</button>
        </div>
    `;
    bar.style.display = 'block';
};

window.updateCircleRadius = function(val) {
    AccessDraw.radius = Number(val);
    const lbl = document.getElementById('access-radius-label');
    if (lbl) lbl.innerText = val;
    redrawTempAccessShape();
};

window.undoAccessPoint = function() {
    if (AccessDraw.points.length > 0) {
        AccessDraw.points.pop();
        redrawTempAccessShape();
    }
};

function redrawTempAccessShape() {
    AccessDraw.tempGroup.clearLayers();
    AccessDraw.points.forEach(pt => {
        L.circleMarker(pt, { radius: 5, color: '#fff', weight: 2, fillColor: '#8b5cf6', fillOpacity: 1 }).addTo(AccessDraw.tempGroup);
    });
    if (AccessDraw.shape === 'line' && AccessDraw.points.length >= 2) {
        L.polyline(AccessDraw.points, { color: '#8b5cf6', weight: 2.5, dashArray: '6,6' }).addTo(AccessDraw.tempGroup);
    } else if (AccessDraw.shape === 'polygon' && AccessDraw.points.length >= 3) {
        L.polygon(AccessDraw.points, { color: '#8b5cf6', weight: 3, fillColor: '#8b5cf6', fillOpacity: 0.25 }).addTo(AccessDraw.tempGroup);
    } else if (AccessDraw.shape === 'circle' && AccessDraw.points.length === 1) {
        L.circle(AccessDraw.points[0], { radius: AccessDraw.radius, color: '#8b5cf6', weight: 3, fillColor: '#8b5cf6', fillOpacity: 0.25 }).addTo(AccessDraw.tempGroup);
    }
}

window.cancelAccessDrawing = function() {
    AccessDraw.active = false;
    AccessDraw.points = [];
    AccessDraw.tempGroup.clearLayers();
    const bar = document.getElementById('access-draw-bar');
    if (bar) bar.style.display = 'none';
};

window.finishAccessDrawing = function() {
    if (AccessDraw.shape === 'line') {
        if (AccessDraw.points.length < 2) return showMessage("線を引くには2点以上タップしてください。");
        let totalMeters = 0;
        for (let i = 1; i < AccessDraw.points.length; i++) {
            totalMeters += map.distance(AccessDraw.points[i - 1], AccessDraw.points[i]);
        }
        if (totalMeters >= 300) {
            if (!window.confirm(`⚠️ 線が長めです（約${Math.round(totalMeters)}m）。\n幹線道路は登録不要ですが、このまま登録へ進みますか？`)) return;
        }
    } else if (AccessDraw.shape === 'polygon') {
        if (AccessDraw.points.length < 3) return showMessage("多角形を作るには3点以上タップしてください。");
    } else if (AccessDraw.shape === 'circle') {
        if (AccessDraw.points.length < 1) return showMessage("地図をタップして円の中心を決めてください。");
    }
    openAccessSaveModal();
};

window.openAccessEditModal = function(id) {
    const target = (State.accessAreasData || []).find(r => String(r["ID"]).trim() === String(id).trim());
    if (!target) return showMessage("対象の図形データが見つかりません。");
    map.closePopup();
    openAccessSaveModal(target);
};

// ★改善：区分選択を3グループ＋2列グリッドにしてスマホでも全14項目がひと目で見渡せるUIに
function openAccessSaveModal(editData = null) {
    AccessDraw.editingId = editData ? String(editData["ID"]).trim() : null;

    let modal = document.getElementById('access-save-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'access-save-modal';
        modal.style.cssText = 'display:none; position:fixed; z-index:10000; left:0; top:0; width:100%; height:100%; background:rgba(0,0,0,0.7); align-items:center; justify-content:center;';
        modal.innerHTML = `
            <div style="background:#fff; width:94%; max-width:400px; border-radius:12px; padding:16px; box-shadow:0 4px 20px rgba(0,0,0,0.35); max-height:92vh; overflow-y:auto; box-sizing:border-box;">
                <h3 id="access-save-modal-title" style="margin:0 0 10px; font-size:16px; color:#1e293b; text-align:center;">🚒 作図の登録</h3>
                <div id="access-cat-buttons" style="margin-bottom:8px;"></div>
                <div id="access-blue-warning" style="display:none; background:#fef2f2; border:1px solid #fecaca; color:#dc2626; font-size:11px; font-weight:bold; padding:7px; border-radius:6px; margin-bottom:10px;">
                    ※幹線道路は登録不要。一見狭いが進入できる裏道のみ登録してください。
                </div>
                <div style="margin-bottom:10px;">
                    <label style="display:block; font-size:12px; font-weight:bold; color:#475569; margin-bottom:4px;">メモ（1行目がラベル表示）：</label>
                    <textarea id="access-memo-input" rows="3" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:6px; font-size:13px; box-sizing:border-box;"></textarea>
                </div>
                <div style="margin-bottom:14px;">
                    <label style="display:block; font-size:12px; font-weight:bold; color:#475569; margin-bottom:4px;">登録者（ニックネーム・任意）：</label>
                    <input type="text" id="access-author-input" placeholder="未入力なら「匿名」（次回から自動入力）" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:6px; font-size:13px; box-sizing:border-box;">
                </div>
                <div style="display:flex; gap:8px;">
                    <button onclick="document.getElementById('access-save-modal').style.display='none'" style="flex:1; padding:11px; background:#e2e8f0; color:#475569; border:none; border-radius:8px; font-weight:bold; cursor:pointer;">戻る</button>
                    <button id="access-save-submit-btn" onclick="submitAccessArea()" style="flex:1.5; padding:11px; background:#2563eb; color:#fff; border:none; border-radius:8px; font-weight:bold; cursor:pointer;">スプレッドシートへ保存</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
    }

    const catBox = document.getElementById('access-cat-buttons');
    catBox.innerHTML = '';

    ACCESS_CATEGORY_GROUPS.forEach(grp => {
        const keysInGroup = Object.keys(ACCESS_CATEGORIES).filter(k => ACCESS_CATEGORIES[k].group === grp.key);
        if (keysInGroup.length === 0) return;

        const heading = document.createElement('div');
        heading.innerText = grp.title;
        heading.style.cssText = 'font-size:11px; font-weight:bold; color:#475569; margin:8px 0 4px; padding-left:2px;';
        catBox.appendChild(heading);

        const grid = document.createElement('div');
        grid.style.cssText = 'display:grid; grid-template-columns:1fr 1fr; gap:6px;';

        keysInGroup.forEach(key => {
            const c = ACCESS_CATEGORIES[key];
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.dataset.cat = key;
            btn.innerText = c.label;
            btn.style.cssText = `padding:8px 6px; border-radius:6px; font-weight:bold; font-size:11.5px; cursor:pointer; text-align:left; border:2px solid ${c.color}; background:#fff; color:#1e293b; line-height:1.25;`;
            btn.onclick = () => selectAccessCategory(key);
            grid.appendChild(btn);
        });
        catBox.appendChild(grid);
    });

    const titleEl = document.getElementById('access-save-modal-title');
    const submitBtn = document.getElementById('access-save-submit-btn');

    if (editData) {
        titleEl.innerText = '✏️ 作図の編集';
        submitBtn.innerText = '変更を保存';
        document.getElementById('access-memo-input').value = editData["メモ"] || '';
        document.getElementById('access-author-input').value = editData["登録者"] || '';
        selectAccessCategory(ACCESS_CATEGORIES[editData["区分"]] ? editData["区分"] : 'purple');
    } else {
        titleEl.innerText = '🚒 作図の登録';
        submitBtn.innerText = 'スプレッドシートへ保存';
        document.getElementById('access-memo-input').value = '';
        document.getElementById('access-author-input').value = localStorage.getItem('suiri_access_author') || '';
        selectAccessCategory('red');
    }

    modal.style.display = 'flex';
}

function selectAccessCategory(key) {
    AccessDraw.selectedCategory = key;
    const cat = ACCESS_CATEGORIES[key];
    document.querySelectorAll('#access-cat-buttons button').forEach(btn => {
        const isSelected = (btn.dataset.cat === key);
        const c = ACCESS_CATEGORIES[btn.dataset.cat];
        btn.style.background = isSelected ? c.color : '#fff';
        btn.style.color = isSelected ? '#fff' : '#1e293b';
    });
    document.getElementById('access-blue-warning').style.display = (key === 'blue') ? 'block' : 'none';
    document.getElementById('access-memo-input').placeholder = cat.placeholder;
}

window.submitAccessArea = async function() {
    const btn = document.getElementById('access-save-submit-btn');
    const memo = document.getElementById('access-memo-input').value.trim();
    const author = document.getElementById('access-author-input').value.trim();
    const isEdit = Boolean(AccessDraw.editingId);

    if (!isEdit && author) localStorage.setItem('suiri_access_author', author);

    btn.disabled = true;
    btn.innerText = isEdit ? '更新中...' : '保存中...';

    try {
        const payload = isEdit
            ? {
                action: 'update_access_area',
                id: AccessDraw.editingId,
                category: AccessDraw.selectedCategory,
                memo: memo,
                author: author || '匿名'
            }
            : {
                action: 'save_access_area',
                shape: AccessDraw.shape,
                category: AccessDraw.selectedCategory,
                coords: (AccessDraw.shape === 'circle') ? AccessDraw.points[0] : AccessDraw.points,
                radius: (AccessDraw.shape === 'circle') ? AccessDraw.radius : '',
                memo: memo,
                author: author || '匿名'
            };

        const res = isEdit ? await updateAccessAreaInGAS(payload) : await saveAccessAreaToGAS(payload);

        if (res.success) {
            document.getElementById('access-save-modal').style.display = 'none';
            if (isEdit) {
                AccessDraw.editingId = null;
                showMessage('✅ 作図内容を更新しました！');
            } else {
                cancelAccessDrawing();
                showMessage('✅ 作図を保存しました！');
            }
            if (typeof refreshMapData === 'function') refreshMapData();
        } else {
            showMessage('❌ 保存エラー: ' + (res.error || res.message || '不明なエラー'));
        }
    } catch (err) {
        console.error(err);
        showMessage('❌ 通信エラーが発生しました。電波状態を確認してください。');
    } finally {
        btn.disabled = false;
        btn.innerText = isEdit ? '変更を保存' : 'スプレッドシートへ保存';
    }
};

window.confirmDeleteAccessArea = async function(id) {
    if (!window.confirm('この図形を削除しますか？')) return;
    map.closePopup();
    try {
        const res = await deleteAccessAreaFromGAS(id);
        if (res.success) {
            showMessage('🗑️ 図形を削除しました。');
            if (typeof refreshMapData === 'function') refreshMapData();
        } else {
            showMessage('❌ 削除エラー: ' + (res.error || res.message || '不明なエラー'));
        }
    } catch (err) {
        console.error(err);
        showMessage('❌ 通信エラーが発生しました。');
    }
};

// ==========================================
// 🏃 マイログ（走破ルート＆3段階習熟度記録）機能
// ==========================================

const MYLOG_LEVELS = {
    red:    { label: '🔴 1回回ったけど全然覚えられていない', short: '🔴 未定着', color: '#ef4444', weight: 3.5, order: 1 },
    purple: { label: '🟣 うろ覚え多い',                       short: '🟣 うろ覚え', color: '#9333ea', weight: 4.0, order: 2 },
    blue:   { label: '🔵 覚えた！！',                         short: '🔵 覚えた', color: '#2563eb', weight: 5.0, order: 3 }
};

const MYLOG_FILTER_STORAGE_KEY = 'suiri_mylog_author_filter_v1';
let myLogFilterInitialized = false;

function ensureMyLogFilterLoaded() {
    if (myLogFilterInitialized || typeof State === 'undefined') return;
    myLogFilterInitialized = true;
    try {
        const raw = localStorage.getItem(MYLOG_FILTER_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed === 'ALL' || Array.isArray(parsed)) {
                State.myLogAuthorFilter = parsed;
                return;
            }
        }
    } catch (e) {}
    State.myLogAuthorFilter = 'ALL';
}

window.toggleAccessControls = function(showFilter, showDraw) {
    const filterBtn = document.getElementById('access-author-filter-btn');
    const drawBtn = document.getElementById('access-draw-start-btn');
    if (filterBtn) filterBtn.style.display = showFilter ? 'block' : 'none';
    if (drawBtn) drawBtn.style.display = showDraw ? 'block' : 'none';
};

const myLogControl = L.control({ position: 'topright' });
myLogControl.onAdd = function() {
    const div = L.DomUtil.create('div', 'mylog-map-controls');
    div.id = 'mylog-map-controls';
    div.style.cssText = 'display:none; flex-direction:column; gap:6px; align-items:flex-end; margin-top:6px;';
    div.innerHTML = `
        <button id="mylog-author-filter-btn" onclick="openMyLogAuthorModal(null)"
            style="background:#fff; color:#1e293b; border:2px solid #fdba74; border-radius:6px; padding:7px 10px; font-size:12px; font-weight:bold; box-shadow:0 2px 6px rgba(0,0,0,0.2); cursor:pointer;">
            🏃 マイログ: 全員
        </button>
        <button id="mylog-draw-start-btn" onclick="startMyLogDrawing()"
            style="background:#f97316; color:#fff; border:2px solid #fff; border-radius:8px; padding:9px 13px; font-size:13px; font-weight:bold; box-shadow:0 3px 8px rgba(0,0,0,0.3); cursor:pointer;">
            ✏️ ルートを記録
        </button>
    `;
    L.DomEvent.disableClickPropagation(div);
    return div;
};
myLogControl.addTo(map);

function ensureMyLogSummaryBar() {
    let bar = document.getElementById('mylog-summary-bar');
    if (!bar) {
        bar = document.createElement('div');
        bar.id = 'mylog-summary-bar';
        bar.style.cssText = 'display:none; position:fixed; bottom:12px; left:50%; transform:translateX(-50%); background:rgba(15,23,42,0.92); color:#fff; padding:8px 12px; border-radius:12px; z-index:1001; box-shadow:0 4px 12px rgba(0,0,0,0.35); font-size:11px; max-width:94%; box-sizing:border-box; text-align:center;';
        document.body.appendChild(bar);
    }
    return bar;
}

window.toggleMyLogControls = function(show) {
    const ctrl = document.getElementById('mylog-map-controls');
    if (ctrl) ctrl.style.display = show ? 'flex' : 'none';
    ensureMyLogSummaryBar().style.display = show ? 'block' : 'none';
};

window.setMyLogLevelFilter = function(levelKey) {
    State.myLogLevelFilter = (State.myLogLevelFilter === levelKey) ? 'ALL' : levelKey;
    renderMyLogs();
};

function formatKm(meters) {
    return (meters >= 1000) ? `${(meters / 1000).toFixed(2)}km` : `${Math.round(meters)}m`;
}

window.updateMyLogAuthorFilter = function() {
    ensureMyLogFilterLoaded();
    const btn = document.getElementById('mylog-author-filter-btn');
    if (!btn || typeof State === 'undefined') return;
    const filter = State.myLogAuthorFilter;
    if (filter === 'ALL') {
        btn.innerText = '🏃 マイログ: 全員';
    } else if (Array.isArray(filter)) {
        if (filter.length === 0) btn.innerText = '🏃 マイログ: 非表示';
        else if (filter.length === 1) btn.innerText = `🏃 ${filter[0]}`;
        else btn.innerText = `🏃 マイログ: ${filter.length}名`;
    }
};

let pendingMyLogModalMode = null;

window.openMyLogAuthorModal = function(targetMode) {
    ensureMyLogFilterLoaded();
    pendingMyLogModalMode = targetMode || null;

    let modal = document.getElementById('mylog-author-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'mylog-author-modal';
        modal.style.cssText = 'display:none; position:fixed; z-index:99999; left:0; top:0; width:100%; height:100%; background:rgba(0,0,0,0.7); align-items:center; justify-content:center;';
        modal.innerHTML = `
            <div style="background:#fff; width:92%; max-width:340px; border-radius:12px; padding:18px; box-shadow:0 4px 20px rgba(0,0,0,0.35); box-sizing:border-box;">
                <h3 style="margin:0 0 6px; font-size:16px; color:#1e293b; text-align:center;">🏃 表示するマイログの登録者</h3>
                <p style="margin:0 0 12px; font-size:12px; color:#64748b; text-align:center;">見たい人のニックネームを選んでください（複数選択可）</p>
                <div style="display:flex; gap:8px; margin-bottom:10px;">
                    <button type="button" onclick="toggleAllMyLogAuthors(true)" style="flex:1; padding:8px; background:#fff7ed; color:#c2410c; border:1px solid #fed7aa; border-radius:6px; font-size:12px; font-weight:bold; cursor:pointer;">✅ 全員選択</button>
                    <button type="button" onclick="toggleAllMyLogAuthors(false)" style="flex:1; padding:8px; background:#f8fafc; color:#475569; border:1px solid #cbd5e1; border-radius:6px; font-size:12px; font-weight:bold; cursor:pointer;">⬜ すべて解除</button>
                </div>
                <div id="mylog-author-checkbox-list" style="max-height:42vh; overflow-y:auto; border:1px solid #e2e8f0; border-radius:8px; padding:8px; margin-bottom:14px; background:#f8fafc;"></div>
                <div style="display:flex; gap:8px;">
                    <button type="button" onclick="document.getElementById('mylog-author-modal').style.display='none'" style="flex:1; padding:11px; background:#e2e8f0; color:#475569; border:none; border-radius:8px; font-weight:bold; cursor:pointer;">キャンセル</button>
                    <button type="button" id="mylog-author-confirm-btn" onclick="applyMyLogAuthorSelection()" style="flex:1.6; padding:11px; background:#f97316; color:#fff; border:none; border-radius:8px; font-weight:bold; cursor:pointer;">決定</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
    }

    const savedMe = localStorage.getItem('suiri_access_author') || '';
    let authors = [...new Set((State.myLogsData || []).map(r => String(r["登録者"] || "匿名").trim()).filter(Boolean))].sort();
    if (savedMe && authors.includes(savedMe)) {
        authors = [savedMe, ...authors.filter(a => a !== savedMe)];
    }

    const listEl = document.getElementById('mylog-author-checkbox-list');
    const currentFilter = State.myLogAuthorFilter;

    if (authors.length === 0) {
        listEl.innerHTML = '<div style="text-align:center; color:#64748b; font-size:12px; padding:16px 4px;">まだマイログの記録がありません。<br>そのままマップを開いて最初のルートを記録しましょう！</div>';
    } else {
        listEl.innerHTML = authors.map(author => {
            const isChecked = (currentFilter === 'ALL') || (Array.isArray(currentFilter) && currentFilter.includes(author));
            const meTag = (savedMe && author === savedMe) ? ' <span style="font-size:10px; background:#ffedd5; color:#c2410c; padding:2px 5px; border-radius:4px; margin-left:4px;">自分</span>' : '';
            return `
                <label style="display:flex; align-items:center; gap:10px; padding:9px 8px; border-bottom:1px solid #e2e8f0; font-size:14px; color:#1e293b; cursor:pointer; background:#fff; border-radius:4px; margin-bottom:4px;">
                    <input type="checkbox" class="mylog-author-cb" value="${escapeHtml(author)}" ${isChecked ? 'checked' : ''} style="width:18px; height:18px; accent-color:#f97316;">
                    <span>👤 ${escapeHtml(author)}${meTag}</span>
                </label>
            `;
        }).join('');
    }

    document.getElementById('mylog-author-confirm-btn').innerText = pendingMyLogModalMode ? '🗺️ マップを開く' : '✅ 表示を更新';
    modal.style.display = 'flex';
};

window.toggleAllMyLogAuthors = function(checked) {
    document.querySelectorAll('.mylog-author-cb').forEach(cb => { cb.checked = checked; });
};

window.applyMyLogAuthorSelection = function() {
    const allCbs = Array.from(document.querySelectorAll('.mylog-author-cb'));
    if (allCbs.length === 0) {
        State.myLogAuthorFilter = 'ALL';
    } else {
        const checkedVals = allCbs.filter(cb => cb.checked).map(cb => cb.value);
        State.myLogAuthorFilter = (checkedVals.length === allCbs.length) ? 'ALL' : checkedVals;
    }

    try { localStorage.setItem(MYLOG_FILTER_STORAGE_KEY, JSON.stringify(State.myLogAuthorFilter)); } catch (e) {}

    document.getElementById('mylog-author-modal').style.display = 'none';
    updateMyLogAuthorFilter();

    if (pendingMyLogModalMode) {
        const nextMode = pendingMyLogModalMode;
        pendingMyLogModalMode = null;
        enterApp(nextMode, true);
    } else {
        renderMyLogs();
    }
};

window.renderMyLogs = function() {
    ensureMyLogFilterLoaded();
    myLogsGroup.clearLayers();
    if (typeof State === 'undefined' || State.appMode === 'test') return;

    const list = State.myLogsData || [];
    const authorFilter = State.myLogAuthorFilter;
    const levelFilter = State.myLogLevelFilter || 'ALL';

    let totalMeters = 0;
    const distByLevel = { red: 0, purple: 0, blue: 0 };

    const authorFiltered = list.filter(row => {
        if (Array.isArray(authorFilter) && authorFilter.length === 0) return false;
        const author = String(row["登録者"] || "匿名").trim();
        return authorFilter === 'ALL' || (Array.isArray(authorFilter) && authorFilter.includes(author));
    });

    const sorted = [...authorFiltered].sort((a, b) => {
        const ordA = (MYLOG_LEVELS[a["レベル"]] || MYLOG_LEVELS.red).order;
        const ordB = (MYLOG_LEVELS[b["レベル"]] || MYLOG_LEVELS.red).order;
        if (ordA !== ordB) return ordA - ordB;
        return String(a["更新日"] || "").localeCompare(String(b["更新日"] || ""));
    });

    sorted.forEach(row => {
        const levelKey = MYLOG_LEVELS[row["レベル"]] ? row["レベル"] : 'red';
        const lv = MYLOG_LEVELS[levelKey];
        const dist = Number(row["距離"]) || 0;
        const count = Number(row["回数"]) || 1;

        totalMeters += dist;
        distByLevel[levelKey] += dist;

        if (levelFilter !== 'ALL' && levelFilter !== levelKey) return;

        let coords;
        try { coords = (typeof row["座標"] === 'string') ? JSON.parse(row["座標"]) : row["座標"]; } catch (e) { return; }
        if (!Array.isArray(coords) || coords.length < 2) return;

        L.polyline(coords, {
            pane: 'myLogPane', color: lv.color, weight: lv.weight, opacity: 0.9, interactive: false
        }).addTo(myLogsGroup);

        const hitLayer = L.polyline(coords, {
            pane: 'myLogPane', color: lv.color, weight: 24, opacity: 0.001
        });

        const author = String(row["登録者"] || "匿名").trim();
        const memoHtml = row["メモ"] ? escapeHtml(row["メモ"]).replace(/\n/g, '<br>') : '（メモなし）';
        const actionBtnsHtml = (State.appMode === 'my_log')
            ? `<div style="display:flex; gap:6px; margin-top:10px;">
                   <button onclick="openMyLogEditModal('${escapeHtml(row["ID"])}')" style="flex:1.2; padding:8px; background:#f97316; color:#fff; border:none; border-radius:6px; font-weight:bold; cursor:pointer;">✏️ 色・メモ編集</button>
                   <button onclick="confirmDeleteMyLog('${escapeHtml(row["ID"])}')" style="flex:0.7; padding:8px; background:#ef4444; color:#fff; border:none; border-radius:6px; font-weight:bold; cursor:pointer;">🗑️ 削除</button>
               </div>`
            : '';

        const popupHtml = `
            <div style="min-width:200px; font-size:13px;">
                <div style="font-weight:bold; font-size:13px; color:${lv.color}; border-bottom:2px solid ${lv.color}; padding-bottom:4px; margin-bottom:6px;">
                    ${lv.label}
                </div>
                <div style="margin-bottom:6px; color:#1e293b; line-height:1.4;">${memoHtml}</div>
                <div style="font-size:11px; color:#64748b; line-height:1.6;">
                    📏 距離: <b>${formatKm(dist)}</b> ／ 🔁 回数: <b>${count}回</b><br>
                    👤 登録者: ${escapeHtml(author)}<br>
                    📅 更新日: ${escapeHtml(row["更新日"] || "-")}
                </div>
                ${actionBtnsHtml}
            </div>
        `;
        hitLayer.bindPopup(popupHtml).addTo(myLogsGroup);
    });

    const bar = ensureMyLogSummaryBar();
    const badgeStyle = (key) => {
        const active = (levelFilter === key);
        return `display:inline-block; padding:2px 6px; border-radius:10px; cursor:pointer; margin:0 2px; border:1px solid ${active ? '#fff' : 'transparent'}; background:${active ? 'rgba(255,255,255,0.22)' : 'transparent'};`;
    };
    bar.innerHTML = `
        <div style="font-weight:bold; font-size:12px; margin-bottom:3px;">
            🏃 累計走破: <span style="color:#fdba74; font-size:14px;">${formatKm(totalMeters)}</span>
            <span style="font-size:10px; color:#94a3b8; font-weight:normal;">(${authorFiltered.length}ルート)</span>
        </div>
        <div>
            <span onclick="setMyLogLevelFilter('blue')" style="${badgeStyle('blue')}">🔵 ${formatKm(distByLevel.blue)}</span>
            <span onclick="setMyLogLevelFilter('purple')" style="${badgeStyle('purple')}">🟣 ${formatKm(distByLevel.purple)}</span>
            <span onclick="setMyLogLevelFilter('red')" style="${badgeStyle('red')}">🔴 ${formatKm(distByLevel.red)}</span>
        </div>
    `;
};

const MyLogDraw = {
    active: false,
    points: [],
    tempGroup: L.featureGroup().addTo(map),
    selectedLevel: 'red',
    editingId: null
};

window.startMyLogDrawing = function() {
    MyLogDraw.active = true;
    MyLogDraw.points = [];
    MyLogDraw.tempGroup.clearLayers();

    const sumBar = document.getElementById('mylog-summary-bar');
    if (sumBar) sumBar.style.display = 'none';

    let bar = document.getElementById('mylog-draw-bar');
    if (!bar) {
        bar = document.createElement('div');
        bar.id = 'mylog-draw-bar';
        bar.style.cssText = 'display:none; position:fixed; bottom:15px; left:50%; transform:translateX(-50%); width:94%; max-width:420px; background:rgba(15,23,42,0.95); color:#fff; border-radius:12px; padding:12px; z-index:9998; box-shadow:0 4px 16px rgba(0,0,0,0.4); box-sizing:border-box;';
        document.body.appendChild(bar);
    }

    bar.innerHTML = `
        <div style="font-size:12px; color:#fed7aa; margin-bottom:6px; text-align:center;">
            道路に沿って地図をタップ（または現在地ボタンで追加）<br>
            <span id="mylog-draw-dist" style="font-weight:bold; color:#fff;">現在の距離: 0m</span>
        </div>
        <div style="display:flex; gap:6px; margin-bottom:6px;">
            <button onclick="addCurrentPosToMyLog()" style="flex:1.4; padding:10px; background:#0284c7; color:#fff; border:none; border-radius:6px; font-weight:bold; font-size:12px; cursor:pointer;">📍 現在地を打つ</button>
            <button onclick="undoMyLogPoint()" style="flex:1; padding:10px; background:#475569; color:#fff; border:none; border-radius:6px; font-weight:bold; font-size:12px; cursor:pointer;">↩ 1つ戻る</button>
        </div>
        <div style="display:flex; gap:8px;">
            <button onclick="cancelMyLogDrawing()" style="flex:1; padding:10px; background:#64748b; color:#fff; border:none; border-radius:6px; font-weight:bold; cursor:pointer;">✖ 中止</button>
            <button onclick="finishMyLogDrawing()" style="flex:1.4; padding:10px; background:#f97316; color:#fff; border:none; border-radius:6px; font-weight:bold; cursor:pointer;">✅ 記録を確定</button>
        </div>
    `;
    bar.style.display = 'block';
};

window.addCurrentPosToMyLog = function() {
    if (!navigator.geolocation) return showMessage("この端末では位置情報が利用できません。");
    navigator.geolocation.getCurrentPosition(
        function(pos) {
            const pt = [Number(pos.coords.latitude.toFixed(6)), Number(pos.coords.longitude.toFixed(6))];
            MyLogDraw.points.push(pt);
            map.panTo(pt);
            redrawTempMyLog();
        },
        function() { showMessage("現在地を取得できませんでした。位置情報の許可設定を確認してください。"); },
        { enableHighAccuracy: true, timeout: 8000 }
    );
};

window.undoMyLogPoint = function() {
    if (MyLogDraw.points.length > 0) {
        MyLogDraw.points.pop();
        redrawTempMyLog();
    }
};

function calcMyLogMeters(points) {
    let total = 0;
    for (let i = 1; i < points.length; i++) {
        total += map.distance(points[i - 1], points[i]);
    }
    return Math.round(total);
}

function redrawTempMyLog() {
    MyLogDraw.tempGroup.clearLayers();
    MyLogDraw.points.forEach(pt => {
        L.circleMarker(pt, { radius: 5, color: '#fff', weight: 2, fillColor: '#f97316', fillOpacity: 1 }).addTo(MyLogDraw.tempGroup);
    });
    if (MyLogDraw.points.length >= 2) {
        L.polyline(MyLogDraw.points, { color: '#f97316', weight: 4, dashArray: '6,6' }).addTo(MyLogDraw.tempGroup);
    }
    const distEl = document.getElementById('mylog-draw-dist');
    if (distEl) distEl.innerText = `現在の距離: ${formatKm(calcMyLogMeters(MyLogDraw.points))}`;
}

window.cancelMyLogDrawing = function() {
    MyLogDraw.active = false;
    MyLogDraw.points = [];
    MyLogDraw.tempGroup.clearLayers();
    const bar = document.getElementById('mylog-draw-bar');
    if (bar) bar.style.display = 'none';
    if (State.appMode === 'my_log') {
        const sumBar = document.getElementById('mylog-summary-bar');
        if (sumBar) sumBar.style.display = 'block';
    }
};

window.finishMyLogDrawing = function() {
    if (MyLogDraw.points.length < 2) return showMessage("ルートを記録するには2点以上タップ（または現在地追加）してください。");
    openMyLogSaveModal(null);
};

window.openMyLogEditModal = function(id) {
    const target = (State.myLogsData || []).find(r => String(r["ID"]).trim() === String(id).trim());
    if (!target) return showMessage("対象のマイログが見つかりません。");
    map.closePopup();
    openMyLogSaveModal(target);
};

function openMyLogSaveModal(editData = null) {
    MyLogDraw.editingId = editData ? String(editData["ID"]).trim() : null;

    let modal = document.getElementById('mylog-save-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'mylog-save-modal';
        modal.style.cssText = 'display:none; position:fixed; z-index:10000; left:0; top:0; width:100%; height:100%; background:rgba(0,0,0,0.7); align-items:center; justify-content:center;';
        modal.innerHTML = `
            <div style="background:#fff; width:92%; max-width:360px; border-radius:12px; padding:18px; box-shadow:0 4px 20px rgba(0,0,0,0.35); max-height:90vh; overflow-y:auto; box-sizing:border-box;">
                <h3 id="mylog-save-title" style="margin:0 0 12px; font-size:16px; color:#1e293b; text-align:center;">🏃 マイログの記録</h3>
                <div style="font-size:12px; font-weight:bold; color:#475569; margin-bottom:6px;">習熟度を選択：</div>
                <div id="mylog-level-buttons" style="display:flex; flex-direction:column; gap:6px; margin-bottom:10px;"></div>
                <div id="mylog-count-wrap" style="display:none; margin-bottom:10px; background:#fff7ed; border:1px solid #fed7aa; padding:8px; border-radius:6px;">
                    <label style="display:flex; align-items:center; gap:8px; font-size:12px; font-weight:bold; color:#9a3412; cursor:pointer;">
                        <input type="checkbox" id="mylog-inc-count" checked style="width:16px; height:16px;"> 🔁 今回もう一度回った（走破回数を＋1）
                    </label>
                </div>
                <div style="margin-bottom:10px;">
                    <label style="display:block; font-size:12px; font-weight:bold; color:#475569; margin-bottom:4px;">メモ（任意）：</label>
                    <textarea id="mylog-memo-input" rows="2" placeholder="例：〇〇交差点の奥が迷いやすい・次回再確認" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:6px; font-size:13px; box-sizing:border-box;"></textarea>
                </div>
                <div style="margin-bottom:14px;">
                    <label style="display:block; font-size:12px; font-weight:bold; color:#475569; margin-bottom:4px;">登録者（ニックネーム・任意）：</label>
                    <input type="text" id="mylog-author-input" placeholder="未入力なら「匿名」（次回から自動入力）" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:6px; font-size:13px; box-sizing:border-box;">
                </div>
                <div style="display:flex; gap:8px;">
                    <button onclick="document.getElementById('mylog-save-modal').style.display='none'" style="flex:1; padding:11px; background:#e2e8f0; color:#475569; border:none; border-radius:8px; font-weight:bold; cursor:pointer;">戻る</button>
                    <button id="mylog-save-submit-btn" onclick="submitMyLog()" style="flex:1.5; padding:11px; background:#f97316; color:#fff; border:none; border-radius:8px; font-weight:bold; cursor:pointer;">記録を保存</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
    }

    const lvBox = document.getElementById('mylog-level-buttons');
    lvBox.innerHTML = '';
    ['red', 'purple', 'blue'].forEach(key => {
        const lv = MYLOG_LEVELS[key];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.level = key;
        btn.innerText = lv.label;
        btn.style.cssText = `padding:10px; border-radius:6px; font-weight:bold; font-size:12px; cursor:pointer; text-align:left; border:2px solid ${lv.color}; background:#fff; color:#1e293b;`;
        btn.onclick = () => selectMyLogLevel(key);
        lvBox.appendChild(btn);
    });

    const titleEl = document.getElementById('mylog-save-title');
    const submitBtn = document.getElementById('mylog-save-submit-btn');
    const countWrap = document.getElementById('mylog-count-wrap');

    if (editData) {
        titleEl.innerText = '✏️ マイログの編集・復習記録';
        submitBtn.innerText = '変更を保存';
        countWrap.style.display = 'block';
        document.getElementById('mylog-inc-count').checked = true;
        document.getElementById('mylog-memo-input').value = editData["メモ"] || '';
        document.getElementById('mylog-author-input').value = editData["登録者"] || '';
        selectMyLogLevel(MYLOG_LEVELS[editData["レベル"]] ? editData["レベル"] : 'red');
    } else {
        titleEl.innerText = `🏃 マイログの記録（${formatKm(calcMyLogMeters(MyLogDraw.points))}）`;
        submitBtn.innerText = '記録を保存';
        countWrap.style.display = 'none';
        document.getElementById('mylog-memo-input').value = '';
        document.getElementById('mylog-author-input').value = localStorage.getItem('suiri_access_author') || '';
        selectMyLogLevel('red');
    }

    modal.style.display = 'flex';
}

function selectMyLogLevel(key) {
    MyLogDraw.selectedLevel = key;
    document.querySelectorAll('#mylog-level-buttons button').forEach(btn => {
        const isSelected = (btn.dataset.level === key);
        const lv = MYLOG_LEVELS[btn.dataset.level];
        btn.style.background = isSelected ? lv.color : '#fff';
        btn.style.color = isSelected ? '#fff' : '#1e293b';
    });
}

window.submitMyLog = async function() {
    const btn = document.getElementById('mylog-save-submit-btn');
    const memo = document.getElementById('mylog-memo-input').value.trim();
    const author = document.getElementById('mylog-author-input').value.trim();
    const isEdit = Boolean(MyLogDraw.editingId);

    if (!isEdit && author) localStorage.setItem('suiri_access_author', author);

    btn.disabled = true;
    btn.innerText = isEdit ? '更新中...' : '保存中...';

    try {
        const payload = isEdit
            ? {
                action: 'update_my_log',
                id: MyLogDraw.editingId,
                level: MyLogDraw.selectedLevel,
                memo: memo,
                author: author || '匿名',
                incrementCount: document.getElementById('mylog-inc-count').checked
            }
            : {
                action: 'save_my_log',
                level: MyLogDraw.selectedLevel,
                coords: MyLogDraw.points,
                distance: calcMyLogMeters(MyLogDraw.points),
                memo: memo,
                author: author || '匿名'
            };

        const res = isEdit ? await updateMyLogInGAS(payload) : await saveMyLogToGAS(payload);

        if (res.success) {
            document.getElementById('mylog-save-modal').style.display = 'none';
            if (isEdit) {
                MyLogDraw.editingId = null;
                showMessage('✅ マイログを更新しました！');
            } else {
                cancelMyLogDrawing();
                showMessage('✅ ルートをマイログに保存しました！');
            }
            if (typeof refreshMapData === 'function') refreshMapData();
        } else {
            showMessage('❌ 保存エラー: ' + (res.error || res.message || '不明なエラー'));
        }
    } catch (err) {
        console.error(err);
        showMessage('❌ 通信エラーが発生しました。電波状態を確認してください。');
    } finally {
        btn.disabled = false;
        btn.innerText = isEdit ? '変更を保存' : '記録を保存';
    }
};

window.confirmDeleteMyLog = async function(id) {
    if (!window.confirm('このマイログを削除しますか？')) return;
    map.closePopup();
    try {
        const res = await deleteMyLogFromGAS(id);
        if (res.success) {
            showMessage('🗑️ マイログを削除しました。');
            if (typeof refreshMapData === 'function') refreshMapData();
        } else {
            showMessage('❌ 削除エラー: ' + (res.error || res.message || '不明なエラー'));
        }
    } catch (err) {
        console.error(err);
        showMessage('❌ 通信エラーが発生しました。');
    }
};

// --- 地図クリックイベント（作図・マイログを1か所に統合） ---
map.on('click', function(e) {
    const pt = [Number(e.latlng.lat.toFixed(6)), Number(e.latlng.lng.toFixed(6))];
    if (AccessDraw.active) {
        if (AccessDraw.shape === 'circle') {
            AccessDraw.points = [pt];
        } else {
            AccessDraw.points.push(pt);
        }
        redrawTempAccessShape();
    } else if (MyLogDraw.active) {
        MyLogDraw.points.push(pt);
        redrawTempMyLog();
    }
});
// ==========================================
// 📐 作図の頂点・形編集機能（線・多角形・円 対応）
// ==========================================

const AccessGeomEdit = {
    active: false,
    targetRow: null,
    shape: null,
    points: [],
    radius: 30,
    color: '#0d9488',
    editGroup: L.featureGroup().addTo(map),
    shapeLayer: null
};

// 頂点編集モードを開始
window.startAccessGeometryEdit = function(id) {
    if (AccessDraw.active) cancelAccessDrawing();
    if (MyLogDraw.active) cancelMyLogDrawing();

    const target = (State.accessAreasData || []).find(r => String(r["ID"]).trim() === String(id).trim());
    if (!target) return showMessage("対象の図形データが見つかりません。");

    let coords;
    try {
        coords = (typeof target["座標"] === 'string') ? JSON.parse(target["座標"]) : target["座標"];
    } catch (e) {
        return showMessage("座標データの読み込みに失敗しました。");
    }
    if (!coords) return;

    map.closePopup();

    const cat = ACCESS_CATEGORIES[target["区分"]] || ACCESS_CATEGORIES.purple;
    const rawMemo = String(target["メモ"] || "").trim();
    const labelText = rawMemo ? rawMemo.split(/\r?\n/)[0].trim() : '';

    AccessGeomEdit.active = true;
    AccessGeomEdit.targetRow = target;
    AccessGeomEdit.shape = target["図形"];
    AccessGeomEdit.radius = Number(target["半径"]) || 30;
    AccessGeomEdit.color = cat.isDistrict ? getDistrictColor(labelText) : cat.color;

    // 座標をディープコピー
    if (AccessGeomEdit.shape === 'circle') {
        AccessGeomEdit.points = [[Number(coords[0]), Number(coords[1])]];
    } else {
        AccessGeomEdit.points = coords.map(pt => [Number(pt[0]), Number(pt[1])]);
    }

    renderAccessGeomEditBar();
    redrawAccessGeomEditor();
};

// 下部ツールバーを表示
function renderAccessGeomEditBar() {
    let bar = document.getElementById('access-geom-edit-bar');
    if (!bar) {
        bar = document.createElement('div');
        bar.id = 'access-geom-edit-bar';
        bar.style.cssText = 'display:none; position:fixed; bottom:15px; left:50%; transform:translateX(-50%); width:94%; max-width:420px; background:rgba(15,23,42,0.96); color:#fff; border-radius:12px; padding:12px; z-index:9998; box-shadow:0 4px 16px rgba(0,0,0,0.45); box-sizing:border-box;';
        document.body.appendChild(bar);
    }

    const isCircle = (AccessGeomEdit.shape === 'circle');
    const guideText = isCircle
        ? '白い丸をドラッグで中心移動 ／ スライダーで広さを調整'
        : '●ドラッグで移動 ／ ●タップで削除 ／ ＋タップで頂点追加';

    const sliderHtml = isCircle
        ? `<div style="margin:8px 0; display:flex; align-items:center; gap:8px; font-size:12px;">
               <span>半径: <b id="geom-edit-radius-label">${AccessGeomEdit.radius}</b>m</span>
               <input type="range" id="geom-edit-radius-slider" min="10" max="500" step="5" value="${AccessGeomEdit.radius}" oninput="updateGeomEditRadius(this.value)" style="flex:1;">
           </div>`
        : '';

    bar.innerHTML = `
        <div style="font-size:12px; font-weight:bold; color:#5eead4; text-align:center; margin-bottom:4px;">📐 形・頂点の編集中</div>
        <div style="font-size:11px; color:#e2e8f0; text-align:center; margin-bottom:6px;">${guideText}</div>
        ${sliderHtml}
        <div style="display:flex; gap:8px; margin-top:6px;">
            <button onclick="cancelAccessGeometryEdit()" style="flex:1; padding:10px; background:#64748b; color:#fff; border:none; border-radius:6px; font-weight:bold; cursor:pointer;">✖ キャンセル</button>
            <button id="geom-edit-save-btn" onclick="saveAccessGeometryEdit()" style="flex:1.4; padding:10px; background:#0d9488; color:#fff; border:none; border-radius:6px; font-weight:bold; cursor:pointer;">✅ 形を保存</button>
        </div>
    `;
    bar.style.display = 'block';
}

window.updateGeomEditRadius = function(val) {
    AccessGeomEdit.radius = Number(val);
    const lbl = document.getElementById('geom-edit-radius-label');
    if (lbl) lbl.innerText = val;
    if (AccessGeomEdit.shapeLayer && AccessGeomEdit.shape === 'circle') {
        AccessGeomEdit.shapeLayer.setRadius(AccessGeomEdit.radius);
    }
};

// 編集中の図形・頂点ハンドル・中点（＋）ハンドルを再描画
function redrawAccessGeomEditor() {
    AccessGeomEdit.editGroup.clearLayers();
    const pts = AccessGeomEdit.points;
    const shape = AccessGeomEdit.shape;
    const color = AccessGeomEdit.color;

    // 1. 図形本体の描画
    if (shape === 'line' && pts.length >= 2) {
        AccessGeomEdit.shapeLayer = L.polyline(pts, {
            color: color, weight: 4, dashArray: '6, 4', opacity: 0.95
        }).addTo(AccessGeomEdit.editGroup);
    } else if (shape === 'polygon' && pts.length >= 3) {
        AccessGeomEdit.shapeLayer = L.polygon(pts, {
            color: color, weight: 3, dashArray: '6, 4', fillColor: color, fillOpacity: 0.25
        }).addTo(AccessGeomEdit.editGroup);
    } else if (shape === 'circle' && pts.length === 1) {
        AccessGeomEdit.shapeLayer = L.circle(pts[0], {
            radius: AccessGeomEdit.radius, color: color, weight: 3, dashArray: '6, 4', fillColor: color, fillOpacity: 0.25
        }).addTo(AccessGeomEdit.editGroup);
    }

    // 2. 頂点ハンドル（ドラッグで移動・タップで削除）
    pts.forEach((pt, idx) => {
        const vertexIcon = L.divIcon({
            className: '',
            iconSize: [22, 22],
            iconAnchor: [11, 11],
            html: `<div style="width:20px; height:20px; background:#ffffff; border:3px solid ${color}; border-radius:50%; box-shadow:0 2px 5px rgba(0,0,0,0.4); box-sizing:border-box;"></div>`
        });

        const marker = L.marker(pt, {
            icon: vertexIcon,
            draggable: true,
            zIndexOffset: 2000
        }).addTo(AccessGeomEdit.editGroup);

        let wasDragged = false;

        marker.on('dragstart', function() {
            wasDragged = true;
        });

        marker.on('drag', function(e) {
            const pos = e.target.getLatLng();
            AccessGeomEdit.points[idx] = [Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6))];
            if (AccessGeomEdit.shapeLayer) {
                if (shape === 'circle') {
                    AccessGeomEdit.shapeLayer.setLatLng(pos);
                } else {
                    AccessGeomEdit.shapeLayer.setLatLngs(AccessGeomEdit.points);
                }
            }
        });

        marker.on('dragend', function() {
            // 中点（＋）の位置を最新化して再描画
            setTimeout(() => { wasDragged = false; }, 100);
            redrawAccessGeomEditor();
        });

        // 頂点タップで削除（線・多角形のみ）
        if (shape !== 'circle') {
            marker.on('click', function() {
                if (wasDragged) return;
                const minPts = (shape === 'polygon') ? 3 : 2;
                if (AccessGeomEdit.points.length <= minPts) {
                    return showMessage(`これ以上頂点を減らせません（最低${minPts}点必要です）。`);
                }
                if (window.confirm(`頂点 #${idx + 1} を削除しますか？`)) {
                    AccessGeomEdit.points.splice(idx, 1);
                    redrawAccessGeomEditor();
                }
            });
        }
    });

    // 3. 辺の中点に「＋」ハンドルを配置（タップで頂点追加）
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
                className: '',
                iconSize: [20, 20],
                iconAnchor: [10, 10],
                html: `<div style="width:18px; height:18px; background:rgba(255,255,255,0.85); color:${color}; border:2px dashed ${color}; border-radius:50%; font-size:13px; font-weight:bold; line-height:14px; text-align:center; box-shadow:0 1px 3px rgba(0,0,0,0.3); box-sizing:border-box;">+</div>`
            });

            const midMarker = L.marker(midPt, {
                icon: plusIcon,
                zIndexOffset: 1500
            }).addTo(AccessGeomEdit.editGroup);

            midMarker.on('click', function() {
                AccessGeomEdit.points.splice(i + 1, 0, midPt);
                redrawAccessGeomEditor();
            });
        }
    }
}

window.cancelAccessGeometryEdit = function() {
    AccessGeomEdit.active = false;
    AccessGeomEdit.targetRow = null;
    AccessGeomEdit.points = [];
    AccessGeomEdit.editGroup.clearLayers();
    AccessGeomEdit.shapeLayer = null;
    const bar = document.getElementById('access-geom-edit-bar');
    if (bar) bar.style.display = 'none';
};

window.saveAccessGeometryEdit = async function() {
    const btn = document.getElementById('geom-edit-save-btn');
    const row = AccessGeomEdit.targetRow;
    if (!row) return;

    btn.disabled = true;
    btn.innerText = '保存中...';

    try {
        const coordsToSend = (AccessGeomEdit.shape === 'circle')
            ? AccessGeomEdit.points[0]
            : AccessGeomEdit.points;

        const payload = {
            action: 'update_access_area',
            id: String(row["ID"]).trim(),
            category: row["区分"],
            memo: row["メモ"] || "",
            author: row["登録者"] || "匿名",
            coords: coordsToSend,
            radius: (AccessGeomEdit.shape === 'circle') ? AccessGeomEdit.radius : ""
        };

        const res = await updateAccessAreaInGAS(payload);
        if (res.success) {
            cancelAccessGeometryEdit();
            showMessage('✅ 図形の形・頂点を保存しました！');
            if (typeof refreshMapData === 'function') refreshMapData();
        } else {
            showMessage('❌ 保存エラー: ' + (res.error || res.message || '不明なエラー'));
        }
    } catch (err) {
        console.error(err);
        showMessage('❌ 通信エラーが発生しました。電波状態を確認してください。');
    } finally {
        btn.disabled = false;
        btn.innerText = '✅ 形を保存';
    }
};
// ==========================================
// 🔍 ズーム連動：ズーム13以下は受援拠点・地区・通りを丸アイコンのみ表示
// ==========================================
(function initZoomLabelToggle() {
    if (!document.getElementById('zoom-label-style')) {
        const style = document.createElement('style');
        style.id = 'zoom-label-style';
        style.textContent = `
            /* 拡大時（ズーム14以上）：地区・通りはアイコンを隠して文字だけスッキリ表示 */
            .district-badge .zoom-badge-icon,
            .street-badge .zoom-badge-icon {
                display: none;
            }

            /* 広域時（ズーム13以下）：全バッジの文字を隠し、丸アイコン化 */
            .map-zoom-compact .zoom-badge {
                padding: 0 !important;
                border-radius: 50% !important;
                gap: 0 !important;
            }
            .map-zoom-compact .zoom-badge-text {
                display: none !important;
            }
            .map-zoom-compact .zoom-badge-icon {
                display: inline !important;
            }

            /* 広域時のサイズ（受援拠点を一番目立たせ、地区・通りを控えめに） */
            .map-zoom-compact .aidbase-badge {
                width: 28px !important;
                height: 28px !important;
                font-size: 15px !important;
            }
            .map-zoom-compact .district-badge {
                width: 24px !important;
                height: 24px !important;
                font-size: 13px !important;
            }
            .map-zoom-compact .street-badge {
                width: 22px !important;
                height: 22px !important;
                font-size: 12px !important;
            }
        `;
        document.head.appendChild(style);
    }

    function updateZoomLabelMode() {
        const container = map.getContainer();
        if (!container) return;
        // ズーム13以下で丸アイコン化、14以上で文字展開（基準を変えたい場合は13を変更）
        if (map.getZoom() <= 13) {
            container.classList.add('map-zoom-compact');
        } else {
            container.classList.remove('map-zoom-compact');
        }
    }

    map.on('zoomend', updateZoomLabelMode);
    updateZoomLabelMode();
})();
// ==========================================
// ⛺ 県全域 受援拠点（専用シート）描画＆区分・管轄消防フィルタ機能
// ==========================================
const AIDBASE_FILTER_STORAGE_KEY = 'suiri_aidbase_filter_v1';
let aidBaseFilterInitialized = false;

const AIDBASE_CATEGORY_KEYS = ['base_land', 'base_water', 'base_camp', 'base_heli', 'base_fuel', 'base_hq'];

function ensureAidBaseFilterLoaded() {
    if (aidBaseFilterInitialized || typeof State === 'undefined') return;
    aidBaseFilterInitialized = true;
    try {
        const raw = localStorage.getItem(AIDBASE_FILTER_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && (parsed.cats === 'ALL' || Array.isArray(parsed.cats))) {
                State.aidBaseCatFilter = parsed.cats;
            }
            if (parsed && (parsed.juris === 'ALL' || Array.isArray(parsed.juris))) {
                State.aidBaseJuriFilter = parsed.juris;
                return;
            }
        }
    } catch (e) {}
    // 初回デフォルト：区分は全選択、管轄消防は「和歌山市消防局」のみ（軽快表示・1タップで県全域へ切替可）
    State.aidBaseCatFilter = 'ALL';
    State.aidBaseJuriFilter = ['和歌山市消防局'];
}

// 右上に「⛺ 受援拠点フィルタ」ボタンを常時表示
const aidBaseFilterControl = L.control({ position: 'topright' });
aidBaseFilterControl.onAdd = function() {
    const div = L.DomUtil.create('div', 'aidbase-filter-controls');
    div.id = 'aidbase-filter-controls';
    div.style.cssText = 'margin-top:6px; display:block;'; // ★変更：常時表示
    div.innerHTML = `
        <button id="aidbase-filter-btn" onclick="openAidBaseFilterModal()"
            style="background:#fff; color:#9a3412; border:2px solid #fdba74; border-radius:6px; padding:7px 10px; font-size:12px; font-weight:bold; box-shadow:0 2px 6px rgba(0,0,0,0.2); cursor:pointer;">
            ⛺ 受援拠点: 非表示
        </button>
    `;
    L.DomEvent.disableClickPropagation(div);
    return div;
};
aidBaseFilterControl.addTo(map);

// ★変更：ボタン自体は常に表示したまま、ラベル表記だけを同期する
window.syncAidBaseControls = function() {
    const ctrl = document.getElementById('aidbase-filter-controls');
    if (ctrl) ctrl.style.display = 'block';
    updateAidBaseFilterButton();
};

// ★追加：エマージェンシー起動用（受援拠点を非表示・全未選択状態にリセット）
window.resetAidBaseFilterToEmpty = function() {
    aidBaseFilterInitialized = true; // localStorageからの復元を行わない
    if (typeof State !== 'undefined') {
        State.aidBaseCatFilter = [];
        State.aidBaseJuriFilter = [];
    }
    if (typeof aidBasesSheetLayer !== 'undefined') aidBasesSheetLayer.clearLayers();
    if (typeof aidBasesGroup !== 'undefined' && map.hasLayer(aidBasesGroup)) {
        map.removeLayer(aidBasesGroup);
    }
    updateAidBaseFilterButton(0);
};

// レイヤー切替チェックボックス手動ON/OFF時の連動
map.on('overlayadd', function(e) {
    if (e.layer === aidBasesGroup) {
        renderAidBases();
    }
});
map.on('overlayremove', function(e) {
    if (e.layer === aidBasesGroup) {
        updateAidBaseFilterButton(0);
    }
});

window.updateAidBaseFilterButton = function(shownCount) {
    ensureAidBaseFilterLoaded();
    const btn = document.getElementById('aidbase-filter-btn');
    if (!btn || typeof State === 'undefined') return;

    // ★変更：レイヤーがOFFのときは必ず「非表示」と表示する
    const isLayerOn = (typeof aidBasesGroup !== 'undefined') && map.hasLayer(aidBasesGroup);
    const juri = State.aidBaseJuriFilter;
    const cats = State.aidBaseCatFilter;
    const countSuffix = (typeof shownCount === 'number') ? ` (${shownCount})` : '';

    if (!isLayerOn || (Array.isArray(cats) && cats.length === 0) || (Array.isArray(juri) && juri.length === 0)) {
        btn.innerText = '⛺ 受援拠点: 非表示';
    } else if (juri === 'ALL' && cats === 'ALL') {
        btn.innerText = `⛺ 受援拠点: 県全域${countSuffix}`;
    } else if (Array.isArray(juri) && juri.length === 1) {
        const shortJuri = juri[0].replace(/消防局|消防本部|消防事務組合/g, '');
        btn.innerText = `⛺ ${shortJuri}${countSuffix}`;
    } else {
        btn.innerText = `⛺ 受援拠点: 絞込中${countSuffix}`;
    }
};
window.openAidBaseFilterModal = function() {
    ensureAidBaseFilterLoaded();
    let modal = document.getElementById('aidbase-filter-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'aidbase-filter-modal';
        modal.style.cssText = 'display:none; position:fixed; z-index:99999; left:0; top:0; width:100%; height:100%; background:rgba(0,0,0,0.72); align-items:center; justify-content:center; padding:12px; box-sizing:border-box;';
        modal.innerHTML = `
            <div style="background:#fff; width:100%; max-width:390px; max-height:88vh; overflow-y:auto; border-radius:14px; padding:16px; box-shadow:0 6px 24px rgba(0,0,0,0.4); box-sizing:border-box;">
                <h3 style="margin:0 0 4px; font-size:16px; color:#9a3412; text-align:center;">⛺ 受援拠点の表示設定（県全域）</h3>
                <p style="margin:0 0 10px; font-size:11.5px; color:#64748b; text-align:center;">必要な区分・管轄消防本部で絞り込めます</p>

                <div style="font-size:12px; font-weight:bold; color:#1e293b; margin-bottom:6px; display:flex; justify-content:space-between; align-items:center;">
                    <span>① 拠点区分</span>
                    <span style="display:flex; gap:6px;">
                        <button type="button" onclick="toggleAidBaseCbs('.aidbase-cat-cb', true)" style="padding:3px 7px; font-size:11px; background:#fff7ed; color:#c2410c; border:1px solid #fdba74; border-radius:5px; cursor:pointer;">全選択</button>
                        <button type="button" onclick="toggleAidBaseCbs('.aidbase-cat-cb', false)" style="padding:3px 7px; font-size:11px; background:#f8fafc; color:#475569; border:1px solid #cbd5e1; border-radius:5px; cursor:pointer;">全解除</button>
                    </span>
                </div>
                <div id="aidbase-cat-list" style="display:grid; grid-template-columns:1fr 1fr; gap:5px; margin-bottom:12px;"></div>

                <div style="font-size:12px; font-weight:bold; color:#1e293b; margin-bottom:6px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:4px;">
                    <span>② 管轄消防本部</span>
                    <span style="display:flex; gap:5px;">
                        <button type="button" onclick="selectAidBaseWakayamaOnly()" style="padding:3px 7px; font-size:11px; background:#dbeafe; color:#1d4ed8; border:1px solid #93c5fd; border-radius:5px; font-weight:bold; cursor:pointer;">和歌山市のみ</button>
                        <button type="button" onclick="toggleAidBaseCbs('.aidbase-juri-cb', true)" style="padding:3px 7px; font-size:11px; background:#fff7ed; color:#c2410c; border:1px solid #fdba74; border-radius:5px; cursor:pointer;">🌐 県全域</button>
                        <button type="button" onclick="toggleAidBaseCbs('.aidbase-juri-cb', false)" style="padding:3px 7px; font-size:11px; background:#f8fafc; color:#475569; border:1px solid #cbd5e1; border-radius:5px; cursor:pointer;">解除</button>
                    </span>
                </div>
                <div id="aidbase-juri-list" style="max-height:30vh; overflow-y:auto; border:1px solid #e2e8f0; border-radius:8px; padding:6px; background:#f8fafc; margin-bottom:14px;"></div>

                <div style="display:flex; gap:8px;">
                    <button type="button" onclick="document.getElementById('aidbase-filter-modal').style.display='none'" style="flex:1; padding:11px; background:#e2e8f0; color:#475569; border:none; border-radius:8px; font-weight:bold; cursor:pointer;">閉じる</button>
                    <button type="button" onclick="applyAidBaseFilterSelection()" style="flex:1.6; padding:11px; background:#ea580c; color:#fff; border:none; border-radius:8px; font-weight:bold; cursor:pointer;">✅ 表示を更新</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
    }

    const list = State.aidBasesData || [];

    // 区分リスト構築
    const catEl = document.getElementById('aidbase-cat-list');
    catEl.innerHTML = AIDBASE_CATEGORY_KEYS.map(key => {
        const c = ACCESS_CATEGORIES[key];
        if (!c) return '';
        const cnt = list.filter(r => String(r["区分"] || "").trim() === key).length;
        const checked = (State.aidBaseCatFilter === 'ALL') || (Array.isArray(State.aidBaseCatFilter) && State.aidBaseCatFilter.includes(key));
        return `
            <label style="display:flex; align-items:center; gap:6px; padding:7px 6px; border:1.5px solid ${c.color}; border-radius:6px; font-size:11.5px; font-weight:bold; color:#1e293b; cursor:pointer; background:#fff;">
                <input type="checkbox" class="aidbase-cat-cb" value="${key}" ${checked ? 'checked' : ''} style="width:16px; height:16px; accent-color:${c.color}; flex-shrink:0;">
                <span>${c.label} <span style="color:#64748b; font-weight:normal;">(${cnt})</span></span>
            </label>
        `;
    }).join('');

    // 管轄消防本部リスト構築（和歌山市消防局を先頭に固定）
    let juris = [...new Set(list.map(r => String(r["管轄消防"] || "その他").trim()).filter(Boolean))].sort();
    if (juris.includes('和歌山市消防局')) {
        juris = ['和歌山市消防局', ...juris.filter(j => j !== '和歌山市消防局')];
    }

    const juriEl = document.getElementById('aidbase-juri-list');
    if (juris.length === 0) {
        juriEl.innerHTML = '<div style="text-align:center; color:#64748b; font-size:12px; padding:14px;">「受援拠点」シートのデータがまだありません。</div>';
    } else {
        juriEl.innerHTML = juris.map(j => {
            const cnt = list.filter(r => String(r["管轄消防"] || "その他").trim() === j).length;
            const checked = (State.aidBaseJuriFilter === 'ALL') || (Array.isArray(State.aidBaseJuriFilter) && State.aidBaseJuriFilter.includes(j));
            return `
                <label style="display:flex; align-items:center; justify-content:space-between; padding:7px 8px; background:#fff; border-bottom:1px solid #e2e8f0; border-radius:4px; margin-bottom:3px; font-size:13px; color:#1e293b; cursor:pointer;">
                    <span style="display:flex; align-items:center; gap:8px;">
                        <input type="checkbox" class="aidbase-juri-cb" value="${escapeHtml(j)}" ${checked ? 'checked' : ''} style="width:17px; height:17px; accent-color:#ea580c;">
                        <span>${escapeHtml(j)}</span>
                    </span>
                    <span style="font-size:11px; color:#64748b;">${cnt}件</span>
                </label>
            `;
        }).join('');
    }

    modal.style.display = 'flex';
};

window.toggleAidBaseCbs = function(selector, checked) {
    document.querySelectorAll(selector).forEach(cb => { cb.checked = checked; });
};

window.selectAidBaseWakayamaOnly = function() {
    document.querySelectorAll('.aidbase-juri-cb').forEach(cb => {
        cb.checked = (cb.value === '和歌山市消防局');
    });
};

window.applyAidBaseFilterSelection = function() {
    const catCbs = Array.from(document.querySelectorAll('.aidbase-cat-cb'));
    const checkedCats = catCbs.filter(cb => cb.checked).map(cb => cb.value);
    State.aidBaseCatFilter = (checkedCats.length === catCbs.length) ? 'ALL' : checkedCats;

    const juriCbs = Array.from(document.querySelectorAll('.aidbase-juri-cb'));
    if (juriCbs.length === 0) {
        State.aidBaseJuriFilter = 'ALL';
    } else {
        const checkedJuris = juriCbs.filter(cb => cb.checked).map(cb => cb.value);
        State.aidBaseJuriFilter = (checkedJuris.length === juriCbs.length) ? 'ALL' : checkedJuris;
    }

    // ★変更：通常モード時の設定のみ保存（エマージェンシー中の一時変更で平常時設定を上書きしない）
    if (typeof isEmergencyMode === 'undefined' || !isEmergencyMode) {
        try {
            localStorage.setItem(AIDBASE_FILTER_STORAGE_KEY, JSON.stringify({
                cats: State.aidBaseCatFilter,
                juris: State.aidBaseJuriFilter
            }));
        } catch (e) {}
    }

    document.getElementById('aidbase-filter-modal').style.display = 'none';

    // ★変更：選択が1つ以上あればレイヤーON、全解除ならレイヤーOFFにしてスッキリ非表示
    const isEmpty = (Array.isArray(State.aidBaseCatFilter) && State.aidBaseCatFilter.length === 0)
                 || (Array.isArray(State.aidBaseJuriFilter) && State.aidBaseJuriFilter.length === 0);

    if (isEmpty) {
        if (typeof aidBasesSheetLayer !== 'undefined') aidBasesSheetLayer.clearLayers();
        if (map.hasLayer(aidBasesGroup)) map.removeLayer(aidBasesGroup);
        updateAidBaseFilterButton(0);
    } else {
        if (!map.hasLayer(aidBasesGroup)) map.addLayer(aidBasesGroup);
        renderAidBases();
    }
};

// --- 受援拠点専用シートの地図描画（まるごと差し替え・修正版） ---
window.renderAidBases = function() {
    ensureAidBaseFilterLoaded();
    if (typeof aidBasesSheetLayer !== 'undefined') aidBasesSheetLayer.clearLayers();
    if (typeof State === 'undefined' || State.appMode === 'test') return;

    // ★修正：受援拠点レイヤーがOFFのときは描画をスキップして軽量化
    if (typeof aidBasesGroup !== 'undefined' && !map.hasLayer(aidBasesGroup)) {
        if (typeof syncAidBaseControls === 'function') syncAidBaseControls();
        if (typeof updateAidBaseFilterButton === 'function') updateAidBaseFilterButton();
        return;
    }

    // ★ここが抜けると「list is not defined」エラーになります
    const list = State.aidBasesData || [];
    const catFilter = State.aidBaseCatFilter;
    const juriFilter = State.aidBaseJuriFilter;

    if ((Array.isArray(catFilter) && catFilter.length === 0) || (Array.isArray(juriFilter) && juriFilter.length === 0)) {
        updateAidBaseFilterButton(0);
        return;
    }

    let shownCount = 0;

    list.forEach(row => {
        const catKey = String(row["区分"] || "base_land").trim();
        const juri = String(row["管轄消防"] || "その他").trim();

        if (catFilter !== 'ALL' && (!Array.isArray(catFilter) || !catFilter.includes(catKey))) return;
        if (juriFilter !== 'ALL' && (!Array.isArray(juriFilter) || !juriFilter.includes(juri))) return;

        const cat = ACCESS_CATEGORIES[catKey] || ACCESS_CATEGORIES.base_land;
        const name = String(row["名称"] || "").trim() || cat.label;
        const addr = String(row["住所"] || "").trim();
        const memo = String(row["メモ"] || "").trim();
        const radius = Number(row["半径"]) || 55;
        let lat = Number(row["緯度"]);
        let lng = Number(row["経度"]);

        // 任意の多角形座標（K列）があれば多角形、なければ軽量Canvas円で描画
        let polyCoords = null;
        if (row["多角形座標"]) {
            try {
                const parsed = (typeof row["多角形座標"] === 'string') ? JSON.parse(row["多角形座標"]) : row["多角形座標"];
                if (Array.isArray(parsed) && parsed.length >= 3) polyCoords = parsed;
            } catch (e) {}
        }

        let centerPos = null;
        if (polyCoords) {
            const polyLayer = L.polygon(polyCoords, {
                pane: 'basePane',
                renderer: aidBaseCanvasRenderer,
                color: cat.color,
                weight: 2.5,
                opacity: 0.9,
                fillColor: cat.color,
                fillOpacity: 0.18,
                interactive: false
            }).addTo(aidBasesSheetLayer);
            const c = polyLayer.getBounds().getCenter();
            centerPos = [c.lat, c.lng];
            if (isNaN(lat) || isNaN(lng) || !lat || !lng) { lat = c.lat; lng = c.lng; }
        } else {
            if (isNaN(lat) || isNaN(lng) || !lat || !lng) return;
            L.circle([lat, lng], {
                pane: 'basePane',
                renderer: aidBaseCanvasRenderer,
                radius: radius,
                color: cat.color,
                weight: 2,
                opacity: 0.85,
                fillColor: cat.color,
                fillOpacity: 0.16,
                interactive: false
            }).addTo(aidBasesSheetLayer);
            centerPos = [lat, lng];
        }

        shownCount++;

        const memoHtml = memo ? escapeHtml(memo).replace(/\r?\n/g, '<br>') : '（詳細情報なし）';
        const addrHtml = addr ? `<div style="font-size:11.5px; color:#334155; margin-bottom:4px;">📍 ${escapeHtml(addr)}</div>` : '';
        const navBtnHtml = `<a href="https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}" target="_blank" rel="noopener noreferrer" style="display:block; text-align:center; margin-top:8px; padding:9px; background:#059669; color:#fff; text-decoration:none; border-radius:6px; font-weight:bold; font-size:13px;">🚗 Googleマップでここへナビ</a>`;

        const popupHtml = `
            <div style="min-width:210px; font-size:13px;">
                <div style="font-weight:bold; font-size:14px; color:${cat.color}; border-bottom:2px solid ${cat.color}; padding-bottom:4px; margin-bottom:6px;">
                    ${cat.label}
                </div>
                <div style="font-weight:bold; font-size:14px; color:#0f172a; margin-bottom:4px;">${escapeHtml(name)}</div>
                ${addrHtml}
                <div style="margin-bottom:6px; color:#1e293b; line-height:1.45; font-size:12px; background:#f8fafc; padding:6px; border-radius:6px;">${memoHtml}</div>
                <div style="font-size:11px; color:#64748b;">
                    🚒 管轄: ${escapeHtml(juri)}<br>
                    📅 基準日: ${escapeHtml(row["更新日"] || "-")}（県受援計画）
                </div>
                ${navBtnHtml}
            </div>
        `;

        const iconChar = cat.icon || '📍';
        const badgeHtml = `
            <div class="zoom-badge aidbase-badge" title="${escapeHtml(iconChar + ' ' + name)}" style="position:relative; transform:translate(-50%,-50%); display:inline-flex; align-items:center; justify-content:center; gap:3px; white-space:nowrap; background:rgba(255,255,255,0.95); color:${cat.color}; border:2px solid ${cat.color}; border-radius:6px; padding:2px 8px; font-size:12px; font-weight:bold; box-shadow:0 2px 5px rgba(0,0,0,0.25); pointer-events:auto; cursor:pointer; box-sizing:border-box;">
                <span class="zoom-badge-icon">${iconChar}</span>
                <span class="zoom-badge-text">${escapeHtml(name)}</span>
            </div>
        `;
        const labelIcon = L.divIcon({ className: '', iconSize: [0, 0], html: badgeHtml });
        L.marker(centerPos, { pane: 'accessPane', icon: labelIcon, interactive: true })
            .bindPopup(popupHtml)
            .addTo(aidBasesSheetLayer);
    });

    if (typeof syncAidBaseControls === 'function') syncAidBaseControls();
    updateAidBaseFilterButton(shownCount);
};
