const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));

const players = {};
const resources = [];
const trees = [];
const campfires = [];
const animals = [];
const waterBodies = []; // Nuevos lagos y ríos
const WORLD_SIZE = 4000; // Mapa aún más grande para ríos y lagos
const RESOURCE_COUNT = 80;
const TREE_COUNT = 60;
const ANIMAL_COUNT = 20;

// Tiempo y Clima
let worldTime = 0;
const DAY_SPEED = 1;

// Tipos de recursos
const RESOURCE_TYPES = {
    FOOD: 'food',
    WATER: 'water',
    MATERIAL: 'material'
};

// Función para obtener conteo de jugadores
function getPlayerCount() {
    return Object.keys(players).length;
}

// Verificar si una posición está en el agua
function isPositionInWater(x, y, margin = 20) {
    return waterBodies.some(w => {
        return x > w.x - margin && 
               x < w.x + w.width + margin && 
               y > w.y - margin && 
               y < w.y + w.height + margin;
    });
}

// ... (spawnResources y spawnTrees se mantienen igual ya que usan isPositionInWater)

// Generar lagos iniciales (CUADRADOS/RECTANGULARES)
function spawnWater() {
    waterBodies.length = 0;
    for (let i = 0; i < 6; i++) {
        const width = 150 + Math.random() * 200;
        const height = 150 + Math.random() * 200;
        waterBodies.push({
            id: 'lake_' + i,
            x: Math.random() * (WORLD_SIZE - width),
            y: Math.random() * (WORLD_SIZE - height),
            width: width,
            height: height,
            type: 'lake'
        });
    }
}

// Generar animales iniciales con IA mejorada
function spawnAnimals() {
    const currentCount = animals.length;
    for (let i = 0; i < ANIMAL_COUNT - currentCount; i++) {
        let x, y;
        let attempts = 0;
        do {
            x = Math.random() * WORLD_SIZE;
            y = Math.random() * WORLD_SIZE;
            attempts++;
        } while (isPositionInWater(x, y) && attempts < 10);

        const typeRand = Math.random();
        let type = 'rabbit';
        let health = 2;
        let behavior = 'passive';
        
        if (typeRand > 0.8) {
            type = 'wolf';
            health = 6;
            behavior = 'aggressive';
        } else if (typeRand > 0.4) {
            type = 'pig';
            health = 4;
            behavior = 'neutral';
        }

        animals.push({
            id: 'animal_' + Math.random().toString(36).substr(2, 9),
            x: x,
            y: y,
            type: type,
            health: health,
            maxHealth: health,
            behavior: behavior,
            vx: 0,
            vy: 0,
            targetPlayerId: null,
            state: 'idle'
        });
    }
}

// Orden de ejecución importante
spawnWater();
spawnResources();
spawnTrees();
spawnAnimals();

