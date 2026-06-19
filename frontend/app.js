const API = window.location.protocol === 'file:' ? 'http://127.0.0.1:5000' : window.location.origin;

function getAuthHeaders() {
    const token = localStorage.getItem('token');
    return token ? { 'Authorization': `Bearer ${token}` } : {};
}

let port, reader;
let voice = window.speechSynthesis;
let csv = "Date,Time,Temperature,Humidity,Gas\n";
let dataHistory = [];

let aiState = {
    alertInProgress: false,
    warningInProgress: false,
    predictionInProgress: false,
    lastDangerStatus: null,
    lastSmsAlert: null,
    lastLedState: null,
    lastSpeakTime: 0,
    recentReadings: []
};
const SMS_MAX_NUMBER = 3;

let SENSOR_LIBRARY = [
    { id: 'temperature', name: 'Temperature', unit: '°C', type: 'gauge', min: 0, max: 80, color: '#4dd0e1' },
    { id: 'humidity', name: 'Humidity', unit: '%', type: 'gauge', min: 0, max: 100, color: '#42a5f5' },
    { id: 'gas', name: 'Gas Level', unit: 'PPM', type: 'gauge', min: 0, max: 65535, color: '#ff9100' },
    { id: 'pressure', name: 'Pressure', unit: 'hPa', type: 'gauge', min: 800, max: 1200, color: '#7e57c2' },
    { id: 'altitude', name: 'Altitude', unit: 'm', type: 'line', min: -50, max: 5000, color: '#1abc9c' },
    { id: 'co2', name: 'CO2', unit: 'PPM', type: 'gauge', min: 0, max: 5000, color: '#c0392b' },
    { id: 'co', name: 'CO', unit: 'PPM', type: 'gauge', min: 0, max: 1000, color: '#d35400' },
    { id: 'smoke', name: 'Smoke', unit: 'PPM', type: 'gauge', min: 0, max: 1000, color: '#95a5a6' },
    { id: 'motion', name: 'Motion', unit: 'count', type: 'line', min: 0, max: 10, color: '#27ae60' },
    { id: 'vibration', name: 'Vibration', unit: 'Hz', type: 'line', min: 0, max: 200, color: '#f39c12' },
    { id: 'sound', name: 'Sound', unit: 'dB', type: 'line', min: 0, max: 150, color: '#8e44ad' },
    { id: 'water_level', name: 'Water Level', unit: 'cm', type: 'line', min: 0, max: 300, color: '#3498db' },
    { id: 'ph', name: 'pH', unit: 'pH', type: 'line', min: 0, max: 14, color: '#16a085' },
    { id: 'soil_moisture', name: 'Soil Moisture', unit: '%', type: 'line', min: 0, max: 100, color: '#2ecc71' },
    { id: 'wind_speed', name: 'Wind Speed', unit: 'm/s', type: 'line', min: 0, max: 50, color: '#2980b9' },
    { id: 'rain', name: 'Rain', unit: 'mm', type: 'line', min: 0, max: 50, color: '#3498db' },
    { id: 'proximity', name: 'Proximity', unit: 'cm', type: 'line', min: 0, max: 500, color: '#e67e22' },
    { id: 'uv_index', name: 'UV Index', unit: 'index', type: 'line', min: 0, max: 11, color: '#f1c40f' },
    { id: 'dust', name: 'Dust / PM2.5', unit: 'µg/m³', type: 'line', min: 0, max: 500, color: '#7f8c8d' },
    { id: 'battery', name: 'Battery', unit: '%', type: 'line', min: 0, max: 100, color: '#f39c12' },
    { id: 'current', name: 'Current', unit: 'A', type: 'line', min: 0, max: 20, color: '#e74c3c' },
    { id: 'power', name: 'Power', unit: 'W', type: 'line', min: 0, max: 5000, color: '#34495e' },
    { id: 'light', name: 'Light Sensor', unit: 'lx', type: 'line', min: 0, max: 2000, color: '#f39c12' },
    { id: 'weight', name: 'Weight', unit: 'kg', type: 'line', min: 0, max: 200, color: '#8e44ad' },
    { id: 'voltage', name: 'Voltage', unit: 'V', type: 'line', min: 0, max: 24, color: '#2ecc71' },
    { id: 'ir', name: 'IR Sensor', unit: 'units', type: 'line', min: 0, max: 1023, color: '#f1c40f' }
];

const DEFAULT_SENSORS = ['temperature', 'humidity', 'gas'];

function getStoredCustomSensors() {
    try {
        return JSON.parse(localStorage.getItem('customSensors') || '[]');
    } catch {
        return [];
    }
}

function setStoredCustomSensors(list) {
    localStorage.setItem('customSensors', JSON.stringify(list));
}

function loadCustomSensors() {
    const customSensors = getStoredCustomSensors();
    customSensors.forEach(sensor => {
        if (sensor && sensor.id && !SENSOR_LIBRARY.some(item => item.id === sensor.id)) {
            SENSOR_LIBRARY.push(sensor);
        }
    });
}

function suggestSensorsAI() {
    const history = dataHistory.slice(-50); // Last 50 readings
    const suggestions = [];
    const selected = getSelectedSensors();

    if (history.length < 10) {
        // For new users, suggest basic sensors if not selected
        ['temperature', 'humidity', 'gas'].forEach(id => {
            if (!selected.includes(id)) suggestions.push(id);
        });
        if (suggestions.length === 0) {
            // If basic are selected, suggest advanced ones
            ['pressure', 'light', 'battery', 'motion', 'sound'].forEach(id => {
                if (!selected.includes(id)) suggestions.push(id);
            });
        }
    } else {
        const avgTemp = history.reduce((sum, r) => sum + (r.temperature || 0), 0) / history.length;
        const avgHum = history.reduce((sum, r) => sum + (r.humidity || 0), 0) / history.length;
        const avgGas = history.reduce((sum, r) => sum + (r.gas || 0), 0) / history.length;

        if (avgTemp > 30 && !selected.includes('humidity')) suggestions.push('humidity');
        if (avgGas > 1000 && !selected.includes('co2')) suggestions.push('co2');
        if (avgTemp > 25 && !selected.includes('pressure')) suggestions.push('pressure');
        if (!selected.includes('battery')) suggestions.push('battery');
        if (!selected.includes('light')) suggestions.push('light');

        // If no data-based suggestions, suggest popular ones
        if (suggestions.length === 0) {
            ['motion', 'sound', 'vibration', 'soil_moisture', 'wind_speed'].forEach(id => {
                if (!selected.includes(id)) suggestions.push(id);
            });
        }
    }

    const uniqueSuggestions = [...new Set(suggestions)].filter(id => !selected.includes(id));
    return uniqueSuggestions.slice(0, 5); // Max 5 suggestions
}

function applyAISuggestions() {
    const suggestions = suggestSensorsAI();
    if (suggestions.length === 0) {
        showAlert('No new sensor suggestions available based on your data.');
        return;
    }

    const currentSelected = getSelectedSensors();
    const newSelection = [...new Set([...currentSelected, ...suggestions])];
    localStorage.setItem('selectedSensors', JSON.stringify(newSelection));
    renderDashboardSensors();
    renderSensorSelector();
    const summary = document.getElementById('selectedSensorSummary');
    if (summary) {
        summary.innerText = 'AI suggested sensors added: ' + suggestions.map(id => getSensorMeta(id)?.name || id).join(', ');
    }
    showAlert('AI ne ' + suggestions.length + ' sensors suggest kiye aur add kar diye!');
}

const LED_COLOR_OPTIONS = ['Red','Green','Blue','Yellow','Purple','White','Orange','Pink','Cyan','Magenta','Amber','Teal'];
let selectedLedColor = localStorage.getItem('selectedLedColor') || 'Green';
let selectedSensors = [];
let sensorWidgets = {};
let sensorBuffers = {};
let networkDeviceId = "";
let networkPollingInterval = null;
let isSerialConnected = false;

function getSensorMeta(id) {
    return SENSOR_LIBRARY.find(sensor => sensor.id === id);
}

function getStoredDeviceId() {
    return localStorage.getItem('networkDeviceId') || '';
}

function setStoredDeviceId(id) {
    if (id) localStorage.setItem('networkDeviceId', id);
    else localStorage.removeItem('networkDeviceId');
}

function updateDeviceInput() {
    const input = document.getElementById('deviceIdInput');
    if (input) input.value = getStoredDeviceId();
}

function setDataSource(source) {
    const badge = document.getElementById('dataSourceBadge');
    if (badge) {
        badge.innerHTML = `<strong>Source:</strong> ${source}`;
    }
}

function startNetworkDevice() {
    const input = document.getElementById('deviceIdInput');
    if (!input) return;
    const id = input.value.trim();
    if (!id) {
        showAlert('Enter a valid Device ID to use network mode.');
        return;
    }
    networkDeviceId = id;
    setStoredDeviceId(id);
    startNetworkPolling();
    setDataSource(`Network: ${id}`);
    showAlert(`Network device set to ${id}`);
}

function stopNetworkDevice() {
    networkDeviceId = '';
    setStoredDeviceId('');
    if (networkPollingInterval) {
        clearInterval(networkPollingInterval);
        networkPollingInterval = null;
    }
    setDataSource('None');
    showAlert('Network device polling stopped.');
}

function startNetworkPolling() {
    if (networkPollingInterval) return;
    if (!networkDeviceId) networkDeviceId = getStoredDeviceId();
    if (!networkDeviceId) return;
    fetchLatestDeviceData();
    networkPollingInterval = setInterval(fetchLatestDeviceData, 3000);
}

async function fetchLatestDeviceData() {
    if (isSerialConnected) return;
    const id = networkDeviceId || getStoredDeviceId();
    if (!id) return;

    try {
        const res = await fetch(`${API}/device/latest/${encodeURIComponent(id)}`, {
            headers: getAuthHeaders()
        });
        if (!res.ok) {
            if (res.status === 404) {
                setDataSource(`Network: ${id} (not found)`);
            }
            return;
        }
        const data = await res.json();
        if (data && Object.keys(data).length > 0) {
            updateUI(data);
            setDataSource(`Network: ${id}`);
        }
    } catch (err) {
        console.error('Network fetch error:', err);
        setDataSource(`Network: ${id} (offline)`);
    }
}


function getSelectedSensors() {
    try {
        const stored = JSON.parse(localStorage.getItem('selectedSensors'));
        if (Array.isArray(stored) && stored.length > 0) return stored;
    } catch (err) {
        return DEFAULT_SENSORS;
    }
    return DEFAULT_SENSORS;
}

function renderSensorSelector() {
    const container = document.getElementById('sensorSelector');
    if (!container) return;
    const selected = getSelectedSensors();
    container.innerHTML = SENSOR_LIBRARY.map(sensor => `
        <label>
            <input type="checkbox" value="${sensor.id}" ${selected.includes(sensor.id) ? 'checked' : ''} />
            ${sensor.name}
        </label>
    `).join('');
}

