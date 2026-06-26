/**
 * Birdman Glide 2D - Game Engine and Physics Simulation
 */

// --- GAME STATE ---
const STATE_TITLE = 0;
const STATE_RUNUP = 1;
const STATE_FLIGHT = 2;
const STATE_RESULT = 3;
const STATE_GARAGE = 4;

let gameState = STATE_TITLE;

// --- CONFIG & CONSTANTS ---
const PHYSICS_FPS = 60;
const PHYSICS_DT = 1 / PHYSICS_FPS;

// Initial parameters
const BASE_WING_AREA = 12.0;    // S_0 (m^2)
const BASE_WEIGHT = 95.0;       // m_0 (kg) - Pilot + Glider
const GRAVITY_G = 9.81;         // g (m/s^2)
const AIR_DENSITY = 1.225;      // rho (kg/m^3)
const PLATFORM_HEIGHT = 10.0;   // Elevation from sea level (m)
const PLATFORM_LENGTH = 80.0;   // Length of run-up track (m)

// --- PHYSICS STATE ---
let glider = {
    x: 0,             // Distance from start (m)
    y: PLATFORM_HEIGHT, // Altitude (m)
    vx: 0,            // Speed X (m/s)
    vy: 0,            // Speed Y (m/s)
    pitch: 0,         // Pitch angle (radians)
    aoa: 0,           // Angle of Attack (radians)
    stamina: 100,     // Stamina % for pedaling
    isStalled: false,
    lift: 0,          // Current Lift Force (N)
    drag: 0,          // Current Drag Force (N)
    thrust: 0,        // Current Thrust Force (N)
    glideRatio: 0,    // L/D ratio
    
    // Stats for result
    maxAlt: PLATFORM_HEIGHT,
    maxSpeed: 0,
    bestLD: 0
};

// Run-up state
let runUp = {
    x: 0,             // Progress on platform (m)
    speed: 0,         // Current running speed (m/s)
    lastKeyPressed: '', // For alternation ('left' or 'right')
    accelPhase: 0,    // Visual progress
    runnerAnimFrame: 0
};

// Wind config (adds visual flavor & complexity)
let wind = {
    vx: -1.5, // Subtle headwind (m/s)
    vy: 0.0
};

// --- UPGRADES STATE ---
let upgrades = {
    wingArea: 1,      // S multiplier (Lv 1 to 5)
    weight: 1,        // mass divisor (Lv 1 to 5)
    runPower: 1,      // run acceleration (Lv 1 to 5)
    propeller: 0      // propulsion (Lv 0 to 5)
};

let credits = 0;
let sessionHighScores = [];

// Upgrade Stats mapping
const UPGRADE_COSTS = {
    wingArea: [100, 200, 400, 800, 1500],
    weight: [120, 250, 500, 900, 1800],
    runPower: [80, 180, 350, 700, 1200],
    propeller: [300, 500, 800, 1200, 2000]
};

// --- CONTROLS ---
let keys = {};
let isTouch = false;

// --- CANVAS & GRAPHICS ---
let canvas;
let ctx;
let lastTime = 0;
let accumulator = 0;

// Parallax background layers
let clouds = [];
let particles = [];
let waves = [];

// Visual scale: 1 meter = X pixels
const PIXELS_PER_METER = 35; 
let camera = {
    x: 0,
    y: 0,
    targetX: 0,
    targetY: 0,
    zoom: 0.95
};

// --- DOM ELEMENTS ---
const screens = {
    title: document.getElementById('title-screen'),
    run: document.getElementById('run-screen'),
    result: document.getElementById('result-screen'),
    garage: document.getElementById('garage-screen')
};

const hud = document.getElementById('hud');
const controlsOverlay = document.getElementById('controls');

