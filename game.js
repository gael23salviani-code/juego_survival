const socket = io();
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

// Ajustar canvas al tamaño de la pantalla
function resizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

const WORLD_SIZE = 4000;
let players = {};
let resources = [];
let trees = [];
let campfires = [];
let animals = [];
let waterBodies = [];
let worldTime = 0;
let myPlayerId = null;

// Sistema de Zoom
let zoomLevel = 1;
const zoomSlider = document.getElementById('zoom-slider');
const zoomValueDisplay = document.getElementById('zoom-value');
if (zoomSlider) {
    zoomSlider.addEventListener('input', (e) => {
        zoomLevel = parseFloat(e.target.value);
        if (zoomValueDisplay) {
            zoomValueDisplay.innerText = Math.round(zoomLevel * 100) + '%';
        }
    });
}

// Pinch to zoom (móvil)
let initialPinchDistance = null;

// Cámara (el jugador siempre está en el centro)
let camera = { x: 0, y: 0 };

// Teclas presionadas
const keys = {};
window.addEventListener('keydown', e => {
    keys[e.key] = true;
    if (e.key === 'e' || e.key === ' ') {
        interact();
    }
    if (e.key === 'i') {
        toggleInventory();
    }
    if (e.key === 'Escape' || e.key === 'p') {
        toggleSettings();
    }
});
window.addEventListener('keyup', e => keys[e.key] = false);

// --- Controles móviles ---
const joystickBase = document.getElementById('joystick-base');
const joystickStick = document.getElementById('joystick-stick');
const actionButton = document.getElementById('action-button');
let joystickActive = false;
let joystickDir = { x: 0, y: 0 };
let joystickTouchId = null;

joystickStick.addEventListener('touchstart', (e) => {
    const touch = e.changedTouches[0];
    joystickTouchId = touch.identifier;
    joystickActive = true;
    initialPinchDistance = null; // Resetear zoom al empezar a mover
    e.preventDefault();
}, { passive: false });

window.addEventListener('touchmove', (e) => {
    // Manejar Joystick
    if (joystickActive) {
        let touch = null;
        for (let i = 0; i < e.touches.length; i++) {
            if (e.touches[i].identifier === joystickTouchId) {
                touch = e.touches[i];
                break;
            }
        }

        if (touch) {
            const rect = joystickBase.getBoundingClientRect();
            const centerX = rect.left + rect.width / 2;
            const centerY = rect.top + rect.height / 2;
            
            let dx = touch.clientX - centerX;
            let dy = touch.clientY - centerY;
            const distance = Math.sqrt(dx * dx + dy * dy);
            const maxDistance = rect.width / 2;

            if (distance > maxDistance) {
                dx *= maxDistance / distance;
                dy *= maxDistance / distance;
            }

            joystickStick.style.transform = `translate(${dx}px, ${dy}px)`;
            joystickDir = { x: dx / maxDistance, y: dy / maxDistance };
        }
    }

    // Manejar Pinch-to-zoom (Solo si no estamos usando el joystick)
    if (e.touches.length === 2 && !joystickActive) {
        const dist = Math.hypot(
            e.touches[0].pageX - e.touches[1].pageX,
            e.touches[0].pageY - e.touches[1].pageY
        );
        if (initialPinchDistance === null) {
            initialPinchDistance = dist;
        } else {
            const delta = dist / initialPinchDistance;
            zoomLevel = Math.max(0.5, Math.min(2, zoomLevel * delta));
            if (zoomSlider) {
                zoomSlider.value = zoomLevel;
                if (zoomValueDisplay) {
                    zoomValueDisplay.innerText = Math.round(zoomLevel * 100) + '%';
                }
            }
            initialPinchDistance = dist;
        }
    }
}, { passive: false });

window.addEventListener('touchend', (e) => {
    for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === joystickTouchId) {
            joystickActive = false;
            joystickTouchId = null;
            joystickStick.style.transform = 'translate(0, 0)';
            joystickDir = { x: 0, y: 0 };
        }
    }
    if (e.touches.length < 2) initialPinchDistance = null;
});

actionButton.addEventListener('touchstart', (e) => {
    interact();
    e.preventDefault();
}, { passive: false });

// Click en el mundo para árboles
canvas.addEventListener('mousedown', (e) => {
    const rect = canvas.getBoundingClientRect();
    // Ajustar coordenadas del ratón considerando el Zoom
    const mouseX = (e.clientX - rect.left) / zoomLevel + camera.x;
    const mouseY = (e.clientY - rect.top) / zoomLevel + camera.y;
    
    checkTreeClick(mouseX, mouseY);
});