function saveSensorSelection() {
    const inputs = Array.from(document.querySelectorAll('#sensorSelector input[type="checkbox"]'));
    const selection = inputs.filter(input => input.checked).map(input => input.value);
    if (selection.length === 0) {
        showAlert('Select at least one sensor before saving.');
        return;
    }
    localStorage.setItem('selectedSensors', JSON.stringify(selection));
    renderDashboardSensors();
    const summary = document.getElementById('selectedSensorSummary');
    if (summary) {
        summary.innerText = 'Selected sensors: ' + selection.map(id => getSensorMeta(id)?.name || id).join(', ');
    }
    const modal = document.getElementById('customizeModal');
    if (modal && !modal.classList.contains('hidden')) {
        toggleSensorModal();
    }
}

function resetSensorSelection() {
    localStorage.removeItem('selectedSensors');
    renderSensorSelector();
    renderDashboardSensors();
    const modal = document.getElementById('customizeModal');
    if (modal && !modal.classList.contains('hidden')) {
        toggleSensorModal();
    }
}

function renderDashboardSensors() {
    selectedSensors = getSelectedSensors();
    const cardArea = document.getElementById('sensorCards');
    const chartArea = document.getElementById('sensorCharts');
    if (!cardArea || !chartArea) return;

    cardArea.innerHTML = '';
    chartArea.innerHTML = '';
    sensorWidgets = {};
    sensorBuffers = {};

    selectedSensors.forEach(sensorId => {
        const meta = getSensorMeta(sensorId);
        if (!meta) return;

        const card = document.createElement('div');
        card.className = 'card sensor-card';
        card.innerHTML = `
            <h3>${meta.name}</h3>
            <div class="value" id="sensor-${sensorId}-value">-- ${meta.unit}</div>
            ${meta.type === 'gauge' ? `<canvas id="sensor-${sensorId}-gauge" style="max-width: 220px; margin-top: 18px;"></canvas>` : ''}
        `;
        cardArea.appendChild(card);

        const chartCard = document.createElement('div');
        chartCard.className = 'card sensor-chart-card';
        chartCard.innerHTML = `
            <h3>${meta.name} Trend</h3>
            <canvas id="chart-${sensorId}"></canvas>
        `;
        chartArea.appendChild(chartCard);

        const valueEl = card.querySelector(`#sensor-${sensorId}-value`);
        let gauge = null;
        if (meta.type === 'gauge') {
            const gaugeCanvas = card.querySelector(`#sensor-${sensorId}-gauge`);
            gauge = new Gauge(gaugeCanvas).setOptions({ angle: -0.2, lineWidth: 0.2, radiusScale: 1 });
            gauge.maxValue = meta.max || 100;
            gauge.set(0);
        }

        const ctx = chartCard.querySelector(`#chart-${sensorId}`);
        const chart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: [],
                datasets: [{
                    label: `${meta.name} ${meta.unit}`,
                    data: [],
                    borderColor: meta.color,
                    backgroundColor: 'transparent',
                    borderWidth: 2,
                    tension: 0.3,
                    pointRadius: 3,
                    pointBackgroundColor: meta.color
                }]
            },
            options: {
                responsive: true,
                scales: {
                    y: { beginAtZero: true, ticks: { color: '#94e4ff' } }
                },
                plugins: {
                    legend: { labels: { color: '#94e4ff' } }
                }
            }
        });

        sensorWidgets[sensorId] = { chart, gauge, valueEl, meta };
        sensorBuffers[sensorId] = [];
    });

    const summary = document.getElementById('selectedSensorSummary');
    if (summary) {
        summary.innerText = selectedSensors.length
            ? 'Selected sensors: ' + selectedSensors.map(id => getSensorMeta(id)?.name || id).join(', ')
            : 'No sensors selected.';
    }
}

function updateSensorWidgets(values) {
    const now = new Date();
    const label = now.toLocaleTimeString('en-GB');

    selectedSensors.forEach(sensorId => {
        const widget = sensorWidgets[sensorId];
        if (!widget) return;
        const rawValue = values[sensorId] ??
            (sensorId === 'temperature' ? values.temp :
            sensorId === 'humidity' ? values.hum :
            sensorId === 'gas' ? values.gas : undefined);

        if (rawValue === undefined || rawValue === null || Number.isNaN(rawValue)) {
            widget.valueEl.innerText = `-- ${widget.meta.unit}`.trim();
            return;
        }

        const parsed = parseFloat(rawValue);
        widget.valueEl.innerText = `${parsed.toFixed(1)} ${widget.meta.unit}`.trim();
        if (widget.gauge) widget.gauge.set(parsed);

        const buffer = sensorBuffers[sensorId];
        buffer.push({ label, value: parsed });
        if (buffer.length > 20) buffer.shift();

        widget.chart.data.labels = buffer.map(entry => entry.label);
        widget.chart.data.datasets[0].data = buffer.map(entry => entry.value);
        widget.chart.update();
    });
}

/* ============ DATA HISTORY ============ */
function loadDataHistory() {
    try {
        dataHistory = JSON.parse(localStorage.getItem("dataHistory") || "[]");
    } catch {
        dataHistory = [];
    }
    renderDataHistory();
}

function saveDataToHistory(values) {
    const now = new Date();
    const dateStr = now.toISOString().slice(0, 10);
    const timeStr = now.toLocaleTimeString('en-GB');

    const record = {
        date: dateStr,
        time: timeStr,
        temperature: values.temperature ?? values.temp ?? null,
        humidity: values.humidity ?? values.hum ?? null,
        gas: values.gas ?? null,
        ...values
    };

    dataHistory.push(record);
    // Keep only last 1000 records to avoid storage overflow
    if (dataHistory.length > 1000) {
        dataHistory = dataHistory.slice(-1000);
    }
    localStorage.setItem('dataHistory', JSON.stringify(dataHistory));
    renderDataHistory();
}

function renderDataHistory() {
    const tbody = document.getElementById("dataHistoryTable");
    if (!tbody) return;

    if (dataHistory.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" style="padding:12px 8px; color:#94e4ff;">No history available yet.</td></tr>`;
        return;
    }

    const rows = dataHistory.slice(-20).reverse().map(record => `
        <tr style="border-bottom:1px solid rgba(255,255,255,0.08);">
            <td style="padding:10px 8px;">${record.date}</td>
            <td style="padding:10px 8px;">${record.time}</td>
            <td style="padding:10px 8px; text-align:right;">${record.temperature}</td>
            <td style="padding:10px 8px; text-align:right;">${record.humidity}</td>
            <td style="padding:10px 8px; text-align:right;">${record.gas}</td>
        </tr>`);

    tbody.innerHTML = rows.join("");
}

function clearDataHistory() {
    dataHistory = [];
    localStorage.removeItem("dataHistory");
    renderDataHistory();
}

function getSavedSmsNumbers() {
    try {
        return JSON.parse(localStorage.getItem("smsNumbers") || "[]");
    } catch {
        return [];
    }
}

function setSavedSmsNumbers(numbers) {
    localStorage.setItem("smsNumbers", JSON.stringify(numbers));
}

function renderSavedNumbers() {
    const area = document.getElementById("savedNumbersArea");
    const list = getSavedSmsNumbers();
    if (!list.length) {
        area.innerHTML = `<div class="saved-number-empty">No saved numbers yet. Save up to 3 Indian mobile numbers.</div>`;
        return;
    }
    area.innerHTML = list.map(num => `
        <div class="saved-number-item">
            <span>${num}</span>
            <button onclick="removeSmsNumber('${num}')">Remove</button>
        </div>
    `).join("");
}

function removeSmsNumber(number) {
    const list = getSavedSmsNumbers().filter(n => n !== number);
    setSavedSmsNumbers(list);
    const status = document.getElementById("smsStatus");
    status.innerText = `✅ Removed ${number}`;
    status.style.color = "#00eaff";
    renderSavedNumbers();
}

function clearSmsNumbers() {
    setSavedSmsNumbers([]);
    const status = document.getElementById("smsStatus");
    status.innerText = "✅ All saved numbers removed";
    status.style.color = "#00eaff";
    renderSavedNumbers();
}


function formatIndianNumber(value) {
    if (!value) return "";
    let digits = value.replace(/\D/g, "");
    if (digits.length === 10) {
        return "+91" + digits;
    }
    if (digits.length === 11 && digits.startsWith("0")) {
        return "+91" + digits.slice(1);
    }
    if (digits.length === 12 && digits.startsWith("91")) {
        return "+91" + digits.slice(2);
    }
    if (digits.length === 13 && digits.startsWith("091")) {
        return "+91" + digits.slice(3);
    }
    if (value.startsWith("+91") && digits.length === 12) {
        return "+91" + digits.slice(2);
    }
    return value;
}

function isValidIndianNumber(value) {
    const formatted = formatIndianNumber(value);
    return /^\+91[6-9]\d{9}$/.test(formatted);
}

function saveSmsNumber() {
    const input = document.getElementById("smsNumber");
    const status = document.getElementById("smsStatus");
    const formatted = formatIndianNumber(input.value.trim());
    if (!isValidIndianNumber(formatted)) {
        status.innerText = "❌ Enter a valid Indian mobile number";
        status.style.color = "#ff5555";
        return;
    }
    const list = getSavedSmsNumbers();
    if (list.includes(formatted)) {
        status.innerText = "❌ Number already saved";
        status.style.color = "#ff5555";
        return;
    }
    if (list.length >= SMS_MAX_NUMBER) {
        status.innerText = "❌ Maximum 3 numbers allowed";
        status.style.color = "#ff5555";
        return;
    }
    list.push(formatted);
    setSavedSmsNumbers(list);
    input.value = "";
    status.innerText = "✅ Number saved for automatic alerts";
    status.style.color = "#00eaff";
    renderSavedNumbers();
}


/* ============ FORM TOGGLE ============ */
function toggleForms() {
    const loginForm = document.getElementById("loginForm");
    const signupForm = document.getElementById("signupForm");
    const loginTitle = document.getElementById("loginTitle");
    
    if (loginForm.style.display === "none") {
        loginForm.style.display = "block";
        signupForm.style.display = "none";
        loginTitle.innerText = "🔐 Login";
    } else {
        loginForm.style.display = "none";
        signupForm.style.display = "block";
        loginTitle.innerText = "🆕 Signup";
    }
    document.getElementById("loginMsg").innerText = "";
}

/* ============ AUTHENTICATION ============ */
function updateThemeButton(theme) {
    const btn = document.getElementById("themeBtn");
    if (!btn) return;
    btn.innerText = theme === 'light' ? '🌙 Dark' : '☀️ Light';
}