// --- AUDIO SYSTEM (Web Audio API Synthesizer) ---
const audio = {
    ctx: null,
    glideSource: null,
    glideFilter: null,
    glideGain: null,
    propellerOsc: null,
    propellerGain: null,
    lastStallWarningTime: 0,

    init() {
        if (this.ctx) {
            if (this.ctx.state === 'suspended') {
                this.ctx.resume();
            }
            return;
        }
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return;
        this.ctx = new AudioContextClass();
        
        // Setup continuous wind noise for gliding
        this.setupGlideWind();
        
        // Setup propeller humming sound
        this.setupPropellerSound();
    },

    playClick() {
        this.init();
        if (!this.ctx) return;
        
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        
        osc.type = 'sine';
        osc.frequency.setValueAtTime(800, this.ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(1200, this.ctx.currentTime + 0.08);
        
        gain.gain.setValueAtTime(0.08, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.08);
        
        osc.start();
        osc.stop(this.ctx.currentTime + 0.08);
    },

    playUpgrade() {
        this.init();
        if (!this.ctx) return;
        
        const now = this.ctx.currentTime;
        const notes = [523.25, 659.25, 783.99, 1046.50]; // C5, E5, G5, C6
        notes.forEach((freq, index) => {
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(freq, now + index * 0.08);
            
            gain.gain.setValueAtTime(0, now);
            gain.gain.linearRampToValueAtTime(0.1, now + index * 0.08 + 0.01);
            gain.gain.exponentialRampToValueAtTime(0.001, now + index * 0.08 + 0.25);
            
            osc.start(now + index * 0.08);
            osc.stop(now + index * 0.08 + 0.25);
        });
    },

    playRunStep() {
        this.init();
        if (!this.ctx) return;
        
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(120, this.ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(40, this.ctx.currentTime + 0.08);
        
        gain.gain.setValueAtTime(0.25, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.08);
        
        osc.start();
        osc.stop(this.ctx.currentTime + 0.08);
    },

    playJump() {
        this.init();
        if (!this.ctx) return;
        
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(200, this.ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(550, this.ctx.currentTime + 0.35);
        
        gain.gain.setValueAtTime(0.15, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.35);
        
        osc.start();
        osc.stop(this.ctx.currentTime + 0.35);
    },

    setupGlideWind() {
        const bufferSize = 2 * this.ctx.sampleRate;
        const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
        const output = noiseBuffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            output[i] = Math.random() * 2 - 1;
        }
        
        const noise = this.ctx.createBufferSource();
        noise.buffer = noiseBuffer;
        noise.loop = true;
        
        this.glideFilter = this.ctx.createBiquadFilter();
        this.glideFilter.type = 'lowpass';
        this.glideFilter.frequency.setValueAtTime(350, this.ctx.currentTime);
        
        this.glideGain = this.ctx.createGain();
        this.glideGain.gain.setValueAtTime(0, this.ctx.currentTime);
        
        noise.connect(this.glideFilter);
        this.glideFilter.connect(this.glideGain);
        this.glideGain.connect(this.ctx.destination);
        
        noise.start();
        this.glideSource = noise;
    },

    updateGlideWind(speed, isActive) {
        if (!this.ctx) return;
        if (!isActive) {
            this.glideGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
            return;
        }
        
        const normalizedSpeed = Math.min(1.0, speed / 22);
        const targetVol = normalizedSpeed * 0.06;
        const targetCutoff = 150 + normalizedSpeed * 950;
        
        this.glideGain.gain.setTargetAtTime(targetVol, this.ctx.currentTime, 0.08);
        this.glideFilter.frequency.setTargetAtTime(targetCutoff, this.ctx.currentTime, 0.08);
    },

    setupPropellerSound() {
        this.propellerOsc = this.ctx.createOscillator();
        this.propellerOsc.type = 'triangle';
        this.propellerOsc.frequency.setValueAtTime(50, this.ctx.currentTime);
        
        this.propellerGain = this.ctx.createGain();
        this.propellerGain.gain.setValueAtTime(0, this.ctx.currentTime);
        
        this.propellerOsc.connect(this.propellerGain);
        this.propellerGain.connect(this.ctx.destination);
        this.propellerOsc.start();
    },

    updatePropellerSound(isPedaling, stamina) {
        if (!this.ctx) return;
        
        if (isPedaling && stamina > 0) {
            this.propellerGain.gain.setTargetAtTime(0.18, this.ctx.currentTime, 0.05);
            this.propellerOsc.frequency.setTargetAtTime(85, this.ctx.currentTime, 0.15);
        } else {
            this.propellerGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
            this.propellerOsc.frequency.setTargetAtTime(50, this.ctx.currentTime, 0.2);
        }
    },

    playSplash() {
        this.init();
        if (!this.ctx) return;
        
        const bufferSize = 0.5 * this.ctx.sampleRate;
        const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
        const output = noiseBuffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            output[i] = Math.random() * 2 - 1;
        }
        
        const noise = this.ctx.createBufferSource();
        noise.buffer = noiseBuffer;
        
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(250, this.ctx.currentTime);
        filter.Q.setValueAtTime(2.0, this.ctx.currentTime);
        filter.frequency.exponentialRampToValueAtTime(60, this.ctx.currentTime + 0.45);
        
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.3, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.45);
        
        noise.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        
        noise.start();
        noise.stop(this.ctx.currentTime + 0.5);
    },

    updateStallWarning(isStalled, isActive) {
        if (!this.ctx || !isActive) return;
        
        if (isStalled) {
            const now = this.ctx.currentTime;
            if (now - this.lastStallWarningTime > 0.4) {
                this.lastStallWarningTime = now;
                
                const osc = this.ctx.createOscillator();
                const gain = this.ctx.createGain();
                osc.connect(gain);
                gain.connect(this.ctx.destination);
                
                osc.type = 'sine';
                osc.frequency.setValueAtTime(800, now);
                
                gain.gain.setValueAtTime(0.06, now);
                gain.gain.setValueAtTime(0.06, now + 0.12);
                gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
                
                osc.start();
                osc.stop(now + 0.2);
            }
        }
    }
};

// --- INITIALIZATION ---
window.addEventListener('DOMContentLoaded', () => {
    canvas = document.getElementById('gameCanvas');
    ctx = canvas.getContext('2d');

    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    // Load saving system
    loadGame();

    // Event listeners
    setupEventListeners();

    // Generate environment assets
    generateClouds();
    generateWaves();

    // Start main loop
    requestAnimationFrame(gameLoop);
});

function resizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
}

function setupEventListeners() {
    // Keyboard inputs
    window.addEventListener('keydown', (e) => {
        keys[e.key.toLowerCase()] = true;
        
        // Handle run-up keyboard inputs
        if (gameState === STATE_RUNUP) {
            if (e.key === 'ArrowLeft' || e.key === 'a') {
                registerRunStep('left');
            } else if (e.key === 'ArrowRight' || e.key === 'd') {
                registerRunStep('right');
            }
        }

        // Space to pedal
        if (gameState === STATE_FLIGHT && e.key === ' ' && upgrades.propeller > 0) {
            pedalThrust();
        }
    });

    window.addEventListener('keyup', (e) => {
        keys[e.key.toLowerCase()] = false;
    });

    // Start button
    document.getElementById('btn-start').addEventListener('click', () => {
        audio.playClick();
        changeState(STATE_RUNUP);
    });

    // Run Buttons (Mobile)
    const handleRunLeft = (e) => {
        if (e) e.preventDefault();
        isTouch = true;
        registerRunStep('left');
    };
    const handleRunRight = (e) => {
        if (e) e.preventDefault();
        isTouch = true;
        registerRunStep('right');
    };

    const btnRunLeft = document.getElementById('btn-run-left');
    const btnRunRight = document.getElementById('btn-run-right');

    btnRunLeft.addEventListener('click', handleRunLeft);
    btnRunLeft.addEventListener('touchstart', handleRunLeft);

    btnRunRight.addEventListener('click', handleRunRight);
    btnRunRight.addEventListener('touchstart', handleRunRight);

    // Flight controls (Pitch)
    const btnPitchUp = document.getElementById('btn-pitch-up');
    const btnPitchDown = document.getElementById('btn-pitch-down');
    
    // Hold events for pitch buttons
    let pitchInterval = null;
    
    const startPitching = (dir) => {
        isTouch = true;
        audio.init(); // Initialize audio context on player pitch touch
        if (pitchInterval) clearInterval(pitchInterval);
        pitchInterval = setInterval(() => {
            if (gameState === STATE_FLIGHT) {
                // Adjust pitch angle
                glider.pitch += dir * 0.03;
                // Limit pitch (-30 to +30 deg)
                const limit = 30 * Math.PI / 180;
                glider.pitch = Math.max(-limit, Math.min(limit, glider.pitch));
            }
        }, 16);
    };

    const stopPitching = () => {
        if (pitchInterval) {
            clearInterval(pitchInterval);
            pitchInterval = null;
        }
    };

    btnPitchUp.addEventListener('mousedown', () => startPitching(1));
    btnPitchUp.addEventListener('mouseup', stopPitching);
    btnPitchUp.addEventListener('touchstart', (e) => { e.preventDefault(); startPitching(1); });
    btnPitchUp.addEventListener('touchend', stopPitching);

    btnPitchDown.addEventListener('mousedown', () => startPitching(-1));
    btnPitchDown.addEventListener('mouseup', stopPitching);
    btnPitchDown.addEventListener('touchstart', (e) => { e.preventDefault(); startPitching(-1); });
    btnPitchDown.addEventListener('touchend', stopPitching);

    // Pedal action
    const btnPedal = document.getElementById('btn-pedal');
    btnPedal.addEventListener('mousedown', () => {
        isTouch = true;
        audio.init(); // Initialize audio context on pedal action
        glider.isPedaling = true;
    });
    btnPedal.addEventListener('mouseup', () => {
        glider.isPedaling = false;
    });
    btnPedal.addEventListener('touchstart', (e) => {
        e.preventDefault();
        isTouch = true;
        audio.init();
        glider.isPedaling = true;
    });
    btnPedal.addEventListener('touchend', () => {
        glider.isPedaling = false;
    });

    // Result screen transition
    document.getElementById('btn-to-garage').addEventListener('click', () => {
        audio.playClick();
        changeState(STATE_GARAGE);
    });

    // Garage actions
    document.getElementById('btn-upgrade-wing').addEventListener('click', () => buyUpgrade('wingArea'));
    document.getElementById('btn-upgrade-weight').addEventListener('click', () => buyUpgrade('weight'));
    document.getElementById('btn-upgrade-run').addEventListener('click', () => buyUpgrade('runPower'));
    document.getElementById('btn-upgrade-prop').addEventListener('click', () => buyUpgrade('propeller'));

    document.getElementById('btn-back-title').addEventListener('click', () => {
        audio.playClick();
        changeState(STATE_TITLE);
    });

    document.getElementById('btn-launch').addEventListener('click', () => {
        audio.playClick();
        changeState(STATE_RUNUP);
    });
}

