const WebSocket = require('ws');
const http = require('http');
const url = require('url');

const server = http.createServer((req, res) => {
    // Serve static files
    if (req.url === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`
            <!DOCTYPE html>
            <html>
            <head>
                <title>Family Fun Arcade</title>
                <style>
                    body { font-family: Arial; text-align: center; padding: 50px; background: linear-gradient(135deg, #667eea, #764ba2); color: white; }
                    .btn { display: block; width: 300px; margin: 20px auto; padding: 20px; background: #06d6a0; color: white; text-decoration: none; border-radius: 10px; font-size: 1.5em; }
                </style>
            </head>
            <body>
                <h1>🎮 Family Fun Arcade</h1>
                <p>Open this on your TV/laptop for hosting, and on phones as controllers!</p>
                <a href="/host" class="btn">📺 Big Screen Host</a>
                <a href="/controller" class="btn">📱 Phone Controller</a>
            </body>
            </html>
        `);
    } else if (req.url === '/host') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(require('fs').readFileSync(__dirname + '/host.html', 'utf8'));
    } else if (req.url === '/controller') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(require('fs').readFileSync(__dirname + '/controller.html', 'utf8'));
    }
});

// WebSocket Server
const wss = new WebSocket.Server({ server });

// Game Logic
let rooms = new Map();
let connections = new Map();

const adjectives = ['Happy', 'Funny', 'Crazy', 'Super', 'Magic', 'Epic'];
const nouns = ['Lion', 'Bear', 'Duck', 'Frog', 'Wolf', 'Cat'];

function generateRoomCode() {
    return adjectives[Math.floor(Math.random() * adjectives.length)] + 
           nouns[Math.floor(Math.random() * nouns.length)];
}

class Room {
    constructor(code, hostWs) {
        this.code = code;
        this.host = hostWs;
        this.players = new Map();
        this.game = null;
        this.scores = {};
    }
    
    addPlayer(ws, name) {
        const id = 'player_' + Date.now();
        const player = { id, name, ws, score: 0 };
        this.players.set(ws, player);
        this.broadcastPlayers();
        return player;
    }
    
    broadcastPlayers() {
        const players = Array.from(this.players.values()).map(p => ({
            id: p.id, name: p.name, score: p.score
        }));
        
        this.broadcast({ type: 'players', players });
        this.sendToHost({ type: 'players', players });
    }
    
    broadcast(msg, exclude = null) {
        this.players.forEach((player, ws) => {
            if (ws !== exclude && ws.readyState === 1) {
                ws.send(JSON.stringify(msg));
            }
        });
    }
    
    sendToHost(msg) {
        if (this.host.readyState === 1) {
            this.host.send(JSON.stringify(msg));
        }
    }
}

// WebSocket Connections
wss.on('connection', (ws, req) => {
    ws.on('message', (data) => {
        try {
            const msg = JSON.parse(data);
            handleMessage(ws, msg);
        } catch (e) {}
    });
    
    ws.on('close', () => {
        const conn = connections.get(ws);
        if (conn) {
            if (conn.type === 'host') {
                const room = rooms.get(conn.roomCode);
                if (room) {
                    room.broadcast({ type: 'hostLeft' });
                    rooms.delete(conn.roomCode);
                }
            } else if (conn.type === 'player') {
                const room = rooms.get(conn.roomCode);
                if (room) {
                    room.players.delete(ws);
                    room.broadcastPlayers();
                }
            }
            connections.delete(ws);
        }
    });
});

function handleMessage(ws, msg) {
    switch(msg.type) {
        case 'createRoom':
            const code = generateRoomCode();
            const room = new Room(code, ws);
            rooms.set(code, room);
            connections.set(ws, { type: 'host', roomCode: code });
            ws.send(JSON.stringify({ type: 'roomCreated', code }));
            break;
            
        case 'joinRoom':
            const roomToJoin = rooms.get(msg.roomCode.toUpperCase());
            if (!roomToJoin) {
                ws.send(JSON.stringify({ type: 'error', message: 'Room not found' }));
                return;
            }
            if (roomToJoin.players.size >= 6) {
                ws.send(JSON.stringify({ type: 'error', message: 'Room full (max 6)' }));
                return;
            }
            const player = roomToJoin.addPlayer(ws, msg.name || 'Player');
            connections.set(ws, { type: 'player', roomCode: msg.roomCode });
            ws.send(JSON.stringify({ 
                type: 'joined', 
                code: msg.roomCode, 
                id: player.id,
                name: player.name 
            }));
            break;
            
        case 'startGame':
            const hostConn = connections.get(ws);
            if (hostConn && hostConn.type === 'host') {
                const hostRoom = rooms.get(hostConn.roomCode);
                if (hostRoom) {
                    hostRoom.game = msg.game;
                    hostRoom.broadcast({ type: 'gameStart', game: msg.game });
                    hostRoom.sendToHost({ type: 'gameStarted', game: msg.game });
                }
            }
            break;
            
        case 'gameInput':
            const playerConn = connections.get(ws);
            if (playerConn && playerConn.type === 'player') {
                const playerRoom = rooms.get(playerConn.roomCode);
                if (playerRoom) {
                    const player = playerRoom.players.get(ws);
                    if (player) {
                        msg.playerId = player.id;
                        msg.playerName = player.name;
                        playerRoom.sendToHost(msg);
                    }
                }
            }
            break;
            
        case 'gameUpdate':
            const hostConn2 = connections.get(ws);
            if (hostConn2 && hostConn2.type === 'host') {
                const hostRoom = rooms.get(hostConn2.roomCode);
                if (hostRoom) {
                    hostRoom.broadcast(msg);
                }
            }
            break;
    }
}

// Start Server
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`🎮 Family Fun Arcade running on port ${PORT}`);
    console.log(`👉 Open: http://localhost:${PORT}`);
});