function applyStoredTheme() {
    let theme = localStorage.getItem("theme");
    if (!theme) {
        theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    document.body.classList.toggle("light", theme === 'light');
    updateThemeButton(theme);
}

function initApp() {
    loadCustomSensors();
    applyStoredTheme();
    if (localStorage.getItem("token")) {
        showDashboard();
    }

    const themeButton = document.getElementById("themeBtn");
    if (themeButton) {
        themeButton.type = 'button';
        themeButton.addEventListener('click', toggleTheme);
    }

    const connectButton = document.getElementById("connectBtn");
    if (connectButton) {
        connectButton.addEventListener('click', connectSerial);
    }

    const aiToggle = document.getElementById('aiToggleBtn');
    if (aiToggle) {
        aiToggle.addEventListener('click', () => openTopPanel('ai'));
    }

    const ledToggle = document.getElementById('ledStatusButton');
    if (ledToggle) {
        ledToggle.addEventListener('click', () => openTopPanel('led'));
    }

    const smsToggle = document.getElementById('smsToggleBtn');
    if (smsToggle) {
        smsToggle.addEventListener('click', () => openTopPanel('sms'));
    }

    const assistantBubble = document.getElementById('assistantBubbleBtn');
    if (assistantBubble) {
        assistantBubble.addEventListener('click', () => openTopPanel('ai'));
    }

    const navButtons = document.querySelectorAll('.main-nav .nav-btn');
    navButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            const page = btn.id.replace('nav-', '');
            if (page) showPage(page);
        });
    });

    renderSelectedLedColor();
    renderLedPanel();
    renderSavedNumbers();
    bindChatAssistant();
    loadChannelsState();
    populateChannelSelectors();
    updateSelectedChannelInfo();
    window.login = login;
    window.signup = signup;
    window.toggleForms = toggleForms;
    window.showPage = showPage;
    window.startNetworkDevice = startNetworkDevice;
    window.stopNetworkDevice = stopNetworkDevice;
    window.toggleSensorModal = toggleSensorModal;
    window.toggleDataHistory = toggleDataHistory;
    window.toggleChannelManager = toggleChannelManager;
    window.toggleAlertManager = toggleAlertManager;
    window.exportData = exportData;
    window.logout = logout;
    window.openTopPanel = openTopPanel;
    window.closeTopPanel = closeTopPanel;
    window.saveSmsNumber = saveSmsNumber;
    window.clearSmsNumbers = clearSmsNumbers;
    window.applyAISuggestions = applyAISuggestions;
    window.addCustomSensor = addCustomSensor;
    window.saveSensorSelection = saveSensorSelection;
    window.resetSensorSelection = resetSensorSelection;
    window.showTutorial = showTutorial;
    window.startSimulation = startSimulation;
    window.stopSimulation = stopSimulation;
    window.loadProject = loadProject;
    window.postToForum = postToForum;
    window.viewChannel = viewChannel;
    window.editChannel = editChannel;
    window.shareChannel = shareChannel;
    window.createNewChannel = createNewChannel;
    window.updateSelectedChannelInfo = updateSelectedChannelInfo;
    window.pushLatestDataToChannel = pushLatestDataToChannel;
    window.viewSelectedChannelDetails = viewSelectedChannelDetails;
    window.exportSelectedChannelCsv = exportSelectedChannelCsv;
    window.subscribeToChannel = subscribeToChannel;
    window.viewPublicChannel = viewPublicChannel;
    window.runStatisticalAnalysis = runStatisticalAnalysis;
    window.runPrediction = runPrediction;
    window.analyzeCorrelations = analyzeCorrelations;
    window.regenerateApiKey = regenerateApiKey;
    window.selectApiChannel = selectApiChannel;
    window.showArduinoCode = showArduinoCode;
    window.showESPCode = showESPCode;
    window.showRaspberryCode = showRaspberryCode;
    window.showParticleCode = showParticleCode;
    window.copyToClipboard = copyToClipboard;
    updateDeviceInput();
    networkDeviceId = getStoredDeviceId();
    if (networkDeviceId) {
        startNetworkPolling();
    }
}

if (document.readyState !== 'loading') {
    initApp();
} else {
    document.addEventListener('DOMContentLoaded', initApp);
}

async function signup() {
    const suser = document.getElementById("suser");
    const spass = document.getElementById("spass");
    const spass2 = document.getElementById("spass2");
    const msg = document.getElementById("loginMsg");

    if(!suser.value || !spass.value || !spass2.value){
        msg.innerText = "❌ Please fill all fields";
        msg.style.color = "#ff5555";
        return;
    }

    if(spass.value !== spass2.value){
        msg.innerText = "❌ Passwords don't match";
        msg.style.color = "#ff5555";
        return;
    }

    try {
        let res = await fetch(API + "/auth/signup", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({
                username: suser.value,
                password: spass.value
            })
        });

        let data = await res.json();

        if(res.ok){
            msg.innerText = "✅ " + (data.msg || "Successfully registered!");
            msg.style.color = "#00eaff";
            setTimeout(() => {
                document.getElementById("luser").value = suser.value;
                document.getElementById("lpass").value = spass.value;
                login();
            }, 1500);
        } else {
            msg.innerText = "❌ " + (data.msg || "Signup failed");
            msg.style.color = "#ff5555";
        }
    } catch(err){
        msg.innerText = "❌ Failed to connect to backend. Start the backend server at port 5000.";
        msg.style.color = "#ff5555";
        console.error(err);
    }
}

async function login(username, password) {
    const luser = username || document.getElementById("luser").value;
    const lpass = password || document.getElementById("lpass").value;
    const msg = document.getElementById("loginMsg");

    if(!luser || !lpass){
        msg.innerText = "❌ Please fill all fields";
        msg.style.color = "#ff5555";
        return;
    }

    try {
        let res = await fetch(API + "/auth/login", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({
                username: luser,
                password: lpass
            })
        });

        let data = await res.json();

        if(res.ok && data.token){
            localStorage.setItem("token", data.token);
            msg.innerText = "✅ Login successful! Loading...";
            msg.style.color = "#00eaff";
            setTimeout(() => showDashboard(), 800);
        } else {
            msg.innerText = "❌ " + (data.msg || "Login failed");
            msg.style.color = "#ff5555";
        }
    } catch(err){
        msg.innerText = "❌ Failed to connect to backend. Start the backend server at port 5000.";
        msg.style.color = "#ff5555";
        console.error(err);
    }
}

function logout() {
    localStorage.removeItem("token");
    location.reload();
}

/* ============ DASHBOARD DISPLAY ============ */
function showDashboard() {
    document.getElementById("loginContainer").classList.add("hidden");
    document.getElementById("dashboard").style.display = "block";
    // Hide other pages
    ['tutorialsPage', 'simulatorPage', 'projectsPage', 'forumPage', 'historyPage'].forEach(page => {
        const el = document.getElementById(page);
        if (el) el.style.display = 'none';
    });
    loadDataHistory();
    renderSensorSelector();
    renderDashboardSensors();
    setDataSource(networkDeviceId ? `Network: ${networkDeviceId}` : 'None');
    speak("Welcome! Dashboard ready");
}

function toggleSensorModal() {
    const modal = document.getElementById('customizeModal');
    if (!modal) return;
    modal.classList.toggle('hidden');
    if (!modal.classList.contains('hidden')) {
        renderSensorSelector();
        renderDashboardSensors();
    }
}

function toggleTheme() {
    const isLight = document.body.classList.toggle("light");
    const theme = isLight ? 'light' : 'dark';
    localStorage.setItem("theme", theme);
    updateThemeButton(theme);
}

/* ============ GAUGES ============ */
let tempGauge, humGauge, gasGauge;

function initGauges() {
    tempGauge = new Gauge(document.getElementById("tempGauge")).setOptions({
        angle: -0.2, lineWidth: 0.2, radiusScale: 1
    });
    tempGauge.maxValue = 80;
    tempGauge.set(0);

    humGauge = new Gauge(document.getElementById("humGauge")).setOptions({
        angle: -0.2, lineWidth: 0.2, radiusScale: 1
    });
    humGauge.maxValue = 100;
    humGauge.set(0);

    gasGauge = new Gauge(document.getElementById("gasGauge")).setOptions({
        angle: -0.2, lineWidth: 0.2, radiusScale: 1
    });
    gasGauge.maxValue = 65535;
    gasGauge.set(0);
}

/* ============ CHARTS ============ */
let tempChart, humChart, gasChart;

function initCharts() {
    tempChart = new Chart(document.getElementById("tempChart"), {
        type: "line",
        data: {
            labels: [],
            datasets: [{
                label: "Temperature °C",
                data: [],
                borderColor: "#4dd0e1",
                backgroundColor: "transparent",
                borderWidth: 2,
                tension: 0.3,
                pointRadius: 3,
                pointBackgroundColor: "#4dd0e1"
            }]
        },
        options: {
            responsive: true,
            scales: {
                y: { beginAtZero: true, ticks: { color: "#94e4ff" } }
            },
            plugins: {
                legend: { labels: { color: "#94e4ff" } }
            }
        }
    });

    humChart = new Chart(document.getElementById("humChart"), {
        type: "line",
        data: {
            labels: [],
            datasets: [{
                label: "Humidity %",
                data: [],
                borderColor: "#42a5f5",
                backgroundColor: "transparent",
                borderWidth: 2,
                tension: 0.3,
                pointRadius: 3,
                pointBackgroundColor: "#42a5f5"
            }]
        },
        options: {
            responsive: true,
            scales: {
                y: { beginAtZero: true, ticks: { color: "#94e4ff" } }
            },
            plugins: {
                legend: { labels: { color: "#94e4ff" } }
            }
        }
    });

    gasChart = new Chart(document.getElementById("gasChart"), {
        type: "line",
        data: {
            labels: [],
            datasets: [{
                label: "Gas Level",
                data: [],
                borderColor: "#ff9100",
                backgroundColor: "transparent",
                borderWidth: 2,
                tension: 0.3,
                pointRadius: 3,
                pointBackgroundColor: "#ff9100"
            }]
        },
        options: {
            responsive: true,
            scales: {
                y: { beginAtZero: true, ticks: { color: "#94e4ff" } }
            },
            plugins: {
                legend: { labels: { color: "#94e4ff" } }
            }
        }
    });
}

/* ============ SERIAL CONNECTION ============ */
async function connectSerial() {
    try {
        port = await navigator.serial.requestPort();
        await port.open({ baudRate: 115200 });
        reader = port.readable.getReader();
        isSerialConnected = true;
        document.getElementById("connectBtn").innerText = "🔌 Connected";
        setStatus("Connected", "rgba(70, 210, 153, 0.18)");
        setDataSource('Serial');
        speak("Device connected successfully");
        readSerial();
    } catch (e) {
        isSerialConnected = false;
        setStatus("Disconnected", "rgba(255, 99, 71, 0.12)");
        showAlert("Connection Failed: " + e.message);
        console.error(e);
    }
}

async function readSerial() {
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
        try {
            const { value, done } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            let lines = buffer.split(/\r?\n/);
            buffer = lines.pop();

            for (let line of lines) {
                line = line.trim();
                if (!line) continue;

                let nums = line.match(/-?\d+(?:\.\d+)?/g);
                if (!nums || nums.length < 3) continue;

                const values = {
                    temp: parseFloat(nums[0]),
                    hum: parseFloat(nums[1]),
                    gas: parseFloat(nums[2])
                };

                const extraSensors = getSelectedSensors().filter(id => !['temperature', 'humidity', 'gas'].includes(id));
                for (let i = 0; i < extraSensors.length && nums.length > i + 3; i++) {
                    values[extraSensors[i]] = parseFloat(nums[i + 3]);
                }

                updateUI(values);
            }
        } catch (e) {
            console.error("Serial read error:", e);
            isSerialConnected = false;
            setDataSource(networkDeviceId ? `Network: ${networkDeviceId}` : 'None');
            break;
        }
    }
    isSerialConnected = false;
    setDataSource(networkDeviceId ? `Network: ${networkDeviceId}` : 'None');
}