// --- STATE MANAGEMENT ---
function changeState(newState) {
    gameState = newState;

    // Hide all overlays
    Object.values(screens).forEach(screen => screen.classList.add('hidden'));
    hud.classList.add('hidden');
    controlsOverlay.classList.add('hidden');

    // Turn off continuous flight sounds if leaving flight state
    if (gameState !== STATE_FLIGHT) {
        audio.updateGlideWind(0, false);
        audio.updatePropellerSound(false, 0);
    }

    switch (gameState) {
        case STATE_TITLE:
            screens.title.classList.remove('hidden');
            updateLeaderboardUI();
            break;
            
        case STATE_RUNUP:
            screens.run.classList.remove('hidden');
            initRunUp();
            break;
            
        case STATE_FLIGHT:
            hud.classList.remove('hidden');
            controlsOverlay.classList.remove('hidden');
            initFlight();
            break;
            
        case STATE_RESULT:
            screens.result.classList.remove('hidden');
            showResult();
            audio.playSplash();
            break;
            
        case STATE_GARAGE:
            screens.garage.classList.remove('hidden');
            updateGarageUI();
            break;
    }
}

// --- RUN-UP LOGIC ---
function initRunUp() {
    runUp.x = 0;
    runUp.speed = 0;
    runUp.lastKeyPressed = '';
    runUp.runnerAnimFrame = 0;
    document.getElementById('run-speed-text').textContent = '0.0 m/s';
    document.getElementById('run-bar').style.width = '0%';
}

function registerRunStep(side) {
    if (gameState !== STATE_RUNUP) return;

    // Running power factor
    const powerMult = 1.0 + (upgrades.runPower - 1) * 0.12;

    if (runUp.lastKeyPressed === '' || runUp.lastKeyPressed !== side) {
        // Correct alternation: Accelerate
        runUp.speed += 0.8 * powerMult;
        // Limit speed based on upgrade level
        const maxRunSpeed = 8.5 * powerMult;
        if (runUp.speed > maxRunSpeed) runUp.speed = maxRunSpeed;
        
        runUp.lastKeyPressed = side;
        runUp.runnerAnimFrame += 1;
        
        audio.playRunStep();
    } else {
        // Tripped or misstep: Decelerate slightly
        runUp.speed = Math.max(0, runUp.speed - 0.4);
    }
}

function updateRunUp() {
    // Frictional slow down if player stops pressing keys
    runUp.speed = Math.max(0, runUp.speed - 0.04);
    
    // Move forward on platform
    runUp.x += runUp.speed * PHYSICS_DT;

    // Update UI elements
    document.getElementById('run-speed-text').textContent = `${runUp.speed.toFixed(1)} m/s`;
    const progress = (runUp.x / PLATFORM_LENGTH) * 100;
    document.getElementById('run-bar').style.width = `${Math.min(100, progress)}%`;

    // Takeoff when reaching the end of the deck
    if (runUp.x >= PLATFORM_LENGTH) {
        changeState(STATE_FLIGHT);
    }
}

// --- FLIGHT LOGIC ---
function initFlight() {
    const powerMult = 1.0 + (upgrades.runPower - 1) * 0.12;
    
    glider.x = PLATFORM_LENGTH;
    glider.y = PLATFORM_HEIGHT;
    // Boost takeoff speed slightly to represent jump
    glider.vx = runUp.speed * 1.05 + 1.0; 
    glider.vy = 0.5; // Slight upward push from jumping
    glider.pitch = 3 * Math.PI / 180; // Default pitch: 3 degrees nose up
    glider.aoa = 0;
    glider.stamina = 100;
    glider.isStalled = false;
    glider.lift = 0;
    glider.drag = 0;
    glider.thrust = 0;
    glider.glideRatio = 0;
    
    // Reset stats
    glider.maxAlt = PLATFORM_HEIGHT;
    glider.maxSpeed = glider.vx;
    glider.bestLD = 0;
    glider.isPedaling = false;

    // Activate/Deactivate pedal button depending on upgrade
    const btnPedal = document.getElementById('btn-pedal');
    if (upgrades.propeller > 0) {
        btnPedal.disabled = false;
        document.getElementById('stamina-hud-item').style.display = 'flex';
    } else {
        btnPedal.disabled = true;
        document.getElementById('stamina-hud-item').style.display = 'none';
    }

    // Reset particles
    particles = [];

    audio.playJump();
}

function pedalThrust() {
    if (upgrades.propeller > 0 && glider.stamina > 0) {
        glider.isPedaling = true;
    }
}

