// Import the functions you need from the SDKs you need
import { initializeApp } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-app.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-analytics.js";
import { getDatabase, ref, onValue } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-database.js";

// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyDdmudMgljzZ2XdCpENIWh5H_JPb35SFBY",
  authDomain: "metal-detector-e6d5f.firebaseapp.com",
  databaseURL: "https://metal-detector-e6d5f-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "metal-detector-e6d5f",
  storageBucket: "metal-detector-e6d5f.firebasestorage.app",
  messagingSenderId: "82165961718",
  appId: "1:82165961718:web:f69c3f334b587535d5edd7",
  measurementId: "G-NJLR7RSLZC"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);
const database = getDatabase(app);

// ==========================================
//            DOM ELEMENTS
// ==========================================
const statusTextEl = document.getElementById('statusText');
const proxValueEl = document.getElementById('proxValue');
const hallValueEl = document.getElementById('hallValue');
const totalCountEl = document.getElementById('totalCount');
const ferrousCountEl = document.getElementById('ferrousCount');
const nonFerrousCountEl = document.getElementById('nonFerrousCount');
const connStatusEl = document.getElementById('connectionStatus');

// ==========================================
//            REAL-TIME DATABASE LISTENER
// ==========================================
// Listening to the "metalScanner" folder in your database
const dbRef = ref(database, 'metalScanner');

onValue(dbRef, (snapshot) => {
    const data = snapshot.val();
    
    if (data) {
        // Update Connection Status
        connStatusEl.textContent = "Live Connection Active";
        connStatusEl.className = "connection-status online";

        // 1. Update Status Text & Color
        if (data.state) {
            statusTextEl.textContent = data.state; 
            
            statusTextEl.className = "status-text";
            if (data.state.includes("READY")) statusTextEl.classList.add("ready");
            else if (data.state.includes("MOVE")) statusTextEl.classList.add("detecting");
            else if (data.state.includes("FERROUS") && !data.state.includes("NON")) statusTextEl.classList.add("ferrous");
            else if (data.state.includes("NON-FERROUS")) statusTextEl.classList.add("nonferrous");
        }

        // 2. Update Live Sensors
        if (data.proxActive !== undefined) {
            proxValueEl.textContent = data.proxActive ? "ACTIVE" : "OFF";
            proxValueEl.style.color = data.proxActive ? "#fbbf24" : "#e2e8f0";
        }
        if (data.hallDiff !== undefined) {
            hallValueEl.textContent = `${data.hallDiff} / 15`;
        }

        // 3. Update Stats
        if (data.totalCount !== undefined) totalCountEl.textContent = data.totalCount;
        if (data.ferrousCount !== undefined) ferrousCountEl.textContent = data.ferrousCount;
        if (data.nonFerrousCount !== undefined) nonFerrousCountEl.textContent = data.nonFerrousCount;

    } else {
        connStatusEl.textContent = "Connected, Waiting for data...";
        connStatusEl.className = "connection-status";
    }
}, (error) => {
    console.error("Firebase Error:", error);
    connStatusEl.textContent = "Connection Failed";
    connStatusEl.className = "connection-status offline";
});