/* ============ UPDATE UI ============ */
function updateUI(values) {
    const temp = values.temperature ?? values.temp ?? null;
    const hum = values.humidity ?? values.hum ?? null;
    const gas = values.gas ?? null;

    // Keep the chosen LED color label intact when sensor data updates
    const ledStatus = gas !== null && gas > 30000 ? "🔵 Gas Detected (Blue LED ON)" : temp !== null && temp > 35 ? "🔴 High Temp (Red LED ON)" : "🟢 Normal (Green LED ON)";

    // Speak when LED status becomes normal
    if (ledStatus === "🟢 Normal (Green LED ON)" && aiState.lastLedState !== "normal") {
        const nowSpeak = Date.now();
        if (nowSpeak - aiState.lastSpeakTime >= 3000) {
            aiState.lastSpeakTime = nowSpeak;
            speak("Situation is normal, feel free");
        }
    }

    const now = new Date();
    const dateStr = now.toISOString().slice(0, 10); // YYYY-MM-DD
    const timeStr = now.toLocaleTimeString('en-GB');
    const chartLabel = `${dateStr} ${timeStr}`;
    csv += `${dateStr},${timeStr},${temp !== null ? temp.toFixed(1) : '--'},${hum !== null ? hum.toFixed(1) : '--'},${gas !== null ? Math.round(gas) : '--'}\n`;

    updateSensorWidgets(values);

    saveDataToHistory(values);

    // AI Logic
    aiAssistant(temp, hum, gas);
}

/* ============ AI ASSISTANT ============ */
function getGasName(gas) {
    if (gas > 58000) return "Ammonia / Carbon Dioxide / LPG";
    if (gas > 52000) return "Ammonia / LPG";
    if (gas > 47000) return "Propane / LPG / Acetone";
    if (gas > 42000) return "LPG / Propane / Toluene";
    if (gas > 36000) return "Natural gas / Methane / Nitrogen Oxides";
    if (gas > 32000) return "Smoke / Alcohol (Ethanol) / Sulfide";
    if (gas > 26000) return "Smoke / Toluene / Benzene";
    if (gas > 20000) return "Alcohol (Ethanol) / Acetone / Carbon Dioxide";
    if (gas > 14000) return "Low gas trace / Carbon Dioxide";
    return "Normal air";
}

function makeFeatureVector(current, previous) {
    return [
        current.temp,
        current.humidity,
        current.gas,
        current.temp - previous.temp,
        current.humidity - previous.humidity,
        current.gas - previous.gas
    ];
}

function sigmoid(x) {
    return 1 / (1 + Math.exp(-x));
}

function trainLogisticRegression(features, labels, epochs = 200, lr = 0.05) {
    const dim = features[0].length;
    const weights = Array(dim).fill(0);
    let bias = 0;

    for (let epoch = 0; epoch < epochs; epoch++) {
        const grads = Array(dim).fill(0);
        let biasGrad = 0;

        for (let i = 0; i < features.length; i++) {
            const x = features[i];
            const y = labels[i];
            let z = bias;
            for (let j = 0; j < dim; j++) {
                z += weights[j] * x[j];
            }
            const pred = sigmoid(z);
            const error = pred - y;
            biasGrad += error;
            for (let j = 0; j < dim; j++) {
                grads[j] += error * x[j];
            }
        }

        const n = features.length;
        for (let j = 0; j < dim; j++) {
            weights[j] -= lr * grads[j] / n;
        }
        bias -= lr * biasGrad / n;
    }

    return { weights, bias };
}

function buildTrainingData() {
    const history = dataHistory;
    if (!history || history.length < 12) return null;

    const features = [];
    const labels = [];

    for (let i = 1; i < history.length - 5; i++) {
        const current = history[i];
        const previous = history[i - 1];
        const futureWindow = history.slice(i + 1, i + 6);
        const futureAlert = futureWindow.some(r => r.temperature > 40 || r.gas > 30000 || r.humidity > 80);
        features.push(makeFeatureVector(current, previous));
        labels.push(futureAlert ? 1 : 0);
    }

    return { features, labels };
}

function predictHighAlertML(temp, hum, gas) {
    const training = buildTrainingData();
    if (!training) return null;

    const { features, labels } = training;
    const model = trainLogisticRegression(features, labels);
    const prev = dataHistory[dataHistory.length - 1] || { temperature: temp, humidity: hum, gas };
    const featureVector = makeFeatureVector({ temp, humidity: hum, gas }, prev);

    let z = model.bias;
    for (let j = 0; j < model.weights.length; j++) {
        z += model.weights[j] * featureVector[j];
    }
    const probability = sigmoid(z);
    if (probability > 0.65) {
        return {
            probability,
            message: probability > 0.85 ? "High alert predicted soon by ML model" : "Possible high alert trend detected by ML model",
            action: probability > 0.85 ?
                "AI Solution: Take immediate preventive action — cool down the area, ventilate, and inspect gas sources now." :
                "AI Solution: Monitor conditions closely and reduce heat or gas sources to avoid escalation."
        };
    }
    return null;
}

function getPrediction(readings) {
    if (!readings || readings.length < 4) return null;
    const first = readings[0];
    const last = readings[readings.length - 1];
    const count = readings.length - 1;
    const tempSlope = (last.temp - first.temp) / count;
    const gasSlope = (last.gas - first.gas) / count;
    const humSlope = (last.hum - first.hum) / count;

    if (tempSlope > 0.7 && last.temp >= 34) {
        const projected = last.temp + tempSlope * 2;
        if (projected >= 40) {
            return {
                message: "Temperature is rising fast — high alert likely soon",
                action: "AI Solution: Cool the area now, reduce heat sources, and improve ventilation to avoid a critical temperature spike."
            };
        }
    }

    if (gasSlope > 1500 && last.gas >= 26000) {
        const projected = last.gas + gasSlope * 2;
        if (projected >= 30000) {
            return {
                message: "Gas levels are trending upward — high alert likely soon",
                action: "AI Solution: Inspect gas sources, ventilate the area, and prepare to shut off gas equipment before it reaches critical danger."
            };
        }
    }

    if (humSlope > 2 && last.hum >= 75) {
        const projected = last.hum + humSlope * 2;
        if (projected >= 80) {
            return {
                message: "Humidity is rising rapidly — high humidity alert likely soon",
                action: "AI Solution: Run dehumidifiers or increase ventilation to reduce humidity before conditions worsen."
            };
        }
    }

    return null;
}

function aiAssistant(temp, hum, gas) {
    aiState.recentReadings.push({ temp, hum, gas, ts: Date.now() });
    if (aiState.recentReadings.length > 6) {
        aiState.recentReadings.shift();
    }

    const mlPrediction = predictHighAlertML(temp, hum, gas);
    const heuristicPrediction = getPrediction(aiState.recentReadings);
    const prediction = mlPrediction || heuristicPrediction;
    let msg = "🟢 System Normal";
    let solutionText = "";
    let danger = false;
    let dangerReason = [];

    let ledState = "normal";

    if (temp > 40 || gas > 30000) {
        danger = true;
        ledState = "danger";
        msg = "🔴 High Alert! ";
        if (temp > 40) dangerReason.push("high temperature");
        if (gas > 30000) dangerReason.push("gas leak");
        msg += dangerReason.join(" and ") + ".";
        
        if (temp > 40 && gas > 30000) {
            solutionText = "AI Solution: Evacuate the area immediately, call emergency services, ventilate all spaces, and shut down gas sources.";
        } else if (temp > 40) {
            solutionText = "AI Solution: Cool the area immediately with ventilation, turn off heat sources, and spray water to reduce temperature.";
        } else {
            solutionText = "AI Solution: Check for gas leaks, turn off all gas appliances, ventilate thoroughly, and call the gas authority.";
        }
        
        showAlert(msg);

        const phones = getSavedSmsNumbers();
        if (phones.length && aiState.lastSmsAlert !== msg) {
            aiState.lastSmsAlert = msg;
            phones.forEach(phone => {
                if (isValidIndianNumber(phone)) {
                    sendSmsAlert(phone, msg + " Please take immediate action.");
                }
            });
        }

        if (!aiState.alertInProgress || aiState.lastDangerStatus !== msg) {
            aiState.alertInProgress = true;
            aiState.lastDangerStatus = msg;
            aiState.warningInProgress = false;
            aiState.predictionInProgress = false;
            announceDangerSequence(msg, solutionText);
        }
    } else if (prediction) {
        ledState = "warning";
        msg = "🟠 " + prediction.message;
        solutionText = prediction.action;
        showAlert(msg);

        if (!aiState.predictionInProgress || aiState.lastDangerStatus !== msg) {
            aiState.predictionInProgress = true;
            aiState.lastDangerStatus = msg;
            aiState.alertInProgress = false;
            aiState.warningInProgress = false;
            announceWarningSequence(msg, solutionText);
        }
    } else if (temp > 35) {
        ledState = "warning";
        msg = "🔴 Red light warning: Temperature rising";
        solutionText = "AI Solution: Increase air flow, open windows, use a fan, or reduce heat-producing activities to lower temperature.";
        showAlert(msg);

        if (!aiState.warningInProgress || aiState.lastDangerStatus !== msg) {
            aiState.warningInProgress = true;
            aiState.lastDangerStatus = msg;
            aiState.alertInProgress = false;
            aiState.predictionInProgress = false;
            announceWarningSequence(msg, solutionText);
        }
    } else if (hum > 80) {
        ledState = "warning";
        msg = "🟡 High humidity detected";
        solutionText = "AI Solution: Run a dehumidifier, improve ventilation, open windows, or use air conditioning to reduce humidity.";
        showAlert(msg);

        if (!aiState.warningInProgress || aiState.lastDangerStatus !== msg) {
            aiState.warningInProgress = true;
            aiState.lastDangerStatus = msg;
            aiState.alertInProgress = false;
            aiState.predictionInProgress = false;
            announceWarningSequence(msg, solutionText);
        }
    } else {
        ledState = "normal";
        msg = "🟢 System Normal";
        aiState.lastSmsAlert = null;
        
        if (aiState.alertInProgress || aiState.warningInProgress || aiState.predictionInProgress) {
            aiState.alertInProgress = false;
            aiState.warningInProgress = false;
            aiState.predictionInProgress = false;
            aiState.lastDangerStatus = null;
        }
    }

    aiState.lastLedState = ledState;

    document.getElementById("aiText").innerText = msg;
}

function announceDangerSequence(alertText, solutionText) {
    const now = Date.now();
    if (now - aiState.lastSpeakTime >= 3000) {
        aiState.lastSpeakTime = now;
        const utterance = new SpeechSynthesisUtterance(alertText);
        utterance.lang = "en-US";
        utterance.rate = 0.9;
        utterance.onend = () => {
            const solutionUtterance = new SpeechSynthesisUtterance(solutionText);
            solutionUtterance.lang = "en-US";
            solutionUtterance.rate = 0.9;
            window.speechSynthesis.speak(solutionUtterance);
        };
        window.speechSynthesis.speak(utterance);
    }
    setTimeout(() => {
        aiState.alertInProgress = false;
    }, 5000);
}