function updateFlight() {
    // --- 1. USER INPUTS FOR PITCH & THRUST ---
    // PC keyboard pitch
    const pitchSpeed = 0.035; // radians per frame
    if (keys['arrowup'] || keys['w']) {
        glider.pitch += pitchSpeed;
    }
    if (keys['arrowdown'] || keys['s']) {
        glider.pitch -= pitchSpeed;
    }
    // Limit pitch angle to prevent visual glitch (-40 to +40 deg)
    const pitchLimit = 40 * Math.PI / 180;
    glider.pitch = Math.max(-pitchLimit, Math.min(pitchLimit, glider.pitch));

    // Pedal booster logic (Spacebar or touch hold)
    if ((keys[' '] || glider.isPedaling) && upgrades.propeller > 0 && glider.stamina > 0) {
        // Consume stamina
        glider.stamina = Math.max(0, glider.stamina - 0.4);
        
        // Thrust force proportional to level
        const baseThrust = 45; // N
        glider.thrust = baseThrust * (1 + (upgrades.propeller - 1) * 0.45);
    } else {
        glider.thrust = 0;
        // Slowly recover stamina if gliding gently
        if (glider.stamina < 100) {
            glider.stamina = Math.min(100, glider.stamina + 0.05);
        }
    }

    // --- 2. AERODYNAMIC COMPUTATIONS ---
    // Relative velocity to air (incorporating headwind)
    const relativeVx = glider.vx - wind.vx;
    const relativeVy = glider.vy - wind.vy;
    
    // Airspeed (magnitude of relative speed)
    const airspeed = Math.sqrt(relativeVx * relativeVx + relativeVy * relativeVy);
    
    // Flight Path Angle (angle of airspeed vector)
    const flightPathAngle = Math.atan2(relativeVy, relativeVx);
    
    // Windvane stability: pitch naturally aligns with flight path
    // Apply restoring torque to pitch to prevent runaway AoA
    const stabilityFactor = glider.isStalled ? 0.01 : 0.04;
    glider.pitch += (flightPathAngle - glider.pitch) * stabilityFactor;
    
    // Re-limit pitch angle after windvane adjustment
    const finalPitchLimit = 40 * Math.PI / 180;
    glider.pitch = Math.max(-finalPitchLimit, Math.min(finalPitchLimit, glider.pitch));
    
    // Angle of Attack (AoA): Pitch angle relative to flight path
    glider.aoa = glider.pitch - flightPathAngle;

    // Wing Area & Mass based on upgrades
    const S = BASE_WING_AREA * (1.0 + (upgrades.wingArea - 1) * 0.15);
    const m = BASE_WEIGHT * (1.0 - (upgrades.weight - 1) * 0.08);

    // Compute coefficients C_L and C_D
    let cL = 0;
    let cD = 0;
    
    const stallAngle = 17 * Math.PI / 180; // Stall begins around 17 degrees
    const minStallAngle = -10 * Math.PI / 180; // Stall on negative angle

    // Stall state check
    if (glider.aoa > stallAngle || glider.aoa < minStallAngle) {
        glider.isStalled = true;
    } else {
        glider.isStalled = false;
    }

    // Lift coefficient model
    if (!glider.isStalled) {
        // Cambered airfoil: has lift at zero AoA (C_L0 ≈ 0.45)
        const cL0 = 0.45;
        cL = cL0 + 2 * Math.PI * glider.aoa;
        
        // Induced drag + parasitic drag: C_D = C_D0 + K * C_L^2
        const cD0 = 0.035; // Parasitic drag coeff
        const K = 0.055;   // Induced drag factor (slightly lower to improve glide)
        cD = cD0 + K * cL * cL;
    } else {
        // Stalled state: Lift drops dramatically, drag skyrockets
        if (glider.aoa > stallAngle) {
            // High angle stall
            cL = 0.3 * Math.cos(glider.aoa); 
            cD = 0.4 + 0.25 * Math.sin(glider.aoa);
        } else {
            // Negative stall
            cL = -0.2 * Math.cos(glider.aoa);
            cD = 0.4;
        }
    }

    // Forces calculation: F = 0.5 * rho * V^2 * S * C
    // Minimum airspeed threshold to prevent infinite values or zero-speed singularity
    const dynamicAirspeed = Math.max(1.5, airspeed); 
    const dynamicPressure = 0.5 * AIR_DENSITY * dynamicAirspeed * dynamicAirspeed;
    
    glider.lift = dynamicPressure * S * cL;
    glider.drag = dynamicPressure * S * cD;

    // --- 3. EQUATIONS OF MOTION IN PHYSICS FRAME ---
    // Lift is perpendicular to the velocity vector (tilted upwards-left)
    // Drag is parallel and opposite to the velocity vector
    const cosFPA = relativeVx / dynamicAirspeed;
    const sinFPA = relativeVy / dynamicAirspeed;

    // Lift vector components
    const liftX = -glider.lift * sinFPA;
    const liftY = glider.lift * cosFPA;

    // Drag vector components
    const dragX = -glider.drag * cosFPA;
    const dragY = -glider.drag * sinFPA;

    // Thrust vector components (Thrust acts along the glider's pitch direction)
    const thrustX = glider.thrust * Math.cos(glider.pitch);
    const thrustY = glider.thrust * Math.sin(glider.pitch);

    // Summing forces
    const totalFx = liftX + dragX + thrustX;
    const totalFy = liftY + dragY + thrustY - (m * GRAVITY_G);

    // Accelerations
    const ax = totalFx / m;
    const ay = totalFy / m;

    // Integrate
    glider.vx += ax * PHYSICS_DT;
    glider.vy += ay * PHYSICS_DT;
    glider.x += glider.vx * PHYSICS_DT;
    glider.y += glider.vy * PHYSICS_DT;

    // Glide Ratio: L/D
    glider.glideRatio = glider.drag > 0 ? glider.lift / glider.drag : 0;

    // --- 4. RECORD TELEMETRY ---
    if (glider.y > glider.maxAlt) glider.maxAlt = glider.y;
    const speed = Math.sqrt(glider.vx * glider.vx + glider.vy * glider.vy);
    if (speed > glider.maxSpeed) glider.maxSpeed = speed;
    if (!glider.isStalled && glider.glideRatio > glider.bestLD && glider.y < PLATFORM_HEIGHT) {
        glider.bestLD = glider.glideRatio;
    }

    // --- 5. VISUAL FLAVOR / PARTICLES ---
    if (Math.random() < 0.25) {
        // Add trail particles from wingtips
        const offsetDist = 1.2 * PIXELS_PER_METER;
        particles.push({
            x: glider.x,
            y: glider.y,
            vx: -glider.vx * 0.1 + (Math.random() - 0.5),
            vy: -glider.vy * 0.1 + (Math.random() - 0.5),
            life: 1.0,
            size: Math.random() * 2 + 1
        });
    }

    // --- 6. CRASH / SPLASH-DOWN CHECK ---
    if (glider.y <= 0) {
        glider.y = 0;
        changeState(STATE_RESULT);
    }

    // Update flight HUD UI
    updateHUD(airspeed);

    // Update synthesizers audio output
    audio.updateGlideWind(airspeed, true);
    audio.updatePropellerSound(keys[' '] || glider.isPedaling, glider.stamina);
    audio.updateStallWarning(glider.isStalled, true);
}