function checkTreeClick(worldX, worldY) {
    const myPlayer = players[myPlayerId];
    if (!myPlayer) return;

    trees.forEach(t => {
        const dx = t.x - worldX;
        const dy = t.y - worldY;
        const dist = Math.sqrt(dx * dx + dy * dy);
        
        if (dist < 40) { // Radio de colisión del árbol
            const pDx = t.x - myPlayer.x;
            const pDy = t.y - myPlayer.y;
            const pDist = Math.sqrt(pDx * pDx + pDy * pDy);
            
            if (pDist < 100) {
                socket.emit('hitTree', t.id);
            }
        }
    });
}

function toggleInventory() {
    const invScreen = document.getElementById('inventory-screen');
    const setScreen = document.getElementById('settings-screen');
    if (!invScreen) return;
    
    invScreen.classList.toggle('hidden');
    if (!invScreen.classList.contains('hidden')) {
        if (setScreen) setScreen.classList.add('hidden');
    }
}

function toggleSettings() {
    const setScreen = document.getElementById('settings-screen');
    const invScreen = document.getElementById('inventory-screen');
    if (!setScreen) return;

    setScreen.classList.toggle('hidden');
    if (!setScreen.classList.contains('hidden')) {
        if (invScreen) invScreen.classList.add('hidden');
    }
}

function toggleFullscreen() {
    if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(err => {
            console.error(`Error al intentar activar pantalla completa: ${err.message}`);
        });
    } else {
        if (document.exitFullscreen) {
            document.exitFullscreen();
        }
    }
}

// Escuchar cambios de pantalla completa para redimensionar el canvas
document.addEventListener('fullscreenchange', () => {
    setTimeout(resizeCanvas, 100);
});

function craft(item) {
    socket.emit('craftItem', item);
}
// -------------------------

// Socket Listeners
socket.on('connect', () => {
    myPlayerId = socket.id;
});

socket.on('currentPlayers', (serverPlayers) => {
    players = serverPlayers;
});

socket.on('currentResources', (serverResources) => {
    resources = serverResources;
});

socket.on('currentTrees', (serverTrees) => {
    trees = serverTrees;
});

socket.on('currentAnimals', (serverAnimals) => {
    animals = serverAnimals;
});

socket.on('currentWater', (serverWater) => {
    waterBodies = serverWater;
});

socket.on('timeUpdate', (time) => {
    worldTime = time;
    updateTimeUI();
});

socket.on('animalsUpdate', (serverAnimals) => {
    animals = serverAnimals;
});

socket.on('currentCampfires', (serverCampfires) => {
    campfires = serverCampfires;
});

socket.on('newPlayer', (player) => {
    players[player.id] = player;
});

socket.on('playerMoved', (player) => {
    if (players[player.id]) {
        players[player.id].x = player.x;
        players[player.id].y = player.y;
        players[player.id].angle = player.angle;
        players[player.id].action = player.action;
    }
});

socket.on('playerActionUpdate', (data) => {
    if (players[data.id]) {
        players[data.id].action = data.action;
        if (data.action === 'hitting' || data.action === 'eating') {
            players[data.id].actionTime = 0;
        }
    }
});

socket.on('playerDisconnected', (id) => {
    delete players[id];
});

socket.on('resourceCollected', (data) => {
    resources = resources.filter(r => r.id !== data.resourceId);
    if (players[data.playerId]) {
        players[data.playerId].inventory = data.playerInventory;
        players[data.playerId].stats = data.playerStats;
        if (data.playerId === myPlayerId) {
            updateUI(data.playerStats, data.playerInventory);
        }
    }
});

socket.on('treeHit', (data) => {
    const tree = trees.find(t => t.id === data.treeId);
    if (tree) {
        tree.health = data.health;
        tree.hitAnimation = 10; // Frames de animación de sacudida
    }
});

socket.on('treeDestroyed', (data) => {
    trees = trees.filter(t => t.id !== data.treeId);
    if (players[data.playerId]) {
        players[data.playerId].inventory = data.playerInventory;
        if (data.playerId === myPlayerId) {
            updateUI(players[myPlayerId].stats, data.playerInventory);
        }
    }
});

socket.on('animalHit', (data) => {
    const animal = animals.find(a => a.id === data.animalId);
    if (animal) animal.health = data.health;
});

socket.on('animalDead', (data) => {
    animals = animals.filter(a => a.id !== data.animalId);
    if (players[data.playerId]) {
        players[data.playerId].inventory = data.playerInventory;
        if (data.playerId === myPlayerId) {
            updateUI(players[myPlayerId].stats, data.playerInventory);
        }
    }
});

socket.on('newAnimal', (animal) => {
    animals.push(animal);
});

socket.on('newTree', (tree) => {
    trees.push(tree);
});

socket.on('newCampfire', (campfire) => {
    campfires.push(campfire);
});

socket.on('campfireExtinguished', (id) => {
    campfires = campfires.filter(f => f.id !== id);
});