function announceWarningSequence(alertText, solutionText) {
    const now = Date.now();
    if (now - aiState.lastSpeakTime >= 3000) {
        aiState.lastSpeakTime = now;
        const utterance = new SpeechSynthesisUtterance(alertText);
        utterance.lang = "en-US";
        utterance.rate = 0.9;
        utterance.onend = () => {
            const solutionUtterance = new SpeechSynthesisUtterance(solutionText);
            solutionUtterance.lang = "en-US";
            solutionUtterance.rate = 0.9;
            window.speechSynthesis.speak(solutionUtterance);
        };
        window.speechSynthesis.speak(utterance);
    }
    setTimeout(() => {
        aiState.warningInProgress = false;
    }, 5000);
}

function appendChatBubble(text, sender = 'bot') {
    const chat = document.getElementById('chatMessages');
    if (!chat) return;
    const bubble = document.createElement('div');
    bubble.className = `chat-bubble ${sender}`;
    bubble.innerText = text;
    chat.appendChild(bubble);
    chat.scrollTop = chat.scrollHeight;
}

function generateChatResponse(question) {
    const normalized = question.trim().toLowerCase();
    if (!normalized) {
        return 'Please type your problem so I can help.';
    }

    if (normalized.includes('temperature') || normalized.includes('hot') || normalized.includes('heat')) {
        return 'If the temperature is high, cool the room, open windows, turn off heat sources, and check the sensor reading for spikes.';
    }

    if (normalized.includes('humidity') || normalized.includes('humid')) {
        return 'High humidity? Use a dehumidifier, improve ventilation, and inspect for leaks or damp areas.';
    }

    if (normalized.includes('gas') || normalized.includes('leak')) {
        return 'Gas alert means check for leaks, ventilate the room, shut off gas sources, and verify the gas sensor before using the system again.';
    }

    if (normalized.includes('network') || normalized.includes('connect') || normalized.includes('online')) {
        return 'Use the network button to connect. Ensure your backend server is running and the device ID is valid.';
    }

    if (normalized.includes('sms') || normalized.includes('alert')) {
        return 'Save valid Indian phone numbers in the SMS section. Then the system can send alerts to those numbers.';
    }

    if (normalized.includes('sensor') || normalized.includes('add') || normalized.includes('select')) {
        return 'Open the sensor selector and choose the sensors you want to monitor. I can suggest the best sensors based on your setup.';
    }

    if (normalized.includes('dashboard') || normalized.includes('overview')) {
        return 'The dashboard shows live sensor readings, connection status, and quick actions for alerts, network, and channels.';
    }

    if (normalized.includes('help') || normalized.includes('problem')) {
        return 'Please describe the issue in detail: what you are seeing, what you expected, and which feature you are using.';
    }

    return 'I can help with IoT sensor issues, alerts, network setup, and troubleshooting. Please give me more details about your problem.';
}

function sendChatMessage() {
    const input = document.getElementById('chatInput');
    if (!input) return;
    const message = input.value.trim();
    if (!message) return;
    appendChatBubble(message, 'user');
    input.value = '';
    const response = generateChatResponse(message);
    setTimeout(() => {
        appendChatBubble(response, 'bot');
        const aiStatus = document.getElementById('aiText');
        if (aiStatus) aiStatus.innerText = 'AI Assistant has answered your question.';
        speak(response);
    }, 400);
}

function bindChatAssistant() {
    const sendBtn = document.getElementById('chatSendBtn');
    const input = document.getElementById('chatInput');
    if (sendBtn) {
        sendBtn.addEventListener('click', sendChatMessage);
    }
    if (input) {
        input.addEventListener('keydown', function (event) {
            if (event.key === 'Enter') {
                event.preventDefault();
                sendChatMessage();
            }
        });
    }
}

function toggleAiPanel() {
    const panel = document.getElementById('aiPanelModal');
    const button = document.getElementById('aiToggleBtn');
    if (!panel || !button) return;
    panel.classList.toggle('hidden');
    button.classList.toggle('active-pill', !panel.classList.contains('hidden'));
    if (!panel.classList.contains('hidden')) {
        const input = document.getElementById('chatInput');
        if (input) input.focus();
    }
}

function toggleSmsPanel() {
    const panel = document.getElementById('smsPanelModal');
    const button = document.getElementById('smsToggleBtn');
    if (!panel || !button) return;
    panel.classList.toggle('hidden');
    button.classList.toggle('active-pill', !panel.classList.contains('hidden'));
}

function getSelectedLedColor() {
    return localStorage.getItem('selectedLedColor') || selectedLedColor;
}

function setSelectedLedColor(color) {
    selectedLedColor = color;
    localStorage.setItem('selectedLedColor', color);
    renderSelectedLedColor();
    renderLedPanel();
}

function renderSelectedLedColor() {
    const label = document.getElementById('selectedLedColorLabel');
    const span = document.getElementById('ledStatus');
    const color = getSelectedLedColor();
    if (label) {
        label.innerText = color;
    }
    if (span) {
        span.innerText = color;
    }
}

function renderLedPanel() {
    const grid = document.getElementById('ledColorGrid');
    if (!grid) return;
    const selectedColor = getSelectedLedColor();
    grid.innerHTML = LED_COLOR_OPTIONS.map(color => {
        const className = `led-color-item ${color.toLowerCase()}`;
        const active = color === selectedColor ? ' active' : '';
        return `<button type="button" class="${className}${active}" onclick="setSelectedLedColor('${color}')">${color}</button>`;
    }).join('');
    renderSelectedLedColor();
}

function openTopPanel(panel) {
    const modal = document.getElementById('topPanelModal');
    if (!modal) return;
    modal.classList.remove('hidden');
    const buttons = {
        ai: document.getElementById('aiToggleBtn'),
        led: document.getElementById('ledStatusButton'),
        sms: document.getElementById('smsToggleBtn'),
        assistant: document.getElementById('assistantBubbleBtn')
    };

    ['aiPanelModal', 'ledPanelModal', 'smsPanelModal'].forEach(id => {
        const section = document.getElementById(id);
        if (section) {
            const shouldShow = id === `${panel}PanelModal`;
            section.classList.toggle('hidden', !shouldShow);
        }
    });

    Object.keys(buttons).forEach(key => {
        const button = buttons[key];
        if (button) {
            button.classList.toggle('active-pill', key === panel || (panel === 'ai' && key === 'assistant'));
        }
    });

    if (panel === 'ai') {
        const input = document.getElementById('chatInput');
        if (input) input.focus();
    }
}

function closeTopPanel() {
    const modal = document.getElementById('topPanelModal');
    if (!modal) return;
    modal.classList.add('hidden');
    ['aiToggleBtn', 'ledStatusButton', 'smsToggleBtn', 'assistantBubbleBtn'].forEach(id => {
        const button = document.getElementById(id);
        if (button) button.classList.remove('active-pill');
    });
}

async function sendSmsAlert(to, message) {
    const smsStatus = document.getElementById("smsStatus");
    try {
        const res = await fetch(API + "/notify/sms", {
            method: "POST",
            mode: "cors",
            headers: { 
                "Content-Type": "application/json",
                ...getAuthHeaders()
            },
            body: JSON.stringify({ to, message })
        });
        const rawBody = await res.text();
        let data = { msg: rawBody };
        try {
            data = JSON.parse(rawBody);
        } catch {
            // keep raw text if it's not JSON
        }
        if (res.ok) {
            smsStatus.innerText = `✅ SMS sent to ${to}`;
            smsStatus.style.color = "#00eaff";
        } else if (res.status === 404) {
            smsStatus.innerText = "❌ SMS failed: route not found. Start the backend server at port 5000.";
            smsStatus.style.color = "#ff5555";
        } else {
            smsStatus.innerText = "❌ SMS failed: " + (data.msg || rawBody || "Unable to send");
            smsStatus.style.color = "#ff5555";
        }
    } catch (err) {
        smsStatus.innerText = "❌ SMS failed: backend unreachable. Start the backend server at port 5000.";
        smsStatus.style.color = "#ff5555";
        console.error("SMS request failed:", err);
    }
}

function sendTestSms() {
    const smsNumber = document.getElementById("smsNumber").value.trim();
    const smsStatus = document.getElementById("smsStatus");
    if (!smsNumber) {
        smsStatus.innerText = "❌ Enter a valid phone number";
        smsStatus.style.color = "#ff5555";
        return;
    }
    sendSmsAlert(smsNumber, "This is a test alert from AirShield IoT.");
}

function speak(msg) {
    if(!window.speechSynthesis) return;
    if (window.speechSynthesis.speaking) {
        window.speechSynthesis.cancel();
    }
    const utterance = new SpeechSynthesisUtterance(msg);
    utterance.lang = "en-US";
    utterance.rate = 0.9;
    window.speechSynthesis.speak(utterance);
}

/* ============ UTILITIES ============ */
function setStatus(text, bg) {
    let badge = document.getElementById("statusBadge");
    badge.innerHTML = "<strong>Status:</strong> " + text;
    badge.style.background = bg;
}

function showAlert(msg) {
    const alertBox = document.getElementById("alertBox");
    alertBox.innerText = msg;
    alertBox.style.display = "block";
    setTimeout(() => {
        alertBox.style.display = "none";
    }, 5000);
}

function downloadCSV() {
    let blob = new Blob([csv], {type: "text/csv"});
    let url = URL.createObjectURL(blob);
    let a = document.createElement("a");
    a.href = url;
    a.download = "sensor-data.csv";
    a.click();
    URL.revokeObjectURL(url);
    speak("Data exported as CSV");
}

/* ============ PAGE NAVIGATION ============ */
function toggleDataHistory() {
    showPage('history');
    renderDataHistory();
}

// Page navigation is handled by the final showPage() implementation below.

function showTutorial(type) {
    const tutorials = {
        arduino: `
# Arduino Uno IoT Setup Tutorial

## Required Components:
- Arduino Uno
- DHT11 Temperature & Humidity Sensor
- MQ-135 Gas Sensor
- Jumper wires
- USB cable

## Wiring:
- DHT11: Pin 2
- MQ-135: A0 (Analog)

## Code:
\`\`\`cpp
#include <DHT.h>
#define DHTPIN 2
#define DHTTYPE DHT11
DHT dht(DHTPIN, DHTTYPE);

void setup() {
  Serial.begin(115200);
  dht.begin();
}

void loop() {
  float temp = dht.readTemperature();
  float hum = dht.readHumidity();
  int gas = analogRead(A0);
  
  Serial.print(temp);
  Serial.print(",");
  Serial.print(hum);
  Serial.print(",");
  Serial.println(gas);
  
  delay(2000);
}
\`\`\`

## Connect to Platform:
1. Upload code to Arduino
2. Open this dashboard
3. Click "Connect Pico"
4. Select Arduino port
5. Data will appear automatically!
        `,
        esp8266: `
# ESP8266 Wi-Fi IoT Setup

## Required:
- ESP8266 module
- Sensors (DHT11, MQ-135)
- Wi-Fi network

## Code:
\`\`\`cpp
#include <ESP8266WiFi.h>
#include <ESP8266HTTPClient.h>
#include <DHT.h>

const char* ssid = "YOUR_WIFI";
const char* password = "YOUR_PASS";
const char* server = "http://YOUR_IP:5000/device/upload";

#define DHTPIN 2
DHT dht(DHTPIN, DHT11);

void setup() {
  WiFi.begin(ssid, password);
  dht.begin();
}

void loop() {
  if (WiFi.status() == WL_CONNECTED) {
    float temp = dht.readTemperature();
    int gas = analogRead(A0);
    
    HTTPClient http;
    http.begin(server);
    http.addHeader("Content-Type", "application/json");
    
    String json = "{\"deviceId\":\"esp8266\",\"data\":{\"temp\":" + String(temp) + ",\"gas\":" + String(gas) + "}}";
    http.POST(json);
    http.end();
  }
  delay(5000);
}
\`\`\`
        `,
        raspberry: `
# Raspberry Pi IoT Setup

## Install Dependencies:
\`\`\`bash
sudo apt update
sudo pip3 install requests adafruit-circuitpython-dht
\`\`\`

## Python Code:
\`\`\`python
import time
import requests
import adafruit_dht
import board

dht = adafruit_dht.DHT11(board.D4)

def send_data(temp, hum):
    url = "http://localhost:5000/device/upload"
    data = {
        "deviceId": "raspberry",
        "data": {"temp": temp, "hum": hum}
    }
    requests.post(url, json=data)

while True:
    try:
        temp = dht.temperature
        hum = dht.humidity
        send_data(temp, hum)
    except:
        pass
    time.sleep(5)
\`\`\`
        `,
        ai: `
# AI & Machine Learning in IoT

This platform uses AI to:
- Analyze sensor trends
- Predict future values
- Suggest relevant sensors
- Generate smart alerts

## How it works:
1. Collects historical data
2. Trains ML models on patterns
3. Makes predictions
4. Provides actionable insights

## Example:
If temperature is rising fast, AI suggests:
- Add humidity sensor
- Check ventilation
- Send cooling alerts
        `
    };

    alert(tutorials[type] || 'Tutorial not found');
}