function updateHUD(airspeed) {
    document.getElementById('hud-distance').textContent = `${(glider.x - PLATFORM_LENGTH).toFixed(1)} m`;
    document.getElementById('hud-altitude').textContent = `${glider.y.toFixed(1)} m`;
    document.getElementById('hud-airspeed').textContent = `${airspeed.toFixed(1)} m/s`;
    
    const aoaDeg = glider.aoa * 180 / Math.PI;
    document.getElementById('hud-aoa').textContent = `${aoaDeg.toFixed(1)}°`;

    const ld = glider.drag > 0 ? (glider.lift / glider.drag) : 0;
    document.getElementById('hud-ld-ratio').textContent = ld.toFixed(2);

    const staminaFill = document.getElementById('hud-stamina-bar');
    staminaFill.style.width = `${glider.stamina}%`;

    const stallWarning = document.getElementById('stall-warning');
    if (glider.isStalled) {
        stallWarning.classList.remove('hidden');
    } else {
        stallWarning.classList.add('hidden');
    }
}

// --- RESULT LOGIC ---
function showResult() {
    const flightDist = Math.max(0, glider.x - PLATFORM_LENGTH);
    
    // Core rewards calculation: 1 Pt per meter flown
    let gainedCredits = Math.floor(flightDist);
    
    // Altitude bonus: 20 points per meter of peak height above deck
    const altBonus = Math.floor(Math.max(0, glider.maxAlt - PLATFORM_HEIGHT) * 30);
    gainedCredits += altBonus;

    // Glide bonus
    const ldBonus = Math.floor(glider.bestLD * 15);
    gainedCredits += ldBonus;

    // Credit addition
    credits += gainedCredits;

    // Display
    document.getElementById('result-distance').textContent = `${flightDist.toFixed(2)} m`;
    document.getElementById('res-credits').textContent = `+${gainedCredits} Pt`;
    document.getElementById('res-max-altitude').textContent = `${glider.maxAlt.toFixed(1)} m`;
    document.getElementById('res-max-speed').textContent = `${(glider.maxSpeed * 3.6).toFixed(1)} km/h (${glider.maxSpeed.toFixed(1)} m/s)`;
    document.getElementById('res-best-ld').textContent = glider.bestLD.toFixed(2);

    // Save score to leaderboard array
    sessionHighScores.push({
        distance: flightDist,
        date: new Date().toLocaleTimeString()
    });
    
    // Sort descending
    sessionHighScores.sort((a, b) => b.distance - a.distance);
    // Keep top 5
    if (sessionHighScores.length > 5) sessionHighScores.pop();

    saveGame();
}

// --- GARAGE LOGIC ---
function updateGarageUI() {
    document.getElementById('garage-credits').textContent = credits;

    // Update upgrade level text, stats, costs
    updateUpgradeRow('wing', upgrades.wingArea, 'wingArea', '📐', '+15% 翼面積');
    updateUpgradeRow('weight', upgrades.weight, 'weight', '🎈', '-10% 機体重量');
    updateUpgradeRow('run', upgrades.runPower, 'runPower', '🏃', '+12% 脚力・走力');
    updateUpgradeRow('prop', upgrades.propeller, 'propeller', '⚙️', '+45% 推進力', true);
}

function updateUpgradeRow(prefix, level, key, icon, statDesc, isUnlock = false) {
    const costArr = UPGRADE_COSTS[key];
    const isMax = level >= 5;
    const cost = isMax ? 'MAX' : costArr[level];
    
    document.getElementById(`${prefix}-lv`).textContent = level;
    
    const costContainer = document.getElementById(`${prefix}-cost-container`);
    if (isMax) {
        costContainer.textContent = 'MAX LEVEL';
        costContainer.className = 'upgrade-cost maxed';
    } else {
        costContainer.innerHTML = `<span id="${prefix}-cost">${cost}</span> Pt`;
        costContainer.className = 'upgrade-cost';
    }

    const btn = document.getElementById(`btn-upgrade-${prefix}`);
    
    // Setup button text (Unlock vs Level up)
    if (isUnlock && level === 0) {
        btn.textContent = '解放';
        document.getElementById('prop-desc-stat').textContent = '未開放';
    } else {
        btn.textContent = isMax ? 'MAX' : '強化';
        if (isUnlock) {
            document.getElementById('prop-desc-stat').textContent = `Lv ${level}`;
        }
    }

    // Disable condition
    if (isMax || credits < cost) {
        btn.disabled = true;
    } else {
        btn.disabled = false;
    }
}

function buyUpgrade(key) {
    const currentLv = upgrades[key];
    if (currentLv >= 5) {
        audio.playClick();
        return;
    }

    const cost = UPGRADE_COSTS[key][currentLv];
    if (credits >= cost) {
        credits -= cost;
        upgrades[key] += 1;
        saveGame();
        updateGarageUI();
        audio.playUpgrade();
    } else {
        audio.playClick();
    }
}

function updateLeaderboardUI() {
    const list = document.getElementById('leaderboard');
    list.innerHTML = '';
    
    if (sessionHighScores.length === 0) {
        list.innerHTML = `<li class="leaderboard-item" style="color: var(--text-muted); text-align: center; justify-content: center;">記録はありません</li>`;
        return;
    }

    sessionHighScores.forEach((score, index) => {
        const item = document.createElement('li');
        item.className = `leaderboard-item ${index === 0 ? 'rank-1' : ''}`;
        item.innerHTML = `
            <span>#${index + 1} - ${score.distance.toFixed(1)}m</span>
            <span style="font-size: 0.75rem; color: var(--text-muted);">${score.date}</span>
        `;
        list.appendChild(item);
    });
}

// --- SAVE & LOAD ---
function saveGame() {
    const data = {
        credits,
        upgrades,
        sessionHighScores
    };
    localStorage.setItem('birdman_rally_data', JSON.stringify(data));
}

