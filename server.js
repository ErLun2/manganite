const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const axios = require('axios');
const fs = require('fs');
const path = require('path');

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

// Simple local storage to persist custom mangas
const DB_PATH = path.join(__dirname, 'manganite_db.json');

const loadDB = () => {
    if (!fs.existsSync(DB_PATH)) {
        const init = { favorites: [], history: [], customMangas: [], forum: [], payments: [], giftCodes: [] };
        fs.writeFileSync(DB_PATH, JSON.stringify(init, null, 2));
        return init;
    }
    return JSON.parse(fs.readFileSync(DB_PATH));
};

const saveDB = (data) => {
    fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
};

// Proxy for MangaDex to avoid CORS
const mangadexRegex = /^\/api\/mangadex\/(.*)/;
app.get(mangadexRegex, async (req, res) => {
    try {
        const targetPath = req.params[0] || '';
        const response = await axios.get(`https://api.mangadex.org/${targetPath}`, {
            params: req.query
        });
        res.json(response.data);
    } catch (err) {
        console.error("MangaDex Proxy Error:", err.message);
        res.status(err.response?.status || 500).json({ error: err.message });
    }
});

// Proxy for Jikan (MAL) to avoid potential CORS
const jikanRegex = /^\/api\/jikan\/(.*)/;
app.get(jikanRegex, async (req, res) => {
    try {
        const targetPath = req.params[0] || '';
        const response = await axios.get(`https://api.jikan.moe/v4/${targetPath}`, {
            params: req.query
        });
        res.json(response.data);
    } catch (err) {
        console.error("Jikan Proxy Error:", err.message);
        res.status(err.response?.status || 500).json({ error: err.message });
    }
});

// Custom Manga Endpoints (The Warehouse)
app.get('/api/mangas/custom', (req, res) => {
    const db = loadDB();
    res.json(db.customMangas);
});

app.post('/api/mangas/custom', (req, res) => {
    const db = loadDB();
    const newManga = {
        id: `mnite-${Date.now()}`, // Unique MangaNite ID
        ...req.body,
        isCustom: true
    };
    db.customMangas.push(newManga);
    saveDB(db);
    res.json({ success: true, manga: newManga });
});

app.delete('/api/mangas/custom/:id', (req, res) => {
    const db = loadDB();
    db.customMangas = db.customMangas.filter(m => m.id !== req.params.id);
    saveDB(db);
    res.json({ success: true });
});

// Forum Endpoints
const BANNED_WORDS = ['mierda', 'puto', 'zorra', 'idiota', 'estupido', 'carajo', 'pendejo', 'malparido'];

app.get('/api/forum', (req, res) => {
    const db = loadDB();
    res.json(db.forum || []);
});

app.post('/api/forum', (req, res) => {
    const db = loadDB();
    const { text, user } = req.body;

    // Auto-filter banned words
    const containsBanned = BANNED_WORDS.some(word => text.toLowerCase().includes(word));
    if (containsBanned) {
        return res.status(400).json({ error: 'Tu comentario contiene palabras no permitidas.' });
    }

    const newComment = {
        id: `com-${Date.now()}`,
        text,
        user, // { username, avatar }
        likes: 0,
        likedBy: [],
        replies: [],
        createdAt: new Date().toISOString()
    };

    db.forum = [newComment, ...(db.forum || [])];
    saveDB(db);
    res.json({ success: true, comment: newComment });
});

app.post('/api/forum/:id/like', (req, res) => {
    const db = loadDB();
    const { username } = req.body;
    const comment = db.forum.find(c => c.id === req.params.id);
    if (comment) {
        if (!comment.likedBy.includes(username)) {
            comment.likes += 1;
            comment.likedBy.push(username);
        } else {
            comment.likes -= 1;
            comment.likedBy = comment.likedBy.filter(u => u !== username);
        }
        saveDB(db);
    }
    res.json({ success: true, likes: comment?.likes });
});

app.post('/api/forum/:id/reply', (req, res) => {
    const db = loadDB();
    const { text, user } = req.body;

    const containsBanned = BANNED_WORDS.some(word => text.toLowerCase().includes(word));
    if (containsBanned) return res.status(400).json({ error: 'Palabras no permitidas.' });

    const comment = db.forum.find(c => c.id === req.params.id);
    if (comment) {
        comment.replies.push({
            id: `rep-${Date.now()}`,
            text,
            user,
            createdAt: new Date().toISOString()
        });
        saveDB(db);
    }
    res.json({ success: true });
});

app.post('/api/admin/users/:id/premium', (req, res) => {
    const db = loadDB();
    const { isPremium, months, autoRenew } = req.body;
    // Note: In a real app we'd find the user in a proper 'users' table.
    // Since users are currently in the frontend store but we need persistence for these flags,
    // we'll store user overrides in the DB.
    if (!db.userOverrides) db.userOverrides = {};

    const expiration = new Date();
    expiration.setMonth(expiration.getMonth() + (months || 1));

    db.userOverrides[req.params.id] = {
        isPremium,
        premiumUntil: isPremium ? expiration.toISOString() : null,
        autoRenew: !!autoRenew
    };

    saveDB(db);
    res.json({ success: true, override: db.userOverrides[req.params.id] });
});

app.get('/api/admin/users/overrides', (req, res) => {
    const db = loadDB();
    res.json(db.userOverrides || {});
});

app.delete('/api/forum/:id', (req, res) => {
    const db = loadDB();
    db.forum = db.forum.filter(c => c.id !== req.params.id);
    saveDB(db);
    res.json({ success: true });
});

// Payments Endpoints
app.get('/api/payments', (req, res) => {
    const db = loadDB();
    res.json(db.payments || []);
});

app.post('/api/payments', (req, res) => {
    const db = loadDB();
    const newMethod = {
        id: `pay-${Date.now()}`,
        ...req.body // { name, alias, cvu }
    };
    db.payments = [...(db.payments || []), newMethod];
    saveDB(db);
    res.json({ success: true, method: newMethod });
});

app.delete('/api/payments/:id', (req, res) => {
    const db = loadDB();
    db.payments = db.payments.filter(p => p.id !== req.params.id);
    saveDB(db);
    res.json({ success: true });
});

// Gift Codes Endpoints
app.get('/api/giftcodes', (req, res) => {
    const db = loadDB();
    res.json(db.giftCodes || []);
});

app.post('/api/giftcodes', (req, res) => {
    const db = loadDB();
    const { months } = req.body;
    const code = Math.random().toString(36).substring(2, 10).toUpperCase();
    const newCode = {
        code,
        months,
        createdAt: new Date().toISOString()
    };
    db.giftCodes = [...(db.giftCodes || []), newCode];
    saveDB(db);
    res.json({ success: true, code: newCode });
});

app.delete('/api/giftcodes/:code', (req, res) => {
    const db = loadDB();
    db.giftCodes = db.giftCodes.filter(c => c.code !== req.params.code);
    saveDB(db);
    res.json({ success: true });
});

app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', branding: 'MangaNite' });
});

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