let simulationInterval = null;

function startSimulation() {
    if (simulationInterval) return;
    
    simulationInterval = setInterval(() => {
        const temp = parseInt(document.getElementById('simTemp').value);
        const hum = parseInt(document.getElementById('simHum').value);
        const gas = parseInt(document.getElementById('simGas').value);
        
        // Add some random variation
        const tempVar = temp + (Math.random() - 0.5) * 2;
        const humVar = hum + (Math.random() - 0.5) * 5;
        const gasVar = gas + (Math.random() - 0.5) * 50;
        
        const values = {
            temp: Math.max(0, tempVar),
            hum: Math.max(0, Math.min(100, humVar)),
            gas: Math.max(0, gasVar)
        };
        
        updateUI(values);
    }, 2000);
    
    showAlert('Simulation started! Adjust sliders to change values.');
}

function stopSimulation() {
    if (simulationInterval) {
        clearInterval(simulationInterval);
        simulationInterval = null;
        showAlert('Simulation stopped.');
    }
}

function loadProject(type) {
    const projects = {
        smart_home: ['temperature', 'humidity', 'gas', 'motion', 'light'],
        agriculture: ['temperature', 'humidity', 'soil_moisture', 'light', 'rain'],
        industrial: ['temperature', 'vibration', 'sound', 'pressure', 'current']
    };
    
    const sensors = projects[type];
    if (sensors) {
        localStorage.setItem('selectedSensors', JSON.stringify(sensors));
        renderDashboardSensors();
        showPage('dashboard');
        showAlert(`${type.replace('_', ' ').toUpperCase()} project template loaded!`);
    }
}

function postToForum() {
    const topic = prompt('Enter topic title:');
    const message = prompt('Enter your message:');
    if (topic && message) {
        const posts = document.getElementById('forumPosts');
        const newPost = document.createElement('div');
        newPost.className = 'forum-post';
        newPost.innerHTML = `
            <strong>${topic}</strong>
            <p>${message}</p>
            <small>Posted by You • Just now</small>
        `;
        posts.insertBefore(newPost, posts.firstChild);
        showAlert('Post added to forum!');
    }
}

// Update simulator value displays
document.addEventListener('input', (e) => {
    if (e.target.id === 'simTemp') {
        document.getElementById('simTempVal').textContent = e.target.value + '°C';
    } else if (e.target.id === 'simHum') {
        document.getElementById('simHumVal').textContent = e.target.value + '%';
    } else if (e.target.id === 'simGas') {
        document.getElementById('simGasVal').textContent = e.target.value + ' PPM';
    }
});

// ===== ADVANCED THINGSPEAK-LIKE FEATURES =====

// Channel Management
let channels = [
    {
        id: 'main',
        name: 'Main Environmental Monitor',
        description: 'Private channel for home environment monitoring',
        isPublic: false,
        apiKeys: { write: 'ABC123DEF456GHI789', read: 'XYZ789UVW456RST123' },
        fields: ['temperature', 'humidity', 'gas'],
        created: new Date().toISOString(),
        lastUpdate: new Date().toISOString(),
        entryCount: 1,
        feeds: [
            { timestamp: new Date().toISOString(), temperature: 24.2, humidity: 47.3, gas: 410 }
        ]
    }
];

let publicChannels = [
    {
        id: 'weather',
        name: 'City Weather Station',
        description: 'Public weather data from downtown sensors',
        owner: 'CityIoT',
        fields: ['temperature', 'humidity', 'pressure', 'wind_speed'],
        lastUpdate: new Date().toISOString(),
        entryCount: 45231,
        subscribers: 156
    }
];

let selectedApiChannelId = localStorage.getItem('selectedApiChannelId') || (channels[0] && channels[0].id);

function getChannelById(channelId) {
    return channels.find(channel => channel.id === channelId) || null;
}

function saveChannelsState() {
    localStorage.setItem('iotChannels', JSON.stringify(channels));
    localStorage.setItem('selectedApiChannelId', selectedApiChannelId);
}

function loadChannelsState() {
    try {
        const stored = JSON.parse(localStorage.getItem('iotChannels') || 'null');
        if (Array.isArray(stored) && stored.length > 0) {
            channels = stored;
        }
    } catch (err) {
        console.warn('Unable to load saved channels', err);
    }
    selectedApiChannelId = localStorage.getItem('selectedApiChannelId') || (channels[0] && channels[0].id);
}

function getSelectedChannelFromSelect(selectId) {
    const select = document.getElementById(selectId);
    if (select && select.value) {
        return getChannelById(select.value) || getChannelById(selectedApiChannelId);
    }
    return getChannelById(selectedApiChannelId);
}

function getLatestSensorPayload(fields) {
    const latestReading = dataHistory[dataHistory.length - 1] || {};
    return fields.reduce((payload, field) => {
        if (latestReading[field] !== undefined && latestReading[field] !== null) {
            payload[field] = latestReading[field];
        } else {
            payload[field] = simulateSensorValue(field);
        }
        return payload;
    }, {});
}

function simulateSensorValue(fieldId) {
    const meta = getSensorMeta(fieldId);
    if (!meta) return 0;
    const min = Number(meta.min || 0);
    const max = Number(meta.max || min + 10);
    const value = (min + max) / 2;
    return Number(value.toFixed(fieldId === 'motion' || fieldId === 'vibration' || fieldId === 'sound' ? 0 : 2));
}

function populateChannelSelectors() {
    const channelSelects = ['channelActionSelect', 'apiChannelSelect'];
    channelSelects.forEach(selectId => {
        const select = document.getElementById(selectId);
        if (!select) return;
        select.innerHTML = channels.map(channel => `
            <option value="${channel.id}" ${channel.id === selectedApiChannelId ? 'selected' : ''}>
                ${channel.name}
            </option>
        `).join('');
    });
}

function updateSelectedChannelInfo() {
    const channel = getSelectedChannelFromSelect('channelActionSelect');
    const summary = document.getElementById('selectedChannelSummary');
    if (!channel || !summary) return;
    summary.innerHTML = `
        <span>Channel: <strong>${channel.name}</strong></span>
        <span>Entries: <strong>${channel.entryCount || 0}</strong></span>
        <span>Last update: <strong>${getTimeAgo(new Date(channel.lastUpdate))}</strong></span>
        <span>API Write Key: <code>${channel.apiKeys.write}</code></span>
    `;
}

function pushLatestDataToChannel() {
    const channel = getSelectedChannelFromSelect('channelActionSelect');
    if (!channel) {
        showAlert('Select a channel first');
        return;
    }
    const payload = getLatestSensorPayload(channel.fields);
    channel.feeds = channel.feeds || [];
    const entry = {
        timestamp: new Date().toISOString(),
        ...payload
    };
    channel.feeds.push(entry);
    channel.entryCount = channel.feeds.length;
    channel.lastUpdate = entry.timestamp;
    saveChannelsState();
    loadChannels();
    updateSelectedChannelInfo();
    showAlert(`Data posted to ${channel.name} (${channel.entryCount} entries)`);
}

function viewSelectedChannelDetails() {
    const channel = getSelectedChannelFromSelect('channelActionSelect');
    if (channel) {
        viewChannel(channel.id);
    }
}