function loadGame() {
    const raw = localStorage.getItem('birdman_rally_data');
    if (raw) {
        try {
            const data = JSON.parse(raw);
            credits = data.credits || 0;
            if (data.upgrades) upgrades = data.upgrades;
            if (data.sessionHighScores) sessionHighScores = data.sessionHighScores;
        } catch (e) {
            console.error("Error loading save game", e);
        }
    }
}

// --- GENERATING STATIC GRAPHICS ENVIRONMENT ---
function generateClouds() {
    clouds = [];
    for (let i = 0; i < 15; i++) {
        clouds.push({
            x: Math.random() * canvas.width * 2 - canvas.width,
            y: Math.random() * (canvas.height * 0.45) + 50,
            scale: Math.random() * 0.8 + 0.4,
            speed: Math.random() * 0.2 + 0.15
        });
    }
}

function generateWaves() {
    waves = [];
    const totalWaves = 25;
    for (let i = 0; i < totalWaves; i++) {
        waves.push({
            x: (i / totalWaves) * canvas.width * 2,
            phase: Math.random() * Math.PI * 2,
            amplitude: Math.random() * 4 + 3,
            frequency: Math.random() * 0.02 + 0.01
        });
    }
}

// --- GAME LOOP ---
function gameLoop(timestamp) {
    if (lastTime === 0) lastTime = timestamp;
    let elapsed = (timestamp - lastTime) / 1000;
    lastTime = timestamp;

    // Cap to prevent spiral of death in lagging browsers
    if (elapsed > 0.1) elapsed = 0.1; 

    accumulator += elapsed;

    while (accumulator >= PHYSICS_DT) {
        if (gameState === STATE_RUNUP) {
            updateRunUp();
        } else if (gameState === STATE_FLIGHT) {
            updateFlight();
        }
        accumulator -= PHYSICS_DT;
    }

    // Camera following
    updateCamera();

    // Rendering
    draw();

    requestAnimationFrame(gameLoop);
}

function updateCamera() {
    if (gameState === STATE_FLIGHT) {
        // Keep glider slightly on the left and middle height
        camera.targetX = glider.x * PIXELS_PER_METER - canvas.width * 0.28;
        
        // Soft damp vertical position, keeping horizon near the bottom half
        camera.targetY = -(glider.y * PIXELS_PER_METER) + canvas.height * 0.45;
        
        // Adjust zoom dynamically based on speed to feel cinematic
        const speed = Math.sqrt(glider.vx * glider.vx + glider.vy * glider.vy);
        const targetZoom = Math.max(0.6, Math.min(1.0, 15 / speed));
        camera.zoom += (targetZoom - camera.zoom) * 0.05;
    } else if (gameState === STATE_RUNUP) {
        // Follow pilot running on deck
        camera.targetX = runUp.x * PIXELS_PER_METER - canvas.width * 0.3;
        camera.targetY = -(PLATFORM_HEIGHT * PIXELS_PER_METER) + canvas.height * 0.48;
        camera.zoom = 0.95;
    } else {
        // Static cinematic view in menus
        camera.targetX = 0;
        camera.targetY = 0;
        camera.zoom = 1.0;
    }

    // Damp camera movements
    camera.x += (camera.targetX - camera.x) * 0.1;
    camera.y += (camera.targetY - camera.y) * 0.1;
}

// --- RENDER SYSTEM (CANVAS) ---
function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // 1. Draw Static Sky Gradient
    drawSky();

    // 2. Draw Clouds (Parallax background)
    drawClouds();

    // Save state for camera transform
    ctx.save();
    
    // Zoom around screen center
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-canvas.width / 2, -canvas.height / 2);
    
    // Pan camera
    ctx.translate(-camera.x, -camera.y);

    // --- WORLD SPACE ---
    // 3. Draw Runway Platform
    drawPlatform();

    // 4. Draw Airspeed Vector Line (HUD dynamic)
    if (gameState === STATE_FLIGHT) {
        drawTelemetryVector();
    }

    // 5. Draw Flight Particles (Wind / Airfoils trails)
    drawParticles();

    // 6. Draw Glider (and/or Pilot runner)
    if (gameState === STATE_RUNUP) {
        drawRunner();
    } else if (gameState === STATE_FLIGHT || gameState === STATE_RESULT) {
        drawGlider();
    }

    // 7. Draw Sea Water
    drawSea();

    ctx.restore();
}