io.on('connection', (socket) => {
    console.log(`Un jugador se ha conectado: ${socket.id}. Total conectados: ${getPlayerCount() + 1}`);

    // Inicializar nuevo jugador
    players[socket.id] = {
        id: socket.id,
        x: Math.random() * WORLD_SIZE,
        y: Math.random() * WORLD_SIZE,
        angle: 0, // Dirección a la que mira
        action: 'idle', // Acción actual (idle, walking, hitting, eating)
        color: `hsl(${Math.random() * 360}, 70%, 50%)`,
        stats: {
            hunger: 100,
            thirst: 100,
            health: 100,
            temp: 37
        },
        inventory: {
            food: 0,
            water: 0,
            wood: 0,
            stone: 0,
            meat: 0
        }
    };

    // Enviar estado inicial al jugador que se conecta
    socket.emit('currentPlayers', players);
    socket.emit('currentResources', resources);
    socket.emit('currentTrees', trees);
    socket.emit('currentCampfires', campfires);
    socket.emit('currentAnimals', animals);
    socket.emit('currentWater', waterBodies);
    socket.emit('timeUpdate', worldTime);

    // Notificar a otros jugadores sobre el nuevo jugador
    socket.broadcast.emit('newPlayer', players[socket.id]);

    // Manejar movimiento
    socket.on('playerMovement', (movementData) => {
        if (players[socket.id]) {
            players[socket.id].x = movementData.x;
            players[socket.id].y = movementData.y;
            players[socket.id].angle = movementData.angle;
            players[socket.id].action = movementData.action;
            socket.broadcast.emit('playerMoved', players[socket.id]);
        }
    });

    // Manejar acciones (talar, comer, etc. para animaciones)
    socket.on('playerAction', (action) => {
        if (players[socket.id]) {
            players[socket.id].action = action;
            io.emit('playerActionUpdate', { id: socket.id, action: action });
            
            // Volver a idle después de un tiempo si es una acción de un solo golpe
            if (action === 'hitting' || action === 'eating') {
                setTimeout(() => {
                    if (players[socket.id] && (players[socket.id].action === 'hitting' || players[socket.id].action === 'eating')) {
                        players[socket.id].action = 'idle';
                        io.emit('playerActionUpdate', { id: socket.id, action: 'idle' });
                    }
                }, action === 'hitting' ? 300 : 2000); // Comer dura más que golpear
            }
        }
    });

    // Manejar golpe a árbol
    socket.on('hitTree', (treeId) => {
        const treeIndex = trees.findIndex(t => t.id === treeId);
        if (treeIndex !== -1) {
            const tree = trees[treeIndex];
            const player = players[socket.id];
            
            tree.health--;
            
            if (tree.health <= 0) {
                // Árbol talado
                player.inventory.wood += 3;
                trees.splice(treeIndex, 1);
                io.emit('treeDestroyed', { treeId, playerId: socket.id, playerInventory: player.inventory });

                // Respawn árbol
                setTimeout(() => {
                    const newTree = {
                        id: 'tree_' + Math.random().toString(36).substr(2, 9),
                        x: Math.random() * WORLD_SIZE,
                        y: Math.random() * WORLD_SIZE,
                        health: 5,
                        size: 0.8 + Math.random() * 0.5
                    };
                    trees.push(newTree);
                    io.emit('newTree', newTree);
                }, 15000);
            } else {
                io.emit('treeHit', { treeId, health: tree.health });
            }
        }
    });

    // Manejar recolección de recursos
    socket.on('collectResource', (resourceId) => {
        const resourceIndex = resources.findIndex(r => r.id === resourceId);
        if (resourceIndex !== -1) {
            const resource = resources[resourceIndex];
            const player = players[socket.id];
            
            if (resource.type === RESOURCE_TYPES.MATERIAL) {
                player.inventory.stone++;
            } else {
                player.inventory[resource.type]++;
            }
            
            if (resource.type === RESOURCE_TYPES.FOOD) player.stats.hunger = Math.min(100, player.stats.hunger + 15);
            if (resource.type === RESOURCE_TYPES.WATER) player.stats.thirst = Math.min(100, player.stats.thirst + 15);

            resources.splice(resourceIndex, 1);
            io.emit('resourceCollected', { resourceId, playerId: socket.id, playerStats: player.stats, playerInventory: player.inventory });

            setTimeout(() => {
                const typeKeys = Object.keys(RESOURCE_TYPES);
                const type = RESOURCE_TYPES[typeKeys[Math.floor(Math.random() * typeKeys.length)]];
                const newResource = {
                    id: Math.random().toString(36).substr(2, 9),
                    x: Math.random() * WORLD_SIZE,
                    y: Math.random() * WORLD_SIZE,
                    type: type
                };
                resources.push(newResource);
                io.emit('newResource', newResource);
            }, 8000);
        }
    });

    // Manejar recolección de agua del lago
    socket.on('drinkFromLake', () => {
        const player = players[socket.id];
        if (!player) return;

        const nearWater = waterBodies.some(w => {
            return player.x > w.x - 30 && 
                   player.x < w.x + w.width + 30 && 
                   player.y > w.y - 30 && 
                   player.y < w.y + w.height + 30;
        });

        if (nearWater) {
            player.stats.thirst = Math.min(100, player.stats.thirst + 30);
            socket.emit('statsUpdate', { id: socket.id, stats: player.stats });
        }
    });

    // Manejar golpe a animal
    socket.on('hitAnimal', (animalId) => {
        const animalIndex = animals.findIndex(a => a.id === animalId);
        if (animalIndex !== -1) {
            const animal = animals[animalIndex];
            const player = players[socket.id];
            
            animal.health--;
            
            if (animal.behavior === 'neutral' || animal.behavior === 'aggressive') {
                animal.state = 'attacking';
                animal.targetPlayerId = socket.id;
            } else {
                animal.state = 'fleeing';
                // Huir en dirección opuesta al jugador
                const angle = Math.atan2(animal.y - player.y, animal.x - player.x);
                animal.vx = Math.cos(angle) * 5;
                animal.vy = Math.sin(angle) * 5;
            }

            if (animal.health <= 0) {
                player.inventory.meat += animal.type === 'wolf' ? 4 : 2;
                animals.splice(animalIndex, 1);
                io.emit('animalDead', { animalId, playerId: socket.id, playerInventory: player.inventory });

                setTimeout(() => {
                    spawnAnimals(); // Respawn genérico para mantener población
                }, 20000);
            } else {
                io.emit('animalHit', { animalId, health: animal.health });
            }
        }
    });

    // Manejar Crafting actualizado para comida cocinada
    socket.on('craftItem', (recipe) => {
        const player = players[socket.id];
        if (!player) return;

        if (recipe === 'campfire' && player.inventory.wood >= 5 && player.inventory.stone >= 2) {
            player.inventory.wood -= 5;
            player.inventory.stone -= 2;
            const newCampfire = {
                id: 'fire_' + Math.random().toString(36).substr(2, 9),
                x: player.x,
                y: player.y,
                ownerId: socket.id,
                timeLeft: 60
            };
            campfires.push(newCampfire);
            io.emit('playerInventoryUpdate', { id: socket.id, inventory: player.inventory });
            io.emit('newCampfire', newCampfire);
        } else if (recipe === 'cook_meat' && player.inventory.meat >= 1) {
            // Solo cocinar si hay fogata cerca
            let nearFire = campfires.some(f => {
                const dist = Math.sqrt(Math.pow(f.x - player.x, 2) + Math.pow(f.y - player.y, 2));
                return dist < 100;
            });
            if (nearFire) {
                player.inventory.meat -= 1;
                player.inventory.food += 2; // La carne cocinada da más comida
                io.emit('playerInventoryUpdate', { id: socket.id, inventory: player.inventory });
            }
        }
    });

    // Manejar uso de objetos
    socket.on('useItem', (itemId) => {
        const player = players[socket.id];
        if (!player || !player.inventory[itemId] || player.inventory[itemId] <= 0) return;

        let used = false;
        if (itemId === 'food') {
            player.stats.hunger = Math.min(100, player.stats.hunger + 20);
            player.inventory.food--;
            used = true;
        } else if (itemId === 'water') {
            player.stats.thirst = Math.min(100, player.stats.thirst + 25);
            player.inventory.water--;
            used = true;
        } else if (itemId === 'meat') {
            // La carne cruda da poca comida y puede enfermar (bajar un poco de vida)
            player.stats.hunger = Math.min(100, player.stats.hunger + 10);
            player.stats.health = Math.max(0, player.stats.health - 5);
            player.inventory.meat--;
            used = true;
        }

        if (used) {
            io.emit('playerInventoryUpdate', { id: socket.id, inventory: player.inventory });
            socket.emit('statsUpdate', { id: socket.id, stats: player.stats });
        }
    });

    // Desconexión
    socket.on('disconnect', () => {
        delete players[socket.id];
        console.log(`Jugador desconectado: ${socket.id}. Total conectados: ${getPlayerCount()}`);
        io.emit('playerDisconnected', socket.id);
    });
});