function exportSelectedChannelCsv() {
    const channel = getSelectedChannelFromSelect('channelActionSelect');
    if (!channel) {
        showAlert('Select a channel first');
        return;
    }
    if (!channel.feeds || channel.feeds.length === 0) {
        showAlert('This channel has no feed data yet');
        return;
    }
    const allFields = Array.from(new Set(channel.feeds.flatMap(entry => Object.keys(entry))));
    const headers = ['timestamp', ...allFields.filter(key => key !== 'timestamp')];
    const csvRows = [headers.join(',')];

    channel.feeds.forEach(entry => {
        const row = headers.map(field => {
            const value = entry[field];
            if (value === undefined || value === null) return '';
            return String(value).includes(',') ? `"${String(value).replace(/"/g, '""')}"` : String(value);
        });
        csvRows.push(row.join(','));
    });

    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${channel.id}-feeds.csv`;
    link.click();
    URL.revokeObjectURL(url);
    showAlert(`Exported ${channel.name} feed data as CSV`);
}

function selectApiChannel() {
    const select = document.getElementById('apiChannelSelect');
    if (!select) return;
    selectedApiChannelId = select.value;
    saveChannelsState();
    loadApiKeys();
}

function downloadData(content, filename, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
}

function showDetailsModal(title, html) {
    const modal = document.createElement('div');
    modal.className = 'customize-modal';
    modal.innerHTML = `
        <div class="customize-modal-content">
            <h3>${title}</h3>
            ${html}
            <button onclick="this.closest('.customize-modal').remove()">❌ Close</button>
        </div>
    `;
    document.body.appendChild(modal);
}

function showPage(pageName) {
    if (!pageName || typeof pageName !== 'string') return;
    pageName = pageName.toLowerCase();

    // Hide all pages by matching the page container ids
    const allPages = document.querySelectorAll('[id$="Page"], #dashboard');
    allPages.forEach(page => {
        page.style.display = 'none';
    });

    const targetPage = document.getElementById(pageName + (pageName === 'dashboard' ? '' : 'Page')) || document.getElementById(pageName);
    if (targetPage) {
        targetPage.style.display = 'block';
    } else {
        console.warn('showPage: missing target page for', pageName);
    }

    const navButtons = document.querySelectorAll('.nav-btn');
    navButtons.forEach(btn => btn.classList.remove('active'));
    const activeNav = document.getElementById('nav-' + pageName);
    if (activeNav) activeNav.classList.add('active');

    if (pageName === 'channels') loadChannels();
    if (pageName === 'analytics') initializeAnalytics();
    if (pageName === 'api') loadApiKeys();
}
window.showPage = showPage;

function toggleChannelManager() {
    showPage('channels');
}

function loadChannels() {
    const channelsList = document.getElementById('channelsList');
    const publicChannelsList = document.getElementById('publicChannelsList');

    channelsList.innerHTML = channels.map(channel => `
        <div class="channel-item">
            <h4>${channel.name}</h4>
            <p>${channel.description}</p>
            <div class="channel-stats">
                <span>📈 ${channel.entryCount} entries</span>
                <span>🔄 Updated ${getTimeAgo(new Date(channel.lastUpdate))}</span>
                <span>${channel.isPublic ? '🌍 Public' : '🔒 Private'}</span>
            </div>
            <div class="channel-actions">
                <button onclick="viewChannel('${channel.id}')">👁 View</button>
                <button onclick="editChannel('${channel.id}')">✏ Edit</button>
                <button onclick="shareChannel('${channel.id}')">📤 Share</button>
            </div>
        </div>
    `).join('');

    publicChannelsList.innerHTML = publicChannels.map(channel => `
        <div class="channel-item public">
            <h4>${channel.name}</h4>
            <p>${channel.description}</p>
            <div class="channel-stats">
                <span>📈 ${channel.entryCount} entries</span>
                <span>🔄 ${getTimeAgo(new Date(channel.lastUpdate))}</span>
                <span>🌍 Public</span>
            </div>
            <div class="channel-actions">
                <button onclick="subscribeToChannel('${channel.id}')">⭐ Subscribe</button>
                <button onclick="viewPublicChannel('${channel.id}')">👁 View Data</button>
            </div>
        </div>
    `).join('');

    populateChannelSelectors();
    updateSelectedChannelInfo();
}

function createNewChannel() {
    const channelName = prompt('Enter channel name:');
    if (!channelName) return;

    const channelDesc = prompt('Enter channel description:');
    const isPublic = confirm('Make this channel public?');

    const newChannel = {
        id: 'channel_' + Date.now(),
        name: channelName,
        description: channelDesc,
        isPublic: isPublic,
        apiKeys: {
            write: generateApiKey(),
            read: generateApiKey()
        },
        fields: getSelectedSensors(),
        created: new Date().toISOString(),
        lastUpdate: new Date().toISOString(),
        entryCount: 0,
        feeds: []
    };

    channels.push(newChannel);
    saveChannelsState();
    loadChannels();
    showAlert('Channel created successfully!');
}

function viewChannel(channelId) {
    const channel = channels.find(c => c.id === channelId);
    if (!channel) return;

    const feeds = (channel.feeds || []).slice(-5).reverse();
    const feedRows = feeds.length
        ? feeds.map(entry => `
            <tr>
                <td>${new Date(entry.timestamp).toLocaleString()}</td>
                ${channel.fields.map(field => `<td>${entry[field] !== undefined ? entry[field] : '--'}</td>`).join('')}
            </tr>
        `).join('')
        : `<tr><td colspan="${channel.fields.length + 1}">No feed data available yet.</td></tr>`;

    const html = `
        <p><strong>${channel.description}</strong></p>
        <p><strong>Type:</strong> ${channel.isPublic ? 'Public' : 'Private'}</p>
        <p><strong>Fields:</strong> ${channel.fields.join(', ')}</p>
        <p><strong>Total entries:</strong> ${channel.entryCount}</p>
        <p><strong>Write API Key:</strong> <code>${channel.apiKeys.write}</code></p>
        <p><strong>Read API Key:</strong> <code>${channel.apiKeys.read}</code></p>
        <h4>Recent Feed Entries</h4>
        <table class="channel-feed-table">
            <thead>
                <tr>
                    <th>Timestamp</th>
                    ${channel.fields.map(field => `<th>${field}</th>`).join('')}
                </tr>
            </thead>
            <tbody>
                ${feedRows}
            </tbody>
        </table>
    `;
    showDetailsModal(channel.name, html);
}

function editChannel(channelId) {
    const channel = channels.find(c => c.id === channelId);
    if (channel) {
        const newName = prompt('Edit channel name:', channel.name);
        if (newName) {
            channel.name = newName;
            saveChannelsState();
            loadChannels();
            showAlert('Channel updated!');
        }
    }
}

function shareChannel(channelId) {
    const channel = channels.find(c => c.id === channelId);
    if (channel) {
        const shareUrl = `${window.location.origin}/channels/${channel.id}`;
        navigator.clipboard.writeText(shareUrl).then(() => {
            showAlert('Channel URL copied to clipboard!');
        });
    }
}

function subscribeToChannel(channelId) {
    const channel = publicChannels.find(c => c.id === channelId);
    if (channel) {
        channel.subscribers++;
        showAlert(`Subscribed to ${channel.name}!`);
        loadChannels();
    }
}

function viewPublicChannel(channelId) {
    const channel = publicChannels.find(c => c.id === channelId);
    if (channel) {
        showAlert(`Viewing public channel: ${channel.name}\nOwner: ${channel.owner}\nSubscribers: ${channel.subscribers}`);
    }
}

function generateApiKey() {
    return Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15).toUpperCase();
}

// Analytics Functions
function initializeAnalytics() {
    // Initialize prediction chart
    const ctx = document.getElementById('predictionChart');
    if (ctx) {
        new Chart(ctx, {
            type: 'line',
            data: {
                labels: [],
                datasets: [{
                    label: 'Predicted Values',
                    data: [],
                    borderColor: '#007bff',
                    backgroundColor: 'rgba(0, 123, 255, 0.1)',
                    tension: 0.4
                }]
            },
            options: {
                responsive: true,
                plugins: {
                    legend: { display: false }
                },
                scales: {
                    y: { beginAtZero: true }
                }
            }
        });
    }
}

function runStatisticalAnalysis() {
    const sensor = document.getElementById('analyticsSensor').value;
    const period = document.getElementById('analyticsPeriod').value;

    // Filter data based on period
    const now = new Date();
    let hoursBack = 1;
    if (period === '24h') hoursBack = 24;
    else if (period === '7d') hoursBack = 168;
    else if (period === '30d') hoursBack = 720;

    const cutoff = new Date(now.getTime() - (hoursBack * 60 * 60 * 1000));
    const filteredData = dataHistory.filter(entry => new Date(entry.timestamp) > cutoff);

    if (filteredData.length === 0) {
        showAlert('No data available for the selected period');
        return;
    }

    const values = filteredData.map(entry => entry[sensor]).filter(val => val != null);
    if (values.length === 0) {
        showAlert(`No ${sensor} data available`);
        return;
    }

    // Calculate statistics
    const mean = values.reduce((sum, val) => sum + val, 0) / values.length;
    const sorted = [...values].sort((a, b) => a - b);
    const median = sorted.length % 2 === 0
        ? (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2
        : sorted[Math.floor(sorted.length / 2)];
    const stdDev = Math.sqrt(values.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) / values.length);
    const min = Math.min(...values);
    const max = Math.max(...values);

    // Update UI
    document.getElementById('statMean').textContent = mean.toFixed(2);
    document.getElementById('statMedian').textContent = median.toFixed(2);
    document.getElementById('statStdDev').textContent = stdDev.toFixed(2);
    document.getElementById('statMinMax').textContent = `${min.toFixed(2)} / ${max.toFixed(2)}`;

    showAlert('Statistical analysis completed!');
}

function runPrediction() {
    const sensor = document.getElementById('predictionSensor').value;
    const hours = parseInt(document.getElementById('predictionHours').value);

    if (dataHistory.length < 10) {
        showAlert('Need at least 10 data points for prediction');
        return;
    }

    // Simple linear regression for prediction
    const recentData = dataHistory.slice(-20);
    const values = recentData.map(entry => entry[sensor]).filter(val => val != null);

    if (values.length < 5) {
        showAlert(`Not enough ${sensor} data for prediction`);
        return;
    }

    // Calculate trend
    const n = values.length;
    const sumX = (n * (n - 1)) / 2;
    const sumY = values.reduce((sum, val) => sum + val, 0);
    const sumXY = values.reduce((sum, val, idx) => sum + (val * idx), 0);
    const sumXX = (n * (n - 1) * (2 * n - 1)) / 6;

    const slope = (n * sumXY - sumX * sumY) / (n * sumXX - sumX * sumX);
    const intercept = (sumY - slope * sumX) / n;

    // Generate predictions
    const predictions = [];
    const labels = [];
    const lastValue = values[values.length - 1];

    for (let i = 1; i <= hours; i++) {
        const predictedValue = lastValue + (slope * i);
        predictions.push(Math.max(0, predictedValue)); // Ensure non-negative
        labels.push(`+${i}h`);
    }

    // Update chart
    const chart = Chart.getChart('predictionChart');
    if (chart) {
        chart.data.labels = labels;
        chart.data.datasets[0].data = predictions;
        chart.update();
    }

    showAlert(`Prediction generated for next ${hours} hours!`);
}

function analyzeCorrelations() {
    if (dataHistory.length < 20) {
        showAlert('Need at least 20 data points for correlation analysis');
        return;
    }

    const recentData = dataHistory.slice(-50);

    // Calculate correlation between temperature and humidity
    const tempHumData = recentData.filter(entry =>
        entry.temperature != null && entry.humidity != null
    );

    if (tempHumData.length < 10) {
        document.getElementById('tempHumCorr').textContent = 'Insufficient data';
    } else {
        const tempValues = tempHumData.map(entry => entry.temperature);
        const humValues = tempHumData.map(entry => entry.humidity);
        const correlation = calculateCorrelation(tempValues, humValues);
        document.getElementById('tempHumCorr').textContent = correlation.toFixed(3);
    }

    // Calculate correlation between gas and temperature
    const gasTempData = recentData.filter(entry =>
        entry.gas != null && entry.temperature != null
    );

    if (gasTempData.length < 10) {
        document.getElementById('gasTempCorr').textContent = 'Insufficient data';
    } else {
        const gasValues = gasTempData.map(entry => entry.gas);
        const tempValues2 = gasTempData.map(entry => entry.temperature);
        const correlation = calculateCorrelation(gasValues, tempValues2);
        document.getElementById('gasTempCorr').textContent = correlation.toFixed(3);
    }

    showAlert('Correlation analysis completed!');
}

function calculateCorrelation(x, y) {
    const n = x.length;
    const sumX = x.reduce((sum, val) => sum + val, 0);
    const sumY = y.reduce((sum, val) => sum + val, 0);
    const sumXY = x.reduce((sum, val, idx) => sum + (val * y[idx]), 0);
    const sumXX = x.reduce((sum, val) => sum + (val * val), 0);
    const sumYY = y.reduce((sum, val) => sum + (val * val), 0);

    const numerator = n * sumXY - sumX * sumY;
    const denominator = Math.sqrt((n * sumXX - sumX * sumX) * (n * sumYY - sumY * sumY));

    return denominator === 0 ? 0 : numerator / denominator;
}

// API Management
function loadApiKeys() {
    const channel = getChannelById(selectedApiChannelId) || channels[0];
    if (channel) {
        document.getElementById('writeApiKey').textContent = channel.apiKeys.write;
        document.getElementById('readApiKey').textContent = channel.apiKeys.read;

        const updateEndpoint = document.getElementById('endpointUpdate');
        const jsonEndpoint = document.getElementById('endpointJson');
        const csvEndpoint = document.getElementById('endpointCsv');
        if (updateEndpoint) {
            updateEndpoint.textContent = `curl -X POST https://api.smart-iot.com/update -d "api_key=${channel.apiKeys.write}&field1=25.5&field2=60.2"`;
        }
        if (jsonEndpoint) {
            jsonEndpoint.textContent = `curl "https://api.smart-iot.com/channels/${channel.id}/feeds.json?api_key=${channel.apiKeys.read}"`;
        }
        if (csvEndpoint) {
            csvEndpoint.textContent = `curl "https://api.smart-iot.com/channels/${channel.id}/feeds.csv?api_key=${channel.apiKeys.read}"`;
        }
    }
}