function drawSky() {
    const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
    
    // Dramatic Sunset theme
    gradient.addColorStop(0, '#0f172a'); // Midnight deep blue
    gradient.addColorStop(0.35, '#1e1b4b'); // Deep indigo
    gradient.addColorStop(0.65, '#311042'); // Sunset violet
    gradient.addColorStop(0.82, '#881337'); // Crimson
    gradient.addColorStop(0.94, '#f97316'); // Bright neon orange
    gradient.addColorStop(1, '#fef08a');    // Soft golden yellow
    
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function drawClouds() {
    // Parallax logic: clouds drift independently of the camera, but still react to camera movement
    ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    
    clouds.forEach(cloud => {
        // Move cloud slightly based on its speed
        cloud.x -= cloud.speed;
        
        // Wrap screen
        let cx = cloud.x - camera.x * (cloud.speed * 1.5);
        let cy = cloud.y - camera.y * 0.15;
        
        if (cx < -200) cloud.x += canvas.width + 300;
        if (cx > canvas.width + 200) cloud.x -= canvas.width + 300;

        // Draw cloud puff
        ctx.beginPath();
        const baseRadius = 40 * cloud.scale;
        ctx.arc(cx, cy, baseRadius, 0, Math.PI * 2);
        ctx.arc(cx + baseRadius * 0.8, cy - baseRadius * 0.3, baseRadius * 0.8, 0, Math.PI * 2);
        ctx.arc(cx - baseRadius * 0.7, cy - baseRadius * 0.2, baseRadius * 0.7, 0, Math.PI * 2);
        ctx.arc(cx + baseRadius * 1.5, cy, baseRadius * 0.6, 0, Math.PI * 2);
        ctx.fill();
    });
}

function drawPlatform() {
    const px = 0;
    const py = canvas.height * 0.8; // Baseline sea level is positioned below
    
    // Canvas conversion values
    const topY = py - (PLATFORM_HEIGHT * PIXELS_PER_METER);
    const startX = px;
    const endX = px + (PLATFORM_LENGTH * PIXELS_PER_METER);

    // 1. Draw Support Truss structure (Trusses going into sea)
    ctx.strokeStyle = 'rgba(71, 85, 105, 0.5)';
    ctx.lineWidth = 4;
    for (let x = startX + 50; x < endX; x += 80) {
        ctx.beginPath();
        ctx.moveTo(x, topY);
        ctx.lineTo(x, py); // Vertical leg
        ctx.moveTo(x, topY);
        ctx.lineTo(x + 40, py); // Diagonal support
        ctx.stroke();
    }

    // 2. Sea bed anchoring line
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(startX, topY);
    ctx.lineTo(endX, topY);
    ctx.stroke();

    // 3. Platform Deck (glowing cyan neon top stripe)
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.lineWidth = 4;
    ctx.shadowBlur = 10;
    ctx.shadowColor = 'rgba(56, 189, 248, 0.7)';
    ctx.beginPath();
    ctx.moveTo(startX, topY);
    ctx.lineTo(endX, topY);
    ctx.stroke();
    
    // Reset shadow
    ctx.shadowBlur = 0;

    // 4. Pilot/Launch crew visual elements (retro flags)
    ctx.fillStyle = 'rgba(251, 146, 60, 0.8)';
    ctx.beginPath();
    ctx.moveTo(startX + 10, topY);
    ctx.lineTo(startX + 10, topY - 25);
    ctx.lineTo(startX + 30, topY - 20);
    ctx.lineTo(startX + 10, topY - 15);
    ctx.fill();
    
    // Big banner at takeoff point
    ctx.strokeStyle = 'white';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(endX - 5, topY);
    ctx.lineTo(endX - 5, topY - 45);
    ctx.stroke();
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.moveTo(endX - 5, topY - 45);
    ctx.lineTo(endX + 35, topY - 35);
    ctx.lineTo(endX - 5, topY - 25);
    ctx.fill();
}

function drawGlider() {
    const gx = glider.x * PIXELS_PER_METER;
    const gy = canvas.height * 0.8 - (glider.y * PIXELS_PER_METER);

    ctx.save();
    ctx.translate(gx, gy);
    ctx.rotate(-glider.pitch); // Canvas Y increases downwards, rotate clockwise

    // Dynamic wing flex based on Lift Force
    // Flexibility coefficient, wingtips bend upward
    const wingFlex = Math.min(20, Math.max(-10, glider.lift * 0.015)); 

    // Wing area level increases wing span visually
    const wingSpan = 38 + (upgrades.wingArea - 1) * 6;

    // --- DRAW GLIDER MESH ---
    
    // 1. Human Pilot Silhouette
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    // Head
    ctx.arc(-8, 14, 5, 0, Math.PI * 2);
    // Body / harness
    ctx.fill();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-8, 14);
    ctx.lineTo(-4, 25); // torso
    ctx.lineTo(12, 28); // legs back
    ctx.stroke();
    
    // Draw pedal motion if propeller is unlocked
    if (upgrades.propeller > 0 && gameState === STATE_FLIGHT) {
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 2;
        // Pedal arms
        const pedalPhase = Date.now() * 0.015;
        const pedalYOffset = Math.sin(pedalPhase) * 6;
        ctx.beginPath();
        ctx.moveTo(-4, 25);
        ctx.lineTo(-4 + Math.cos(pedalPhase)*8, 25 + pedalYOffset);
        ctx.stroke();
    }

    // 2. Glider Fuselage / Frame
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-25, 0); // Tail
    ctx.lineTo(25, 2);   // Nose
    ctx.moveTo(-15, 0);  // Support strut down
    ctx.lineTo(-6, 12);  
    ctx.lineTo(12, 2);
    ctx.stroke();

    // 3. Tail Fin (Stabilizers)
    ctx.fillStyle = 'rgba(56, 189, 248, 0.4)';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-25, 0);
    ctx.lineTo(-32, -15);
    ctx.lineTo(-24, -15);
    ctx.lineTo(-20, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 4. Main Wing (Drawn curved to represent flexibility)
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    
    // Wing curve definition: Control point shifts with flex
    ctx.moveTo(-5, 0);
    ctx.quadraticCurveTo(
        wingSpan * 0.4, -wingFlex * 0.5, 
        wingSpan, -wingFlex
    );
    ctx.moveTo(-5, 0);
    ctx.quadraticCurveTo(
        -wingSpan * 0.4, -wingFlex * 0.5, 
        -wingSpan, -wingFlex
    );
    ctx.stroke();

    // Wing fabric fill (semi-transparent cyan layer)
    ctx.fillStyle = 'rgba(56, 189, 248, 0.18)';
    ctx.beginPath();
    ctx.moveTo(-wingSpan, -wingFlex);
    ctx.quadraticCurveTo(-wingSpan*0.4, -wingFlex*0.5, -5, 0);
    ctx.quadraticCurveTo(wingSpan*0.4, -wingFlex*0.5, wingSpan, -wingFlex);
    // Trailing edge curvature
    ctx.quadraticCurveTo(0, 8, -wingSpan, -wingFlex);
    ctx.fill();

    // 5. Propeller Prop (if unlocked)
    if (upgrades.propeller > 0) {
        // Draw prop mount at front nose
        ctx.strokeStyle = '#fb923c';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(25, 2);
        ctx.lineTo(31, 2);
        ctx.stroke();

        // Blades
        ctx.save();
        ctx.translate(31, 2);
        const propRot = (gameState === STATE_FLIGHT && (keys[' '] || glider.isPedaling) && glider.stamina > 0)
            ? Date.now() * 0.08  // Fast pedal spin
            : Date.now() * 0.005; // Windmilling slow drift
            
        ctx.rotate(propRot);
        ctx.strokeStyle = 'rgba(251, 146, 60, 0.9)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(0, -18);
        ctx.lineTo(0, 18);
        ctx.stroke();
        
        // Blade tips
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(0, -17, 2, 0, Math.PI*2);
        ctx.arc(0, 17, 2, 0, Math.PI*2);
        ctx.fill();
        ctx.restore();
    }

    // 6. Highlight Stall warning indicator (small led on glider)
    if (glider.isStalled) {
        ctx.fillStyle = '#ef4444';
        ctx.shadowBlur = 12;
        ctx.shadowColor = '#ef4444';
        ctx.beginPath();
        ctx.arc(5, -6, 3.5, 0, Math.PI*2);
        ctx.fill();
        ctx.shadowBlur = 0;
    }

    ctx.restore();
}

