#include <WiFi.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <Firebase_ESP_Client.h>

// ==========================================
//            WIFI & FIREBASE SETTINGS
// ==========================================
#define WIFI_SSID "Prathamesh07"
#define WIFI_PASSWORD "1234567890"

#define FIREBASE_HOST "metal-detector-e6d5f-default-rtdb.asia-southeast1.firebasedatabase.app"
#define FIREBASE_AUTH "tD1Hw4cVdbWOm3sGezqhLop63ieRjxOz6ZOKZRg1" 

// ==========================================
//            PIN DEFINITIONS (ESP32)
// ==========================================
#define PROX_PIN     25   // Proximity sensor
#define REED_PIN     34   // Reed Switch
#define BUZZER_PIN   26   
#define LED_PIN      2    

LiquidCrystal_I2C lcd(0x27, 16, 2);

FirebaseData fbdo;
FirebaseAuth auth;
FirebaseConfig config;

// ==========================================
//            SETTINGS & VARIABLES
// ==========================================
const int PROX_DETECT_STATE = LOW;  
const int REED_TRIGGER_STATE = LOW; // Change to HIGH if your reed switch is wired to 3.3V instead of GND
const unsigned long DEBOUNCE_DELAY = 50;  

enum SystemState { 
  IDLE, 
  WAITING_FOR_PROX_CLEAR, 
  WAITING_FOR_REED, 
  FINALIZING 
};
SystemState currentState = IDLE;

bool proxActive = false;
bool reedActive = false;

int totalCount = 0;
int ferrousCount = 0;
int nonFerrousCount = 0;

String statusText = "READY";
bool reedTriggeredDuringWait = false;

// NEW: Flag to ensure the reed switch is actually working and cleared
bool reedIsClear = false;

// Timers
unsigned long proxClearTime = 0;

int lastRawProx = -1;
int stableProxState = HIGH;
unsigned long lastProxChange = 0;

// Buzzer
enum BeepMode { IDLE_BEEP, SINGLE_BEEP, DOUBLE_BEEP };
BeepMode beepMode = IDLE_BEEP;
int beepStep = 0;
unsigned long beepTimer = 0;

// ==========================================
//            FUNCTIONS
// ==========================================
void startSingleBeep() { beepMode = SINGLE_BEEP; beepStep = 0; beepTimer = millis(); tone(BUZZER_PIN, 2000); }
void startDoubleBeep() { beepMode = DOUBLE_BEEP; beepStep = 0; beepTimer = millis(); tone(BUZZER_PIN, 2500); }

void updateBuzzer() {
  unsigned long now = millis();
  if (beepMode == SINGLE_BEEP) {
    if (now - beepTimer >= 200) { noTone(BUZZER_PIN); beepMode = IDLE_BEEP; }
  } 
  else if (beepMode == DOUBLE_BEEP) {
    if (beepStep == 0 && now - beepTimer >= 100) { noTone(BUZZER_PIN); beepStep = 1; beepTimer = now; }
    else if (beepStep == 1 && now - beepTimer >= 100) { tone(BUZZER_PIN, 2500); beepStep = 2; beepTimer = now; }
    else if (beepStep == 2 && now - beepTimer >= 200) { noTone(BUZZER_PIN); beepMode = IDLE_BEEP; }
  }
}

bool proxSeesMetal() {
  int raw = digitalRead(PROX_PIN);
  unsigned long now = millis();
  if (raw != lastRawProx) { lastRawProx = raw; lastProxChange = now; }
  if ((now - lastProxChange) >= DEBOUNCE_DELAY) { stableProxState = raw; }
  return (stableProxState == PROX_DETECT_STATE);
}

void updateLCD() {
  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print(statusText);
  lcd.setCursor(0, 1);
  lcd.print("F:"); lcd.print(ferrousCount);
  lcd.print(" NF:"); lcd.print(nonFerrousCount);
  lcd.print(" T:"); lcd.print(totalCount);
}

void sendToFirebase() {
  FirebaseJson json;
  json.set("state", statusText);
  json.set("proxActive", proxActive);
  json.set("reedActive", reedActive); 
  json.set("totalCount", totalCount);
  json.set("ferrousCount", ferrousCount);
  json.set("nonFerrousCount", nonFerrousCount);
  Firebase.RTDB.setJSON(&fbdo, "/metalScanner", &json);
}