function regenerateApiKey(type) {
    const channel = getChannelById(selectedApiChannelId) || channels[0];
    if (channel) {
        channel.apiKeys[type] = generateApiKey();
        saveChannelsState();
        loadApiKeys();
        showAlert(`${type.charAt(0).toUpperCase() + type.slice(1)} API key regenerated!`);
    }
}

// Hardware Integration Code Examples
function showArduinoCode() {
    const code = `#include <WiFi.h>
#include <HTTPClient.h>

const char* ssid = "YOUR_WIFI_SSID";
const char* password = "YOUR_WIFI_PASSWORD";
const char* serverName = "http://your-server.com/update";

String apiKey = "YOUR_WRITE_API_KEY";

void setup() {
  Serial.begin(115200);
  WiFi.begin(ssid, password);
  
  while (WiFi.status() != WL_CONNECTED) {
    delay(1000);
  }
}

void loop() {
  if (WiFi.status() == WL_CONNECTED) {
    HTTPClient http;
    http.begin(serverName);
    http.addHeader("Content-Type", "application/x-www-form-urlencoded");
    
    // Read sensors
    float temperature = 25.5; // Replace with actual sensor reading
    float humidity = 60.2;    // Replace with actual sensor reading
    
    String httpRequestData = "api_key=" + apiKey + "&field1=" + String(temperature) + "&field2=" + String(humidity);
    
    int httpResponseCode = http.POST(httpRequestData);
    
    if (httpResponseCode > 0) {
      Serial.print("HTTP Response code: ");
      Serial.println(httpResponseCode);
    } else {
      Serial.print("Error code: ");
      Serial.println(httpResponseCode);
    }
    
    http.end();
  }
  
  delay(20000); // Send data every 20 seconds
}`;

    showCodeModal('Arduino Integration Code', code);
}

function showESPCode() {
    const code = `#include <ESP8266WiFi.h>
#include <ESP8266HTTPClient.h>

const char* ssid = "YOUR_WIFI_SSID";
const char* password = "YOUR_WIFI_PASSWORD";
const char* serverName = "http://your-server.com/update";

String apiKey = "YOUR_WRITE_API_KEY";

void setup() {
  Serial.begin(115200);
  WiFi.begin(ssid, password);
  
  while (WiFi.status() != WL_CONNECTED) {
    delay(1000);
  }
  
  Serial.println("Connected to WiFi");
}

void loop() {
  if (WiFi.status() == WL_CONNECTED) {
    HTTPClient http;
    http.begin(serverName);
    http.addHeader("Content-Type", "application/x-www-form-urlencoded");
    
    // Simulate sensor readings
    float temperature = random(200, 300) / 10.0;
    float humidity = random(300, 800) / 10.0;
    
    String httpRequestData = "api_key=" + apiKey + "&field1=" + String(temperature) + "&field2=" + String(humidity);
    
    int httpResponseCode = http.POST(httpRequestData);
    
    Serial.print("Response: ");
    Serial.println(httpResponseCode);
    
    http.end();
  }
  
  delay(15000);
}`;

    showCodeModal('ESP8266/ESP32 Integration Code', code);
}

function showRaspberryCode() {
    const code = `import requests
import time
import random
from datetime import datetime

# Configuration
API_KEY = 'YOUR_WRITE_API_KEY'
BASE_URL = 'http://your-server.com/update'

def read_sensors():
    # Simulate sensor readings (replace with actual sensor code)
    temperature = random.uniform(20.0, 30.0)
    humidity = random.uniform(40.0, 80.0)
    gas_level = random.uniform(400, 800)
    
    return {
        'temperature': temperature,
        'humidity': humidity,
        'gas': gas_level
    }

def send_data(sensor_data):
    payload = {
        'api_key': API_KEY,
        'field1': sensor_data['temperature'],
        'field2': sensor_data['humidity'],
        'field3': sensor_data['gas']
    }
    
    try:
        response = requests.post(BASE_URL, data=payload)
        print(f"Data sent: {response.status_code}")
        return response.status_code == 200
    except Exception as e:
        print(f"Error sending data: {e}")
        return False

def main():
    print("Starting Raspberry Pi IoT Monitor...")
    
    while True:
        sensor_data = read_sensors()
        print(f"Readings: Temp={sensor_data['temperature']:.1f}°C, Hum={sensor_data['humidity']:.1f}%, Gas={sensor_data['gas']:.0f}")
        
        if send_data(sensor_data):
            print("Data sent successfully")
        else:
            print("Failed to send data")
        
        time.sleep(30)  # Send data every 30 seconds

if __name__ == "__main__":
    main()`;

    showCodeModal('Raspberry Pi Integration Code', code);
}

function showParticleCode() {
    const code = `// Particle Photon/Electron Integration
// This code runs on Particle devices

String apiKey = "YOUR_WRITE_API_KEY";
String serverUrl = "http://your-server.com/update";

void setup() {
    Serial.begin(9600);
    Particle.connect();
    
    // Wait for connection
    while(!Particle.connected()) {
        delay(100);
    }
    
    Serial.println("Connected to Particle Cloud");
}

void loop() {
    // Read sensors (replace with actual sensor code)
    float temperature = analogRead(A0) * 0.488;  // LM35 temperature sensor
    float humidity = analogRead(A1) * 0.097;     // Humidity sensor
    int gasLevel = analogRead(A2);               // Gas sensor
    
    // Send data via webhook or direct HTTP
    sendDataToServer(temperature, humidity, gasLevel);
    
    delay(60000); // Send every minute
}

void sendDataToServer(float temp, float hum, int gas) {
    String data = String::format("api_key=%s&field1=%.2f&field2=%.2f&field3=%d", 
                                apiKey.c_str(), temp, hum, gas);
    
    // Method 1: Using Particle webhook (recommended)
    Particle.publish("sensor_data", data);
    
    // Method 2: Direct HTTP (alternative)
    // TCPClient client;
    // if (client.connect("your-server.com", 80)) {
    //     client.println("POST /update HTTP/1.1");
    //     client.println("Host: your-server.com");
    //     client.println("Content-Type: application/x-www-form-urlencoded");
    //     client.print("Content-Length: ");
    //     client.println(data.length());
    //     client.println();
    //     client.println(data);
    //     client.stop();
    // }
}`;

    showCodeModal('Particle Device Integration Code', code);
}

function showCodeModal(title, code) {
    const modal = document.createElement('div');
    modal.className = 'customize-modal';
    modal.innerHTML = `
        <div class="customize-modal-content">
            <h3>${title}</h3>
            <pre><code>${code}</code></pre>
            <button onclick="copyToClipboard('${code.replace(/'/g, "\\'")}')">📋 Copy Code</button>
            <button onclick="this.closest('.customize-modal').remove()">❌ Close</button>
        </div>
    `;
    document.body.appendChild(modal);
}

function copyToClipboard(text) {
    navigator.clipboard.writeText(text).then(() => {
        showAlert('Code copied to clipboard!');
    });
}

// Alert Management
let alerts = [];

function toggleAlertManager() {
    const modal = document.createElement('div');
    modal.className = 'customize-modal';
    modal.innerHTML = `
        <div class="customize-modal-content">
            <h3>🚨 Alert Management</h3>
            <div class="alerts-list">
                <div class="alert-item">
                    <h4>Temperature Alert</h4>
                    <p>Trigger when temperature > 30°C</p>
                    <div class="alert-actions">
                        <button onclick="toggleAlert('temp', this)">${alerts.includes('temp') ? 'Disable' : 'Enable'}</button>
                        <button onclick="editAlert('temp')">Edit</button>
                    </div>
                </div>
                <div class="alert-item">
                    <h4>Gas Level Alert</h4>
                    <p>Trigger when gas level > 1000 PPM</p>
                    <div class="alert-actions">
                        <button onclick="toggleAlert('gas', this)">${alerts.includes('gas') ? 'Disable' : 'Enable'}</button>
                        <button onclick="editAlert('gas')">Edit</button>
                    </div>
                </div>
                <div class="alert-item">
                    <h4>Email Notifications</h4>
                    <p>Send alerts via email</p>
                    <div class="alert-actions">
                        <button onclick="configureEmailAlerts()">Configure</button>
                    </div>
                </div>
            </div>
            <button onclick="this.closest('.customize-modal').remove()">❌ Close</button>
        </div>
    `;
    document.body.appendChild(modal);
}

function toggleAlert(type, button) {
    const index = alerts.indexOf(type);
    if (index > -1) {
        alerts.splice(index, 1);
        button.textContent = 'Enable';
        showAlert(`${type} alert disabled`);
    } else {
        alerts.push(type);
        button.textContent = 'Disable';
        showAlert(`${type} alert enabled`);
    }
}

function editAlert(type) {
    const threshold = prompt(`Set ${type} threshold:`);
    if (threshold) {
        showAlert(`${type} alert threshold set to ${threshold}`);
    }
}

function configureEmailAlerts() {
    const email = prompt('Enter email address for alerts:');
    if (email) {
        showAlert(`Email alerts configured for: ${email}`);
    }
}

// Data Export
function exportData() {
    if (dataHistory.length === 0) {
        showAlert('No data to export');
        return;
    }

    const format = prompt('Export format (csv/json):', 'csv');
    if (!format || !['csv', 'json'].includes(format.toLowerCase())) {
        showAlert('Invalid format. Use csv or json');
        return;
    }

    let data;
    let filename;
    let mimeType;

    if (format.toLowerCase() === 'csv') {
        const headers = ['Timestamp', ...Object.keys(dataHistory[0]).filter(key => key !== 'timestamp')];
        const csvContent = [
            headers.join(','),
            ...dataHistory.map(row => [
                row.timestamp,
                ...headers.slice(1).map(header => row[header] || '')
            ].join(','))
        ].join('\n');

        data = csvContent;
        filename = 'sensor_data.csv';
        mimeType = 'text/csv';
    } else {
        data = JSON.stringify(dataHistory, null, 2);
        filename = 'sensor_data.json';
        mimeType = 'application/json';
    }

    const blob = new Blob([data], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showAlert(`Data exported as ${filename}`);
}

// Utility Functions
function getTimeAgo(date) {
    const now = new Date();
    const diffMs = now - date;
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins} min ago`;
    if (diffHours < 24) return `${diffHours} hours ago`;
    return `${diffDays} days ago`;
}

// Initialize advanced features on page load