function drawRunner() {
    const rx = runUp.x * PIXELS_PER_METER;
    const ry = canvas.height * 0.8 - (PLATFORM_HEIGHT * PIXELS_PER_METER);

    ctx.save();
    ctx.translate(rx, ry);

    // Simple stick figure runner with wing harness
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';

    // Runner head
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(0, -22, 4.5, 0, Math.PI * 2);
    ctx.fill();

    // Body torso tilted forward
    ctx.beginPath();
    ctx.moveTo(0, -18);
    ctx.lineTo(4, -8);
    ctx.stroke();

    // Running legs animation
    const runCycle = runUp.runnerAnimFrame * 0.55;
    
    // Leg 1
    ctx.beginPath();
    ctx.moveTo(4, -8);
    const kneeX = 4 + Math.sin(runCycle) * 8 + (runUp.speed * 0.3);
    const footX = kneeX + Math.cos(runCycle) * 8;
    ctx.lineTo(kneeX, -2);
    ctx.lineTo(footX, 3);
    ctx.stroke();

    // Leg 2
    ctx.beginPath();
    ctx.moveTo(4, -8);
    const knee2X = 4 - Math.sin(runCycle) * 8 + (runUp.speed * 0.3);
    const foot2X = knee2X - Math.cos(runCycle) * 8;
    ctx.lineTo(knee2X, -2);
    ctx.lineTo(foot2X, 3);
    ctx.stroke();

    // Glider harness box carried on back
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-10, -20);
    ctx.lineTo(0, -14);
    ctx.lineTo(-4, -5);
    ctx.closePath();
    ctx.stroke();

    // Wing held over pilot shoulder (static tilted)
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-28, -25);
    ctx.lineTo(15, -25);
    ctx.stroke();

    ctx.restore();
}

function drawTelemetryVector() {
    const gx = glider.x * PIXELS_PER_METER;
    const gy = canvas.height * 0.8 - (glider.y * PIXELS_PER_METER);

    ctx.save();
    
    // Draw Speed vector (Where the machine is moving)
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.4)'; // Transparent emerald
    ctx.lineWidth = 3.5;
    ctx.setLineDash([8, 8]); // Dashed line
    
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    // Draw long vector spanning down
    const vectorLength = 450; // pixels
    const speed = Math.sqrt(glider.vx * glider.vx + glider.vy * glider.vy);
    const dx = (glider.vx / speed) * vectorLength;
    const dy = -(glider.vy / speed) * vectorLength;
    ctx.lineTo(gx + dx, gy + dy);
    ctx.stroke();
    
    // Draw Aerodynamic force arrows (Lift & Drag) for scientific simulator feel
    const scaleForces = 0.5; // pixel per Newton
    
    // 1. Lift force (upwards perpendicular)
    if (Math.abs(glider.lift) > 10) {
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.setLineDash([]);
        
        const fpa = Math.atan2(glider.vy, glider.vx);
        const lx = -glider.lift * Math.sin(fpa) * scaleForces;
        const ly = -glider.lift * Math.cos(fpa) * scaleForces; // canvas negative is up
        
        ctx.beginPath();
        ctx.moveTo(gx, gy);
        ctx.lineTo(gx + lx, gy + ly);
        ctx.stroke();
        
        // Lift text label
        ctx.fillStyle = '#38bdf8';
        ctx.font = '9px Orbitron';
        ctx.fillText(`LIFT: ${Math.floor(glider.lift)} N`, gx + lx + 5, gy + ly - 5);
    }
    
    // 2. Drag force (opposite movement)
    if (Math.abs(glider.drag) > 5) {
        ctx.strokeStyle = '#f87171';
        ctx.lineWidth = 2;
        ctx.setLineDash([]);
        
        const fpa = Math.atan2(glider.vy, glider.vx);
        const dx = -glider.drag * Math.cos(fpa) * scaleForces;
        const dy = glider.drag * Math.sin(fpa) * scaleForces;
        
        ctx.beginPath();
        ctx.moveTo(gx, gy);
        ctx.lineTo(gx + dx, gy + dy);
        ctx.stroke();
        
        // Drag label
        ctx.fillStyle = '#f87171';
        ctx.font = '9px Orbitron';
        ctx.fillText(`DRAG: ${Math.floor(glider.drag)} N`, gx + dx - 55, gy + dy + 10);
    }

    ctx.restore();
}

function drawParticles() {
    particles.forEach((p, idx) => {
        // Move particle
        p.x += p.vx;
        p.y += p.vy;
        p.life -= 0.015; // Age decay

        if (p.life <= 0) {
            particles.splice(idx, 1);
            return;
        }

        const px = p.x * PIXELS_PER_METER;
        const py = canvas.height * 0.8 - (p.y * PIXELS_PER_METER);

        ctx.fillStyle = `rgba(255, 255, 255, ${p.life * 0.45})`;
        ctx.beginPath();
        ctx.arc(px, py, p.size, 0, Math.PI * 2);
        ctx.fill();
    });
}

function drawSea() {
    const py = canvas.height * 0.8;
    
    // Draw gradient sea
    const gradient = ctx.createLinearGradient(0, py, 0, canvas.height);
    gradient.addColorStop(0, 'rgba(12, 74, 96, 0.95)'); // Cyan deep blue
    gradient.addColorStop(0.3, 'rgba(8, 47, 73, 0.99)');  // Darker ocean
    gradient.addColorStop(1, '#020617');                // Abyss
    
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(-1000, canvas.height + 500);
    
    // Render dynamic waves (sinusoidal waves)
    ctx.lineTo(-1000, py);
    
    // Render waves covering screen width relative to camera view
    const startIdx = Math.floor(camera.x / 50) - 20;
    const endIdx = startIdx + Math.ceil(canvas.width / 50) + 40;
    
    for (let i = startIdx; i <= endIdx; i++) {
        const wx = i * 45;
        const wave = waves[Math.abs(i) % waves.length];
        
        // Dynamic time-based oscillations
        const wy = py + Math.sin(Date.now() * 0.0035 + wave.phase) * wave.amplitude;
        ctx.lineTo(wx, wy);
    }
    
    ctx.lineTo((endIdx + 5) * 45, canvas.height + 500);
    ctx.closePath();
    ctx.fill();

    // Draw grid/reflection lines on water surface for neon aesthetic
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.15)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let h = py + 20; h < canvas.height; h += 30) {
        ctx.moveTo(camera.x - 200, h);
        ctx.lineTo(camera.x + canvas.width + 200, h);
    }
    ctx.stroke();
}