socket.on('newResource', (resource) => {
    resources.push(resource);
});

socket.on('statsUpdate', (data) => {
    if (players[data.id]) {
        players[data.id].stats = data.stats;
        if (data.id === myPlayerId) {
            updateUI(data.stats, players[data.id].inventory);
        }
    }
});

socket.on('playerInventoryUpdate', (data) => {
    if (players[data.id]) {
        players[data.id].inventory = data.inventory;
        if (data.id === myPlayerId) {
            updateUI(players[myPlayerId].stats, data.inventory);
        }
    }
});

function switchTab(tabName) {
    document.querySelectorAll('.tab-content').forEach(c => c.classList.add('hidden'));
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    
    const targetTab = document.getElementById(`${tabName}-tab`);
    if (targetTab) targetTab.classList.remove('hidden');
    if (event && event.target) event.target.classList.add('active');
}

let selectedItem = null;

function updateUI(stats, inventory) {
    const hungerBar = document.getElementById('hunger-bar');
    const thirstBar = document.getElementById('thirst-bar');
    const healthBar = document.getElementById('health-bar');
    
    if (stats) {
        healthBar.style.width = stats.health + '%';
        document.getElementById('health-text').innerText = `${Math.round(stats.health)} / 100`;
        
        hungerBar.style.width = stats.hunger + '%';
        document.getElementById('hunger-text').innerText = `${Math.round(stats.hunger)} / 100`;
        
        thirstBar.style.width = stats.thirst + '%';
        document.getElementById('thirst-text').innerText = `${Math.round(stats.thirst)} / 100`;
        
        const charTemp = document.getElementById('char-temp');
        if (charTemp) charTemp.innerText = Math.round(stats.temp);
        
        const myPlayer = players[myPlayerId];
        if (myPlayer) {
            const preview = document.getElementById('character-preview-large');
            if (preview) preview.style.backgroundColor = myPlayer.color;
        }
    }

    if (inventory) {
        const grid = document.getElementById('inventory-grid');
        grid.innerHTML = '';
        
        const items = [
            { id: 'food', name: 'COMIDA', icon: '🍎', count: inventory.food, desc: 'Recupera hambre.' },
            { id: 'water', name: 'AGUA', icon: '💧', count: inventory.water, desc: 'Recupera sed.' },
            { id: 'meat', name: 'CARNE', icon: '🥩', count: inventory.meat, desc: 'Carne cruda. Mejor cocinarla.' },
            { id: 'wood', name: 'MADERA', icon: '🪵', count: inventory.wood, desc: 'Material de construcción.' },
            { id: 'stone', name: 'PIEDRA', icon: '🪨', count: inventory.stone, desc: 'Material de construcción.' }
        ];

        // Actualizar Hotbar (primeros 8 items con cantidad > 0)
        const activeItems = items.filter(i => i.count > 0);
        const slots = document.querySelectorAll('.hotbar-slot');
        slots.forEach((slot, index) => {
            slot.innerHTML = '';
            if (activeItems[index]) {
                slot.innerHTML = `${activeItems[index].icon}<span style="position:absolute; bottom:2px; right:2px; font-size:10px; color:white;">${activeItems[index].count}</span>`;
                slot.style.position = 'relative';
            }
        });

        // Actualizar Grid de Inventario
        items.forEach(item => {
            if (item.count > 0) {
                const div = document.createElement('div');
                div.className = `inv-item ${selectedItem === item.id ? 'selected' : ''}`;
                div.innerHTML = `${item.icon} <span>x${item.count}</span>`;
                div.onclick = () => selectItem(item);
                grid.appendChild(div);
            }
        });
    }
}

function selectItem(item) {
    selectedItem = item.id;
    const details = document.getElementById('item-details');
    details.classList.remove('hidden');
    document.getElementById('detail-name').innerText = item.name;
    document.getElementById('detail-desc').innerText = item.desc;
    
    const useBtn = document.getElementById('use-button');
    if (['food', 'water', 'meat'].includes(item.id)) {
        useBtn.classList.remove('hidden');
        useBtn.innerText = item.id === 'water' ? 'Beber' : 'Comer';
    } else {
        useBtn.classList.add('hidden');
    }
    
    // Refresh grid to show selection
    const myPlayer = players[myPlayerId];
    if (myPlayer) updateUI(myPlayer.stats, myPlayer.inventory);
}

function useSelectedItem() {
    if (selectedItem) {
        socket.emit('useItem', selectedItem);
        if (['food', 'water', 'meat'].includes(selectedItem)) {
            socket.emit('playerAction', 'eating');
        }
        // Reset selection if item might be gone
        const myPlayer = players[myPlayerId];
        if (myPlayer && myPlayer.inventory[selectedItem] <= 1) {
            document.getElementById('item-details').classList.add('hidden');
            selectedItem = null;
        }
    }
}