// Sistema de supervivencia y fogatas
setInterval(() => {
    // Actualizar Tiempo
    worldTime = (worldTime + DAY_SPEED) % 2400;
    io.emit('timeUpdate', worldTime);

    // Actualizar Animales con IA avanzada
    animals.forEach(a => {
        if (a.state === 'idle' || a.state === 'wandering') {
            if (Math.random() < 0.02) {
                a.state = 'wandering';
                a.vx = (Math.random() - 0.5) * 2;
                a.vy = (Math.random() - 0.5) * 2;
            }
            if (Math.random() < 0.01) a.state = 'idle';
        } else if (a.state === 'attacking' && a.targetPlayerId) {
            const target = players[a.targetPlayerId];
            if (target) {
                const dx = target.x - a.x;
                const dy = target.y - a.y;
                const dist = Math.sqrt(dx * dx + dy * dy);
                if (dist < 30) {
                    // Atacar al jugador
                    target.stats.health = Math.max(0, target.stats.health - (a.type === 'wolf' ? 5 : 2));
                    io.emit('statsUpdate', { id: a.targetPlayerId, stats: target.stats });
                } else {
                    // Seguir al jugador
                    a.vx = (dx / dist) * (a.type === 'wolf' ? 4 : 2.5);
                    a.vy = (dy / dist) * (a.type === 'wolf' ? 4 : 2.5);
                }
                if (dist > 400) a.state = 'wandering'; // Dejar de perseguir si está lejos
            } else {
                a.state = 'wandering';
            }
        }

        a.x += a.vx;
        a.y += a.vy;
        
        // Fricción suave
        if (a.state === 'idle') {
            a.vx *= 0.9;
            a.vy *= 0.9;
        }

        // Limites y evitar agua profunda (IA simple)
        a.x = Math.max(0, Math.min(WORLD_SIZE, a.x));
        a.y = Math.max(0, Math.min(WORLD_SIZE, a.y));
    });
    io.emit('animalsUpdate', animals);

    // Reducir hambre/sed
    for (let id in players) {
        const player = players[id];
        player.stats.hunger = Math.max(0, player.stats.hunger - 0.3);
        player.stats.thirst = Math.max(0, player.stats.thirst - 0.5);
        
        // Sed aumenta más rápido en el desierto o si no hay agua
        // (Aquí podríamos añadir biomas en el futuro)

        const isNight = worldTime > 1800 || worldTime < 600;
        let targetTemp = isNight ? 15 : 37;

        let nearFire = campfires.some(f => {
            const dist = Math.sqrt(Math.pow(f.x - player.x, 2) + Math.pow(f.y - player.y, 2));
            return dist < 130;
        });

        if (nearFire) {
            targetTemp = 42;
            player.stats.health = Math.min(100, player.stats.health + 0.5);
        }

        if (player.stats.temp < targetTemp) player.stats.temp += 0.3;
        if (player.stats.temp > targetTemp) player.stats.temp -= 0.3;

        if (player.stats.temp < 20 || player.stats.temp > 45) {
            player.stats.health = Math.max(0, player.stats.health - 1);
        }

        if (player.stats.hunger === 0 || player.stats.thirst === 0) {
            player.stats.health = Math.max(0, player.stats.health - 0.5);
        }

        io.emit('statsUpdate', { id: player.id, stats: player.stats });
    }

    // Actualizar fogatas
    for (let i = campfires.length - 1; i >= 0; i--) {
        campfires[i].timeLeft--;
        if (campfires[i].timeLeft <= 0) {
            const removedId = campfires[i].id;
            campfires.splice(i, 1);
            io.emit('campfireExtinguished', removedId);
        }
    }
}, 1000);

server.listen(PORT, () => {
    console.log(`Servidor corriendo en el puerto ${PORT}`);
});