// ==========================================
//            SETUP
// ==========================================
void setup() {
  Serial.begin(115200);
  
  pinMode(PROX_PIN, INPUT); 
  pinMode(REED_PIN, INPUT_PULLUP); // Ensures the pin is HIGH when switch is open
  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, HIGH); 
  noTone(BUZZER_PIN);

  lcd.init();
  lcd.backlight();
  lcd.print("Connecting...");

  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  while (WiFi.status() != WL_CONNECTED) { delay(500); Serial.print("."); }
  
  config.host = FIREBASE_HOST;
  config.signer.tokens.legacy_token = FIREBASE_AUTH;
  Firebase.begin(&config, &auth);
  Firebase.reconnectWiFi(true);

  tone(BUZZER_PIN, 2000, 300);
  delay(500);
  lcd.clear();
}

// ==========================================
//            MAIN LOOP
// ==========================================
void loop() {
  updateBuzzer();

  proxActive = proxSeesMetal();
  
  // Read the Reed Switch. 
  // Note: With INPUT_PULLUP, an open switch is HIGH, closed (magnet) is LOW.
  int reedRaw = digitalRead(REED_PIN);
  reedActive = (reedRaw == REED_TRIGGER_STATE);

  // Print to Serial Monitor so you can see what the sensor is doing!
  Serial.print("Prox: "); Serial.print(proxActive);
  Serial.print(" | Reed Raw: "); Serial.print(reedRaw);
  Serial.print(" | State: "); Serial.println(statusText);

  switch (currentState) {
    
    // 1. WAITING FOR PROXIMITY
    case IDLE:
      statusText = "READY";
      if (proxActive) {
        totalCount++;
        reedTriggeredDuringWait = false; 
        reedIsClear = false; // Reset the clearance flag
        currentState = WAITING_FOR_PROX_CLEAR; 
        statusText = "PULL AWAY";
        startSingleBeep(); 
      }
      break;

    // 2. WAITING FOR METAL TO BE PULLED AWAY FROM PROX
    case WAITING_FOR_PROX_CLEAR:
      statusText = "PULL AWAY";
      
      if (!proxActive) {
        proxClearTime = millis();
        currentState = WAITING_FOR_REED;
        statusText = "SCAN REED";
      }
      break;

    // 3. WAITING FOR REED SWITCH TO TRIGGER
    case WAITING_FOR_REED:
      
      // STEP A: Ensure the Reed switch is currently NOT triggered.
      // If the switch is broken or wired to GND, this will never be true.
      if (!reedIsClear) {
        statusText = "WAIT CLEAR";
        if (!reedActive) { // If switch is open (HIGH)
          reedIsClear = true;
          statusText = "SCAN REED";
        }
      }
      
      // STEP B: Look for the magnet (Reed Switch triggers)
      if (reedIsClear) {
        statusText = "SCAN REED";
        
        if (reedActive) {
          if (!reedTriggeredDuringWait) {
            reedTriggeredDuringWait = true;
            digitalWrite(LED_PIN, LOW); 
            statusText = "FERROUS"; 
            startDoubleBeep(); 
            
            updateLCD();
            sendToFirebase();
            delay(2000); 
            
            digitalWrite(LED_PIN, HIGH); 
            currentState = FINALIZING;
          }
        } 
        // If you don't bring it to the Reed Switch within 5 seconds (Non-Ferrous)
        else if (millis() - proxClearTime > 5000) {
          statusText = "NON-FERROUS";
          currentState = FINALIZING;
        }
      }

      // Global Timeout: If the switch NEVER clears within 5 seconds
      if (millis() - proxClearTime > 5000) {
          statusText = "NON-FERROUS";
          currentState = FINALIZING;
      }
      break;

    // 4. SAVE AND RESET
    case FINALIZING:
      if (reedTriggeredDuringWait) {
        ferrousCount++;
        statusText = "FERROUS";
      } else {
        nonFerrousCount++;
        statusText = "NON-FERROUS";
      }
      
      updateLCD();
      sendToFirebase(); 
      delay(2000); 
      
      digitalWrite(LED_PIN, HIGH);
      reedTriggeredDuringWait = false;
      currentState = IDLE;
      break;
  }

  updateLCD();
  
  static unsigned long lastFirebasePush = 0;
  if (millis() - lastFirebasePush > 1000) {
    lastFirebasePush = millis();
    sendToFirebase();
  }
  
  delay(20); 
}