function updateTimeUI() {
    const timeDisplay = document.getElementById('time-display');
    if (!timeDisplay) return;

    const hours = Math.floor(worldTime / 100);
    const minutes = Math.floor((worldTime % 100) * 0.6);
    const timeStr = `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
    const isNight = worldTime > 1800 || worldTime < 600;
    
    timeDisplay.innerText = `${isNight ? '🌙 Noche' : '☀️ Día'} - ${timeStr}`;
    timeDisplay.style.color = isNight ? '#90caf9' : '#ffeb3b';
}

function interact() {
    const myPlayer = players[myPlayerId];
    if (!myPlayer) return;

    // Beber de lago si está cerca
    const nearWater = waterBodies.some(w => {
        return myPlayer.x > w.x - 40 && 
               myPlayer.x < w.x + w.width + 40 && 
               myPlayer.y > w.y - 40 && 
               myPlayer.y < w.y + w.height + 40;
    });
    if (nearWater) {
        socket.emit('drinkFromLake');
        return;
    }

    collectNearestResource();
    
    // Intentar golpear árbol
    let nearestTree = null;
    let minDistTree = 100;
    trees.forEach(t => {
        const dx = t.x - myPlayer.x;
        const dy = t.y - myPlayer.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < minDistTree) {
            minDistTree = dist;
            nearestTree = t;
        }
    });
    if (nearestTree) {
        socket.emit('hitTree', nearestTree.id);
        socket.emit('playerAction', 'hitting');
        return;
    }

    // Intentar cazar animal
    let nearestAnimal = null;
    let minDistAnimal = 100;
    animals.forEach(a => {
        const dx = a.x - myPlayer.x;
        const dy = a.y - myPlayer.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < minDistAnimal) {
            minDistAnimal = dist;
            nearestAnimal = a;
        }
    });
    if (nearestAnimal) {
        socket.emit('hitAnimal', nearestAnimal.id);
        socket.emit('playerAction', 'hitting');
    }
}

function collectNearestResource() {
    const myPlayer = players[myPlayerId];
    if (!myPlayer) return;

    let nearest = null;
    let minDist = 60;

    resources.forEach(r => {
        const dx = r.x - myPlayer.x;
        const dy = r.y - myPlayer.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < minDist) {
            minDist = dist;
            nearest = r;
        }
    });

    if (nearest) {
        socket.emit('collectResource', nearest.id);
    }
}

// Bucle del juego
function update() {
    // Actualizar animaciones para todos los jugadores
    for (let id in players) {
        const p = players[id];
        if (p.action === 'walking') {
            p.walkTimer = (p.walkTimer || 0) + 0.15;
        } else {
            p.walkTimer = 0;
        }
        
        if (p.action === 'hitting' || p.action === 'eating') {
            p.actionTime = (p.actionTime || 0) + 1;
        }
    }

    const myPlayer = players[myPlayerId];
    if (!myPlayer) {
        requestAnimationFrame(update);
        return;
    }

    let moved = false;
    let currentSpeed = 6;
    let prevX = myPlayer.x;
    let prevY = myPlayer.y;

    // Reducir velocidad en el agua (nadar)
    const inWater = waterBodies.some(w => {
        return myPlayer.x > w.x && 
               myPlayer.x < w.x + w.width && 
               myPlayer.y > w.y && 
               myPlayer.y < w.y + w.height;
    });
    if (inWater) currentSpeed = 3;

    if (keys['ArrowUp'] || keys['w']) { myPlayer.y -= currentSpeed; moved = true; }
    if (keys['ArrowDown'] || keys['s']) { myPlayer.y += currentSpeed; moved = true; }
    if (keys['ArrowLeft'] || keys['a']) { myPlayer.x -= currentSpeed; moved = true; }
    if (keys['ArrowRight'] || keys['d']) { myPlayer.x += currentSpeed; moved = true; }

    if (joystickActive) {
        myPlayer.x += joystickDir.x * currentSpeed;
        myPlayer.y += joystickDir.y * currentSpeed;
        moved = true;
    }

    myPlayer.x = Math.max(0, Math.min(WORLD_SIZE, myPlayer.x));
    myPlayer.y = Math.max(0, Math.min(WORLD_SIZE, myPlayer.y));

    // Calcular ángulo y estado de animación
    if (moved) {
        myPlayer.angle = Math.atan2(myPlayer.y - prevY, myPlayer.x - prevX);
        myPlayer.action = 'walking';
    } else {
        if (myPlayer.action === 'walking') myPlayer.action = 'idle';
    }

    if (moved || myPlayer.lastActionSent !== myPlayer.action) {
        socket.emit('playerMovement', { 
            x: myPlayer.x, 
            y: myPlayer.y, 
            angle: myPlayer.angle, 
            action: myPlayer.action 
        });
        myPlayer.lastActionSent = myPlayer.action;
    }

    // Centrar la cámara en el jugador considerando el zoom
    camera.x = myPlayer.x - (canvas.width / 2) / zoomLevel;
    camera.y = myPlayer.y - (canvas.height / 2) / zoomLevel;

    draw();
    requestAnimationFrame(update);
}

// Ayudante para dibujar rectángulos pixelados
function pixelRect(x, y, w, h, color, outline = true) {
    const P = 3; // Tamaño del "pixel" del juego
    ctx.fillStyle = color;
    // Redondear a la rejilla de pixeles
    const rx = Math.round(x / P) * P;
    const ry = Math.round(y / P) * P;
    const rw = Math.round(w / P) * P;
    const rh = Math.round(h / P) * P;
    
    ctx.fillRect(rx, ry, rw, rh);
    if (outline) {
        ctx.strokeStyle = 'rgba(0,0,0,0.4)';
        ctx.lineWidth = 1;
        ctx.strokeRect(rx, ry, rw, rh);
    }
}

function drawHuman(p) {
    ctx.save();
    ctx.translate(p.x, p.y);
    
    const P = 3; // Tamaño de pixel base

    // Determinar dirección
    let direction = 'down';
    const ang = p.angle;
    if (ang > -Math.PI/4 && ang <= Math.PI/4) direction = 'right';
    else if (ang > Math.PI/4 && ang <= 3*Math.PI/4) direction = 'down';
    else if (ang > 3*Math.PI/4 || ang <= -3*Math.PI/4) direction = 'left';
    else direction = 'up';

    if (p.action === 'idle' && !p.angle) direction = 'down';

    // Ciclos de animación mejorados
    const walkTimer = p.walkTimer || 0;
    const walkCycle = Math.sin(walkTimer) * 8;
    const bounce = p.action === 'walking' ? Math.abs(Math.cos(walkTimer * 2)) * 4 : 0;
    const hitCycle = p.action === 'hitting' ? Math.sin((p.actionTime || 0) * 0.4) * 25 : 0;
    const eatCycle = p.action === 'eating' ? Math.sin((p.actionTime || 0) * 0.5) * 6 : 0;
    
    // --- Piernas ---
    const legColor = '#2e1d13';
    if (direction === 'down' || direction === 'up') {
        // Izquierda
        pixelRect(-12, (direction === 'down' ? walkCycle : -walkCycle), 9, 15, legColor);
        // Derecha
        pixelRect(3, (direction === 'down' ? -walkCycle : walkCycle), 9, 15, legColor);
    } else {
        // Lado
        let sideMult = direction === 'right' ? 1 : -1;
        pixelRect(-6, walkCycle, 12, 15, legColor); // Pierna delantera
        ctx.globalAlpha = 0.6;
        pixelRect(-6, -walkCycle, 12, 15, legColor); // Pierna trasera
        ctx.globalAlpha = 1.0;
    }

    // --- Torso (Cuerpo) ---
    const bodyY = -12 - bounce;
    if (direction === 'down' || direction === 'up') {
        pixelRect(-15, bodyY, 30, 24, p.color);
        // Detalle de ropa (pixelado)
        pixelRect(-15, bodyY + 18, 30, 6, 'rgba(0,0,0,0.2)', false); 
    } else {
        pixelRect(-9, bodyY, 18, 24, p.color);
        pixelRect(-9, bodyY + 18, 18, 6, 'rgba(0,0,0,0.2)', false);
    }

    // --- Brazos ---
    const skinColor = '#ffccbc';
    if (direction === 'down' || direction === 'up') {
        // Izquierdo (Acción)
        ctx.save();
        ctx.translate(-18, bodyY + 3);
        if (p.action === 'hitting' && direction === 'down') ctx.rotate(-hitCycle * Math.PI / 180);
        if (p.action === 'walking') ctx.rotate((direction === 'down' ? -walkCycle : walkCycle) * 0.08);
        pixelRect(-3, 0, 9, 18, skinColor);
        
        // Herramienta/Comida (Frente)
        if (direction === 'down') {
            if (p.action === 'hitting') {
                pixelRect(-3, 12, 6, 15, '#5d4037'); // Mango
                pixelRect(-9, 24, 18, 9, '#9e9e9e'); // Cabeza hacha
            }
            if (p.action === 'eating') {
                pixelRect(-3, 12, 9, 9, '#f44336'); // Manzana pixel
            }
        }
        ctx.restore();

        // Derecho
        ctx.save();
        ctx.translate(18, bodyY + 3);
        if (p.action === 'walking') ctx.rotate((direction === 'down' ? walkCycle : -walkCycle) * 0.08);
        pixelRect(-6, 0, 9, 18, skinColor);
        ctx.restore();
    } else {
        // Perfil
        let sideMult = direction === 'right' ? 1 : -1;
        // Brazo Trasero
        ctx.save();
        ctx.globalAlpha = 0.5;
        ctx.translate(sideMult * 3, bodyY + 3);
        ctx.rotate(-walkCycle * 0.1);
        pixelRect(-3, 0, 9, 18, skinColor);
        ctx.restore();
        // Brazo Delantero
        ctx.save();
        ctx.globalAlpha = 1.0;
        ctx.translate(sideMult * 3, bodyY + 3);
        if (p.action === 'hitting') ctx.rotate(sideMult * hitCycle * Math.PI / 180);
        else if (p.action === 'walking') ctx.rotate(walkCycle * 0.1);
        pixelRect(-3, 0, 9, 18, skinColor);
        
        if (p.action === 'hitting') {
            pixelRect(sideMult * 3, 12, sideMult * 6, 15, '#5d4037');
            pixelRect(sideMult * 0, 24, sideMult * 18, 9, '#9e9e9e');
        }
        ctx.restore();
    }

    // --- Cabeza ---
    const headY = bodyY - 18;
    const hairColor = '#3e2723';
    
    // Cara/Cráneo
    if (direction === 'down' || direction === 'up') {
        pixelRect(-12, headY, 24, 24, skinColor);
    } else {
        pixelRect(-9, headY, 21, 24, skinColor);
    }

    // Pelo (Pixel Art)
    if (direction === 'down') {
        pixelRect(-12, headY, 24, 9, hairColor, false); // Tapa
        pixelRect(-12, headY, 6, 15, hairColor, false); // Lado L
        pixelRect(6, headY, 6, 15, hairColor, false);  // Lado R
    } else if (direction === 'up') {
        pixelRect(-12, headY, 24, 24, hairColor, false); // Cubre todo
    } else {
        let sideMult = direction === 'right' ? 1 : -1;
        pixelRect(-9, headY, 21, 9, hairColor, false); // Tapa
        pixelRect(sideMult * -9, headY, 9, 24, hairColor, false); // Lado atrás
    }

    // Rostro (Ojos/Boca)
    if (direction !== 'up') {
        const eyeColor = 'black';
        const blink = Math.random() < 0.02 ? 0 : 3; // Parpadeo aleatorio
        if (direction === 'down') {
            pixelRect(-6, headY + 9, 3, blink, eyeColor, false);
            pixelRect(3, headY + 9, 3, blink, eyeColor, false);
            // Boca
            if (p.action === 'eating') pixelRect(-3, headY + 18, 6, 3, 'black', false);
            else pixelRect(-3, headY + 18, 6, 1, 'rgba(0,0,0,0.5)', false);
        } else {
            let sideMult = direction === 'right' ? 1 : -1;
            pixelRect(sideMult * 6, headY + 9, 3, blink, eyeColor, false);
            pixelRect(sideMult * 6, headY + 18, 3, 1, 'rgba(0,0,0,0.5)', false);
        }
    }

    ctx.restore();
}

function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    // Aplicar Zoom
    ctx.scale(zoomLevel, zoomLevel);
    ctx.translate(-camera.x, -camera.y);

    // --- Dibujar Suelo (Pasto con textura de rejilla) ---
    const TILE_SIZE = 100;
    const startX = Math.floor(camera.x / TILE_SIZE) * TILE_SIZE;
    const startY = Math.floor(camera.y / TILE_SIZE) * TILE_SIZE;
    const endX = Math.floor((camera.x + canvas.width / zoomLevel) / TILE_SIZE) * TILE_SIZE + TILE_SIZE;
    const endY = Math.floor((camera.y + canvas.height / zoomLevel) / TILE_SIZE) * TILE_SIZE + TILE_SIZE;

    for (let x = Math.max(0, startX); x < Math.min(WORLD_SIZE, endX); x += TILE_SIZE) {
        for (let y = Math.max(0, startY); y < Math.min(WORLD_SIZE, endY); y += TILE_SIZE) {
            // Fondo base de pasto
            ctx.fillStyle = '#4caf50';
            ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
            
            // Textura de pasto pixelada (patrón estético)
            ctx.fillStyle = '#43a047';
            pixelRect(x + 20, y + 20, 6, 6, '#43a047', false);
            pixelRect(x + 60, y + 50, 6, 6, '#43a047', false);
            pixelRect(x + 10, y + 80, 6, 6, '#43a047', false);
            
            // Manchas de tierra/arena según coordenadas (Bioma simple)
            if ((Math.floor(x/500) + Math.floor(y/500)) % 3 === 0) {
                ctx.fillStyle = '#d7ccc8';
                ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
                // Textura arena
                pixelRect(x + 30, y + 30, 3, 3, '#bcaaa4', false);
                pixelRect(x + 70, y + 10, 3, 3, '#bcaaa4', false);
            }
        }
    }

    // --- Dibujar Acantilados / Elevaciones ---
    // (Bordes entre biomas de tierra y pasto para dar profundidad)
    for (let x = 0; x < WORLD_SIZE; x += 500) {
        for (let y = 0; y < WORLD_SIZE; y += 500) {
            if ((Math.floor(x/500) + Math.floor(y/500)) % 3 === 0) {
                // Dibujar sombra de borde de acantilado
                ctx.fillStyle = 'rgba(0,0,0,0.15)';
                ctx.fillRect(x - 10, y, 10, 500); // Borde izquierdo
                ctx.fillStyle = '#8d6e63'; // Color roca del borde
                ctx.fillRect(x - 5, y, 5, 500);
            }
        }
    }

    // Dibujar Lagos (CUADRADOS/RECTANGULARES)
    waterBodies.forEach(w => {
        // Arena de la orilla (un poco más grande que el lago)
        ctx.fillStyle = '#ffe082';
        ctx.fillRect(w.x - 15, w.y - 15, w.width + 30, w.height + 30);

        // Agua exterior (orilla)
        ctx.fillStyle = '#4fc3f7';
        ctx.fillRect(w.x - 5, w.y - 5, w.width + 10, w.height + 10);
        
        // Agua profunda con textura pixelada
        ctx.fillStyle = '#0288d1';
        ctx.fillRect(w.x, w.y, w.width, w.height);

        // Brillos de agua pixelados
        ctx.fillStyle = 'rgba(255,255,255,0.2)';
        let wave = Math.sin(Date.now() / 800) * 10;
        pixelRect(w.x + 20 + wave, w.y + 20, 15, 6, 'rgba(255,255,255,0.2)', false);
        pixelRect(w.x + w.width - 40 - wave, w.y + w.height - 30, 12, 6, 'rgba(255,255,255,0.2)', false);
    });

    // Dibujar Estructuras (Cabañas simples)
    for (let x = 1000; x < WORLD_SIZE; x += 1500) {
        for (let y = 1000; y < WORLD_SIZE; y += 1500) {
            drawLogCabin(x, y);
        }
    }

    // Dibujar Animales
    animals.forEach(a => {
        drawPixelAnimal(a);
        
        if (a.health < a.maxHealth) {
            ctx.fillStyle = '#444';
            ctx.fillRect(a.x - 15, a.y - 25, 30, 4);
            ctx.fillStyle = '#f44336';
            ctx.fillRect(a.x - 15, a.y - 25, (a.health/a.maxHealth) * 30, 4);
        }
    });

    // Dibujar fogatas
    campfires.forEach(f => {
        // Piedras pixeladas
        const stoneColor = '#9e9e9e';
        pixelRect(f.x - 15, f.y + 5, 9, 9, stoneColor);
        pixelRect(f.x + 6, f.y + 5, 9, 9, stoneColor);
        pixelRect(f.x - 5, f.y + 12, 9, 9, stoneColor);

        // Fuego pixelado animado
        let flicker = Math.floor(Date.now() / 150) % 3;
        const fireColors = ['#ff9800', '#f44336', '#ffeb3b'];
        pixelRect(f.x - 6, f.y - 15 - (flicker * 3), 12, 18 + (flicker * 3), fireColors[flicker]);
        
        // Luz cálida
        let gradient = ctx.createRadialGradient(f.x, f.y, 10, f.x, f.y, 120);
        gradient.addColorStop(0, 'rgba(255, 152, 0, 0.2)');
        gradient.addColorStop(1, 'rgba(255, 152, 0, 0)');
        ctx.fillStyle = gradient;
        ctx.beginPath(); ctx.arc(f.x, f.y, 120, 0, Math.PI * 2); ctx.fill();
    });

    // Dibujar recursos
    resources.forEach(r => {
        ctx.font = '24px Arial';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        let icon = '📦';
        if (r.type === 'food') icon = '🍎';
        else if (r.type === 'water') icon = '💧';
        else if (r.type === 'material') icon = '🪨';
        ctx.fillText(icon, r.x, r.y);
    });

    // Dibujar árboles (NUEVO DISEÑO PIXEL ART)
    trees.forEach(t => {
        let offsetX = 0;
        if (t.hitAnimation > 0) {
            offsetX = Math.sin(t.hitAnimation) * 3;
            t.hitAnimation--;
        }

        // Sombra árbol pixelada
        pixelRect(t.x - 24 * t.size + offsetX, t.y + 24 * t.size, 48 * t.size, 12 * t.size, 'rgba(0,0,0,0.2)', false);

        // Tronco con textura de corteza
        const trunkW = 18 * t.size;
        const trunkH = 30 * t.size;
        pixelRect(t.x - trunkW/2 + offsetX, t.y, trunkW, trunkH, '#5d4037');
        pixelRect(t.x - trunkW/2 + offsetX + 3, t.y + 6, 3, 12, '#4e342e', false); // Detalle corteza

        // Hojas densas (Varias capas de verde)
        const leafSize = 36 * t.size;
        pixelRect(t.x - leafSize + offsetX, t.y - leafSize * 0.8, leafSize * 2, leafSize, '#1b5e20');
        pixelRect(t.x - leafSize * 0.7 + offsetX, t.y - leafSize * 1.2, leafSize * 1.4, leafSize * 0.8, '#2e7d32');
        pixelRect(t.x - leafSize * 0.4 + offsetX, t.y - leafSize * 1.5, leafSize * 0.8, leafSize * 0.5, '#4caf50');

        if (t.health < 5) {
            ctx.fillStyle = '#444';
            ctx.fillRect(t.x - 20, t.y - 70, 40, 6);
            ctx.fillStyle = '#4caf50';
            ctx.fillRect(t.x - 20, t.y - 70, (t.health/5) * 40, 6);
        }
    });

    // Dibujar jugadores (HUMANOS)
    for (let id in players) {
        const p = players[id];
        
        // Sombra del jugador pixelada
        pixelRect(p.x - 15, p.y + 12, 30, 9, 'rgba(0,0,0,0.2)', false);

        drawHuman(p);
        
        // Barra de vida y nombre
        if (p.stats) {
            const healthBarWidth = 40;
            ctx.fillStyle = '#444';
            ctx.fillRect(p.x - healthBarWidth/2, p.y - 55, healthBarWidth, 5);
            ctx.fillStyle = '#e53935';
            ctx.fillRect(p.x - healthBarWidth/2, p.y - 55, (p.stats.health / 100) * healthBarWidth, 5);
        }

        ctx.font = 'bold 14px Arial';
        ctx.fillStyle = 'white';
        ctx.textAlign = 'center';
        ctx.fillText(id === myPlayerId ? 'Tú' : 'Jugador', p.x, p.y - 65);
    }

    ctx.restore();

    // Efecto Día/Noche (Overlay)
    const hours = Math.floor(worldTime / 100);
    let nightAlpha = 0;
    
    if (hours >= 18 && hours < 20) nightAlpha = (hours - 18) * 0.2; // Atardecer
    else if (hours >= 20 || hours < 4) nightAlpha = 0.5; // Noche cerrada
    else if (hours >= 4 && hours < 6) nightAlpha = 0.5 - (hours - 4) * 0.2; // Amanecer

    if (nightAlpha > 0) {
        ctx.fillStyle = `rgba(0, 0, 50, ${nightAlpha})`;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
}

function drawLogCabin(x, y) {
    // Sombra base
    pixelRect(x - 60, y + 40, 120, 40, 'rgba(0,0,0,0.1)', false);
    
    // Paredes de troncos
    const logColor = '#795548';
    for (let i = 0; i < 5; i++) {
        pixelRect(x - 50, y - i * 9, 100, 9, logColor);
        pixelRect(x - 50, y - i * 9, 9, 9, '#5d4037', false); // Extremo tronco
        pixelRect(x + 41, y - i * 9, 9, 9, '#5d4037', false); // Extremo tronco
    }
    
    // Techo de paja/madera
    ctx.fillStyle = '#5d4037';
    ctx.beginPath();
    ctx.moveTo(x - 60, y - 40);
    ctx.lineTo(x, y - 80);
    ctx.lineTo(x + 60, y - 40);
    ctx.fill();
    ctx.stroke();
    
    // Puerta
    pixelRect(x - 12, y - 24, 24, 33, '#3e2723');
}

function drawPixelAnimal(a) {
    ctx.save();
    ctx.translate(a.x, a.y);
    
    const P = 3;
    let color = '#ff8a65'; // Color base animal
    if (a.type === 'wolf') color = '#9e9e9e';
    if (a.type === 'pig') color = '#f06292';

    // Sombra animal
    pixelRect(-15, 6, 30, 6, 'rgba(0,0,0,0.1)', false);

    // Cuerpo pixelado
    pixelRect(-12, -12, 24, 18, color);
    
    // Patas
    pixelRect(-12, 6, 6, 6, color);
    pixelRect(6, 6, 6, 6, color);
    
    // Cabeza
    let headX = a.vx >= 0 ? 6 : -18;
    pixelRect(headX, -18, 12, 12, color);
    
    // Ojos
    let eyeX = a.vx >= 0 ? headX + 6 : headX + 3;
    pixelRect(eyeX, -15, 3, 3, 'black', false);
    
    ctx.restore();
}

update();
